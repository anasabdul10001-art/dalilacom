import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { findEmail, findPhone, isWithinHours } from "../src/services/responderConversation.service";
import { uniqueEmail } from "./helpers";

const SECRET = "test-meta-app-secret";
const APP_ID = "2541640469676064";
const PAGE_INBOX_APP = 263902037430900; // what Meta puts on a message typed in the Page's own inbox
process.env.META_APP_SECRET = SECRET;
const TOKEN = "EAAB" + "c".repeat(40);
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const created: string[] = [];
const calls: { url: string; method: string; body: any }[] = [];
const fetchStub = vi.fn(async (url: string, init?: any) => {
  calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : undefined });
  return new Response(JSON.stringify({ id: "ok", success: true }));
});
const previousAppId = process.env.META_APP_ID;

beforeAll(async () => {
  process.env.META_APP_ID = APP_ID;
  vi.stubGlobal("fetch", fetchStub);
  await prisma.socialChannel.upsert({ where: { key: "facebook" }, update: { driver: "FACEBOOK", isEnabled: true }, create: { key: "facebook", name: "Facebook", driver: "FACEBOOK" } });
});
afterAll(async () => {
  process.env.META_APP_ID = previousAppId ?? "";
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

const password = "correct-horse-battery-staple";
async function account() {
  const email = uniqueEmail("conv");
  await request(app).post("/auth/register").send({ email, password, fullName: "Conversations" });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}
async function shop(settings: Record<string, unknown> = {}) {
  const owner = await account();
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `conv ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 200, currency: "USD", priceCredits: 200, isActive: true, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(owner.auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "facebook" } });
  const pageId = newId();
  const connection = await prisma.channelConnection.create({
    data: { userId: owner.id, channelId: channel.id, externalAccountId: pageId, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ pageId, pageAccessToken: TOKEN }) },
  });
  expect((await request(app).post("/responder/rules").set(owner.auth).send({ name: "price", keywords: ["price"], mode: "FIXED", replyTemplate: "Hello {name}" })).status).toBe(201);
  if (Object.keys(settings).length) expect((await request(app).patch("/responder/profile").set(owner.auth).send(settings)).status).toBe(200);
  return { ...owner, pageId, connectionId: connection.id };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function deliver(payload: unknown) {
  const raw = JSON.stringify(payload);
  const signature = "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  return request(app).post("/hooks/meta").set("content-type", "application/json").set("x-hub-signature-256", signature).send(raw);
}
const says = (s: Shop, text: string, from = "555") => deliver({ object: "page", entry: [{ id: s.pageId, messaging: [{ sender: { id: from }, message: { mid: newId(), text } }] }] });
const echo = (s: Shop, text: string, appId: number | string | undefined, mid = newId()) =>
  deliver({ object: "page", entry: [{ id: s.pageId, messaging: [{ sender: { id: s.pageId }, recipient: { id: "555" }, message: { mid, text, is_echo: true, app_id: appId } }] }] });
const sent = (s: Shop) => calls.filter((c) => c.method === "POST" && c.url.includes(`/${s.pageId}/messages`)).map((c) => c.body.message.text as string);
const rows = (s: Shop) => prisma.responderInteraction.findMany({ where: { connectionId: s.connectionId }, orderBy: { createdAt: "asc" } });
const contact = (s: Shop) => prisma.responderContact.findFirstOrThrow({ where: { connectionId: s.connectionId } });
const listed = async (s: Shop, query = "") => (await request(app).get(`/responder/conversations${query}`).set(s.auth)).body;

describe("The owner takes a conversation over", () => {
  it("steps back when the owner answers in Messenger, and returns when resumed", async () => {
    const s = await shop();
    calls.length = 0;
    await says(s, "price?");
    expect(sent(s)).toEqual(["Hello Messenger user"]);
    const mid = newId();
    await echo(s, "I am here, one moment", PAGE_INBOX_APP, mid);
    await echo(s, "I am here, one moment", PAGE_INBOX_APP, mid); // delivered twice
    expect(await contact(s)).toMatchObject({ pauseSource: "PLATFORM" });
    expect((await rows(s)).filter((r) => r.byOwner)).toHaveLength(1);
    await says(s, "price again?");
    expect(sent(s)).toHaveLength(1);
    expect((await rows(s)).at(-1)).toMatchObject({ status: "NEEDS_REVIEW", reason: "paused" });
    // the owner is on the platform and sees it there: no notification
    expect(await prisma.notification.count({ where: { userId: s.id, title: "رسالة تحتاج ردّك" } })).toBe(0);
    const id = (await contact(s)).id;
    expect((await request(app).post(`/responder/conversations/${id}/pause`).set(s.auth).send({ hours: 0 })).body.paused).toBe(false);
    await says(s, "price now?");
    expect(sent(s)).toHaveLength(2);
  });

  it("does not take its own messages for the owner's", async () => {
    const s = await shop();
    await says(s, "price?");
    await echo(s, "anything the app sent", Number(APP_ID));
    await echo(s, "Hello Messenger user", undefined); // just sent from here, even without the app id
    expect((await contact(s)).pausedUntil).toBeNull();
    process.env.META_APP_ID = "";
    await echo(s, "typed by someone", PAGE_INBOX_APP);
    process.env.META_APP_ID = APP_ID;
    expect((await contact(s)).pausedUntil).toBeNull();
  });

  it("keeps answering when the owner switched the automatic pause off", async () => {
    const s = await shop({ pauseHours: 0 });
    calls.length = 0;
    await says(s, "price?");
    await echo(s, "I am here", PAGE_INBOX_APP);
    await says(s, "price?");
    expect(sent(s)).toHaveLength(2);
  });
});

describe("Conversations", () => {
  it("shows the whole conversation, sends the owner's own message, and pauses the responder there", async () => {
    const s = await shop();
    await says(s, "price?");
    await says(s, "something else entirely");
    await prisma.responderInteraction.updateMany({ where: { connectionId: s.connectionId, status: "SKIPPED" }, data: { status: "NEEDS_REVIEW" } });
    const list = await listed(s);
    expect(list.conversations).toHaveLength(1);
    expect(list.conversations[0]).toMatchObject({ preview: "something else entirely", waiting: 1, paused: false, canReply: true });
    const id = list.conversations[0].id;
    calls.length = 0;
    const res = await request(app).post(`/responder/conversations/${id}/send`).set(s.auth).send({ reply: "My own answer" });
    expect(res.status).toBe(201);
    expect(res.body.paused).toBe(true);
    expect(sent(s)).toEqual(["My own answer"]);
    const thread = (await request(app).get(`/responder/conversations/${id}`).set(s.auth)).body;
    expect(thread.messages.map((m: any) => [m.message, m.reply, m.byOwner])).toEqual([["price?", "Hello Messenger user", false], ["something else entirely", null, false], ["", "My own answer", true]]);
    expect((await listed(s)).conversations[0]).toMatchObject({ waiting: 0, preview: "My own answer" });
    // what the owner wrote is not counted as the responder's work, nor listed in the inbox
    expect((await request(app).get("/responder/stats").set(s.auth)).body.sent).toBe(1);
    expect((await request(app).get("/responder/inbox").set(s.auth)).body).toHaveLength(2);
  });

  it("stops at Meta's 24 hour window, and keeps one account out of another's conversations", async () => {
    const s = await shop();
    await says(s, "price?");
    const { id } = await contact(s);
    await prisma.responderContact.update({ where: { id }, data: { lastCustomerAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    const late = await request(app).post(`/responder/conversations/${id}/send`).set(s.auth).send({ reply: "late" });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("REPLY_WINDOW_CLOSED");
    const other = await account();
    for (const res of [
      await request(app).get(`/responder/conversations/${id}`).set(other.auth),
      await request(app).post(`/responder/conversations/${id}/send`).set(other.auth).send({ reply: "x" }),
      await request(app).post(`/responder/conversations/${id}/pause`).set(other.auth).send({ hours: null }),
      await request(app).patch(`/responder/conversations/${id}`).set(other.auth).send({ note: "x" }),
      await request(app).delete(`/responder/conversations/${id}`).set(other.auth),
    ]) expect(res.status).toBe(404);
    expect((await request(app).get("/responder/conversations").set(other.auth)).body.conversations).toEqual([]);
    const forever = await request(app).post(`/responder/conversations/${id}/pause`).set(s.auth).send({ hours: null });
    expect(forever.body).toMatchObject({ paused: true, pausedUntil: null });
  });

  it("keeps no customer for a public comment", async () => {
    const s = await shop();
    await deliver({ object: "page", entry: [{ id: s.pageId, changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: newId(), post_id: `${s.pageId}_1`, message: "price", from: { id: "999", name: "Sami" } } }] }] });
    expect(await prisma.responderContact.count({ where: { connectionId: s.connectionId } })).toBe(0);
  });
});

describe("The customer list", () => {
  it("collects the phone and email, lets the owner edit, search, tag, export and erase", async () => {
    const s = await shop();
    await says(s, "price? my number is 0944 123 456 and sami@example.test");
    let c = await contact(s);
    expect(c).toMatchObject({ phone: "0944123456", email: "sami@example.test" });
    const saved = await request(app).patch(`/responder/conversations/${c.id}`).set(s.auth).send({ name: "=HYPERLINK(\"http://x\")", tags: ["vip", "vip", "new"], note: 'says "hello", twice', phone: "+491701234567" });
    expect(saved.status).toBe(200);
    expect(saved.body.tags).toEqual(["vip", "new"]);
    await says(s, "price? call 0999 888 777"); // never over what is there
    expect((await contact(s)).phone).toBe("+491701234567");
    expect((await listed(s, "?tag=vip")).conversations).toHaveLength(1);
    expect((await listed(s, "?tag=other")).conversations).toHaveLength(0);
    expect((await listed(s, "?q=4917012")).conversations).toHaveLength(1);
    expect((await listed(s)).tags).toEqual(["new", "vip"]);
    const csv = await request(app).get("/responder/conversations/export.csv").set(s.auth);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv.text).toContain('"+491701234567"');
    expect(csv.text).toContain('"says ""hello"", twice"');
    expect((await request(app).patch(`/responder/conversations/${c.id}`).set(s.auth).send({ email: "not an email" })).status).toBe(400);
    expect((await request(app).delete(`/responder/conversations/${c.id}`).set(s.auth)).status).toBe(200);
    expect(await rows(s)).toHaveLength(0);
    expect(await prisma.responderContact.count({ where: { userId: s.id } })).toBe(0);
  });

  it("asks for the number once, after an answer, and takes it from the next message", async () => {
    const s = await shop({ contactQuestion: "What is your number, {name}?" });
    calls.length = 0;
    await says(s, "price?");
    await says(s, "price??");
    expect(sent(s)).toEqual(["Hello Messenger user", "What is your number, Messenger user?", "Hello Messenger user"]);
    expect((await rows(s))[0].greetings).toEqual(["What is your number, Messenger user?"]);
    await says(s, "70123456");
    expect((await contact(s)).phone).toBe("70123456");
  });

  it("reads phone numbers without taking prices or dates for them", () => {
    expect(findPhone("call me +49 170 123-4567", false)).toBe("+491701234567");
    expect(findPhone("رقمي ٠٩٤٤١٢٣٤٥٦", false)).toBe("0944123456");
    expect(findPhone("the price is 1500000", false)).toBeNull();
    expect(findPhone("on 2026-11-29", true)).toBeNull();
    expect(findPhone("1500000", true)).toBe("1500000");
    expect(findEmail("write to a.b+c@shop.example.com please")).toBe("a.b+c@shop.example.com");
  });
});

describe("Welcome and away messages", () => {
  it("welcomes a new person once, and again after a month of silence", async () => {
    const s = await shop({ welcomeMessage: "Welcome {name}" });
    calls.length = 0;
    await says(s, "price?");
    await says(s, "price?");
    expect(sent(s)).toEqual(["Welcome Messenger user", "Hello Messenger user", "Hello Messenger user"]);
    const long = new Date(Date.now() - 31 * 24 * 3600 * 1000);
    await prisma.responderContact.updateMany({ where: { connectionId: s.connectionId }, data: { lastCustomerAt: long, welcomedAt: long } });
    await says(s, "price?");
    expect(sent(s).filter((t) => t.startsWith("Welcome"))).toHaveLength(2);
  });

  it("says it is closed once in twelve hours, still answers by the rules, and stays quiet to a complaint", async () => {
    const s = await shop({ awayMessage: "We are closed", workingHours: { days: [], from: "09:00", to: "18:00" }, timezone: "Europe/Berlin" });
    calls.length = 0;
    await says(s, "no rule for this");
    await says(s, "price?");
    expect(sent(s)).toEqual(["We are closed", "Hello Messenger user"]);
    expect((await rows(s))[0]).toMatchObject({ status: "SKIPPED", greetings: ["We are closed"] });
    calls.length = 0;
    await says(s, "this is terrible, I want a refund", "777");
    expect(sent(s)).toHaveLength(1);
    expect(sent(s)[0]).not.toContain("closed");
    expect((await request(app).get("/responder/status").set(s.auth)).body).toMatchObject({ awayMessage: "We are closed", timezone: "Europe/Berlin", pauseHours: 12 });
    expect((await request(app).patch("/responder/profile").set(s.auth).send({ timezone: "Mars/Base" })).status).toBe(400);
  });

  it("reads working hours in the owner's time zone, past midnight too", () => {
    const monday = (utc: string) => new Date(`2026-11-30T${utc}:00Z`); // a Monday
    const day = { days: [1], from: "09:00", to: "18:00" };
    expect(isWithinHours(day, "Europe/Berlin", monday("08:30"))).toBe(true); // 09:30 there
    expect(isWithinHours(day, "UTC", monday("08:30"))).toBe(false);
    expect(isWithinHours(day, "Asia/Damascus", monday("16:00"))).toBe(false); // 19:00 there
    const night = { days: [0], from: "20:00", to: "02:00" }; // starts on Sunday evening
    expect(isWithinHours(night, "UTC", monday("01:00"))).toBe(true);
    expect(isWithinHours(night, "UTC", monday("03:00"))).toBe(false);
    expect(isWithinHours(night, "UTC", monday("21:00"))).toBe(false);
    expect(isWithinHours(null, "UTC")).toBe(true);
  });
});
