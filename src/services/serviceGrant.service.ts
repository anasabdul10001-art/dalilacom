import crypto from "crypto";
import { ServiceKind } from "@prisma/client";
import { prisma } from "../prisma";
import { getSettings } from "./settings.service";
import { adjustBalance } from "./wallet.service";

/**
 * Administrative service grants (owner 2026-12-22): the admin gives one account one service at a special
 * price or free, with full features or custom limits, for a set period or permanently. The responder's
 * access check applies its grants directly; a grant on another service also writes the membership that
 * service's gates already read, so it takes effect everywhere, not only in the panel.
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

export async function createServiceGrant(input: ServiceGrantInput) {
  const priceCents = Math.max(0, Math.round(input.priceCents ?? 0));
  const { creditsPerUsd } = await getSettings();
  const credits = Math.round((priceCents / 100) * creditsPerUsd);
  const endsAt = input.permanent ? null : new Date(Date.now() + Math.max(1, input.days ?? 30) * DAY);
  return prisma.$transaction(async (tx) => {
    if (credits > 0) await adjustBalance(tx, input.userId, -credits, "SUBSCRIPTION", `service-grant:${input.service}`);
    const grant = await tx.serviceGrant.create({
      data: {
        userId: input.userId,
        service: input.service,
        planId: input.planId ?? null,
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
    // Services other than the responder gate on a membership row: write it so the grant works there too.
    if (input.service !== "RESPONDER_BASIC" && input.planId) {
      await tx.membership.create({
        data: {
          memberNumber: `G${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
          userId: input.userId,
          planId: input.planId,
          status: "ACTIVE",
          endDate: endsAt ?? PERMANENT_END,
          qrSecret: crypto.randomBytes(24).toString("hex"),
          creditsPaid: credits,
        },
      });
    }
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
