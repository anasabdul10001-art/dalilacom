import { buyPlanFromWallet, walletPriceFor } from "../services/walletPlan.service";
import { creditStripeSession, settleStripeTopup } from "../services/walletTopup.service";
import { InsufficientBalanceError } from "../services/wallet.service";
import { ApiError } from "../lib/apiError";
import { stopWalletRenewal, walletSubscriptions } from "../services/walletRenewal.service";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { Prisma, ServiceKind } from "@prisma/client";
import express, { Router } from "express";
import { z } from "zod";
import { route } from "../lib/asyncRoute";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { prisma } from "../prisma";
import { activatePlan } from "../services/planActivation.service";
import { commissionOnPayment } from "../services/referral.service";
import { sniffImageMime } from "../lib/image";
import { createPaypalOrder, paypalAccessToken, paypalBase, paypalKeys, paypalTakes, settlePaypalOrder } from "../services/paypalOrder.service";
import { attachReceipt, BankTransferError, myBankTransfers, priceFor, publicBankAccount, startBankTransfer, submitBankTransfer } from "../services/bankTransfer.service";
import { translateText } from "../i18n";
import { resolveLanguage } from "../lib/languages";

export const billingRouter = Router();
const DAY = 86_400_000;

async function amountFor(planId: string, userId: string) {
  const [plan, user] = await Promise.all([
    prisma.servicePlan.findFirst({ where: { id: planId, isActive: true }, include: { prices: { where: { isActive: true } } } }),
    prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } }),
  ]);
  if (!plan) return null;
  const country = user?.countryCode ? await prisma.country.findUnique({ where: { isoCode2: user.countryCode.toUpperCase() }, select: { id: true } }) : null;
  const special = country ? plan.prices.find(p => p.countryId === country.id) : null;
  return { plan, amountCents: special?.cashAmountCents ?? plan.priceCents, currency: special?.currencyCode ?? plan.currency, paypalPlanId: special?.paypalPlanId || plan.paypalPlanId };
}

const sendBankError = (res: express.Response, err: unknown) => {
  if (err instanceof BankTransferError) return sendError(res, err.status, err.code as any, err.message);
  throw err;
};
const stripeReady = () => !!process.env.STRIPE_SECRET_KEY;

/** The payment page of one plan: its price for this person and every way to pay it that is switched on right now. */
billingRouter.get("/pay-options", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const priced = await priceFor(parsed.data.planId, req.user!.id);
  if (!priced) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  const bank = await publicBankAccount();
  res.json({
    plan: { id: priced.plan.id, name: priced.plan.name, service: priced.plan.service, durationDays: priced.plan.durationDays },
    amountCents: priced.amountCents,
    currency: priced.currency,
    // paying from the balance: null when the plan has no wallet price
    wallet: await walletPriceFor(priced.plan, req.user!.id),
    methods: { card: stripeReady(), paypal: !!(priced.paypalPlanId ? paypalKeys() : paypalTakes(priced.currency)) && priced.amountCents > 0, bank: !!bank },
  });
}));

billingRouter.post("/bank/start", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  try { res.status(201).json(await startBankTransfer(req.user!.id, parsed.data.planId)); } catch (err) { sendBankError(res, err); }
}));

billingRouter.post("/bank/:id/submit", requireAuth, route(async (req, res) => {
  const parsed = z.object({ transferNumber: z.string().trim().min(3).max(80), payerName: z.string().trim().max(120).optional() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  try { res.json(await submitBankTransfer(req.user!.id, req.params.id, parsed.data)); } catch (err) { sendBankError(res, err); }
}));

billingRouter.post("/bank/:id/receipt", requireAuth, express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "4mb" }), route(async (req, res) => {
  const bytes = req.body;
  if (!Buffer.isBuffer(bytes) || !bytes.length) return sendError(res, 415, "UNSUPPORTED_MEDIA", "أرسل صورة الإيصال بصيغة JPEG أو PNG أو WebP");
  const mime = sniffImageMime(bytes);
  if (!mime) return sendError(res, 415, "UNSUPPORTED_MEDIA", "الملف ليس صورة صالحة");
  try { await attachReceipt(req.user!.id, req.params.id, mime, bytes); res.json({ ok: true }); } catch (err) { sendBankError(res, err); }
}));

