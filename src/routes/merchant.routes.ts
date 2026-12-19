import { Router } from "express";
import { shopStanding } from "./reviews.routes";
import { discountScopeInfo, discountState, liveDiscountWhere, peopleLeftMap, timesLeftMap } from "../lib/discounts";
import { optionalUserId } from "../services/viewerCountry.service";
import { createSuggestion } from "../services/categorySuggestion.service";
import { notify } from "../services/notification.service";
import { translateReasons, translateRecords } from "../services/contentTranslation.service";
import { hasActiveStorePlan, storePlanRequired, storePlansFor, subscribeStorePlan } from "../services/storePlan.service";
import { z } from "zod";
import { route } from "../lib/asyncRoute";
import { ApiError } from "../lib/apiError";
import { MerchantApprovalStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "../prisma";
import { sendError, sendValidationError } from "../lib/apiError";
import { ownerProfileSelect, withOwnerProfile } from "../lib/profile";
import { SHOP_LINK_REFUSED, SHOP_SOCIAL_PLATFORMS, ShopSocialLinkError, mergeShopLinks, type ShopSocialLinks, type ShopSocialPlatform } from "../lib/shopSocialLinks";
import { resolveLanguage } from "../lib/languages";
import { categoryAndDescendantIds, categoryNameLocalizer, searchCategories } from "../services/category.service";
import { requireAuth, requireRole } from "../middleware/auth";
import { createBusinessFromMerchantProfile } from "../services/business.service";
import { getDefaultCountry } from "../services/geo.service";
import { adminDecidedShop, reviewShopQuick } from "../services/shopReview.service";
import { computeOpenStatus, openingHoursSchema } from "../services/hours.service";
import { PRICE_CURRENCIES, isPriceCurrency, reapplyShopPricing, shopMoney } from "../lib/pricing";
import { marketOfUser } from "../services/viewerCountry.service";
import { getSettings } from "../services/settings.service";
import { isFitnessProviderCategory } from "../services/fitnessProfile.service";
import { viewerInSyria } from "../services/syriaOnly.service";
import { withoutSyrianPayments } from "./fitnessProfile.routes";


export const merchantRouter = Router();

const coordinates = {
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
};
const bothOrNeitherCoordinate = (d: { latitude?: number | null; longitude?: number | null }) =>
  (d.latitude === undefined || d.latitude === null) === (d.longitude === undefined || d.longitude === null);

/** A place that is not online needs to be found: pinned on the map, or at least written down. */
const ADDRESS_NEEDED = "The address is required when the place is not pinned on the map";

const registerMerchantSchema = z
  .object({
    businessName: z.string().min(2),
    categoryId: z.string().uuid(),
    address: z.string().optional(),
    ...coordinates,
    phone: z.string().optional(),
    whatsapp: z.string().optional(),
    /** The shop could not find its profession: the one it proposes (it sits under the closest one it picked until the admin decides). */
    suggestedCategory: z.string().trim().min(2).max(60).optional(),
    /** A standalone online-store signup may omit a public map address. The owner can add the listing later. */
    storeOnly: z.boolean().optional().default(false),
  })
  .refine(bothOrNeitherCoordinate, { message: "latitude and longitude must be provided together" });

// A regular user turns their account into a merchant account (pending admin approval — section 63)
merchantRouter.post("/register", requireAuth, route(async (req, res) => {
  const parsed = registerMerchantSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }

  const existing = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (existing) {
    return sendError(res, 409, "CONFLICT", "Merchant profile already exists");
  }

  const category = await prisma.category.findUnique({ where: { id: parsed.data.categoryId } });
  if (!category) {
    return sendError(res, 404, "NOT_FOUND", "Category not found");
  }
  if (!parsed.data.storeOnly && !category.isOnline && parsed.data.latitude === undefined && !parsed.data.address?.trim()) return sendError(res, 400, "BAD_REQUEST", ADDRESS_NEEDED);

  // Read outside the transaction (just a lookup) — the write itself, including the new
  // Business/Branch dual-write, stays atomic with the legacy MerchantProfile creation below
  // (section: Backfill / Compatibility Layer — every new registration builds both structures
  // from day one, so there's nothing left to backfill once this ships).
  const defaultCountry = await getDefaultCountry();

  const merchant = await prisma.$transaction(async (tx) => {
    const { suggestedCategory: _suggested, storeOnly: _storeOnly, ...fields } = parsed.data;
    const profile = await tx.merchantProfile.create({
      data: { userId: req.user!.id, ...fields },
    });
    await tx.user.update({ where: { id: req.user!.id }, data: { role: Role.MERCHANT } });
    await createBusinessFromMerchantProfile(tx, profile, defaultCountry.id);
    return profile;
  });

  if (parsed.data.suggestedCategory) await createSuggestion(merchant.id, req.user!.id, parsed.data.suggestedCategory, parsed.data.categoryId);

  // read at once: an ordinary shop goes live by itself, a clear violation is refused with the reason, a doubtful one waits for an admin
  const review = await reviewShopQuick(merchant.id, { suggestedCategory: parsed.data.suggestedCategory });

  res.status(201).json({
    id: merchant.id,
    businessName: merchant.businessName,
    approvalStatus: review.status,
    reason: review.status === "APPROVED" ? null : (await translateReasons(resolveLanguage(req), [{ note: review.note }], ["note"]))[0].note,
  });
}));

