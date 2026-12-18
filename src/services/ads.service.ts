import { AdBooking, BannerBooking, Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { ApiError } from "../lib/apiError";
import { getSettings } from "./settings.service";
import { adjustBalance, InsufficientBalanceError } from "./wallet.service";
import { notify } from "./notification.service";
import { onlyCountry } from "./viewerCountry.service";

/** How many advertising spaces the store's front page has in each country (the picks beside the big banner). */
export const AD_SLOTS = 6;
const DAY_MS = 86_400_000;
const MAX_ADVANCE_DAYS = 60;

export class AdError extends ApiError {
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(status, code, message, details);
  }
}

/** A booking holds its space from the moment it is made (pending or approved) until it ends. */
const holdsSlot: Prisma.AdBookingWhereInput = { status: { in: ["PENDING", "ACTIVE"] } };

async function freeSlot(tx: Prisma.TransactionClient, country: string, start: Date, end: Date, excludeId?: string): Promise<number | null> {
  const busy = await tx.adBooking.findMany({
    where: { countryCode: country, ...holdsSlot, startsAt: { lt: end }, endsAt: { gt: start }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { slot: true },
  });
  const taken = new Set(busy.map((b) => b.slot));
  for (let slot = 1; slot <= AD_SLOTS; slot++) if (!taken.has(slot)) return slot;
  return null;
}

/** The first moment from `from` on at which a space is free for `days` days: right when some booking ends. */
async function nextAvailable(country: string, from: Date, days: number): Promise<Date | null> {
  const booked = await prisma.adBooking.findMany({
    where: { countryCode: country, ...holdsSlot, endsAt: { gt: from } },
    select: { slot: true, startsAt: true, endsAt: true },
  });
  const candidates = [...new Set(booked.map((b) => b.endsAt.getTime()))].sort((x, y) => x - y);
  for (const c of candidates) {
    const start = c;
    const end = c + days * DAY_MS;
    const taken = new Set(booked.filter((b) => b.startsAt.getTime() < end && b.endsAt.getTime() > start).map((b) => b.slot));
    if (taken.size < AD_SLOTS && c - from.getTime() <= MAX_ADVANCE_DAYS * DAY_MS) return new Date(c);
  }
  return null;
}

export async function ownMerchant(userId: string) {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId }, include: { user: { select: { countryCode: true } } } });
  if (!merchant) throw new AdError(404, "NOT_FOUND", "ليس لديك متجر");
  if (merchant.approvalStatus !== "APPROVED") throw new AdError(403, "FORBIDDEN", "متجرك لم يُعتمد بعد");
  return merchant;
}

/** The country whose advertising spaces a shop books: the platform's only one, otherwise the shop owner's. */
async function adCountry(merchant: { user: { countryCode: string | null } }): Promise<string> {
  return (await onlyCountry()) ?? merchant.user.countryCode ?? "SY";
}

export interface AdDay {
  date: string; // YYYY-MM-DD (UTC)
  free: number; // spaces free on that day
  canStart: boolean; // the chosen number of days fits there, starting that day (today = starting now)
}

/**
 * The next 60 days of the store's advertising spaces, for a calendar: how many of the spaces are free each day, and whether
 * an ad of `days` days could start that day (a space free for all of its length).
 */
export async function adAvailability(userId: string, days: number): Promise<{ slots: number; days: AdDay[] }> {
  const merchant = await ownMerchant(userId);
  const country = await adCountry(merchant);
  const now = Date.now();
  const today = new Date(now);
  const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const booked = await prisma.adBooking.findMany({
    where: { countryCode: country, ...holdsSlot, endsAt: { gt: new Date(now) }, startsAt: { lt: new Date(startOfToday + (MAX_ADVANCE_DAYS + days + 1) * DAY_MS) } },
    select: { slot: true, startsAt: true, endsAt: true },
  });
  const busy = (from: number, to: number) => new Set(booked.filter((b) => b.startsAt.getTime() < to && b.endsAt.getTime() > from).map((b) => b.slot)).size;
  const out: AdDay[] = [];
  for (let i = 0; i < MAX_ADVANCE_DAYS; i++) {
    const dayStart = startOfToday + i * DAY_MS;
    const from = i === 0 ? now : dayStart; // an ad booked for today starts now
    out.push({
      date: new Date(dayStart).toISOString().slice(0, 10),
      free: AD_SLOTS - busy(from, dayStart + DAY_MS),
      canStart: busy(from, from + days * DAY_MS) < AD_SLOTS,
    });
  }
  return { slots: AD_SLOTS, days: out };
}

