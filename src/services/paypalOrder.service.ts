import { prisma } from "../prisma";
import { commissionOnPayment } from "./referral.service";
import { activatePlan } from "./planActivation.service";
import { notify } from "./notification.service";
import { creditTopup } from "./walletTopup.service";

/**
 * A plan paid once through PayPal (Orders v2): no PayPal plan has to be made for each of our plans. The customer approves
 * the payment on PayPal, we capture it, and only a completed capture of the right amount starts the plan. The capture can
 * come from the customer returning to the site or from PayPal's webhook; whichever arrives first wins, the other does nothing.
 */
const DAY = 86_400_000;

/** Currencies PayPal accepts; HUF, JPY and TWD take whole numbers only. */
export const PAYPAL_CURRENCIES = new Set(["AUD", "BRL", "CAD", "CNY", "CZK", "DKK", "EUR", "HKD", "HUF", "ILS", "JPY", "MYR", "MXN", "TWD", "NZD", "NOK", "PHP", "PLN", "GBP", "SGD", "SEK", "CHF", "THB", "USD"]);
const WHOLE = new Set(["HUF", "JPY", "TWD"]);

export const paypalBase = () => process.env.PAYPAL_API_BASE || "https://api-m.paypal.com";
export const paypalKeys = () => !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
export const paypalTakes = (currency: string) => paypalKeys() && PAYPAL_CURRENCIES.has(currency.toUpperCase());

export async function paypalAccessToken() {
  const id = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) return null;
  const response = await fetch(`${paypalBase()}/v1/oauth2/token`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
  const data = await response.json().catch(() => ({})) as { access_token?: string };
  return response.ok ? data.access_token ?? null : null;
}

export const paypalValue = (cents: number, currency: string) => WHOLE.has(currency.toUpperCase()) ? String(Math.round(cents / 100)) : (cents / 100).toFixed(2);

/** Opens a PayPal order for a pending subscription row and returns the page where the customer approves it. */
export async function createPaypalOrder(input: { subscriptionId: string; amountCents: number; currency: string; planName: string; origin: string }) {
  const token = await paypalAccessToken();
  if (!token) return { error: "PayPal غير مهيأ بعد. يلزم ربط مفاتيح الحساب." } as const;
  const currency = input.currency.toUpperCase();
  const back = `${input.origin.replace(/\/$/, "")}/billing/paypal/return`;
  const response = await fetch(`${paypalBase()}/v2/checkout/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "PayPal-Request-Id": `dl-${input.subscriptionId}` },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [{ reference_id: input.subscriptionId, custom_id: input.subscriptionId, description: `Dalilacom - ${input.planName}`.slice(0, 127), amount: { currency_code: currency, value: paypalValue(input.amountCents, currency) } }],
      payment_source: { paypal: { experience_context: { brand_name: "Dalilacom", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW", return_url: back, cancel_url: `${back}?cancel=1` } } },
    }),
  });
  const order = await response.json().catch(() => ({})) as { id?: string; links?: Array<{ rel: string; href: string }>; message?: string };
  const approve = order.links?.find(l => l.rel === "payer-action" || l.rel === "approve")?.href;
  if (!response.ok || !order.id || !approve) return { error: order.message || "تعذر بدء دفع PayPal." } as const;
  return { orderId: order.id, approveUrl: approve } as const;
}

type PaypalOrder = { id?: string; status?: string; purchase_units?: Array<{ custom_id?: string; payments?: { captures?: Array<{ id?: string; status?: string; custom_id?: string; amount?: { currency_code?: string; value?: string } }> } }> };

/**
 * Captures an approved order if needed and starts the plan once the money is really captured.
 * Returns "paid" when the plan runs (now or before), "pending" when PayPal still holds the money, "failed" otherwise.
 */
/** Captures an approved order if needed and reads it back; null when PayPal cannot be reached. */
async function captureOrder(orderId: string, requestKey: string): Promise<PaypalOrder | null> {
  const token = await paypalAccessToken();
  if (!token) return null;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const read = async () => await (await fetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}`, { headers })).json().catch(() => ({})) as PaypalOrder;
  const order = await read();
  if (order.status !== "APPROVED") return order;
  const captured = await fetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", headers: { ...headers, "PayPal-Request-Id": `dl-cap-${requestKey}` } });
  // a capture already made by the other path answers 422: read the order again instead
  return captured.ok ? await captured.json().catch(() => ({})) as PaypalOrder : read();
}

