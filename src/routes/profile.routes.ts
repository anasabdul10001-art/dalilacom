import { route } from "../lib/asyncRoute";
import express, { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { sendError, sendValidationError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { avatarUrl } from "../lib/profile";
import { isSupportedLanguage } from "../lib/languages";
import bcrypt from "bcryptjs";
import { anonymizeAccount } from "../services/accountDeletion.service";
import { exportPersonalData } from "../services/dataExport.service";
import { gdprStrict, TERMS_VERSION } from "../lib/consent";

import { sniffImageMime } from "../lib/image";
import { SellerPaymentProvider } from "@prisma/client";
import { SYRIA_ONLY_MESSAGE, viewerInSyria } from "../services/syriaOnly.service";

export const profileRouter = Router();

const sellerPaymentMethodsSchema = z.object({ methods: z.array(z.object({
  provider: z.nativeEnum(SellerPaymentProvider),
  recipientName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().min(5).max(40),
  isEnabled: z.boolean().default(true),
})).max(3).refine((methods) => new Set(methods.map((method) => method.provider)).size === methods.length, "لا تكرر وسيلة الدفع") });

// Account owner only: payout details are private and never shown on public profiles. Every payout service here is Syrian,
// so outside Syria the list is empty and available is false (saved ones stay stored, untouched, until the person is in Syria).
profileRouter.get("/payment-methods", requireAuth, route(async (req, res) => {
  if (!(await viewerInSyria(req, req.user!.id))) return res.json({ methods: [], available: false });
  const methods = await prisma.sellerPaymentMethod.findMany({ where: { userId: req.user!.id }, orderBy: { provider: "asc" } });
  res.json({ methods, available: true });
}));

profileRouter.put("/payment-methods", requireAuth, route(async (req, res) => {
  const parsed = sellerPaymentMethodsSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const userId = req.user!.id;
  if (!(await viewerInSyria(req, userId))) return sendError(res, 403, "SYRIA_ONLY", SYRIA_ONLY_MESSAGE);
  const methods = await prisma.$transaction(async (tx) => {
    await tx.sellerPaymentMethod.deleteMany({ where: { userId } });
    if (parsed.data.methods.length) await tx.sellerPaymentMethod.createMany({ data: parsed.data.methods.map((method) => ({ ...method, userId })) });
    return tx.sellerPaymentMethod.findMany({ where: { userId }, orderBy: { provider: "asc" } });
  });
  res.json({ methods, available: true });
}));

const MAX_AVATAR_BYTES = 300 * 1024; // the apps downscale to ~512px before upload, so this is generous

async function profileOf(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, email: true, isEmailVerified: true, phone: true, fullName: true, role: true, bio: true, language: true, countryCode: true, cityId: true, vatNumber: true, avatarUpdatedAt: true },
  });
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.isEmailVerified,
    phone: user.phone,
    fullName: user.fullName,
    role: user.role,
    bio: user.bio,
    language: user.language,
    countryCode: user.countryCode,
    cityId: user.cityId,
    vatNumber: user.vatNumber,
    avatarUrl: avatarUrl(user.id, user.avatarUpdatedAt),
  };
}

profileRouter.get("/me", requireAuth, route(async (req, res) => {
  res.json(await profileOf(req.user!.id));
}));

const deleteAccountSchema = z.object({ confirm: z.literal(true), password: z.string().optional() });

/**
 * "Delete my account": everything personal is removed at once (see accountDeletion.service) and every session ends. A
 * password account must repeat its password; an account that signs in through Google/Facebook has none to repeat.
 */
profileRouter.delete("/me", requireAuth, route(async (req, res) => {
  const parsed = deleteAccountSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { passwordHash: true, socialIdentities: { select: { id: true } } } });
  if (user.socialIdentities.length === 0) {
    if (!parsed.data.password || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
      // 403, not 401: a wrong password here must not look like an expired session (the apps sign out on 401)
      return sendError(res, 403, "WRONG_PASSWORD", "كلمة السر غير صحيحة");
    }
  }
  await anonymizeAccount(req.user!.id);
  res.json({ ok: true });
}));

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  bio: z.string().trim().max(500).nullable().optional(),
  // The language push notifications and emails are written in (set by the app when the user switches).
  language: z.string().refine(isSupportedLanguage, "unsupported language").optional(),
  // Drives per-country pricing and the VAT rate on invoices (sections 64/58). ISO-2, e.g. "DE".
  countryCode: z.string().trim().length(2).toUpperCase().nullable().optional(),
  cityId: z.string().uuid().nullable().optional(),
  vatNumber: z.string().trim().max(30).nullable().optional(),
  // Digits with an optional leading + (spaces and dashes are ignored); another account may not use the same number.
  phone: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, ""))
    .refine((value) => value === "" || /^\+?\d{6,15}$/.test(value), "رقم الهاتف غير صالح")
    .nullable()
    .optional(),
});

profileRouter.patch("/me", requireAuth, route(async (req, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { fullName, bio, language, countryCode, cityId, vatNumber, phone } = parsed.data;
  if (phone) {
    const taken = await prisma.user.findFirst({ where: { phone, id: { not: req.user!.id } }, select: { id: true } });
    if (taken) return sendError(res, 409, "PHONE_IN_USE", "رقم الهاتف مستعمل في حساب آخر");
  }
  await prisma.user.update({
    where: { id: req.user!.id },
    data: {
      ...(phone !== undefined ? { phone: phone || null } : {}),
      ...(fullName !== undefined ? { fullName } : {}),
      ...(bio !== undefined ? { bio: bio || null } : {}),
      ...(language !== undefined ? { language } : {}),
      ...(countryCode !== undefined ? { countryCode: countryCode || null } : {}),
      ...(cityId !== undefined ? { cityId: cityId || null } : {}),
      ...(vatNumber !== undefined ? { vatNumber: vatNumber || null } : {}),
    },
  });
  res.json(await profileOf(req.user!.id));
}));

