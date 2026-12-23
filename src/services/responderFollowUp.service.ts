import type { ResponderSubscription } from "@prisma/client";
import { prisma } from "../prisma";
import { translateText } from "../i18n";
import { detectCustomerLanguage } from "../lib/customerLanguage";
import { isPaused, isWithinHours, replyWindowEnds } from "./responderConversation.service";
import { getSubscription, sendThroughConnection } from "./responder.service";
import { responderAccess } from "./responderPlan.service";
import { DELETED_TEXT } from "./channels/types";

/**
 * A follow-up: a customer who got an answer and then went quiet hears from the responder once, after the hours the owner chose.
 * Direct messages only. On Facebook and Instagram it must go out inside the platform's 24 hours after the customer's last
 * message, so a follow-up that cannot is dropped, never sent late. It is due at the moment the answer is sent: a timer in this
 * process sends it on time, and the periodic sweep (also at start-up) catches the ones a restart lost.
 */
const HOUR = 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const DEFAULT_TEXT = "هل ما زلت بحاجة إلى مساعدة؟ يسعدنا الرد على أي سؤال.";

/** Called after an answer went to a direct message. */
export async function scheduleFollowUp(sub: ResponderSubscription, contactId: string) {
  if (!sub.followUpEnabled) return;
  const dueIn = Math.min(23, Math.max(1, sub.followUpHours)) * HOUR;
  await prisma.responderContact.update({ where: { id: contactId }, data: { followUpAt: new Date(Date.now() + dueIn) } });
  setTimeout(() => { sendFollowUp(contactId).catch((err) => console.warn("Follow-up failed:", err instanceof Error ? err.message : err)); }, dueIn + 1000).unref();
}

/** The text to send: the owner's own, or a standard question in the language the customer last wrote in. */
async function followUpText(sub: ResponderSubscription, contact: { connectionId: string; conversationRef: string; authorName: string; name: string | null }) {
  const own = sub.followUpMessage?.trim();
  if (own) return own.replaceAll("{name}", contact.name || contact.authorName);
  const last = await prisma.responderInteraction.findFirst({
    where: { connectionId: contact.connectionId, conversationRef: contact.conversationRef, byOwner: false, message: { notIn: ["", DELETED_TEXT] } },
    orderBy: { createdAt: "desc" },
    select: { message: true },
  });
  return translateText(DEFAULT_TEXT, (last && detectCustomerLanguage(last.message)) || "ar");
}

/** Sends the follow-up of one contact if it is due and still wanted. Returns what happened (for the tests and the log). */
export async function sendFollowUp(contactId: string, now = new Date()): Promise<"sent" | "not_due" | "dropped" | "later" | "failed"> {
  // claimed first: the timer and the sweep may both come for the same one
  const claim = await prisma.responderContact.updateMany({ where: { id: contactId, followUpAt: { not: null, lte: now } }, data: { followUpAt: null } });
  if (!claim.count) return "not_due";
  const contact = await prisma.responderContact.findUnique({ where: { id: contactId }, include: { connection: { include: { channel: true } } } });
  if (!contact || contact.optedOut || isPaused(contact, now.getTime()) || !contact.connection.isActive) return "dropped";
  const sub = await getSubscription(contact.userId);
  if (!sub.enabled || !sub.followUpEnabled) return "dropped";
  const access = await responderAccess(contact.userId);
  if (!access.allowed || !access.limits.followUps) return "dropped";
  if (contact.connection.channel.driver === "WEBCHAT") return "dropped"; // the visitor may have left; a message waiting for their return is not a follow-up
  const windowEnds = replyWindowEnds(contact.connection.channel.driver, contact.lastCustomerAt);
  if (windowEnds && windowEnds.getTime() <= now.getTime()) return "dropped";
  // not in the middle of the night of the shop: try again later, if the platform still lets us
  if (!isWithinHours(sub.workingHours, sub.timezone, now)) {
    if (windowEnds && windowEnds.getTime() <= now.getTime() + RETRY_MS) return "dropped";
    await prisma.responderContact.update({ where: { id: contact.id }, data: { followUpAt: new Date(now.getTime() + RETRY_MS) } });
    return "later";
  }
  const text = await followUpText(sub, contact);
  try {
    await sendThroughConnection(contact.connection, text, contact.conversationRef);
  } catch (err) {
    await prisma.responderInteraction.create({
      data: { userId: contact.userId, connectionId: contact.connectionId, conversationRef: contact.conversationRef, authorName: contact.authorName, message: "", reply: text, status: "FAILED", reason: err instanceof Error ? err.message : "send_failed" },
    });
    return "failed";
  }
  await prisma.responderInteraction.create({
    data: { userId: contact.userId, connectionId: contact.connectionId, conversationRef: contact.conversationRef, authorName: contact.authorName, message: "", reply: text, status: "SENT", reason: "follow_up" },
  });
  await prisma.responderContact.update({ where: { id: contact.id }, data: { lastMessageAt: new Date() } });
  return "sent";
}

/** The periodic sweep (and start-up): every follow-up whose time has come. */
export async function sendDueFollowUps(now = new Date()) {
  const due = await prisma.responderContact.findMany({ where: { followUpAt: { not: null, lte: now } }, select: { id: true }, take: 200 });
  let sent = 0;
  for (const row of due) if ((await sendFollowUp(row.id, now).catch(() => "failed")) === "sent") sent++;
  return { due: due.length, sent };
}
