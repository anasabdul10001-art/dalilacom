import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { storeFactsFor } from "../src/services/responderStoreFacts.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const prompts: string[] = [];
const previousKey = process.env.GROQ_API_KEY;
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;

beforeAll(async () => {
  process.env.GROQ_API_KEY = "test-key-not-real";
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (Array.isArray(body.messages)) {
      prompts.push(body.messages.map((m: any) => m.content).join("\n"));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"From the AI","complaint":false}' } }] }));
    }
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
afterAll(async () => {
  process.env.GROQ_API_KEY = previousKey ?? "";
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  // the demo shops must not appear in other tests' listings
  await prisma.merchantProfile.updateMany({ where: { userId: { in: created } }, data: { approvalStatus: "REJECTED" } });
  await prisma.$disconnect();
});

async function account() {
  const email = uniqueEmail("storefacts");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Store Facts" });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

async function shopOwner(over: Record<string, unknown> = {}) {
  const owner = await account();
  const category = await prisma.category.findFirst() ?? await prisma.category.create({ data: { name: "Facts", slug: `facts-${newId()}` } });
  const shop = await prisma.merchantProfile.create({
    data: { userId: owner.id, businessName: "Nour Market", categoryId: category.id, approvalStatus: "APPROVED", address: "Main street 7", phone: "+49 30 123456", openingHours: { mon: [{ open: "09:00", close: "18:00" }] }, ...over },
  });
  const add = (data: Record<string, unknown>) => prisma.product.create({ data: { merchantId: shop.id, name: "Thing", priceCents: 100, stock: 5, ...data } as any });
  return { ...owner, shop, add };
}

describe("The AI and the owner's shop", () => {
  it("reads only what a shopper sees on the shop page", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil", description: "One litre", priceCents: 1250, costPriceCents: 777, memberDiscountEnabled: true, memberPriceCents: 1111, stock: 43 });
    await s.add({ name: "Soap", priceCents: 300, stock: 0 });
    await s.add({ name: "Hidden thing", isActive: false });
    await s.add({ name: "Waiting thing", moderation: "PENDING" });
    const auctioned = await s.add({ name: "Auctioned thing", stock: 1 });
    await prisma.auction.create({ data: { productId: auctioned.id, startPriceCents: 100, currentBidCents: 100, endsAt: new Date(Date.now() + 3600_000) } });
    const discount = (data: Record<string, unknown>) => prisma.discount.create({ data: { merchantId: s.shop.id, title: "Winter", percent: 10, status: "APPROVED", ...data } as any });
    await discount({});
    await discount({ title: "Not approved yet", status: "PENDING" });
    await discount({ title: "Already over", endDate: new Date(Date.now() - 86400_000) });
    const facts = (await storeFactsFor(s.id, "how much is the olive oil?"))!;
    expect(facts).toContain("Shop: Nour Market");
    expect(facts).toContain("Address: Main street 7");
    expect(facts).toContain("mon 09:00-18:00");
    expect(facts).toContain("sun closed");
    expect(facts).toMatch(/- Olive oil: 12\.50 [A-Z]{3} \| One litre/);
    expect(facts).toMatch(/- Soap: 3 [A-Z]{3} \(out of stock\)/);
    expect(facts).toContain("- Winter: 10%");
    for (const secret of ["7.77", "11.11", "43", "Hidden thing", "Waiting thing", "Auctioned thing", "Not approved yet", "Already over"]) expect(facts.replace(/\+49 30 123456/, "")).not.toContain(secret);
    expect(facts).not.toContain("only part of the catalogue");
  });

  it("finds the asked product in a large shop and says the list is partial", async () => {
    const s = await shopOwner();
    await s.add({ name: "الزعتر الحلبي", priceCents: 400, createdAt: new Date(Date.now() - 86400_000) });
    for (let i = 0; i < 45; i++) await s.add({ name: `Filler ${i}` });
    const facts = (await storeFactsFor(s.id, "بكم زعتر؟"))!;
    expect(facts).toContain("الزعتر الحلبي");
    expect(facts.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(40);
    expect(facts).toContain("only part of the catalogue");
  });

  it("gives nothing without an approved shop", async () => {
    expect(await storeFactsFor((await account()).id, "price")).toBeUndefined();
    expect(await storeFactsFor((await shopOwner({ approvalStatus: "PENDING" })).id, "price")).toBeUndefined();
  });

  it("is off until the owner switches it on, and the switch is offered only to a shop", async () => {
    const s = await shopOwner();
    await s.add({ name: "Olive oil", priceCents: 1250 });
    expect((await request(app).get("/responder/status").set(s.auth)).body).toMatchObject({ hasShop: true, storeFacts: false });
    expect((await request(app).get("/responder/status").set((await account()).auth)).body.hasShop).toBe(false);

    const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `facts ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: true, aiReplyLimit: 50, removesBadge: true } });
    expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(s.auth)).status).toBe(201);
    expect((await request(app).patch("/responder/profile").set(s.auth).send({ fallbackMode: "AI", businessDescription: "A market" })).status).toBe(200);
    const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
    const connection = await prisma.channelConnection.create({
      data: { userId: s.id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
      include: { channel: true },
    });
    const { handleIncoming } = await import("../src/services/responder.service");
    const ask = () => handleIncoming(connection, { conversationRef: "tg:1", authorName: "Sami", text: "how much is the olive oil?", externalId: newId() });

    prompts.length = 0;
    await ask();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("Olive oil: 12.50");

    expect((await request(app).patch("/responder/profile").set(s.auth).send({ storeFacts: true })).body.storeFacts).toBe(true);
    prompts.length = 0;
    await ask();
    expect(prompts[0]).toContain("Olive oil: 12.50");

    await request(app).patch("/responder/profile").set(s.auth).send({ storeFacts: false });
    prompts.length = 0;
    await ask();
    expect(prompts[0]).not.toContain("Olive oil: 12.50");
  });
});
