import { ChannelConnection, ResponderContact, SocialChannel } from "@prisma/client";
import { prisma } from "../prisma";
import { isStopRequest } from "../lib/stopWords";
import { emitIntegrationEvent } from "./responderIntegration.service";
import { DELETED_TEXT, STORY_MENTION_TEXT, UNSUPPORTED_TEXT } from "./channels/types";
import { translateText } from "../i18n";

/**
 * The people who write to the connected accounts: taking a conversation over from the responder, what is known about
 * each person, and the texts the responder says around its answers. Direct messages only.
 */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** "Until I resume it myself". */
export const PAUSE_FOREVER = new Date("9999-12-31T00:00:00.000Z");
export const WELCOME_AFTER_SILENCE_MS = 30 * DAY;
export const AWAY_EVERY_MS = 12 * HOUR;
/** Meta lets a business write freely only this long after the person's last message. */
export const META_WINDOW_MS = DAY;

type Connection = ChannelConnection & { channel: SocialChannel };

export { isStopRequest };
export const isDirect = (conversationRef: string): boolean => !conversationRef.startsWith("comment:");
export const isPaused = (contact: { pausedUntil: Date | null } | null | undefined, now = Date.now()): boolean =>
  !!contact?.pausedUntil && contact.pausedUntil.getTime() > now;

/** When the platform stops accepting a free reply; null = no such limit on this channel. */
export function replyWindowEnds(driver: string, lastCustomerAt: Date | null): Date | null {
  if (driver !== "FACEBOOK" && driver !== "INSTAGRAM" && driver !== "WHATSAPP") return null;
  return new Date((lastCustomerAt?.getTime() ?? 0) + META_WINDOW_MS);
}


const PLACEHOLDERS = new Set([DELETED_TEXT, STORY_MENTION_TEXT, UNSUPPORTED_TEXT]);
/** A stored message as the reader sees it: only our own placeholders are translated, never what a customer wrote. */
export const messageFor = (message: string, lang: string): string => (PLACEHOLDERS.has(message) ? translateText(message, lang) : message);

/* ---------------- what the customer tells about themselves ---------------- */

const asLatinDigits = (text: string) => text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * A phone number in a message. Unasked, only something written like one counts (it starts with + or 0 and is long
 * enough), so a price or an order number is not mistaken for it; after the contact question any 7 to 15 digits do.
 */
export function findPhone(text: string, asked: boolean): string | null {
  for (const match of asLatinDigits(text.slice(0, 2000)).matchAll(/\+?\d(?:[ \-.()]{0,2}\d){6,}/g)) {
    const raw = match[0];
    const digits = raw.replace(/\D/g, "");
    if (digits.length > 15 || /^\d{4}[-.]\d{1,2}[-.]\d{1,2}$|^\d{1,2}[-.]\d{1,2}[-.]\d{4}$/.test(raw)) continue;
    if (asked || ((raw.startsWith("+") || raw.startsWith("0")) && digits.length >= 9)) return (raw.startsWith("+") ? "+" : "") + digits;
  }
  return null;
}

export function findEmail(text: string): string | null {
  return text.slice(0, 2000).match(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,4}/)?.[0] ?? null;
}

/**
 * Records that this person wrote. Fills a missing phone or email from what they wrote, never over what is there (the
 * owner may have corrected it). [previousCustomerAt] is null for someone writing for the first time.
 */
export async function noteCustomerMessage(connection: Connection, msg: { conversationRef: string; authorName: string; text: string; unsupported?: boolean }) {
  const key = { connectionId_conversationRef: { connectionId: connection.id, conversationRef: msg.conversationRef } };
  const before = await prisma.responderContact.findUnique({ where: key });
  const text = msg.unsupported ? "" : msg.text;
  // WhatsApp names the person by their number.
  const whatsappNumber = msg.conversationRef.startsWith("wa:") ? `+${msg.conversationRef.slice(3).replace(/\D/g, "")}` : null;
  const phone = before?.phone ?? whatsappNumber ?? findPhone(text, !!before?.askedAt);
  const email = before?.email ?? findEmail(text);
  const now = new Date();
  const seen = { authorName: msg.authorName, phone, email, lastCustomerAt: now, lastMessageAt: now, followUpAt: null, ...(isStopRequest(text) ? { optedOut: true } : {}) };
  const contact = await prisma.responderContact.upsert({
    where: key,
    create: { userId: connection.userId, connectionId: connection.id, conversationRef: msg.conversationRef, ...seen },
    update: seen,
  });
  // someone writing for the first time on a direct conversation: the owner's programs hear about the new customer
  if (!before && isDirect(msg.conversationRef)) emitIntegrationEvent(connection.userId, "contact.created", { name: contact.name || contact.authorName, phone: contact.phone, email: contact.email, channel: connection.channel.name });
  return { contact, previousCustomerAt: before?.lastCustomerAt ?? null };
}

