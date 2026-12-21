import { route } from "../lib/asyncRoute";
import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth, requireRole } from "../middleware/auth";
import { verifyAuthToken } from "../utils/jwt";
import { resolveLanguage } from "../lib/languages";
import { Role, ServiceKind } from "@prisma/client";
import {
  deletePlan,
  deleteTaxRate,
  getCatalog,
  listPlansForAdmin,
  listTaxRates,
  PlanInUseError,
  replaceFeatures,
  replacePrices,
  upsertTaxRate,
} from "../services/plan.service";

export const planRouter = Router();

/**
 * Prices depend on the customer's country (section 64), but the pricing page is public: a guest with
 * no token still gets the plan list, resolved from the `?country=` they pass. When a token is present
 * the account's own country wins.
 */
async function countryFor(req: { headers: Record<string, unknown>; query: Record<string, unknown> }): Promise<string | null> {
  const header = req.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    try {
      const payload = verifyAuthToken(header.slice("Bearer ".length));
      const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { countryCode: true } });
      if (user?.countryCode) return user.countryCode;
    } catch {
      /* invalid token: fall through to the query parameter instead of failing a public read */
    }
  }
  const query = req.query.country;
  return typeof query === "string" && query.length === 2 ? query : null;
}

// Public: the whole pricing page in one call (sections 24/60).
// The free days of the auto-responder's launch offer: the longest trial among its active plans (0 = no offer). Public: the store shows it.
planRouter.get("/responder-offer", route(async (_req, res) => {
  const top = await prisma.servicePlan.aggregate({ where: { service: "RESPONDER_BASIC", isActive: true }, _max: { trialDays: true } });
  res.json({ trialDays: top._max.trialDays ?? 0 });
}));

planRouter.get("/catalog", route(async (req, res) => {
  res.json(await getCatalog(await countryFor(req as never), resolveLanguage(req)));
}));

/* ---------------- admin: plans, specifications, country prices, tax rates ---------------- */

const count = z.number().int().min(0).max(1_000_000).nullable();
const responderLimitsSchema = z.object({
  rules: count, repliesPerMonth: count, posts: count, welcome: z.boolean(), flows: count, broadcasts: z.boolean(), widget: z.boolean(), team: count,
  knowledge: count, integrations: count, media: z.boolean(), followUps: z.boolean(), storyMention: z.boolean(),
});
/** A null of a Json column is written as "no value". */
const withLimits = <T extends { limits?: unknown }>(data: T) => ({ ...data, ...(data.limits === null ? { limits: Prisma.DbNull } : {}) }) as any;

const planBody = {
  service: z.nativeEnum(ServiceKind),
  name: z.string().min(2),
  description: z.string().max(500).nullable().optional(),
  durationDays: z.number().int().positive(),
  trialDays: z.number().int().nonnegative().default(0),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().length(3).default("EUR"),
  priceCredits: z.number().int().nonnegative().nullable().optional(),
  paypalPlanId: z.string().trim().max(100).nullable().optional(),
  monthlyBroadcastLimit: z.number().int().nonnegative().nullable().optional(),
  monthlyPostLimit: z.number().int().nonnegative().nullable().optional(),
  includesAi: z.boolean().optional(),
  aiReplyLimit: z.number().int().nonnegative().max(1000000).optional(),
  removesBadge: z.boolean().optional(),
  limits: responderLimitsSchema.nullable().optional(),
  maxConnections: z.number().int().positive().max(1000).nullable().optional(),
  discountPercent: z.number().int().min(0).max(100).default(0),
  discountEndsAt: z.string().datetime().nullable().optional().transform((v) => (v ? new Date(v) : null)),
  sortOrder: z.number().int().default(0),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().default(true),
};

planRouter.get("/admin", requireAuth, requireRole(Role.ADMIN), route(async (_req, res) => {
  res.json(await listPlansForAdmin());
}));

planRouter.post("/", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = z.object(planBody).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  res.status(201).json(await prisma.servicePlan.create({ data: withLimits(parsed.data) }));
}));

