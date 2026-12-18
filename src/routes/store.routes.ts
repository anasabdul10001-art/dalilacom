import express, { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { sendError, sendValidationError } from "../lib/apiError";
import { STORE_SECTIONS, isStoreSection, localizeSection, localizeViewSections } from "../lib/storeSections";
import { altView, displayCurrencyOf } from "../lib/pricing";
import { DEFAULT_COUNTRY, currencyOf, onlyCountry, viewerCountry } from "../services/viewerCountry.service";
import { AD_SLOTS, liveAds } from "../services/ads.service";
import { creativeIds, getCreative } from "../services/adCreative.service";
import { getSettings } from "../services/settings.service";
import { normalizeText } from "../services/category.service";
import { route } from "../lib/asyncRoute";
import { resolveLanguage } from "../lib/languages";
import { translateProducts, translateRecords } from "../services/contentTranslation.service";
import { avatarUrl } from "../lib/profile";
import { auctionView } from "../services/auction.service";
import { translateText } from "../i18n";

/**
 * The online store: every shop's products in one place, like a marketplace. Read-only and public; buying goes
 * through the ordinary cart and checkout (/cart), which already splits an order per shop.
 */
export const storeRouter = Router();

type ProductWithShop = Prisma.ProductGetPayload<{ include: { auction: true; merchant: { select: { id: true; businessName: true; usdRateSyp: true; priceCurrency: true; showBothCurrencies: true; user: { select: { id: true; avatarUpdatedAt: true } } } } } }>;

/** A stable colour (0-359) from the id, used by the clients to paint the picture when a product has no photo. */
function hueOf(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function view(p: ProductWithShop | Omit<ProductWithShop, "auction">, market: string) {
  const auction = "auction" in p ? p.auction : null;
  const section = STORE_SECTIONS.find((s) => s.id === p.storeSection) ?? null;
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    priceCents: p.priceCents,
    memberDiscountEnabled: p.memberDiscountEnabled && p.memberPriceCents != null,
    memberPriceCents: p.memberPriceCents,
    displayCurrency: displayCurrencyOf(p.merchant, market), // SYP | USD | BOTH: what the shop wants shoppers to see
    ...altView(p, p.merchant, market), // the same price in the other of lira / dollar (when known)
    stock: p.stock,
    imageUrl: p.imageUrl ?? p.images[0] ?? null,
    specs: Array.isArray(p.specs) ? p.specs : [],
    condition: p.condition,
    images: p.images.length ? p.images : p.imageUrl ? [p.imageUrl] : [],
    icon: p.icon ?? section?.icon ?? "🛍️",
    hue: hueOf(p.id),
    rating: p.rating,
    ratingCount: p.ratingCount,
    soldCount: p.soldCount,
    auction: auction ? auctionView(auction) : null, // set when it is sold by auction: then it has no fixed price and is not added to the cart
    section: section ? { id: section.id, name: section.name, nameEn: section.nameEn, icon: section.icon, image: section.image } : null,
    // the shop's logo is its owner's account photo; the clients show it as a card that opens the shop
    merchant: { id: p.merchant.id, name: p.merchant.businessName, avatarUrl: avatarUrl(p.merchant.user.id, p.merchant.user.avatarUpdatedAt) },
  };
}

const countryOwner = (country: string): Prisma.UserWhereInput => ({
  OR: [{ countryCode: country }, ...(country === DEFAULT_COUNTRY ? [{ countryCode: null }] : [])],
});

const scopeSchema = z.object({
  scope: z.enum(["country", "city", "radius"]).default("country"),
  cityId: z.string().uuid().optional(),
  radiusKm: z.coerce.number().min(1).max(500).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * What this shopper may see. Always their own country's approved shops (the shop owner's country; a shop whose owner
 * never set one belongs to the platform's first country). They can narrow that to one city (or all the cities of a
 * governorate), or to the shops within some kilometres of a point (their own position).
 */
async function visibleFor(query: unknown, country: string): Promise<Prisma.ProductWhereInput> {
  const parsed = scopeSchema.safeParse(query);
  const { scope, cityId, radiusKm, lat, lng } = parsed.success ? parsed.data : scopeSchema.parse({});
  // one country on the platform: every shop is in it, whatever its owner's account says
  const everyone = (await onlyCountry()) !== null;
  const merchant: Prisma.MerchantProfileWhereInput = { approvalStatus: "APPROVED", ...(everyone ? {} : { user: countryOwner(country) }) };

  if (scope === "city" && cityId) {
    const children = await prisma.geoUnit.findMany({ where: { parentId: cityId }, select: { id: true } });
    const inCity = { cityId: { in: [cityId, ...children.map((c) => c.id)] } };
    merchant.user = everyone ? inCity : { AND: [countryOwner(country), inCity] };
  } else if (scope === "radius" && radiusKm && lat !== undefined && lng !== undefined) {
    const dLat = radiusKm / 111;
    const dLng = radiusKm / (111 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    const near = await prisma.merchantProfile.findMany({
      where: { ...merchant, latitude: { gte: lat - dLat, lte: lat + dLat }, longitude: { gte: lng - dLng, lte: lng + dLng } },
      select: { id: true, latitude: true, longitude: true },
    });
    merchant.id = { in: near.filter((m) => distanceKm(lat, lng, m.latitude!, m.longitude!) <= radiusKm).map((m) => m.id) };
  }
  return { isActive: true, stock: { gt: 0 }, moderation: "APPROVED", merchant };
}

const include = { auction: true, merchant: { select: { id: true, businessName: true, usdRateSyp: true, priceCurrency: true, showBothCurrencies: true, user: { select: { id: true, avatarUpdatedAt: true } } } } } as const;

const sorts: Record<string, Prisma.ProductOrderByWithRelationInput[]> = {
  popular: [{ soldCount: "desc" }, { createdAt: "desc" }],
  new: [{ createdAt: "desc" }],
  rating: [{ rating: "desc" }, { ratingCount: "desc" }],
  price_asc: [{ priceCents: "asc" }],
  price_desc: [{ priceCents: "desc" }],
  ending: [{ auction: { endsAt: "asc" } }, { createdAt: "desc" }], // auctions that end first
};

async function sectionsWithCounts(visible: Prisma.ProductWhereInput, lang: string) {
  const grouped = await prisma.product.groupBy({ by: ["storeSection"], where: { ...visible, storeSection: { not: null } }, _count: { _all: true } });
  const counts = new Map(grouped.map((g) => [g.storeSection, g._count._all]));
  return STORE_SECTIONS.map((s) => ({ ...localizeSection(s, lang), count: counts.get(s.id) ?? 0 })).filter((s) => s.count > 0);
}

// The store's front page in one call: departments, best sellers, deals for members, newest.
storeRouter.get("/home", route(async (req, res) => {
  const country = await viewerCountry(req);
  const visible = await visibleFor(req.query, country);
  const market = await currencyOf(country);
  const [sections, best, deals, newest] = await Promise.all([
    sectionsWithCounts(visible, resolveLanguage(req)),
    prisma.product.findMany({ where: visible, include, orderBy: sorts.popular, take: 12 }),
    prisma.product.findMany({ where: { ...visible, memberDiscountEnabled: true, memberPriceCents: { not: null } }, include, orderBy: sorts.popular, take: 12 }),
    prisma.product.findMany({ where: visible, include, orderBy: sorts.new, take: 12 }),
  ]);

  // the advertising spaces: a shop's paid product where one is running, otherwise the country's best sellers
  const settings = await getSettings();
  const live = (await liveAds(country)).filter((a) => a.product.isActive && a.product.stock > 0);
  const bySlot = new Map(live.map((a) => [a.slot, a]));
  const advertised = new Set(live.map((a) => a.productId));
  const fillers = (await prisma.product.findMany({ where: await visibleFor({}, country), include, orderBy: sorts.popular, take: AD_SLOTS * 2 })).filter((p) => !advertised.has(p.id));
  const withPicture = await creativeIds("SPACE", live.map((a) => a.id));
  const slots = Array.from({ length: AD_SLOTS }, (_, i) => {
    const ad = bySlot.get(i + 1);
    if (ad) return { slot: i + 1, ad: true, adId: ad.id, creativeUrl: withPicture.has(ad.id) ? `/store/ad-images/${ad.id}` : null, product: view(ad.product, market) };
    const filler = fillers.shift();
    return filler ? { slot: i + 1, ad: false, adId: null, creativeUrl: null, product: view(filler, market) } : null;
  }).filter((s) => s !== null);
  if (live.length) void prisma.adBooking.updateMany({ where: { id: { in: live.map((a) => a.id) } }, data: { impressions: { increment: 1 } } }).catch(() => {});
  const cheapest = [...settings.ads.packages].sort((a, b) => a.credits - b.credits)[0];
  const adOffer = cheapest ? { fromCredits: cheapest.credits, days: cheapest.days, creditName: translateText(settings.creditName, resolveLanguage(req)) } : null;

  const bestSellers = best.map((p) => view(p, market));
  const dealViews = deals.map((p) => view(p, market));
  const newViews = newest.map((p) => view(p, market));
  localizeViewSections([...bestSellers, ...dealViews, ...newViews, ...slots.map((x) => x!.product)], resolveLanguage(req));
  await translateProducts(resolveLanguage(req), [...bestSellers, ...dealViews, ...newViews, ...slots.map((x) => x!.product)]); // the reader's language
  res.json({ country, currency: await currencyOf(country), sections, slots, adOffer, bestSellers, deals: dealViews, newest: newViews });
}));

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  section: z.string().optional(),
  merchantId: z.string().uuid().optional(),
  merchant: z.string().trim().max(80).optional(), // part of a shop's name: only that shop's products
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), // listed on or after this day (YYYY-MM-DD)
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), // listed on or before this day
  minSold: z.coerce.number().int().min(0).max(1_000_000).optional(), // sold at least this many
  maxSold: z.coerce.number().int().min(0).max(1_000_000).optional(), // sold at most this many
  deals: z.enum(["1"]).optional(), // only products with a member price
  auctions: z.enum(["1"]).optional(), // only products sold by auction
  sort: z.enum(["popular", "new", "rating", "price_asc", "price_desc", "ending"]).default("popular"),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

storeRouter.get("/products", route(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { q, section, merchantId, merchant, from, to, minSold, maxSold, deals, auctions, sort, limit, offset } = parsed.data;
  if (section && !isStoreSection(section)) return sendError(res, 400, "BAD_REQUEST", "Unknown store section");
  const fromDate = from ? new Date(`${from}T00:00:00.000Z`) : undefined;
  const toDate = to ? new Date(`${to}T23:59:59.999Z`) : undefined;
  if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) return sendError(res, 400, "BAD_REQUEST", "Invalid date");

  const country = await viewerCountry(req);
  const visible = await visibleFor(req.query, country);
  const where: Prisma.ProductWhereInput = {
    ...visible,
    // a shop's name narrows the shops already allowed for this country, it never widens them
    ...(merchant ? { merchant: { AND: [visible.merchant as Prisma.MerchantProfileWhereInput, { businessName: { contains: merchant, mode: "insensitive" } }] } } : {}),
    ...(fromDate || toDate ? { createdAt: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } } : {}),
    ...(minSold !== undefined || maxSold !== undefined ? { soldCount: { ...(minSold !== undefined ? { gte: minSold } : {}), ...(maxSold !== undefined ? { lte: maxSold } : {}) } } : {}),
    ...(section ? { storeSection: section } : {}),
    ...(merchantId ? { merchantId } : {}),
    ...(deals ? { memberDiscountEnabled: true, memberPriceCents: { not: null } } : {}),
    ...(auctions ? { auction: { is: { status: "OPEN", endsAt: { gt: new Date() } } } } : {}),
    ...(q
      ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, { merchant: { businessName: { contains: q, mode: "insensitive" } } }] }
      : {}),
  };
  const [total, items] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, include, orderBy: sorts[sort], take: limit, skip: offset }),
  ]);
  const market = await currencyOf(country);
  const views = items.map((p) => view(p, market));
  localizeViewSections(views, resolveLanguage(req));
  await translateProducts(resolveLanguage(req), views);
  res.json({ total, currency: await currencyOf(country), items: views });
}));

