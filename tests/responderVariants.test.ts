import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming, pickWording } from "../src/services/responder.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
let seq = 0;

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

describe("Reply wordings", () => {
  it("picks one of the main text and its variants", () => {
    expect(pickWording("a", ["b", "c"], () => 0)).toBe("a");
    expect(pickWording("a", ["b", "c"], () => 0.5)).toBe("b");
    expect(pickWording("a", ["b", "c"], () => 0.99)).toBe("c");
    expect(pickWording("a", [], () => 0.9)).toBe("a");
    expect(pickWording("a", ["  "], () => 0.9)).toBe("a");
  });

  it("a rule keeps its variants, a small edit does not clear them, and every reply is one of the wordings", async () => {
    const email = uniqueEmail("variants");
    const password = "correct-horse-battery-staple";
    await request(app).post("/auth/register").send({ email, password, fullName: "Variants" });
    const login = await request(app).post("/auth/login").send({ email, password });
    const id = login.body.user.id as string;
    created.push(id);
    const auth = { Authorization: `Bearer ${login.body.token}` };
    const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `v ${Date.now()}${++seq}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
    expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
    const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
    const connection = await prisma.channelConnection.create({
      data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
      include: { channel: true },
    });
    const made = await request(app).post("/responder/rules").set(auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars", replyVariants: ["Only five dollars", "It costs five dollars"] });
    expect(made.status).toBe(201);
    expect(made.body.replyVariants).toHaveLength(2);
    expect((await request(app).post("/responder/rules").set(auth).send({ name: "x", keywords: ["x"], replyTemplate: "t", replyVariants: ["1", "2", "3", "4", "5", "6"] })).status).toBe(400);
    const edited = await request(app).patch(`/responder/rules/${made.body.id}`).set(auth).send({ priority: 3 });
    expect(edited.body.replyVariants).toHaveLength(2);

    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      sent.length = 0;
      await handleIncoming(connection, { conversationRef: `chat-${i}`, authorName: "S", text: "what is the price", externalId: `v${Date.now()}${i}` });
      const reply = sent.find((t) => /dollars/.test(t));
      expect(reply).toBeTruthy();
      seen.add(["Five dollars", "Only five dollars", "It costs five dollars"].find((w) => reply!.includes(w)) ?? "other");
    }
    expect(seen.has("other")).toBe(false);
    expect(seen.size).toBeGreaterThan(1);
  });
});