billingRouter.get("/bank/mine", requireAuth, route(async (req, res) => {
  res.json(await myBankTransfers(req.user!.id));
}));

billingRouter.post("/checkout", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid(), provider: z.enum(["STRIPE", "PAYPAL"]).default("STRIPE") }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const origin = process.env.PUBLIC_APP_URL;
  if (!origin) return sendError(res, 503, "BILLING_NOT_CONFIGURED", "يلزم ضبط عنوان الموقع على الخادم.");
  const priced = await amountFor(parsed.data.planId, req.user!.id);
  if (!priced) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  if (priced.amountCents <= 0) return sendError(res, 400, "BAD_REQUEST", "هذه الباقة مجانية وتُفعّل من زر الاشتراك المجاني");
  if (!/^[a-z]{3}$/i.test(priced.currency)) return sendError(res, 409, "BAD_REQUEST", "عملة الباقة غير مدعومة للدفع الإلكتروني");
  if (priced.plan.durationDays > 1095) return sendError(res, 409, "BAD_REQUEST", "مدة الباقة تتجاوز الحد المسموح للدفع الدوري");
  if (parsed.data.provider === "PAYPAL" && !priced.paypalPlanId) {
    // one payment for one period: no PayPal plan has to exist for each of our plans
    if (!paypalTakes(priced.currency)) return sendError(res, 503, "PAYPAL_NOT_CONFIGURED", "PayPal غير متاح لهذه الباقة بعملتها الحالية.");
    const sub = await prisma.platformSubscription.create({ data: { userId: req.user!.id, planId: priced.plan.id, provider: "PAYPAL", amountCents: priced.amountCents, currency: priced.currency.toUpperCase(), currentPeriodEnd: new Date(Date.now() + priced.plan.durationDays * DAY) } });
    const order = await createPaypalOrder({ subscriptionId: sub.id, amountCents: priced.amountCents, currency: priced.currency, planName: priced.plan.name, origin });
    if ("error" in order) {
      await prisma.platformSubscription.update({ where: { id: sub.id }, data: { status: "FAILED" } });
      return sendError(res, 502, "PAYMENT_PROVIDER_ERROR", order.error ?? "تعذر بدء دفع PayPal.");
    }
    await prisma.platformSubscription.update({ where: { id: sub.id }, data: { providerCheckoutId: order.orderId } });
    return res.json({ checkoutUrl: order.approveUrl, provider: "PAYPAL" });
  }
  if (parsed.data.provider === "PAYPAL") {
    const token = await paypalAccessToken();
    if (!token || !priced.paypalPlanId) return sendError(res, 503, "PAYPAL_NOT_CONFIGURED", "PayPal غير مهيأ لهذه الباقة بعد. يلزم ربط الحساب ومعرّف خطة PayPal.");
    const sub = await prisma.platformSubscription.create({ data: { userId: req.user!.id, planId: priced.plan.id, provider: "PAYPAL", amountCents: priced.amountCents, currency: priced.currency.toUpperCase(), currentPeriodEnd: new Date(Date.now() + priced.plan.durationDays * DAY) } });
    const base = paypalBase();
    const response = await fetch(`${base}/v1/billing/subscriptions`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify({ plan_id: priced.paypalPlanId, custom_id: sub.id, application_context: { brand_name: "Dalilacom", user_action: "SUBSCRIBE_NOW", shipping_preference: "NO_SHIPPING", return_url: `${origin.replace(/\/$/, "")}/app/?billing=success`, cancel_url: `${origin.replace(/\/$/, "")}/app/?billing=cancel` } }) });
    const result = await response.json() as { id?: string; links?: Array<{ rel: string; href: string }>; message?: string };
    const approve = result.links?.find(link => link.rel === "approve")?.href;
    if (!response.ok || !result.id || !approve) {
      await prisma.platformSubscription.update({ where: { id: sub.id }, data: { status: "FAILED" } });
      return sendError(res, 502, "PAYMENT_PROVIDER_ERROR", result.message || "تعذر بدء دفع PayPal.");
    }
    await prisma.platformSubscription.update({ where: { id: sub.id }, data: { providerSubscriptionId: result.id } });
    return res.json({ checkoutUrl: approve, provider: "PAYPAL" });
  }
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return sendError(res, 503, "BILLING_NOT_CONFIGURED", "Stripe غير مهيأ بعد. يلزم ربط مفاتيح الحساب.");
  const sub = await prisma.platformSubscription.create({ data: { userId: req.user!.id, planId: priced.plan.id, provider: "STRIPE", amountCents: priced.amountCents, currency: priced.currency.toUpperCase(), currentPeriodEnd: new Date(Date.now() + priced.plan.durationDays * DAY) } });
  const params = new URLSearchParams();
  params.set("mode", "subscription");
  // No payment_method_types: Stripe then offers every method switched on in its dashboard that fits this
  // currency, the customer's country and a recurring payment (card, Apple/Google Pay, SEPA, and bank-redirect
  // methods such as Bancontact or iDEAL that open the customer's own bank app or site).
  params.set("client_reference_id", sub.id);
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", priced.currency.toLowerCase());
  params.set("line_items[0][price_data][unit_amount]", String(priced.amountCents));
  params.set("line_items[0][price_data][recurring][interval]", "day");
  params.set("line_items[0][price_data][recurring][interval_count]", String(priced.plan.durationDays));
  params.set("line_items[0][price_data][product_data][name]", translateText(`دليلكم — ${priced.plan.name}`, resolveLanguage(req)));
  // back through our own page, which reads the session from Stripe and starts the plan even if Stripe's notice is late
  params.set("success_url", `${origin.replace(/\/$/, "")}/billing/stripe/return?session_id={CHECKOUT_SESSION_ID}`);
  const email = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } }))?.email;
  // receipts from Stripe go to the person, and the payment shows under their name in the Stripe dashboard
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith(".invalid")) params.set("customer_email", email);
  params.set("cancel_url", `${origin.replace(/\/$/, "")}/app/?billing=cancel`);
  params.set("subscription_data[metadata][dalilacomSubscriptionId]", sub.id);
  params.set("metadata[dalilacomSubscriptionId]", sub.id);
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body: params });
  const session = await response.json() as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || !session.id || !session.url) {
    await prisma.platformSubscription.update({ where: { id: sub.id }, data: { status: "FAILED" } });
    return sendError(res, 502, "PAYMENT_PROVIDER_ERROR", session.error?.message || "تعذر بدء الدفع. حاول لاحقًا.");
  }
  await prisma.platformSubscription.update({ where: { id: sub.id }, data: { providerCheckoutId: session.id } });
  res.json({ checkoutUrl: session.url, provider: "STRIPE" });
}));

