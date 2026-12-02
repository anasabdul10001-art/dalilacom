import { prisma } from "../prisma";

const KEEP_DAYS = 30;

/** Chat window messages are kept 30 days (the owner's conversations list keeps what the responder recorded). */
export async function purgeOldWebchat() {
  await prisma.webchatMessage.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 24 * 3600 * 1000) } } });
}