// Any account can sell by auction: the first time, a personal seller profile is made for it at once (named after the person,
// online only, no place on the map). Its products still go through the product review before anyone sees them.
merchantRouter.post("/personal-seller", requireAuth, route(async (req, res) => {
  const existing = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (existing) return res.json({ id: existing.id, approvalStatus: existing.approvalStatus, created: false });
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { fullName: true } });
  const category = (await prisma.category.findFirst({ where: { isOnline: true }, orderBy: { createdAt: "asc" } })) ?? (await prisma.category.findFirst({ orderBy: { createdAt: "asc" } }));
  if (!category) return sendError(res, 503, "UNAVAILABLE", "تعذّر فتح حساب البائع الآن");
  const defaultCountry = await getDefaultCountry();
  const profile = await prisma.$transaction(async (tx) => {
    const created = await tx.merchantProfile.create({ data: { userId: req.user!.id, businessName: (user?.fullName ?? "").trim().length >= 2 ? user!.fullName.trim() : "Seller", categoryId: category.id, approvalStatus: "APPROVED", reviewSource: "RULES" } });
    await tx.user.update({ where: { id: req.user!.id }, data: { role: Role.MERCHANT } });
    await createBusinessFromMerchantProfile(tx, created, defaultCountry.id);
    return created;
  });
  res.status(201).json({ id: profile.id, approvalStatus: profile.approvalStatus, created: true });
}));

// A shop that cannot find its profession proposes one (it stays under the closest profession it chose until the admin decides).
merchantRouter.post("/category-suggestions", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(60) }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const row = await createSuggestion(merchant.id, req.user!.id, parsed.data.name, merchant.categoryId);
  res.status(201).json({ id: row.id, name: row.name, status: row.status });
}));

merchantRouter.get("/me", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({
    where: { userId: req.user!.id },
    include: { discounts: true, _count: { select: { products: true } }, user: ownerProfileSelect },
  });
  if (!merchant) {
    return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  }
  const { _count, ...own } = withOwnerProfile(merchant);
  const [profile] = await translateReasons(resolveLanguage(req), [own], ["rejectionReason", "reviewNote"]);
  const categoryRow = await prisma.category.findUnique({ where: { id: merchant.categoryId }, select: { isOnline: true } });
  const isFitnessProvider = await isFitnessProviderCategory(merchant.categoryId);
  const suggestion = await prisma.categorySuggestion.findFirst({ where: { merchantId: merchant.id }, orderBy: { createdAt: "desc" }, select: { name: true, status: true, note: true } });
  // What still stands between this merchant and being found on the map — drives the setup checklist.
  const marketplaceSettings = await getSettings();
  const freeStoreAvailable = marketplaceSettings.marketplace.freeListingsPerMonth > 0;
  const configuredPlanRequired = await storePlanRequired();
  res.json({
    ...profile,
    isFitnessProvider,
    categorySuggestion: suggestion && (await translateReasons(resolveLanguage(req), [suggestion], ["note"]))[0],
    categoryOnline: categoryRow?.isOnline ?? false,
    storePlan: { required: configuredPlanRequired && !freeStoreAvailable, active: freeStoreAvailable || !configuredPlanRequired || hasActiveStorePlan(merchant) },
    onboarding: {
      approved: merchant.approvalStatus === "APPROVED",
      location: (merchant.latitude !== null && merchant.longitude !== null) || (categoryRow?.isOnline ?? false), // a shop that works online needs no place
      hours: computeOpenStatus(merchant.openingHours, "UTC").hasHours,
      discount: merchant.discounts.some((d) => d.isActive && d.status !== "REJECTED"),
      product: _count.products > 0,
    },
  });
}));

const updateMerchantSchema = z
  .object({
    businessName: z.string().min(2).optional(),
    categoryId: z.string().uuid().optional(),
    address: z.string().max(200).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    whatsapp: z.string().max(40).nullable().optional(),
    socialLinks: z.object(Object.fromEntries(SHOP_SOCIAL_PLATFORMS.map((p) => [p, z.string().max(1000).nullable().optional()])) as Record<ShopSocialPlatform, z.ZodOptional<z.ZodNullable<z.ZodString>>>).optional(),
  })
  .refine(bothOrNeitherCoordinate, { message: "latitude and longitude must be provided together" });

