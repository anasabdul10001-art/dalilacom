import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: { chat: string; text: string }[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const password = "correct-horse-battery-staple";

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
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function account(prefix: string) {
  const email = uniqueEmail(prefix);
  await request(app).post("/auth/register").send({ email, password, fullName: `Acc ${prefix}` });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

/** An owner who only uses the auto-responder (no accounting plan), with a Telegram connection. */
async function owner() {
  const o = await account("teamboss");
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `team ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(o.auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: o.id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  const say = (chat: string, text: string) => handleIncoming(connection, { conversationRef: chat, authorName: "Customer " + chat, text, externalId: newId() });
  const contactOf = (chat: string) => prisma.responderContact.findFirstOrThrow({ where: { userId: o.id, conversationRef: chat } });
  return { ...o, say, contactOf };
}

/** A staff member with the given role who accepted the invitation. */
async function staffMember(boss: Awaited<ReturnType<typeof owner>>, role: string, name = "Lina") {
  const worker = await account("teamworker");
  const made = await request(app).post("/business-staff").set(boss.auth).send({ name, role });
  expect(made.status).toBe(201);
  const code = (await request(app).post(`/business-staff/${made.body.id}/invite`).set(boss.auth)).body.code;
  expect((await request(app).post("/business-staff/accept").set(worker.auth).send({ code })).status).toBe(200);
  return { ...worker, staffId: made.body.id as string, as: { ...worker.auth, "X-Business-Owner": boss.id } };
}

describe("The team that answers the customers", () => {
  it("lets an owner who only uses the responder add staff, and shows a support member the owner's conversations only", async () => {
    const boss = await owner();
    await boss.say("a1", "hello");
    const lina = await staffMember(boss, "SUPPORT");

    const list = await request(app).get("/responder/conversations").set(lina.as);
    expect(list.status).toBe(200);
    expect(list.body.conversations.map((c: any) => c.authorName)).toEqual(["Customer a1"]);
    // without the header it is their own (empty) account
    expect((await request(app).get("/responder/conversations").set(lina.auth)).body.conversations).toEqual([]);

    const team = (await request(app).get("/responder/team").set(lina.as)).body;
    expect(team).toMatchObject({ me: lina.staffId, isOwner: false });
    expect(team.staff.map((s: any) => s.name)).toEqual(["Lina"]);
    expect((await request(app).get("/responder/team").set(boss.auth)).body).toMatchObject({ me: null, isOwner: true });
  });

  it("gives a support member the conversations and nothing else of the owner's responder", async () => {
    const boss = await owner();
    await boss.say("b1", "hello");
    await request(app).post("/responder/rules").set(boss.auth).send({ name: "secret", keywords: ["x"], replyTemplate: "r" });
    const lina = await staffMember(boss, "SUPPORT");
    const chat = await boss.contactOf("b1");

    // these routes are not open to staff: with the header they answer as the staff member's own, empty, account
    expect((await request(app).get("/responder/rules").set(lina.as)).body).toEqual([]);
    expect((await request(app).delete(`/responder/conversations/${chat.id}`).set(lina.as)).status).toBe(404);
    expect((await request(app).get("/responder/conversations/export.csv").set(lina.as)).text).not.toContain("Customer b1");
    expect((await request(app).post("/responder/broadcasts").set(lina.as).send({ text: "hi" })).status).not.toBe(201);
    expect(await prisma.responderContact.count({ where: { userId: boss.id } })).toBe(1);

    // another role gets nothing of the conversations either
    const cashier = await staffMember(boss, "CASHIER", "Omar");
    expect((await request(app).get("/responder/conversations").set(cashier.as)).status).toBe(403);
    // and a stranger never
    const stranger = await account("teamstranger");
    expect((await request(app).get("/responder/conversations").set({ ...stranger.auth, "X-Business-Owner": boss.id })).status).toBe(403);
  });

  it("assigns a conversation: the owner to anyone, a staff member only to themselves; replies carry the staff name", async () => {
    const boss = await owner();
    await boss.say("c1", "hello");
    await boss.say("c2", "hello");
    const lina = await staffMember(boss, "SUPPORT", "Lina");
    const omar = await staffMember(boss, "SUPPORT", "Omar");
    const c1 = await boss.contactOf("c1");
    const c2 = await boss.contactOf("c2");

    const given = await request(app).post(`/responder/conversations/${c1.id}/assign`).set(boss.auth).send({ staffId: lina.staffId });
    expect(given.body.assignedStaffId).toBe(lina.staffId);
    expect(await prisma.notification.count({ where: { userId: lina.id, title: "محادثة أُسندت إليك" } })).toBe(1);
    expect((await request(app).post(`/responder/conversations/${c1.id}/assign`).set(boss.auth).send({ staffId: crypto.randomUUID() })).status).toBe(400);

    // a staff member cannot hand work to someone else, nor release someone else's
    expect((await request(app).post(`/responder/conversations/${c2.id}/assign`).set(lina.as).send({ staffId: omar.staffId })).status).toBe(403);
    expect((await request(app).post(`/responder/conversations/${c1.id}/assign`).set(omar.as).send({ staffId: null })).status).toBe(403);
    // but takes a free one for themselves
    expect((await request(app).post(`/responder/conversations/${c2.id}/assign`).set(omar.as).send({ staffId: omar.staffId })).body.assignedStaffId).toBe(omar.staffId);

    const mine = await request(app).get(`/responder/conversations?assigned=${lina.staffId}`).set(lina.as);
    expect(mine.body.conversations.map((c: any) => c.authorName)).toEqual(["Customer c1"]);
    expect(mine.body.conversations[0].assignedName).toBe("Lina");
    await boss.say("c3", "hello");
    expect((await request(app).get("/responder/conversations?assigned=none").set(boss.auth)).body.conversations.map((c: any) => c.authorName)).toEqual(["Customer c3"]);

    sent.length = 0;
    const reply = await request(app).post(`/responder/conversations/${c1.id}/send`).set(lina.as).send({ reply: "How can I help?" });
    expect(reply.status).toBe(201);
    expect(sent.some((m) => m.text === "How can I help?")).toBe(true);
    const thread = (await request(app).get(`/responder/conversations/${c1.id}`).set(boss.auth)).body;
    expect(thread.messages.find((m: any) => m.reply === "How can I help?")).toMatchObject({ byOwner: true, staffName: "Lina" });
    expect(thread.assignedName).toBe("Lina");

    // removing the staff member sets their conversations free
    await request(app).delete(`/business-staff/${lina.staffId}`).set(boss.auth);
    expect((await boss.contactOf("c1")).assignedStaffId).toBeNull();
    expect((await request(app).get("/responder/conversations").set(lina.as)).status).toBe(403);
  });

  it("sends a conversation that needs a person to the least loaded staff member when the owner asks for it, and tells the team otherwise", async () => {
    const boss = await owner();
    const lina = await staffMember(boss, "SUPPORT", "Lina");
    const omar = await staffMember(boss, "SUPPORT", "Omar");

    // not automatic: both are told, nobody gets it
    await boss.say("d1", "this is terrible, I am angry, bad service");
    expect((await boss.contactOf("d1")).assignedStaffId).toBeNull();
    expect(await prisma.notification.count({ where: { userId: { in: [lina.id, omar.id] }, title: "رسالة تحتاج ردّك" } })).toBe(2);

    expect((await request(app).patch("/responder/profile").set(boss.auth).send({ autoAssign: true })).body.autoAssign).toBe(true);
    await boss.say("d2", "this is terrible, I am angry, bad service");
    await boss.say("d3", "this is terrible, I am angry, bad service");
    const owners = [(await boss.contactOf("d2")).assignedStaffId, (await boss.contactOf("d3")).assignedStaffId];
    expect(new Set(owners).size).toBe(2); // shared, not piled on one
    expect(owners).toContain(lina.staffId);
    expect(owners).toContain(omar.staffId);
  });
});
