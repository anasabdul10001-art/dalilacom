import { rememberWalletRenewal, willRenewFromWallet } from "./walletRenewal.service";
import { ChannelConnection, ResponderStatus, ResponderSubscription, Role, ServiceKind, SocialChannel } from "@prisma/client";
import { prisma } from "../prisma";
import { decryptJson } from "./crypto.service";
import { drivers } from "./channels";
import { DELETED_TEXT, IncomingMessage } from "./channels/types";
import { aiAvailable, generateResponderReply, type AiCallUsage } from "./ai.service";
import { adjustBalance } from "./wallet.service";
import { getSettings } from "./settings.service";
import { notify } from "./notification.service";
import { normalizeText } from "./category.service";
import { creditsChargeFor } from "./plan.service";
import { detectCustomerLanguage } from "../lib/customerLanguage";
import { translateText } from "../i18n";
import { storeFactsFor } from "./responderStoreFacts.service";
import { linkOfferFor } from "./responderLinks.service";
import { scheduleFollowUp } from "./responderFollowUp.service";
import { advanceFlow } from "./responderFlow.service";
import { activeEntitlements, monthStart, privateRepliesThisMonth, responderAccess } from "./responderPlan.service";
import { routeToTeam } from "./responderTeam.service";
import { emitIntegrationEvent } from "./responderIntegration.service";
import { understandMedia } from "./responderMedia.service";
import { knowledgeFor } from "./responderKnowledge.service";
import { keywordMatches, deservesGeneralReply, claimsPrivateMessage, GENERAL_REPLY_PUBLIC_ONLY } from "../lib/generalReply";
import { AWAY_EVERY_MS, isDirect, isStopRequest, isPaused, isWithinHours, noteCustomerMessage, rememberSent, WELCOME_AFTER_SILENCE_MS } from "./responderConversation.service";

const DAY = 24 * 60 * 60 * 1000;
export const RESPONDER_LEGACY_PLAN_ID = "00000000-0000-4000-8000-000000000001";
export const RESPONDER_SERVICES: ServiceKind[] = ["RESPONDER_BASIC", "RESPONDER_CUSTOMER", "RESPONDER_MERCHANT"];
export const RESPONDER_PLAN_SERVICE: ServiceKind = "RESPONDER_BASIC";

export function isRunning(status: ResponderStatus) {
  return status === "TRIAL" || status === "ACTIVE";
}

/** Mark expired plan periods and return the account's currently valid responder plans. */
export const getActiveResponderEntitlements = activeEntitlements;

/** How many connections of one kind the account's plans answer on. Null = no limit (or no active plan: nothing is answered then anyway). */
export function connectionLimit(entitlements: { plan: { maxConnections: number | null } }[]): number | null {
  if (!entitlements.length || entitlements.some((e) => e.plan.maxConnections === null)) return null;
  return Math.max(...entitlements.map((e) => e.plan.maxConnections!));
}

/** The oldest connections of each kind are the ones a limited plan keeps answering on. */
async function withinConnectionLimit(connection: ConnectionWithChannel, limit: number | null): Promise<boolean> {
  if (limit === null) return true;
  const first = await prisma.channelConnection.findMany({
    where: { userId: connection.userId, isActive: true, channel: { driver: connection.channel.driver } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true },
  });
  return first.some((c) => c.id === connection.id);
}

/** Grant one plan permanently without charging: no end date, never expires. Only the admin grant action calls this. */
export async function grantPermanentResponderEntitlement(userId: string, planId: string) {
  return prisma.responderEntitlement.upsert({
    where: { userId_planId: { userId, planId } },
    create: { userId, planId, status: "ACTIVE", source: "ADMIN_PERMANENT", periodEnd: null },
    update: { status: "ACTIVE", source: "ADMIN_PERMANENT", trialEndsAt: null, periodEnd: null },
  });
}

/** Extend one plan without charging. Only the super-admin grant action calls this helper. */
export async function grantResponderEntitlement(userId: string, planId: string, days: number) {
  const existing = await prisma.responderEntitlement.findUnique({ where: { userId_planId: { userId, planId } } });
  const now = Date.now();
  const currentEnd = existing?.status === "ACTIVE" ? existing.periodEnd?.getTime() ?? now : existing?.status === "TRIAL" ? existing.trialEndsAt?.getTime() ?? now : now;
  const periodEnd = new Date(Math.max(now, currentEnd) + days * DAY);
  return prisma.responderEntitlement.upsert({
    where: { userId_planId: { userId, planId } },
    create: { userId, planId, status: "ACTIVE", source: "GRANT", periodEnd },
    update: { status: "ACTIVE", source: "GRANT", trialEndsAt: null, periodEnd },
  });
}

export class ResponderTrialUnavailableError extends Error {}
export class ResponderPlanNotFoundError extends Error {}
export class ResponderPlanPriceUnsetError extends Error {}

/** Starts one plan's trial once per account. An expired entitlement also counts as the trial having been used. */
export async function startResponderTrial(userId: string, planId: string) {
  const plan = await prisma.servicePlan.findUnique({ where: { id: planId } });
  if (!plan || plan.service !== RESPONDER_PLAN_SERVICE || !plan.isActive) throw new ResponderPlanNotFoundError();
  if (plan.trialDays <= 0) throw new ResponderTrialUnavailableError();
  const previous = await prisma.responderEntitlement.findUnique({ where: { userId_planId: { userId, planId } }, select: { id: true } });
  if (previous) throw new ResponderTrialUnavailableError();
  const trialEndsAt = new Date(Date.now() + plan.trialDays * DAY);
  return prisma.responderEntitlement.create({ data: { userId, planId, status: "TRIAL", source: "TRIAL", trialEndsAt } });
}

