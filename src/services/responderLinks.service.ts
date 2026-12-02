import type { ResponderSubscription } from "@prisma/client";
import { prisma } from "../prisma";
import { translateText } from "../i18n";
import { intentOf } from "../lib/orderIntent";
import { findDoctor, hasOfficeHours } from "./appointmentProvider.service";
import { normalizeText } from "./category.service";

/**
 * Ordering and booking from a conversation. The responder takes no order and no payment itself: it sends the link of the
 * owner's own Dalilacom page, and the customer finishes there with an account, so stock and appointment times stay true.
 * Each kind is sent only when the owner switched it on and the account can really take it.
 */
const HOUR = 60 * 60 * 1000;

const baseUrl = () => (process.env.PUBLIC_BASE_URL || "https://dalilacom.com").replace(/\/+$/, "");

/** What a shopper can put in a cart: a visible, reviewed product with stock that is not sold by auction. */
const sellable = (merchantId: string) => ({ merchantId, isActive: true, moderation: "APPROVED" as const, stock: { gt: 0 }, auction: { is: null } });

/** What the account can take right now: orders (an approved shop with something to sell) and appointment bookings. */
export async function linkAbilities(userId: string): Promise<{ shopId: string | null; orders: boolean; booking: boolean }> {
  const shop = await prisma.merchantProfile.findUnique({ where: { userId }, select: { id: true, approvalStatus: true } });
  if (!shop || shop.approvalStatus !== "APPROVED") return { shopId: null, orders: false, booking: false };
  const [products, provider, setting] = await Promise.all([
    prisma.product.count({ where: sellable(shop.id), take: 1 }),
    findDoctor(shop.id),
    prisma.doctorAppointmentSetting.findUnique({ where: { doctorMerchantId: shop.id }, select: { enabled: true } }),
  ]);
  return { shopId: shop.id, orders: products > 0, booking: !!provider && !!setting?.enabled && hasOfficeHours(provider.openingHours) };
}

/**
 * The one product the message names, or null when it names none or could mean several. At least half of the words of the
 * product's name must be in the message.
 */
async function namedProduct(merchantId: string, message: string): Promise<{ id: string; name: string } | null> {
  const bare = (word: string) => word.replace(/^(وال|بال|لل|ال)(?=.{2,})/, "");
  const wordsOf = (text: string) => [...new Set(normalizeText(text).split(" ").map(bare).filter((w) => w.length >= 3))];
  const said = new Set(wordsOf(message));
  const products = await prisma.product.findMany({ where: sellable(merchantId), orderBy: [{ soldCount: "desc" }, { createdAt: "desc" }], take: 500, select: { id: true, name: true } });
  let best: { id: string; name: string } | null = null;
  let bestScore = 0;
  let tied = false;
  for (const product of products) {
    const name = wordsOf(product.name);
    const score = name.filter((w) => said.has(w)).length;
    if (!score || score * 2 < name.length) continue;
    if (score > bestScore) [best, bestScore, tied] = [product, score, false];
    else if (score === bestScore) tied = true;
  }
  return tied ? null : best;
}

export interface LinkOffer {
  kind: "order_link" | "booking_link";
  url: string;
  text: string;
}

/**
 * The link to send for this message, in the customer's language, or undefined: nothing was asked for, that kind is off or
 * not possible, or the same link already went into this conversation within the last hour. The address and a product's
 * name each sit on a line of their own.
 */
export async function linkOfferFor(
  sub: ResponderSubscription,
  connectionId: string,
  conversationRef: string,
  message: string,
  language: string,
): Promise<LinkOffer | undefined> {
  if (!sub.orderLinks && !sub.bookingLinks) return undefined;
  const asked = intentOf(message);
  if (!(asked.book && sub.bookingLinks) && !(asked.order && sub.orderLinks)) return undefined;
  const can = await linkAbilities(sub.userId);
  const say = (text: string) => translateText(text, language);
  let offer: LinkOffer;
  if (asked.book && sub.bookingLinks && can.booking) {
    const url = `${baseUrl()}/app/?book=${can.shopId}`;
    offer = { kind: "booking_link", url, text: [say("يمكنك اختيار الوقت المناسب وحجز موعدك من هذا الرابط:"), url, say("تحتاج إلى حساب في دليلكم لتأكيد الحجز.")].join("\n") };
  } else if (asked.order && sub.orderLinks && can.orders) {
    const product = await namedProduct(can.shopId!, message);
    // the shop travels with a product link: should the product be gone by then, the shop's page opens instead
    const url = product ? `${baseUrl()}/app/?product=${product.id}&shop=${can.shopId}` : `${baseUrl()}/app/?merchant=${can.shopId}`;
    const lines = product
      ? [say("يمكنك طلب هذا المنتج من متجرنا في دليلكم:"), product.name, url]
      : [say("يمكنك اختيار ما تريد وطلبه من متجرنا في دليلكم:"), url];
    offer = { kind: "order_link", url, text: [...lines, say("تحتاج إلى حساب في دليلكم لإتمام الطلب.")].join("\n") };
  } else {
    return undefined;
  }
  const recent = await prisma.responderInteraction.findMany({
    where: { connectionId, conversationRef, createdAt: { gte: new Date(Date.now() - HOUR) } },
    select: { reply: true, greetings: true },
  });
  if (recent.some((row) => [row.reply ?? "", ...row.greetings].some((text) => text.includes(offer.url)))) return undefined;
  return offer;
}
