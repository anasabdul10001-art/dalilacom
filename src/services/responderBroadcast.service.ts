import { prisma } from "../prisma";
import { translateText } from "../i18n";
import { detectCustomerLanguage } from "../lib/customerLanguage";
import { isDirect, replyWindowEnds } from "./responderConversation.service";
import { getSubscription, sendThroughConnection } from "./responder.service";

/**
 * One message to many customers. Only people who wrote to the owner on a direct conversation, who did not ask to stop,
 * and whom the platform still lets the owner write to: Telegram has no limit, Facebook and Instagram only within 24 hours of the
 * person's last message. WhatsApp is left out (outside that window it needs approved templates). Every message ends with how to stop.
 */
export const MAX_BROADCASTS_PER_DAY = 3;
export const MAX_RECIPIENTS = 300;
const GAP_MS = 120;

/** The line added at the end, in the language the owner wrote the message in. */
export const stopLine = (text: string) => translateText("للتوقف عن استقبال هذه الرسائل أرسل كلمة: إيقاف", detectCustomerLanguage(text) ?? "ar");

async function audience(userId: string, tag?: string | null) {
  const contacts = await prisma.responderContact.findMany({
    where: { userId, ...(tag ? { tags: { has: tag } } : {}) },
    include: { connection: { include: { channel: true } } },
    orderBy: { lastMessageAt: "desc" },
  });
  const now = Date.now();
  const reachable: typeof contacts = [];
  let skipped = 0;
  for (const c of contacts) {
    const driver = c.connection.channel.driver;
    const windowEnds = replyWindowEnds(driver, c.lastCustomerAt);
    const open = driver !== "WHATSAPP" && driver !== "WEBCHAT" && (!windowEnds || windowEnds.getTime() > now) && isDirect(c.conversationRef) && !c.optedOut && c.connection.isActive;
    if (open) reachable.push(c); else skipped++;
  }
  return { reachable, skipped };
}

/** How many would get it, without sending anything. */
export async function previewBroadcast(userId: string, tag?: string | null) {
  const { reachable, skipped } = await audience(userId, tag);
  return { recipients: Math.min(reachable.length, MAX_RECIPIENTS), skipped: skipped + Math.max(0, reachable.length - MAX_RECIPIENTS), cap: MAX_RECIPIENTS };
}

export type BroadcastError = "LIMIT" | "NOBODY" | "DISABLED";

export async function sendBroadcast(userId: string, text: string, tag?: string | null): Promise<{ error: BroadcastError } | { id: string; sent: number; failed: number; skipped: number }> {
  const sub = await getSubscription(userId);
  if (!sub.enabled) return { error: "DISABLED" };
  const today = await prisma.responderBroadcast.count({ where: { userId, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
  if (today >= MAX_BROADCASTS_PER_DAY) return { error: "LIMIT" };
  const { reachable, skipped } = await audience(userId, tag);
  if (!reachable.length) return { error: "NOBODY" };
  const targets = reachable.slice(0, MAX_RECIPIENTS);
  const full = `${text}\n\n${await stopLine(text)}`;
  let sent = 0;
  let failed = 0;
  for (const c of targets) {
    try {
      await sendThroughConnection(c.connection, full, c.conversationRef);
      sent++;
      await prisma.responderInteraction.create({
        data: { userId, connectionId: c.connectionId, conversationRef: c.conversationRef, authorName: c.authorName, message: "", reply: full, status: "SENT", byOwner: true, reason: "broadcast" },
      });
    } catch {
      failed++;
    }
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
  const row = await prisma.responderBroadcast.create({ data: { userId, text, tag: tag || null, sent, failed, skipped: skipped + (reachable.length - targets.length) } });
  return { id: row.id, sent, failed, skipped: row.skipped };
}
