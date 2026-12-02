import { prisma } from "../prisma";
import { getSettings } from "./settings.service";
import { DEFAULT_FREE_PLAN, type FreeResponderPlan, type ResponderLimits, SUGGESTED_PLANS, UNLIMITED } from "../lib/responderLimits";

/**
 * What an account may do with the auto-responder right now: the plans it has (a paid plan or the trial), or else the free plan
 * the admin set. Every limit is read from here, so a plan's numbers live in one place. An account whose plans ended simply
 * falls back to the free plan: nothing is deleted and nothing stops, it is only limited.
 */
export interface ResponderAccess {
  /** May the responder answer at all (a plan, or the free plan is on). */
  allowed: boolean;
  free: boolean;
  limits: ResponderLimits;
  maxConnections: number | null;
  hasAi: boolean;
  aiLimit: number;
  removesBadge: boolean;
  /** The plans behind it, when there are any. */
  entitlements: Awaited<ReturnType<typeof activeEntitlements>>;
}

export const limitsOfPlan = (raw: unknown): ResponderLimits => ({ ...UNLIMITED, ...((raw && typeof raw === "object" ? raw : {}) as Partial<ResponderLimits>) });

const orNull = (values: (number | null)[]): number | null => (values.some((v) => v === null) ? null : Math.max(...(values as number[])));

/** Plans together give the most each of them gives. */
export function mergeLimits(all: ResponderLimits[]): ResponderLimits {
  if (!all.length) return UNLIMITED;
  return {
    rules: orNull(all.map((l) => l.rules)),
    repliesPerMonth: orNull(all.map((l) => l.repliesPerMonth)),
    flows: orNull(all.map((l) => l.flows)),
    broadcasts: all.some((l) => l.broadcasts),
    widget: all.some((l) => l.widget),
    team: orNull(all.map((l) => l.team)),
    knowledge: orNull(all.map((l) => l.knowledge)),
    integrations: orNull(all.map((l) => l.integrations)),
    media: all.some((l) => l.media),
    followUps: all.some((l) => l.followUps),
    storyMention: all.some((l) => l.storyMention),
  };
}

export const freePlanOf = (settings: { responder: { free?: Partial<FreeResponderPlan> } }): FreeResponderPlan => ({
  ...DEFAULT_FREE_PLAN,
  ...(settings.responder.free ?? {}),
  limits: { ...DEFAULT_FREE_PLAN.limits, ...(settings.responder.free?.limits ?? {}) },
});

export async function activeEntitlements(userId: string) {
  const now = new Date();
  await prisma.responderEntitlement.updateMany({
    where: {
      userId,
      OR: [
        { status: "TRIAL", OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
        { status: "ACTIVE", OR: [{ periodEnd: null }, { periodEnd: { lte: now } }] },
      ],
    },
    data: { status: "EXPIRED" },
  });
  return prisma.responderEntitlement.findMany({
    where: { userId, OR: [{ status: "TRIAL", trialEndsAt: { gt: now } }, { status: "ACTIVE", periodEnd: { gt: now } }] },
    include: { plan: true },
  });
}

export async function responderAccess(userId: string): Promise<ResponderAccess> {
  const entitlements = await activeEntitlements(userId);
  if (entitlements.length) {
    const ai = entitlements.filter((e) => e.plan.includesAi);
    return {
      allowed: true,
      free: false,
      limits: mergeLimits(entitlements.map((e) => limitsOfPlan(e.plan.limits))),
      maxConnections: entitlements.some((e) => e.plan.maxConnections === null) ? null : Math.max(...entitlements.map((e) => e.plan.maxConnections!)),
      hasAi: ai.length > 0,
      aiLimit: ai.length ? Math.max(...ai.map((e) => e.plan.aiReplyLimit || 0)) : 0,
      removesBadge: entitlements.some((e) => e.plan.removesBadge),
      entitlements,
    };
  }
  const free = freePlanOf(await getSettings());
  // With the free plan switched off an account without a plan is not answered, and can still set everything up.
  return { allowed: free.enabled, free: free.enabled, limits: free.enabled ? free.limits : UNLIMITED, maxConnections: free.enabled ? free.maxConnections : null, hasAi: false, aiLimit: 0, removesBadge: false, entitlements: [] };
}

export class PlanLimitError extends Error {
  constructor(public what: "feature" | "count") { super(what); }
}

/** The answer an owner gets when their plan does not include something. */
export const PLAN_LIMIT_MESSAGE = "هذه الميزة ليست في باقتك الحالية، أو وصلت إلى حدها. اختر باقة أعلى من شاشة الباقات.";

/** Automatic replies the responder sent in the last 30 days (what the monthly reply limit counts). */
export const repliesThisMonth = (userId: string) =>
  prisma.responderInteraction.count({ where: { userId, byOwner: false, status: "SENT", createdAt: { gte: new Date(Date.now() - 30 * 24 * 3600 * 1000) } } });

/**
 * The suggested launch plans, monthly and yearly (a year is ten months). Created once: a plan that exists by that name and
 * length is only given its limits when it had none, and its price and the rest are left to the admin. Prices are in dollars,
 * in credits at the rate of the settings.
 */
export async function createSuggestedPlans(): Promise<{ created: string[]; existing: string[] }> {
  const { creditsPerUsd } = await getSettings();
  const created: string[] = [];
  const existing: string[] = [];
  let order = 10;
  for (const suggested of SUGGESTED_PLANS) {
    for (const yearly of [false, true]) {
      const name = yearly ? `${suggested.name} (سنوي)` : suggested.name;
      const durationDays = yearly ? 365 : 30;
      const priceUsd = suggested.priceUsd * (yearly ? 10 : 1);
      const found = await prisma.servicePlan.findFirst({ where: { service: "RESPONDER_BASIC", name, durationDays } });
      if (found) {
        if (found.limits === null) await prisma.servicePlan.update({ where: { id: found.id }, data: { limits: suggested.limits as any } });
        existing.push(name);
        continue;
      }
      const plan = await prisma.servicePlan.create({
        data: {
          service: "RESPONDER_BASIC", name, description: suggested.description, durationDays, trialDays: yearly ? 0 : suggested.trialDays,
          priceCents: priceUsd * 100, currency: "USD", priceCredits: Math.round(priceUsd * creditsPerUsd),
          includesAi: suggested.includesAi, aiReplyLimit: suggested.aiReplyLimit, maxConnections: suggested.maxConnections, removesBadge: suggested.removesBadge,
          limits: suggested.limits as any, sortOrder: order++, isActive: true,
        },
      });
      await prisma.planFeature.createMany({ data: suggested.features.map((text, i) => ({ planId: plan.id, text, included: true, sortOrder: i })) });
      created.push(name);
    }
  }
  return { created, existing };
}
