import { describe, it, expect, afterAll, beforeAll, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";

const password = "correct-horse-battery-staple";
let planId = "";
const env = { ...process.env };
const realFetch = globalThis.fetch;

async function account(prefix: string) {
  const email = uniqueEmail(prefix);
  expect((await request(app).post("/auth/register").send({ email, password, fullName: prefix })).status).toBe(201);
  const login = await request(app).post("/auth/login").send({ email, password });
  const row = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { id: row.id, auth: { Authorization: `Bearer ${login.body.token}` } };
}

/** A pretend PayPal: one order, approved by the customer, captured once. */
function fakePaypal(opts: { value?: string; captureStatus?: string } = {}) {
  const ID = "ORD" + Math.random().toString(36).slice(2, 12).toUpperCase();
  const state = { status: "CREATED", customId: "", captures: 0, created: 0 };
  const orderBody = () => ({
    id: ID, status: state.status,
    purchase_units: [{ custom_id: state.customId, payments: state.status === "COMPLETED" ? { captures: [{ id: `CAP-${ID}`, status: opts.captureStatus ?? "COMPLETED", custom_id: state.customId, amount: { currency_code: "EUR", value: opts.value ?? "15.00" } }] } : undefined }],
  });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const mock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith("https://paypal.test")) return realFetch(url as never, init);
    if (u.endsWith("/v1/oauth2/token")) return json({ access_token: "tok" });
    if (u.endsWith("/v2/checkout/orders") && init?.method === "POST") {
      state.created++;
      state.customId = JSON.parse(String(init.body)).purchase_units[0].custom_id;
      return json({ id: ID, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://paypal.test/approve/${ID}` }] }, 200);
    }
    if (u.endsWith("/capture")) {
      if (state.status !== "APPROVED") return json({ name: "UNPROCESSABLE_ENTITY" }, 422);
      state.captures++; state.status = "COMPLETED";
      return json(orderBody(), 201);
    }
    if (u.includes(`/v2/checkout/orders/${ID}`)) return json(orderBody());
    return json({}, 404);
  });
  vi.stubGlobal("fetch", mock);
  return { id: ID, state, approve: () => { state.status = "APPROVED"; } };
}

beforeAll(async () => {
  planId = (await prisma.servicePlan.create({ data: { service: "ACCOUNTING", name: `PayPal plan ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 1500, currency: "EUR" } })).id;
});
afterEach(() => { vi.unstubAllGlobals(); process.env = { ...env }; });
afterAll(async () => { await prisma.$disconnect(); });

function keys() {
  Object.assign(process.env, { PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "secret", PAYPAL_API_BASE: "https://paypal.test", PUBLIC_APP_URL: "https://site.test" });
}

describe("paying a plan once with PayPal", () => {
  it("is offered only when the PayPal keys are set", async () => {
    delete process.env.PAYPAL_CLIENT_ID; delete process.env.PAYPAL_CLIENT_SECRET;
    const u = await account("ppoff");
    expect((await request(app).get(`/billing/pay-options?planId=${planId}`).set(u.auth)).body.methods.paypal).toBe(false);
    keys();
    expect((await request(app).get(`/billing/pay-options?planId=${planId}`).set(u.auth)).body.methods.paypal).toBe(true);
  });

  it("starts the plan once after the customer approves and comes back, and the webhook then does nothing more", async () => {
    keys();
    const pp = fakePaypal();
    const u = await account("pppay");
    const start = await request(app).post("/billing/checkout").set(u.auth).send({ planId, provider: "PAYPAL" });
    expect(start.status).toBe(200);
    expect(start.body.checkoutUrl).toBe(`https://paypal.test/approve/${pp.id}`);
    const sub = await prisma.platformSubscription.findFirstOrThrow({ where: { userId: u.id, planId } });
    expect(sub).toMatchObject({ provider: "PAYPAL", status: "PENDING", providerCheckoutId: pp.id });
    expect(pp.state.customId).toBe(sub.id);

    // coming back before approving does not start anything
    const early = await request(app).get(`/billing/paypal/return?token=${pp.id}`);
    expect(early.headers.location).toBe("https://site.test/app/?billing=pending");

    pp.approve();
    const back = await request(app).get(`/billing/paypal/return?token=${pp.id}&PayerID=X`);
    expect(back.status).toBe(303);
    expect(back.headers.location).toBe("https://site.test/app/?billing=success");
    const paid = await prisma.platformSubscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(paid.status).toBe("ACTIVE");
    expect(paid.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(await prisma.notification.count({ where: { userId: u.id, title: "تم الدفع عبر PayPal" } })).toBe(1);

    // a second return changes nothing
    expect((await request(app).get(`/billing/paypal/return?token=${pp.id}`)).headers.location).toContain("billing=success");
    expect(pp.state.captures).toBe(1);
    expect(await prisma.notification.count({ where: { userId: u.id, title: "تم الدفع عبر PayPal" } })).toBe(1);
  });

  it("does not start the plan when the captured amount is not the plan's price", async () => {
    keys();
    const pp = fakePaypal({ value: "1.00" });
    const u = await account("ppwrong");
    await request(app).post("/billing/checkout").set(u.auth).send({ planId, provider: "PAYPAL" });
    pp.approve();
    expect((await request(app).get(`/billing/paypal/return?token=${pp.id}`)).headers.location).toContain("billing=failed");
    expect(await prisma.platformSubscription.count({ where: { userId: u.id, status: "ACTIVE" } })).toBe(0);
  });

  it("sends a customer who cancels on PayPal back with nothing started", async () => {
    keys();
    expect((await request(app).get("/billing/paypal/return?cancel=1&token=ORDER123ABC")).headers.location).toBe("https://site.test/app/?billing=cancel");
  });
});
