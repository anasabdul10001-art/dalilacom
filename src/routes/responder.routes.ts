import { route } from "../lib/asyncRoute";
import { resolveLanguage } from "../lib/languages";
import { translateText } from "../i18n";
import type { ResponderSubscription } from "@prisma/client";
import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../prisma";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { decryptJson, encryptJson } from "../services/crypto.service";
import { drivers } from "../services/channels";
import { getSettings } from "../services/settings.service";
import { InsufficientBalanceError } from "../services/wallet.service";
import { activate, AlreadyRunningError, connectionLimit, getActiveResponderEntitlements, getSubscription, maybeNotifyEnding, pay, purchaseResponderPlan, RESPONDER_PLAN_SERVICE, ResponderPlanNotFoundError, ResponderPlanPriceUnsetError, ResponderTrialUnavailableError, sendThroughConnection, startResponderTrial } from "../services/responder.service";
import { getCatalog } from "../services/plan.service";
import { RESPONDER_TEMPLATES } from "../data/responderTemplates";
import { metaOAuthRouter } from "./metaOAuth.routes";
import { youtubeOAuthRouter } from "./youtubeOAuth.routes";
import { youtubeConnectableFor } from "../services/youtubeOAuth.service";
import { forgetYoutubeConnections } from "../services/youtubePoll.service";
import { responderConversationRouter } from "./responderConversation.routes";
import { responderFlowRouter } from "./responderFlow.routes";
import { responderKnowledgeRouter } from "./responderKnowledge.routes";
import { responderIntegrationRouter } from "./responderIntegration.routes";
import { richStats } from "../services/responderStats.service";
import { transcriptionAvailable, visionAvailable } from "../services/ai.service";
import { PLAN_LIMIT_MESSAGE, privateRepliesThisMonth, responderAccess } from "../services/responderPlan.service";
import { DEFAULT_GENERAL_REPLY_PRIVATE, DEFAULT_GENERAL_REPLY_PUBLIC } from "../lib/generalReply";
import { linkAbilities } from "../services/responderLinks.service";
import { isDirect, isTimezone, messageFor, pauseAfterOwnerWrote } from "../services/responderConversation.service";
import { isMetaDriver, META_NOT_OPEN_MESSAGE, META_WHATSAPP_NOT_OPEN_MESSAGE, metaOpenFor } from "../lib/metaAccess";
import { whatsappBlockedFor } from "../lib/whatsappAvailability";
import { WHATSAPP_RESTRICTED_MESSAGE } from "../services/channels/whatsapp.driver";
import { translateReasons } from "../services/contentTranslation.service";

export const responderRouter = Router();

// "Log in with Facebook" so a merchant never has to paste a Page token (section 7/23).
responderRouter.use("/meta", metaOAuthRouter);
// The same idea for a YouTube channel: "Sign in with Google", then a page that asks for consent to automatic replies.
responderRouter.use("/youtube", youtubeOAuthRouter);
// Direct conversations and the customer list.
responderRouter.use(responderConversationRouter);
responderRouter.use(responderFlowRouter);
responderRouter.use(responderKnowledgeRouter);
responderRouter.use(responderIntegrationRouter);

// What a user must supply to connect each kind of channel (the UI renders these as form fields).
const CREDENTIAL_FIELDS = {
  TELEGRAM: [{ key: "botToken", label: "Bot Token (من @BotFather)", secret: true }],
  GENERIC_WEBHOOK: [
    { key: "secret", label: "سر مشترك (8 أحرف+)", secret: true },
    { key: "replyUrl", label: "رابط استقبال الردود (https)", secret: false },
    { key: "authHeader", label: "Authorization header للرد (اختياري)", secret: true },
  ],
  FACEBOOK: [
    { key: 'pageId', label: 'رقم صفحة فيسبوك (Page ID)', secret: false },
    { key: 'pageAccessToken', label: 'Page Access Token', secret: true },
  ],
  INSTAGRAM: [
    { key: 'instagramAccountId', label: 'رقم حساب إنستغرام Business', secret: false },
    { key: 'pageId', label: 'رقم صفحة فيسبوك المربوطة (Page ID)', secret: false },
    { key: 'pageAccessToken', label: 'Page Access Token', secret: true },
  ],
  WHATSAPP: [
    { key: 'phoneNumberId', label: 'معرّف رقم الهاتف (Phone Number ID)', secret: false },
    { key: 'wabaId', label: 'معرّف حساب واتساب للأعمال (WABA ID)', secret: false },
    { key: 'accessToken', label: 'Access Token', secret: true },
  ],
  WEBCHAT: [
    { key: "domain", label: "نطاق موقعك (مثال: example.com)", secret: false },
    { key: "title", label: "عنوان النافذة", secret: false },
    { key: "greeting", label: "رسالة الترحيب في النافذة (اختياري)", secret: false },
  ],
  YOUTUBE: [], // connected by signing in with Google (youtubeOAuth.routes.ts), never by pasting anything
  META_PENDING: [],
} as const;