// Merchant: edit the public listing (name, category, address, pin on the map, contacts). The mirrored
// Business/main Branch rows from the Phase 1B dual-write are kept in step in the same transaction.
merchantRouter.patch("/me", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = updateMerchantSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  if (parsed.data.categoryId && !(await prisma.category.findUnique({ where: { id: parsed.data.categoryId } }))) {
    return sendError(res, 404, "NOT_FOUND", "Category not found");
  }
  const { socialLinks: sentLinks, ...data } = parsed.data;
  let socialLinks: ShopSocialLinks | undefined;
  try {
    if (sentLinks) socialLinks = mergeShopLinks(existing.socialLinks, sentLinks);
  } catch (err) {
    if (err instanceof ShopSocialLinkError) return sendError(res, 400, "INVALID_SOCIAL_LINK", SHOP_LINK_REFUSED[err.platform], { platform: err.platform });
    throw err;
  }
  if (data.address !== undefined || data.latitude !== undefined || data.categoryId) {
    const category = await prisma.category.findUnique({ where: { id: data.categoryId ?? existing.categoryId }, select: { isOnline: true } });
    const pinned = (data.latitude !== undefined ? data.latitude : existing.latitude) != null;
    const written = (data.address !== undefined ? data.address : existing.address)?.trim();
    if (!category?.isOnline && !pinned && !written) return sendError(res, 400, "BAD_REQUEST", ADDRESS_NEEDED);
  }
  const updated = await prisma.$transaction(async (tx) => {
    const profile = await tx.merchantProfile.update({ where: { id: existing.id }, data: { ...data, ...(socialLinks ? { socialLinks } : {}) } });
    await tx.business.updateMany({
      where: { legacyMerchantProfileId: existing.id },
      data: {
        ...(data.businessName ? { name: data.businessName } : {}),
        ...(data.categoryId ? { categoryId: data.categoryId } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.whatsapp !== undefined ? { whatsapp: data.whatsapp } : {}),
        ...(data.latitude !== undefined ? { latitude: data.latitude, longitude: data.longitude } : {}),
      },
    });
    if (data.latitude !== undefined || data.phone !== undefined || data.whatsapp !== undefined || data.businessName) {
      await tx.branch.updateMany({
        where: { isMain: true, business: { legacyMerchantProfileId: existing.id } },
        data: {
          ...(data.businessName ? { name: data.businessName } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.whatsapp !== undefined ? { whatsapp: data.whatsapp } : {}),
          ...(data.latitude !== undefined ? { latitude: data.latitude, longitude: data.longitude } : {}),
        },
      });
    }
    return profile;
  });
  // a changed name, address or profession is read again (a refused shop that fixes it goes back to waiting first)
  if (data.businessName !== undefined || data.address !== undefined || data.categoryId) {
    if (existing.approvalStatus === "REJECTED") await prisma.merchantProfile.update({ where: { id: existing.id }, data: { approvalStatus: "PENDING", rejectionReason: null } });
    await reviewShopQuick(existing.id, { wasApproved: existing.approvalStatus === "APPROVED" });
    const reviewed = await prisma.merchantProfile.findUniqueOrThrow({ where: { id: existing.id } });
    return res.json((await translateReasons(resolveLanguage(req), [reviewed], ["rejectionReason", "reviewNote"]))[0]);
  }
  res.json(updated);
}));

const pricingSchema = z.object({
  priceCurrency: z.enum(PRICE_CURRENCIES).optional(), // the money the shop writes ALL its prices in
  usdRateSyp: z.number().int().min(1).max(100_000_000).nullable().optional(), // lira per dollar, the shop's own rate
  showBothCurrencies: z.boolean().optional(), // show shoppers the price in lira and in dollars
});

// Merchant: the shop's pricing, set once for the whole shop (Syria prices in lira or dollars): the money its prices are
// written in, its own dollar rate and whether shoppers see both. A new rate or money reprices every product at once.
merchantRouter.put("/pricing", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = pricingSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const shop = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!shop) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const market = await marketOfUser(shop.userId);
  if (!isPriceCurrency(market)) return sendError(res, 400, "BAD_REQUEST", "تسعير الليرة والدولار غير متوفر في بلدك");
  const from = shopMoney(shop, market)!;
  const to = parsed.data.priceCurrency ?? from;
  const rate = parsed.data.usdRateSyp !== undefined ? parsed.data.usdRateSyp : shop.usdRateSyp;
  const both = parsed.data.showBothCurrencies ?? shop.showBothCurrencies;
  if (!rate && (to !== market || both)) return sendError(res, 400, "USD_RATE_REQUIRED", "حدّد سعر صرف الدولار أولًا من إعدادات الأسعار");
  await prisma.$transaction(async (tx) => {
    await tx.merchantProfile.update({ where: { id: shop.id }, data: { priceCurrency: to, usdRateSyp: rate ?? null, showBothCurrencies: both } });
    if (to !== from || (rate ?? null) !== shop.usdRateSyp) await reapplyShopPricing(tx, shop.id, { from, to, oldRate: shop.usdRateSyp, newRate: rate ?? null }, market);
  });
  res.json({ priceCurrency: to, usdRateSyp: rate ?? null, showBothCurrencies: both });
}));

// Admin: list merchants awaiting manual review (section 14/63)
merchantRouter.get("/pending", requireAuth, requireRole(Role.ADMIN), route(async (_req, res) => {
  const pending = await prisma.merchantProfile.findMany({
    where: { approvalStatus: "PENDING" },
    include: { user: { select: { email: true, fullName: true } } },
    orderBy: { createdAt: "asc" },
  });
  res.json(pending);
}));

const listMerchantsAdminSchema = z.object({
  status: z.nativeEnum(MerchantApprovalStatus).optional(),
});

