import { prisma } from "../prisma";
import { ApiError } from "../lib/apiError";
import { adjustBalance } from "./wallet.service";
import { createPaypalOrder, paypalTakes } from "./paypalOrder.service";
import { getSettings, type BankAccount } from "./settings.service";
import { notify } from "./notification.service";

/**
 * Putting money into the wallet with the same ways a plan is paid: card, PayPal (both added at once) and a transfer to the
 * owner's bank account (confirmed by the team, like the other transfers). One TopUpRequest row per payment.
 */
export const MIN_USD = 1;
export const MAX_USD = 500;
export const BANK = "BANK";

export const bankAsWallet = (bank: BankAccount) => ({
  key: BANK,
  label: "تحويل بنكي",
  accountNumber: bank.iban,
  instructions: [bank.accountName, bank.bankName, bank.swift].filter(Boolean).join(" · "),
  currency: bank.currency || "USD",
});

export async function startOnlineTopup(userId: string, provider: "STRIPE" | "PAYPAL", usd: number) {
  const origin = process.env.PUBLIC_APP_URL?.replace(/\/$/, "");
  const key = process.env.STRIPE_SECRET_KEY;
  if (!origin || (provider === "STRIPE" ? !key : !paypalTakes("USD"))) throw new ApiError(503, "BILLING_NOT_CONFIGURED", "طريقة الدفع هذه غير متاحة حاليًا");
  const cents = Math.round(usd * 100);
  const credits = Math.floor((cents * (await getSettings()).creditsPerUsd) / 100);
  if (credits <= 0) throw new ApiError(400, "BAD_REQUEST", "المبلغ صغير جدًا");
  const topup = await prisma.topUpRequest.create({ data: { userId, method: provider, reference: `new-${userId}-${Date.now()}`, amountClaimed: cents / 100, currency: "USD", amountCredits: credits } });
  const fail = async (message: string): Promise<never> => {
    await prisma.topUpRequest.update({ where: { id: topup.id }, data: { status: "REJECTED", note: message.slice(0, 200) } });
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "تعذر بدء الدفع. حاول لاحقًا.");
  };

  if (provider === "PAYPAL") {
    const order = await createPaypalOrder({ subscriptionId: topup.id, amountCents: cents, currency: "USD", planName: "Wallet", origin });
    if ("error" in order) return fail(String(order.error));
    await prisma.topUpRequest.update({ where: { id: topup.id }, data: { reference: order.orderId } });
    return { checkoutUrl: order.approveUrl };
  }

  const params = new URLSearchParams({
    mode: "payment",
    // cards (with Apple and Google Pay) only: they are confirmed at once, so no balance waits on a slow bank debit
    "payment_method_types[0]": "card",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": "Dalilacom wallet",
    "metadata[dalilacomTopupId]": topup.id,
    success_url: `${origin}/billing/stripe/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/app/?billing=cancel`,
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body: params });
  const session = (await response.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || !session.id || !session.url) return fail(session.error?.message || "stripe");
  await prisma.topUpRequest.update({ where: { id: topup.id }, data: { reference: session.id } });
  return { checkoutUrl: session.url };
}

/** Adds the balance of a paid online top-up, once however many times the payment is reported. */
export async function creditTopup(id: string) {
  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.topUpRequest.updateMany({ where: { id, status: "PENDING", method: { in: ["STRIPE", "PAYPAL"] } }, data: { status: "APPROVED", verifiedBy: "AUTO" } });
    if (claimed.count === 0) return null;
    const topup = await tx.topUpRequest.findUniqueOrThrow({ where: { id } });
    await adjustBalance(tx, topup.userId, topup.amountCredits!, "TOPUP", `${topup.method.toLowerCase()}:${topup.reference}`);
    return topup;
  });
  if (done) await notify({ userId: done.userId, type: "SYSTEM", title: "شُحنت محفظتك", body: `أُضيف ${done.amountClaimed!.toFixed(2)} دولار إلى رصيدك.`, data: { topupId: id } }).catch(() => null);
}

type StripeSession = { id?: string; payment_status?: string; amount_total?: number; currency?: string; metadata?: Record<string, string> };

/** A finished Stripe session (from the webhook or read back from Stripe): credited only when really paid in full. */
export async function creditStripeSession(session: StripeSession): Promise<boolean> {
  const id = session.metadata?.dalilacomTopupId;
  if (!id || session.payment_status !== "paid") return false;
  const topup = await prisma.topUpRequest.findFirst({ where: { id, method: "STRIPE", reference: session.id ?? "" } });
  if (!topup || session.currency !== "usd" || session.amount_total !== Math.round((topup.amountClaimed ?? 0) * 100)) return false;
  await creditTopup(topup.id);
  return true;
}

export async function settleStripeTopup(sessionId: string): Promise<boolean> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return false;
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!response.ok) return false;
  return creditStripeSession((await response.json()) as StripeSession);
}