const conversationSettings = (sub: ResponderSubscription) => ({
  pauseHours: sub.pauseHours,
  welcomeMessage: sub.welcomeMessage,
  awayMessage: sub.awayMessage,
  contactQuestion: sub.contactQuestion,
  autoAssign: sub.autoAssign,
  mediaUnderstanding: sub.mediaUnderstanding,
  storyMentionReply: sub.storyMentionReply,
  followUpEnabled: sub.followUpEnabled,
  followUpHours: sub.followUpHours,
  followUpMessage: sub.followUpMessage,
  storeFacts: sub.storeFacts,
  orderLinks: sub.orderLinks,
  bookingLinks: sub.bookingLinks,
  workingHours: sub.workingHours,
  timezone: sub.timezone,
});

function insufficient(res: any, err: InsufficientBalanceError) {
  return sendError(res, 402, "PAYMENT_REQUIRED", "رصيدك لا يكفي — اشحن محفظتك أولًا", { balance: err.balance, needed: err.needed });
}

responderRouter.get("/status", requireAuth, route(async (req, res) => {
  // Access first: it ensures an admin account's permanent grant before the subscription row is read.
  const access = await responderAccess(req.user!.id);
  const [sub, settings, wallet] = await Promise.all([
    getSubscription(req.user!.id),
    getSettings(),
    prisma.wallet.findUnique({ where: { userId: req.user!.id } }),
  ]);
  const entitlements = access.entitlements;
  // the shop switch is offered only to an account that has a shop of its own
  const shop = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id }, select: { approvalStatus: true } });
  // the ordering and booking switches are offered only to an account that can take an order or a booking right now
  const can = await linkAbilities(req.user!.id);
  // Looking at the service is a natural moment to warn that it is about to end (once per ending).
  await maybeNotifyEnding(sub).catch(() => null);
  const price = req.user!.role === "MERCHANT" ? settings.responder.priceMerchant : settings.responder.priceCustomer;
  res.json({
    // The legacy subscription row may read EXPIRED/OFF while the free plan is what actually answers:
    // the free plan never expires, so its accounts report FREE, never Expired (owner 2026-12-22).
    status: access.free && access.allowed ? "FREE" : sub.status,
    subscriptionStatus: sub.status,
    running: sub.enabled && access.allowed,
    enabled: sub.enabled,
    hasActivePlan: entitlements.length > 0,
    // no paid plan and no trial: the free plan answers, within its limits
    onFreePlan: access.free && access.allowed,
    planLimits: access.limits,
    activePlans: await translateReasons(resolveLanguage(req), entitlements.map(({ plan, status, source, trialEndsAt, periodEnd }) => ({ id: plan.id, name: plan.name, includesAi: plan.includesAi, aiReplyLimit: plan.aiReplyLimit, status, source, trialEndsAt, periodEnd })), ["name"]),
    trialAvailable: !sub.trialUsed && settings.responder.trialDays > 0,
    trialDays: settings.responder.trialDays,
    trialEndsAt: sub.trialEndsAt,
    periodEnd: sub.periodEnd,
    periodDays: settings.responder.periodDays,
    price,
    creditName: settings.creditName,
    balance: wallet?.balance ?? 0,
    // the AI counter resets each 30-day cycle; a stale period reads as zero until the next AI reply starts it
    aiRepliesUsed: !sub.aiPeriodStart || Date.now() - sub.aiPeriodStart.getTime() > 30 * 24 * 3600 * 1000 ? 0 : sub.aiRepliesUsed,
    aiReplyLimit: access.aiLimit,
    privateRepliesUsed: access.free ? await privateRepliesThisMonth(req.user!.id) : 0,
    privateReplyLimit: access.free ? access.limits.repliesPerMonth : null,
    maxConnections: access.maxConnections,
    hideWords: sub.hideWords,
    hasShop: shop?.approvalStatus === "APPROVED",
    // the switch is offered to an account with an AI plan, when the server has a provider that can see or hear
    canUnderstandMedia: access.hasAi && access.limits.media && (visionAvailable() || transcriptionAvailable()),
    canLinkOrders: can.orders,
    canLinkBooking: can.booking,
    ...conversationSettings(sub),
    businessDescription: sub.businessDescription,
    tone: sub.tone,
    fallbackMode: sub.fallbackMode,
    fallbackReply: sub.fallbackReply,
  });
}));

