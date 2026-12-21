import { Prisma, ServiceKind } from "@prisma/client";
import { prisma } from "../prisma";
import { getSettings } from "./settings.service";
import { DEFAULT_LANGUAGE } from "../lib/languages";
import { translateText } from "../i18n";
import { translateRecords } from "./contentTranslation.service";
import type { ResponderLimits } from "../lib/responderLimits";

/**
 * The pricing catalogue (sections 24/60/64).
 *
 * `ServicePlan` is the single source of truth for every sellable service: membership plans, merchant
 * plans and any future add-on.
 *
 * - A country price override (`PlanPrice`) is an exception, not a copy: a plan with no row for the
 *   customer's country falls back to the plan's own `priceCredits`.
 */

export interface CatalogFeature {
  text: string;
  included: boolean;
}

export interface CatalogPlan {
  id: string;
  service: ServiceKind;
  name: string;
  description: string | null;
  durationDays: number;
  trialDays: number;
  /** What the wallet is debited for this customer right now (country override applied). */
  priceCredits: number | null;
  /** The plan's own price, shown when a country override is active so the UI can explain the difference. */
  basePriceCredits: number | null;
  priceFrom: "country" | "default";
  /** A launch offer on this plan right now: the percent off and when it ends. priceCredits already has it applied; originalPriceCredits is the regular price to show crossed out. */
  discountPercent: number;
  discountEndsAt: string | null;
  originalPriceCredits: number | null;
  cashAmountCents: number;
  currency: string;
  monthlyBroadcastLimit: number | null;
  monthlyPostLimit: number | null;
  features: CatalogFeature[];
  /** The admin marked it "most requested" on the pricing page. */
  featured: boolean;
  source: "catalog";
  editable: boolean;
  paypalAvailable: boolean;
}

export interface CatalogService {
  service: ServiceKind;
  plans: CatalogPlan[];
}

export interface Catalog {
  creditName: string;
  creditsPerUsd: number;
  /** The country the prices were resolved for (the account's own, or what the client asked for). */
  countryCode: string | null;
  services: CatalogService[];
  /** The auto-responder's free plan, which never ends (null when the admin switched it off). Shown first on its prices page. */
  responderFree: { maxConnections: number | null; limits: ResponderLimits } | null;
  /** The free plans of accounting and HR (null when the admin switched one off). */
  accountingFree: { operationsPerMonth: number | null; invoiceScan: boolean; export: boolean } | null;
  hrFree: { maxEmployees: number | null } | null;
  /** The store's free allowance: products a shop may add each month without a plan. */
  storeFreePerMonth: number;
}

/** Every service the pricing page can list, in display order. */
const SERVICE_ORDER: ServiceKind[] = ["MEMBERSHIP", "MERCHANT_ACCOUNT", "RESPONDER_BASIC", "ACCOUNTING", "HR"];

type DiscountFields = { discountPercent?: number | null; discountEndsAt?: Date | null };

/** The percent off a plan has right now: 0 when there is no offer or it has ended. */
export function activeDiscountPercent(plan: DiscountFields, now: Date = new Date()): number {
  const percent = plan.discountPercent ?? 0;
  if (percent <= 0 || percent > 100) return 0;
  if (plan.discountEndsAt && plan.discountEndsAt <= now) return 0;
  return percent;
}

/** `credits` with the plan's offer taken off (rounded to a whole credit); null stays null. */
export function applyDiscount(credits: number | null, plan: DiscountFields, now: Date = new Date()): number | null {
  if (credits == null || credits === 0) return credits;
  const percent = activeDiscountPercent(plan, now);
  return percent === 0 ? credits : Math.max(0, Math.round((credits * (100 - percent)) / 100));
}

/** A plan row plus its country overrides, exactly as the catalogue query returns it. */
type PlanWithPrices = Prisma.ServicePlanGetPayload<{ include: { prices: true } }>;

function priceFor(plan: PlanWithPrices, countryId: string | null) {
  const override = countryId ? plan.prices.find((p) => p.countryId === countryId) : undefined;
  if (!override) {
    return {
      // a plan that costs nothing is free in credits too (the subscribe endpoint charges 0 for it): without this the pricing
      // pages showed "price not set yet" and offered no button for a plan the admin had set to 0
      priceCredits: plan.priceCents === 0 ? 0 : plan.priceCredits,
      cashAmountCents: plan.priceCents,
      currency: plan.currency,
      priceFrom: "default" as const,
    };
  }
  return {
    priceCredits: override.priceCredits,
    cashAmountCents: override.cashAmountCents ?? plan.priceCents,
    currency: override.currencyCode ?? plan.currency,
    priceFrom: "country" as const,
  };
}