/** PayPal sends the customer back here after they approve (or cancel) a one-time payment; we capture it and go to the app. */
billingRouter.get("/paypal/return", route(async (req, res) => {
  const site = (process.env.PUBLIC_APP_URL || "").replace(/\/$/, "");
  const orderId = typeof req.query.token === "string" ? req.query.token : "";
  if (req.query.cancel || !/^[A-Z0-9]{5,40}$/i.test(orderId)) return res.redirect(303, `${site}/app/?billing=cancel`);
  const result = await settlePaypalOrder(orderId).catch(() => "failed" as const);
  res.redirect(303, `${site}/app/?billing=${result === "paid" ? "success" : result === "topup" ? "topup" : result === "pending" ? "pending" : "failed"}`);
}));

/** Stripe sends the customer back here after paying (a plan or a wallet top-up): the session is read from Stripe itself,
 *  then the plan starts or the balance is added, once, whichever arrives first, this page or Stripe's notice. */
billingRouter.get("/stripe/return", route(async (req, res) => {
  const site = (process.env.PUBLIC_APP_URL || "").replace(/\/$/, "");
  const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
  const session = /^cs_[A-Za-z0-9_]{5,200}$/.test(sessionId) ? await readStripeSession(sessionId).catch(() => null) : null;
  if (session?.metadata?.dalilacomTopupId) {
    const paid = await settleStripeTopup(sessionId).catch(() => false);
    return res.redirect(303, `${site}/app/?billing=${paid ? "topup" : "pending"}`);
  }
  const started = session ? await startStripePlan(session).catch(() => false) : false;
  res.redirect(303, `${site}/app/?billing=${started ? "success" : "pending"}`);
}));

