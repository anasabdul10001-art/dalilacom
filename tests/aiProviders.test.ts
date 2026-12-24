import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { aiAvailable, aiProviderStatus, aiUsage, classifyIntent, generateReply, generateResponderReply, resetAiProviderState, testProvider } from "../src/services/ai.service";
import { uniqueEmail } from "./helpers";

const KEYS = ["GEMINI_API_KEY", "CLOUDFLARE_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "GROQ_API_KEY", "OPENROUTER_API_KEY", "REQUESTY_API_KEY", "ZAI_API_KEY", "CEREBRAS_API_KEY", "SAMBANOVA_API_KEY", "MISTRAL_API_KEY", "TOGETHER_API_KEY", "HUGGINGFACE_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"];
const MODELS = ["GEMINI_MODEL", "GEMMA_MODEL", "CLOUDFLARE_MODEL", "GROQ_MODEL", "OPENROUTER_MODEL", "REQUESTY_MODEL", "ZAI_MODEL", "CEREBRAS_MODEL", "SAMBANOVA_MODEL", "MISTRAL_MODEL", "TOGETHER_MODEL", "HUGGINGFACE_MODEL", "DEEPSEEK_MODEL", "OPENAI_MODEL", "AI_PROVIDER_ORDER", "AI_TIMEOUT_MS"];

beforeEach(() => {
  resetAiProviderState();
  for (const key of [...KEYS, ...MODELS]) delete process.env[key];
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetAiProviderState();
  for (const key of [...KEYS, ...MODELS]) delete process.env[key];
});
afterAll(async () => {
  await prisma.$disconnect();
});

const withKeys = (...ids: string[]) => ids.forEach((id) => (process.env[`${id}_API_KEY`] = `test-${id.toLowerCase()}-key`));

type Reply = { status: number; text?: string; headers?: Record<string, string>; throws?: Error; hang?: boolean };
const HOSTS: Record<string, string> = {
  "generativelanguage.googleapis.com": "gemini",
  "api.cloudflare.com": "cloudflare",
  "api.groq.com": "groq",
  "openrouter.ai": "openrouter",
  "router.requesty.ai": "requesty",
  "api.z.ai": "zai",
  "api.cerebras.ai": "cerebras",
  "api.sambanova.ai": "sambanova",
  "api.mistral.ai": "mistral",
  "api.together.xyz": "together",
  "router.huggingface.co": "huggingface",
  "api.deepseek.com": "deepseek",
  "api.openai.com": "openai",
  "api.anthropic.com": "anthropic",
};

/** Each provider answers as scripted; every call is written down in order, with what it sent. */
function stubProviders(script: Record<string, Reply | Reply[]>) {
  const calls: { provider: string; url: string; init: RequestInit; body: Record<string, any> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const provider = HOSTS[new URL(String(url)).host];
    calls.push({ provider, url: String(url), init, body: JSON.parse(String(init.body)) });
    const scripted = script[provider];
    const reply = Array.isArray(scripted) ? scripted.shift() : scripted;
    if (!reply) throw new Error(`unexpected call to ${provider}`);
    if (reply.hang) {
      return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("timed out"), { name: "TimeoutError" }))));
    }
    if (reply.throws) throw reply.throws;
    const ok = reply.status >= 200 && reply.status < 300;
    const content = reply.text ?? "inquiry";
    return {
      ok,
      status: reply.status,
      headers: { get: (name: string) => reply.headers?.[name.toLowerCase()] ?? null },
      // Gemma's native generateContent answers in parts, thinking first; the thinking part must never reach the customer
      json: async () =>
        String(url).includes(":generateContent")
          ? { candidates: [{ content: { parts: [{ text: "thinking aloud", thought: true }, { text: content }] } }], usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 7 } }
          : provider === "anthropic"
            ? { content: [{ type: "text", text: content }], usage: { input_tokens: 12, output_tokens: 7 } }
            : { choices: [{ message: { content } }], usage: { prompt_tokens: 12, completion_tokens: 7 } },
    };
  });
  return calls;
}
const order = (calls: { provider: string }[]) => calls.map((c) => c.provider);