/**
 * The whole catalogue, with prices resolved for one country.
 * `countryCode` is an ISO-2 code (the signed-in account's own, or the client's guess for guests).
 */
export async function getCatalog(countryCode: string | null, lang: string = DEFAULT_LANGUAGE): Promise<Catalog> {
  const settings = await getSettings();
  const country = countryCode
    ? await prisma.country.findUnique({ where: { isoCode2: countryCode.toUpperCase() }, select: { id: true } })
    : null;

  const plans = (await prisma.servicePlan.findMany({
    where: { isActive: true },
    orderBy: [{ service: "asc" }, { sortOrder: "asc" }, { priceCredits: "asc" }],
    include: {
      features: { orderBy: { sortOrder: "asc" } },
      prices: { where: { isActive: true } },
    },
  })).filter((plan) => plan.service !== "RESPONDER_BASIC" || (plan.priceCents === 200 && plan.durationDays === 30)); // one responder price only: $2/month open

  // What the admin wrote is Arabic; "Arabic | English" on a line gives the English words directly, anything else goes through the phrase list.
  const say = (written: string): string => {
    const text = written === "Monthly" ? "شهري" : written; // the first plan was created with an English name
    const parts = text.split(" | ");
    if (parts.length === 2) return lang === DEFAULT_LANGUAGE ? parts[0].trim() : (lang === "en" ? parts[1].trim() : translateText(parts[0].trim(), lang));
    return translateText(text, lang);
  };
  const fromCatalog: CatalogPlan[] = plans.map((plan) => {
    const price = priceFor(plan, country?.id ?? null);
    return {
      id: plan.id,
      service: plan.service,
      name: say(plan.name),
      description: plan.description ? say(plan.description) : plan.description,
      durationDays: plan.durationDays,
      trialDays: plan.trialDays,
      priceCredits: applyDiscount(price.priceCredits, plan),
      basePriceCredits: plan.priceCredits,
      priceFrom: price.priceFrom,
      discountPercent: activeDiscountPercent(plan),
      discountEndsAt: activeDiscountPercent(plan) > 0 && plan.discountEndsAt ? plan.discountEndsAt.toISOString() : null,
      originalPriceCredits: price.priceCredits,
      cashAmountCents: price.cashAmountCents,
      currency: price.currency,
      monthlyBroadcastLimit: plan.monthlyBroadcastLimit,
      monthlyPostLimit: plan.monthlyPostLimit,
      features: plan.features.map((f) => ({ text: say(f.text), included: f.included })),
      featured: plan.isFeatured,
      source: "catalog",
      editable: true,
      paypalAvailable: !!(price.priceFrom === "country" ? plan.prices.find(p => p.countryId === country?.id)?.paypalPlanId || plan.paypalPlanId : plan.paypalPlanId),
    };
  });

  const all = fromCatalog;
  // what the phrase list does not know (a plan or feature the admin wrote later) is translated by the AI once and kept
  await translateRecords(lang, [...all, ...all.flatMap((p) => p.features)] as unknown as Record<string, unknown>[], ["name", "description", "text"]);


  const services: CatalogService[] = SERVICE_ORDER.map((service) => ({
    service,
    plans: all.filter((p) => p.service === service),
  })).filter((group) => group.plans.length > 0);

  return {
    creditName: translateText(settings.creditName, lang),
    creditsPerUsd: settings.creditsPerUsd,
    countryCode: countryCode ? countryCode.toUpperCase() : null,
    services,
    accountingFree: settings.freePlans.accounting.enabled ? { operationsPerMonth: settings.freePlans.accounting.operationsPerMonth, invoiceScan: settings.freePlans.accounting.invoiceScan, export: settings.freePlans.accounting.export } : null,
    hrFree: settings.freePlans.hr.enabled ? { maxEmployees: settings.freePlans.hr.maxEmployees } : null,
    storeFreePerMonth: settings.marketplace.freeListingsPerMonth,
    responderFree: settings.responder.free.enabled ? { maxConnections: settings.responder.free.maxConnections, limits: settings.responder.free.limits } : null,
  };
}

/** Everything an admin screen needs in one call: all services, features and country overrides. */
export async function listPlansForAdmin() {
  return prisma.servicePlan.findMany({
    orderBy: [{ service: "asc" }, { sortOrder: "asc" }, { priceCents: "asc" }],
    include: {
      features: { orderBy: { sortOrder: "asc" } },
      prices: { include: { country: { select: { isoCode2: true, name: true, currencyCode: true } } }, orderBy: { countryId: "asc" } },
      offers: { orderBy: { createdAt: "desc" } },
      _count: { select: { memberships: true } },
    },
  });
}

