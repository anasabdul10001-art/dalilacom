import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { sendFollowUp, sendDueFollowUps } from "../src/services/responderFollowUp.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("followup");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Follow Up" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `fu ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  await request(app).post("/responder/rules").set(auth).send({ name: "hi", keywords: ["hello"], replyTemplate: "Hi there" });
  const say = (chat: string, text = "hello") => handleIncoming(connection, { conversationRef: chat, authorName: "Sami", text, externalId: newId() });
  const contact = (chat: string) => prisma.responderContact.findFirstOrThrow({ where: { userId: id, conversationRef: chat } });
  const due = (chat: string) => prisma.responderContact.updateMany({ where: { userId: id, conversationRef: chat }, data: { followUpAt: new Date(Date.now() - 1000) } });
  return { id, auth, say, contact, due };
}

describe("Follow-ups", () => {
  it("do nothing while the switch is off", async () => {
    const o = await owner();
    await o.say("c1");
    expect((await o.contact("c1")).followUpAt).toBeNull();
  });

  it("are saved with their settings, scheduled after an answer, and sent once when the customer stays quiet", async () => {
    const o = await owner();
    const saved = await request(app).patch("/responder/profile").set(o.auth).send({ followUpEnabled: true, followUpHours: 2, followUpMessage: "Hi {name}, still there?" });
    expect(saved.body).toMatchObject({ followUpEnabled: true, followUpHours: 2, followUpMessage: "Hi {name}, still there?" });
    expect((await request(app).patch("/responder/profile").set(o.auth).send({ followUpHours: 40 })).status).toBe(400);

    await o.say("c2");
    const scheduled = (await o.contact("c2")).followUpAt!;
    expect(scheduled.getTime()).toBeGreaterThan(Date.now() + 100 * 60 * 1000);
    expect(scheduled.getTime()).toBeLessThan(Date.now() + 125 * 60 * 1000);

    expect(await sendFollowUp((await o.contact("c2")).id)).toBe("not_due");
    await o.due("c2");
    sent.length = 0;
    expect(await sendFollowUp((await o.contact("c2")).id)).toBe("sent");
    expect(sent).toEqual(["Hi Sami, still there?"]);
    expect((await o.contact("c2")).followUpAt).toBeNull();
    expect(await sendFollowUp((await o.contact("c2")).id)).toBe("not_due"); // never twice
  });

  it("are cancelled when the customer writes again, when the owner writes, or when they asked to stop; the standard text follows the customer's language", async () => {
    const o = await owner();
    await request(app).patch("/responder/profile").set(o.auth).send({ followUpEnabled: true, followUpHours: 1 });

    await o.say("c3");
    await o.say("c3", "hello again"); // answered again: a new time, still one follow-up
    expect((await o.contact("c3")).followUpAt).not.toBeNull();

    const chat = await o.contact("c3");
    await request(app).post(`/responder/conversations/${chat.id}/send`).set(o.auth).send({ reply: "I am here" });
    expect((await o.contact("c3")).followUpAt).toBeNull();

    await o.say("c4");
    await prisma.responderContact.updateMany({ where: { userId: o.id, conversationRef: "c4" }, data: { optedOut: true } });
    await o.due("c4");
    expect(await sendFollowUp((await o.contact("c4")).id)).toBe("dropped");

    await o.say("c5", "hello"); // standard text, English
    await o.due("c5");
    sent.length = 0;
    expect(await sendDueFollowUps()).toMatchObject({ sent: expect.any(Number) });
    expect(sent.some((t) => /still need help/i.test(t))).toBe(true);
    const logged = await prisma.responderInteraction.findFirst({ where: { userId: o.id, reason: "follow_up" } });
    expect(logged).toBeTruthy();
  });
});