// Admin: every merchant regardless of status, for the admin dashboard (section 14)
merchantRouter.get("/list", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = listMerchantsAdminSchema.safeParse(req.query);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  const merchants = await prisma.merchantProfile.findMany({
    where: parsed.data.status ? { approvalStatus: parsed.data.status } : {},
    include: { user: { select: { email: true, fullName: true } }, category: true, plan: { select: { id: true, name: true, monthlyBroadcastLimit: true } } },
    orderBy: { createdAt: "desc" },
  });
  res.json(merchants);
}));

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const searchMerchantsSchema = z.object({
  q: z.string().optional(),
  categoryId: z.string().uuid().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  radiusKm: z.coerce.number().positive().optional(),
  openNow: z.enum(["true", "false"]).optional(),
  // "Search this area": only merchants inside the map's visible rectangle.
  minLat: z.coerce.number().min(-90).max(90).optional(),
  maxLat: z.coerce.number().min(-90).max(90).optional(),
  minLng: z.coerce.number().min(-180).max(180).optional(),
  maxLng: z.coerce.number().min(-180).max(180).optional(),
});

/** Opening hours are evaluated in the platform's (default country's) timezone. */
async function platformTimeZone() {
  return (await getDefaultCountry()).timezone ?? "UTC";
}

// Public: browse/search approved merchants (section 9/10/11 — discovery by category, name, and location)
merchantRouter.get("/", route(async (req, res) => {
  const parsed = searchMerchantsSchema.safeParse(req.query);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  const { q, categoryId, lat, lng, radiusKm, openNow, minLat, maxLat, minLng, maxLng } = parsed.data;
  const hasBox = minLat !== undefined && maxLat !== undefined && minLng !== undefined && maxLng !== undefined;

  // Picking "doctors" must show every specialty under it; typing "dentist" / "اسنان" must reach the
  // specialty (and everything beneath it) even when no shop has that word in its own name.
  const categoryIds = categoryId ? await categoryAndDescendantIds(categoryId) : undefined;
  const matchedCategoryIds = q
    ? (await Promise.all((await searchCategories(q, resolveLanguage(req), 4)).filter((c) => c.score >= 60).map((c) => categoryAndDescendantIds(c.id)))).flat()
    : [];

  const found = await prisma.merchantProfile.findMany({
    where: {
      approvalStatus: "APPROVED",
      ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
      ...(q
        ? {
            OR: [
              { businessName: { contains: q, mode: "insensitive" } },
              { category: { name: { contains: q, mode: "insensitive" } } },
              { address: { contains: q, mode: "insensitive" } },
              { branches: { some: { isActive: true, OR: [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }, { address: { contains: q, mode: "insensitive" } }] } } },
              ...(matchedCategoryIds.length ? [{ categoryId: { in: matchedCategoryIds } }] : []),
            ],
          }
        : {}),
      // a shop is in the visible rectangle when its main place or any of its branches is
      ...(hasBox
        ? {
            AND: [
              {
                OR: [
                  { latitude: { gte: minLat, lte: maxLat }, longitude: { gte: minLng, lte: maxLng } },
                  { branches: { some: { isActive: true, latitude: { gte: minLat, lte: maxLat }, longitude: { gte: minLng, lte: maxLng } } } },
                ],
              },
            ],
          }
        : {}),
    },
    include: { category: true, discounts: { where: liveDiscountWhere() }, user: ownerProfileSelect, branches: { where: { isActive: true }, orderBy: { createdAt: "asc" } } },
  });

  const tz = await platformTimeZone();
  const now = new Date();
  const localize = await categoryNameLocalizer(resolveLanguage(req));
  const placesLeft = await peopleLeftMap(found.flatMap((m) => m.discounts));
  const inBox = (la: number, ln: number) => !hasBox || (la >= minLat! && la <= maxLat! && ln >= minLng! && ln <= maxLng!);
  let merchants = found.flatMap((m) => {
    const { branches, ...shop } = m;
    // one entry per shop (so a shop never shows twice): at the place that fits the search best — the nearest one to the
    // customer, otherwise the first one inside the visible map; the other places are listed on the shop page
    const places = [
      ...(m.latitude !== null && m.longitude !== null ? [{ branchId: null as string | null, branchName: null as string | null, latitude: m.latitude, longitude: m.longitude, address: m.address, phone: m.phone }] : []),
      ...branches.map((b) => ({ branchId: b.id as string | null, branchName: b.name as string | null, latitude: b.latitude, longitude: b.longitude, address: b.address ?? b.city, phone: b.phone ?? m.phone })),
    ].filter((p) => inBox(p.latitude, p.longitude));
    const best = lat !== undefined && lng !== undefined ? [...places].sort((a, b) => haversineDistanceKm(lat, lng, a.latitude, a.longitude) - haversineDistanceKm(lat, lng, b.latitude, b.longitude))[0] : places[0];
    if (hasBox && !best) return [];
    const at = best ? { latitude: best.latitude, longitude: best.longitude, address: best.address, phone: best.phone } : {};
    return [
      localize({
        ...withOwnerProfile({ ...shop, ...at, discounts: m.discounts.map((d) => ({ ...d, peopleLeft: placesLeft.get(d.id) ?? null })) }),
        branchId: best?.branchId ?? null,
        branchName: best?.branchName ?? null,
        branchCount: branches.length,
        // A shop is still one result in lists, but the map needs a pin for every physical location.
        locations: places
          .filter((place) => radiusKm === undefined || lat === undefined || lng === undefined || haversineDistanceKm(lat, lng, place.latitude, place.longitude) <= radiusKm)
          .map((place) => ({ id: place.branchId ?? "main", branchName: place.branchName, address: place.address, latitude: place.latitude, longitude: place.longitude })),
        openStatus: computeOpenStatus(m.openingHours, tz, now),
      }),
    ];
  });
  if (openNow === "true") merchants = merchants.filter((m) => m.openStatus.isOpen);
  // what the shops wrote (bio, address, branch name, discount texts) in the reader's language; shop names stay as written
  const shown = merchants as unknown as Record<string, unknown>[];
  await translateRecords(resolveLanguage(req), shown, ["bio", "address", "branchName"]);
  await translateRecords(resolveLanguage(req), shown.flatMap((m) => (Array.isArray(m.discounts) ? (m.discounts as Record<string, unknown>[]) : [])), ["title", "description"]);

  // Nearest-first sorting when the customer's location is known (section 31 "Radius Selector").
  // Done in the app layer rather than PostGIS for now — fine at this data volume, revisit later.
  if (lat !== undefined && lng !== undefined) {
    const withDistance = merchants
      .filter((m) => m.latitude !== null && m.longitude !== null)
      .map((m) => ({ ...m, distanceKm: haversineDistanceKm(lat, lng, m.latitude!, m.longitude!) }))
      .filter((m) => radiusKm === undefined || m.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    return res.json(withDistance);
  }

  res.json(merchants);
}));

