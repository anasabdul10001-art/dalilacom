import { prisma } from "../prisma";
import { activatePlan } from "./planActivation.service";
import { notify } from "./notification.service";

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
export async function settlePaypalOrder(orderId: string): Promise<"paid" | "pending" | "failed"> {
  const sub = await prisma.platformSubscription.findFirst({ where: { providerCheckoutId: orderId, provider: "PAYPAL" }, include: { plan: true } });
  if (!sub) return "failed";
  if (sub.status === "ACTIVE") return "paid";
  const token = await paypalAccessToken();
  if (!token) return "failed";
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let order = await (await fetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}`, { headers })).json().catch(() => ({})) as PaypalOrder;
  if (order.status === "APPROVED") {
    const captured = await fetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", headers: { ...headers, "PayPal-Request-Id": `dl-cap-${sub.id}` } });
    const body = await captured.json().catch(() => ({})) as PaypalOrder;
    // a capture already made by the other path answers 422: read the order again instead
    order = captured.ok ? body : await (await fetch(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}`, { headers })).json().catch(() => ({})) as PaypalOrder;
  }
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
    return end;
  });
  if (endsAt) await notify({ userId: sub.userId, type: "SYSTEM", title: "تم الدفع عبر PayPal", body: `بدأت باقة ${sub.plan.name} وتنتهي في ${endsAt.toISOString().slice(0, 10)}`, data: { subscriptionId: sub.id } }).catch(() => null);
  return "paid";
}
