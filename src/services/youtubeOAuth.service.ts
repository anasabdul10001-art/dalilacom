import crypto from "crypto";
import { prisma } from "../prisma";
import { decryptJson, encryptJson } from "./crypto.service";
import { responderAccess } from "./responderPlan.service";
import { exchangeYoutubeCode, myChannel, revokeYoutube, youtubeClientId, youtubeClientSecret } from "./youtubeApi";
import { forgetYoutubeConnections } from "./youtubePoll.service";

/**
 * "Sign in with Google" for connecting a YouTube channel to the auto-responder.
 *
 * YouTube's developer policies (III.E.3, III.I.2) allow automatic comments only with the channel owner's prior, specific
 * and express consent. So Google's own permission is not enough: what came back from Google is kept (encrypted) for a few
 * minutes, our page says exactly what will be posted in the channel's name and for which Dalilacom account, and the
 * connection is made only when the person presses "I agree".
 *
 * Uses the Google app of "Continue with Google" (GOOGLE_CLIENT_ID / _SECRET) unless YOUTUBE_CLIENT_ID / _SECRET are set.
 * Until Google has verified the app for this permission only admins see it; YOUTUBE_PUBLIC_ACCESS=true opens it to all.
 */
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
const TTL_MS = 15 * 60 * 1000;

export class YoutubeLinkError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

export const youtubeConfigured = (): boolean => Boolean(youtubeClientId() && youtubeClientSecret());
export const youtubeOpenFor = (role: string | undefined): boolean => process.env.YOUTUBE_PUBLIC_ACCESS === "true" || role === "ADMIN";
export const youtubeConnectableFor = (role: string | undefined): boolean => youtubeConfigured() && youtubeOpenFor(role);
export const youtubeRedirectUri = (): string => `${(process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, "")}/responder/youtube/oauth/callback`;

/* ---------------- signed values: who started, and which pending link a form belongs to ---------------- */

const sign = (purpose: string, value: string) => crypto.createHmac("sha256", youtubeClientSecret() ?? "").update(`youtube-${purpose}|${value}`).digest("base64url");
function matches(expected: string, given: unknown): boolean {
  return typeof given === "string" && given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function youtubeState(userId: string, web: boolean): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, t: Date.now(), n: crypto.randomBytes(8).toString("hex"), w: web })).toString("base64url");
  return `${payload}.${sign("state", payload)}`;
}

export function readYoutubeState(state: unknown): { userId: string; web: boolean } | null {
  if (typeof state !== "string") return null;
  const [payload, signature] = state.split(".");
  if (!payload || !youtubeClientSecret() || !matches(sign("state", payload), signature)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; t?: unknown; w?: unknown };
    if (typeof data.u !== "string" || typeof data.t !== "number" || Date.now() - data.t > TTL_MS) return null;
    return { userId: data.u, web: data.w === true };
  } catch {
    return null;
  }
}

export const pendingSignature = (sessionId: string, web: boolean) => sign("confirm", `${sessionId}|${web ? 1 : 0}`);
export const pendingSignatureValid = (sessionId: string, web: boolean, given: unknown) => matches(pendingSignature(sessionId, web), given);