// A single list for every account type. The user explicitly chooses a plan before a plan's trial begins.
responderRouter.get("/plans", requireAuth, route(async (req, res) => {
  const account = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { countryCode: true } });
  const catalog = await getCatalog(account?.countryCode ?? null, resolveLanguage(req));
  const plans = catalog.services.find((service) => service.service === RESPONDER_PLAN_SERVICE)?.plans ?? [];
  const [planDetails, existingTrials] = await Promise.all([
    prisma.servicePlan.findMany({ where: { id: { in: plans.map((plan) => plan.id) } }, select: { id: true, includesAi: true, aiReplyLimit: true, removesBadge: true, maxConnections: true } }),
    prisma.responderEntitlement.findMany({ where: { userId: req.user!.id, planId: { in: plans.map((plan) => plan.id) } }, select: { planId: true } }),
  ]);
  const detailsById = new Map(planDetails.map((plan) => [plan.id, plan]));
  const usedTrials = new Set(existingTrials.map((entitlement) => entitlement.planId));
  const rows = await prisma.planOffer.findMany({ where: { planId: { in: plans.map((plan) => plan.id) }, isActive: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: new Date() } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }] } });
  const offers = await translateReasons(resolveLanguage(req), rows, ["text"]);
  // Card payment is offered only when the server really has Stripe set up.
  const cardPayment = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.PUBLIC_APP_URL);
  res.json(plans.map((plan) => ({
    ...plan,
    ...detailsById.get(plan.id),
    cardPayment: cardPayment && plan.cashAmountCents > 0,
    trialAvailable: plan.trialDays > 0 && !usedTrials.has(plan.id),
    offers: offers.filter((offer) => offer.planId === plan.id),
  })));
}));

responderRouter.post("/plans/:id/purchase", requireAuth, route(async (req, res) => {
  try {
    const account = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { countryCode: true } });
    const parsed = z.object({ offerId: z.string().uuid().optional() }).safeParse(req.body ?? {});
    if (!parsed.success) return sendValidationError(res, parsed.error);
    res.status(201).json(await purchaseResponderPlan(req.user!.id, req.params.id, account?.countryCode ?? null, parsed.data.offerId));
  } catch (err) {
    if (err instanceof ResponderPlanNotFoundError) return sendError(res, 404, "NOT_FOUND", "الخطة غير موجودة أو غير متاحة");
    if (err instanceof ResponderPlanPriceUnsetError) return sendError(res, 409, "PRICE_NOT_SET", "سعر هذه الخطة غير مكتمل، تواصل مع الدعم");
    if (err instanceof InsufficientBalanceError) return insufficient(res, err);
    throw err;
  }
}));

responderRouter.post("/plans/:id/trial", requireAuth, route(async (req, res) => {
  try {
    const entitlement = await startResponderTrial(req.user!.id, req.params.id);
    await prisma.responderSubscription.upsert({
      where: { userId: req.user!.id },
        update: {
          status: "TRIAL",
          trialUsed: true,
          trialEndsAt: entitlement.trialEndsAt,
          periodEnd: null,
          expiryNoticeFor: null,
          aiRepliesUsed: 0,
          aiPeriodStart: new Date(),
          aiQuotaNotice80At: null,
          aiQuotaNotice100At: null,
        },
      create: { userId: req.user!.id, status: "TRIAL", trialEndsAt: entitlement.trialEndsAt },
    });
    res.status(201).json(entitlement);
  } catch (err) {
    if (err instanceof ResponderPlanNotFoundError) return sendError(res, 404, "NOT_FOUND", "الخطة غير موجودة أو غير متاحة");
    if (err instanceof ResponderTrialUnavailableError) return sendError(res, 409, "TRIAL_USED", "التجربة لهذه الخطة غير متاحة أو استُخدمت سابقًا");
    throw err;
  }
}));