export class PlanInUseError extends Error {
  constructor(public memberships: number, public responderEntitlements: number) {
    super("PLAN_IN_USE");
  }
}

export async function deletePlan(id: string): Promise<void> {
  const [memberships, responderEntitlements] = await Promise.all([
    prisma.membership.count({ where: { planId: id } }),
    prisma.responderEntitlement.count({ where: { planId: id } }),
  ]);
  if (memberships > 0 || responderEntitlements > 0) throw new PlanInUseError(memberships, responderEntitlements);
  await prisma.servicePlan.delete({ where: { id } });
}

/** Replaces a plan's specification list in one shot (the admin UI submits the whole list). */
export async function replaceFeatures(planId: string, features: CatalogFeature[]) {
  await prisma.$transaction([
    prisma.planFeature.deleteMany({ where: { planId } }),
    prisma.planFeature.createMany({
      data: features.map((f, index) => ({ planId, text: f.text, included: f.included, sortOrder: index })),
    }),
  ]);
  return prisma.planFeature.findMany({ where: { planId }, orderBy: { sortOrder: "asc" } });
}

export interface CountryPriceInput {
  countryId: string;
  priceCredits: number;
  cashAmountCents?: number | null;
  currencyCode?: string | null;
  paypalPlanId?: string | null;
  isActive?: boolean;
}

export async function replacePrices(planId: string, prices: CountryPriceInput[]) {
  await prisma.$transaction([
    prisma.planPrice.deleteMany({ where: { planId } }),
    prisma.planPrice.createMany({
      data: prices.map((p) => ({
        planId,
        countryId: p.countryId,
        priceCredits: p.priceCredits,
        cashAmountCents: p.cashAmountCents ?? null,
        currencyCode: p.currencyCode ?? null,
        paypalPlanId: p.paypalPlanId?.trim() || null,
        isActive: p.isActive ?? true,
      })),
    }),
  ]);
  return prisma.planPrice.findMany({ where: { planId }, include: { country: { select: { isoCode2: true } } } });
}

export function listTaxRates() {
  return prisma.taxRate.findMany({
    include: { country: { select: { isoCode2: true, name: true, currencyCode: true } } },
    orderBy: [{ countryId: "asc" }],
  });
}

/**
 * Creates or updates one rate. A row with no country is the platform default (used for customers whose
 * country has no rate of its own), which is why `isDefault` is derived rather than typed by hand.
 */
export async function upsertTaxRate(input: { countryId?: string | null; name: string; percentBps: number }) {
  const countryId = input.countryId ?? null;
  const isDefault = countryId === null;
  const existing = await prisma.taxRate.findFirst({ where: { countryId } });
  if (existing) {
    return prisma.taxRate.update({ where: { id: existing.id }, data: { name: input.name, percentBps: input.percentBps, isDefault } });
  }
  return prisma.taxRate.create({ data: { countryId, name: input.name, percentBps: input.percentBps, isDefault } });
}

export function deleteTaxRate(id: string) {
  return prisma.taxRate.delete({ where: { id } });
}

/**
 * What subscribing to [plan] costs in wallet credits for a customer in [countryCode]: the country's active
 * override when there is one (the same price the pricing page shows), otherwise the plan's own price.
 * Returns null when the plan costs money but nobody has priced it in credits yet — the caller must refuse
 * rather than invent an exchange rate. A plan priced 0 is free.
 */
export async function creditsChargeFor(
  plan: { id: string; priceCents: number; priceCredits: number | null; discountPercent?: number | null; discountEndsAt?: Date | null },
  countryCode: string | null,
): Promise<number | null> {
  if (countryCode) {
    const country = await prisma.country.findUnique({ where: { isoCode2: countryCode.toUpperCase() }, select: { id: true } });
    if (country) {
      const override = await prisma.planPrice.findFirst({ where: { planId: plan.id, countryId: country.id, isActive: true } });
      if (override) return applyDiscount(override.priceCredits, plan);
    }
  }
  return plan.priceCents > 0 ? applyDiscount(plan.priceCredits, plan) : 0;
}

/** The rate that applies to a customer in `countryCode`, falling back to the platform default. */
export async function taxRateFor(countryCode: string | null) {
  if (countryCode) {
    const country = await prisma.country.findUnique({ where: { isoCode2: countryCode.toUpperCase() }, select: { id: true } });
    if (country) {
      const own = await prisma.taxRate.findFirst({ where: { countryId: country.id } });
      if (own) return own;
    }
  }
  return prisma.taxRate.findFirst({ where: { countryId: null } });
}