export interface BookInput {
  userId: string;
  productId: string;
  days: number;
  /** When it should start; omitted or in the past = now. */
  start?: Date;
}

export async function bookAd(input: BookInput): Promise<AdBooking> {
  const settings = await getSettings();
  const merchant = await ownMerchant(input.userId);
  const pack = settings.ads.packages.find((p) => p.days === input.days);
  if (!pack) throw new AdError(400, "BAD_REQUEST", "هذه المدة غير متاحة");

  const product = await prisma.product.findUnique({ where: { id: input.productId } });
  if (!product || product.merchantId !== merchant.id) throw new AdError(404, "NOT_FOUND", "المنتج غير موجود في متجرك");
  if (product.moderation !== "APPROVED") throw new AdError(400, "BAD_REQUEST", "لم يُقبل المنتج من المراجعة بعد");
  if (!product.isActive || product.stock <= 0) throw new AdError(400, "BAD_REQUEST", "يجب أن يكون المنتج ظاهرًا ومتوفرًا في المخزون ليتم الإعلان عنه");

  const now = new Date();
  const requested = input.start && input.start.getTime() > now.getTime() ? input.start : now;
  if (requested.getTime() > now.getTime() + MAX_ADVANCE_DAYS * DAY_MS) throw new AdError(400, "BAD_REQUEST", "الحجز المسبق أقصاه 60 يومًا");
  const startsAt = requested;
  const endsAt = new Date(startsAt.getTime() + pack.days * DAY_MS);
  // with a single country on the platform every shop advertises in it
  const country = await adCountry(merchant);

  try {
    return await prisma.$transaction(async (tx) => {
      const slot = await freeSlot(tx, country, startsAt, endsAt);
      if (slot === null) {
        const next = await nextAvailable(country, startsAt, pack.days);
        throw new AdError(409, "NO_SPACE", "كل المساحات الإعلانية محجوزة في هذا الوقت", { nextAvailable: next?.toISOString() ?? null });
      }
      if (pack.credits > 0) await adjustBalance(tx, input.userId, -pack.credits, "AD", `ad:${product.id}`);
      return tx.adBooking.create({
        data: {
          merchantId: merchant.id,
          productId: product.id,
          countryCode: country,
          days: pack.days,
          credits: pack.credits,
          status: settings.ads.autoApprove ? "ACTIVE" : "PENDING",
          requestedStart: requested,
          startsAt,
          endsAt,
          slot,
        },
      });
    });
  } catch (err) {
    if (err instanceof InsufficientBalanceError) throw new AdError(402, "INSUFFICIENT_BALANCE", "رصيد محفظتك غير كافٍ، اشحنها أولًا", { balance: err.balance, needed: err.needed });
    throw err;
  }
}

async function refund(tx: Prisma.TransactionClient, ad: AdBooking, why: string) {
  if (ad.credits > 0) await adjustBalance(tx, (await tx.merchantProfile.findUniqueOrThrow({ where: { id: ad.merchantId } })).userId, ad.credits, "AD", `${why}:${ad.id}`);
}

async function ownerOf(ad: AdBooking): Promise<string> {
  return (await prisma.merchantProfile.findUniqueOrThrow({ where: { id: ad.merchantId }, select: { userId: true } })).userId;
}

export async function approveAd(id: string): Promise<AdBooking> {
  const ad = await prisma.adBooking.findUnique({ where: { id } });
  if (!ad) throw new AdError(404, "NOT_FOUND", "الحجز غير موجود");
  if (ad.status !== "PENDING") throw new AdError(409, "CONFLICT", "هذا الحجز تمت معالجته من قبل");

  // the booking may have waited longer than its start: it then starts now and keeps its full number of days
  const now = new Date();
  const startsAt = ad.startsAt.getTime() < now.getTime() ? now : ad.startsAt;
  const endsAt = new Date(startsAt.getTime() + ad.days * DAY_MS);
  const updated = await prisma.$transaction(async (tx) => {
    const slot = await freeSlot(tx, ad.countryCode, startsAt, endsAt, ad.id);
    if (slot === null) throw new AdError(409, "NO_SPACE", "لم تعد هناك مساحة فارغة في هذا الوقت، ارفضه ليعود الرصيد إلى صاحبه");
    return tx.adBooking.update({ where: { id }, data: { status: "ACTIVE", startsAt, endsAt, slot } });
  });
  await notify({ userId: await ownerOf(ad), type: "SYSTEM", title: "تمت الموافقة على إعلانك في المتجر", body: "إعلانك ظاهر الآن في المتجر.", data: { kind: "AD_APPROVED", adId: id }, email: false });
  return updated;
}