responderRouter.post("/activate", requireAuth, route(async (req, res) => {
  try {
    const result = await activate(req.user!.id, req.user!.role);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof AlreadyRunningError) return sendError(res, 409, "CONFLICT", "الخدمة تعمل أصلًا");
    if (err instanceof InsufficientBalanceError) return insufficient(res, err);
    throw err;
  }
}));

responderRouter.post("/renew", requireAuth, route(async (req, res) => {
  try {
    res.json(await pay(req.user!.id, req.user!.role));
  } catch (err) {
    if (err instanceof InsufficientBalanceError) return insufficient(res, err);
    throw err;
  }
}));

const profileSchema = z.object({
  businessDescription: z.string().max(1000).optional(),
  tone: z.string().max(200).optional(),
  fallbackMode: z.enum(["OFF", "AI", "TEMPLATE"]).optional(),
  fallbackReply: z.string().max(1000).optional(),
  hideWords: z.array(z.string().trim().min(1).max(60)).max(100).optional(),
  enabled: z.boolean().optional(),
  pauseHours: z.number().int().min(0).max(720).optional(),
  welcomeMessage: z.string().trim().max(900).optional(),
  awayMessage: z.string().trim().max(900).optional(),
  contactQuestion: z.string().trim().max(900).optional(),
  autoAssign: z.boolean().optional(),
  mediaUnderstanding: z.boolean().optional(),
  storyMentionReply: z.string().trim().max(900).optional(),
  followUpEnabled: z.boolean().optional(),
  followUpHours: z.number().int().min(1).max(23).optional(),
  followUpMessage: z.string().trim().max(900).optional(),
  storeFacts: z.boolean().optional(),
  orderLinks: z.boolean().optional(),
  bookingLinks: z.boolean().optional(),
  workingHours: z.object({
    days: z.array(z.number().int().min(0).max(6)).max(7),
    from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  }).optional(),
  timezone: z.string().max(64).refine(isTimezone, "المنطقة الزمنية غير صالحة").optional(),
});

responderRouter.patch("/profile", requireAuth, route(async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  await getSubscription(req.user!.id);
  // switches of features the plan does not include stay off (turning one off is always allowed)
  {
    const { limits } = await responderAccess(req.user!.id);
    if ((parsed.data.followUpEnabled && !limits.followUps) || (parsed.data.mediaUnderstanding && !limits.media) || (parsed.data.storyMentionReply?.trim() && !limits.storyMention)) {
      return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
    }
  }
  const merged = { ...parsed.data };
  const current = await prisma.responderSubscription.findUniqueOrThrow({ where: { userId: req.user!.id } });
  const mode = merged.fallbackMode ?? current.fallbackMode;
  const reply = merged.fallbackReply ?? current.fallbackReply;
  if (mode === "TEMPLATE" && !reply?.trim()) return sendError(res, 400, "BAD_REQUEST", "اكتب نص الرد الاحتياطي");
  const sub = await prisma.responderSubscription.update({ where: { userId: req.user!.id }, data: merged });
  res.json({ businessDescription: sub.businessDescription, tone: sub.tone, fallbackMode: sub.fallbackMode, fallbackReply: sub.fallbackReply, hideWords: sub.hideWords, enabled: sub.enabled, ...conversationSettings(sub) });
}));

