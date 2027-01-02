import crypto from "crypto";
import { ChannelDriver } from "@prisma/client";
import { prisma } from "../prisma";
import { decryptJson, encryptJson } from "./crypto.service";
import { drivers } from "./channels";
import { responderAccess } from "./responderPlan.service";

/**
 * "Log in with Facebook" for connecting a merchant's Page to the auto-responder (sections 7/23).
 *
 * The merchant never sees or pastes a Page token: we open Facebook's OAuth dialog, and this module
 * turns the returned `code` into the Pages they administer plus their Page tokens. The tokens are
 * only ever stored encrypted (crypto.service) and only ever travel in an Authorization header.
 *
 * Nothing here works without a Meta developer app: META_APP_ID and META_APP_SECRET must be set, and
 * the app must have the scopes below approved by Meta for real users. Until then the endpoints answer
 * META_NOT_CONFIGURED instead of pretending to connect.
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v21.0";
const SESSION_TTL_MINUTES = 15;
const STATE_TTL_MINUTES = 15;

/**
 * Messaging only for now: list the Pages, subscribe webhooks and answer direct messages. These three are the
 * permissions of the first App Review; asking merchants for anything Meta has not approved yet would only confuse
 * the dialog. Reading a Page's posts (pages_read_engagement) and answering comments (pages_manage_engagement next to
 * pages_read_user_content, from the app's "Manage everything on your Page" use case) belong to the second phase, and
 * so do the Instagram ones: they join via META_OAUTH_SCOPES, for the owner's testing now (admins get them below) and
 * for everyone once Meta approves them.
 */
const DEFAULT_SCOPES = [
  "pages_show_list",
  "pages_manage_metadata",
  "pages_messaging",
];

export interface MetaPage {
  id: string;
  name: string;
  pageAccessToken: string;
  instagramAccountId?: string;
  instagramUsername?: string;
}

/** A failure the route layer turns into a status code + error code instead of a 500. */
export class MetaOAuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const metaAppId = (): string | undefined => process.env.META_APP_ID || undefined;
export const metaAppSecret = (): string | undefined => process.env.META_APP_SECRET || undefined;

/** Both halves of the app are required; the secret alone only verifies webhooks. */
export function metaOAuthConfigured(): boolean {
  return Boolean(metaAppId() && metaAppSecret());
}

export function metaRedirectUri(): string {
  const explicit = process.env.META_OAUTH_REDIRECT_URI;
  if (explicit) return explicit;
  return `${(process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, "")}/responder/meta/oauth/callback`;
}

/**
 * Comment replies. The Meta app already has these two, but they are not part of the first App Review, so only an admin
 * (a role holder on the Meta app, who can use them without approval) is asked for them: the owner can build and test the
 * comment feature end to end now, and every other merchant keeps the messaging permissions only.
 */
const COMMENT_SCOPES = ["pages_read_engagement", "pages_manage_engagement", "pages_read_user_content"];

/**
 * Pages that belong to a business portfolio: Facebook can leave them out of /me/accounts, so they are listed through the
 * portfolio itself (businessPages below). Part of the first App Review together with the others (owner, 2026-11-28).
 */
const BUSINESS_SCOPE = "business_management";

/**
 * Instagram through the same Facebook login: read the account linked to the Page, and answer its direct messages and
 * comments. Added to the Meta app on 2026-11-28 and part of the same App Review.
 */
const INSTAGRAM_SCOPES = ["instagram_basic", "instagram_manage_messages", "instagram_manage_comments"];

/** Publishing scopes for post scheduling (owner, 2027-01-02). Not Meta-approved yet, so they are only
 *  requested when META_PUBLISHING_SCOPES=1 (owner testing / after approval). */
const PUBLISHING_SCOPES = ["pages_manage_posts", "instagram_content_publish"];

export function metaScopes(withInstagram = false): string[] {
  const override = process.env.META_OAUTH_SCOPES?.split(/[,\s]+/).filter(Boolean);
  // Facebook Login for Business only lets us read a granted Page (and its token) with pages_read_engagement, so every link
  // asks for it, even when META_OAUTH_SCOPES is set. (It is part of the App Review request anyway: comments need it.)
  // Replying to comments needs the other two comment permissions as well, so they are always asked for too.
  const base = override && override.length > 0 ? override : DEFAULT_SCOPES;
  // Until Meta approves the Instagram permissions, only some accounts are asked for them (instagramOpenFor in metaAccess.ts).
  return [...new Set([...base, ...COMMENT_SCOPES, BUSINESS_SCOPE, ...(withInstagram ? INSTAGRAM_SCOPES : []), ...(process.env.META_PUBLISHING_SCOPES === "1" ? PUBLISHING_SCOPES : [])])];
}