describe("Which providers exist and in what order", () => {
  it("lists every provider with the free ones before Anthropic, and reports the first configured as active", () => {
    expect(aiAvailable()).toBe(false);
    expect(aiProviderStatus().activeProvider).toBeNull();
    expect(aiProviderStatus().providers.map((p) => p.id)).toEqual(["gemini", "cloudflare", "groq", "gemma", "openrouter", "requesty", "zai", "cerebras", "sambanova", "mistral", "together", "huggingface", "deepseek", "openai", "anthropic"]);

    withKeys("MISTRAL", "ANTHROPIC");
    expect(aiAvailable()).toBe(true);
    const status = aiProviderStatus();
    expect(status.activeProvider).toBe("mistral");
    expect(status.groqConfigured).toBe(false);
    expect(status.anthropicConfigured).toBe(true);
    expect(status.providers.filter((p) => p.configured).map((p) => p.id)).toEqual(["mistral", "anthropic"]);
  });

  it("does not count Cloudflare as configured until its account id is set too", async () => {
    withKeys("CLOUDFLARE");
    expect(aiAvailable()).toBe(false);
    expect(aiProviderStatus().providers.find((p) => p.id === "cloudflare")!.configured).toBe(false);
    expect(await testProvider("cloudflare")).toEqual({ ok: false, reason: "no key set", ms: 0 });

    process.env.CLOUDFLARE_ACCOUNT_ID = "test-account-id";
    expect(aiAvailable()).toBe(true);
    expect(aiProviderStatus().activeProvider).toBe("cloudflare");
    const calls = stubProviders({ cloudflare: { status: 200, text: "ok" } });
    expect(await testProvider("cloudflare")).toMatchObject({ ok: true });
    expect(calls[0].url).toBe("https://api.cloudflare.com/client/v4/accounts/test-account-id/ai/v1/chat/completions");
    expect(calls[0].body.model).toBe("@cf/meta/llama-4-scout-17b-16e-instruct");
    expect(calls[0].body.max_tokens).toBe(10); // Llama 4 Scout answers directly, no thinking room needed
  });

  it("lets AI_PROVIDER_ORDER move providers to the front", async () => {
    withKeys("GROQ", "GEMINI");
    process.env.AI_PROVIDER_ORDER = "groq"; // Gemini is first by default; the override moves Groq ahead of it
    const calls = stubProviders({ gemini: { status: 200 }, groq: { status: 200 } });
    await classifyIntent("hello");
    expect(order(calls)).toEqual(["groq"]);
  });
});