// The last 30 days at a glance: what was answered, what waits for a person, what failed.
responderRouter.get("/stats", requireAuth, route(async (req, res) => {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const where = { userId: req.user!.id, createdAt: { gte: since }, byOwner: false };
  const [groups, usage, unmatchedCount, unmatchedSamples] = await Promise.all([
    prisma.responderInteraction.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.responderInteraction.groupBy({ by: ["matchedRuleId"], where: { ...where, matchedRuleId: { not: null } }, _count: { _all: true }, orderBy: { _count: { matchedRuleId: "desc" } }, take: 5 }),
    prisma.responderInteraction.count({ where: { ...where, noMatchingRule: true } }),
    prisma.responderInteraction.findMany({ where: { ...where, noMatchingRule: true }, orderBy: { createdAt: "desc" }, take: 5, select: { message: true, createdAt: true } }),
  ]);
  const count = (status: string) => groups.find((g) => g.status === status)?._count._all ?? 0;
  const rules = await prisma.responderRule.findMany({ where: { id: { in: usage.map((x) => x.matchedRuleId!).filter(Boolean) }, userId: req.user!.id }, select: { id: true, name: true } });
  const report = await richStats(req.user!.id, since);
  const lang = resolveLanguage(req);
  const byAccount = report.byAccount.map((a) => ({ ...a, name: a.name === a.channel ? translateText(a.name, lang) : a.name, channel: translateText(a.channel, lang) }));
  res.json({ ...report, byAccount, days: 30, sent: count("SENT"), needsReview: count("NEEDS_REVIEW"), failed: count("FAILED"), skipped: count("SKIPPED"), topRules: usage.map((x) => ({ id: x.matchedRuleId, name: rules.find((r) => r.id === x.matchedRuleId)?.name ?? "Deleted rule", count: x._count._all })), unmatchedCount, unmatchedSamples });
}));

/* ---------------- channels & connections ---------------- */

responderRouter.get("/channels", requireAuth, route(async (req, res) => {
  const lang = resolveLanguage(req);
  const all = await prisma.socialChannel.findMany({ where: { isEnabled: true }, orderBy: { createdAt: "asc" } });
  const noWhatsapp = await whatsappBlockedFor(req.user!.id);
  const channels = all
    .filter((c) => !(noWhatsapp && (c.driver === "WHATSAPP" || c.key === "whatsapp")) && (c.driver !== "YOUTUBE" || youtubeConnectableFor(req.user!.role)))
    .sort((a, b) => Number(b.driver === "FACEBOOK") - Number(a.driver === "FACEBOOK")); // Facebook first (owner 2026-12-21)
  res.json(
    channels.map((c) => ({
      id: c.id,
      key: c.key,
      name: translateText(c.name, lang),
      connectable: c.driver !== "META_PENDING" && (!isMetaDriver(c.driver) || metaOpenFor(req.user!.role)),
      driver: c.driver,
      fields: CREDENTIAL_FIELDS[c.driver].map((f) => ({ ...f, label: translateText(f.label, lang) })),
    })),
  );
}));

responderRouter.get("/connections", requireAuth, route(async (req, res) => {
  const list = await prisma.channelConnection.findMany({
    where: { userId: req.user!.id },
    include: { channel: { select: { name: true, driver: true } } },
    orderBy: { createdAt: "desc" },
  });
  const base = process.env.PUBLIC_BASE_URL ?? "";
  res.json(
    list.map((c) => ({
      id: c.id,
      channel: translateText(c.channel.name, resolveLanguage(req)),
      externalAccountId: c.externalAccountId,
      accountName: c.accountName,
      isActive: c.isActive,
      driver: c.channel.driver,
      supportsPosts: c.channel.driver === "FACEBOOK" || c.channel.driver === "INSTAGRAM" || c.channel.driver === "YOUTUBE",
      // Only generic-webhook users need the URL (they paste it into the other platform); Telegram sets it itself.
      hookUrl: c.channel.driver === "GENERIC_WEBHOOK" ? `${base}/hooks/${c.hookToken}` : null,
      // the line the owner pastes into their website
      embedCode: c.channel.driver === "WEBCHAT" ? `<script src="${base}/widget.js" data-key="${c.hookToken}" async></script>` : null,
    })),
  );
}));

const connectSchema = z.object({ channelId: z.string().uuid(), credentials: z.record(z.string(), z.string()) });