// The photo is sent as the raw image bytes (not JSON/base64) — smaller and no parser limits to raise.
profileRouter.put(
  "/avatar",
  requireAuth,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: MAX_AVATAR_BYTES }),
  route(async (req, res) => {
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return sendError(res, 415, "UNSUPPORTED_MEDIA", "أرسل الصورة بصيغة JPEG أو PNG أو WebP");
    }
    const mime = sniffImageMime(body);
    if (!mime) return sendError(res, 415, "UNSUPPORTED_MEDIA", "الملف ليس صورة صالحة (JPEG أو PNG أو WebP)");
    const now = new Date();
    await prisma.$transaction([
      prisma.userAvatar.upsert({
        where: { userId: req.user!.id },
        update: { mime, data: body },
        create: { userId: req.user!.id, mime, data: body },
      }),
      prisma.user.update({ where: { id: req.user!.id }, data: { avatarUpdatedAt: now } }),
    ]);
    res.json(await profileOf(req.user!.id));
  }),
);

// The app reports where the person is while they use the map (location allowed). Stored rounded to ~1 km — enough for a
// shop's "within 5 km" announcement, not enough to follow anyone. DELETE forgets it.
const locationSchema = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), consent: z.literal(true).optional() });
const roundCoarse = (n: number) => Math.round(n * 100) / 100;

profileRouter.put("/location", requireAuth, route(async (req, res) => {
  const parsed = locationSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const current = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { locationConsentAt: true } });
  if (gdprStrict() && !current.locationConsentAt && parsed.data.consent !== true) {
    return sendError(res, 403, "LOCATION_CONSENT_REQUIRED", "يجب أن توافق صراحةً على استخدام موقعك أولًا");
  }
  await prisma.user.update({
    where: { id: req.user!.id },
    data: {
      lastLatitude: roundCoarse(parsed.data.latitude), lastLongitude: roundCoarse(parsed.data.longitude), locationUpdatedAt: new Date(),
      ...(parsed.data.consent === true && !current.locationConsentAt ? { locationConsentAt: new Date() } : {}),
    },
  });
  res.json({ ok: true });
}));

// The place the person set (rounded as stored), so the map under the switch starts where the pin was.
profileRouter.get("/location", requireAuth, route(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { lastLatitude: true, lastLongitude: true } });
  res.json({ location: u && u.lastLatitude != null && u.lastLongitude != null ? { latitude: u.lastLatitude, longitude: u.lastLongitude } : null });
}));

profileRouter.delete("/location", requireAuth, route(async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { lastLatitude: null, lastLongitude: null, locationUpdatedAt: null, locationConsentAt: null } }); // forgetting the place also withdraws the consent
  res.json({ ok: true });
}));

/* ---------------- GDPR (section 65): consent and right of access ---------------- */

profileRouter.get("/consent", requireAuth, route(async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { termsAcceptedAt: true, termsVersion: true, locationConsentAt: true } });
  res.json({ currentTermsVersion: TERMS_VERSION, terms: { acceptedAt: u.termsAcceptedAt, version: u.termsVersion, upToDate: u.termsVersion === TERMS_VERSION }, location: { consentAt: u.locationConsentAt } });
}));

const consentSchema = z.object({ terms: z.literal(true).optional(), location: z.boolean().optional() });

// Accept the current terms (existing accounts and new versions) and/or give or withdraw consent to use the location.
profileRouter.put("/consent", requireAuth, route(async (req, res) => {
  const parsed = consentSchema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const { terms, location } = parsed.data;
  await prisma.user.update({
    where: { id: req.user!.id },
    data: {
      ...(terms ? { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION } : {}),
      ...(location === true ? { locationConsentAt: new Date() } : {}),
      ...(location === false ? { locationConsentAt: null, lastLatitude: null, lastLongitude: null, locationUpdatedAt: null } : {}),
    },
  });
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { termsAcceptedAt: true, termsVersion: true, locationConsentAt: true } });
  res.json({ terms: { acceptedAt: u.termsAcceptedAt, version: u.termsVersion }, location: { consentAt: u.locationConsentAt } });
}));

// "Download my data": everything held about the person, as a JSON file.
profileRouter.get("/export", requireAuth, route(async (req, res) => {
  const data = await exportPersonalData(req.user!.id);
  res.setHeader("Content-Disposition", 'attachment; filename="dalilacom-my-data.json"');
  res.json(data);
}));

profileRouter.delete("/avatar", requireAuth, route(async (req, res) => {
  await prisma.$transaction([
    prisma.userAvatar.deleteMany({ where: { userId: req.user!.id } }),
    prisma.user.update({ where: { id: req.user!.id }, data: { avatarUpdatedAt: null } }),
  ]);
  res.json(await profileOf(req.user!.id));
}));

// Public by account id (ids are random UUIDs, and a profile photo is meant to be seen by other people).
profileRouter.get("/avatar/:userId", route(async (req, res) => {
  const avatar = await prisma.userAvatar.findUnique({ where: { userId: req.params.userId } });
  if (!avatar) return sendError(res, 404, "NOT_FOUND", "No photo");
  res.set({
    "Content-Type": avatar.mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=86400", // the ?v= in avatarUrl changes with every new photo
    "Content-Disposition": "inline",
  });
  res.send(Buffer.from(avatar.data));
}));
