import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { parseMetaWebhook } from "../src/services/channels/meta.driver";
import { STORY_MENTION_TEXT } from "../src/services/channels/types";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;

const instagram = (message: Record<string, unknown>) => ({ object: "instagram", entry: [{ id: "ig-page", messaging: [{ sender: { id: "cust1" }, message: { mid: "m1", ...message } }] }] });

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

describe("Instagram stories in a delivery", () => {
  it("recognises an answer to a story and a story that mentions the account", () => {
    const reply = parseMetaWebhook(instagram({ text: "I love it!", reply_to: { story: { id: "s1", url: "https://x" } } }))[0].message;
    expect(reply).toMatchObject({ text: "I love it!", story: "reply" });
    expect(reply.unsupported).toBeUndefined();

    const mention = parseMetaWebhook(instagram({ attachments: [{ type: "story_mention", payload: { url: "https://x" } }] }))[0].message;
    expect(mention).toMatchObject({ story: "mention" });
    expect(mention.unsupported).toBeUndefined();
    expect(mention.text).toBe(STORY_MENTION_TEXT);

    // an ordinary message and a picture are what they were
    const plain = parseMetaWebhook(instagram({ text: "hello" }))[0].message;
    expect(plain.story).toBeUndefined();
    const picture = parseMetaWebhook(instagram({ attachments: [{ type: "image", payload: { url: "https://scontent.cdninstagram.com/a.jpg" } }] }))[0].message;
    expect(picture).toMatchObject({ unsupported: true });
    expect(picture.story).toBeUndefined();
    // Facebook never has stories this way
    expect(parseMetaWebhook({ object: "page", entry: [{ id: "p", messaging: [{ sender: { id: "c" }, message: { mid: "x", text: "hi", reply_to: { story: { id: "1" } } } }] }] })[0].message.story).toBeUndefined();
  });
});

async function owner() {
  const email = uniqueEmail("story");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Story Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `story ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  await request(app).post("/responder/rules").set(auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" });
  const say = async (extra: Record<string, unknown>) => {
    sent.length = 0;
    const row = await handleIncoming(connection, { conversationRef: "dm:cust1", authorName: "Rana", externalId: newId(), text: "", ...extra } as any);
    return { row, out: [...sent] };
  };
  return { id, auth, say };
}

describe("What the responder does with them", () => {
  it("answers an answer to a story like any message, and the owner sees it was one", async () => {
    const o = await owner();
    const r = await o.say({ text: "what is the price?", story: "reply" });
    expect(r.row).toMatchObject({ status: "SENT", reply: "Five dollars", message: "↩️ what is the price?" });
  });

  it("thanks someone who mentions the account in a story, once per mention, with the owner's own words; nothing waits for a person", async () => {
    const o = await owner();
    // no thank-you set: recorded, nothing sent, nothing waiting
    const quiet = await o.say({ text: STORY_MENTION_TEXT, story: "mention" });
    expect(quiet.row).toMatchObject({ status: "SKIPPED", reason: "story_mention" });
    expect(quiet.out).toEqual([]);

    expect((await request(app).patch("/responder/profile").set(o.auth).send({ storyMentionReply: "Thank you {name} for the mention!" })).body.storyMentionReply).toBe("Thank you {name} for the mention!");
    const thanked = await o.say({ text: STORY_MENTION_TEXT, story: "mention" });
    expect(thanked.row).toMatchObject({ status: "SENT", reason: "story_mention", reply: "Thank you Rana for the mention!" });
    expect(thanked.out).toEqual(["Thank you Rana for the mention!"]);
  });
});