storeRouter.get("/sections", route(async (req, res) => {
  // ?all=1: every section, sold in yet or not (a shop choosing where to list a product)
  if (req.query.all === "1") return res.json(STORE_SECTIONS.map((s) => ({ ...localizeSection(s, resolveLanguage(req)), count: 0 })));
  res.json(await sectionsWithCounts(await visibleFor(req.query, await viewerCountry(req)), resolveLanguage(req)));
}));

storeRouter.get("/products/:id", route(async (req, res) => {
  const country = await viewerCountry(req);
  const visible = await visibleFor({}, country);
  // a product of another country's shop does not exist for this shopper
  const product = await prisma.product.findFirst({ where: { id: req.params.id, isActive: true, moderation: "APPROVED", merchant: visible.merchant }, include });
  if (!product) return sendError(res, 404, "NOT_FOUND", "Product not found");
  const related = await prisma.product.findMany({
    where: { ...visible, id: { not: product.id }, ...(product.storeSection ? { storeSection: product.storeSection } : { merchantId: product.merchantId }) },
    include,
    orderBy: sorts.popular,
    take: 8,
  });
  const shipping = await prisma.shippingMethod.findMany({ where: { merchantId: product.merchantId, isActive: true }, orderBy: { createdAt: "asc" } });
  const market = await currencyOf(country);
  const main = view(product, market);
  const relatedViews = related.map((p) => view(p, market));
  const shippingViews = shipping.map((m) => ({ id: m.id, name: m.name, costCents: m.costCents }));
  localizeViewSections([main, ...relatedViews], resolveLanguage(req));
  await translateProducts(resolveLanguage(req), [main, ...relatedViews]);
  await translateRecords(resolveLanguage(req), shippingViews, ["name"]);
  res.json({ ...main, currency: await currencyOf(country), shipping: shippingViews, related: relatedViews });
}));

