import { SellerPaymentProvider } from "@prisma/client";

/**
 * Ways a buyer pays a shop for an order. The money always goes straight to the shop's own account: Dalilacom never
 * receives or holds it. The buyer sends the transaction number and the shop confirms the money arrived.
 */
export const isSellerTransfer = (method: string): method is SellerPaymentProvider => method in SellerPaymentProvider;

/** The account as it is saved, or what is wrong with it. Links are limited to the payment companies' own addresses. */
export function sellerAccount(provider: SellerPaymentProvider, value: string): { value: string } | { error: string } {
  const text = value.trim();
  if (provider === "IBAN") {
    const iban = text.replace(/\s+/g, "").toUpperCase();
    return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) ? { value: iban } : { error: "رقم الحساب الدولي غير صحيح" };
  }
  if (provider === "PAYPAL") {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { value: text };
    const name = /^(?:https:\/\/)?(?:www\.)?(?:paypal\.me|paypal\.com\/paypalme)\/([A-Za-z0-9]{1,40})\/?$/i.exec(text)?.[1];
    return name ? { value: `https://paypal.me/${name}` } : { error: "اكتب بريد باي بال أو رابط paypal.me" };
  }
  if (provider === "CARD_LINK") {
    return /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]{5,100}$/.test(text) ? { value: text } : { error: "الصق رابط الدفع من Stripe الذي يبدأ بـ https://buy.stripe.com/" };
  }
  return text.length <= 40 ? { value: text } : { error: "رقم الحساب أطول من المسموح" };
}