// Public: type-ahead for the search box — a few matching merchants and categories.
merchantRouter.get("/suggest", route(async (req, res) => {
  const parsed = z.object({ q: z.string().trim().min(1).max(60) }).safeParse(req.query);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { q } = parsed.data;
  const [merchants, categories] = await Promise.all([
    prisma.merchantProfile.findMany({
      where: { approvalStatus: "APPROVED", businessName: { contains: q, mode: "insensitive" } },
      select: { id: true, businessName: true, category: { select: { id: true, name: true } } },
      orderBy: { businessName: "asc" },
      take: 5,
    }),
    // Sections / professions / specialties, spelling-tolerant and in any language, with their breadcrumb path.
    searchCategories(q, resolveLanguage(req), 6),
  ]);
  const localize = await categoryNameLocalizer(resolveLanguage(req));
  res.json({ merchants: merchants.map(localize), categories });
}));

const hoursBodySchema = z.object({ openingHours: openingHoursSchema.nullable() });

// Merchant: set (or clear, with null) their weekly opening hours.
merchantRouter.put("/me/hours", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = hoursBodySchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const updated = await prisma.merchantProfile.update({
    where: { id: merchant.id },
    data: { openingHours: parsed.data.openingHours === null ? Prisma.JsonNull : parsed.data.openingHours },
  });
  res.json({ openingHours: updated.openingHours, openStatus: computeOpenStatus(updated.openingHours, await platformTimeZone()) });
}));

// Public: a merchant's storefront profile (section 8)
/* ---------------- the shop's discount system ---------------- */

const discountSchema = z.object({
  title: z.string().trim().min(2).max(80),
  percent: z.number().int().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  scope: z.enum(["ALL", "SECTION", "PRODUCTS"]).default("ALL"),
  scopeSection: z.string().nullable().optional(),
  productIds: z.array(z.string().uuid()).max(30).optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  maxCustomers: z.number().int().min(1).max(1_000_000).nullable().optional(),
  perCustomerLimit: z.number().int().min(1).max(1000).nullable().optional(),
});

/** The shop that owns the request, once the admin has approved it: until then merchant mode is closed. */
async function ownApprovedShop(userId: string) {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId } });
  if (!merchant) return { merchant: null, error: [404, "NOT_FOUND", "Merchant profile not found"] as [number, string, string] };
  if (merchant.approvalStatus !== "APPROVED") return { merchant: null, error: [403, "FORBIDDEN", "لم توافق الإدارة على محلك بعد، يمكنك استخدام وضع النشاط بعد الموافقة"] as [number, string, string] };
  return { merchant, error: null };
}

/* ---------------- shipping methods: how the shop sends orders, and what it costs ---------------- */

const shippingSchema = z.object({
  methods: z
    .array(z.object({ kind: z.enum(["DELIVERY", "PICKUP", "COURIER"]).default("DELIVERY"), name: z.string().trim().min(2).max(40), costCents: z.number().int().min(0).max(100_000_00) }))
    .min(1)
    .max(8),
});

merchantRouter.get("/shipping-methods", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const rows = await prisma.shippingMethod.findMany({ where: { merchantId: merchant.id, isActive: true }, orderBy: { createdAt: "asc" } });
  res.json(rows.map((m) => ({ id: m.id, kind: m.kind, name: m.name, costCents: m.costCents })));
}));