describe("Talking to each provider", () => {
  it("sends YouTube comments only to providers that do not train on them", async () => {
    withKeys("GEMINI", "ZAI", "OPENROUTER");
    expect(aiAvailable()).toBe(true);
    expect(aiAvailable(true)).toBe(false);
    withKeys("GROQ");
    process.env.AI_PROVIDER_ORDER = "gemini,groq";
    const calls = stubProviders({ groq: { status: 500 } });
    expect(await generateResponderReply({ message: "hi", noTraining: true })).toBeNull();
    expect(calls.map((c) => c.body.model)).toEqual(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]); // its models, then nobody else
  });

  it("sends the right request to every OpenAI-compatible provider, with its own key and model", async () => {
    withKeys("GEMINI", "CLOUDFLARE", "GROQ", "OPENROUTER", "ZAI", "CEREBRAS");
    process.env.CLOUDFLARE_ACCOUNT_ID = "test-account-id";
    process.env.GEMINI_MODEL = "gemini-test";
    process.env.ZAI_MODEL = "glm-test";
    // everyone but the last one refuses, so one call walks the whole chain
    const calls = stubProviders({ gemini: { status: 500 }, cloudflare: { status: 500 }, groq: { status: 500 }, openrouter: { status: 500 }, zai: { status: 500 }, cerebras: { status: 200, text: " other " } });

    expect(await classifyIntent("hi")).toBe("other");
    // Gemini (env model only), Cloudflare, Groq's three models, then Gemma's two models on Google's native API, then the rest
    expect(order(calls)).toEqual(["gemini", "cloudflare", "groq", "groq", "groq", "gemini", "gemini", "openrouter", "zai", "cerebras"]);
    expect(calls.slice(5, 7).map((c) => c.url)).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent",
      "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-26b-a4b-it:generateContent",
    ]);
    const byProvider = Object.fromEntries(calls.filter((c) => !c.url.includes(":generateContent")).map((c) => [c.provider, c])); // Gemma shares Gemini's host
    expect(byProvider.gemini.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(byProvider.cloudflare.url).toBe("https://api.cloudflare.com/client/v4/accounts/test-account-id/ai/v1/chat/completions");
    expect(byProvider.groq.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(byProvider.zai.url).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    for (const call of calls) {
      if (call.url.includes(":generateContent")) {
        expect((call.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-gemini-key"); // Gemma rides the Gemini key
        expect(call.body.systemInstruction.parts[0].text).toContain("Classify");
        expect(call.body.contents).toEqual([{ role: "user", parts: [{ text: "hi" }] }]);
      } else {
        expect((call.init.headers as Record<string, string>).authorization).toBe(`Bearer test-${call.provider}-key`);
        expect(call.body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
      }
    }
    expect(calls[0].body.model).toBe("gemini-test");
    expect(calls[5].body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(400); // Gemma thinks before answering
    expect(calls[5].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" }); // thinking turned down, natively
    expect(byProvider.cerebras.body.model).toBe("gpt-oss-120b");
    expect(byProvider.cloudflare.body.model).toBe("@cf/meta/llama-4-scout-17b-16e-instruct");
    expect(calls.filter((c) => c.provider === "groq").map((c) => c.body.model)).toEqual(["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
    expect(byProvider.groq.body.max_tokens).toBeGreaterThanOrEqual(400); // Qwen thinks before answering
    expect(byProvider.zai.body.model).toBe("glm-test");
    expect((byProvider.openrouter.init.headers as Record<string, string>)["X-Title"]).toBe("Dalilacom");
  });

  it("also reaches SambaNova, Together, Hugging Face, DeepSeek and OpenAI, each with its own key, address and model", async () => {
    withKeys("SAMBANOVA", "TOGETHER", "HUGGINGFACE", "DEEPSEEK", "OPENAI");
    process.env.DEEPSEEK_MODEL = "deepseek-test";
    const calls = stubProviders({
      sambanova: { status: 500 }, together: { status: 429 }, huggingface: { status: 401 }, deepseek: { status: 500 }, openai: { status: 200, text: " other " },
    });
    expect(await classifyIntent("hi")).toBe("other");
    expect(order(calls)).toEqual(["sambanova", "together", "huggingface", "deepseek", "openai"]);
    const by = Object.fromEntries(calls.map((c) => [c.provider, c]));
    expect(by.sambanova.url).toBe("https://api.sambanova.ai/v1/chat/completions");
    expect(by.sambanova.body.model).toBe("gpt-oss-120b");
    expect(by.together.url).toBe("https://api.together.xyz/v1/chat/completions");
    expect(by.huggingface.url).toBe("https://router.huggingface.co/v1/chat/completions");
    expect(by.deepseek.url).toBe("https://api.deepseek.com/chat/completions");
    expect(by.openai.url).toBe("https://api.openai.com/v1/chat/completions");
    expect((by.openai.init.headers as Record<string, string>).authorization).toBe("Bearer test-openai-key");
    expect(by.deepseek.body.model).toBe("deepseek-test");
    expect(by.openai.body.model).toBe("gpt-4o-mini");
  });

  it("keeps Anthropic as the last resort, in its own request shape", async () => {
    withKeys("GROQ", "MISTRAL", "ANTHROPIC");
    const calls = stubProviders({ groq: { status: 502 }, mistral: { status: 401 }, anthropic: { status: 200, text: " purchase " } });
    expect(await classifyIntent("how much?")).toBe("purchase");
    expect(order(calls)).toEqual(["groq", "groq", "groq", "mistral", "anthropic"]);
    const claude = calls[4];
    expect((claude.init.headers as Record<string, string>)["x-api-key"]).toBe("test-anthropic-key");
    expect(claude.body.system).toContain("Classify");
    expect(claude.body.messages).toEqual([{ role: "user", content: "how much?" }]);
    expect(aiUsage().lastProvider).toBe("anthropic");
  });

  it("still answers reply and announcement-style calls through the same chain", async () => {
    withKeys("CEREBRAS");
    stubProviders({ cerebras: { status: 200, text: "We open at nine." } });
    expect(await generateReply({ message: "when do you open?" })).toBe("We open at nine.");
  });

  it("returns one reply with complaint detection and provider token usage", async () => {
    withKeys("GROQ");
    stubProviders({ groq: { status: 200, text: JSON.stringify({ reply: "وصلت رسالتك", complaint: true, handoff: true }) } });
    const result = await generateResponderReply({ message: "my delivery never came" });
    expect(result).toMatchObject({ reply: "وصلت رسالتك", complaint: true, handoff: true, provider: "groq", model: "qwen/qwen3.8-27b", promptTokens: 12, completionTokens: 7 });
  });
});

describe("Saying why a provider refused", () => {
  it("adds the provider's own words, without anything that looks like a key", async () => {
    withKeys("GROQ");
    vi.stubGlobal("fetch", async () => ({
      ok: false,
      status: 404,
      headers: { get: () => null },
      text: async () => JSON.stringify({ error: { message: "The model `old-model` does not exist (key gsk_abcdefghijklmnopqrstuvwxyz123456)" } }),
    }));
    await classifyIntent("hi");
    const reason = aiProviderStatus().providers.find((p) => p.id === "groq")!.lastError!;
    expect(reason).toContain("request refused (404): The model `old-model` does not exist");
    expect(reason).not.toContain("gsk_abcdefghijklmnopqrstuvwxyz");
  });
});

describe("When the model we asked for is gone", () => {
  it("tries the provider's next listed model before asking which models the key may use", async () => {
    withKeys("GROQ");
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/models")) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ id: "whisper-large-v3" }, { id: "llama-3.1-8b-instant" }, { id: "openai/gpt-oss-120b" }] }) };
      }
      const model = JSON.parse(String(init.body)).model;
      asked.push(model);
      if (model === "qwen/qwen3.8-27b") return { ok: false, status: 404, headers: { get: () => null }, text: async () => "model does not exist" };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: "ok" } }] }) };
    });
    expect(await testProvider("groq")).toMatchObject({ ok: true });
    expect(asked).toEqual(["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]); // the fallback list, no /models call needed
    expect(aiProviderStatus().providers.find((p) => p.id === "groq")!.model).toBe("qwen/qwen3.8-27b");
  });
});