async function readStripeSession(sessionId: string) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${key}` } });
  return response.ok ? (await response.json()) as Record<string, any> : null;
}

/** A finished subscription checkout: the plan starts once, and only when the first payment is really in. True when the
 *  plan is on (now or already). Slow bank debits (SEPA) start it later, from the paid invoice. */
async function startStripePlan(session: Record<string, any>) {
  const id = session.metadata?.dalilacomSubscriptionId || session.client_reference_id;
  if (typeof id !== "string" || !session.subscription || session.payment_status !== "paid") return false;
  const sub = await prisma.platformSubscription.findUnique({ where: { id }, include: { plan: true } });
  if (!sub || sub.provider !== "STRIPE") return false;
  // the return page only accepts the session this subscription opened (the notice is signed by Stripe already)
  if (session.id && sub.providerCheckoutId && sub.providerCheckoutId !== session.id) return false;
  if (sub.status !== "PENDING") return sub.status === "ACTIVE";
  const endsAt = new Date(Date.now() + sub.plan.durationDays * DAY);
  const externalId = typeof session.subscription === "string" ? session.subscription : String(session.subscription.id || "");
  return prisma.$transaction(async tx => {
    // claimed first: the return page and the notice can arrive together
    const claimed = await tx.platformSubscription.updateMany({ where: { id, status: "PENDING" }, data: { status: "ACTIVE", providerSubscriptionId: externalId, currentPeriodEnd: endsAt } });
    if (claimed.count === 0) return true;
    await activatePlan(tx, sub.userId, sub.planId, sub.plan.service, endsAt);
    return true;
  });
}

/** The plan paid from the wallet, whatever its section; it then renews by itself until stopped. */
billingRouter.post("/wallet", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  try {
    res.status(201).json(await buyPlanFromWallet(req.user!.id, parsed.data.planId));
  } catch (err) {
    if (err instanceof ApiError) return sendError(res, err.status, err.code, err.message);
    if (err instanceof InsufficientBalanceError) return sendError(res, 409, "INSUFFICIENT_BALANCE", "رصيدك لا يكفي — اشحن محفظتك أولًا", { balance: err.balance, needed: err.needed });
    throw err;
  }
}));

billingRouter.post("/trial", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const priced = await amountFor(parsed.data.planId, req.user!.id);
  if (!priced) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  if (priced.plan.trialDays <= 0) return sendError(res, 409, "TRIAL_UNAVAILABLE", "لا توجد فترة تجربة لهذه الباقة");
  const prior = await prisma.platformSubscription.findFirst({ where: { userId: req.user!.id, provider: "TRIAL", plan: { service: priced.plan.service } } });
  if (prior) return sendError(res, 409, "TRIAL_ALREADY_USED", "سبق استخدام فترة التجربة لهذه الخدمة");
  const endsAt = new Date(Date.now() + priced.plan.trialDays * DAY);
  await prisma.$transaction(async tx => {
    await tx.platformSubscription.create({ data: { userId: req.user!.id, planId: priced.plan.id, provider: "TRIAL", status: "ACTIVE", amountCents: 0, currency: priced.currency, currentPeriodEnd: endsAt } });
    await activatePlan(tx, req.user!.id, priced.plan.id, priced.plan.service, endsAt, "TRIAL");
  });
  res.status(201).json({ ok: true, endsAt });
}));

billingRouter.post("/activate-free", requireAuth, route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const priced = await amountFor(parsed.data.planId, req.user!.id);
  if (!priced) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  if (priced.amountCents !== 0) return sendError(res, 409, "NOT_FREE", "هذه الباقة ليست مجانية");
  const endsAt = new Date(Date.now() + priced.plan.durationDays * DAY);
  await prisma.$transaction(async tx => {
    await tx.platformSubscription.create({ data: { userId: req.user!.id, planId: priced.plan.id, provider: "FREE", status: "ACTIVE", amountCents: 0, currency: priced.currency, currentPeriodEnd: endsAt } });
    await activatePlan(tx, req.user!.id, priced.plan.id, priced.plan.service, endsAt);
  });
  res.status(201).json({ ok: true, endsAt });
}));

/** Will money be taken again by itself? Only a card or PayPal subscription does that: trials, free plans, bank
 *  transfers and one-time PayPal payments just end, so there is nothing to stop. */
function renews(sub: { provider: string; status: string; providerSubscriptionId: string | null; cancelAtPeriodEnd: boolean }) {
  return ["STRIPE", "PAYPAL"].includes(sub.provider) && !!sub.providerSubscriptionId && !sub.cancelAtPeriodEnd && ["ACTIVE", "PAST_DUE"].includes(sub.status);
}

billingRouter.get("/mine", requireAuth, route(async (req, res) => {
  const subscriptions = await prisma.platformSubscription.findMany({ where: { userId: req.user!.id }, include: { plan: { select: { name: true, service: true } } }, orderBy: { createdAt: "desc" }, take: 20 });
  const wallet = await walletSubscriptions(req.user!.id);
  // a plan paid from the wallet is listed once, as its renewing line
  const stale = Date.now() - DAY;
  const listed = subscriptions.filter(sub => !(sub.provider === "WALLET" && wallet.some(w => w.planId === sub.planId))
    // a payment page opened and left, or one that failed to start, is not a subscription to show
    && sub.status !== "FAILED" && !(sub.status === "PENDING" && ["STRIPE", "PAYPAL"].includes(sub.provider) && sub.createdAt.getTime() < stale));
  res.json([...wallet, ...listed.map(sub => ({ ...sub, renews: renews(sub) }))]);
}));

billingRouter.post("/:id/cancel", requireAuth, route(async (req, res) => {
  const wallet = await stopWalletRenewal(req.user!.id, req.params.id);
  if (wallet) return res.json(wallet);
  const sub = await prisma.platformSubscription.findFirst({ where: { id: req.params.id, userId: req.user!.id, provider: { in: ["STRIPE", "PAYPAL"] }, status: { in: ["ACTIVE", "PAST_DUE"] } } });
  if (!sub?.providerSubscriptionId) return sendError(res, 404, "NOT_FOUND", "الاشتراك النشط غير موجود");
  if (sub.provider === "STRIPE") {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return sendError(res, 503, "BILLING_NOT_CONFIGURED", "إعداد Stripe غير مكتمل");
    const form = new URLSearchParams({ cancel_at_period_end: "true" });
    const response = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(sub.providerSubscriptionId)}`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form });
    const result = await response.json() as { error?: { message?: string } };
    if (!response.ok) return sendError(res, 502, "PAYMENT_PROVIDER_ERROR", result.error?.message || "تعذر إلغاء التجديد الآن");
  } else {
    const [token, base] = [await paypalAccessToken(), paypalBase()];
    if (!token) return sendError(res, 503, "PAYMENT_PROVIDER_ERROR", "إعداد PayPal غير مكتمل");
    const response = await fetch(`${base}/v1/billing/subscriptions/${encodeURIComponent(sub.providerSubscriptionId)}/cancel`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ reason: "Customer requested cancellation" }) });
    if (!response.ok) return sendError(res, 502, "PAYMENT_PROVIDER_ERROR", "تعذر إلغاء التجديد الآن");
  }
  await prisma.platformSubscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
  res.json({ ok: true, endsAt: sub.currentPeriodEnd });
}));