const updatePlanBody = z.object({
  name: z.string().min(2).optional(),
  description: z.string().max(500).nullable().optional(),
  durationDays: z.number().int().positive().optional(),
  trialDays: z.number().int().nonnegative().optional(),
  priceCents: z.number().int().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  priceCredits: z.number().int().nonnegative().nullable().optional(),
  paypalPlanId: z.string().trim().max(100).nullable().optional(),
  monthlyBroadcastLimit: z.number().int().nonnegative().nullable().optional(),
  monthlyPostLimit: z.number().int().nonnegative().nullable().optional(),
  includesAi: z.boolean().optional(),
  aiReplyLimit: z.number().int().nonnegative().max(1000000).optional(),
  removesBadge: z.boolean().optional(),
  limits: responderLimitsSchema.nullable().optional(),
  maxConnections: z.number().int().positive().max(1000).nullable().optional(),
  discountPercent: z.number().int().min(0).max(100).optional(),
  discountEndsAt: z.string().datetime().nullable().optional().transform((v) => (v === undefined ? undefined : v ? new Date(v) : null)),
  sortOrder: z.number().int().optional(),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

planRouter.patch("/:id", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = updatePlanBody.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.servicePlan.findUnique({ where: { id: req.params.id } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة");
  res.json(await prisma.servicePlan.update({ where: { id: existing.id }, data: withLimits(parsed.data) }));
}));

planRouter.delete("/:id", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  try {
    await deletePlan(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    if (err instanceof PlanInUseError) {
      const useCount = err.memberships + err.responderEntitlements;
      return sendError(res, 409, "PLAN_IN_USE", `لا يمكن حذف باقة مستخدمة من ${useCount} حساب أو اشتراك — عطّلها بدل الحذف`);
    }
    throw err;
  }
}));

planRouter.put("/:id/features", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = z
    .object({ features: z.array(z.object({ text: z.string().min(1).max(200), included: z.boolean().default(true) })).max(40) })
    .safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.servicePlan.findUnique({ where: { id: req.params.id } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة");
  res.json(await replaceFeatures(existing.id, parsed.data.features));
}));

planRouter.put("/:id/prices", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = z
    .object({
      prices: z
        .array(
          z.object({
            countryId: z.string().uuid(),
            priceCredits: z.number().int().nonnegative(),
            cashAmountCents: z.number().int().nonnegative().nullable().optional(),
            currencyCode: z.string().length(3).nullable().optional(),
            paypalPlanId: z.string().trim().max(100).nullable().optional(),
            isActive: z.boolean().optional(),
          }),
        )
        .max(300),
    })
    .safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.servicePlan.findUnique({ where: { id: req.params.id } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة");
  const duplicates = new Set(parsed.data.prices.map((p) => p.countryId)).size !== parsed.data.prices.length;
  if (duplicates) return sendError(res, 400, "BAD_REQUEST", "لكل بلد مرة واحدة فقط");
  res.json(await replacePrices(existing.id, parsed.data.prices));
}));

const offerBody = z.object({
  paidPeriods: z.number().int().positive().max(100),
  bonusDays: z.number().int().nonnegative().max(3650),
  text: z.string().min(1).max(200),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
});

planRouter.post("/:id/offers", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = offerBody.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const plan = await prisma.servicePlan.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!plan) return sendError(res, 404, "NOT_FOUND", "الباقة غير موجودة");
  const data = { ...parsed.data, startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : null, endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null };
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) return sendError(res, 400, "BAD_REQUEST", "يجب أن يكون تاريخ نهاية العرض بعد تاريخ بدايته");
  res.status(201).json(await prisma.planOffer.create({ data: { ...data, planId: plan.id } }));
}));

planRouter.patch("/offers/:offerId", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = offerBody.partial().safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.planOffer.findUnique({ where: { id: req.params.offerId } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "العرض غير موجود");
  const data = {
    ...parsed.data,
    ...(parsed.data.startsAt !== undefined ? { startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : null } : {}),
    ...(parsed.data.endsAt !== undefined ? { endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null } : {}),
  };
  const startsAt = data.startsAt === undefined ? existing.startsAt : data.startsAt;
  const endsAt = data.endsAt === undefined ? existing.endsAt : data.endsAt;
  if (startsAt && endsAt && endsAt <= startsAt) return sendError(res, 400, "BAD_REQUEST", "يجب أن يكون تاريخ نهاية العرض بعد تاريخ بدايته");
  res.json(await prisma.planOffer.update({ where: { id: existing.id }, data }));
}));

planRouter.delete("/offers/:offerId", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const existing = await prisma.planOffer.findUnique({ where: { id: req.params.offerId }, select: { id: true } });
  if (!existing) return sendError(res, 404, "NOT_FOUND", "العرض غير موجود");
  await prisma.planOffer.delete({ where: { id: existing.id } });
  res.json({ deleted: true });
}));

planRouter.get("/tax-rates", requireAuth, requireRole(Role.ADMIN), route(async (_req, res) => {
  res.json(await listTaxRates());
}));

planRouter.put("/tax-rates", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  const parsed = z
    .object({
      countryId: z.string().uuid().nullable().optional(),
      name: z.string().min(1).max(60),
      // Basis points so the arithmetic stays integer: 1900 = 19.00% (max 100%).
      percentBps: z.number().int().min(0).max(10000),
    })
    .safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  res.json(await upsertTaxRate(parsed.data));
}));

planRouter.delete("/tax-rates/:id", requireAuth, requireRole(Role.ADMIN), route(async (req, res) => {
  await deleteTaxRate(req.params.id);
  res.json({ deleted: true });
}));