// the picture a shop sent for its small space, shown only while that ad is running
storeRouter.get("/ad-images/:id", route(async (req, res) => {
  const parsed = z.object({ id: z.string().uuid() }).safeParse(req.params);
  if (!parsed.success) return sendError(res, 404, "NOT_FOUND", "No picture");
  const now = new Date();
  const ad = await prisma.adBooking.findFirst({ where: { id: parsed.data.id, status: "ACTIVE", startsAt: { lte: now }, endsAt: { gt: now } }, select: { id: true } });
  const c = ad ? await getCreative("SPACE", ad.id) : null;
  if (!c) return sendError(res, 404, "NOT_FOUND", "No picture");
  res.set({ "Content-Type": c.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=3600", "Content-Disposition": "inline" });
  res.send(Buffer.from(c.data));
}));

/* ---------------- the big rotating banners of the front page ---------------- */

const bannerIdSchema = z.object({ id: z.string().uuid() });

storeRouter.get("/banners", route(async (req, res) => {
  const country = await viewerCountry(req);
  const now = new Date();
  const [settings, rows] = await Promise.all([
    getSettings(),
    prisma.storeBanner.findMany({
      where: {
        isActive: true,
        OR: [{ countryCode: null }, { countryCode: country }],
        AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      select: { id: true, title: true, subtitle: true, buttonText: true, bg: true, targetType: true, targetValue: true, imageUpdatedAt: true, imageMime: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  if (rows.length) void prisma.storeBanner.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { views: { increment: 1 } } }).catch(() => {});
  res.json({
    intervalSeconds: settings.ads.bannerSeconds,
    banners: rows.map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      buttonText: b.buttonText,
      bg: b.bg,
      imageUrl: b.imageMime ? `/store/banners/${b.id}/image?v=${b.imageUpdatedAt?.getTime() ?? 0}` : null,
      target: { type: b.targetType, value: b.targetValue },
    })),
  });
}));

storeRouter.get("/banners/:id/image", route(async (req, res) => {
  const parsed = bannerIdSchema.safeParse(req.params);
  if (!parsed.success) return sendError(res, 404, "NOT_FOUND", "No picture");
  const banner = await prisma.storeBanner.findUnique({ where: { id: parsed.data.id }, select: { imageMime: true, imageData: true } });
  if (!banner?.imageData || !banner.imageMime) return sendError(res, 404, "NOT_FOUND", "No picture");
  res.set({ "Content-Type": banner.imageMime, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400", "Content-Disposition": "inline" });
  res.send(Buffer.from(banner.imageData));
}));

storeRouter.post("/banners/:id/click", route(async (req, res) => {
  const parsed = bannerIdSchema.safeParse(req.params);
  if (parsed.success) await prisma.storeBanner.updateMany({ where: { id: parsed.data.id }, data: { clicks: { increment: 1 } } });
  res.json({ ok: true });
}));

/* ---------------- photos and searching by photo ---------------- */

// A shop's product photos are public (the ids are random), like profile photos.
storeRouter.get("/photos/:id", route(async (req, res) => {
  const parsed = bannerIdSchema.safeParse(req.params);
  if (!parsed.success) return sendError(res, 404, "NOT_FOUND", "No picture");
  const photo = await prisma.productPhoto.findUnique({ where: { id: parsed.data.id }, select: { mime: true, data: true } });
  if (!photo) return sendError(res, 404, "NOT_FOUND", "No picture");
  res.set({ "Content-Type": photo.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=604800, immutable", "Content-Disposition": "inline" });
  res.send(Buffer.from(photo.data));
}));