// The whole list at once (the form sends what it shows): the shop needs at least one method.
merchantRouter.put("/shipping-methods", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = shippingSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  const merchantId = own.merchant.id;
  const rows = await prisma.$transaction(async (tx) => {
    await tx.shippingMethod.deleteMany({ where: { merchantId } }); // orders keep their own copy of the name and cost
    let at = Date.now();
    const created = [];
    for (const m of parsed.data.methods) created.push(await tx.shippingMethod.create({ data: { merchantId, kind: m.kind, name: m.name, costCents: m.costCents, createdAt: new Date(at++) } }));
    return created;
  });
  res.json(rows.map((m) => ({ id: m.id, kind: m.kind, name: m.name, costCents: m.costCents })));
}));

/* ---------------- the shop's store plan: the store opens when a plan is chosen ---------------- */

/** The store's plans as the admin wrote them, in the reader's language. */
async function storePlansInWords(shop: Parameters<typeof storePlansFor>[0], country: string | null, lang: string) {
  const info = await storePlansFor(shop, country);
  const plans = await translateReasons(lang, info.plans, ["name", "description"]);
  const current = info.current && (await translateReasons(lang, [info.current], ["name"]))[0];
  return { ...info, current, plans: await Promise.all(plans.map(async (p) => ({ ...p, features: await translateReasons(lang, p.features, ["text"]) }))) };
}

merchantRouter.get("/store-plans", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const shop = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id }, include: { user: { select: { countryCode: true } } } });
  if (!shop) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const [plans, settings] = await Promise.all([storePlansInWords(shop, shop.user.countryCode, resolveLanguage(req)), getSettings()]);
  const freeListingsPerMonth = settings.marketplace.freeListingsPerMonth;
  res.json({ ...plans, required: plans.required && freeListingsPerMonth === 0, active: freeListingsPerMonth > 0 || plans.active, freeTier: freeListingsPerMonth > 0 ? { freeListingsPerMonth, allowNewProducts: settings.marketplace.allowNewProducts } : null });
}));

merchantRouter.post("/store-plans/subscribe", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = z.object({ planId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  const owner = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { countryCode: true } });
  try {
    await subscribeStorePlan(req.user!.id, own.merchant.id, parsed.data.planId, owner?.countryCode ?? null);
  } catch (err) {
    if (err instanceof ApiError) return sendError(res, err.status, err.code, err.message);
    throw err;
  }
  const fresh = await prisma.merchantProfile.findUniqueOrThrow({ where: { id: own.merchant.id } });
  const [plans, settings] = await Promise.all([storePlansInWords(fresh, owner?.countryCode ?? null, resolveLanguage(req)), getSettings()]);
  const freeListingsPerMonth = settings.marketplace.freeListingsPerMonth;
  res.json({ ...plans, required: plans.required && freeListingsPerMonth === 0, active: freeListingsPerMonth > 0 || plans.active, freeTier: freeListingsPerMonth > 0 ? { freeListingsPerMonth, allowNewProducts: settings.marketplace.allowNewProducts } : null });
}));

/* ---------------- the shop's other places (branches) ---------------- */

const MAX_BRANCHES = 30;
const branchJson = (b: { id: string; name: string; city: string | null; address: string | null; phone: string | null; latitude: number; longitude: number }) => ({
  id: b.id, name: b.name, city: b.city, address: b.address, phone: b.phone, latitude: b.latitude, longitude: b.longitude,
});
const branchSchema = z.object({
  name: z.string().trim().min(2).max(60),
  city: z.string().trim().max(60).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

merchantRouter.get("/branches", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const rows = await prisma.shopBranch.findMany({ where: { merchantId: merchant.id, isActive: true }, orderBy: { createdAt: "asc" } });
  res.json(rows.map(branchJson));
}));

merchantRouter.post("/branches", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = branchSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  if ((await prisma.shopBranch.count({ where: { merchantId: own.merchant.id, isActive: true } })) >= MAX_BRANCHES) return sendError(res, 400, "BAD_REQUEST", "Too many branches");
  const row = await prisma.shopBranch.create({ data: { merchantId: own.merchant.id, ...parsed.data } });
  res.status(201).json(branchJson(row));
}));

merchantRouter.patch("/branches/:id", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = branchSchema.partial().safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const row = await prisma.shopBranch.findFirst({ where: { id: req.params.id, merchantId: merchant.id, isActive: true } });
  if (!row) return sendError(res, 404, "NOT_FOUND", "Branch not found");
  res.json(branchJson(await prisma.shopBranch.update({ where: { id: row.id }, data: parsed.data })));
}));

merchantRouter.delete("/branches/:id", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const row = await prisma.shopBranch.findFirst({ where: { id: req.params.id, merchantId: merchant.id, isActive: true } });
  if (!row) return sendError(res, 404, "NOT_FOUND", "Branch not found");
  await prisma.shopBranch.update({ where: { id: row.id }, data: { isActive: false } });
  res.json({ ok: true });
}));