export function youtubeDialogUrl(state: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: youtubeClientId() ?? "",
    redirect_uri: youtubeRedirectUri(),
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline", // a refresh token: comments are read while the owner is away
    prompt: "consent select_account",
    state,
  }).toString()}`;
}

/* ---------------- from "signed in with Google" to "agreed and connected" ---------------- */

interface Pending { youtube: { channelId: string; title: string; handle?: string; refreshToken: string } }

export async function preparePendingLink(userId: string, code: string): Promise<{ sessionId: string; channelTitle: string }> {
  const tokens = await exchangeYoutubeCode(code, youtubeRedirectUri());
  if (!tokens.scope.split(" ").includes(YOUTUBE_SCOPE)) throw new YoutubeLinkError("YOUTUBE_SCOPE_MISSING", "لم تُمنح صلاحية إدارة التعليقات. ابدأ من جديد وضع علامة على الصلاحية المطلوبة");
  if (!tokens.refreshToken) throw new YoutubeLinkError("YOUTUBE_NO_REFRESH", "لم يمنحنا غوغل إذنًا دائمًا. ابدأ من جديد");
  const channel = await myChannel({ accessToken: tokens.accessToken });
  if (!channel) {
    await revokeYoutube(tokens.refreshToken);
    throw new YoutubeLinkError("YOUTUBE_NO_CHANNEL", "لا توجد قناة يوتيوب في هذا الحساب. اختر الحساب الذي يدير قناتك");
  }
  const payload: Pending = { youtube: { channelId: channel.id, title: channel.title, handle: channel.handle, refreshToken: tokens.refreshToken } };
  const session = await prisma.metaOAuthSession.create({ data: { userId, pagesEnc: encryptJson(payload), expiresAt: new Date(Date.now() + TTL_MS) } });
  return { sessionId: session.id, channelTitle: channel.title };
}

/** The person agreed: makes the connection and uses the pending link up, so a second press does nothing. */
export async function confirmPendingLink(sessionId: string): Promise<{ id: string; title: string }> {
  const gone = () => new YoutubeLinkError("SESSION_INVALID", "انتهت صلاحية الربط — ارجع وجرّب من جديد", 409);
  const session = await prisma.metaOAuthSession.findUnique({ where: { id: sessionId } });
  if (!session || session.consumedAt || session.expiresAt.getTime() < Date.now()) throw gone();
  const pending = decryptJson<Partial<Pending>>(session.pagesEnc).youtube;
  if (!pending) throw gone();

  const channel = await prisma.socialChannel.findFirst({ where: { driver: "YOUTUBE", isEnabled: true } });
  if (!channel) throw new YoutubeLinkError("CHANNEL_UNAVAILABLE", "هذه القناة غير متاحة", 404);
  // One YouTube channel feeds exactly one connection, otherwise a comment would be answered twice.
  if (await prisma.channelConnection.findFirst({ where: { externalAccountId: pending.channelId, channel: { driver: "YOUTUBE" } } })) {
    throw new YoutubeLinkError("CONFLICT", "هذا الحساب مربوط من قبل", 409);
  }
  const limit = (await responderAccess(session.userId)).maxConnections;
  if (limit !== null && (await prisma.channelConnection.count({ where: { userId: session.userId, channel: { driver: "YOUTUBE" } } })) >= limit) {
    throw new YoutubeLinkError("PLAN_CONNECTION_LIMIT", "وصلت إلى حد باقتك من الحسابات المربوطة من هذا النوع. احذف حساباً أو اختر باقة أكبر", 409);
  }

  const now = new Date();
  // the encrypted copy of the permission is wiped from the pending link at the same moment
  const used = await prisma.metaOAuthSession.updateMany({ where: { id: sessionId, consumedAt: null }, data: { consumedAt: now, pagesEnc: encryptJson({}) } });
  if (!used.count) throw gone();
  const connection = await prisma.channelConnection.create({
    data: {
      userId: session.userId,
      channelId: channel.id,
      // consentAt: when the owner agreed to automatic replies in the channel's name
      credentialsEnc: encryptJson({ channelId: pending.channelId, refreshToken: pending.refreshToken, consentAt: now.toISOString() }),
      externalAccountId: pending.channelId,
      accountName: pending.title || pending.handle || null,
      hookToken: crypto.randomBytes(24).toString("hex"),
      pollSince: now,
    },
  });
  forgetYoutubeConnections();
  return { id: connection.id, title: pending.title };
}

/**
 * For deleting an account: reads its YouTube permissions now, and returns what gives them back to Google and stops the
 * reading once the account is gone. Best effort.
 */
export async function youtubeRelease(userId: string): Promise<() => void> {
  const rows = await prisma.channelConnection.findMany({ where: { userId, channel: { driver: "YOUTUBE" } }, select: { credentialsEnc: true } });
  return () => {
    if (!rows.length) return;
    forgetYoutubeConnections();
    for (const row of rows) {
      try { void revokeYoutube(decryptJson<Record<string, string>>(row.credentialsEnc).refreshToken); } catch { /* unreadable: nothing to give back */ }
    }
  };
}
