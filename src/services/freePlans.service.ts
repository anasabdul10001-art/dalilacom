import { prisma } from "../prisma";
import { ApiError } from "../lib/apiError";
import { getSettings } from "./settings.service";
import { hasServiceGrant } from "./serviceGrant.service";

/**
 * The free plans that never end (owner 2026-12-04): an account with no paid plan still uses accounting and HR, within the
 * limits the admin sets in the settings. A paid plan lifts every limit. Nothing is deleted when a paid plan ends: the account
 * simply goes back to the free limits.
 */
const paidPlan = async (userId: string, service: "ACCOUNTING" | "HR") =>
  !!(await prisma.platformSubscription.findFirst({
    where: { userId, status: "ACTIVE", OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date() } }], plan: { service } },
    select: { id: true },
  })) || (await hasServiceGrant(userId, service)); // or the admin gave it to this account

export const hasPaidAccounting = (userId: string) => paidPlan(userId, "ACCOUNTING");
export const hasPaidHr = (userId: string) => paidPlan(userId, "HR");

const monthStart = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
};

export async function accountingAccess(userId: string) {
  if (await hasPaidAccounting(userId)) return { allowed: true, free: false, operationsPerMonth: null as number | null, invoiceScan: true, export: true };
  const free = (await getSettings()).freePlans.accounting;
  return { allowed: free.enabled, free: free.enabled, operationsPerMonth: free.operationsPerMonth, invoiceScan: free.invoiceScan, export: free.export };
}

/**
 * Operations recorded this calendar month. One sale or purchase writes several lines (the cost, the tax, the payment);
 * only its main line counts, so a sale is one operation.
 */
export const accountingOperationsThisMonth = (userId: string) =>
  prisma.accountingEntry.count({
    where: {
      userId,
      createdAt: { gte: monthStart() },
      source: { not: "PAYROLL" },
      OR: [{ sourceKey: null }, { NOT: [{ sourceKey: { endsWith: ":cost" } }, { sourceKey: { endsWith: ":tax" } }, { sourceKey: { endsWith: ":paid" } }, { sourceKey: { endsWith: ":refund" } }] }],
    },
  });

export const FREE_LIMIT_MESSAGE = "وصلت إلى حد الباقة المجانية. اختر باقة مدفوعة من صفحة الأسعار لتتابع.";

export async function hrAccessOf(userId: string) {
  if (await hasPaidHr(userId)) return { allowed: true, free: false, maxEmployees: null as number | null };
  const free = (await getSettings()).freePlans.hr;
  return { allowed: free.enabled, free: free.enabled, maxEmployees: free.maxEmployees };
}

/** A company on the free plan may have only so many employees (the ones who left do not count). */
export async function assertHrEmployeeRoom(ownerId: string, companyId: string) {
  const access = await hrAccessOf(ownerId);
  if (!access.free || access.maxEmployees === null) return;
  const count = await prisma.hrEmployee.count({ where: { companyId, employmentStatus: { not: "TERMINATED" } } });
  if (count >= access.maxEmployees) throw new ApiError(402, "FREE_LIMIT_REACHED", FREE_LIMIT_MESSAGE);
}