/* ---------------- taking over ---------------- */

/** Silences the responder in one conversation. [hours] null = until resumed. A longer pause is never shortened. */
export async function pauseAfterOwnerWrote(contact: ResponderContact, hours: number, source: "REPLY" | "PLATFORM") {
  // the owner is in the conversation: no automatic follow-up on top of that
  if (contact.followUpAt) await prisma.responderContact.update({ where: { id: contact.id }, data: { followUpAt: null } });
  if (hours <= 0) return contact;
  const until = new Date(Date.now() + hours * HOUR);
  if (contact.pausedUntil && contact.pausedUntil >= until) return contact;
  return prisma.responderContact.update({ where: { id: contact.id }, data: { pausedUntil: until, pauseSource: source } });
}

/** The owner has dealt with what was waiting in a conversation. */
export async function settleWaiting(connectionId: string, conversationRef: string) {
  await prisma.responderInteraction.updateMany({
    where: { connectionId, conversationRef, status: { in: ["NEEDS_REVIEW", "FAILED"] } },
    data: { status: "SKIPPED", reason: "handled_by_owner" },
  });
}

// What this server just sent, so the platform's echo of it is never taken for the owner writing. Meta marks its echoes
// with the sending app; this also covers an account connected with another app's token.
const recentlySent = new Map<string, number>();
const SENT_TTL = 5 * 60 * 1000;
const sentKey = (connectionId: string, text: string) => `${connectionId}\n${text.trim()}`;

export function rememberSent(connectionId: string, text: string) {
  const now = Date.now();
  if (recentlySent.size > 5000) for (const [key, at] of recentlySent) if (now - at > SENT_TTL) recentlySent.delete(key);
  recentlySent.set(sentKey(connectionId, text), now);
}

export const wasSentHere = (connectionId: string, text: string): boolean =>
  !!text && Date.now() - (recentlySent.get(sentKey(connectionId, text)) ?? 0) < SENT_TTL;

/** The owner answered in Messenger or Instagram: keep it in the conversation and step back. */
export async function noteOwnerEcho(connection: Connection, echo: { conversationRef: string; text: string; externalId?: string }) {
  if (wasSentHere(connection.id, echo.text)) return;
  if (echo.externalId && (await prisma.responderInteraction.findFirst({ where: { connectionId: connection.id, externalId: echo.externalId }, select: { id: true } }))) return;
  const key = { connectionId_conversationRef: { connectionId: connection.id, conversationRef: echo.conversationRef } };
  const now = new Date();
  const contact = await prisma.responderContact.upsert({
    where: key,
    create: { userId: connection.userId, connectionId: connection.id, conversationRef: echo.conversationRef, authorName: connection.channel.driver === "INSTAGRAM" ? "Instagram user" : "Messenger user", lastMessageAt: now },
    update: { lastMessageAt: now },
  });
  await settleWaiting(connection.id, echo.conversationRef);
  await prisma.responderInteraction.create({
    data: { userId: connection.userId, connectionId: connection.id, conversationRef: echo.conversationRef, authorName: contact.authorName, message: "", reply: echo.text || null, status: "SENT", byOwner: true, externalId: echo.externalId },
  });
  const sub = await prisma.responderSubscription.findUnique({ where: { userId: connection.userId }, select: { pauseHours: true } });
  await pauseAfterOwnerWrote(contact, sub?.pauseHours ?? 12, "PLATFORM");
}

/* ---------------- working hours ---------------- */

export interface WorkingHours {
  days: number[]; // 0 = Sunday
  from: string; // "09:00"
  to: string; // "18:00"; earlier than [from] = past midnight, the same value = the whole day
}

export function isTimezone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Is [at] inside the hours? Anything unreadable counts as open, so a bad setting never sends an away message. */
export function isWithinHours(hours: unknown, timezone: string | null | undefined, at = new Date()): boolean {
  const h = hours as Partial<WorkingHours> | null | undefined;
  if (!h || !Array.isArray(h.days) || !h.from || !h.to) return true;
  const zone = timezone && isTimezone(timezone) ? timezone : "UTC";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = WEEKDAYS.indexOf(part("weekday"));
  const now = `${part("hour")}:${part("minute")}`;
  if (h.from === h.to) return h.days.includes(day);
  if (h.from < h.to) return h.days.includes(day) && now >= h.from && now < h.to;
  // past midnight: the early hours belong to the day the shift started
  return (h.days.includes(day) && now >= h.from) || (h.days.includes((day + 6) % 7) && now < h.to);
}