/** Charges the selected unified catalogue plan and extends its own entitlement period. */
export async function purchaseResponderPlan(userId: string, planId: string, countryCode: string | null, offerId?: string) {
  const plan = await prisma.servicePlan.findUnique({ where: { id: planId } });
  if (!plan || plan.service !== RESPONDER_PLAN_SERVICE || !plan.isActive || plan.priceCents !== 200 || plan.durationDays !== 30) throw new ResponderPlanNotFoundError(); // the one $2/month open plan
  const now = new Date();
  const offer = offerId ? await prisma.planOffer.findFirst({ where: { id: offerId, planId, isActive: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] } }) : null;
  if (offerId && !offer) throw new ResponderPlanNotFoundError();
  const onePeriodPrice = await creditsChargeFor(plan, countryCode);
  if (onePeriodPrice === null) throw new ResponderPlanPriceUnsetError();
  const paidPeriods = offer?.paidPeriods ?? 1;
  const price = onePeriodPrice * paidPeriods;
  const durationDays = plan.durationDays * paidPeriods + (offer?.bonusDays ?? 0);
  return prisma.$transaction(async (tx) => {
    if (price > 0) await adjustBalance(tx, userId, -price, "SUBSCRIPTION", `auto-responder:${plan.id}:months=${paidPeriods}`);
    const now = Date.now();
    const previous = await tx.responderEntitlement.findUnique({ where: { userId_planId: { userId, planId } } });
    const currentEnd = previous?.status === "ACTIVE" ? previous.periodEnd?.getTime() ?? now : now;
    const periodEnd = new Date(Math.max(now, currentEnd) + durationDays * DAY);
    const entitlement = await tx.responderEntitlement.upsert({
      where: { userId_planId: { userId, planId } },
      create: { userId, planId, status: "ACTIVE", source: "PAID", periodEnd },
      update: { status: "ACTIVE", source: "PAID", trialEndsAt: null, periodEnd },
    });
    const current = await tx.responderSubscription.upsert({ where: { userId }, update: {}, create: { userId } });
    await tx.responderSubscription.update({
      where: { userId },
      data: {
        status: "ACTIVE",
        periodEnd,
        aiRepliesUsed: 0,
        aiPeriodStart: new Date(now),
        aiQuotaNotice80At: null,
        aiQuotaNotice100At: null,
      },
    });
    await rememberWalletRenewal(tx, userId, "RESPONDER", planId, periodEnd, price);
    return { kind: "PAID" as const, entitlement, charged: price, paidPeriods, bonusDays: offer?.bonusDays ?? 0, previousStatus: current.status };
  });
}

/** Expiry is evaluated at the moment of use (no cron): an out-of-date TRIAL/ACTIVE row flips to EXPIRED here. */
export async function getSubscription(userId: string): Promise<ResponderSubscription> {
  let sub = await prisma.responderSubscription.upsert({ where: { userId }, update: {}, create: { userId } });
  // A permanent administrative grant has no end date: the subscription stays ACTIVE and never flips to EXPIRED.
  const permanent = await prisma.responderEntitlement.findFirst({
    where: { userId, status: "ACTIVE", source: "ADMIN_PERMANENT" },
    select: { id: true },
  });
  if (permanent) {
    if (sub.status !== "ACTIVE" || sub.periodEnd !== null) {
      sub = await prisma.responderSubscription.update({
        where: { userId },
        data: { status: "ACTIVE", periodEnd: null, expiryNoticeFor: null }, // the owner's own on/off switch is left alone
      });
    }
    return sub;
  }
  const now = Date.now();
  const expired =
    (sub.status === "TRIAL" && (!sub.trialEndsAt || sub.trialEndsAt.getTime() < now)) ||
    (sub.status === "ACTIVE" && (!sub.periodEnd || sub.periodEnd.getTime() < now));
  if (expired) {
    const was = sub.status;
    sub = await prisma.responderSubscription.update({ where: { userId }, data: { status: "EXPIRED" } });
    await prisma.responderEntitlement.updateMany({
      where: { userId, planId: RESPONDER_LEGACY_PLAN_ID, status: was === "TRIAL" ? "TRIAL" : "ACTIVE" },
      data: { status: "EXPIRED" },
    });
    // the flip happens once, so the notice does too
    await tell(userId, was === "TRIAL" ? "انتهت تجربة المجيب الآلي" : "انتهى اشتراك المجيب الآلي", "توقّف الرد التلقائي على زبائنك. فعّل الاشتراك أو جدّده ليعود إلى العمل.", { reason: "expired" });
  } else if (sub.status === "EXPIRED") {
    await prisma.responderEntitlement.updateMany({
      where: { userId, planId: RESPONDER_LEGACY_PLAN_ID, status: { in: ["TRIAL", "ACTIVE"] } },
      data: { status: "EXPIRED" },
    });
  }
  return sub;
}

/** A notification to the owner of the responder (inbox + push, never an email), tagged so the app opens the responder. */
async function tell(userId: string, title: string, body: string, data: Record<string, string> = {}) {
  await notify({ userId, type: "SYSTEM", title, body, data: { kind: "RESPONDER", ...data }, email: false });
}

const NOTICE_DAYS = { TRIAL: 2, ACTIVE: 3 } as const;

/** Called whenever the owner looks at the service: warns once per ending when the trial or the paid period is about to end. */
export async function maybeNotifyEnding(sub: ResponderSubscription): Promise<void> {
  if (sub.status !== "TRIAL" && sub.status !== "ACTIVE") return;
  const end = sub.status === "TRIAL" ? sub.trialEndsAt : sub.periodEnd;
  if (!end) return;
  const daysLeft = Math.ceil((end.getTime() - Date.now()) / DAY);
  if (daysLeft > NOTICE_DAYS[sub.status] || daysLeft < 0) return;
  if (sub.expiryNoticeFor && sub.expiryNoticeFor.getTime() === end.getTime()) return;
  if (sub.status === "ACTIVE" && (await willRenewFromWallet(sub.userId, "RESPONDER"))) return;
  await prisma.responderSubscription.update({ where: { userId: sub.userId }, data: { expiryNoticeFor: end } });
  await tell(
    sub.userId,
    sub.status === "TRIAL" ? "تجربة المجيب الآلي تنتهي قريبًا" : "اشتراك المجيب الآلي ينتهي قريبًا",
    sub.status === "TRIAL"
      ? daysLeft === 1 ? `تبقّى ${daysLeft} يوم. فعّل الاشتراك ليستمر الرد على زبائنك.` : `تبقّى ${daysLeft} أيام. فعّل الاشتراك ليستمر الرد على زبائنك.`
      : daysLeft === 1 ? `تبقّى ${daysLeft} يوم. جدّد الاشتراك ليستمر الرد على زبائنك.` : `تبقّى ${daysLeft} أيام. جدّد الاشتراك ليستمر الرد على زبائنك.`,
    { reason: "ending" },
  );
}

export type ActivationResult =
  | { kind: "TRIAL_STARTED"; sub: ResponderSubscription }
  | { kind: "PAID"; sub: ResponderSubscription; charged: number };

export class AlreadyRunningError extends Error {}

