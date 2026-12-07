import { randomInt } from "crypto";
import { prisma } from "../prisma";
import { commissionOnPayment } from "./referral.service";
import { activatePlan } from "./planActivation.service";
import { notify } from "./notification.service";
import { bankReady, getSettings, type BankAccount } from "./settings.service";

/**
 * Plans paid by bank transfer into the owner's account. Nothing here moves money: the customer transfers at their bank,
 * tells us the transfer number, and an admin who sees the money arrive approves it, which starts the plan.
 */
const DAY = 86_400_000;
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I, so a code read over the phone is not mistaken

export class BankTransferError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export type BankStatus = "AWAITING" | "SUBMITTED" | "APPROVED" | "REJECTED";

/** What a customer sees of the owner's account (only when bank transfer is switched on and filled in). */
export async function publicBankAccount(): Promise<BankAccount | null> {
  const bank = (await getSettings()).payment.bank;
  return bankReady(bank) ? bank : null;
}

function newCode() {
  let out = "DL-";
  for (let i = 0; i < 6; i++) out += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return out;
}

/** The plan's price for this person (a country price wins over the base price), as the card checkout charges it. */
export async function priceFor(planId: string, userId: string) {
  const [plan, user] = await Promise.all([
    prisma.servicePlan.findFirst({ where: { id: planId, isActive: true }, include: { prices: { where: { isActive: true } } } }),
    prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } }),
  ]);
  if (!plan) return null;
  const country = user?.countryCode ? await prisma.country.findUnique({ where: { isoCode2: user.countryCode.toUpperCase() }, select: { id: true } }) : null;
  const special = country ? plan.prices.find((p) => p.countryId === country.id) : null;
  return { plan, amountCents: special?.cashAmountCents ?? plan.priceCents, currency: (special?.currencyCode ?? plan.currency).toUpperCase(), paypalPlanId: special?.paypalPlanId || plan.paypalPlanId };
}

const view = (p: { id: string; code: string; amountCents: number; currency: string; status: string; transferNumber: string | null; payerName: string | null; receiptMime: string | null; adminNote: string | null; createdAt: Date; submittedAt: Date | null; reviewedAt: Date | null; planId: string; plan?: { name: string; service: string } }) => ({
  id: p.id, code: p.code, planId: p.planId, plan: p.plan, amountCents: p.amountCents, currency: p.currency, status: p.status,
  transferNumber: p.transferNumber, payerName: p.payerName, hasReceipt: !!p.receiptMime, adminNote: p.adminNote,
  createdAt: p.createdAt, submittedAt: p.submittedAt, reviewedAt: p.reviewedAt,
});

/** Opens (or reopens) the customer's transfer for a plan: one open request per plan, so the code they wrote stays valid. */
export async function startBankTransfer(userId: string, planId: string) {
  const bank = await publicBankAccount();
  if (!bank) throw new BankTransferError(503, "BANK_NOT_CONFIGURED", "الدفع بالتحويل البنكي غير متاح حاليًا.");
  const priced = await priceFor(planId, userId);
  if (!priced) throw new BankTransferError(404, "NOT_FOUND", "الباقة غير موجودة أو غير متاحة");
  if (priced.amountCents <= 0) throw new BankTransferError(400, "BAD_REQUEST", "هذه الباقة مجانية ولا تحتاج إلى دفع");
  const open = await prisma.bankTransferPayment.findFirst({ where: { userId, planId, status: { in: ["AWAITING", "SUBMITTED"] } }, include: { plan: { select: { name: true, service: true } } }, orderBy: { createdAt: "desc" } });
  if (open) {
    // the price may have changed since: an unsent request follows the current price
    const fresh = open.status === "AWAITING" && (open.amountCents !== priced.amountCents || open.currency !== priced.currency)
      ? await prisma.bankTransferPayment.update({ where: { id: open.id }, data: { amountCents: priced.amountCents, currency: priced.currency }, include: { plan: { select: { name: true, service: true } } } })
      : open;
    return { payment: view(fresh), bank };
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await prisma.bankTransferPayment.create({
        data: { userId, planId, code: newCode(), amountCents: priced.amountCents, currency: priced.currency },
        include: { plan: { select: { name: true, service: true } } },
      });
      return { payment: view(created), bank };
    } catch (err: any) {
      if (err?.code !== "P2002") throw err; // a code collision: try another one
    }
  }
  throw new BankTransferError(500, "INTERNAL", "تعذّر إنشاء رمز التحويل، حاول مرة أخرى");
}

