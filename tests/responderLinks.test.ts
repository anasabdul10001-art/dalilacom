import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { intentOf } from "../src/lib/orderIntent";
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
  // the demo shops must not appear in other tests' listings
  await prisma.merchantProfile.updateMany({ where: { userId: { in: created } }, data: { approvalStatus: "REJECTED" } });
  await prisma.$disconnect();
});

async function account() {
  const email = uniqueEmail("links");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Order Links" });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

/** An account with a running responder on a Telegram connection. */
async function responder(owner: Awaited<ReturnType<typeof account>>) {
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `links ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(owner.auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: owner.id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  const say = async (text: string, conversationRef = `chat-${newId()}`) => {
    sent.length = 0;
    const row = await handleIncoming(connection, { conversationRef, authorName: "Sami", text, externalId: newId() });
    return { row, sent: [...sent] };
  };
  const turnOn = (data: Record<string, unknown>) => request(app).patch("/responder/profile").set(owner.auth).send(data);
  const status = async () => (await request(app).get("/responder/status").set(owner.auth)).body;
  return { say, turnOn, status };
}

async function shopOwner(categoryId?: string) {
  const owner = await account();
  const category = categoryId ?? (await prisma.category.upsert({ where: { slug: "links-shops" }, update: {}, create: { name: "Links shops", slug: "links-shops" } })).id;
  const shop = await prisma.merchantProfile.create({
    data: { userId: owner.id, businessName: "Nour Market", categoryId: category, approvalStatus: "APPROVED", openingHours: { mon: [{ open: "09:00", close: "18:00" }] } },
  });
  const add = (data: Record<string, unknown>) => prisma.product.create({ data: { merchantId: shop.id, name: "Thing", priceCents: 100, stock: 5, ...data } as any });
  return { ...owner, shop, add };
}

describe("What a message asks for", () => {
  it("reads ordering and booking in the platform's languages", () => {
    for (const text of ["بدي اطلب زيت زيتون", "أريد شراء قطعة", "وبدي اشتري", "I want to order two", "Ich möchte bestellen", "хочу заказать", "хочу купити"]) expect(intentOf(text), text).toMatchObject({ order: true, book: false });
    for (const text of ["بدي موعد", "ممكن أحجز بكرا؟", "Can I book an appointment?", "Ich brauche einen Termin", "можно записаться?", "хочу записатися"]) expect(intentOf(text), text).toMatchObject({ book: true });
  });

  it("asks for nothing when cancelling, when it is about an existing one, or only looks alike", () => {
    for (const text of ["بدي الغي الموعد", "وين طلبي؟", "إلغاء الحجز", "cancel my order", "where is my order", "please cancel the appointment", "Termin absagen", "отменить заказ", "follow us on facebook", "كم السعر؟", "مرحبا"]) {
      expect(intentOf(text), text).toEqual({ book: false, order: false });
    }
  });
});

describe("The ordering link", () => {
  it("is off until the owner switches it on, and is offered only to a shop with something to sell", async () => {
    const s = await shopOwner();
    const r = await responder(s);
    expect(await r.status()).toMatchObject({ canLinkOrders: false, canLinkBooking: false, orderLinks: false, bookingLinks: false });
    await s.add({ name: "Sold out", stock: 0 });
    await s.add({ name: "Hidden", isActive: false });
    await s.add({ name: "Waiting", moderation: "PENDING" });
    expect((await r.status()).canLinkOrders).toBe(false);
    await s.add({ name: "Olive oil" });
    expect(await r.status()).toMatchObject({ canLinkOrders: true, canLinkBooking: false });

    const before = await r.say("I want to order olive oil");
    expect(before.row).toMatchObject({ status: "SKIPPED", reason: "no_matching_rule" });
    expect(before.sent).toHaveLength(0);

    expect((await r.turnOn({ orderLinks: true })).body).toMatchObject({ orderLinks: true, bookingLinks: false });
    const after = await r.say("I want to order olive oil");
    expect(after.row).toMatchObject({ status: "SENT", reason: "order_link" });
  });

  it("links the product the message names, and the shop when it names none or several", async () => {
    const s = await shopOwner();
    const oil = await s.add({ name: "زيت زيتون بكر" });
    await s.add({ name: "صابون غار" });
    await s.add({ name: "صابون زيتون" });
    const r = await responder(s);
    await r.turnOn({ orderLinks: true });

    const named = await r.say("بدي اطلب زيت الزيتون البكر");
    expect(named.sent).toHaveLength(1);
    expect(named.sent[0]).toContain(`/app/?product=${oil.id}&shop=${s.shop.id}\n`);
    expect(named.sent[0].split("\n")).toContain("زيت زيتون بكر");
    expect(named.sent[0]).toContain("تحتاج إلى حساب في دليلكم لإتمام الطلب.");

    for (const text of ["بدي اطلب صابون", "I want to order something"]) {
      const general = await r.say(text);
      expect(general.sent[0], text).toContain(`/app/?merchant=${s.shop.id}\n`);
    }
    expect((await r.say("I want to order something")).sent[0]).toContain("You need a Dalilacom account to complete the order.");
  });

  it("is not repeated in a conversation within an hour", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil" });
    const r = await responder(s);
    await r.turnOn({ orderLinks: true });
    expect((await r.say("I want to order", "chat-repeat")).sent).toHaveLength(1);
    const again = await r.say("I want to order", "chat-repeat");
    expect(again.sent).toHaveLength(0);
    expect(again.row).toMatchObject({ reason: "no_matching_rule" });
    await prisma.responderInteraction.updateMany({ where: { userId: s.id }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    expect((await r.say("I want to order", "chat-repeat")).sent).toHaveLength(1);
  });

  it("comes after the answer of the owner's own rule", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil" });
    const r = await responder(s);
    await r.turnOn({ orderLinks: true });
    await request(app).post("/responder/rules").set(s.auth).send({ name: "Delivery", keywords: ["deliver"], replyTemplate: "We deliver daily." });
    const both = await r.say("Do you deliver? I want to order");
    expect(both.sent).toHaveLength(2);
    expect(both.sent[0]).toBe("We deliver daily.");
    expect(both.sent[1]).toContain("/app/?merchant=");
    expect(both.row).toMatchObject({ status: "SENT", reply: "We deliver daily.", reason: null });
    expect(both.row.greetings).toEqual([both.sent[1]]);
  });

  it("answers ahead of the general fallback, and never a complaint or a comment", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil" });
    const r = await responder(s);
    await r.turnOn({ orderLinks: true, fallbackMode: "TEMPLATE", fallbackReply: "We will be back soon." });
    expect((await r.say("I want to order")).sent[0]).toContain("/app/?merchant=");
    expect((await r.say("hello")).sent).toEqual(["We will be back soon."]);
    const upset = await r.say("Terrible service, I want to order a refund");
    expect(upset.row).toMatchObject({ intent: "complaint" });
    expect(upset.sent.join("\n")).not.toContain("/app/?");
    const comment = await r.say("I want to order", "comment:123");
    expect(comment.sent.join("\n")).not.toContain("/app/?");
  });

  it("stops when there is nothing left to sell", async () => {
    const s = await shopOwner();
    const oil = await s.add({ name: "Olive oil" });
    const r = await responder(s);
    await r.turnOn({ orderLinks: true });
    await prisma.product.update({ where: { id: oil.id }, data: { stock: 0 } });
    expect((await r.say("I want to order olive oil")).sent).toHaveLength(0);
  });
});

describe("The booking link", () => {
  it("goes only for a doctor or trainer who opened booking", async () => {
    const doctors = await prisma.category.upsert({ where: { slug: "health-doctors" }, update: {}, create: { name: "الأطباء", slug: "health-doctors" } });
    const doctor = await shopOwner(doctors.id);
    const r = await responder(doctor);
    await r.turnOn({ bookingLinks: true });
    expect((await r.status()).canLinkBooking).toBe(false);
    expect((await r.say("Can I book an appointment?")).sent).toHaveLength(0);

    await prisma.doctorAppointmentSetting.create({ data: { doctorMerchantId: doctor.shop.id, enabled: true } });
    expect(await r.status()).toMatchObject({ canLinkBooking: true, canLinkOrders: false });
    const asked = await r.say("Can I book an appointment?");
    expect(asked.row).toMatchObject({ status: "SENT", reason: "booking_link" });
    expect(asked.sent[0]).toContain(`/app/?book=${doctor.shop.id}\n`);
    expect(asked.sent[0]).toContain("You need a Dalilacom account to confirm the booking.");
    // ordering is a switch of its own
    expect((await r.say("I want to order")).sent).toHaveLength(0);
  });

  it("is not offered to an ordinary shop", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil" });
    await prisma.doctorAppointmentSetting.create({ data: { doctorMerchantId: s.shop.id, enabled: true } });
    const r = await responder(s);
    await r.turnOn({ bookingLinks: true, orderLinks: true });
    expect((await r.status()).canLinkBooking).toBe(false);
    expect((await r.say("بدي أحجز موعد")).sent).toHaveLength(0);
  });
});