/** Starts the one-time free trial if it's still available, otherwise charges the wallet for a period. */
export async function activate(userId: string, role: Role): Promise<ActivationResult> {
  const settings = await getSettings();
  const sub = await getSubscription(userId);
  if (isRunning(sub.status)) throw new AlreadyRunningError();

  if (!sub.trialUsed && settings.responder.trialDays > 0) {
    const trialEndsAt = new Date(Date.now() + settings.responder.trialDays * DAY);
    const updated = await prisma.responderSubscription.update({
      where: { userId },
      data: { status: "TRIAL", trialUsed: true, trialEndsAt },
    });
    await prisma.responderEntitlement.upsert({
      where: { userId_planId: { userId, planId: RESPONDER_LEGACY_PLAN_ID } },
      create: { userId, planId: RESPONDER_LEGACY_PLAN_ID, status: "TRIAL", source: "TRIAL", trialEndsAt },
      update: { status: "TRIAL", source: "TRIAL", trialEndsAt, periodEnd: null },
    });
    return { kind: "TRIAL_STARTED", sub: updated };
  }
  return pay(userId, role);
}

/** Charges the wallet and extends the paid period. Throws InsufficientBalanceError when the balance is short. */
export async function pay(userId: string, role: Role): Promise<ActivationResult> {
  const settings = await getSettings();
  const price = role === "MERCHANT" ? settings.responder.priceMerchant : settings.responder.priceCustomer;
  return prisma.$transaction(async (tx) => {
    if (price > 0) await adjustBalance(tx, userId, -price, "SUBSCRIPTION", "auto-responder");
    const current = await tx.responderSubscription.upsert({ where: { userId }, update: {}, create: { userId } });
    const now = Date.now();
    const base =
      current.status === "ACTIVE" && current.periodEnd && current.periodEnd.getTime() > now ? current.periodEnd.getTime() : now;
    const sub = await tx.responderSubscription.update({
      where: { userId },
      data: {
        status: "ACTIVE",
        periodEnd: new Date(base + settings.responder.periodDays * DAY),
        aiRepliesUsed: 0,
        aiPeriodStart: new Date(now),
        aiQuotaNotice80At: null,
        aiQuotaNotice100At: null,
      },
    });
    await tx.responderEntitlement.upsert({
      where: { userId_planId: { userId, planId: RESPONDER_LEGACY_PLAN_ID } },
      create: { userId, planId: RESPONDER_LEGACY_PLAN_ID, status: "ACTIVE", source: "PAID", periodEnd: sub.periodEnd },
      update: { status: "ACTIVE", source: "PAID", trialEndsAt: null, periodEnd: sub.periodEnd },
    });
    return { kind: "PAID" as const, sub, charged: price };
  });
}

/** Sent when the AI cannot (or may not) settle a complaint: the customer is never left unanswered. */
const COMPLAINT_HOLDING_REPLY = "نعتذر منك على هذا الإزعاج 🙏 وصلت رسالتك إلى فريقنا، وسيتواصل معك أحد أعضاء الفريق قريبًا.";

const COMPLAINT_WORDS = [
  "شكوى", "شكوي", "سيء", "سيئ", "سيئة", "مشكلة", "مشاكل", "زفت", "نصب", "احتيال", "استرجاع", "ظلم", "ما عجبني", "ماعجبني", "ما وصل", "ماوصل", "تأخر", "تأخير", "خدمة سيئة", "غالي كتير", // i18n-words
  "complaint", "complain", "terrible", "worst", "refund", "scam", "broken", "not working", "disappointed", "bad service",
  "beschwerde", "schlecht", "kaputt", "rückerstattung", "betrug", "nicht angekommen",
  "жалоба", "ужасно", "мошенник", "обман", "верните деньги", "возврат денег", "не работает", "сломан", "не пришел", "не пришёл", "не получил", "плохой сервис",
  "скарга", "жахливо", "шахрай", "поверніть гроші", "не працює", "зламаний", "не прийшл", "не прийшов", "не отримав", "поганий сервіс",
  "şikayet", "şikâyet", "berbat", "rezalet", "dolandırıcı", "para iadesi", "paramı geri", "çalışmıyor", "bozuk", "gelmedi", "ulaşmadı", "kötü hizmet",
  "शिकायत", "बकवास", "धोखा", "पैसे वापस", "काम नहीं कर", "खराब", "ख़राब", "टूटा", "नहीं आया", "नहीं मिला", "घटिया",
  "شکایت", "بکواس", "دھوکہ", "دھوکا", "پیسے واپس", "کام نہیں کر", "خراب", "ٹوٹا", "نہیں آیا", "نہیں ملا", "گھٹیا", // i18n-words
  "queja", "estafa", "reembolso", "devuélvanme", "no funciona", "está roto", "llegó roto", "defectuoso", "no llegó", "no ha llegado", "pésimo", "mal servicio",
  "devuelvanme", "esta roto", "llego roto", "no llego", "pesimo", "decepcionad",
  "plainte", "arnaque", "escroc", "rembours", "ne marche pas", "marche pas", "ne fonctionne pas", "cassé", "arrivé casse", "défectueux", "defectueux", "pas reçu", "pas recu", "pas arrivé", "jamais arrivé", "jamais reçu", "jamais recu", "mauvais service", "déçu", "inadmissible",
];

function looksLikeComplaint(text: string) {
  const t = normalizeText(text);
  return COMPLAINT_WORDS.some((w) => t.includes(normalizeText(w)));
}

/**
 * The language for a text the responder writes on its own: the customer's, read from this message or, when it has no
 * letters, from what they said earlier in the conversation; failing that, the owner's own language.
 */
async function replyLanguage(userId: string, connectionId: string, msg: IncomingMessage): Promise<string> {
  const now = detectCustomerLanguage(msg.text);
  if (now) return now;
  const earlier = await historyFor(connectionId, msg.conversationRef);
  for (const turn of earlier.reverse()) {
    const found = detectCustomerLanguage(turn.customer);
    if (found) return found;
  }
  const owner = await prisma.user.findUnique({ where: { id: userId }, select: { language: true } });
  return owner?.language ?? "ar";
}

