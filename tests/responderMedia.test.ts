import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

vi.mock("../src/services/ai.service", async (original) => ({
  ...(await original<typeof import("../src/services/ai.service")>()),
  describeChatImage: vi.fn(),
  transcribeAudio: vi.fn(),
  visionAvailable: () => true,
  transcriptionAvailable: () => true,
}));

import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { telegramDriver, telegramSecret } from "../src/services/channels/telegram.driver";
import { describeChatImage, transcribeAudio } from "../src/services/ai.service";
import { sniffImageMime, isMetaMediaUrl } from "../src/lib/mediaDownload";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
const downloads: string[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    if (String(url).includes("/getFile")) return new Response(JSON.stringify({ ok: true, result: { file_path: "files/x.bin", file_size: 500 } }));
    if (String(url).includes("/file/bot")) { downloads.push(String(url)); return new Response(new Uint8Array(String(url).endsWith("voice.oga") ? Buffer.alloc(300, 2) : String(url).endsWith("bad.jpg") ? Buffer.from("not a picture at all") : JPEG)); }
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
beforeEach(() => { vi.mocked(describeChatImage).mockReset(); vi.mocked(transcribeAudio).mockReset(); downloads.length = 0; });
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner(withAi = true, aiReplyLimit = 100) {
  const email = uniqueEmail("media");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Media Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `media ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: withAi, aiReplyLimit: withAi ? aiReplyLimit : 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  await request(app).post("/responder/rules").set(auth).send({ name: "shirt", keywords: ["shirt"], replyTemplate: "We have it in blue too" });
  await request(app).post("/responder/rules").set(auth).send({ name: "price", keywords: ["سعر"], replyTemplate: "Five dollars" });
  const incoming = async (telegramMessage: Record<string, unknown>) => {
    const parsed = telegramDriver.parseIncoming({ message: { message_id: Number(newId().slice(-8)), chat: { id: 4242 }, from: { first_name: "Sami" }, ...telegramMessage } }, { "x-telegram-bot-api-secret-token": telegramSecret(connection.hookToken) }, { credentials: {}, hookToken: connection.hookToken, channelConfig: {} });
    expect(parsed).not.toBeNull();
    sent.length = 0;
    const row = await handleIncoming(connection, { ...parsed!, externalId: newId() });
    return { row, out: [...sent] };
  };
  const turnOn = () => request(app).patch("/responder/profile").set(auth).send({ mediaUnderstanding: true });
  return { id, auth, incoming, turnOn };
}

describe("What a picture really is", () => {
  it("is told by its first bytes, and Meta's own hosts only", () => {
    expect(sniffImageMime(JPEG)).toBe("image/jpeg");
    expect(sniffImageMime(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]))).toBe("image/png");
    expect(sniffImageMime(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(8)]))).toBe("image/webp");
    expect(sniffImageMime(Buffer.from("<html>not a picture</html>"))).toBeNull();
    expect(isMetaMediaUrl("https://scontent.xx.fbcdn.net/v/a.jpg")).toBe(true);
    expect(isMetaMediaUrl("https://lookaside.fbsbx.com/x")).toBe(true);
    for (const bad of ["http://scontent.xx.fbcdn.net/a.jpg", "https://evil.example/a.jpg", "https://fbcdn.net.evil.example/a", "https://user:pw@scontent.fbcdn.net/a", "not a url"]) expect(isMetaMediaUrl(bad), bad).toBe(false);
  });
});

describe("The AI looking at pictures and listening to voice notes", () => {
  it("does nothing until the owner turns it on: a person looks at the picture", async () => {
    const o = await owner();
    const r = await o.incoming({ photo: [{ file_id: "small", file_size: 100 }, { file_id: "big", file_size: 4000 }] });
    expect(r.row).toMatchObject({ status: "NEEDS_REVIEW", reason: "unsupported_content" });
    expect(downloads).toHaveLength(0);
    expect(describeChatImage).not.toHaveBeenCalled();
  });

  it("describes a picture, answers it as a message, and shows the owner what it saw (the file is not kept)", async () => {
    const o = await owner();
    expect((await o.turnOn()).body.mediaUnderstanding).toBe(true);
    expect((await request(app).get("/responder/status").set(o.auth)).body.canUnderstandMedia).toBe(true);
    vi.mocked(describeChatImage).mockResolvedValue("a red shirt with a torn sleeve");
    const r = await o.incoming({ photo: [{ file_id: "small", file_size: 100 }, { file_id: "big", file_size: 4000 }] });
    expect(r.row).toMatchObject({ status: "SENT", reply: "We have it in blue too", message: "🖼 a red shirt with a torn sleeve" });
    expect(r.out).toContain("We have it in blue too");
    expect(vi.mocked(describeChatImage).mock.calls[0][0].mime).toBe("image/jpeg");
  });

  it("writes out a voice note and answers it in the customer's language", async () => {
    const o = await owner();
    await o.turnOn();
    vi.mocked(transcribeAudio).mockResolvedValue("كم سعر القميص؟");
    const r = await o.incoming({ voice: { file_id: "voice1", duration: 6, mime_type: "audio/ogg" } });
    expect(r.row).toMatchObject({ status: "SENT", reply: "Five dollars", message: "🎤 كم سعر القميص؟" });
    expect(vi.mocked(transcribeAudio).mock.calls[0][1]).toBe("audio/ogg");
  });

  it("leaves it to a person when it cannot be read: no AI plan, quota used up, a file that is no picture, a long voice note, no answer from the AI", async () => {
    const basic = await owner(false);
    await basic.turnOn();
    vi.mocked(describeChatImage).mockResolvedValue("anything");
    expect((await basic.incoming({ photo: [{ file_id: "p", file_size: 100 }] })).row.reason).toBe("unsupported_content");

    const used = await owner(true, 1);
    await used.turnOn();
    await prisma.responderSubscription.update({ where: { userId: used.id }, data: { aiRepliesUsed: 1, aiPeriodStart: new Date() } });
    expect((await used.incoming({ photo: [{ file_id: "p", file_size: 100 }] })).row.reason).toBe("unsupported_content");

    const o = await owner();
    await o.turnOn();
    // the bytes are not a picture (the mock serves text for this address)
    vi.mocked(fetch as any).mockImplementationOnce(async () => new Response(JSON.stringify({ ok: true, result: { file_path: "files/bad.jpg", file_size: 20 } })));
    expect((await o.incoming({ photo: [{ file_id: "p", file_size: 100 }] })).row.reason).toBe("unsupported_content");
    expect((await o.incoming({ voice: { file_id: "long", duration: 900 } })).row.reason).toBe("unsupported_content"); // too long: not even fetched
    vi.mocked(describeChatImage).mockResolvedValue(null);
    expect((await o.incoming({ photo: [{ file_id: "p", file_size: 100 }] })).row.reason).toBe("unsupported_content");
  });

  it("is offered only to an account with an AI plan", async () => {
    const basic = await owner(false);
    expect((await request(app).get("/responder/status").set(basic.auth)).body.canUnderstandMedia).toBe(false);
  });
});