/** Where the browser sends the merchant back to at the end. The Android app registers this scheme. */
export function appDeepLink(params: Record<string, string> = {}, web = false): string {
  const query = new URLSearchParams(params).toString();
  // The web preview (/app/) is the other place a merchant can start from: send the browser back there, not to the phone app.
  if (web) return `/app/?${new URLSearchParams({ meta: "1", ...params }).toString()}`;
  // This must match the Android manifest; do not let a deploy setting turn a page link into an arbitrary URI scheme.
  const scheme = "dalilacom";
  return `${scheme}://responder/meta${query ? `?${query}` : ""}`;
}

/* ---------------- state: proves the callback belongs to the merchant who started the flow ---------------- */

function sign(value: string): string {
  return crypto.createHmac("sha256", metaAppSecret() ?? "").update(value).digest("base64url");
}

export function signState(userId: string, web = false): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, n: crypto.randomBytes(8).toString("hex"), t: Date.now(), ...(web ? { w: 1 } : {}) })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** Did the flow start from the web preview (so it must come back there)? Only meaningful for a state that verified. */
export function stateIsWeb(state: string | undefined): boolean {
  try {
    const data = JSON.parse(Buffer.from(String(state).split(".")[0], "base64url").toString("utf8")) as { w?: unknown };
    return data.w === 1;
  } catch {
    return false;
  }
}

/** Returns the userId the flow was started for, or null when the state is forged, altered or stale. */
export function verifyState(state: string | undefined): string | null {
  if (!state) return null;
  const [payload, signature] = state.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; t?: unknown };
    if (typeof data.u !== "string" || typeof data.t !== "number") return null;
    if (Date.now() - data.t > STATE_TTL_MINUTES * 60 * 1000) return null;
    return data.u;
  } catch {
    return null;
  }
}

/** The picker links live in a browser with no app token, so the handle + page are signed instead. */
export function signPickerToken(sessionId: string, pageId: string, driver: ChannelDriver): string {
  return sign(`${sessionId}|${pageId}|${driver}`);
}

