import crypto from "crypto";
import { Prisma, ServiceGrant, ServiceKind } from "@prisma/client";
import { prisma } from "../prisma";
import { ApiError } from "../lib/apiError";
import { getSettings } from "./settings.service";
import { adjustBalance } from "./wallet.service";

/**
 * Administrative service grants (owner 2026-12-22): the admin gives one account one service at a special
 * price or free, with full features or custom limits, for a set period or permanently. The responder's
 * access check and the accounting and HR checks read the grants directly. The membership card and the shop
 * plan live on rows of their own, so a grant on those writes the row, and pausing or revoking it takes the row back.
 */
export interface ServiceGrantInput {
  userId: string;
  service: ServiceKind;
  planId?: string | null;
  /** USD cents; 0 = free. Charged from the wallet once when the grant is created. */
  priceCents?: number;
  limits?: Record<string, unknown> | null;
  maxConnections?: number | null;
  aiReplyLimit?: number | null;
  permanent?: boolean;
  days?: number;
  note?: string | null;
  grantedById?: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
export const PERMANENT_END = new Date("9999-12-31T00:00:00.000Z");

/** These two services are a plan on a row (the card, the shop), so their grant always needs a plan. */
const NEEDS_PLAN: ServiceKind[] = ["MEMBERSHIP", "MERCHANT_ACCOUNT"];
const memberNumberOf = (grantId: string) => `G${grantId.replace(/-/g, "").slice(0, 12).toUpperCase()}`;
const isRunning = (g: ServiceGrant) => g.isActive && !g.revokedAt && (g.permanent || (!!g.endsAt && g.endsAt.getTime() > Date.now()));

/** Makes the card or shop row say what the grant says now: given, changed, paused or revoked. Other services read the grant itself. */
export async function syncGrantAccess(tx: Prisma.TransactionClient, grant: ServiceGrant, before?: ServiceGrant) {
  if (!grant.planId || !NEEDS_PLAN.includes(grant.service)) return;
  const { userId, planId } = grant;
  const endsAt = grant.permanent ? PERMANENT_END : grant.endsAt ?? new Date();
  const running = isRunning(grant);
  const writtenEnd = !before ? endsAt : before.permanent ? PERMANENT_END : before.endsAt ?? endsAt; // the end date now on the row
  if (grant.service === "MEMBERSHIP") {
    const memberNumber = memberNumberOf(grant.id);
    if (running) {
      await tx.membership.upsert({
        where: { memberNumber },
        create: { memberNumber, userId, planId, status: "ACTIVE", endDate: endsAt, qrSecret: crypto.randomBytes(32).toString("hex"), creditsPaid: grant.creditsPaid },
        update: { planId, status: "ACTIVE", endDate: endsAt },
      });
    } else await tx.membership.updateMany({ where: { memberNumber }, data: { status: "CANCELLED" } }); // an earlier card counts again
    return;
  }
  const [shop, seller] = await Promise.all([
    tx.merchantProfile.findUnique({ where: { userId }, select: { planId: true, planEndsAt: true } }),
    tx.marketplaceSubscription.findUnique({ where: { userId } }),
  ]);
  if (running) {
    const current = shop ? { planId: shop.planId, endsAt: shop.planEndsAt } : seller ? { planId: seller.planId, endsAt: seller.endsAt } : null;
    if (!before && current?.planId) await tx.serviceGrant.update({ where: { id: grant.id }, data: { previousPlanId: current.planId, previousEndsAt: current.endsAt } });
    if (shop) await tx.merchantProfile.update({ where: { userId }, data: { planId, planEndsAt: endsAt } });
    else await tx.marketplaceSubscription.upsert({ where: { userId }, create: { userId, planId, endsAt }, update: { planId, endsAt } });
    return;
  }
  // Only what the grant wrote is taken back: a plan the account bought since then stays.
  const back = { planId: grant.previousPlanId, endsAt: grant.previousPlanId ? grant.previousEndsAt : new Date() };
  if (shop?.planId === planId && shop.planEndsAt?.getTime() === writtenEnd.getTime()) await tx.merchantProfile.update({ where: { userId }, data: { planId: back.planId, planEndsAt: back.endsAt } });
  if (seller?.planId === planId && seller.endsAt.getTime() === writtenEnd.getTime()) await tx.marketplaceSubscription.update({ where: { userId }, data: { planId: back.planId ?? planId, endsAt: back.endsAt ?? new Date() } });
}

export async function createServiceGrant(input: ServiceGrantInput) {
  const priceCents = Math.max(0, Math.round(input.priceCents ?? 0));
  const { creditsPerUsd } = await getSettings();
  const credits = Math.round((priceCents / 100) * creditsPerUsd);
  let planId = input.planId ?? null;
  if (!planId && NEEDS_PLAN.includes(input.service)) {
    planId = (await prisma.servicePlan.findFirst({ where: { service: input.service, isActive: true }, orderBy: [{ sortOrder: "asc" }, { priceCents: "asc" }], select: { id: true } }))?.id ?? null;
    if (!planId) throw new ApiError(400, "BAD_REQUEST", "لا توجد باقة فعّالة لهذه الخدمة. أضف باقة أولًا.");
  }
  const endsAt = input.permanent ? null : new Date(Date.now() + Math.max(1, input.days ?? 30) * DAY);
  return prisma.$transaction(async (tx) => {
    if (credits > 0) await adjustBalance(tx, input.userId, -credits, "SUBSCRIPTION", `service-grant:${input.service}`);
    const grant = await tx.serviceGrant.create({
      data: {
        userId: input.userId,
        service: input.service,
        planId,
        priceCents,
        creditsPaid: credits,
        limits: (input.limits ?? undefined) as any,
        maxConnections: input.maxConnections ?? null,
        aiReplyLimit: input.aiReplyLimit ?? null,
        permanent: !!input.permanent,
        endsAt,
        note: input.note ?? null,
        grantedById: input.grantedById ?? null,
      },
      include: { user: { select: { id: true, email: true, fullName: true } }, plan: { select: { id: true, name: true, service: true } }, grantedBy: { select: { id: true, email: true, fullName: true } } },
    });
    await syncGrantAccess(tx, grant);
    return grant;
  });
}

/** The grants that count right now for one account and service. */
export function activeServiceGrants(userId: string, service: ServiceKind) {
  const now = new Date();
  return prisma.serviceGrant.findMany({
    where: {
      userId,
      service,
      isActive: true,
      revokedAt: null,
      startsAt: { lte: now },
      OR: [{ permanent: true }, { endsAt: { gt: now } }],
    },
    orderBy: { createdAt: "desc" },
  });
}

export const hasServiceGrant = async (userId: string, service: ServiceKind) => (await activeServiceGrants(userId, service)).length > 0;
