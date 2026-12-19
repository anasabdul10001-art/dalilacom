import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { youtubeRelease } from "./youtubeOAuth.service";

/**
 * Deletes a person's data while keeping what the books need. Everything personal goes (profile, photo, contact details,
 * saved addresses, location, devices, notifications, sign-in links, the responder's rules, connections and conversations);
 * the account itself stays only as an anonymous, disabled row so orders, invoices, memberships and wallet records that other
 * people's accounts depend on keep making sense. A shop is taken off the map.
 */
export async function anonymizeAccount(userId: string): Promise<void> {
  const releaseYoutube = await youtubeRelease(userId);
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) return;

    await tx.cartItem.deleteMany({ where: { cart: { userId } } });
    // Medical information is removed when either the patient or doctor deletes their account.
    await tx.doctorPatientConnection.deleteMany({ where: { OR: [{ patientUserId: userId }, { doctor: { userId } }] } });
    await tx.doctorAppointment.deleteMany({ where: { OR: [{ patientUserId: userId }, { doctor: { userId } }] } });
    await tx.responderInteraction.deleteMany({ where: { userId } });
    await tx.responderRule.deleteMany({ where: { userId } });
    await tx.responderFlow.deleteMany({ where: { userId } }); // its runs go with it
    await tx.responderBroadcast.deleteMany({ where: { userId } });
    await tx.responderKnowledge.deleteMany({ where: { userId } });
    await tx.responderIntegration.deleteMany({ where: { userId } });
    await tx.channelConnection.deleteMany({ where: { userId } });
    await tx.responderSubscription.deleteMany({ where: { userId } });
    await tx.address.deleteMany({ where: { userId } });
    await Promise.all([
      tx.userAvatar.deleteMany({ where: { userId } }),
      tx.deviceToken.deleteMany({ where: { userId } }),
      tx.socialIdentity.deleteMany({ where: { userId } }),
      tx.loginTicket.deleteMany({ where: { userId } }),
      tx.notification.deleteMany({ where: { userId } }),
      tx.notificationPreference.deleteMany({ where: { userId } }),
      tx.favoriteMerchant.deleteMany({ where: { userId } }),
      tx.metaOAuthSession.deleteMany({ where: { userId } }),
      tx.emailVerificationToken.deleteMany({ where: { userId } }),
      tx.passwordResetToken.deleteMany({ where: { userId } }),
      tx.emailChangeToken.deleteMany({ where: { userId } }),
    ]);
    await tx.merchantProfile.updateMany({
      where: { userId },
      data: { approvalStatus: "REJECTED", rejectionReason: "account deleted", address: null, phone: null, whatsapp: null, socialLinks: Prisma.DbNull, latitude: null, longitude: null },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.invalid`,
        fullName: "حساب محذوف",
        phone: null,
        bio: null,
        passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
        isDisabled: true,
        isEmailVerified: false,
        tokenVersion: { increment: 1 },
        countryCode: null,
        cityId: null,
        vatNumber: null,
        lastLatitude: null,
        lastLongitude: null,
        locationUpdatedAt: null,
        avatarUpdatedAt: null,
      },
    });
  });
  releaseYoutube();
}

/**
 * The admin's "delete for good": the account and everything of its own are removed. When invoices, orders, wallet records
 * or a shop with products still hang on it, the books need the row, so it is anonymised instead (see above).
 * Returns what happened.
 */
export async function eraseAccount(userId: string): Promise<"deleted" | "anonymized"> {
  const releaseYoutube = await youtubeRelease(userId);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.cartItem.deleteMany({ where: { cart: { userId } } });
      await tx.cart.deleteMany({ where: { userId } });
      await tx.doctorPatientConnection.deleteMany({ where: { OR: [{ patientUserId: userId }, { doctor: { userId } }] } });
      await tx.doctorAppointment.deleteMany({ where: { OR: [{ patientUserId: userId }, { doctor: { userId } }] } });
      await tx.responderInteraction.deleteMany({ where: { userId } });
      await tx.responderRule.deleteMany({ where: { userId } });
      await tx.responderFlow.deleteMany({ where: { userId } }); // its runs go with it
      await tx.responderBroadcast.deleteMany({ where: { userId } });
      await tx.responderKnowledge.deleteMany({ where: { userId } });
      await tx.responderIntegration.deleteMany({ where: { userId } });
      await tx.channelConnection.deleteMany({ where: { userId } });
      await tx.responderSubscription.deleteMany({ where: { userId } });
      await tx.address.deleteMany({ where: { userId } });
      await tx.userAvatar.deleteMany({ where: { userId } });
      await tx.landmarkClaim.deleteMany({ where: { userId } });
      await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.socialIdentity.deleteMany({ where: { userId } });
      await tx.loginTicket.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.favoriteMerchant.deleteMany({ where: { userId } });
      await tx.metaOAuthSession.deleteMany({ where: { userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.emailChangeToken.deleteMany({ where: { userId } });
      await tx.securityEvent.deleteMany({ where: { userId } });
      await tx.businessMember.deleteMany({ where: { userId } });
      await tx.wallet.deleteMany({ where: { userId } });
      await tx.merchantProfile.deleteMany({ where: { userId } }); // refused by the database when the shop has products, orders or discounts
      await tx.user.delete({ where: { id: userId } });
    });
    releaseYoutube();
    return "deleted";
  } catch {
    await anonymizeAccount(userId);
    return "anonymized";
  }
}

/** Removes only the link between a Facebook account and a Dalilacom account (what Facebook's "remove app" asks for). */
export async function unlinkFacebook(providerUserId: string): Promise<number> {
  const removed = await prisma.socialIdentity.deleteMany({ where: { provider: "FACEBOOK", providerUserId } });
  return removed.count;
}