export function verifyPickerToken(sessionId: string, pageId: string, driver: ChannelDriver, token: string | undefined): boolean {
  if (!token) return false;
  const expected = signPickerToken(sessionId, pageId, driver);
  return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

/* ---------------- Facebook itself ---------------- */

export function metaDialogUrl(userId: string, state: string = signState(userId), withInstagram = false): string {
  const params = new URLSearchParams({
    client_id: metaAppId() ?? "",
    redirect_uri: metaRedirectUri(),
    state,
    response_type: "code",
  });
  // An app that uses "Facebook Login for Business" can ask for its permissions through a saved configuration instead of a
  // scope list: META_LOGIN_CONFIG_ID plus META_LOGIN_USE_CONFIG=true switches to it. Off by default: the configuration
  // dialog answered "App not active" for this app while the plain scope dialog worked.
  if (process.env.META_LOGIN_CONFIG_ID && process.env.META_LOGIN_USE_CONFIG === "true") params.set("config_id", process.env.META_LOGIN_CONFIG_ID);
  else params.set("scope", metaScopes(withInstagram).join(","));
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

async function graphGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${path}?${new URLSearchParams(params).toString()}`;
  const res = await fetch(url);
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new MetaOAuthError("META_API_ERROR", `Meta: ${data?.error?.message ?? res.status}`, 502);
  return data as T;
}

const PAGE_FIELDS = "id,name,access_token,instagram_business_account{id,username}";

/** The Pages owned by the business portfolios this person manages. Best effort: a refusal leaves the other lists as they are. */
async function businessPages(userToken: string): Promise<any[]> {
  const found: any[] = [];
  try {
    const businesses = await graphGet<{ data?: { id?: string }[] }>("me/businesses", { fields: "id", limit: "25", access_token: userToken });
    for (const business of businesses.data ?? []) {
      if (!business?.id) continue;
      try {
        const owned = await graphGet<{ data?: any[] }>(`${business.id}/owned_pages`, { fields: PAGE_FIELDS, limit: "100", access_token: userToken });
        found.push(...(owned.data ?? []));
      } catch (err) {
        console.warn("[meta-oauth] portfolio Pages could not be listed:", business.id, err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    console.warn("[meta-oauth] business portfolios could not be listed:", err instanceof Error ? err.message : err);
  }
  return found;
}

/**
 * code -> short-lived user token -> long-lived user token -> the Pages that token administers.
 * Page tokens obtained from a long-lived user token do not expire on their own, which is what makes
 * this connection durable.
 */
export async function exchangeCodeForPages(code: string): Promise<{ pages: MetaPage[]; skipped: { id: string; name: string }[]; diag?: string }> {
  const appId = metaAppId();
  const appSecret = metaAppSecret();
  if (!appId || !appSecret) throw new MetaOAuthError("META_NOT_CONFIGURED", "تطبيق Meta غير مضبوط", 503);

  const short = await graphGet<{ access_token?: string }>("oauth/access_token", {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: metaRedirectUri(),
    code,
  });
  if (!short.access_token) throw new MetaOAuthError("META_TOKEN_EXCHANGE_FAILED", "تعذّر تبديل الكود بالتوكن", 502);

  const long = await graphGet<{ access_token?: string }>("oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: short.access_token,
  });
  const userToken = long.access_token ?? short.access_token;

  const accounts = await graphGet<{ data?: any[] }>("me/accounts", {
    fields: "id,name,access_token,instagram_business_account{id,username}",
    limit: "100",
    access_token: userToken,
  });

  let all = accounts.data ?? [];
  let diag = "";
  // Facebook Login for Business can leave a Page the person ticked in the dialog out of /me/accounts (it is granted to the app,
  // not listed under the user), also when other Pages are listed. The granted Page ids are in the token's granular scopes:
  // read them and ask for each missing Page (and its token) directly.
  {
    try {
      const debug = await graphGet<{ data?: { granular_scopes?: { scope?: string; target_ids?: string[] }[] } }>("debug_token", {
        input_token: userToken,
        access_token: `${appId}|${appSecret}`,
      });
      const ids = new Set<string>();
      for (const g of debug.data?.granular_scopes ?? []) {
        if (["pages_show_list", "pages_messaging", "pages_manage_metadata"].includes(g.scope ?? "")) (g.target_ids ?? []).forEach((id) => ids.add(String(id)));
      }
      const found: any[] = [];
      diag = `granted=${[...ids].join(",") || "none"}`;
      const have = new Set(all.map((p) => String(p?.id)));
      for (const id of ids) {
        if (have.has(id)) continue; // already listed by /me/accounts
        try {
          found.push(await graphGet<any>(id, { fields: "id,name,access_token,instagram_business_account{id,username}", access_token: userToken }));
        } catch (err) {
          diag += ` | ${id}: ${err instanceof Error ? err.message : String(err)}`;
          console.warn("[meta-oauth] granted Page could not be read:", id, err instanceof Error ? err.message : err);
        }
      }
      all = [...all, ...found];
    } catch (err) {
      diag = `scope lookup: ${err instanceof Error ? err.message : String(err)}`;
      console.warn("[meta-oauth] granular scope lookup failed:", err instanceof Error ? err.message : err);
    }
  }
  // Add the portfolio's Pages that are still missing, or that so far came without a token.
  for (const page of await businessPages(userToken)) {
    if (!page?.id) continue;
    const at = all.findIndex((p) => String(p?.id) === String(page.id));
    if (at === -1) all = [...all, page];
    else if (!all[at].access_token && page.access_token) all[at] = page;
  }
  // A Page that Facebook lists without a token (typically one the person reaches only through a business portfolio, not
  // as a direct Page admin) cannot be connected; say so instead of silently dropping it.
  const skipped = all.filter((p) => p?.id && !p?.access_token).map((p) => ({ id: String(p.id), name: String(p.name ?? "") }));
  if (skipped.length > 0) console.warn("[meta-oauth] pages listed without an access token:", skipped.map((p) => p.id).join(","));
  const pages = all
    .filter((p) => p?.id && p?.access_token)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      pageAccessToken: String(p.access_token),
      instagramAccountId: p.instagram_business_account?.id ? String(p.instagram_business_account.id) : undefined,
      instagramUsername: p.instagram_business_account?.username ? String(p.instagram_business_account.username) : undefined,
    }));
  return { pages, skipped, diag: diag || undefined };
}

/* ---------------- sessions: from "just logged in" to "one Page connected" ---------------- */

export async function createSession(userId: string, pages: MetaPage[]): Promise<string> {
  const session = await prisma.metaOAuthSession.create({
    data: {
      userId,
      pagesEnc: encryptJson({ pages }),
      expiresAt: new Date(Date.now() + SESSION_TTL_MINUTES * 60 * 1000),
    },
  });
  return session.id;
}

/** Pages discovered for this session, or null when it is unknown, expired, used, or someone else's. */
export async function readSession(sessionId: string, userId: string): Promise<MetaPage[] | null> {
  const session = await prisma.metaOAuthSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId) return null;
  if (session.consumedAt) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  try {
    return decryptJson<{ pages: MetaPage[] }>(session.pagesEnc).pages ?? [];
  } catch {
    return null;
  }
}

/**
 * Creates the connection for the chosen Page (or its linked Instagram account) and consumes the
 * session. Reuses the same driver `register()` as the manual flow, so the Page is verified against
 * its token and subscribed to our webhook exactly the same way.
 */
export async function connectFromSession(opts: {
  userId: string;
  sessionId: string;
  pageId: string;
  driver: ChannelDriver;
}): Promise<{ id: string; externalAccountId: string | null }> {
  const pages = await readSession(opts.sessionId, opts.userId);
  if (!pages) throw new MetaOAuthError("SESSION_INVALID", "انتهت صلاحية الربط — ارجع وجرّب من جديد", 409);

  const page = pages.find((p) => p.id === opts.pageId);
  if (!page) throw new MetaOAuthError("PAGE_NOT_FOUND", "لم نجد هذه الصفحة في حسابك", 404);

  const channel = await prisma.socialChannel.findFirst({ where: { driver: opts.driver, isEnabled: true } });
  if (!channel) throw new MetaOAuthError("CHANNEL_UNAVAILABLE", "هذه القناة غير متاحة", 404);

  let credentials: Record<string, string>;
  if (opts.driver === "INSTAGRAM") {
    if (!page.instagramAccountId) throw new MetaOAuthError("NO_INSTAGRAM_ACCOUNT", "هذه الصفحة ليس لها حساب إنستغرام تجاري مربوط", 400);
    credentials = { instagramAccountId: page.instagramAccountId, pageId: page.id, pageAccessToken: page.pageAccessToken };
  } else {
    credentials = { pageId: page.id, pageAccessToken: page.pageAccessToken };
  }

  const limit = (await responderAccess(opts.userId)).maxConnections;
  if (limit !== null && (await prisma.channelConnection.count({ where: { userId: opts.userId, channel: { driver: opts.driver } } })) >= limit) {
    throw new MetaOAuthError("PLAN_CONNECTION_LIMIT", "وصلت إلى حد باقتك من الحسابات المربوطة من هذا النوع. احذف حساباً أو اختر باقة أكبر", 409);
  }

  const driver = drivers[opts.driver];
  const invalid = driver.validateCredentials(credentials);
  if (invalid) throw new MetaOAuthError("BAD_REQUEST", invalid, 400);

  const hookToken = crypto.randomBytes(24).toString("hex");
  const ctx = { credentials, hookToken, channelConfig: channel.config as Record<string, any> };

  let externalAccountId: string | undefined;
  let accountName: string | undefined;
  try {
    const registered = await driver.register?.(ctx);
    externalAccountId = registered?.externalAccountId;
    accountName = registered?.accountName;
  } catch (err) {
    throw new MetaOAuthError("CHANNEL_CONNECT_FAILED", err instanceof Error ? err.message : "تعذّر ربط الصفحة", 400);
  }

  // One Meta page/account feeds exactly one connection, otherwise a comment would be answered twice.
  if (externalAccountId) {
    const taken = await prisma.channelConnection.findFirst({
      where: { externalAccountId, channel: { driver: opts.driver } },
    });
    if (taken) throw new MetaOAuthError("CONFLICT", "هذا الحساب مربوط من قبل", 409);
  }

  const connection = await prisma.channelConnection.create({
    data: {
      userId: opts.userId,
      channelId: channel.id,
      credentialsEnc: encryptJson(credentials),
      externalAccountId,
      accountName: accountName ?? (opts.driver === "INSTAGRAM" ? (page.instagramUsername ? `@${page.instagramUsername}` : page.name) : page.name) ?? null,
      hookToken,
    },
  });

  await prisma.metaOAuthSession.update({ where: { id: opts.sessionId }, data: { consumedAt: new Date() } });
  return { id: connection.id, externalAccountId: connection.externalAccountId };
}
