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
