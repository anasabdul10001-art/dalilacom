import { prisma } from "../prisma";
import { getSettings } from "./settings.service";
import { activeServiceGrants } from "./serviceGrant.service";
import { DEFAULT_FREE_PLAN, type FreeResponderPlan, RESPONDER_OPEN_PLAN, type ResponderLimits, UNLIMITED } from "../lib/responderLimits";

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
    posts: orNull(all.map((l) => l.posts ?? null)),
    welcome: all.some((l) => l.welcome !== false),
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
      // A permanent administrative grant never expires (owner 2026-12-22).
      source: { not: "ADMIN_PERMANENT" },
      OR: [
        { status: "TRIAL", OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
        { status: "ACTIVE", OR: [{ periodEnd: null }, { periodEnd: { lte: now } }] },
      ],
    },
    data: { status: "EXPIRED" },
  });
  return prisma.responderEntitlement.findMany({
    where: {
      userId,
      OR: [
        { status: "TRIAL", trialEndsAt: { gt: now } },
        { status: "ACTIVE", periodEnd: { gt: now } },
        { status: "ACTIVE", source: "ADMIN_PERMANENT", periodEnd: null },
      ],
    },
    include: { plan: true },
  });
}

/**
 * The owner's own admin account runs the open plan permanently (owner 2026-12-22): unlimited rules, posts,
 * private replies and connections, no payment, no end date. Ensured lazily so it survives plan edits and
 * needs no manual database work; other accounts are untouched.
 */
export async function ensureAdminPermanentEntitlement(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "ADMIN") return null;
  let plan = await prisma.servicePlan.findFirst({
    where: { service: "RESPONDER_BASIC", durationDays: 30, priceCents: RESPONDER_OPEN_PLAN.priceUsd * 100, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (!plan) {
    await createSuggestedPlans();
    plan = await prisma.servicePlan.findFirstOrThrow({
      where: { service: "RESPONDER_BASIC", durationDays: 30, priceCents: RESPONDER_OPEN_PLAN.priceUsd * 100, isActive: true },
      orderBy: { createdAt: "asc" },
    });
  }
  const entitlement = await prisma.responderEntitlement.upsert({
    where: { userId_planId: { userId, planId: plan.id } },
    create: { userId, planId: plan.id, status: "ACTIVE", source: "ADMIN_PERMANENT", periodEnd: null },
    update: { status: "ACTIVE", source: "ADMIN_PERMANENT", trialEndsAt: null, periodEnd: null },
  });
  await prisma.responderSubscription.upsert({
    where: { userId },
    create: { userId, status: "ACTIVE", periodEnd: null, enabled: true },
    update: { status: "ACTIVE", periodEnd: null, expiryNoticeFor: null }, // never the on/off switch: the owner may pause it
  });
  return entitlement;
}

export async function responderAccess(userId: string): Promise<ResponderAccess> {
  await ensureAdminPermanentEntitlement(userId);
  const [entitlements, grants] = await Promise.all([activeEntitlements(userId), activeServiceGrants(userId, "RESPONDER_BASIC")]);
  if (entitlements.length || grants.length) {
    const ai = entitlements.filter((e) => e.plan.includesAi);
    // An administrative grant carries its own limits (null = full features) and connection count;
    // together with any paid plan, the account gets the most each of them gives.
    const grantLimits = grants.map((g) => limitsOfPlan(g.limits));
    const connectionCaps = [
      ...entitlements.map((e) => e.plan.maxConnections),
      ...grants.map((g) => g.maxConnections),
    ];
    const aiLimit = Math.max(
      ai.length ? Math.max(...ai.map((e) => e.plan.aiReplyLimit || 0)) : 0,
      ...grants.map((g) => g.aiReplyLimit ?? RESPONDER_OPEN_PLAN.aiReplyLimit),
      0,
    );
    return {
      allowed: true,
      free: false,
      limits: mergeLimits([...entitlements.map((e) => limitsOfPlan(e.plan.limits)), ...grantLimits]),
      maxConnections: connectionCaps.some((v) => v === null) ? null : Math.max(...(connectionCaps as number[])),
      hasAi: ai.length > 0 || grants.length > 0,
      aiLimit,
      removesBadge: entitlements.some((e) => e.plan.removesBadge) || grants.length > 0,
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

/** Start of the current calendar month (UTC): the free private-reply counter resets here each cycle. */
export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** Private replies the responder sent this calendar month (direct answers and private replies to comments; public comment replies are free). */
export const privateRepliesThisMonth = (userId: string) =>
  prisma.responderInteraction.count({
    where: {
      userId, byOwner: false, status: "SENT", createdAt: { gte: monthStart() },
      OR: [{ NOT: { conversationRef: { startsWith: "comment:" } } }, { privateReply: { not: null } }],
    },
  });
/** @deprecated kept name: now counts private replies this calendar month. */
export const repliesThisMonth = privateRepliesThisMonth;

/**
 * Makes the one paid plan real (owner 2026-12-21): a single $2/month open plan with 1,000 AI replies.
 * An existing monthly $2 responder plan is turned into it (keeping its id and subscribers); every other
 * responder plan is switched off so no other price is offered. Safe to run again.
 */
export async function createSuggestedPlans(): Promise<{ created: string[]; existing: string[] }> {
  const { creditsPerUsd } = await getSettings();
  const open = RESPONDER_OPEN_PLAN;
  const data = {
    service: "RESPONDER_BASIC" as const, name: open.name, description: open.description, durationDays: 30, trialDays: 0,
    priceCents: open.priceUsd * 100, currency: "USD", priceCredits: Math.round(open.priceUsd * creditsPerUsd),
    includesAi: true, aiReplyLimit: open.aiReplyLimit, maxConnections: null, removesBadge: true,
    limits: UNLIMITED as any, sortOrder: 10, isActive: true, discountPercent: 0, discountEndsAt: null,
  };
  const found = await prisma.servicePlan.findFirst({
    where: { service: "RESPONDER_BASIC", durationDays: 30, OR: [{ name: open.name }, { priceCents: open.priceUsd * 100 }] },
    orderBy: { createdAt: "asc" },
  });
  const plan = found
    ? await prisma.servicePlan.update({ where: { id: found.id }, data })
    : await prisma.servicePlan.create({ data });
  await prisma.servicePlan.updateMany({
    where: { service: { in: ["RESPONDER_BASIC", "RESPONDER_CUSTOMER", "RESPONDER_MERCHANT"] }, id: { not: plan.id } },
    data: { isActive: false },
  });
  await prisma.planFeature.deleteMany({ where: { planId: plan.id } });
  await prisma.planFeature.createMany({ data: open.features.map((text, i) => ({ planId: plan.id, text, included: true, sortOrder: i })) });
  return found ? { created: [], existing: [open.name] } : { created: [open.name], existing: [] };
}
