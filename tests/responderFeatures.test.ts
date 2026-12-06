import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { parseMetaWebhook } from "../src/services/channels/meta.driver";
import { telegramDriver, telegramSecret } from "../src/services/channels/telegram.driver";
import { UNSUPPORTED_TEXT } from "../src/services/channels/types";
import { uniqueEmail } from "./helpers";
import { noFreePlan, restoreFreePlan } from "./planHelpers";

const SECRET = "test-meta-app-secret";
process.env.META_APP_SECRET = SECRET;
const TOKEN = "EAAB" + "z".repeat(40);
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const created: string[] = [];

const calls: { url: string; method: string; body: any }[] = [];
let failPath: string | null = null;
const fetchStub = vi.fn(async (url: string, init?: any) => {
  const body = init?.body && init.headers?.["content-type"] === "application/json" ? JSON.parse(init.body) : init?.body;
  calls.push({ url: String(url), method: init?.method ?? "GET", body });
  if (failPath && String(url).includes(failPath) && body?.recipient?.comment_id) return new Response(JSON.stringify({ error: { message: "nope" } }), { status: 400 });
  if (String(url).includes("api.stripe.com")) return new Response(JSON.stringify({ id: `cs_${newId()}`, url: "https://checkout.example.test/s" }));
  return new Response(JSON.stringify({ id: "ok", success: true }));
});

