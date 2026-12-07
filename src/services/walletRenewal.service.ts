import { Prisma, WalletRenewal } from "@prisma/client";
import { prisma } from "../prisma";
import { adjustBalance, InsufficientBalanceError } from "./wallet.service";
import { creditsChargeFor } from "./plan.service";
import { notify } from "./notification.service";

export type RenewalKind = "MEMBERSHIP" | "STORE" | "MARKETPLACE" | "RESPONDER" | "ACCOUNTING" | "HR";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Renewed this long before the end, so nothing stops while the idle server sleeps between two sweeps. */
const AHEAD_MS = 3 * 60 * 60 * 1000;
/** A balance topped up long after the end must not be charged by surprise. */
const GIVE_UP_MS = 7 * DAY_MS;

/** Called inside the transaction of every wallet purchase: renewal is on by default; a free plan has nothing to renew. */
export async function rememberWalletRenewal(tx: Prisma.TransactionClient, userId: string, kind: RenewalKind, planId: string, endsAt: Date, charged: number) {
  if (charged <= 0) {
    await tx.walletRenewal.deleteMany({ where: { userId, kind } });
    return;
  }
  await tx.walletRenewal.upsert({
    where: { userId_kind: { userId, kind } },
    create: { userId, kind, planId, endsAt },
    update: { planId, endsAt, autoRenew: true, failedAt: null },
  });
}

/** Is the subscription still exactly the one the wallet paid for? */
async function stillTheSame(row: WalletRenewal): Promise<boolean> {
  let end: Date | null | undefined;
  if (row.kind === "MEMBERSHIP") {
    const m = await prisma.membership.findFirst({ where: { userId: row.userId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } });
    end = m && m.planId === row.planId && (m.status === "ACTIVE" || m.status === "EXPIRED") ? m.endDate : null;
  } else if (row.kind === "STORE") {
    const shop = await prisma.merchantProfile.findUnique({ where: { userId: row.userId }, select: { planId: true, planEndsAt: true } });
    end = shop?.planId === row.planId ? shop.planEndsAt : null;
  } else if (row.kind === "MARKETPLACE") {
    const sub = await prisma.marketplaceSubscription.findUnique({ where: { userId: row.userId } });
    end = sub?.planId === row.planId ? sub.endsAt : null;
  } else if (row.kind === "ACCOUNTING" || row.kind === "HR") {
    const sub = await prisma.platformSubscription.findFirst({ where: { userId: row.userId, planId: row.planId, provider: "WALLET", status: "ACTIVE" }, orderBy: { currentPeriodEnd: "desc" } });
    end = sub?.currentPeriodEnd;
  } else {
    const e = await prisma.responderEntitlement.findUnique({ where: { userId_planId: { userId: row.userId, planId: row.planId } } });
    end = e && (e.status === "ACTIVE" || e.status === "EXPIRED") ? e.periodEnd : null;
  }
  return end?.getTime() === row.endsAt.getTime();
}

/** Gives one more period (inside the renewal transaction). */
async function extend(tx: Prisma.TransactionClient, row: WalletRenewal, endsAt: Date, charged: number, transactionId: string | null) {
  const { userId, planId } = row;
  if (row.kind === "MEMBERSHIP") {
    const m = await tx.membership.findFirstOrThrow({ where: { userId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } });
    await tx.membership.update({ where: { id: m.id }, data: { status: "ACTIVE", endDate: endsAt, isTrial: false, creditsPaid: m.creditsPaid + charged, paidTransactionId: transactionId ?? m.paidTransactionId } });
  } else if (row.kind === "STORE") {
    await tx.merchantProfile.update({ where: { userId }, data: { planEndsAt: endsAt } });
  } else if (row.kind === "MARKETPLACE") {
    await tx.marketplaceSubscription.update({ where: { userId }, data: { endsAt } });
  } else if (row.kind === "ACCOUNTING" || row.kind === "HR") {
    await tx.platformSubscription.updateMany({ where: { userId, planId, provider: "WALLET", status: "ACTIVE", currentPeriodEnd: row.endsAt }, data: { currentPeriodEnd: endsAt } });
  } else {
    await tx.responderEntitlement.update({ where: { userId_planId: { userId, planId } }, data: { status: "ACTIVE", source: "PAID", periodEnd: endsAt } });
    await tx.responderSubscription.update({ where: { userId }, data: { status: "ACTIVE", periodEnd: endsAt, aiRepliesUsed: 0, aiPeriodStart: new Date(), aiQuotaNotice80At: null, aiQuotaNotice100At: null } });
  }
}

const tell = (userId: string, title: string, body: string, kind: string) =>
  notify({ userId, type: "SYSTEM", title, body, data: { kind } }).catch(() => undefined);