responderRouter.post("/connections", requireAuth, route(async (req, res) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const channel = await prisma.socialChannel.findUnique({ where: { id: parsed.data.channelId } });
  if (!channel || !channel.isEnabled) return sendError(res, 404, "NOT_FOUND", "القناة غير متاحة");
  if (channel.driver === "WHATSAPP" && (await whatsappBlockedFor(req.user!.id))) return sendError(res, 403, "WHATSAPP_NOT_AVAILABLE", WHATSAPP_RESTRICTED_MESSAGE);
  if (isMetaDriver(channel.driver) && !metaOpenFor(req.user!.role)) return sendError(res, 403, "META_NOT_OPEN", channel.driver === "WHATSAPP" ? META_WHATSAPP_NOT_OPEN_MESSAGE : META_NOT_OPEN_MESSAGE);

  const access = await responderAccess(req.user!.id);
  if (channel.driver === "WEBCHAT" && !access.limits.widget) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  const limit = access.maxConnections;
  if (limit !== null && (await prisma.channelConnection.count({ where: { userId: req.user!.id, channel: { driver: channel.driver } } })) >= limit) {
    return sendError(res, 409, "PLAN_CONNECTION_LIMIT", "وصلت إلى حد باقتك من الحسابات المربوطة من هذا النوع. احذف حساباً أو اختر باقة أكبر", { limit });
  }

  const driver = drivers[channel.driver];
  const invalid = driver.validateCredentials(parsed.data.credentials);
  if (invalid) return sendError(res, 400, "BAD_REQUEST", invalid);

  const hookToken = crypto.randomBytes(24).toString("hex");
  const ctx = { credentials: parsed.data.credentials, hookToken, channelConfig: channel.config as Record<string, any> };
  let externalAccountId: string | undefined;
  let accountName: string | undefined;
  try {
    const registered = await driver.register?.(ctx);
    externalAccountId = registered?.externalAccountId;
    accountName = registered?.accountName;
  } catch (err) {
    return sendError(res, 400, "CHANNEL_CONNECT_FAILED", err instanceof Error ? err.message : "تعذّر ربط القناة");
  }

  const isMeta = isMetaDriver(channel.driver);
  if (isMeta && externalAccountId) {
    // One Meta page/account can feed only one connection, otherwise a comment would be answered twice.
    const taken = await prisma.channelConnection.findFirst({ where: { externalAccountId, channel: { driver: channel.driver } } });
    if (taken) return sendError(res, 409, "CONFLICT", "هذا الحساب مربوط من قبل");
  }

  const connection = await prisma.channelConnection.create({
    data: {
      userId: req.user!.id,
      channelId: channel.id,
      credentialsEnc: encryptJson(parsed.data.credentials),
      externalAccountId,
      accountName,
      hookToken,
    },
  });
  res.status(201).json({ id: connection.id, externalAccountId: connection.externalAccountId });
}));

responderRouter.patch("/connections/:id", requireAuth, route(async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.channelConnection.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Connection not found");
  const updated = await prisma.channelConnection.update({ where: { id: existing.id }, data: { isActive: parsed.data.isActive, ...(parsed.data.isActive && !existing.isActive ? { pollSince: new Date() } : {}) } });
  forgetYoutubeConnections();
  res.json({ id: updated.id, isActive: updated.isActive });
}));