describe("Models that are retired or that think before answering", () => {
  it("steps past retired models (410) to one that answers, and gives a thinking model room to answer", async () => {
    withKeys("TOGETHER", "GROQ");
    const sent: Record<string, any>[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (String(url).endsWith("/models")) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ id: "meta/llama-3.1-70b-instruct" }, { id: "openai/gpt-oss-120b" }] }) };
      }
      const body = JSON.parse(String(init.body));
      sent.push(body);
      if (body.model === "meta-llama/Llama-3.3-70B-Instruct-Turbo" || body.model === "meta/llama-3.1-70b-instruct") return { ok: false, status: 410, headers: { get: () => null }, text: async () => "end of life" };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: "ok" } }] }) };
    });
    expect(await testProvider("together")).toMatchObject({ ok: true });
    expect(sent.map((b) => b.model)).toEqual(["meta-llama/Llama-3.3-70B-Instruct-Turbo", "openai/gpt-oss-120b"]);
    const thinking = sent[1];
    expect(thinking.max_tokens).toBeGreaterThanOrEqual(400); // a reasoning model spends tokens thinking first
    expect(thinking.reasoning_effort).toBeUndefined(); // only asked of Groq and OpenRouter
  });
});

describe("Trying one provider on its own", () => {
  it("asks only that provider and says whether it really answered", async () => {
    expect(await testProvider("nope")).toBeNull();
    expect(await testProvider("sambanova")).toEqual({ ok: false, reason: "no key set", ms: 0 });

    withKeys("SAMBANOVA", "GROQ");
    const calls = stubProviders({ sambanova: { status: 200, text: "ok" } });
    expect(await testProvider("sambanova")).toMatchObject({ ok: true, reason: null });
    expect(order(calls)).toEqual(["sambanova"]); // Groq, ahead of it in the chain, is not asked

    stubProviders({ sambanova: { status: 401 } });
    expect(await testProvider("sambanova")).toMatchObject({ ok: false, reason: "key rejected (401)" });
  });
});

