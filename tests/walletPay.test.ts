import { describe, it, expect, afterAll, vi } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { renewDueWalletSubscriptions } from "../src/services/walletRenewal.service";
import { creditStripeSession } from "../src/services/walletTopup.service";
import { getSettings } from "../src/services/settings.service";

const password = "correct-horse-battery-staple";
const planIds: string[] = [];
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await prisma.walletRenewal.deleteMany({ where: { planId: { in: planIds } } });
  await prisma.servicePlan.updateMany({ where: { id: { in: planIds } }, data: { isActive: false } });
  await prisma.$disconnect();
});

async function account(balance = 0) {
  const email = uniqueEmail("walletpay");
  expect((await request(app).post("/auth/register").send({ email, password, fullName: "Wallet Pay" })).status).toBe(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.wallet.upsert({ where: { userId: user.id }, create: { userId: user.id, balance }, update: { balance } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { id: user.id, auth: { Authorization: `Bearer ${login.body.token}` } };
}
const balance = async (userId: string) => (await prisma.wallet.findUniqueOrThrow({ where: { userId } })).balance;

describe("paying a plan from the wallet", () => {
  it("works for a section that had no wallet button, and renews it", async () => {
    const plan = await prisma.servicePlan.create({ data: { service: "ACCOUNTING", name: `Acc ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 700, currency: "USD", priceCredits: 7 } });
    planIds.push(plan.id);
    const u = await account(14);
    expect((await request(app).get(`/billing/pay-options?planId=${plan.id}`).set(u.auth)).body.wallet).toEqual({ price: 7, balance: 14 });
    expect((await request(app).post("/billing/wallet").set(u.auth).send({ planId: plan.id })).status).toBe(201);
    expect(await balance(u.id)).toBe(7);
    const mine = (await request(app).get("/billing/mine").set(u.auth)).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ provider: "WALLET", renews: true });

    const soon = new Date(Date.now() + 3_600_000);
    await prisma.platformSubscription.updateMany({ where: { userId: u.id }, data: { currentPeriodEnd: soon } });
    await prisma.walletRenewal.updateMany({ where: { userId: u.id }, data: { endsAt: soon } });
    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(0);
    const sub = await prisma.platformSubscription.findFirstOrThrow({ where: { userId: u.id, status: "ACTIVE" } });
    expect(sub.currentPeriodEnd!.getTime()).toBe(soon.getTime() + 30 * 86_400_000);

    const short = await request(app).post("/billing/wallet").set(u.auth).send({ planId: plan.id });
    expect(short.status).toBe(409);
    expect(short.body.error.code).toBe("INSUFFICIENT_BALANCE");
  });
});

describe("putting money into the wallet", () => {
  it("adds a card top-up once, and only for the amount that was paid", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_not_a_real_key");
    vi.stubEnv("PUBLIC_APP_URL", "http://localhost:4000");
    const sessionId = `cs_test_${crypto.randomUUID().replace(/-/g, "")}`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: sessionId, url: "https://checkout.example/pay" }), { status: 200 })));
    const u = await account();
    const started = await request(app).post("/wallet/topups/online").set(u.auth).send({ provider: "STRIPE", usd: 12 });
    expect(started.status).toBe(201);
    expect(started.body.checkoutUrl).toBe("https://checkout.example/pay");
    // opened and not yet paid: not listed as a request
    expect((await request(app).get("/wallet/topups").set(u.auth)).body).toHaveLength(0);

    const row = await prisma.topUpRequest.findFirstOrThrow({ where: { userId: u.id } });
    const paid = { id: sessionId, payment_status: "paid", currency: "usd", amount_total: 1200, metadata: { dalilacomTopupId: row.id } };
    expect(await creditStripeSession({ ...paid, amount_total: 100 })).toBe(false);
    expect(await creditStripeSession({ ...paid, payment_status: "unpaid" })).toBe(false);
    expect(await balance(u.id)).toBe(0);
    await creditStripeSession(paid);
    await creditStripeSession(paid);
    expect(await balance(u.id)).toBe(Math.floor(12 * (await getSettings()).creditsPerUsd));
    vi.unstubAllGlobals();
  });

  it("refuses amounts outside the limits", async () => {
    const u = await account();
    expect((await request(app).post("/wallet/topups/online").set(u.auth).send({ provider: "STRIPE", usd: 0.2 })).status).toBe(400);
    expect((await request(app).post("/wallet/topups/online").set(u.auth).send({ provider: "PAYPAL", usd: 100000 })).status).toBe(400);
  });
});