/** A wallet top-up paid by PayPal: the balance is added once, only for a completed capture of the right amount. */
async function settlePaypalTopup(orderId: string): Promise<"topup" | "pending" | "failed"> {
  const topup = await prisma.topUpRequest.findFirst({ where: { method: "PAYPAL", reference: orderId } });
  if (!topup) return "failed";
  if (topup.status === "APPROVED") return "topup";
  const order = await captureOrder(orderId, topup.id);
  if (!order) return "failed";
  const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) return order.status === "VOIDED" ? "failed" : "pending";
  if (capture.status === "PENDING") return "pending";
  const paidRight = capture.status === "COMPLETED" && capture.amount?.currency_code === "USD" && capture.amount?.value === (topup.amountClaimed ?? 0).toFixed(2)
    && (capture.custom_id ?? order.purchase_units?.[0]?.custom_id) === topup.id;
  if (!paidRight) return "failed";
  await creditTopup(topup.id);
  return "topup";
}

export async function settlePaypalOrder(orderId: string): Promise<"paid" | "topup" | "pending" | "failed"> {
  const sub = await prisma.platformSubscription.findFirst({ where: { providerCheckoutId: orderId, provider: "PAYPAL" }, include: { plan: true } });
  if (!sub) return settlePaypalTopup(orderId);
  if (sub.status === "ACTIVE") return "paid";
  const order = await captureOrder(orderId, sub.id);
  if (!order) return "failed";
  const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) return order.status === "VOIDED" ? "failed" : "pending";
  if (capture.status === "PENDING") return "pending";
  if (capture.status !== "COMPLETED") return "failed";
  const currency = sub.currency.toUpperCase();
  const paidRight = capture.amount?.currency_code === currency && capture.amount?.value === paypalValue(sub.amountCents, currency)
    && (capture.custom_id ?? order.purchase_units?.[0]?.custom_id) === sub.id;
  if (!paidRight) return "failed";
  const endsAt = await prisma.$transaction(async tx => {
    const claimed = await tx.platformSubscription.updateMany({ where: { id: sub.id, status: "PENDING" }, data: { status: "ACTIVE", latestInvoiceId: capture.id ?? null } });
    if (claimed.count === 0) return null;
    const running = await tx.platformSubscription.findFirst({ where: { userId: sub.userId, planId: sub.planId, status: "ACTIVE", id: { not: sub.id }, currentPeriodEnd: { gt: new Date() } }, orderBy: { currentPeriodEnd: "desc" } });
    const end = new Date((running?.currentPeriodEnd ?? new Date()).getTime() + sub.plan.durationDays * DAY);
    await tx.platformSubscription.update({ where: { id: sub.id }, data: { currentPeriodEnd: end } });
    await activatePlan(tx, sub.userId, sub.planId, sub.plan.service, end);
    await commissionOnPayment(tx, { userId: sub.userId, plan: sub.plan, amountCents: sub.amountCents, currency, payment: `paypal:${sub.id}` });
    return end;
  });
  if (endsAt) await notify({ userId: sub.userId, type: "SYSTEM", title: "تم الدفع عبر PayPal", body: `بدأت باقة ${sub.plan.name} وتنتهي في ${endsAt.toISOString().slice(0, 10)}`, data: { subscriptionId: sub.id } }).catch(() => null);
  return "paid";
}
