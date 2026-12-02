import { prisma } from "../prisma";
import { openingHoursSchema, DAY_KEYS } from "./hours.service";
import { isFitnessProviderCategory } from "./fitnessProfile.service";

/** Who takes appointments on Dalilacom: an approved doctor or fitness provider. */
export type Doctor = {
  id: string; userId: string; businessName: string; address: string | null; phone: string | null; openingHours: unknown;
  user: { countryCode: string | null };
  category: { id: string; slug: string; parentId: string | null };
};

export async function findDoctor(id: string): Promise<Doctor | null> {
  const doctor = await prisma.merchantProfile.findUnique({
    where: { id },
    select: { id: true, userId: true, businessName: true, address: true, phone: true, openingHours: true, user: { select: { countryCode: true } }, category: { select: { id: true, slug: true, parentId: true } } },
  }) as Doctor | null;
  if (!doctor) return null;
  let category: { id: string; slug: string; parentId: string | null } | null = doctor.category;
  let isDoctor = false;
  while (category) {
    if (category.slug === "health-doctors") { isDoctor = true; break; }
    category = category.parentId ? await prisma.category.findUnique({ where: { id: category.parentId }, select: { id: true, slug: true, parentId: true } }) : null;
  }
  if (!isDoctor && !(await isFitnessProviderCategory(doctor.category.id))) return null;
  const approved = await prisma.merchantProfile.findUnique({ where: { id }, select: { approvalStatus: true } });
  return approved?.approvalStatus === "APPROVED" ? doctor : null;
}

export function hasOfficeHours(raw: unknown) {
  const parsed = openingHoursSchema.safeParse(raw);
  return parsed.success && DAY_KEYS.some((day) => (parsed.data[day] || []).some((range) => range.open !== range.close));
}
