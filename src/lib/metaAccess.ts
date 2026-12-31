import { prisma } from "../prisma";
import { getSettings } from "../services/settings.service";

/**
 * Whether this account is asked for the Instagram permissions: an admin always, the accounts the admin listed for Meta's
 * App Review, and everyone once `instagramForAll` is switched on (after Meta approves them).
 */
export async function instagramOpenFor(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  const { instagramForAll, instagramEmails } = (await getSettings()).metaReview;
  return instagramForAll || (!!user.email && instagramEmails.includes(user.email.toLowerCase()));
}

/**
 * Facebook/Instagram linking is open to everyone only once Meta approves the app (App Review). Until then Meta delivers
 * nothing for pages of users who hold no role on the app, so a merchant would pay for a channel that stays silent.
 * Admins can still link (they hold a role on the Meta app), and META_PUBLIC_ACCESS=true opens it to all after approval.
 */
export const metaOpenFor = (role: string | undefined): boolean => process.env.META_PUBLIC_ACCESS === "true" || role === "ADMIN";

export const isMetaDriver = (driver: string): boolean => driver === "FACEBOOK" || driver === "INSTAGRAM" || driver === "WHATSAPP";

/** For WhatsApp, which promises no date: it also depends on the country of the business (see whatsapp.driver.ts). */
export const META_WHATSAPP_NOT_OPEN_MESSAGE = "الربط بحسابات ميتا يحتاج إلى موافقتهم — غير متاح بعد.";
export const META_NOT_OPEN_MESSAGE = "سيتوفر ربط فيسبوك وإنستغرام بعد أن توافق Meta على التطبيق — يمكنك استخدام تيليغرام في الوقت الحالي";