/** The customer says they transferred: the transfer number (and who paid) goes to the admins for checking. */
export async function submitBankTransfer(userId: string, id: string, input: { transferNumber: string; payerName?: string }) {
  const payment = await prisma.bankTransferPayment.findFirst({ where: { id, userId } });
  if (!payment) throw new BankTransferError(404, "NOT_FOUND", "طلب التحويل غير موجود");
  if (payment.status !== "AWAITING" && payment.status !== "SUBMITTED") throw new BankTransferError(409, "CONFLICT", "تمت مراجعة هذا الطلب من قبل");
  const updated = await prisma.bankTransferPayment.update({
    where: { id },
    data: { transferNumber: input.transferNumber, payerName: input.payerName || null, status: "SUBMITTED", submittedAt: payment.submittedAt ?? new Date() },
    include: { plan: { select: { name: true, service: true } } },
  });
  if (payment.status === "AWAITING") {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", isDisabled: false }, select: { id: true } });
    await Promise.all(admins.map((a) => notify({ userId: a.id, type: "SYSTEM", title: "تحويل بنكي بانتظار المراجعة", body: `${updated.code} · ${(updated.amountCents / 100).toFixed(2)} ${updated.currency}`, data: { bankTransferId: id } }).catch(() => null)));
  }
  return view(updated);
}

export async function attachReceipt(userId: string, id: string, mime: string, bytes: Buffer) {
  const payment = await prisma.bankTransferPayment.findFirst({ where: { id, userId }, select: { status: true } });
  if (!payment) throw new BankTransferError(404, "NOT_FOUND", "طلب التحويل غير موجود");
  if (payment.status !== "AWAITING" && payment.status !== "SUBMITTED") throw new BankTransferError(409, "CONFLICT", "تمت مراجعة هذا الطلب من قبل");
  await prisma.bankTransferPayment.update({ where: { id }, data: { receiptMime: mime, receipt: bytes } });
}

export async function myBankTransfers(userId: string) {
  const list = await prisma.bankTransferPayment.findMany({ where: { userId }, include: { plan: { select: { name: true, service: true } } }, orderBy: { createdAt: "desc" }, take: 20 });
  return list.map(view);
}

/* ---------------- admin ---------------- */

export async function adminBankTransfers(status?: BankStatus) {
  const list = await prisma.bankTransferPayment.findMany({
    where: status ? { status } : { status: { not: "AWAITING" } },
    include: { plan: { select: { name: true, service: true } }, user: { select: { fullName: true, email: true, phone: true } } },
    orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  return list.map((p) => ({ ...view(p), user: p.user }));
}

export async function bankReceipt(id: string) {
  return prisma.bankTransferPayment.findUnique({ where: { id }, select: { receipt: true, receiptMime: true } });
}

/** The money arrived: the plan starts (after any time left on the same plan), once, however often the button is pressed. */
export async function approveBankTransfer(id: string, note?: string) {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.bankTransferPayment.findUnique({ where: { id }, include: { plan: true } });
    if (!payment) throw new BankTransferError(404, "NOT_FOUND", "طلب التحويل غير موجود");
    const claimed = await tx.bankTransferPayment.updateMany({ where: { id, status: { in: ["AWAITING", "SUBMITTED"] } }, data: { status: "APPROVED", reviewedAt: new Date(), adminNote: note || null } });
    if (claimed.count === 0) throw new BankTransferError(409, "CONFLICT", "عولج الطلب من قبل");
    const running = await tx.platformSubscription.findFirst({ where: { userId: payment.userId, planId: payment.planId, status: "ACTIVE", currentPeriodEnd: { gt: new Date() } }, orderBy: { currentPeriodEnd: "desc" } });
    const from = running?.currentPeriodEnd ?? new Date();
    const endsAt = new Date(from.getTime() + payment.plan.durationDays * DAY);
    const sub = await tx.platformSubscription.create({ data: { userId: payment.userId, planId: payment.planId, provider: "BANK", status: "ACTIVE", amountCents: payment.amountCents, currency: payment.currency, currentPeriodEnd: endsAt } });
    await tx.bankTransferPayment.update({ where: { id }, data: { subscriptionId: sub.id } });
    await activatePlan(tx, payment.userId, payment.planId, payment.plan.service, endsAt);
    await commissionOnPayment(tx, { userId: payment.userId, plan: payment.plan, amountCents: payment.amountCents, currency: payment.currency, payment: `bank:${payment.id}` });
    return { userId: payment.userId, planName: payment.plan.name, endsAt };
  });
  await notify({ userId: result.userId, type: "SYSTEM", title: "تم تأكيد تحويلك البنكي", body: `بدأت باقة ${result.planName} وتنتهي في ${result.endsAt.toISOString().slice(0, 10)}`, data: { bankTransferId: id } }).catch(() => null);
  return { id, status: "APPROVED", endsAt: result.endsAt };
}

export async function rejectBankTransfer(id: string, note: string) {
  const payment = await prisma.bankTransferPayment.findUnique({ where: { id }, select: { userId: true, code: true } });
  if (!payment) throw new BankTransferError(404, "NOT_FOUND", "طلب التحويل غير موجود");
  const claimed = await prisma.bankTransferPayment.updateMany({ where: { id, status: { in: ["AWAITING", "SUBMITTED"] } }, data: { status: "REJECTED", reviewedAt: new Date(), adminNote: note } });
  if (claimed.count === 0) throw new BankTransferError(409, "CONFLICT", "عولج الطلب من قبل");
  await notify({ userId: payment.userId, type: "SYSTEM", title: "لم يُقبل تحويلك البنكي", body: `${payment.code}: ${note}`, data: { bankTransferId: id } }).catch(() => null);
  return { id, status: "REJECTED" };
}
