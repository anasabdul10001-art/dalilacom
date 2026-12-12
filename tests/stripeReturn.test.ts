import { describe, it, expect, afterAll, beforeAll, afterEach, vi } from "vitest";
import { createHmac } from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";

const password = "correct-horse-battery-staple";
const env = { ...process.env };
let planId = "";

async function customer() {
  const email = uniqueEmail("stripereturn");
  expect((await request(app).post("/auth/register").send({ email, password, fullName: "Stripe return" })).status).toBe(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { user, token: login.body.token as string };
}
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

beforeAll(async () => {
  planId = (await prisma.servicePlan.create({ data: { service: "MEMBERSHIP", name: `Return plan ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 500, currency: "USD" } })).id;
});
afterEach(() => { vi.unstubAllGlobals(); process.env = { ...env }; });
afterAll(async () => { await prisma.$disconnect(); });

describe("coming back from Stripe after paying a plan", () => {
  it("starts the plan from the session Stripe reports, once, even before Stripe's notice", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", PUBLIC_APP_URL: "https://site.test" });
    const { user, token } = await customer();
    const sessionId = `cs_test_${crypto.randomUUID().replace(/-/g, "")}`;
    const sent: URLSearchParams[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (init?.method === "POST") { sent.push(new URLSearchParams(String(init.body))); return json({ id: sessionId, url: "https://checkout.stripe.test/pay" }); }
      const sub = await prisma.platformSubscription.findFirstOrThrow({ where: { providerCheckoutId: sessionId } });
      return json({ id: sessionId, mode: "subscription", payment_status: "paid", subscription: `sub_${sub.id}`, client_reference_id: sub.id, metadata: { dalilacomSubscriptionId: sub.id } });
    }));

    const checkout = await request(app).post("/billing/checkout").set("Authorization", `Bearer ${token}`).send({ planId, provider: "STRIPE" });
    expect(checkout.status).toBe(200);
    expect(sent[0].get("success_url")).toBe("https://site.test/billing/stripe/return?session_id={CHECKOUT_SESSION_ID}");
    expect(sent[0].get("customer_email")).toBe(user.email);

    const back = await request(app).get(`/billing/stripe/return?session_id=${sessionId}`);
    expect(back.status).toBe(303);
    expect(back.headers.location).toBe("https://site.test/app/?billing=success");
    const sub = await prisma.platformSubscription.findFirstOrThrow({ where: { providerCheckoutId: sessionId } });
    expect(sub.status).toBe("ACTIVE");
    expect(sub.providerSubscriptionId).toBe(`sub_${sub.id}`);
    expect(await prisma.membership.count({ where: { userId: user.id, status: "ACTIVE" } })).toBe(1);

    // Stripe's own notice afterwards changes nothing, and the page again just says it worked
    const raw = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: sessionId, client_reference_id: sub.id, subscription: `sub_${sub.id}`, payment_status: "paid", metadata: { dalilacomSubscriptionId: sub.id } } } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", "whsec_test").update(`${t}.${raw}`).digest("hex");
    expect((await request(app).post("/billing/webhook/stripe").set("Content-Type", "application/json").set("stripe-signature", `t=${t},v1=${v1}`).send(raw)).status).toBe(200);
    expect((await request(app).get(`/billing/stripe/return?session_id=${sessionId}`)).headers.location).toBe("https://site.test/app/?billing=success");
    expect(await prisma.membership.count({ where: { userId: user.id } })).toBe(1);
  });

  it("does not start a plan that is not paid yet, or from a session another subscription opened", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", PUBLIC_APP_URL: "https://site.test" });
    const { user } = await customer();
    const sub = await prisma.platformSubscription.create({ data: { userId: user.id, planId, provider: "STRIPE", providerCheckoutId: `cs_test_own${crypto.randomUUID().slice(0, 8)}`, amountCents: 500, currency: "USD" } });
    let reply: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn(async () => json(reply)));

    reply = { id: sub.providerCheckoutId, payment_status: "unpaid", subscription: "sub_x", client_reference_id: sub.id };
    expect((await request(app).get(`/billing/stripe/return?session_id=${sub.providerCheckoutId}`)).headers.location).toBe("https://site.test/app/?billing=pending");
    reply = { id: "cs_test_someoneelse", payment_status: "paid", subscription: "sub_x", client_reference_id: sub.id };
    expect((await request(app).get("/billing/stripe/return?session_id=cs_test_someoneelse")).headers.location).toBe("https://site.test/app/?billing=pending");
    expect((await prisma.platformSubscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("PENDING");
  });

  it("hides payment pages that were opened and left from the person's list", async () => {
    const { user, token } = await customer();
    const old = new Date(Date.now() - 2 * 86_400_000);
    await prisma.platformSubscription.create({ data: { userId: user.id, planId, provider: "STRIPE", amountCents: 500, currency: "USD", createdAt: old } });
    await prisma.platformSubscription.create({ data: { userId: user.id, planId, provider: "STRIPE", status: "FAILED", amountCents: 500, currency: "USD" } });
    const fresh = await prisma.platformSubscription.create({ data: { userId: user.id, planId, provider: "STRIPE", amountCents: 500, currency: "USD" } });
    const mine = await request(app).get("/billing/mine").set("Authorization", `Bearer ${token}`);
    expect(mine.status).toBe(200);
    expect(mine.body.map((x: { id: string }) => x.id)).toEqual([fresh.id]);
  });
});