/** Checks what the form chose against the shop's own data; returns the values to save or the reason it is wrong. */
async function discountTerms(merchantId: string, input: z.infer<typeof discountSchema>) {
  const start = input.startDate ? new Date(input.startDate) : null;
  const end = input.endDate ? new Date(input.endDate) : null;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) return { error: "تاريخ غير صالح" };
  if (end && end.getTime() < Date.now()) return { error: "يجب أن يكون تاريخ النهاية في المستقبل" };
  if (start && end && end.getTime() <= start.getTime()) return { error: "يجب أن يكون تاريخ النهاية بعد تاريخ البداية" };
  let productIds: string[] = [];
  const sectionName = (input.scopeSection ?? "").trim();
  if (input.scope === "SECTION" && (sectionName.length < 2 || sectionName.length > 60)) return { error: "اكتب اسم القسم (من حرفين إلى 60 حرفًا)" };
  if (input.scope === "PRODUCTS") {
    productIds = [...new Set(input.productIds ?? [])];
    const own = productIds.length ? await prisma.product.count({ where: { id: { in: productIds }, merchantId } }) : 0;
    if (productIds.length === 0 || own !== productIds.length) return { error: "اختر منتجًا واحدًا على الأقل من منتجاتك" };
  }
  return {
    data: {
      title: input.title,
      percent: input.percent,
      description: input.description || null,
      scope: input.scope,
      scopeSection: input.scope === "SECTION" ? sectionName : null,
      productIds,
      startDate: start,
      endDate: end,
      maxCustomers: input.maxCustomers ?? null,
      perCustomerLimit: input.perCustomerLimit ?? null,
    },
  };
}

async function tellAdminsAboutDiscount(shopName: string, title: string, edited: boolean) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  await Promise.all(admins.map((a) => notify({ userId: a.id, type: "SYSTEM", title: edited ? "حسم معدّل للمراجعة" : "طلب حسم جديد للمراجعة", body: `${shopName}: ${title}`, data: { kind: "DISCOUNT_REVIEW" }, email: false })));
}

merchantRouter.get("/discounts", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!merchant) return sendError(res, 404, "NOT_FOUND", "Merchant profile not found");
  const rows = await prisma.discount.findMany({ where: { merchantId: merchant.id }, orderBy: { createdAt: "desc" } });
  const [usage, people] = await Promise.all([
    prisma.discountTransaction.groupBy({ by: ["discountId"], where: { merchantId: merchant.id, discountId: { not: null } }, _count: { _all: true }, _sum: { discountAmountCents: true } }),
    prisma.discountTransaction.groupBy({ by: ["discountId", "membershipId"], where: { merchantId: merchant.id, discountId: { not: null } } }),
  ]);
  const scopeOf = await discountScopeInfo(rows);
  const shown = await translateReasons(resolveLanguage(req), rows, ["rejectionReason"]);
  res.json(shown.map((d) => {
    const u = usage.find((x) => x.discountId === d.id);
    return {
      id: d.id, title: d.title, percent: d.percent, description: d.description, startDate: d.startDate, endDate: d.endDate,
      maxCustomers: d.maxCustomers, perCustomerLimit: d.perCustomerLimit, isActive: d.isActive, status: d.status, rejectionReason: d.rejectionReason,
      state: discountState(d), productIds: d.productIds, scopeSection: d.scopeSection, ...scopeOf(d),
      uses: u?._count._all ?? 0, customers: people.filter((p) => p.discountId === d.id).length, savedCents: u?._sum.discountAmountCents ?? 0,
    };
  }));
}));

merchantRouter.get("/:id", route(async (req, res) => {
  const merchant = await prisma.merchantProfile.findUnique({
    where: { id: req.params.id },
    include: { category: true, fitnessProfile: true, fitnessOffers: { where: { isActive: true }, orderBy: { createdAt: "desc" } }, discounts: { where: liveDiscountWhere(), orderBy: { percent: "desc" } }, user: ownerProfileSelect, shippingMethods: { where: { isActive: true }, orderBy: { createdAt: "asc" } }, branches: { where: { isActive: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!merchant || merchant.approvalStatus !== "APPROVED") {
    return sendError(res, 404, "NOT_FOUND", "Merchant not found");
  }
  const localize = await categoryNameLocalizer(resolveLanguage(req));
  const standing = await shopStanding(merchant.id); // the stars and the followers are public
  // each live discount comes with what it covers, its dates and its limits (the customer reads them on the shop page)
  const scopeOf = await discountScopeInfo(merchant.discounts);
  // and how many places are left on a discount that limits people, and how many times this person still has
  const [placesLeft, timesLeft] = await Promise.all([peopleLeftMap(merchant.discounts), timesLeftMap(await optionalUserId(req), merchant.discounts)]);
  const discounts = merchant.discounts.map((d) => ({
    id: d.id, title: d.title, percent: d.percent, description: d.description, endDate: d.endDate, perCustomerLimit: d.perCustomerLimit, maxCustomers: d.maxCustomers,
    peopleLeft: placesLeft.get(d.id) ?? null, myTimesLeft: timesLeft.get(d.id) ?? null, ...scopeOf(d),
  }));
  const shippingMethods = merchant.shippingMethods.map((m) => ({ id: m.id, kind: m.kind, name: m.name, costCents: m.costCents }));
  const branches = merchant.branches.map(branchJson);
  const isDoctor = merchant.category.slug === "health-doctors" || merchant.category.slug.startsWith("health-doctors-");
  const isFitnessProvider = await isFitnessProviderCategory(merchant.categoryId);
  const appointmentSetting = isDoctor || isFitnessProvider ? await prisma.doctorAppointmentSetting.findUnique({ where: { doctorMerchantId: merchant.id }, select: { enabled: true } }) : null;
  const page = localize({ ...withOwnerProfile({ ...merchant, discounts, shippingMethods, branches }), fitnessProfile: isFitnessProvider && merchant.fitnessProfile ? (await viewerInSyria(req) ? merchant.fitnessProfile : withoutSyrianPayments(merchant.fitnessProfile)) : null, isFitnessProvider, isDoctor, appointmentBookingEnabled: appointmentSetting?.enabled ?? false, ...standing, openStatus: computeOpenStatus(merchant.openingHours, await platformTimeZone()) }) as unknown as Record<string, unknown>;
  const lang = resolveLanguage(req);
  await translateRecords(lang, [page], ["bio", "address"]);
  await translateRecords(lang, branches as unknown as Record<string, unknown>[], ["name", "city", "address"]);
  await translateRecords(lang, discounts as unknown as Record<string, unknown>[], ["title", "description"]);
  if (isFitnessProvider && merchant.fitnessProfile) await translateRecords(lang, [page.fitnessProfile as Record<string, unknown>], ["headline"]);
  res.json(page);
}));

merchantRouter.post("/:id/approve", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const merchant = await prisma.merchantProfile.update({
    where: { id: req.params.id },
    data: { approvalStatus: "APPROVED", rejectionReason: null },
  });
  await adminDecidedShop(merchant.id, true, null);
  res.json({ id: merchant.id, approvalStatus: merchant.approvalStatus });
}));

const rejectSchema = z.object({ reason: z.string().min(3) });

merchantRouter.post("/:id/reject", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = rejectSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  const merchant = await prisma.merchantProfile.update({
    where: { id: req.params.id },
    data: { approvalStatus: "REJECTED", rejectionReason: parsed.data.reason },
  });
  await adminDecidedShop(merchant.id, false, parsed.data.reason);
  res.json({ id: merchant.id, approvalStatus: merchant.approvalStatus, rejectionReason: merchant.rejectionReason });
}));

