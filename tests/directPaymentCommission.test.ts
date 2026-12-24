import { describe, it, expect, afterAll, beforeAll, afterEach, vi } from "vitest";
import { createHmac } from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { approveBankTransfer } from "../src/services/bankTransfer.service";
import { settlePaypalOrder } from "../src/services/paypalOrder.service";

const password = "correct-horse-battery-staple";
const env = { ...process.env };
let planId = "";

async function account(prefix: string, body: Record<string, unknown> = {}) {
  const email = uniqueEmail(prefix);
  expect((await request(app).post("/auth/register").send({ email, password, fullName: prefix, ...body })).status).toBe(201);
  return prisma.user.findUniqueOrThrow({ where: { email } });
}
/** An agent (20%) over a rep, and a customer the rep brought. The rep earns $1 for the first month and $0.5 for each renewal. */
async function team() {
  const code = () => crypto.randomUUID().slice(0, 6).toUpperCase();
  const agent = await account("dpagent");
  const rep = await account("dprep");
  const manager = await prisma.marketer.create({ data: { userId: agent.id, kind: "MANAGER", code: code(), teamPercent: 20 } });
  const marketer = await prisma.marketer.create({ data: { userId: rep.id, kind: "MARKETER", code: code(), parentId: manager.id, percent: 30 } });
  const customer = await account("dpcustomer", { referralCode: marketer.code });
  const balances = async () => {
    const of = async (userId: string) => (await prisma.wallet.findUnique({ where: { userId } }))?.balance ?? 0;
    return [await of(rep.id), await of(agent.id)];
  };
  return { customer, balances };
}

beforeAll(async () => {
  planId = (await prisma.servicePlan.create({ data: { service: "ACCOUNTING", name: `Commission plan ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 2000, currency: "USD" } })).id;
});
afterEach(() => { vi.unstubAllGlobals(); process.env = { ...env }; });
afterAll(async () => { await prisma.$disconnect(); });

describe("a plan paid directly earns the rep and the agent their share", () => {
  it("by bank transfer, once", async () => {
    const { customer, balances } = await team();
    const payment = await prisma.bankTransferPayment.create({ data: { userId: customer.id, planId, code: `DL-${crypto.randomUUID().slice(0, 6)}`, amountCents: 2000, currency: "USD" } });
    expect(await balances()).toEqual([0, 0]);
    await approveBankTransfer(payment.id);
    expect(await balances()).toEqual([100, 400]);
    await expect(approveBankTransfer(payment.id)).rejects.toThrow();
    expect(await balances()).toEqual([100, 400]);
  });

  it("by card: the paid invoice earns once, and each renewal earns again", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const { customer, balances } = await team();
    const sub = await prisma.platformSubscription.create({ data: { userId: customer.id, planId, provider: "STRIPE", amountCents: 2000, currency: "USD" } });
    const external = `sub_${sub.id}`;
    const send = async (type: string, object: Record<string, unknown>) => {
      const raw = JSON.stringify({ type, data: { object } });
      const t = Math.floor(Date.now() / 1000);
      const v1 = createHmac("sha256", "whsec_test").update(`${t}.${raw}`).digest("hex");
      expect((await request(app).post("/billing/webhook/stripe").set("Content-Type", "application/json").set("stripe-signature", `t=${t},v1=${v1}`).send(raw)).status).toBe(200);
    };
    const invoice = (id: string) => ({ id, subscription: external, amount_paid: 2000, currency: "usd" });
    await send("checkout.session.completed", { client_reference_id: sub.id, subscription: external, payment_status: "paid" });
    await send("invoice.paid", invoice(`in_1_${sub.id}`));
    await send("invoice.paid", invoice(`in_1_${sub.id}`));
    expect(await balances()).toEqual([100, 400]);
    await send("invoice.paid", invoice(`in_2_${sub.id}`));
    expect(await balances()).toEqual([150, 800]);
    await send("invoice.paid", invoice(`in_1_${sub.id}`)); // an old notice delivered again
    expect(await balances()).toEqual([150, 800]);
  });

  it("by PayPal, once", async () => {
    Object.assign(process.env, { PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "secret", PAYPAL_API_BASE: "https://paypal.test" });
    const { customer, balances } = await team();
    const orderId = `ORD${crypto.randomUUID().slice(0, 8)}`;
    const sub = await prisma.platformSubscription.create({ data: { userId: customer.id, planId, provider: "PAYPAL", providerCheckoutId: orderId, amountCents: 2000, currency: "USD" } });
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => String(url).endsWith("/token")
      ? json({ access_token: "tok" })
      : json({ status: "COMPLETED", purchase_units: [{ payments: { captures: [{ id: `CAP_${sub.id}`, status: "COMPLETED", custom_id: sub.id, amount: { currency_code: "USD", value: "20.00" } }] } }] })));
    expect(await settlePaypalOrder(orderId)).toBe("paid");
    expect(await settlePaypalOrder(orderId)).toBe("paid");
    expect(await balances()).toEqual([100, 400]);
  });
});