beforeAll(async () => {
  await noFreePlan();
  vi.stubGlobal("fetch", fetchStub);
  await prisma.socialChannel.upsert({ where: { key: "facebook" }, update: { driver: "FACEBOOK", isEnabled: true }, create: { key: "facebook", name: "Facebook", driver: "FACEBOOK" } });
});
afterAll(async () => {
  await restoreFreePlan();
  vi.unstubAllGlobals();
  // Unanswered messages feed the weekly and daily reports, which other test files count: leave none behind.
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

const password = "correct-horse-battery-staple";
async function account(prefix: string) {
  const email = uniqueEmail(prefix);
  await request(app).post("/auth/register").send({ email, password, fullName: `Features ${prefix}` });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

const plan = (over: Record<string, unknown> = {}) =>
  prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `features ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 200, currency: "USD", priceCredits: 200, isActive: true, removesBadge: true, ...over } });

/** A merchant on a trial with one connected Page, created directly (linking itself is covered by the Meta tests). */
async function merchantWithPage(planOver: Record<string, unknown> = {}) {
  const owner = await account("features");
  const chosen = await plan(planOver);
  expect((await request(app).post(`/responder/plans/${chosen.id}/trial`).set(owner.auth)).status).toBe(201);
  const connect = async () => {
    const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "facebook" } });
    const pageId = newId();
    const connection = await prisma.channelConnection.create({
      data: { userId: owner.id, channelId: channel.id, externalAccountId: pageId, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ pageId, pageAccessToken: TOKEN }) },
    });
    return { pageId, connectionId: connection.id };
  };
  return { ...owner, plan: chosen, connect, ...(await connect()) };
}

async function deliver(payload: unknown) {
  const raw = JSON.stringify(payload);
  const signature = "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  return request(app).post("/hooks/meta").set("content-type", "application/json").set("x-hub-signature-256", signature).send(raw);
}
const comment = (pageId: string, text: string, commentId = newId()) => ({
  object: "page",
  entry: [{ id: pageId, changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: commentId, post_id: `${pageId}_1`, message: text, from: { id: "999", name: "Sami" } } }] }],
});
const message = (pageId: string, part: Record<string, unknown>) => ({ object: "page", entry: [{ id: pageId, messaging: [{ sender: { id: "555" }, ...part }] }] });
const rule = (owner: { auth: Record<string, string> }, body: object) =>
  request(app).post("/responder/rules").set(owner.auth).send({ name: "price", keywords: ["price"], mode: "FIXED", replyTemplate: "Hello {name}", ...body });
const rows = (connectionId: string) => prisma.responderInteraction.findMany({ where: { connectionId }, orderBy: { createdAt: "asc" } });
const sentTo = (part: string) => calls.filter((c) => c.method === "POST" && c.url.includes(part));

describe("Private reply to whoever commented", () => {
  it("answers the comment in public and also writes to its author in private", async () => {
    const shop = await merchantWithPage();
    expect((await rule(shop, { privateReply: "Private hello {name}" })).status).toBe(201);
    calls.length = 0;
    const id = newId();
    expect((await deliver(comment(shop.pageId, "price?", id))).status).toBe(200);
    expect(sentTo(`/${id}/comments`)[0].body).toEqual({ message: "Hello Sami" });
    expect(sentTo(`/${shop.pageId}/messages`)[0].body).toEqual({ recipient: { comment_id: id }, message: { text: "Private hello Sami" } });
    expect((await rows(shop.connectionId))[0]).toMatchObject({ status: "SENT", reply: "Hello Sami", privateReply: "Private hello Sami" });
  });

  it("can answer in private only, and keeps the public answer when the private one is refused", async () => {
    const shop = await merchantWithPage();
    expect((await rule(shop, { replyTemplate: "", privateReply: "Only for you" })).status).toBe(201);
    calls.length = 0;
    const id = newId();
    await deliver(comment(shop.pageId, "price?", id));
    expect(sentTo(`/${id}/comments`)).toHaveLength(0);
    expect((await rows(shop.connectionId))[0]).toMatchObject({ status: "SENT", reply: null, privateReply: "Only for you" });

    const other = await merchantWithPage();
    await rule(other, { privateReply: "Only for you" });
    failPath = `/${other.pageId}/messages`;
    await deliver(comment(other.pageId, "price?"));
    failPath = null;
    expect((await rows(other.connectionId))[0]).toMatchObject({ status: "SENT", reply: "Hello Sami", privateReply: null, reason: "private_reply_failed" });
  });

  it("is never used for a direct message", async () => {
    const shop = await merchantWithPage();
    await rule(shop, { privateReply: "Private" });
    calls.length = 0;
    await deliver(message(shop.pageId, { message: { mid: newId(), text: "price" } }));
    const sends = sentTo(`/${shop.pageId}/messages`);
    expect(sends).toHaveLength(1);
    expect(sends[0].body.recipient).toEqual({ id: "555" });
  });
});

describe("Hiding comments, rule scope and quick replies", () => {
  it("hides a comment that contains one of the owner's words and does not answer it", async () => {
    const shop = await merchantWithPage();
    await rule(shop, {});
    expect((await request(app).patch("/responder/profile").set(shop.auth).send({ hideWords: ["scam"] })).body.hideWords).toEqual(["scam"]);
    calls.length = 0;
    const id = newId();
    await deliver(comment(shop.pageId, "price? what a SCAM", id));
    expect(sentTo(`/${id}`)).toEqual([expect.objectContaining({ body: { is_hidden: true } })]);
    expect((await rows(shop.connectionId))[0]).toMatchObject({ status: "SKIPPED", reason: "comment_hidden" });
  });

  it("keeps a rule to comments or to messages, and puts buttons under a message only", async () => {
    const shop = await merchantWithPage();
    await rule(shop, { appliesTo: "MESSAGE", buttons: ["Prices", "Delivery"] });
    calls.length = 0;
    await deliver(comment(shop.pageId, "price?"));
    expect((await rows(shop.connectionId))[0]).toMatchObject({ status: "SKIPPED", reason: "no_matching_rule" });
    await deliver(message(shop.pageId, { message: { mid: newId(), text: "price" } }));
    expect(sentTo(`/${shop.pageId}/messages`)[0].body.message.quick_replies.map((b: any) => b.title)).toEqual(["Prices", "Delivery"]);
    expect((await rule(shop, { buttons: ["a", "b", "c", "d"] })).status).toBe(400);
    expect((await rule(shop, { buttons: ["a title far longer than twenty characters"] })).status).toBe(400);
  });

  it("keeps a picture or voice note waiting for a person, and reads a tapped menu button", async () => {
    const shop = await merchantWithPage();
    await rule(shop, {});
    await deliver(message(shop.pageId, { message: { mid: newId(), attachments: [{ type: "image" }] } }));
    await deliver(message(shop.pageId, { postback: { mid: newId(), title: "price" } }));
    const saved = await rows(shop.connectionId);
    expect(saved[0]).toMatchObject({ status: "NEEDS_REVIEW", reason: "unsupported_content", message: UNSUPPORTED_TEXT });
    expect(saved[1]).toMatchObject({ status: "SENT", message: "price" });
  });

  it("answers a message once even when it is delivered twice at the same moment", async () => {
    const shop = await merchantWithPage();
    await rule(shop, {});
    const payload = message(shop.pageId, { message: { mid: newId(), text: "price" } });
    calls.length = 0;
    await Promise.all([deliver(payload), deliver(payload)]);
    expect(sentTo(`/${shop.pageId}/messages`)).toHaveLength(1);
    expect(await rows(shop.connectionId)).toHaveLength(1);
  });

  it("gives each Telegram message an id, notices a voice note, and ignores service updates", () => {
    const ctx = { credentials: {}, hookToken: "t", channelConfig: {} };
    const headers = { "x-telegram-bot-api-secret-token": telegramSecret("t") };
    expect(telegramDriver.parseIncoming({ message: { message_id: 7, chat: { id: 3 }, text: "hi" } }, headers, ctx)).toMatchObject({ externalId: "3:7", text: "hi" });
    expect(telegramDriver.parseIncoming({ message: { message_id: 8, chat: { id: 3 }, voice: {} } }, headers, ctx)).toMatchObject({ unsupported: true });
    expect(telegramDriver.parseIncoming({ message: { message_id: 9, chat: { id: 3 }, new_chat_title: "x" } }, headers, ctx)).toBeNull();
    expect(parseMetaWebhook({ object: "page", entry: [{ id: "1", messaging: [{ sender: { id: "2" }, delivery: {} }] }] })).toEqual([]);
  });
});

describe("The customer's language", () => {
  it.each([
    ["This is terrible, I want a refund", "We are sorry for the trouble", "Powered by Dalilacom"],
    ["Das ist kaputt, sehr schlecht", "Entschuldigen Sie die Unannehmlichkeiten", "Bereitgestellt von Dalilacom"],
    ["Ужасно, ничего не работает", "Приносим извинения", "Работает на Dalilacom"],
    ["Жахливо, нічого не працює", "Вибачте за незручності", "Працює на Dalilacom"],
    ["خدمة سيئة", "نعتذر منك", "بواسطة دليلكم"],
  ])("answers the complaint \"%s\" in the same language", async (complaint, apology, badge) => {
    const shop = await merchantWithPage({ removesBadge: false });
    calls.length = 0;
    await deliver(message(shop.pageId, { message: { mid: newId(), text: complaint } }));
    const sent = sentTo(`/${shop.pageId}/messages`)[0].body.message.text as string;
    expect(sent).toContain(apology);
    expect(sent).toContain(badge);
  });
});

describe("What a plan allows", () => {
  it("answers on as many accounts of a kind as the plan says, the oldest first", async () => {
    const shop = await merchantWithPage({ maxConnections: 1 });
    await rule(shop, {});
    const second = await shop.connect();
    await deliver(comment(second.pageId, "price?"));
    await deliver(comment(shop.pageId, "price?"));
    expect((await rows(second.connectionId))[0]).toMatchObject({ status: "SKIPPED", reason: "plan_connection_limit" });
    expect((await rows(shop.connectionId))[0]).toMatchObject({ status: "SENT" });
    expect((await request(app).get("/responder/status").set(shop.auth)).body.maxConnections).toBe(1);
    const channel = await prisma.socialChannel.upsert({ where: { key: "webhook" }, update: { driver: "GENERIC_WEBHOOK", isEnabled: true }, create: { key: "webhook", name: "Webhook", driver: "GENERIC_WEBHOOK" } });
    const connectHook = () => request(app).post("/responder/connections").set(shop.auth).send({ channelId: channel.id, credentials: { secret: "shared-secret-12345", replyUrl: "https://reply.example.test/send" } });
    expect((await connectHook()).status).toBe(201);
    const over = await connectHook();
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe("PLAN_CONNECTION_LIMIT");
  });

  it("shows the plan's own AI quota", async () => {
    const shop = await merchantWithPage({ includesAi: true, aiReplyLimit: 1234 });
    expect((await request(app).get("/responder/status").set(shop.auth)).body.aiReplyLimit).toBe(1234);
  });
});

describe("Ready-made rules", () => {
  it("come in the reader's language and can be saved as they are", async () => {
    const owner = await account("templates");
    const english = await request(app).get("/responder/templates").set(owner.auth).set("Accept-Language", "en");
    expect(english.status).toBe(200);
    expect(JSON.stringify(english.body)).not.toMatch(/[؀-ۿ]/);
    for (const group of english.body) {
      for (const r of group.rules) {
        const saved = await rule(owner, { name: r.name, keywords: r.keywords, replyTemplate: r.reply, privateReply: r.privateReply });
        expect(saved.status).toBe(201);
      }
    }
  });
});

describe("Paying for a responder plan by card", () => {
  const stripeEvent = (type: string, object: Record<string, unknown>) => {
    const raw = JSON.stringify({ type, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac("sha256", "whsec_test").update(`${t}.${raw}`).digest("hex");
    return request(app).post("/billing/webhook/stripe").set("content-type", "application/json").set("stripe-signature", `t=${t},v1=${v1}`).send(raw);
  };

  it("turns the plan on when Stripe confirms the payment, and off when the subscription ends", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", PUBLIC_APP_URL: "https://app.example.test" });
    try {
      const owner = await account("cardpay");
      const chosen = await plan({ includesAi: true, aiReplyLimit: 100 });
      const listed = await request(app).get("/responder/plans").set(owner.auth);
      expect(listed.body.find((p: any) => p.id === chosen.id).cardPayment).toBe(true);
      calls.length = 0;
      const checkout = await request(app).post("/billing/checkout").set(owner.auth).send({ planId: chosen.id, provider: "STRIPE" });
      expect(checkout.status).toBe(200);
      const sent = String(sentTo("api.stripe.com")[0].body);
      expect(sent).not.toContain("payment_method_types"); // Stripe picks the methods, banks included
      const subscription = await prisma.platformSubscription.findFirstOrThrow({ where: { userId: owner.id } });
      const stripeId = `sub_${newId()}`;
      expect((await stripeEvent("checkout.session.completed", { metadata: { dalilacomSubscriptionId: subscription.id }, subscription: stripeId, payment_status: "paid" })).status).toBe(200);
      expect((await request(app).get("/responder/status").set(owner.auth)).body).toMatchObject({ status: "ACTIVE", running: true, aiReplyLimit: 100 });
      await stripeEvent("customer.subscription.deleted", { id: stripeId });
      expect((await request(app).get("/responder/status").set(owner.auth)).body.running).toBe(false);
    } finally {
      delete process.env.STRIPE_SECRET_KEY;
      delete process.env.STRIPE_WEBHOOK_SECRET;
      delete process.env.PUBLIC_APP_URL;
    }
  });

  it("records a renewal sent in Stripe's current invoice shape, also when it arrives first", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", PUBLIC_APP_URL: "https://app.example.test" });
    try {
      const owner = await account("cardrenew");
      const chosen = await plan();
      expect((await request(app).post("/billing/checkout").set(owner.auth).send({ planId: chosen.id, provider: "STRIPE" })).status).toBe(200);
      const subscription = await prisma.platformSubscription.findFirstOrThrow({ where: { userId: owner.id } });
      const stripeId = `sub_${newId()}`;
      const invoice = (id: string, end: number) => ({ id, parent: { subscription_details: { subscription: stripeId, metadata: { dalilacomSubscriptionId: subscription.id } } }, lines: { data: [{ period: { end } }] } });
      const now = Math.floor(Date.now() / 1000);
      await stripeEvent("invoice.paid", invoice(`in_${newId()}`, now + 30 * 86400));
      expect((await request(app).get("/responder/status").set(owner.auth)).body.running).toBe(true);
      await stripeEvent("invoice.paid", invoice(`in_${newId()}`, now + 60 * 86400));
      const renewed = await prisma.platformSubscription.findUniqueOrThrow({ where: { id: subscription.id } });
      expect(renewed.currentPeriodEnd.getTime()).toBe((now + 60 * 86400) * 1000);
      const mine = async () => (await request(app).get("/billing/mine").set(owner.auth)).body.find((s: any) => s.id === subscription.id);
      expect((await mine()).renews).toBe(true);
      await stripeEvent("invoice.payment_failed", invoice(`in_${newId()}`, now + 90 * 86400));
      expect((await prisma.platformSubscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe("PAST_DUE");
      // a late payment can still be stopped from renewing, and the list then says so
      expect((await request(app).post(`/billing/${subscription.id}/cancel`).set(owner.auth)).status).toBe(200);
      expect(await mine()).toMatchObject({ renews: false, cancelAtPeriodEnd: true });
    } finally {
      delete process.env.STRIPE_SECRET_KEY;
      delete process.env.STRIPE_WEBHOOK_SECRET;
      delete process.env.PUBLIC_APP_URL;
    }
  });

  it("starts a working trial from the all-plans page too", async () => {
    const owner = await account("billingtrial");
    const chosen = await plan();
    expect((await request(app).post("/billing/trial").set(owner.auth).send({ planId: chosen.id })).status).toBe(201);
    expect((await request(app).get("/responder/status").set(owner.auth)).body).toMatchObject({ status: "TRIAL", running: true });
  });
});