merchantRouter.post("/discounts", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = discountSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  const terms = await discountTerms(own.merchant.id, parsed.data);
  if ("error" in terms) return sendError(res, 400, "BAD_REQUEST", terms.error!);
  const discount = await prisma.discount.create({ data: { merchantId: own.merchant.id, ...terms.data } }); // waits for the admin
  await tellAdminsAboutDiscount(own.merchant.businessName, discount.title, false);
  res.status(201).json(discount);
}));

// The default scope is for creating discounts only; a status-only change must not resubmit terms.
const discountPatchSchema = z.object({ isActive: z.boolean().optional(), endNow: z.literal(true).optional() }).and(
  discountSchema.partial().extend({ scope: z.enum(["ALL", "SECTION", "PRODUCTS"]).optional() }),
);

// Pause, resume or end a discount at once; changing its terms sends it to the admin again.
merchantRouter.patch("/discounts/:id", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const parsed = discountPatchSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  const existing = await prisma.discount.findFirst({ where: { id: req.params.id, merchantId: own.merchant.id } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الحسم غير موجود");
  const { isActive, endNow, ...terms } = parsed.data;
  const changesTerms = Object.keys(terms).length > 0;
  if (!changesTerms) {
    const updated = await prisma.discount.update({ where: { id: existing.id }, data: { ...(isActive !== undefined ? { isActive } : {}), ...(endNow ? { endDate: new Date(), isActive: false } : {}) } });
    return res.json(updated);
  }
  const merged = discountSchema.safeParse({
    title: existing.title, percent: existing.percent, description: existing.description, scope: existing.scope, scopeSection: existing.scopeSection, productIds: existing.productIds,
    startDate: existing.startDate?.toISOString() ?? null, endDate: existing.endDate?.toISOString() ?? null, maxCustomers: existing.maxCustomers, perCustomerLimit: existing.perCustomerLimit, ...terms,
  });
  if (!merged.success) return sendValidationError(res, merged.error);
  const checked = await discountTerms(own.merchant.id, merged.data);
  if ("error" in checked) return sendError(res, 400, "BAD_REQUEST", checked.error!);
  const updated = await prisma.discount.update({ where: { id: existing.id }, data: { ...checked.data, status: "PENDING", rejectionReason: null, ...(isActive !== undefined ? { isActive } : {}) } });
  await tellAdminsAboutDiscount(own.merchant.businessName, updated.title, true);
  res.json(updated);
}));

merchantRouter.delete("/discounts/:id", requireAuth, requireRole(Role.MERCHANT), route(async (req, res) => {
  const own = await ownApprovedShop(req.user!.id);
  if (own.error || !own.merchant) return sendError(res, own.error?.[0] ?? 404, own.error?.[1] ?? "NOT_FOUND", own.error?.[2] ?? "Not found");
  const existing = await prisma.discount.findFirst({ where: { id: req.params.id, merchantId: own.merchant.id }, include: { _count: { select: { discountTransactions: true } } } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الحسم غير موجود");
  // one that was already used stays in the history (switched off); one that never was is simply removed
  if (existing._count.discountTransactions > 0) await prisma.discount.update({ where: { id: existing.id }, data: { isActive: false } });
  else await prisma.discount.delete({ where: { id: existing.id } });
  res.json({ ok: true });
}));
