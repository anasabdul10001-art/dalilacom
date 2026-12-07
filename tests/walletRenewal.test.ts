import { describe, it, expect, afterAll } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { renewDueWalletSubscriptions } from "../src/services/walletRenewal.service";

const password = "correct-horse-battery-staple";
const planIds: string[] = [];
afterAll(async () => {
  await prisma.walletRenewal.deleteMany({ where: { planId: { in: planIds } } });
  await prisma.servicePlan.updateMany({ where: { id: { in: planIds } }, data: { isActive: false } });
  await prisma.$disconnect();
});

async function buyer(balance: number) {
  const email = uniqueEmail("renew");
  expect((await request(app).post("/auth/register").send({ email, password, fullName: "Renew Test" })).status).toBe(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.wallet.upsert({ where: { userId: user.id }, create: { userId: user.id, balance }, update: { balance } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { id: user.id, auth: { Authorization: `Bearer ${login.body.token}` } };
}
async function marketPlan() {
  const p = await prisma.servicePlan.create({ data: { service: "MERCHANT_ACCOUNT", name: `Renew ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 500, currency: "USD", priceCredits: 5 } });
  planIds.push(p.id);
  return p;
}
const balance = async (userId: string) => (await prisma.wallet.findUniqueOrThrow({ where: { userId } })).balance;
const mine = async (u: { auth: object }) => (await request(app).get("/billing/mine").set(u.auth)).body as { id: string; provider: string; status: string; renews: boolean }[];
/** Moves the paid period (and its renewal) to end in one hour. */
async function almostOver(userId: string) {
  const endsAt = new Date(Date.now() + 3_600_000);
  await prisma.marketplaceSubscription.update({ where: { userId }, data: { endsAt } });
  await prisma.walletRenewal.updateMany({ where: { userId }, data: { endsAt } });
  return endsAt;
}

describe("subscriptions paid from the wallet", () => {
  it("renew by themselves until the person stops them", async () => {
    const plan = await marketPlan();
    const u = await buyer(20);
    expect((await request(app).post("/marketplace/subscribe").set(u.auth).send({ planId: plan.id })).status).toBe(201);
    const [row] = await mine(u);
    expect(row).toMatchObject({ provider: "WALLET", status: "ACTIVE", renews: true });

    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(15); // not due yet

    const oldEnd = await almostOver(u.id);
    await renewDueWalletSubscriptions();
    await renewDueWalletSubscriptions(); // a second sweep charges nothing more
    expect(await balance(u.id)).toBe(10);
    const sub = await prisma.marketplaceSubscription.findUniqueOrThrow({ where: { userId: u.id } });
    expect(sub.endsAt.getTime()).toBe(oldEnd.getTime() + 30 * 86_400_000);

    const stranger = await buyer(0);
    expect((await request(app).post(`/billing/${row.id}/cancel`).set(stranger.auth).send({})).status).toBe(404);
    expect((await request(app).post(`/billing/${row.id}/cancel`).set(u.auth).send({})).status).toBe(200);
    await almostOver(u.id);
    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(10);
    expect((await mine(u))[0]).toMatchObject({ renews: false });
  });

  it("with too little money nothing is charged, one notice is sent, and it renews after a top-up", async () => {
    const plan = await marketPlan();
    const u = await buyer(5);
    expect((await request(app).post("/marketplace/subscribe").set(u.auth).send({ planId: plan.id })).status).toBe(201);
    await almostOver(u.id);
    await renewDueWalletSubscriptions();
    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(0);
    expect((await mine(u))[0]).toMatchObject({ status: "PAST_DUE", renews: true });
    expect(await prisma.notification.count({ where: { userId: u.id, title: "لم يتجدد اشتراكك ⚠️" } })).toBe(1);

    await prisma.wallet.update({ where: { userId: u.id }, data: { balance: 5 } });
    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(0);
    expect((await mine(u))[0]).toMatchObject({ status: "ACTIVE" });
  });

  it("is dropped, uncharged, when the period was changed some other way", async () => {
    const plan = await marketPlan();
    const u = await buyer(10);
    expect((await request(app).post("/marketplace/subscribe").set(u.auth).send({ planId: plan.id })).status).toBe(201);
    await almostOver(u.id);
    await prisma.marketplaceSubscription.update({ where: { userId: u.id }, data: { endsAt: new Date() } }); // e.g. refunded
    await renewDueWalletSubscriptions();
    expect(await balance(u.id)).toBe(5);
    expect(await prisma.walletRenewal.count({ where: { userId: u.id } })).toBe(0);
  });
});
