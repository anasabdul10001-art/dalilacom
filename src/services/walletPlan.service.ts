import { ServicePlan } from "@prisma/client";
import { prisma } from "../prisma";
import { ApiError } from "../lib/apiError";
import { adjustBalance } from "./wallet.service";
import { creditsChargeFor } from "./plan.service";
import { priceFor } from "./bankTransfer.service";
import { activatePlan } from "./planActivation.service";
import { rememberWalletRenewal, type RenewalKind } from "./walletRenewal.service";

/** The wallet price of a plan for this person, next to what they have; null when the plan cannot be paid this way. */
export async function walletPriceFor(plan: ServicePlan, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
  const price = await creditsChargeFor(plan, user?.countryCode ?? null);
  if (price === null || price === undefined || price <= 0) return null;
  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  return { price, balance: wallet?.balance ?? 0 };
}

/** When the same plan is still running, a new period is added after it. */
async function runningEnd(userId: string, plan: ServicePlan, isShop: boolean): Promise<Date | null | undefined> {
  const where = { userId, planId: plan.id };
  if (plan.service === "MEMBERSHIP") return (await prisma.membership.findFirst({ where: { ...where, status: "ACTIVE" } }))?.endDate;
  if (plan.service === "RESPONDER_BASIC") return (await prisma.responderEntitlement.findFirst({ where: { ...where, status: "ACTIVE" } }))?.periodEnd;
  if (plan.service === "MERCHANT_ACCOUNT") {
    return isShop ? (await prisma.merchantProfile.findFirst({ where }))?.planEndsAt : (await prisma.marketplaceSubscription.findFirst({ where }))?.endsAt;
  }
  return (await prisma.platformSubscription.findFirst({ where: { ...where, status: "ACTIVE" }, orderBy: { currentPeriodEnd: "desc" } }))?.currentPeriodEnd;
}

export async function buyPlanFromWallet(userId: string, planId: string) {
  const priced = await priceFor(planId, userId);
  if (!priced) throw new ApiError(404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  const { plan } = priced;
  const wallet = await walletPriceFor(plan, userId);
  if (!wallet) throw new ApiError(409, "PLAN_PRICING_NOT_CONFIGURED", "سعر هذه الباقة غير محدد بعد");
  const isShop = !!(await prisma.merchantProfile.findFirst({ where: { userId, approvalStatus: "APPROVED" }, select: { id: true } }));
  const current = await runningEnd(userId, plan, isShop);
  const endsAt = new Date(Math.max(Date.now(), current?.getTime() ?? 0) + plan.durationDays * 86_400_000);
  const kinds: Partial<Record<ServicePlan["service"], RenewalKind>> = { MEMBERSHIP: "MEMBERSHIP", RESPONDER_BASIC: "RESPONDER", MERCHANT_ACCOUNT: isShop ? "STORE" : "MARKETPLACE", ACCOUNTING: "ACCOUNTING", HR: "HR" };
  const kind = kinds[plan.service];
  await prisma.$transaction(async (tx) => {
    await adjustBalance(tx, userId, -wallet.price, plan.service === "MEMBERSHIP" ? "MEMBERSHIP" : "SUBSCRIPTION", `plan:${plan.id}`);
    // the earlier wallet periods of this plan are inside the new end date
    await tx.platformSubscription.updateMany({ where: { userId, planId, provider: "WALLET", status: "ACTIVE" }, data: { status: "CANCELLED" } });
    await tx.platformSubscription.create({ data: { userId, planId, provider: "WALLET", status: "ACTIVE", amountCents: priced.amountCents, currency: priced.currency, currentPeriodEnd: endsAt } });
    await activatePlan(tx, userId, planId, plan.service, endsAt);
    if (kind) await rememberWalletRenewal(tx, userId, kind, planId, endsAt, wallet.price);
  });
  return { ok: true, endsAt };
}
