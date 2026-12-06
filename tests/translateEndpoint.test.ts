import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import request from "supertest";

// The AI is a tiny dictionary here: the website's safety net is tested without a key.
const calls: string[][] = [];
vi.mock("../src/services/ai.service", async (original) => ({
  ...(await original<typeof import("../src/services/ai.service")>()),
  translateBatch: vi.fn(async (texts: string[], target: string) => {
    calls.push(texts);
    return texts.map((t) => (target === "English" && t === "ردود ثابتة بلا حد" ? "Unlimited fixed replies" : t === "بي بال PayPal" ? t : null));
  }),
}));

import { app } from "../src/server";
import { prisma } from "../src/prisma";

afterAll(async () => { await prisma.$disconnect(); });
beforeEach(async () => { calls.length = 0; await prisma.contentTranslation.deleteMany(); });

describe("the website's translation safety net", () => {
  it("translates a text left in Arabic on an English page, once, and serves it from the cache after", async () => {
    const first = await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد", "PayPal"] });
    expect(first.status).toBe(200);
    expect(first.body.translations).toEqual({ "ردود ثابتة بلا حد": "Unlimited fixed replies" });
    const again = await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد"] });
    expect(again.body.translations).toEqual({ "ردود ثابتة بلا حد": "Unlimited fixed replies" });
    expect(calls.length).toBe(1);
  });

  it("refuses an unknown language quietly and a bad request loudly", async () => {
    expect((await request(app).post("/i18n/translate").send({ lang: "xx", texts: ["نص"] })).body.translations).toEqual({});
    expect((await request(app).post("/i18n/translate").send({ lang: "en", texts: [] })).status).toBe(400);
  });
});

describe("a text the AI leaves as it is", () => {
  it("is remembered as done, so the AI is asked once only", async () => {
    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["بي بال PayPal"] });
    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["بي بال PayPal"] });
    expect(calls.length).toBe(1);
  });
});