async function consumeAi(userId: string, limit: number): Promise<boolean> {
  if (limit <= 0) return false;
  const sub = await prisma.responderSubscription.findUnique({ where: { userId } });
  if (!sub) return false;
  const periodStale = !sub.aiPeriodStart || Date.now() - sub.aiPeriodStart.getTime() > 30 * DAY;
  if (periodStale) {
    const reset = await prisma.responderSubscription.updateMany({
      where: { userId, aiPeriodStart: sub.aiPeriodStart, aiRepliesUsed: sub.aiRepliesUsed },
      data: { aiRepliesUsed: 1, aiPeriodStart: new Date(), aiQuotaNotice80At: null, aiQuotaNotice100At: null },
    });
    if (!reset.count) return consumeAi(userId, limit);
    await notifyQuota(userId, 1, limit);
    return true;
  }
  const claimed = await prisma.responderSubscription.updateMany({ where: { userId, aiPeriodStart: sub.aiPeriodStart, aiRepliesUsed: { lt: limit } }, data: { aiRepliesUsed: { increment: 1 } } });
  if (!claimed.count) {
    const latest = await prisma.responderSubscription.findUnique({ where: { userId } });
    if (latest?.aiPeriodStart && Date.now() - latest.aiPeriodStart.getTime() > 30 * DAY) return consumeAi(userId, limit);
    await notifyQuota(userId, latest?.aiRepliesUsed ?? limit, limit);
    return false;
  }
  const updated = await prisma.responderSubscription.findUniqueOrThrow({ where: { userId } });
  await notifyQuota(userId, updated.aiRepliesUsed, limit);
  return true;
}

async function notifyQuota(userId: string, used: number, limit: number) {
  if (limit <= 0) return;
  const checks = [
    { threshold: Math.max(1, Math.ceil(limit * 0.8)), field: "aiQuotaNotice80At" as const, percent: 80 },
    { threshold: limit, field: "aiQuotaNotice100At" as const, percent: 100 },
  ];
  for (const item of checks) {
    if (used < item.threshold) continue;
    const claimed = await prisma.responderSubscription.updateMany({ where: { userId, [item.field]: null }, data: { [item.field]: new Date() } });
    if (claimed.count) await tell(userId, item.percent === 80 ? "استهلكت 80٪ من ردود الذكاء الاصطناعي" : "اكتملت حصة الذكاء الاصطناعي", item.percent === 80 ? `استخدمت ${used} من ${limit} رد. بعد انتهاء الحصة يستمر المجيب بالقواعد والردود الثابتة.` : `استخدمت كامل الحصة (${limit} رد). سيكمل المجيب بالقواعد والردود الثابتة حتى بداية الفترة التالية.`, { reason: `ai_quota_${item.percent}` }).catch(() => null);
  }
}

async function recordAiCall(userId: string, usage: AiCallUsage) {
  const settings = await getSettings();
  const rate = settings.aiModelPrices.find((item) => item.provider === usage.provider && item.model === usage.model);
  const hasTokens = usage.promptTokens !== null && usage.completionTokens !== null;
  const estimatedCostUsd = rate && typeof rate.inputUsdPerMillion === "number" && typeof rate.outputUsdPerMillion === "number" && hasTokens
    ? (usage.promptTokens! * rate.inputUsdPerMillion + usage.completionTokens! * rate.outputUsdPerMillion) / 1_000_000
    : null;
  await prisma.responderAiCall.create({ data: { userId, ...usage, estimatedCostUsd } }).catch(() => null);
}

/**
 * What the connected account says about itself (about text, address, hours, its own posts), read through the platform:
 * nothing from the Dalilacom store, which only factsFor() adds and only when the owner switched it on. Telegram and
 * webhook channels give none. Cached a few minutes per connection.
 */
const FACTS_TTL = 10 * 60 * 1000;
const factsCache = new Map<string, { at: number; text: string | undefined }>();

export async function businessInfoFor(connection: ConnectionWithChannel): Promise<string | undefined> {
  const driver = drivers[connection.channel.driver];
  if (!driver.describe) return undefined;
  const cached = factsCache.get(connection.id);
  if (cached && Date.now() - cached.at < FACTS_TTL) return cached.text;
  let text: string | undefined;
  try {
    text = (
      await driver.describe({
        credentials: decryptJson(connection.credentialsEnc),
        hookToken: connection.hookToken,
        channelConfig: connection.channel.config as Record<string, any>,
      })
    ).slice(0, 3500) || undefined;
  } catch {
    return undefined; // do not cache a failure: the next message tries again
  }
  factsCache.set(connection.id, { at: Date.now(), text });
  return text;
}

/** The facts an AI reply may state: the connected account's own, and the owner's shop page if they allowed it. */
async function factsFor(connection: ConnectionWithChannel, sub: ResponderSubscription, question: string): Promise<string | undefined> {
  const [account, store, notes] = await Promise.all([
    businessInfoFor(connection),
    sub.storeFacts ? storeFactsFor(connection.userId, question).catch((err) => { console.warn("Reading the shop for the AI failed:", err instanceof Error ? err.message : err); return undefined; }) : undefined,
    knowledgeFor(connection.userId, question).catch((err) => { console.warn("Reading the owner's notes for the AI failed:", err instanceof Error ? err.message : err); return undefined; }),
  ]);
  return [account, store, notes].filter(Boolean).join("\n\n") || undefined;
}

/** The last few turns of this conversation (within a day), oldest first. */
async function historyFor(connectionId: string, conversationRef: string): Promise<{ customer: string; reply?: string | null }[]> {
  const rows = await prisma.responderInteraction.findMany({
    where: { connectionId, conversationRef, message: { not: DELETED_TEXT }, createdAt: { gte: new Date(Date.now() - DAY) } },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: { message: true, reply: true },
  });
  return rows.reverse().map((r) => ({ customer: r.message, reply: r.reply }));
}

type ConnectionWithChannel = ChannelConnection & { channel: SocialChannel };
type Outcome = { status: "SENT" | "NEEDS_REVIEW" | "FAILED" | "SKIPPED"; intent?: string | null; reply?: string | null; privateReply?: string | null; reason?: string; matchedRuleId?: string | null; noMatchingRule?: boolean };

const inFlight = new Map<string, ReturnType<typeof answerIncoming>>();