// Deleting a connection also deletes the conversations recorded through it, and stops the platform sending its events.
responderRouter.delete("/connections/:id", requireAuth, route(async (req, res) => {
  const existing = await prisma.channelConnection.findUnique({ where: { id: req.params.id }, include: { channel: true } });
  if (!existing || existing.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Connection not found");
  const driver = drivers[existing.channel.driver];
  try {
    const credentials = decryptJson<Record<string, string>>(existing.credentialsEnc);
    // WhatsApp subscribes a whole business account: it stays subscribed while another of its numbers is connected.
    const shared = existing.channel.driver === "WHATSAPP" && (await prisma.channelConnection.findMany({ where: { id: { not: existing.id }, channel: { driver: "WHATSAPP" } }, select: { credentialsEnc: true } }))
      .some((other) => decryptJson<Record<string, string>>(other.credentialsEnc).wabaId === credentials.wabaId);
    if (!shared) await driver.unregister?.({
      credentials,
      hookToken: existing.hookToken,
      channelConfig: existing.channel.config as Record<string, any>,
    });
  } catch {
    // the platform may already have forgotten the account: the connection goes anyway
  }
  await prisma.$transaction([
    prisma.responderInteraction.deleteMany({ where: { connectionId: existing.id } }),
    prisma.channelConnection.delete({ where: { id: existing.id } }),
  ]);
  forgetYoutubeConnections();
  res.json({ deleted: true });
}));

// Recent posts of a connected Facebook/Instagram account, so a rule can be limited to specific ones.
responderRouter.get("/connections/:id/posts", requireAuth, route(async (req, res) => {
  const connection = await prisma.channelConnection.findUnique({ where: { id: req.params.id }, include: { channel: true } });
  if (!connection || connection.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Connection not found");
  const driver = drivers[connection.channel.driver];
  if (!driver.listPosts) return sendError(res, 400, "BAD_REQUEST", "هذه القناة لا تحتوي على منشورات");
  try {
    res.json(
      await driver.listPosts({
        credentials: decryptJson(connection.credentialsEnc),
        hookToken: connection.hookToken,
        channelConfig: connection.channel.config as Record<string, any>,
      }),
    );
  } catch (err) {
    return sendError(res, 502, "BAD_GATEWAY", err instanceof Error ? err.message : "تعذّر جلب المنشورات");
  }
}));

/* ---------------- ready-made rules ---------------- */

// In the reader's language: the owner edits them and they become the replies customers get.
responderRouter.get("/templates", requireAuth, route(async (req, res) => {
  const lang = resolveLanguage(req);
  const say = (text: string) => translateText(text, lang);
  res.json(
    RESPONDER_TEMPLATES.map((group) => ({
      key: group.key,
      title: say(group.title),
      rules: group.rules.map((r) => ({
        name: say(r.name),
        keywords: say(r.keywords).split(/[,،]/).map((k) => k.trim()).filter(Boolean),
        reply: say(r.reply),
        privateReply: r.privateReply ? say(r.privateReply) : "",
      })),
    })),
  );
}));

/* ---------------- rules ---------------- */

const ruleSchema = z.object({
  name: z.string().min(1).max(80),
  keywords: z.array(z.string().trim().min(1)).min(1).max(30),
  mode: z.enum(["FIXED", "AI"]).default("FIXED"),
  replyTemplate: z.string().max(1000).default(""),
  replyVariants: z.array(z.string().trim().min(1).max(1000)).max(5).default([]),
  aiInstructions: z.string().max(1000).default(""),
  channelId: z.string().uuid().nullable().optional(),
  postIds: z.array(z.string().min(1).max(100)).max(30).default([]),
  appliesTo: z.enum(["ALL", "COMMENT", "MESSAGE"]).default("ALL"),
  privateReply: z.string().max(1000).default(""),
  // The general reply for unmatched comments on the rule's posts (owner 2026-12-22): on by default.
  generalReplyEnabled: z.boolean().default(true),
  generalReplyPublic: z.string().max(1000).default(DEFAULT_GENERAL_REPLY_PUBLIC),
  generalReplyPrivate: z.string().max(1000).default(DEFAULT_GENERAL_REPLY_PRIVATE),
  // Messenger and Instagram cut a button's title at 20 characters.
  buttons: z.array(z.string().trim().min(1).max(20)).max(3).default([]),
  priority: z.number().int().min(-1000).max(1000).default(0),
  isActive: z.boolean().default(true),
});

/** A limited plan (free: 5 posts) may not spread its rules over more distinct posts than that. */
async function postsWithinLimit(userId: string, postIds: string[], exceptRuleId?: string): Promise<boolean> {
  const { limits } = await responderAccess(userId);
  if (limits.posts === null) return true;
  const others = await prisma.responderRule.findMany({ where: { userId, ...(exceptRuleId ? { id: { not: exceptRuleId } } : {}) }, select: { postIds: true } });
  return new Set([...others.flatMap((r) => r.postIds), ...postIds]).size <= limits.posts;
}

responderRouter.get("/rules", requireAuth, route(async (req, res) => {
  res.json(await prisma.responderRule.findMany({ where: { userId: req.user!.id }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }] }));
}));

responderRouter.post("/rules", requireAuth, route(async (req, res) => {
  const parsed = ruleSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  {
    const { limits } = await responderAccess(req.user!.id);
    if (limits.rules !== null && (await prisma.responderRule.count({ where: { userId: req.user!.id } })) >= limits.rules) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  }
  if (!(await postsWithinLimit(req.user!.id, parsed.data.postIds))) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  if (parsed.data.mode === "FIXED" && !parsed.data.replyTemplate.trim() && !parsed.data.privateReply.trim()) {
    return sendError(res, 400, "BAD_REQUEST", "اكتب نص الرد الثابت");
  }
  if ((await prisma.responderRule.count({ where: { userId: req.user!.id } })) >= 50) {
    return sendError(res, 409, "CONFLICT", "وصلت الحد الأقصى (50 قاعدة)");
  }
  const rule = await prisma.responderRule.create({ data: { ...parsed.data, userId: req.user!.id } });
  res.status(201).json(rule);
}));

