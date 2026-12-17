/**
 * The YouTube Data API calls the auto-responder uses, with the day's quota counted.
 *
 * The whole project shares one allowance (10,000 units a day, reset at midnight Pacific time): reading a channel's
 * newest comments costs 1 unit, posting one reply costs 50. The count lives in memory only (a restart starts it again);
 * YouTube itself is the real limit, and its "quota exceeded" answer stops every call until the next reset.
 */
const API = "https://www.googleapis.com/youtube/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const TIMEOUT_MS = 15_000;

export const READ_COST = 1;
export const WRITE_COST = 50;
const dailyQuota = () => Number(process.env.YOUTUBE_DAILY_QUOTA) || 10_000;

/** The channel owner took the permission back (or Google ended it): only signing in again helps. */
export class YoutubeAuthError extends Error {}
export class YoutubeQuotaError extends Error {}

export const youtubeClientId = (): string | undefined => process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || undefined;
export const youtubeClientSecret = (): string | undefined =>
  (process.env.YOUTUBE_CLIENT_ID ? process.env.YOUTUBE_CLIENT_SECRET : process.env.GOOGLE_CLIENT_SECRET) || undefined;

/* ---------------- quota ---------------- */

const pacificDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
let quota = { day: "", used: 0, exhausted: false };
function today() {
  const day = pacificDay();
  if (quota.day !== day) quota = { day, used: 0, exhausted: false };
  return quota;
}
export function quotaLeft(): number {
  const q = today();
  return q.exhausted ? 0 : Math.max(0, dailyQuota() - q.used);
}
export function resetYoutubeQuota() {
  quota = { day: "", used: 0, exhausted: false };
}

/* ---------------- tokens ---------------- */

const accessTokens = new Map<string, { token: string; until: number }>();

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: youtubeClientId() ?? "", client_secret: youtubeClientSecret() ?? "", ...params }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    if (data?.error === "invalid_grant") throw new YoutubeAuthError("انتهى إذن يوتيوب. اربط القناة من جديد");
    throw new Error(`Google: ${data?.error_description ?? data?.error ?? res.status}`);
  }
  return data;
}

export async function exchangeYoutubeCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken?: string; scope: string }> {
  const data = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  return { accessToken: String(data.access_token ?? ""), refreshToken: data.refresh_token ? String(data.refresh_token) : undefined, scope: String(data.scope ?? "") };
}

async function accessTokenFor(refreshToken: string | undefined): Promise<string> {
  if (!refreshToken) throw new YoutubeAuthError("انتهى إذن يوتيوب. اربط القناة من جديد"); // withdrawn and deleted
  const cached = accessTokens.get(refreshToken);
  if (cached && cached.until > Date.now()) return cached.token;
  const data = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
  const token = String(data.access_token ?? "");
  accessTokens.set(refreshToken, { token, until: Date.now() + (Number(data.expires_in ?? 3600) - 120) * 1000 });
  return token;
}

/** Gives the permission back to Google. Best effort: the connection is deleted on our side regardless. */
export async function revokeYoutube(refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  accessTokens.delete(refreshToken);
  await fetch(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
}

/* ---------------- calls ---------------- */

type Auth = { refreshToken: string } | { accessToken: string };

async function call(auth: Auth, path: string, params: Record<string, string>, cost: number, body?: unknown, method = body ? "POST" : "GET"): Promise<any> {
  if (quotaLeft() < cost) throw new YoutubeQuotaError("بلغنا الحد اليومي الذي يسمح به يوتيوب. حاول غدًا");
  const token = "accessToken" in auth ? auth.accessToken : await accessTokenFor(auth.refreshToken);
  today().used += cost;
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params).toString()}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 204) return {};
  const data = (await res.json().catch(() => ({}))) as any;
  if (res.ok) return data;
  const reason = String(data?.error?.errors?.[0]?.reason ?? "");
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
    today().exhausted = true;
    throw new YoutubeQuotaError("بلغنا الحد اليومي الذي يسمح به يوتيوب. حاول غدًا");
  }
  if (res.status === 401) {
    if ("refreshToken" in auth) accessTokens.delete(auth.refreshToken); // the next call asks Google for a fresh one, which tells whether the permission is gone
    throw new Error("YouTube: 401");
  }
  throw new Error(`YouTube: ${String(data?.error?.message ?? res.status).replace(/<[^>]*>/g, "").slice(0, 300)}`);
}

export interface YoutubeChannel { id: string; title: string; description: string; handle?: string }

export async function myChannel(auth: Auth): Promise<YoutubeChannel | null> {
  const item = (await call(auth, "channels", { part: "snippet", mine: "true" }, READ_COST)).items?.[0];
  if (!item?.id) return null;
  return { id: String(item.id), title: String(item.snippet?.title ?? ""), description: String(item.snippet?.description ?? ""), handle: item.snippet?.customUrl ? String(item.snippet.customUrl) : undefined };
}

export interface YoutubeComment { id: string; videoId?: string; authorName: string; authorChannelId?: string; text: string; publishedAt: Date; answeredByOwner: boolean }

/** The newest top-level comments under all of the channel's videos, newest first. */
export async function newestComments(auth: Auth, channelId: string, pageToken?: string): Promise<{ comments: YoutubeComment[]; nextPageToken?: string }> {
  const data = await call(auth, "commentThreads", {
    part: "snippet,replies", allThreadsRelatedToChannelId: channelId, order: "time", maxResults: "50", textFormat: "plainText", ...(pageToken ? { pageToken } : {}),
  }, READ_COST);
  const comments = ((data.items ?? []) as any[]).flatMap((thread) => {
    const top = thread?.snippet?.topLevelComment;
    if (!top?.id || !top.snippet) return [];
    return [{
      id: String(top.id),
      videoId: thread.snippet.videoId ? String(thread.snippet.videoId) : undefined,
      authorName: String(top.snippet.authorDisplayName ?? "").replace(/^@/, "") || "YouTube",
      authorChannelId: top.snippet.authorChannelId?.value ? String(top.snippet.authorChannelId.value) : undefined,
      text: String(top.snippet.textOriginal ?? top.snippet.textDisplay ?? ""),
      publishedAt: new Date(top.snippet.publishedAt),
      answeredByOwner: ((thread.replies?.comments ?? []) as any[]).some((r) => r?.snippet?.authorChannelId?.value === channelId),
    }];
  });
  return { comments, nextPageToken: data.nextPageToken ? String(data.nextPageToken) : undefined };
}

export const replyToComment = (auth: Auth, commentId: string, text: string) =>
  call(auth, "comments", { part: "snippet" }, WRITE_COST, { snippet: { parentId: commentId, textOriginal: text } });

/** Takes a comment out of public view; the channel's owner can still approve it in YouTube Studio. */
export const holdComment = (auth: Auth, commentId: string) =>
  call(auth, "comments/setModerationStatus", { id: commentId, moderationStatus: "heldForReview" }, WRITE_COST, undefined, "POST");

/** The channel's latest videos (its "uploads" playlist carries the channel's id with UU in front). */
export async function latestVideos(auth: Auth, channelId: string): Promise<{ id: string; title: string; publishedAt?: string; image?: string }[]> {
  const data = await call(auth, "playlistItems", { part: "snippet", playlistId: `UU${channelId.slice(2)}`, maxResults: "25" }, READ_COST);
  return ((data.items ?? []) as any[]).flatMap((item) => {
    const id = item?.snippet?.resourceId?.videoId;
    return id ? [{ id: String(id), title: String(item.snippet.title ?? ""), publishedAt: item.snippet.publishedAt, image: item.snippet.thumbnails?.medium?.url }] : [];
  });
}