export async function rejectAd(id: string, reason?: string): Promise<AdBooking> {
  const updated = await prisma.$transaction(async (tx) => {
    const marked = await tx.adBooking.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", rejectionReason: reason ?? null } });
    if (marked.count === 0) throw new AdError(409, "CONFLICT", "هذا الحجز تمت معالجته من قبل");
    const ad = await tx.adBooking.findUniqueOrThrow({ where: { id } });
    await refund(tx, ad, "refund");
    return ad;
  });
  await notify({ userId: await ownerOf(updated), type: "SYSTEM", title: "لم تتم الموافقة على إعلانك في المتجر", body: reason ? `السبب: ${reason}. تم إرجاع المبلغ إلى محفظتك.` : "تم إرجاع المبلغ إلى محفظتك.", freeText: reason, data: { kind: "AD_REJECTED", adId: id }, email: false });
  return updated;
}

/** The shop takes back a booking that has not been approved yet and gets the money back. */
export async function cancelAd(userId: string, id: string): Promise<AdBooking> {
  const merchant = await ownMerchant(userId);
  return prisma.$transaction(async (tx) => {
    const marked = await tx.adBooking.updateMany({ where: { id, merchantId: merchant.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (marked.count === 0) throw new AdError(409, "CONFLICT", "يمكنك إلغاء الحجز فقط قبل الموافقة عليه");
    const ad = await tx.adBooking.findUniqueOrThrow({ where: { id } });
    await refund(tx, ad, "cancel");
    return ad;
  });
}

/** The ads running right now in a country, by space (1..6). */
export async function liveAds(country: string, now = new Date()) {
  return prisma.adBooking.findMany({
    where: { countryCode: country, status: "ACTIVE", startsAt: { lte: now }, endsAt: { gt: now } },
    include: { product: { include: { merchant: { select: { id: true, businessName: true, usdRateSyp: true, priceCurrency: true, showBothCurrencies: true, user: { select: { id: true, avatarUpdatedAt: true } } } } } } },
    orderBy: { slot: "asc" },
  });
}

/** What the shop sees of its booking: where it is in its life, and how it did. */
export function adState(ad: Pick<AdBooking, "status" | "startsAt" | "endsAt">, now = new Date()): "PENDING" | "SCHEDULED" | "LIVE" | "ENDED" | "REJECTED" | "CANCELLED" {
  if (ad.status === "PENDING" || ad.status === "REJECTED" || ad.status === "CANCELLED") return ad.status;
  if (ad.endsAt.getTime() <= now.getTime()) return "ENDED";
  return ad.startsAt.getTime() > now.getTime() ? "SCHEDULED" : "LIVE";
}

/* ---------------- the big banners: the shop asks, pays and leaves its phone; the admin calls and makes the banner ---------------- */

export interface BannerBookInput {
  userId: string;
  days: number;
  start?: Date;
  phone: string;
  whatsapp?: string;
  note?: string;
}

const digitsOnly = (v: string) => v.replace(/[^\d+]/g, "");

export async function bookBanner(input: BannerBookInput): Promise<BannerBooking> {
  const settings = await getSettings();
  const merchant = await ownMerchant(input.userId);
  const pack = settings.ads.bannerPackages.find((p) => p.days === input.days);
  if (!pack) throw new AdError(400, "BAD_REQUEST", "هذه المدة غير متاحة");
  const phone = digitsOnly(input.phone);
  if (phone.replace(/\D/g, "").length < 6) throw new AdError(400, "BAD_REQUEST", "اكتب رقم هاتف صحيح للتواصل");
  const now = new Date();
  const start = input.start && input.start.getTime() > now.getTime() ? input.start : now;
  if (start.getTime() > now.getTime() + MAX_ADVANCE_DAYS * DAY_MS) throw new AdError(400, "BAD_REQUEST", "الحجز المسبق أقصاه 60 يومًا");
  let booking: BannerBooking;
  try {
    booking = await prisma.$transaction(async (tx) => {
      if (pack.credits > 0) await adjustBalance(tx, input.userId, -pack.credits, "AD", "banner");
      return tx.bannerBooking.create({
        data: { merchantId: merchant.id, days: pack.days, credits: pack.credits, requestedStart: start, phone, whatsapp: input.whatsapp ? digitsOnly(input.whatsapp) : null, note: input.note?.trim() || null },
      });
    });
  } catch (err) {
    if (err instanceof InsufficientBalanceError) throw new AdError(402, "INSUFFICIENT_BALANCE", "رصيد محفظتك غير كافٍ، اشحنها أولًا", { balance: err.balance, needed: err.needed });
    throw err;
  }
  // the admins are told at once, with the number to call
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  await Promise.all(admins.map((a) => notify({ userId: a.id, type: "SYSTEM", title: "حجز بانر كبير جديد", body: `${merchant.businessName}: ${phone}`, data: { kind: "BANNER_BOOKING", bookingId: booking.id }, email: false })));
  return booking;
}

async function refundBanner(tx: Prisma.TransactionClient, b: BannerBooking, why: string) {
  if (b.credits <= 0) return;
  const owner = await tx.merchantProfile.findUniqueOrThrow({ where: { id: b.merchantId }, select: { userId: true } });
  await adjustBalance(tx, owner.userId, b.credits, "AD", `${why}:banner:${b.id}`);
}

export async function cancelBannerBooking(userId: string, id: string): Promise<BannerBooking> {
  const merchant = await ownMerchant(userId);
  return prisma.$transaction(async (tx) => {
    const marked = await tx.bannerBooking.updateMany({ where: { id, merchantId: merchant.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (marked.count === 0) throw new AdError(409, "CONFLICT", "يمكنك إلغاء الحجز فقط قبل أن نتواصل معك");
    const b = await tx.bannerBooking.findUniqueOrThrow({ where: { id } });
    await refundBanner(tx, b, "cancel");
    return b;
  });
}

export async function markBannerContacted(id: string): Promise<BannerBooking> {
  const marked = await prisma.bannerBooking.updateMany({ where: { id, status: "PENDING" }, data: { status: "CONTACTED" } });
  if (marked.count === 0) throw new AdError(409, "CONFLICT", "هذا الحجز تمت معالجته من قبل");
  return prisma.bannerBooking.findUniqueOrThrow({ where: { id } });
}

export async function rejectBannerBooking(id: string, reason?: string): Promise<BannerBooking> {
  const b = await prisma.$transaction(async (tx) => {
    const marked = await tx.bannerBooking.updateMany({ where: { id, status: { in: ["PENDING", "CONTACTED"] } }, data: { status: "REJECTED", rejectionReason: reason ?? null } });
    if (marked.count === 0) throw new AdError(409, "CONFLICT", "هذا الحجز تمت معالجته من قبل");
    const row = await tx.bannerBooking.findUniqueOrThrow({ where: { id } });
    await refundBanner(tx, row, "refund");
    return row;
  });
  const owner = await prisma.merchantProfile.findUniqueOrThrow({ where: { id: b.merchantId }, select: { userId: true } });
  await notify({ userId: owner.userId, type: "SYSTEM", title: "لم يتم حجز البانر الكبير", body: reason ? `السبب: ${reason}. تم إرجاع المبلغ إلى محفظتك.` : "تم إرجاع المبلغ إلى محفظتك.", freeText: reason, data: { kind: "BANNER_BOOKING_REJECTED", bookingId: id }, email: false });
  return b;
}

/** The admin made the banner for this booking: it is now scheduled, and the shop is told. */
export async function linkBannerToBooking(bookingId: string, bannerId: string): Promise<void> {
  const b = await prisma.bannerBooking.findUnique({ where: { id: bookingId } });
  if (!b || b.status === "REJECTED" || b.status === "CANCELLED") return;
  await prisma.bannerBooking.update({ where: { id: bookingId }, data: { status: "SCHEDULED", bannerId } });
  if (b.status !== "SCHEDULED") {
    const owner = await prisma.merchantProfile.findUniqueOrThrow({ where: { id: b.merchantId }, select: { userId: true } });
    await notify({ userId: owner.userId, type: "SYSTEM", title: "بانرك الكبير أصبح جاهزًا", body: "تم تجهيز بانرك وجدولته على الصفحة الأولى للمتجر.", data: { kind: "BANNER_SCHEDULED", bookingId }, email: false });
  }
}
