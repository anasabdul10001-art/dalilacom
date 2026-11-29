import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { isRestrictedWhatsappNumber, parseWhatsappWebhook } from "../src/services/channels/whatsapp.driver";
import { UNSUPPORTED_TEXT } from "../src/services/channels/types";
import { uniqueEmail } from "./helpers";

const SECRET = "test-meta-app-secret";
process.env.META_APP_SECRET = SECRET;
const TOKEN = "EAAG" + "w".repeat(40);
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const created: string[] = [];

const calls: { url: string; method: string; headers: Record<string, string>; body: any }[] = [];
/** The numbers the fake business account holds. */
let numbers: { id: string; display_phone_number: string; verified_name: string }[] = [];
const fetchStub = vi.fn(async (url: string, init?: any) => {
  const body = init?.body ? JSON.parse(init.body) : undefined;
  calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers ?? {}, body });
  if (String(url).includes("/phone_numbers?")) return new Response(JSON.stringify({ data: numbers }));
  return new Response(JSON.stringify({ success: true }));
});

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchStub);
  await prisma.socialChannel.upsert({ where: { key: "whatsapp" }, update: { driver: "WHATSAPP", isEnabled: true, name: "WhatsApp" }, create: { key: "whatsapp", name: "WhatsApp", driver: "WHATSAPP" } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

const password = "correct-horse-battery-staple";
async function merchant(role: "MERCHANT" | "ADMIN" = "ADMIN") {
  const email = uniqueEmail("wa");
  await request(app).post("/auth/register").send({ email, password, fullName: "WhatsApp Owner" });
  await prisma.user.update({ where: { email }, data: { role } });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const owner = { id, auth: { Authorization: `Bearer ${login.body.token}` } };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `wa ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 200, currency: "USD", priceCredits: 200, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(owner.auth)).status).toBe(201);
  return owner;
}
const channel = () => prisma.socialChannel.findUniqueOrThrow({ where: { key: "whatsapp" } });
async function connect(owner: { auth: Record<string, string> }, number = "+49 170 1234567", wabaId = newId()) {
  const phoneNumberId = newId();
  numbers = [{ id: phoneNumberId, display_phone_number: number, verified_name: "Test Shop" }];
  const res = await request(app).post("/responder/connections").set(owner.auth).send({ channelId: (await channel()).id, credentials: { phoneNumberId, wabaId, accessToken: TOKEN } });
  return { res, phoneNumberId, wabaId };
}
async function deliver(payload: unknown, secret = SECRET) {
  const raw = JSON.stringify(payload);
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return request(app).post("/hooks/meta").set("content-type", "application/json").set("x-hub-signature-256", signature).send(raw);
}
const incoming = (phoneNumberId: string, part: Record<string, unknown>, from: Record<string, string> = { from: "491701112223" }) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "1", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { display_phone_number: "491701234567", phone_number_id: phoneNumberId },
    contacts: [{ profile: { name: "Anna" }, wa_id: from.from, user_id: from.from_user_id }],
    messages: [{ ...from, id: `wamid.${newId()}`, timestamp: "1", ...part }],
  } }] }],
});
const rows = (userId: string) => prisma.responderInteraction.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
const sends = (phoneNumberId: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(`/${phoneNumberId}/messages`));
const rule = (owner: { auth: Record<string, string> }, body: object = {}) =>
  request(app).post("/responder/rules").set(owner.auth).send({ name: "price", keywords: ["price"], mode: "FIXED", replyTemplate: "Hello {name}", ...body });

describe("Connecting a WhatsApp number", () => {
  it("checks that the number belongs to the business account, subscribes it, and shows its name", async () => {
    const owner = await merchant();
    calls.length = 0;
    const { res, wabaId } = await connect(owner);
    expect(res.status).toBe(201);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith(`/${wabaId}/subscribed_apps`))).toBe(true);
    expect(calls.every((c) => !c.url.includes(TOKEN) && c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    const list = await request(app).get("/responder/connections").set(owner.auth);
    expect(list.body[0]).toMatchObject({ driver: "WHATSAPP", accountName: "Test Shop · +49 170 1234567", supportsPosts: false });
    const stored = await prisma.channelConnection.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(stored.credentialsEnc).not.toContain(TOKEN);
  });

  it("refuses a number of another account, a number Meta does not serve, and a merchant before the review", async () => {
    const owner = await merchant();
    const other = await channel();
    numbers = [];
    const stranger = await request(app).post("/responder/connections").set(owner.auth).send({ channelId: other.id, credentials: { phoneNumberId: newId(), wabaId: newId(), accessToken: TOKEN } });
    expect(stranger.status).toBe(400);
    calls.length = 0;
    const syrian = await connect(owner, "+963 944 000 111");
    expect(syrian.res.status).toBe(400);
    expect(calls.some((c) => c.url.endsWith("/subscribed_apps"))).toBe(false);
    const shop = await merchant("MERCHANT");
    process.env.META_PUBLIC_ACCESS = "false"; // as on the live site until Meta approves the app
    try {
      const plain = await connect(shop);
      expect(plain.res.status).toBe(403);
      expect(plain.res.body.error.code).toBe("META_NOT_OPEN");
    } finally {
      process.env.META_PUBLIC_ACCESS = "true";
    }
  });

  it("is not offered at all in an excluded country, not even to an admin", async () => {
    const owner = await merchant();
    const listed = async () => (await request(app).get("/responder/channels").set(owner.auth)).body.some((c: { key: string }) => c.key === "whatsapp");
    const place = (data: { countryCode: string | null; phone?: string | null }) => prisma.user.update({ where: { id: owner.id }, data });
    expect(await listed()).toBe(true);
    for (const countryCode of ["SY", "IR", "CU", "KP"]) {
      await place({ countryCode });
      expect(await listed()).toBe(false);
    }
    calls.length = 0;
    const { res } = await connect(owner);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("WHATSAPP_NOT_AVAILABLE");
    expect(calls).toHaveLength(0);
    // without a country the international phone number decides; with one, the country does
    const tail = String(Date.now()).slice(-8);
    await place({ countryCode: null, phone: `+963${tail}` });
    expect(await listed()).toBe(false);
    await place({ countryCode: "DE" });
    expect(await listed()).toBe(true);
    await place({ countryCode: null, phone: `098${tail}` }); // a local number says nothing about the country
    expect(await listed()).toBe(true);
    await place({ countryCode: null, phone: null });
  });

  it("knows which countries are excluded", () => {
    for (const n of ["+963944000111", "00963 944 000 111", "+98 912 000", "+53 5 000", "+850 000"]) expect(isRestrictedWhatsappNumber(n)).toBe(true);
    for (const n of ["+49 170 1", "+971 50 1", "+90 532 1", "+1 555 1", "+961 3 1"]) expect(isRestrictedWhatsappNumber(n)).toBe(false);
  });

  it("keeps the business account subscribed while another of its numbers is connected", async () => {
    const owner = await merchant();
    const first = await connect(owner);
    const second = await connect(owner, "+49 170 7654321", first.wabaId);
    calls.length = 0;
    await request(app).delete(`/responder/connections/${first.res.body.id}`).set(owner.auth);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await request(app).delete(`/responder/connections/${second.res.body.id}`).set(owner.auth);
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith(`/${first.wabaId}/subscribed_apps`))).toBe(true);
  });
});

describe("Answering on WhatsApp", () => {
  it("replies to a text with the rule's answer and reply buttons, once", async () => {
    const owner = await merchant();
    const { phoneNumberId } = await connect(owner);
    expect((await rule(owner, { buttons: ["Prices", "Delivery"] })).status).toBe(201);
    calls.length = 0;
    const payload = incoming(phoneNumberId, { type: "text", text: { body: "price?" } });
    expect((await deliver(payload)).status).toBe(200);
    await deliver(payload); // Meta redelivers for days when it is not sure
    expect(sends(phoneNumberId)).toHaveLength(1);
    expect(sends(phoneNumberId)[0].body).toEqual({
      messaging_product: "whatsapp", recipient_type: "individual", to: "491701112223", type: "interactive",
      interactive: { type: "button", body: { text: "Hello Anna" }, action: { buttons: [{ type: "reply", reply: { id: "b1", title: "Prices" } }, { type: "reply", reply: { id: "b2", title: "Delivery" } }] } },
    });
    expect((await rows(owner.id))[0]).toMatchObject({ status: "SENT", authorName: "Anna", conversationRef: "wa:491701112223" });
  });

  it("reads a tapped button, answers someone without a shared number, and leaves a voice note to a person", async () => {
    const owner = await merchant();
    const { phoneNumberId } = await connect(owner);
    await rule(owner);
    calls.length = 0;
    await deliver(incoming(phoneNumberId, { type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "price" } } }));
    expect(sends(phoneNumberId)[0].body).toMatchObject({ type: "text", text: { body: "Hello Anna" } });
    await deliver(incoming(phoneNumberId, { type: "text", text: { body: "price" } }, { from_user_id: "DE.123" }));
    expect(sends(phoneNumberId)[1].body).toMatchObject({ recipient: "DE.123" });
    expect(sends(phoneNumberId)[1].body.to).toBeUndefined();
    await deliver(incoming(phoneNumberId, { type: "audio", audio: { id: "m1" } }));
    expect((await rows(owner.id))[2]).toMatchObject({ status: "NEEDS_REVIEW", reason: "unsupported_content", message: UNSUPPORTED_TEXT });
    expect(sends(phoneNumberId)).toHaveLength(2);
  });

  it("lets the owner answer a waiting message by hand", async () => {
    const owner = await merchant();
    const { phoneNumberId } = await connect(owner);
    await deliver(incoming(phoneNumberId, { type: "image", image: { id: "m2" } }));
    const waiting = (await rows(owner.id))[0];
    calls.length = 0;
    const sent = await request(app).post(`/responder/inbox/${waiting.id}/send`).set(owner.auth).send({ reply: "Thank you" });
    expect(sent.status).toBe(200);
    expect(sends(phoneNumberId)[0].body).toMatchObject({ to: "491701112223", text: { body: "Thank you" } });
  });

  it("ignores delivery reports, reactions and unsigned deliveries", async () => {
    const report = { object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { metadata: { phone_number_id: "9" }, statuses: [{ id: "wamid.x", status: "read" }] } }] }] };
    expect(parseWhatsappWebhook(report)).toEqual([]);
    expect(parseWhatsappWebhook(incoming("9", { type: "reaction", reaction: { emoji: "👍" } }))).toEqual([]);
    expect(parseWhatsappWebhook({ object: "page", entry: [] })).toEqual([]);
    expect((await deliver(incoming("9", { type: "text", text: { body: "hi" } }), "wrong-secret")).status).toBe(401);
  });
});