async function renewOne(row: WalletRenewal): Promise<boolean> {
  if (!(await stillTheSame(row))) {
    await prisma.walletRenewal.deleteMany({ where: { id: row.id, endsAt: row.endsAt } });
    return false;
  }
  const stop = () => prisma.walletRenewal.update({ where: { id: row.id }, data: { autoRenew: false } });
  if (row.endsAt.getTime() < Date.now() - GIVE_UP_MS) {
    await stop();
    return false;
  }
  const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { countryCode: true, isDisabled: true } });
  const plan = await prisma.servicePlan.findUnique({ where: { id: row.planId } });
  if (!user || !plan) return false;
  // today's price, so an offer that ended is not carried on
  const price = await creditsChargeFor(plan, user.countryCode);
  if (user.isDisabled || !plan.isActive || price === null || price === undefined) {
    await stop();
    await tell(row.userId, "توقف التجديد التلقائي", `باقة «${plan.name}» لم تعد متاحة للتجديد. يمكنك اختيار باقة أخرى.`, "RENEW_STOPPED");
    return false;
  }
  const endsAt = new Date(Math.max(Date.now(), row.endsAt.getTime()) + plan.durationDays * DAY_MS);
  try {
    const done = await prisma.$transaction(async (tx) => {
      // claim it first: two sweeps, or a purchase at the same moment, must not charge twice
      const claimed = await tx.walletRenewal.updateMany({ where: { id: row.id, endsAt: row.endsAt, autoRenew: true }, data: { endsAt, failedAt: null } });
      if (claimed.count === 0) return false;
      const paid = price > 0 ? await adjustBalance(tx, row.userId, -price, row.kind === "MEMBERSHIP" ? "MEMBERSHIP" : "SUBSCRIPTION", `renew:${row.kind.toLowerCase()}:${plan.id}`) : null;
      await extend(tx, row, endsAt, price, paid?.transactionId ?? null);
      return true;
    });
    if (done) await tell(row.userId, "تجدد اشتراكك", `تجدد اشتراك «${plan.name}» من محفظتك. يمكنك إيقاف التجديد في أي وقت من «اشتراكاتي».`, "RENEWED");
    return done;
  } catch (err) {
    if (!(err instanceof InsufficientBalanceError)) throw err;
    if (!row.failedAt) {
      await prisma.walletRenewal.update({ where: { id: row.id }, data: { failedAt: new Date() } });
      await tell(row.userId, "لم يتجدد اشتراكك ⚠️", `رصيدك لا يكفي لتجديد «${plan.name}». اشحن محفظتك وسيتجدد تلقائيًا.`, "RENEW_FAILED");
    }
    return false;
  }
}

/** The sweep (on the server's timer): every wallet subscription that is about to end and was not stopped. */
export async function renewDueWalletSubscriptions(): Promise<number> {
  const due = await prisma.walletRenewal.findMany({ where: { autoRenew: true, endsAt: { lte: new Date(Date.now() + AHEAD_MS) } }, orderBy: { endsAt: "asc" }, take: 200 });
  let renewed = 0;
  for (const row of due) {
    try {
      if (await renewOne(row)) renewed++;
    } catch (err) {
      console.error("Wallet renewal failed", row.id, err);
    }
  }
  return renewed;
}

/** For the "ending soon" reminders: nothing to remind about when it will renew by itself and the balance is enough. */
export async function willRenewFromWallet(userId: string, kind: RenewalKind): Promise<boolean> {
  const row = await prisma.walletRenewal.findUnique({ where: { userId_kind: { userId, kind } }, include: { plan: true, user: { select: { countryCode: true } } } });
  if (!row?.autoRenew || !(await stillTheSame(row))) return false;
  const price = await creditsChargeFor(row.plan, row.user.countryCode);
  if (price === null || price === undefined) return false;
  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  return (wallet?.balance ?? 0) >= price;
}

/** The wallet subscriptions in the shape of the account's subscription list. */
export async function walletSubscriptions(userId: string) {
  const rows = await prisma.walletRenewal.findMany({ where: { userId }, include: { plan: { select: { name: true, service: true } } }, orderBy: { createdAt: "desc" } });
  const out = [];
  for (const row of rows) {
    const over = row.endsAt.getTime() <= Date.now();
    if ((over && !row.autoRenew) || !(await stillTheSame(row))) continue;
    out.push({
      id: row.id,
      provider: "WALLET",
      status: row.failedAt ? "PAST_DUE" : "ACTIVE",
      planId: row.planId,
      plan: row.plan,
      currentPeriodEnd: row.endsAt,
      renews: row.autoRenew,
      cancelAtPeriodEnd: !row.autoRenew,
    });
  }
  return out;
}

/** The person stops the renewal; what was paid stays until its end. Returns null when it is not theirs. */
export async function stopWalletRenewal(userId: string, id: string) {
  const row = await prisma.walletRenewal.findFirst({ where: { id, userId } });
  if (!row) return null;
  await prisma.walletRenewal.update({ where: { id }, data: { autoRenew: false } });
  return { ok: true, endsAt: row.endsAt };
}