describe("When a provider fails", () => {
  it("moves on for every kind of failure — 429, 401, 500, an empty answer, a dead connection and a timeout", async () => {
    withKeys("GEMINI", "CLOUDFLARE", "GROQ", "OPENROUTER", "ZAI", "CEREBRAS", "ANTHROPIC");
    process.env.CLOUDFLARE_ACCOUNT_ID = "test-account-id";
    process.env.AI_TIMEOUT_MS = "40";
    const start = aiUsage(); // counters live for the whole process: compare with where they stood
    const calls = stubProviders({
      gemini: { status: 429 },
      cloudflare: { status: 401 },
      groq: { status: 500 },
      openrouter: { status: 200, text: "   " },
      zai: { status: 0, throws: new Error("socket hang up") },
      cerebras: { status: 0, hang: true },
      anthropic: { status: 200, text: "praise" },
    });
    expect(await classifyIntent("thanks!")).toBe("praise");
    // Gemini's two models, Cloudflare, Groq's three, Gemma's two (same Google host), then the rest
    expect(order(calls)).toEqual(["gemini", "gemini", "cloudflare", "groq", "groq", "groq", "gemini", "gemini", "openrouter", "zai", "cerebras", "anthropic"]);

    const reasons = Object.fromEntries(aiProviderStatus().providers.map((p) => [p.id, p.lastError]));
    expect(reasons).toMatchObject({
      gemini: "rate limited (429)",
      gemma: "rate limited (429)",
      cloudflare: "key rejected (401)",
      groq: "provider error (500)",
      openrouter: "empty answer",
      zai: "unreachable",
      cerebras: "timed out",
      anthropic: null,
    });
    const used = aiUsage();
    for (const id of ["gemini", "cloudflare", "groq", "gemma", "openrouter", "zai", "cerebras"] as const) {
      expect(used[id]).toEqual({ attempts: start[id].attempts + 1, failures: start[id].failures + 1, successes: start[id].successes });
    }
    expect(used.anthropic).toEqual({ attempts: start.anthropic.attempts + 1, failures: start.anthropic.failures, successes: start.anthropic.successes + 1 });
  });

  it("benches a failing provider so the next customer does not wait for it again — and tries it last when nothing else is left", async () => {
    withKeys("GROQ", "CEREBRAS");
    const calls = stubProviders({ groq: { status: 401 }, cerebras: { status: 200, text: "other" } });
    await classifyIntent("one");
    expect(order(calls)).toEqual(["groq", "cerebras"]);
    expect(aiProviderStatus().providers.find((p) => p.id === "groq")!.cooldownSeconds).toBeGreaterThan(0);

    calls.length = 0;
    await classifyIntent("two");
    expect(order(calls)).toEqual(["cerebras"]); // Groq is resting

    calls.length = 0;
    stubProviders({ groq: { status: 200, text: "other" }, cerebras: { status: 500 } });
    const later = stubProviders({ groq: { status: 200, text: "other" }, cerebras: { status: 500 } });
    // Cerebras fails now and is benched too; Groq is still benched: with both resting, both are tried (Cerebras answers nothing, Groq now recovers)
    await classifyIntent("three");
    expect(order(later)).toEqual(["cerebras", "groq"]);
    expect(aiUsage().lastProvider).toBe("groq");
    expect(aiProviderStatus().providers.find((p) => p.id === "groq")!.cooldownSeconds).toBe(0); // a good answer clears the bench
  });

  it("honours Retry-After on a rate limit, within reason", async () => {
    withKeys("GROQ", "CEREBRAS");
    stubProviders({ groq: { status: 429, headers: { "retry-after": "7" } }, cerebras: { status: 200, text: "other" } });
    await classifyIntent("hello");
    const cooldown = aiProviderStatus().providers.find((p) => p.id === "groq")!.cooldownSeconds;
    expect(cooldown).toBeGreaterThan(0);
    expect(cooldown).toBeLessThanOrEqual(7);
  });

  it("returns nothing (not an error) when every provider fails, and nothing at all when none is configured", async () => {
    expect(await classifyIntent("hello")).toBeNull();
    withKeys("GROQ", "MISTRAL");
    const calls = stubProviders({ groq: { status: 500 }, mistral: { status: 503 } });
    expect(await classifyIntent("hello")).toBeNull();
    expect(order(calls)).toEqual(["groq", "groq", "groq", "mistral"]);
  });
});

