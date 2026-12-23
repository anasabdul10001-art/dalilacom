import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { parseMetaDeletions, parseMetaEchoes, parseMetaWebhook } from "../src/services/channels/meta.driver";
import { DELETED_TEXT } from "../src/services/channels/types";
import { uniqueEmail } from "./helpers";

const SECRET = "test-meta-app-secret";
process.env.META_APP_SECRET = SECRET;
const IG = `9${Date.now()}`;
const CUSTOMER = `c${Date.now()}`;
const REF = `dm:${CUSTOMER}`;
let userId = "";
let connectionId = "";
let auth: Record<string, string>;
let seq = 0;
const sent: string[] = [];
let release: (() => void) | null = null; // holds back the next reply while set
let hold: Promise<void> | null = null;

const event = (...messages: Record<string, unknown>[]) => ({ object: "instagram", entry: [{ id: IG, messaging: messages.map((message) => ({ sender: { id: CUSTOMER }, recipient: { id: IG }, message })) }] });
async function deliver(payload: unknown) {
  const raw = JSON.stringify(payload);
  const signature = "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  const res = await request(app).post("/hooks/meta").set("content-type", "application/json").set("x-hub-signature-256", signature).send(raw);
  expect(res.status).toBe(200);
}
const newMid = () => `mid-${Date.now()}-${++seq}`;
const row = (externalId: string) => prisma.responderInteraction.findUnique({ where: { connectionId_externalId: { connectionId, externalId } } });
const contact = () => prisma.responderContact.findUniqueOrThrow({ where: { connectionId_conversationRef: { connectionId, conversationRef: REF } } });

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    if (init?.method === "POST") {
      if (hold) await hold;
      sent.push(String(init.body));
    }
    return new Response(JSON.stringify({ id: "ok" }));
  }));
  const channel = await prisma.socialChannel.upsert({ where: { key: "instagram" }, update: { driver: "INSTAGRAM", isEnabled: true }, create: { key: "instagram", name: "Instagram", driver: "INSTAGRAM", isEnabled: true } });
  const email = uniqueEmail("unsend");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Unsend Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  userId = login.body.user.id;
  auth = { Authorization: `Bearer ${login.body.token}` };
  expect((await request(app).post("/responder/activate").set(auth)).status).toBe(201);
  const connection = await prisma.channelConnection.create({
    data: { userId, channelId: channel.id, externalAccountId: IG, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ instagramAccountId: IG, pageId: "1", accessToken: "t", pageAccessToken: "t" }) },
  });
  connectionId = connection.id;
  expect((await request(app).post("/responder/rules").set(auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" })).status).toBe(201);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId } });
  await prisma.$disconnect();
});

describe("A deletion in a delivery", () => {
  it("is told apart from a message and from what the business wrote", () => {
    const body = event({ mid: "m1", is_deleted: true });
    expect(parseMetaDeletions(body)).toEqual([{ accountId: IG, externalId: "m1" }]);
    expect(parseMetaWebhook(body)).toEqual([]);
    expect(parseMetaEchoes(event({ mid: "m2", is_echo: true, is_deleted: true }), "1")).toEqual([]);
    expect(parseMetaDeletions(event({ mid: "m3", text: "hello" }))).toEqual([]);
    expect(parseMetaDeletions({ object: "whatsapp_business_account", entry: [] })).toEqual([]);
  });
});

describe("What the customer took back", () => {
  it("is gone from the conversation, the inbox, the notification and the customer's details, and waits for nobody", async () => {
    const mid = newMid();
    await deliver(event({ mid, text: "This is a scam, call me +4915112345678 or rana@example.test" }));
    expect(await row(mid)).toMatchObject({ status: "NEEDS_REVIEW" });
    expect(await contact()).toMatchObject({ phone: "+4915112345678", email: "rana@example.test" });
    expect(await prisma.notification.count({ where: { userId, body: { contains: "scam" } } })).toBe(1);

    await deliver(event({ mid, is_deleted: true }));
    expect(await row(mid)).toMatchObject({ message: DELETED_TEXT, status: "SKIPPED", reason: "message_deleted" });
    expect(await contact()).toMatchObject({ phone: null, email: null });
    expect(await prisma.notification.count({ where: { userId, body: { contains: "scam" } } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId, body: { contains: DELETED_TEXT } } })).toBe(1);
    const seen = JSON.stringify([
      (await request(app).get("/responder/inbox").set(auth)).body,
      (await request(app).get("/responder/conversations").set(auth)).body,
      (await request(app).get(`/responder/conversations/${(await contact()).id}`).set(auth)).body,
    ]);
    expect(seen).not.toContain("scam");
    // a reader in another language gets the placeholder in theirs (the Android app shows it as it comes)
    const english = (await request(app).get(`/responder/conversations/${(await contact()).id}?lang=en`).set(auth)).body;
    expect(english.messages[0].message).toBe("[Deleted message]");
    expect((await request(app).get("/responder/conversations?lang=en").set(auth)).body.conversations[0].preview).toBe("[Deleted message]");
    expect((await request(app).get("/responder/inbox?lang=en").set(auth)).body[0].message).toBe("[Deleted message]");
  });

  it("keeps the business's own answer and the other messages, and a repeated deletion changes nothing", async () => {
    const [first, second] = [newMid(), newMid()];
    await deliver(event({ mid: first, text: "what is the price?" }));
    await deliver(event({ mid: second, text: "price of the other one?" }));
    await deliver(event({ mid: first, is_deleted: true }));
    await deliver(event({ mid: first, is_deleted: true }));
    expect(await row(first)).toMatchObject({ message: DELETED_TEXT, status: "SENT" });
    expect((await row(first))!.reply).toContain("Five dollars");
    expect(await row(second)).toMatchObject({ message: "price of the other one?", status: "SENT" });
  });

  it("is not answered or kept when the deletion comes first, or in the same delivery", async () => {
    const [early, together] = [newMid(), newMid()];
    sent.length = 0;
    await deliver(event({ mid: early, is_deleted: true }));
    await deliver(event({ mid: early, text: "price please" }));
    await deliver(event({ mid: together, text: "price please" }, { mid: together, is_deleted: true }));
    expect(await row(early)).toBeNull();
    expect(await row(together)).toBeNull();
    expect(sent).toEqual([]);
  });

  it("is removed even when it is deleted while the answer is being written", async () => {
    const mid = newMid();
    hold = new Promise((resolve) => { release = resolve; });
    sent.length = 0;
    const answering = deliver(event({ mid, text: "price now?" }));
    await new Promise((resolve) => setTimeout(resolve, 700));
    const deleting = deliver(event({ mid, is_deleted: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    release!();
    hold = null;
    await Promise.all([answering, deleting]);
    expect(await row(mid)).toMatchObject({ message: DELETED_TEXT });
  });

  it("goes from the answers of a multi-step conversation too, and from an account that is switched off", async () => {
    const mid = newMid();
    await deliver(event({ mid, text: "Damascus" }));
    const flow = await prisma.responderFlow.create({ data: { userId, name: "Order", keywords: ["order"], steps: [] } });
    const run = await prisma.responderFlowRun.create({ data: { userId, flowId: flow.id, connectionId, conversationRef: REF, authorName: "R", answers: [{ question: "City?", answer: "Damascus" }, { question: "Size?", answer: "L" }], status: "DONE" } });
    const notice = await prisma.notification.create({ data: { userId, type: "SYSTEM", title: "Order", body: "R\nCity?: Damascus\nSize?: L", data: { kind: "RESPONDER", flowConversationRef: REF } } });
    await prisma.channelConnection.update({ where: { id: connectionId }, data: { isActive: false } });
    await deliver(event({ mid, is_deleted: true }));
    expect((await prisma.responderFlowRun.findUniqueOrThrow({ where: { id: run.id } })).answers).toEqual([{ question: "City?", answer: DELETED_TEXT }, { question: "Size?", answer: "L" }]);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } })).body).toBe(`R\nCity?: ${DELETED_TEXT}\nSize?: L`);
    expect(await row(mid)).toMatchObject({ message: DELETED_TEXT });
  });
});