function verifyStripe(rawBody: Buffer, header: string | undefined, secret: string) {
  if (!header) return false;
  const parts = header.split(",").map(x => x.split("="));
  const timestamp = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody.toString("utf8")}`).digest();
  return signatures.some(value => { try { const got = Buffer.from(value, "hex"); return got.length === expected.length && timingSafeEqual(got, expected); } catch { return false; } });
}

/** Stripe API 2025-03-31 moved an invoice's subscription id under `parent`; older webhook versions keep it on top. */
function invoiceSubscriptionId(invoice: Record<string, any>) {
  return String(invoice.parent?.subscription_details?.subscription || invoice.subscription || "");
}

async function deactivatePlan(tx: Prisma.TransactionClient, userId: string, service: ServiceKind, planId: string) {
  const now = new Date();
  if (service === "RESPONDER_BASIC") await tx.responderEntitlement.updateMany({ where: { userId, planId, status: { in: ["ACTIVE", "TRIAL"] } }, data: { status: "EXPIRED", periodEnd: now } });
  if (service === "MEMBERSHIP") await tx.membership.updateMany({ where: { userId, status: "ACTIVE" }, data: { endDate: now } });
  if (service === "RESPONDER_CUSTOMER" || service === "RESPONDER_MERCHANT") await tx.responderSubscription.updateMany({ where: { userId, status: "ACTIVE" }, data: { status: "EXPIRED", periodEnd: now } });
  if (service === "MERCHANT_ACCOUNT") {
    await tx.merchantProfile.updateMany({ where: { userId }, data: { planEndsAt: now } });
    await tx.marketplaceSubscription.updateMany({ where: { userId }, data: { endsAt: now } });
  }
}

billingRouter.post("/webhook/stripe", route(async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const rawBody = (req as any).rawBody as Buffer | undefined;
  if (!secret || !rawBody) return sendError(res, 503, "BILLING_NOT_CONFIGURED", "إعداد استقبال إشعارات الدفع غير مكتمل");
  if (!verifyStripe(rawBody, req.headers["stripe-signature"] as string | undefined, secret)) return sendError(res, 401, "AUTH_INVALID_SIGNATURE", "إشعار الدفع غير موثوق");
  const event = req.body as { type?: string; data?: { object?: Record<string, any> } };
  const object = event.data?.object || {};
  if (event.type === "checkout.session.completed" && object.metadata?.dalilacomTopupId) {
    await creditStripeSession(object);
  } else if (event.type === "checkout.session.completed") {
    // SEPA and other delayed methods can complete checkout before the first payment settles:
    // no service until Stripe confirms the payment (invoice.paid also handles this).
    await startStripePlan(object);
  } else if (event.type === "invoice.paid") {
    const externalId = invoiceSubscriptionId(object);
    const invoiceId = String(object.id || "");
    let sub = externalId ? await prisma.platformSubscription.findUnique({ where: { providerSubscriptionId: externalId }, include: { plan: true } }) : null;
    // A delayed first payment (SEPA) arrives before we know Stripe's subscription id: find it by our own id.
    const localId = object.parent?.subscription_details?.metadata?.dalilacomSubscriptionId || object.subscription_details?.metadata?.dalilacomSubscriptionId;
    if (!sub && externalId && typeof localId === "string") sub = await prisma.platformSubscription.findFirst({ where: { id: localId, provider: "STRIPE", status: "PENDING" }, include: { plan: true } });
    if (sub && invoiceId && sub.latestInvoiceId !== invoiceId) {
      const periodEndUnix = object.lines?.data?.[0]?.period?.end;
      const endsAt = typeof periodEndUnix === "number" ? new Date(periodEndUnix * 1000) : new Date(Date.now() + sub.plan.durationDays * DAY);
      await prisma.$transaction(async tx => {
        // claimed first: when Stripe delivers the same invoice twice at once, only one delivery goes on
        const claimed = await tx.platformSubscription.updateMany({ where: { id: sub.id, OR: [{ latestInvoiceId: null }, { latestInvoiceId: { not: invoiceId } }] }, data: { status: "ACTIVE", providerSubscriptionId: externalId, latestInvoiceId: invoiceId, currentPeriodEnd: endsAt } });
        if (claimed.count === 0) return;
        await activatePlan(tx, sub!.userId, sub!.planId, sub!.plan.service, endsAt);
        await commissionOnPayment(tx, { userId: sub!.userId, plan: sub!.plan, amountCents: Number(object.amount_paid ?? sub!.amountCents), currency: String(object.currency || sub!.currency).toUpperCase(), payment: `stripe:${invoiceId}` });
      });
    }
  } else if (event.type === "invoice.payment_failed") {
    const externalId = invoiceSubscriptionId(object);
    if (externalId) await prisma.platformSubscription.updateMany({ where: { providerSubscriptionId: externalId }, data: { status: "PAST_DUE" } });
  } else if (event.type === "customer.subscription.deleted") {
    const externalId = String(object.id || "");
    const sub = externalId ? await prisma.platformSubscription.findFirst({ where: { providerSubscriptionId: externalId } }) : null;
    if (sub) await prisma.$transaction(async tx => {
      await tx.platformSubscription.update({ where: { id: sub.id }, data: { status: "CANCELLED", currentPeriodEnd: new Date() } });
      await deactivatePlan(tx, sub.userId, (await tx.servicePlan.findUniqueOrThrow({ where: { id: sub.planId } })).service, sub.planId);
    });
  }
  res.json({ received: true });
}));

billingRouter.post("/webhook/paypal", route(async (req, res) => {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  const [token, base] = [await paypalAccessToken(), paypalBase()];
  if (!webhookId || !token) return sendError(res, 503, "BILLING_NOT_CONFIGURED", "إعداد استقبال إشعارات PayPal غير مكتمل");
  const verifyBody = {
    auth_algo: req.headers["paypal-auth-algo"],
    cert_url: req.headers["paypal-cert-url"],
    transmission_id: req.headers["paypal-transmission-id"],
    transmission_sig: req.headers["paypal-transmission-sig"],
    transmission_time: req.headers["paypal-transmission-time"],
    webhook_id: webhookId,
    webhook_event: req.body,
  };
  const verification = await fetch(`${base}/v1/notifications/verify-webhook-signature`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(verifyBody) });
  const verified = await verification.json() as { verification_status?: string };
  if (!verification.ok || verified.verification_status !== "SUCCESS") return sendError(res, 401, "AUTH_INVALID_SIGNATURE", "إشعار PayPal غير موثوق");
  const event = req.body as { event_type?: string; resource?: Record<string, any> };
  const resource = event.resource || {};
  // one-time payments: the customer may close the page before coming back, so PayPal's own notice captures and settles it
  if (event.event_type === "CHECKOUT.ORDER.APPROVED" || event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
    const orderId = String(event.event_type === "CHECKOUT.ORDER.APPROVED" ? resource.id || "" : resource.supplementary_data?.related_ids?.order_id || "");
    if (orderId) await settlePaypalOrder(orderId);
    return res.json({ received: true });
  }
  const externalId = String(resource.billing_agreement_id || resource.billing_subscription_id || resource.id || "");
  const localId = typeof resource.custom_id === "string" ? resource.custom_id : null;
  const sub = localId
    ? await prisma.platformSubscription.findFirst({ where: { id: localId, provider: "PAYPAL" }, include: { plan: true } })
    : externalId ? await prisma.platformSubscription.findFirst({ where: { providerSubscriptionId: externalId, provider: "PAYPAL" }, include: { plan: true } }) : null;
  if (sub && event.event_type === "BILLING.SUBSCRIPTION.ACTIVATED" && sub.status !== "ACTIVE") {
    const scheduled = resource.billing_info?.next_billing_time ? new Date(resource.billing_info.next_billing_time) : null;
    const endsAt = scheduled && !Number.isNaN(scheduled.getTime()) ? scheduled : new Date(Date.now() + sub.plan.durationDays * DAY);
    await prisma.$transaction(async tx => {
      await tx.platformSubscription.update({ where: { id: sub.id }, data: { status: "ACTIVE", providerSubscriptionId: externalId || sub.providerSubscriptionId, currentPeriodEnd: endsAt } });
      await activatePlan(tx, sub.userId, sub.planId, sub.plan.service, endsAt);
    });
  } else if (sub && event.event_type === "PAYMENT.SALE.COMPLETED") {
    const invoiceId = String(resource.id || "");
    if (invoiceId && invoiceId !== sub.latestInvoiceId) {
      const endsAt = new Date(Date.now() + sub.plan.durationDays * DAY);
      await prisma.$transaction(async tx => {
        const claimed = await tx.platformSubscription.updateMany({ where: { id: sub.id, OR: [{ latestInvoiceId: null }, { latestInvoiceId: { not: invoiceId } }] }, data: { status: "ACTIVE", latestInvoiceId: invoiceId, currentPeriodEnd: endsAt } });
        if (claimed.count === 0) return;
        await activatePlan(tx, sub.userId, sub.planId, sub.plan.service, endsAt);
        const total = Number(resource.amount?.total);
        await commissionOnPayment(tx, { userId: sub.userId, plan: sub.plan, amountCents: total > 0 ? Math.round(total * 100) : sub.amountCents, currency: String(resource.amount?.currency || sub.currency).toUpperCase(), payment: `paypal-sale:${invoiceId}` });
      });
    }
  } else if (sub && event.event_type === "BILLING.SUBSCRIPTION.PAYMENT.FAILED") {
    await prisma.platformSubscription.update({ where: { id: sub.id }, data: { status: "PAST_DUE" } });
  } else if (sub && ["BILLING.SUBSCRIPTION.CANCELLED", "BILLING.SUBSCRIPTION.EXPIRED"].includes(event.event_type || "")) {
    await prisma.$transaction(async tx => {
      await tx.platformSubscription.update({ where: { id: sub.id }, data: { status: "CANCELLED", currentPeriodEnd: new Date() } });
      await deactivatePlan(tx, sub.userId, sub.plan.service, sub.planId);
    });
  }
  res.json({ received: true });
}));