describe("Per-model free quotas and the new providers", () => {
  it("falls to Gemini's second Flash-Lite on a 429, and to Gemma on the same key once the fast providers are out", async () => {
    withKeys("GEMINI");
    const calls = stubProviders({ gemini: [{ status: 429 }, { status: 200, text: "inquiry" }] });
    expect(await classifyIntent("hi")).toBe("inquiry");
    expect(calls.map((c) => c.body.model)).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);

    const gemmaCalls = stubProviders({ gemini: [{ status: 429 }, { status: 429 }, { status: 200, text: "other" }] });
    expect(await classifyIntent("hi")).toBe("other");
    expect(gemmaCalls.slice(0, 2).map((c) => c.body.model)).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
    expect(gemmaCalls[2].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent");
    expect(aiUsage().lastProvider).toBe("gemma");
  });

  it("counts Gemma as configured exactly when the Gemini key is set, and honours GEMMA_MODEL as the only model", async () => {
    expect(aiProviderStatus().providers.find((p) => p.id === "gemma")!.configured).toBe(false);
    withKeys("GEMINI");
    expect(aiProviderStatus().providers.find((p) => p.id === "gemma")!.configured).toBe(true);
    process.env.GEMMA_MODEL = "gemma-test";
    const calls = stubProviders({ gemini: { status: 429 } });
    expect(await testProvider("gemma")).toMatchObject({ ok: false, reason: "rate limited (429)" });
    expect(calls.map((c) => c.url)).toEqual(["https://generativelanguage.googleapis.com/v1beta/models/gemma-test:generateContent"]);
    expect(calls[0].body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(400); // Gemma thinks before answering
    expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" }); // thinking down: a live test took 39.5s with it on
    expect(calls[0].body.reasoning_effort).toBeUndefined(); // the OpenAI-compat switch Google ignored is gone
  });

  it("reads Gemma's native answer parts without its thinking, counts its tokens, and falls to the smaller model on an empty answer", async () => {
    withKeys("GEMINI");
    const calls = stubProviders({ gemini: [{ status: 429 }, { status: 429 }, { status: 200, text: JSON.stringify({ reply: "أهلاً", complaint: false, handoff: false }) }] });
    const result = await generateResponderReply({ message: "hi" });
    expect(result).toMatchObject({ reply: "أهلاً", provider: "gemma", model: "gemma-4-31b-it", promptTokens: 12, completionTokens: 7 });
    expect(calls[2].url).toContain("gemma-4-31b-it:generateContent");
    expect((calls[2].init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-gemini-key");

    const emptyFirst = stubProviders({ gemini: [{ status: 200, text: "   " }, { status: 200, text: "ok" }] });
    expect(await testProvider("gemma")).toMatchObject({ ok: true });
    expect(emptyFirst.map((c) => c.url)).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent",
      "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-26b-a4b-it:generateContent",
    ]);
  });

  it("gives Groq's gpt-oss fallbacks thinking room, and an env model replaces the whole list", async () => {
    withKeys("GROQ");
    const calls = stubProviders({ groq: [{ status: 429 }, { status: 200, text: "ok" }] });
    expect(await testProvider("groq")).toMatchObject({ ok: true });
    expect(calls.map((c) => c.body.model)).toEqual(["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]);
    expect(calls[1].body.max_tokens).toBeGreaterThanOrEqual(400);
    expect(calls[1].body.reasoning_effort).toBe("low");

    process.env.GROQ_MODEL = "groq-test";
    const single = stubProviders({ groq: { status: 429 } });
    expect(await testProvider("groq")).toMatchObject({ ok: false });
    expect(single.map((c) => c.body.model)).toEqual(["groq-test"]);
  });

  it("reaches Requesty with its own key, address and model once its key is set", async () => {
    expect(await testProvider("requesty")).toEqual({ ok: false, reason: "no key set", ms: 0 });
    withKeys("REQUESTY");
    const calls = stubProviders({ requesty: { status: 200, text: "ok" } });
    expect(await testProvider("requesty")).toMatchObject({ ok: true });
    expect(calls[0].url).toBe("https://router.requesty.ai/v1/chat/completions");
    expect(calls[0].body.model).toBe("google/gemma-4-31b-it");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer test-requesty-key");
  });
});

describe("Every switch is recorded in the database and shown to the admin", () => {
  it("counts each provider's attempt durably, and GET /admin/ai-status lists them all", async () => {
    withKeys("GROQ", "GEMINI");
    stubProviders({ gemini: { status: 500 }, groq: { status: 200, text: "complaint" } });
    const read = (provider: string) => prisma.aiProviderUsage.findUnique({ where: { provider } });
    // earlier tests' counter writes are fire-and-forget: let them land before taking the starting point
    await new Promise((r) => setTimeout(r, 400));
    const before = { groq: await read("groq"), gemini: await read("gemini") };
    await classifyIntent("this is broken");
    for (let i = 0; i < 60; i++) {
      const [g, q] = [await read("gemini"), await read("groq")];
      if ((g?.failures ?? 0) > (before.gemini?.failures ?? 0) && (q?.successes ?? 0) > (before.groq?.successes ?? 0)) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect((await read("gemini"))!.failures).toBeGreaterThan(before.gemini?.failures ?? 0);
    expect((await read("groq"))!.successes).toBeGreaterThan(before.groq?.successes ?? 0);

    const email = uniqueEmail("aiprovadmin");
    await request(app).post("/auth/register").send({ email, password: "correct-horse-battery-staple", fullName: "AI Admin" });
    await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
    const login = await request(app).post("/auth/login").send({ email, password: "correct-horse-battery-staple" });
    const res = await request(app).get("/admin/ai-status").set("Authorization", `Bearer ${login.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.providers.map((p: { id: string }) => p.id)).toEqual(["gemini", "cloudflare", "groq", "gemma", "openrouter", "requesty", "zai", "cerebras", "sambanova", "mistral", "together", "huggingface", "deepseek", "openai", "anthropic"]);
    expect(res.body.providers.find((p: { id: string }) => p.id === "gemini")).toMatchObject({ configured: true, lastError: "provider error (500)" });
    expect(Object.keys(res.body.usage).sort()).toEqual(["anthropic", "cerebras", "cloudflare", "deepseek", "gemini", "gemma", "groq", "huggingface", "lastProvider", "lastUsedAt", "mistral", "openai", "openrouter", "requesty", "sambanova", "together", "zai"]);
    expect(res.body.usageTotals.groq.successes).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toContain("test-groq-key");
  });
});