/** A platform may redeliver a message while the first delivery is still being answered: the second one waits for it. */
export async function handleIncoming(connection: ConnectionWithChannel, msg: IncomingMessage): ReturnType<typeof answerIncoming> {
  if (!msg.externalId) return answerIncoming(connection, msg);
  const key = `${connection.id}:${msg.externalId}`;
  const running = inFlight.get(key);
  if (running) return running;
  const work = answerIncoming(connection, msg).finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

/** Resolves once a message being answered right now is done with (at once when it is not). */
export async function waitForAnswer(connectionId: string, externalId: string): Promise<void> {
  await inFlight.get(`${connectionId}:${externalId}`)?.catch(() => undefined);
}

/** One of the rule's wordings, at random: the same public reply under many comments looks copied, and Facebook treats that as spam. */
export function pickWording(main: string, variants: string[] = [], random: () => number = Math.random): string {
  const all = [main, ...variants].filter((text) => text.trim());
  return all[Math.floor(random() * all.length)] ?? main;
}

async function answerIncoming(connection: ConnectionWithChannel, msg: IncomingMessage) {
  const userId = connection.userId;
  const base = {
    userId,
    connectionId: connection.id,
    conversationRef: msg.conversationRef,
    authorName: msg.authorName,
    authorRef: msg.authorId ?? null,
    message: msg.text,
    postId: msg.postId,
    externalId: msg.externalId,
  };
  const greetings: string[] = []; // what was said around the answer (welcome, away, the contact question)
  let ownerIsThere = false; // writing from the platform itself right now: they see the message, no need to notify
  const record = async (data: Outcome) => {
    const row = await prisma.responderInteraction.create({ data: { ...base, ...data, greetings } });
    // A complaint always reaches the owner, even when it was answered; anything else only when it waits for a person.
    if (!ownerIsThere && (data.status === "NEEDS_REVIEW" || data.status === "FAILED" || data.reason === "complaint")) await tellAboutMessage(userId, msg, data, connection.id);
    return row;
  };

  // Platforms redeliver webhooks; the same comment/message must never be answered twice.
  if (msg.externalId) {
    const duplicate = await prisma.responderInteraction.findFirst({ where: { connectionId: connection.id, externalId: msg.externalId } });
    if (duplicate) return duplicate;
  }

  // Who wrote is recorded even while the responder is off: the owner still sees them in the conversations.
  const person = isDirect(msg.conversationRef) ? await noteCustomerMessage(connection, msg) : null;
  const sub = await getSubscription(userId);
  if (!sub.enabled) return record({ status: "SKIPPED", reason: "responder_disabled" });
  const access = await responderAccess(userId);
  if (!access.allowed) {
    const now = new Date();
    const notice = await prisma.responderSubscription.updateMany({
      where: { userId, OR: [{ basicPlanNoticeAt: null }, { basicPlanNoticeAt: { lte: new Date(now.getTime() - 30 * DAY) } }] },
      data: { basicPlanNoticeAt: now },
    });
    if (notice.count) await tell(userId, "المجيب الآلي يحتاج خطة فعّالة", "اختر خطة للمجيب الآلي ليعود للرد على الرسائل. قنواتك وقواعدك محفوظة.", { reason: "basic_plan_required" });
    return record({ status: "SKIPPED", reason: "basic_plan_required" });
  }
  // The free plan sends a limited number of private replies a month; past it private replies stop (public
  // comment replies keep working) and the owner gets one upgrade notice that month.
  const isComment = msg.conversationRef.startsWith("comment:");
  const privateQuotaExhausted = access.free && access.limits.repliesPerMonth !== null && (await privateRepliesThisMonth(userId)) >= access.limits.repliesPerMonth;
  const notifyFreeQuota = async () => {
    const claimed = await prisma.responderSubscription.updateMany({
      where: { userId, OR: [{ freeQuotaNoticeAt: null }, { freeQuotaNoticeAt: { lt: monthStart() } }] },
      data: { freeQuotaNoticeAt: new Date() },
    });
    if (claimed.count) await tell(userId, "انتهت ردودك الخاصة المجانية لهذا الشهر", `استخدمت ${access.limits.repliesPerMonth} رد خاص في الباقة المجانية، فتوقّف الرد الخاص. رقِّ إلى الباقة المفتوحة (2$/شهر) لردود خاصة وقواعد ومنشورات بلا حد و1000 رد ذكاء اصطناعي بالشهر.`, { reason: "free_quota_exhausted" }).catch(() => null);
  };
  if (!(await withinConnectionLimit(connection, access.maxConnections))) {
    return record({ status: "SKIPPED", reason: "plan_connection_limit" });
  }
  if (msg.hold) return record({ status: "NEEDS_REVIEW", reason: msg.hold });
  // The owner took this conversation over: nothing automatic goes into it.
  if (isPaused(person?.contact)) {
    ownerIsThere = person!.contact.pauseSource === "PLATFORM";
    return record({ status: "NEEDS_REVIEW", reason: "paused" });
  }
  // "Stop": recorded when the message arrived (noteCustomerMessage); the person is told it is done, and nothing else is sent.
  if (person && isStopRequest(msg.text)) {
    const confirmation = await translateText("تم إيقاف الرسائل الجماعية عنك.", detectCustomerLanguage(msg.text) ?? "ar");
    try {
      await sendThroughConnection(connection, confirmation, msg.conversationRef);
      return record({ status: "SENT", reply: confirmation, reason: "opted_out" });
    } catch (err) {
      console.warn("The opt-out confirmation could not be sent:", err instanceof Error ? err.message : err);
      return record({ status: "SKIPPED", reason: "opted_out" });
    }
  }
  const driver = drivers[connection.channel.driver];
  if (isComment && driver.hideComment && sub.hideWords.length) {
    const said = normalizeText(msg.text);
    if (sub.hideWords.some((word) => { const w = normalizeText(word); return w && said.includes(w); })) {
      try {
        await driver.hideComment(msg.conversationRef, driverContext(connection));
        return record({ status: "SKIPPED", reason: "comment_hidden" });
      } catch (err) {
        console.warn("Hiding a comment failed:", err instanceof Error ? err.message : err);
        return record({ status: "NEEDS_REVIEW", reason: "hide_failed" });
      }
    }
  }
  const personalise = (template: string) => template.replaceAll("{name}", msg.authorName);
  /** Sends one extra text, claiming it first so two messages arriving together do not both say it. */
  const sayOnce = async (claim: () => Promise<{ count: number }>, template: string) => {
    if (!(await claim()).count) return;
    const text = personalise(template);
    try {
      await sendThroughConnection(connection, text, msg.conversationRef);
      greetings.push(text);
    } catch (err) {
      console.warn("A greeting could not be sent:", err instanceof Error ? err.message : err);
    }
  };
  // Someone upset gets the apology alone, not a welcome or a note about opening hours.
  if (person && !looksLikeComplaint(msg.text)) {
    const now = new Date();
    const { id } = person.contact;
    const newOrBack = !person.previousCustomerAt || now.getTime() - person.previousCustomerAt.getTime() > WELCOME_AFTER_SILENCE_MS;
    if (newOrBack && access.limits.welcome !== false && sub.welcomeMessage?.trim()) {
      await sayOnce(() => prisma.responderContact.updateMany({
        where: { id, OR: [{ welcomedAt: null }, { welcomedAt: { lt: new Date(now.getTime() - WELCOME_AFTER_SILENCE_MS) } }] },
        data: { welcomedAt: now },
      }), sub.welcomeMessage);
    }
    if (!privateQuotaExhausted && sub.awayMessage?.trim() && !isWithinHours(sub.workingHours, sub.timezone, now)) {
      await sayOnce(() => prisma.responderContact.updateMany({
        where: { id, OR: [{ awaySentAt: null }, { awaySentAt: { lt: new Date(now.getTime() - AWAY_EVERY_MS) } }] },
        data: { awaySentAt: now },
      }), sub.awayMessage);
    }
  }
  if (person && !isComment && privateQuotaExhausted) {
    await notifyFreeQuota();
    return record({ status: "NEEDS_REVIEW", reason: "plan_replies_limit" });
  }
  /** After an answer, once: asks for what the owner wants to know while the person's number is unknown. */
  const askForContact = async () => {
    if (!person || person.contact.phone || !sub.contactQuestion?.trim()) return;
    await sayOnce(() => prisma.responderContact.updateMany({ where: { id: person.contact.id, askedAt: null }, data: { askedAt: new Date() } }), sub.contactQuestion);
  };

  const hasAiPlan = access.hasAi;
  const noTraining = connection.channel.driver === "YOUTUBE"; // Google allows YouTube data only with AI providers that do not train on it
  const aiLimit = access.aiLimit;
  // A picture or a voice note: when the owner lets the AI look and listen (and the quota is not used up) it becomes text and is
  // answered like a message; otherwise a person looks at it or listens to it.
  // An Instagram story that mentions the account has no text: the owner's thank-you (if there is one) goes out and nothing waits for a person.
  if (msg.story === "mention") {
    const thanks = access.limits.storyMention && !privateQuotaExhausted ? sub.storyMentionReply?.trim() : "";
    base.message = msg.text;
    if (!thanks || !isDirect(msg.conversationRef)) return record({ status: "SKIPPED", reason: "story_mention" });
    const text = thanks.replaceAll("{name}", msg.authorName);
    try { await sendThroughConnection(connection, text, msg.conversationRef); }
    catch (err) { return record({ status: "FAILED", reply: text, reason: err instanceof Error ? err.message : "send_failed" }); }
    return record({ status: "SENT", reply: text, reason: "story_mention" });
  }
  let languageText: string | null = null; // what the reply language is read from, when the message was not typed
  if (msg.unsupported) {
    const quotaLeft = aiLimit > 0 && (!sub.aiPeriodStart || Date.now() - sub.aiPeriodStart.getTime() > 30 * DAY || sub.aiRepliesUsed < aiLimit);
    const heard = sub.mediaUnderstanding && access.limits.media && hasAiPlan && quotaLeft && msg.media && isDirect(msg.conversationRef)
      ? await understandMedia(drivers[connection.channel.driver], driverContext(connection), msg.media).catch((err) => { console.warn("Reading a picture or voice note failed:", err instanceof Error ? err.message : err); return null; })
      : null;
    if (!heard) return record({ status: "NEEDS_REVIEW", reason: "unsupported_content" });
    base.message = heard.label;
    // a voice note is in the customer's language; a picture says nothing about it (the earlier messages do)
    languageText = heard.kind === "audio" ? heard.text : "";
    msg = { ...msg, text: heard.text, unsupported: false };
  }
  const settings = await getSettings();
  const badgeText = settings.responderBadge.enabled && !access.removesBadge
    ? settings.responderBadge.text.trim()
    : "";
  const customerLanguage = await replyLanguage(userId, connection.id, languageText === null ? msg : { ...msg, text: languageText });
  const withBadge = (text: string) => {
    if (!badgeText) return text;
    const candidate = `${text.trimEnd()}\n${translateText(badgeText, customerLanguage)}`;
    const limit = connection.channel.driver === "TELEGRAM" || connection.channel.driver === "WHATSAPP" ? 4096 : 1000;
    return Array.from(candidate).length <= limit ? candidate : text;
  };

  // A multi-step conversation: one being filled in goes on, or a flow of the owner's starts with this message (not on a complaint).
  if (person && !isComment && access.limits.flows !== 0) {
    const step = await advanceFlow(connection, msg, person.contact, { allowStart: !looksLikeComplaint(msg.text) })
      .catch((err) => { console.warn("A multi-step conversation failed:", err instanceof Error ? err.message : err); return null; });
    if (step) {
      try { await sendThroughConnection(connection, step.text, msg.conversationRef, step.buttons); }
      catch (err) { return record({ status: "FAILED", reply: step.text, reason: err instanceof Error ? err.message : "send_failed" }); }
      return record({ status: "SENT", reply: step.text, reason: step.done ? "flow_done" : "flow" });
    }
  }
  // The AI is told what the message answers
  const aiText = msg.story === "reply" ? `(The customer is replying to the business's Instagram story) ${msg.text}` : msg.text;
  if (msg.story === "reply") base.message = `↩️ ${msg.text}`;
  const intent: string | null = looksLikeComplaint(msg.text) ? "complaint" : null;
  // Complaints are checked first. The free plan uses a holding reply; an AI plan handles
  // the apology and indirect-complaint decision with the same single call used to write it.
  if (intent === "complaint") {
    const holdingReply = translateText(COMPLAINT_HOLDING_REPLY, customerLanguage);
    try {
      let answer: Awaited<ReturnType<typeof generateResponderReply>> = null;
      if (hasAiPlan && aiAvailable(noTraining) && (await consumeAi(userId, aiLimit))) {
        answer = await generateResponderReply({
          message: aiText,
          businessDescription: sub.businessDescription,
          tone: sub.tone,
          businessInfo: await factsFor(connection, sub, msg.text),
          history: await historyFor(connection.id, msg.conversationRef),
          forceComplaint: true,
          noTraining,
          onUsage: (usage) => recordAiCall(userId, usage),
        });
      }
      const reply = withBadge(answer?.reply ?? holdingReply);
      await sendThroughConnection(connection, reply, msg.conversationRef);
      return record({ status: "NEEDS_REVIEW", intent, reply, reason: "complaint" });
    } catch (err) {
      return record({ status: "FAILED", intent, reply: holdingReply, reason: err instanceof Error ? err.message : "send_failed" });
    }
  }

  const rules = await prisma.responderRule.findMany({ where: { userId, isActive: true }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }] });
  // A limited plan answers on its first posts only (free: 5), however many post-limited rules were made before.
  const postLimit = access.limits.posts;
  const allowedPosts = postLimit === null ? null : new Set(
    [...rules].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).flatMap((r) => r.postIds).filter((v, i, all) => all.indexOf(v) === i).slice(0, postLimit),
  );
  const inScope = (r: (typeof rules)[number]) =>
      (!r.channelId || r.channelId === connection.channelId) &&
      (r.appliesTo === "ALL" || (r.appliesTo === "COMMENT") === isComment) &&
      // A rule limited to specific posts only ever answers comments on those posts (never DMs or other posts).
      (r.postIds.length === 0 || (!!msg.postId && r.postIds.includes(msg.postId) && (allowedPosts === null || allowedPosts.has(msg.postId))));
  const matches = (r: (typeof rules)[number]) => inScope(r) && r.keywords.some((k) => keywordMatches(msg.text, k));
  const rule = rules.find((r) => r.mode === "FIXED" && matches(r)) ?? rules.find(matches);
  const matchTracking = rule ? { matchedRuleId: rule.id } : { noMatchingRule: true };
  // The general reply (owner 2026-12-22): a comment on a rule's posts matching no keyword still gets
  // that rule's public answer and one private message — never for an emoji-only or thank-you comment.
  // Only a rule with chosen posts has "its posts": a rule for every post would answer every comment on the page.
  const generalRule = !rule && isComment && deservesGeneralReply(msg.text)
    ? rules.find((r) => r.generalReplyEnabled && r.postIds.length > 0 && inScope(r) && (r.generalReplyPublic.trim() || r.generalReplyPrivate.trim()))
    : undefined;

  const writeWithAi = async (instructions: string): Promise<Awaited<ReturnType<typeof generateResponderReply>>> => {
    if (!hasAiPlan || !aiAvailable(noTraining) || !(await consumeAi(userId, aiLimit))) return null;
    const answer = await generateResponderReply({
      message: aiText,
      businessDescription: sub.businessDescription,
      tone: sub.tone,
      instructions,
      noTraining,
      businessInfo: await factsFor(connection, sub, msg.text),
      history: await historyFor(connection.id, msg.conversationRef),
      onUsage: (usage) => recordAiCall(userId, usage),
    });
    return answer;
  };

  // A direct message asking to order or book gets the link of the owner's Dalilacom page (when the owner switched it on).
  const offer = person
    ? await linkOfferFor(sub, connection.id, msg.conversationRef, msg.text, customerLanguage)
        .catch((err) => { console.warn("Preparing an order or booking link failed:", err instanceof Error ? err.message : err); return undefined; })
    : undefined;
  /** Beside a rule's own answer (or while that waits for a person): the link goes as a message of its own. */
  const sendLinkToo = async () => {
    if (!offer) return;
    try {
      await sendThroughConnection(connection, offer.text, msg.conversationRef);
      greetings.push(offer.text);
    } catch (err) {
      console.warn("An order or booking link could not be sent:", err instanceof Error ? err.message : err);
    }
  };

  let reply: string | null = null;
  let linkReason: string | undefined; // the link is the whole answer
  let replyIntent = intent;
  let heldBack = hasAiPlan ? "ai_unavailable" : "ai_requires_plan";
  if (rule) {
    if (rule.mode === "AI" && hasAiPlan) {
      const answer = await writeWithAi(rule.aiInstructions);
      if (answer?.complaint) {
        replyIntent = "complaint";
        reply = withBadge(answer.reply);
        try { await sendThroughConnection(connection, reply, msg.conversationRef); }
        catch (err) { return record({ status: "FAILED", intent: replyIntent, reply, reason: err instanceof Error ? err.message : "send_failed", ...matchTracking }); }
        return record({ status: "NEEDS_REVIEW", intent: replyIntent, reply, reason: "complaint", ...matchTracking });
      }
      reply = answer?.reply ?? null;
    }
    if (!reply && rule.replyTemplate) reply = personalise(pickWording(rule.replyTemplate, rule.replyVariants));
    // A rule may answer a comment only in private: there is no public text then, and that is not a problem.
    if (!reply && rule.mode === "FIXED" && isComment && rule.privateReply.trim() && privateQuotaExhausted) {
      await notifyFreeQuota();
      return record({ status: "NEEDS_REVIEW", intent: replyIntent, reason: "plan_replies_limit", ...matchTracking });
    }
    if (!reply && rule.mode === "FIXED" && isComment && rule.privateReply.trim() && driver.sendPrivateReply) {
      const privateText = withBadge(personalise(rule.privateReply));
      try {
        await sendPrivately(connection, privateText, msg.conversationRef);
        return record({ status: "SENT", intent: replyIntent, privateReply: privateText, ...matchTracking });
      } catch (err) {
        return record({ status: "FAILED", intent: replyIntent, reason: err instanceof Error ? err.message : "send_failed", ...matchTracking });
      }
    }
    if (!reply && rule.mode === "AI" && hasAiPlan && sub.aiRepliesUsed >= aiLimit) heldBack = "ai_quota_exhausted";
  } else if (isComment && !deservesGeneralReply(msg.text)) {
    // An emoji or a thank-you is not a question: no general reply, and no fallback either.
    return record({ status: "SKIPPED", intent: replyIntent, reason: "general_reply_ignored", ...matchTracking });
  } else if (generalRule) {
    // Once per person per post, whether or not the private message could go out.
    const authorRef = msg.authorId ?? `name:${msg.authorName}`;
    const already = msg.postId
      ? await prisma.responderInteraction.findFirst({
          where: { userId, postId: msg.postId, reason: { in: ["general_reply", "general_reply_public"] }, status: "SENT",
                   OR: [{ authorRef }, ...(msg.authorId ? [] : [{ authorName: msg.authorName }])] },
          select: { id: true },
        })
      : null;
    if (already) return record({ status: "SKIPPED", intent: replyIntent, reason: "general_reply_once", matchedRuleId: generalRule.id });
    const wantsPrivate = !!generalRule.generalReplyPrivate.trim() && !!driver.sendPrivateReply;
    let privateText: string | null = null;
    let privateError: string | null = null;
    // The general private reply counts in the plan's monthly private replies, and stops with them.
    if (wantsPrivate && privateQuotaExhausted) {
      await notifyFreeQuota();
    } else if (wantsPrivate) {
      const text = withBadge(personalise(generalRule.generalReplyPrivate));
      try {
        await sendPrivately(connection, text, msg.conversationRef);
        privateText = text;
      } catch (err) {
        privateError = err instanceof Error ? err.message : "send_failed";
        console.warn("General private reply failed:", privateError);
      }
    }
    // The public answer goes second, so it says a private message was sent only when one really was.
    let publicWording = generalRule.generalReplyPublic.trim();
    if (!privateText && claimsPrivateMessage(publicWording)) publicWording = translateText(GENERAL_REPLY_PUBLIC_ONLY, customerLanguage);
    const publicText = publicWording ? withBadge(personalise(publicWording)) : null;
    if (publicText) {
      try {
        await sendThroughConnection(connection, publicText, msg.conversationRef);
      } catch (err) {
        if (!privateText) return record({ status: "FAILED", intent: replyIntent, reply: publicText, reason: err instanceof Error ? err.message : "send_failed", matchedRuleId: generalRule.id });
        console.warn("General public reply failed:", err instanceof Error ? err.message : err);
        return record({ status: "SENT", intent: replyIntent, privateReply: privateText, reason: "general_reply", matchedRuleId: generalRule.id });
      }
    }
    if (!publicText && !privateText) {
      return record({ status: privateError ? "FAILED" : "NEEDS_REVIEW", intent: replyIntent, reason: privateError ?? "plan_replies_limit", matchedRuleId: generalRule.id });
    }
    return record({ status: "SENT", intent: replyIntent, reply: publicText, ...(privateText ? { privateReply: privateText } : {}), reason: privateText ? "general_reply" : "general_reply_public", matchedRuleId: generalRule.id });
  } else if (offer) {
    // No rule of the owner's covers it: the link answers, ahead of the general fallback (and without using the AI quota).
    reply = offer.text;
    linkReason = offer.kind;
  } else if (sub.fallbackMode === "TEMPLATE" && sub.fallbackReply?.trim()) {
    reply = personalise(sub.fallbackReply);
  } else if (sub.fallbackMode === "AI") {
    if (hasAiPlan) {
      const answer = await writeWithAi("Answer briefly using only the business information. If it is not covered, say the team will follow up.");
      if (answer?.complaint) {
        replyIntent = "complaint";
        reply = withBadge(answer.reply);
        try { await sendThroughConnection(connection, reply, msg.conversationRef); }
        catch (err) { return record({ status: "FAILED", intent: replyIntent, reply, reason: err instanceof Error ? err.message : "send_failed", ...matchTracking }); }
        return record({ status: "NEEDS_REVIEW", intent: replyIntent, reply, reason: "complaint", ...matchTracking });
      }
      reply = answer?.reply ?? null;
    }
    if (!reply && sub.fallbackReply?.trim()) reply = personalise(sub.fallbackReply);
    if (!reply && hasAiPlan && sub.aiRepliesUsed >= aiLimit) heldBack = "ai_quota_exhausted";
  } else {
    return record({ status: "SKIPPED", intent, reason: "no_matching_rule", ...matchTracking });
  }
  if (!reply) {
    await sendLinkToo();
    return record({ status: "NEEDS_REVIEW", intent: replyIntent, reason: heldBack, ...matchTracking });
  }
  reply = withBadge(reply);

  try {
    await sendThroughConnection(connection, reply, msg.conversationRef, isComment ? [] : rule?.buttons ?? []);
  } catch (err) {
    return record({ status: "FAILED", intent: replyIntent, reply, reason: err instanceof Error ? err.message : "send_failed", ...matchTracking });
  }
  if (isComment && rule?.privateReply.trim() && privateQuotaExhausted) {
    await notifyFreeQuota();
    return record({ status: "SENT", intent: replyIntent, reply, reason: "plan_replies_limit", ...matchTracking });
  }
  if (isComment && rule?.privateReply.trim() && driver.sendPrivateReply) {
    const privateText = withBadge(personalise(rule.privateReply));
    try {
      await sendPrivately(connection, privateText, msg.conversationRef);
      return record({ status: "SENT", intent: replyIntent, reply, privateReply: privateText, ...matchTracking });
    } catch (err) {
      // The public answer is out, so this is not a failed message: the reason says what is missing.
      console.warn("Private reply failed:", err instanceof Error ? err.message : err);
      return record({ status: "SENT", intent: replyIntent, reply, reason: "private_reply_failed", ...matchTracking });
    }
  }
  if (!linkReason) await sendLinkToo();
  await askForContact();
  if (person && access.limits.followUps) await scheduleFollowUp(sub, person.contact.id).catch((err) => console.warn("Scheduling a follow-up failed:", err instanceof Error ? err.message : err));
  return record({ status: "SENT", intent: replyIntent, reply, ...(linkReason ? { reason: linkReason } : {}), ...matchTracking });
}