responderRouter.patch("/rules/:id", requireAuth, route(async (req, res) => {
  // Defaults in ruleSchema belong to creation only. Zod keeps them inside .partial(), so repeat
  // these fields as optional here or a tiny edit would clear existing rule settings.
  const parsed = ruleSchema.partial().extend({
    mode: z.enum(["FIXED", "AI"]).optional(),
    replyTemplate: z.string().max(1000).optional(),
    replyVariants: z.array(z.string().trim().min(1).max(1000)).max(5).optional(),
    aiInstructions: z.string().max(1000).optional(),
    postIds: z.array(z.string().min(1).max(100)).max(30).optional(),
    appliesTo: z.enum(["ALL", "COMMENT", "MESSAGE"]).optional(),
    privateReply: z.string().max(1000).optional(),
    generalReplyEnabled: z.boolean().optional(),
    generalReplyPublic: z.string().max(1000).optional(),
    generalReplyPrivate: z.string().max(1000).optional(),
    buttons: z.array(z.string().trim().min(1).max(20)).max(3).optional(),
    priority: z.number().int().min(-1000).max(1000).optional(),
    isActive: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const existing = await prisma.responderRule.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Rule not found");
  if (parsed.data.postIds && !(await postsWithinLimit(req.user!.id, parsed.data.postIds, existing.id))) return sendError(res, 403, "PLAN_LIMIT", PLAN_LIMIT_MESSAGE);
  res.json(await prisma.responderRule.update({ where: { id: existing.id }, data: parsed.data }));
}));

responderRouter.delete("/rules/:id", requireAuth, route(async (req, res) => {
  const existing = await prisma.responderRule.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Rule not found");
  await prisma.responderRule.delete({ where: { id: existing.id } });
  res.json({ id: existing.id });
}));

/* ---------------- inbox ---------------- */

responderRouter.get("/inbox", requireAuth, route(async (req, res) => {
  const status = z.enum(["SENT", "NEEDS_REVIEW", "FAILED", "SKIPPED"]).optional().safeParse(req.query.status);
  const list = await prisma.responderInteraction.findMany({
    where: { userId: req.user!.id, byOwner: false, ...(status.success && status.data ? { status: status.data } : {}) },
    include: { connection: { select: { channel: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json(list.map((i) => ({ ...i, message: messageFor(i.message, resolveLanguage(req)), channel: translateText(i.connection.channel.name, resolveLanguage(req)), connection: undefined })));
}));

// A person answers a message the responder held back (complaints, failed sends, AI unavailable).
responderRouter.post("/inbox/:id/send", requireAuth, route(async (req, res) => {
  const parsed = z.object({ reply: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  const item = await prisma.responderInteraction.findUnique({
    where: { id: req.params.id },
    include: { connection: { include: { channel: true } } },
  });
  if (!item || item.userId !== req.user!.id) return sendError(res, 404, "NOT_FOUND", "Message not found");
  if (item.status !== "NEEDS_REVIEW" && item.status !== "FAILED") {
    return sendError(res, 409, "CONFLICT", "هذه الرسالة ليست بانتظار رد");
  }
  const sub = await getSubscription(req.user!.id);
  if (!sub.enabled) return sendError(res, 403, "FORBIDDEN", "المجيب الآلي متوقف من إعداداتك");
  if (!(await responderAccess(req.user!.id)).allowed) return sendError(res, 403, "BASIC_PLAN_REQUIRED", "يجب أن تكون لديك خطة فعّالة لترد على الرسائل");

  try {
    await sendThroughConnection(item.connection, parsed.data.reply, item.conversationRef);
  } catch (err) {
    return sendError(res, 502, "SEND_FAILED", err instanceof Error ? err.message : "تعذّر الإرسال");
  }
  const updated = await prisma.responderInteraction.update({
    where: { id: item.id },
    data: { status: "SENT", reply: parsed.data.reply, reason: null, staffId: req.staffActor?.staff.id ?? null },
  });
  if (isDirect(item.conversationRef)) {
    const contact = await prisma.responderContact.findUnique({ where: { connectionId_conversationRef: { connectionId: item.connectionId, conversationRef: item.conversationRef } } });
    if (contact) await pauseAfterOwnerWrote(contact, sub.pauseHours, "REPLY");
  }
  res.json(updated);
}));
