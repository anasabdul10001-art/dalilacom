import { prisma } from "../prisma";
import { isRestrictedWhatsappNumber, RESTRICTED_WHATSAPP_COUNTRIES } from "../services/channels/whatsapp.driver";

/**
 * Where Meta does not offer the WhatsApp Business Platform the channel is not offered either: it is left out of the
 * channel list (website and app alike) and cannot be connected. The account's country decides; an account without one is
 * judged by its international phone numbers. A local number says nothing, and connecting still checks the number itself.
 *
 * A number already connected keeps working: the account's country also follows the city the person is browsing, so it
 * must not silence a shop whose number Meta accepts.
 */
export async function whatsappBlockedFor(userId: string): Promise<boolean> {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { countryCode: true, phone: true, merchantProfile: { select: { phone: true, whatsapp: true } } },
  });
  if (!account) return false;
  if (account.countryCode) return RESTRICTED_WHATSAPP_COUNTRIES.includes(account.countryCode.toUpperCase());
  return [account.phone, account.merchantProfile?.phone, account.merchantProfile?.whatsapp].some((number) => {
    const clean = number?.trim() ?? "";
    return (clean.startsWith("+") || clean.startsWith("00")) && isRestrictedWhatsappNumber(clean);
  });
}