/** Tells the owner a message is waiting for a person (a complaint, a failed send, no AI): at most once an hour per conversation. */
async function tellAboutMessage(userId: string, msg: IncomingMessage, outcome: Outcome, connectionId: string) {
  const recent = await prisma.notification.findFirst({
    where: {
      userId,
      type: "SYSTEM",
      createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
      AND: [{ data: { path: ["kind"], equals: "RESPONDER" } }, { data: { path: ["conversationRef"], equals: msg.conversationRef } }],
    },
    select: { id: true },
  });
  if (recent) return;
  const title =
    outcome.status === "FAILED"
      ? "تعذّر إرسال رد تلقائي"
      : outcome.reason === "complaint"
        ? outcome.status === "SENT" ? "وصلتك شكوى وتم الرد عليها تلقائيًا" : "شكوى بانتظار ردّك"
        : "رسالة تحتاج ردّك";
  await tell(userId, title, `${msg.authorName}: ${msg.text.slice(0, 90)}`, { reason: "review", conversationRef: msg.conversationRef });
  emitIntegrationEvent(userId, "needs_person", { name: msg.authorName, message: msg.text.slice(0, 500), reason: outcome.reason ?? outcome.status });
  // staff who answer the customers hear about it too (the one it is assigned to, or the least loaded one, or all of them)
  const settings = await prisma.responderSubscription.findUnique({ where: { userId }, select: { autoAssign: true } });
  await routeToTeam(userId, connectionId, msg.conversationRef, msg.authorName, msg.text.slice(0, 90), !!settings?.autoAssign).catch(() => undefined);
}

function driverContext(connection: ConnectionWithChannel) {
  return {
    credentials: decryptJson<Record<string, string>>(connection.credentialsEnc),
    hookToken: connection.hookToken,
    channelConfig: connection.channel.config as Record<string, any>,
  };
}

async function sendPrivately(connection: ConnectionWithChannel, text: string, conversationRef: string) {
  rememberSent(connection.id, text);
  await drivers[connection.channel.driver].sendPrivateReply!(text, conversationRef, driverContext(connection));
}

export async function sendThroughConnection(connection: ConnectionWithChannel, text: string, conversationRef: string, buttons: string[] = []) {
  rememberSent(connection.id, text); // before sending: the platform's echo can arrive before this call returns
  await drivers[connection.channel.driver].sendReply(text, conversationRef, driverContext(connection), buttons);
}
