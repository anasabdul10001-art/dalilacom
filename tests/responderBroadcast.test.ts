import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { isStopRequest } from "../src/lib/stopWords";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: { chat: string; text: string }[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push({ chat: String(body.chat_id), text: body.text });
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderBroadcast.deleteMany({ where: { userId: { in: created } } });
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("broadcast");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Broadcast Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `bc ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  const say = (text: string, chat: string) => handleIncoming(connection, { conversationRef: chat, authorName: "Sami", text, externalId: newId() });
  return { id, auth, connection, say };
}

describe("Stop words", () => {
  it("recognises a request to stop in the platform's languages, and only that", () => {
    for (const t of ["stop", "STOP", "Stopp", "إيقاف", "ايقاف", "الغاء الاشتراك", "стоп", "стій"]) expect(isStopRequest(t), t).toBe(true);
    for (const t of ["don't stop", "كم السعر", "stop the delivery please", "hello"]) expect(isStopRequest(t), t).toBe(false);
  });
});

describe("Broadcasts", () => {
  it("reach the customers who wrote, add how to stop, skip those who stopped, and are limited per day", async () => {
    const o = await owner();
    await o.say("مرحبا", "a1");
    await o.say("hello", "a2");
    await o.say("stop", "a3"); // opts out; is told it is done
    expect(sent.some((m) => m.chat === "a3" && /Broadcast messages to you have been stopped|تم إيقاف الرسائل الجماعية/.test(m.text))).toBe(true);
    await prisma.responderContact.updateMany({ where: { userId: o.id, conversationRef: "a1" }, data: { tags: ["vip"] } });

    const preview = await request(app).get("/responder/broadcasts").set(o.auth);
    expect(preview.body).toMatchObject({ recipients: 2, skipped: 1 });
    expect((await request(app).get("/responder/broadcasts?tag=vip").set(o.auth)).body.recipients).toBe(1);

    sent.length = 0;
    const res = await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "عرض اليوم: حسم على كل شيء" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ sent: 2, failed: 0, skipped: 1 });
    const got = sent.filter((m) => m.text.includes("عرض اليوم"));
    expect(got.map((m) => m.chat).sort()).toEqual(["a1", "a2"]);
    expect(got[0].text).toContain("إيقاف");

    await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "two" });
    await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "three" });
    const over = await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "four" });
    expect(over.status).toBe(429);
  });

  it("refuse an empty message, and a send when nobody can receive it", async () => {
    const o = await owner();
    expect((await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "  " })).status).toBe(400);
    expect((await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "hi" })).status).toBe(409);
  });

  it("appear in the report with the customer list and the daily counts", async () => {
    const o = await owner();
    await o.say("hi", "b1");
    await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "news" });
    const stats = (await request(app).get("/responder/stats").set(o.auth)).body;
    expect(stats.customers).toMatchObject({ total: 1, optedOut: 0 });
    expect(stats.broadcasts).toMatchObject({ count: 1, delivered: 1 });
    expect(stats.perDay).toHaveLength(30);
    expect(stats.total).toBeGreaterThanOrEqual(1);
    expect(stats.byAccount[0].count).toBeGreaterThanOrEqual(1);
  });
});
