import { prisma } from "../prisma";
import { decryptJson, encryptJson } from "./crypto.service";
import { notify } from "./notification.service";
import { handleIncoming } from "./responder.service";
import { newestComments, quotaLeft, WRITE_COST, YoutubeAuthError, type YoutubeComment, YoutubeQuotaError } from "./youtubeApi";

/**
 * Reads the new comments of the connected YouTube channels and hands them to the responder.
 *
 * The database is billed by the hour it is awake, so a round that finds nothing new never touches it: the connected
 * channels (and which comments were already handled) are remembered here, and reloaded only after something changed.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const POLL_EVERY_MS = 2 * MINUTE;
/** Reading may use at most this much of the day's quota, so most of it is left for replies. */
const READ_BUDGET = 3000;
const MAX_PAGES = 3;
/** After the service was down for a while, only comments this recent are still answered. */
const CATCH_UP_MS = 3 * DAY;
/** YouTube's rules: what was read from it is not kept longer than this. */
const KEEP_DAYS = 30;

const perConnectionDaily = () => Number(process.env.YOUTUBE_REPLIES_PER_CHANNEL) || 40;

interface Watched { id: string; channelId: string; refreshToken: string; since: number; seen: Set<string> }
let watched: Map<string, Watched> | null = null;
let version = 0;
let nextRoundAt = 0;

/** A connection was added, switched or removed: the list is read again on the next round. */
export function forgetYoutubeConnections() {
  watched = null;
  version++;
  nextRoundAt = 0;
}

async function load(): Promise<Map<string, Watched>> {
  if (watched) return watched;
  const at = version;
  const rows = await prisma.channelConnection.findMany({ where: { isActive: true, channel: { driver: "YOUTUBE", isEnabled: true } } });
  const list = new Map(rows.map((row) => {
    const credentials = decryptJson<Record<string, string>>(row.credentialsEnc);
    return [row.id, { id: row.id, channelId: credentials.channelId, refreshToken: credentials.refreshToken, since: (row.pollSince ?? row.createdAt).getTime(), seen: new Set<string>() }];
  }));
  if (at === version) watched = list; // unless it changed while we were reading
  return list;
}

async function freshComments(w: Watched): Promise<YoutubeComment[]> {
  const after = Math.max(w.since, Date.now() - CATCH_UP_MS);
  const found: YoutubeComment[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { comments, nextPageToken } = await newestComments({ refreshToken: w.refreshToken }, w.channelId, pageToken);
    const fresh = comments.filter((c) => c.publishedAt.getTime() > after);
    found.push(...fresh);
    if (!nextPageToken || fresh.length < comments.length || fresh.every((c) => w.seen.has(c.id))) break;
    pageToken = nextPageToken;
  }
  // the channel's own comments are never answered, nor one the owner already answered by hand
  return found.filter((c) => !w.seen.has(c.id) && c.authorChannelId !== w.channelId && !c.answeredByOwner).reverse();
}

async function answerNew(w: Watched) {
  const comments = await freshComments(w);
  for (const c of comments) {
    // read again for every comment: it may have been switched off or deleted a moment ago
    const connection = await prisma.channelConnection.findUnique({ where: { id: w.id }, include: { channel: true } });
    if (!connection?.isActive || !connection.channel.isEnabled) return;
    const sentToday = await prisma.responderInteraction.count({ where: { connectionId: w.id, status: "SENT", createdAt: { gte: new Date(Date.now() - DAY) } } });
    const full = sentToday >= perConnectionDaily() || quotaLeft() < WRITE_COST;
    await handleIncoming(connection, {
      conversationRef: `comment:${c.id}`,
      externalId: c.id,
      externalAccountId: w.channelId,
      authorName: c.authorName,
      text: c.text,
      postId: c.videoId,
      ...(full ? { hold: "youtube_daily_limit" } : {}),
    });
    w.seen.add(c.id);
  }
}

/**
 * Google no longer accepts the permission: the connection is switched off, the dead permission and the comments read with it
 * are deleted at once (YouTube's rules), and its owner is told once. The empty connection itself goes after 29 days.
 */
async function permissionGone(w: Watched) {
  const changed = await prisma.channelConnection.updateMany({ where: { id: w.id, isActive: true }, data: { isActive: false } });
  forgetYoutubeConnections();
  if (!changed.count) return;
  await prisma.$transaction([
    prisma.responderInteraction.deleteMany({ where: { connectionId: w.id } }),
    prisma.channelConnection.update({ where: { id: w.id }, data: { credentialsEnc: encryptJson({ channelId: w.channelId, goneAt: new Date().toISOString() }) } }),
  ]);
  const row = await prisma.channelConnection.findUnique({ where: { id: w.id }, select: { userId: true } });
  if (row) await notify({ userId: row.userId, type: "SYSTEM", title: "توقف الربط بقناة يوتيوب", body: "انتهى إذن يوتيوب أو أُلغي. احذف القناة من «القنوات» ثم اربطها من جديد ليعود الرد على التعليقات.", data: { kind: "RESPONDER", reason: "youtube_permission" }, email: false });
}

let running = false;
/** One look at every connected channel. Safe to call often: it does nothing until the next round is due. */
export async function pollYoutube(force = false): Promise<void> {
  if (running || (!force && Date.now() < nextRoundAt)) return;
  running = true;
  try {
    const list = await load();
    // many channels share the reading budget, so each is read less often
    const after = Date.now() + Math.max(POLL_EVERY_MS, Math.ceil((list.size * DAY) / READ_BUDGET)) - MINUTE / 2;
    const at = version;
    for (const w of list.values()) {
      try {
        await answerNew(w);
      } catch (err) {
        if (err instanceof YoutubeQuotaError) break;
        if (err instanceof YoutubeAuthError) await permissionGone(w);
        else console.warn("Reading YouTube comments failed:", err instanceof Error ? err.message : err);
      }
    }
    if (at === version) nextRoundAt = after;
  } finally {
    running = false;
  }
}

/** Comments read from YouTube are deleted after 30 days, and so is a channel whose permission was withdrawn. */
export async function purgeOldYoutube(): Promise<number> {
  const { count } = await prisma.responderInteraction.deleteMany({ where: { connection: { channel: { driver: "YOUTUBE" } }, createdAt: { lt: new Date(Date.now() - KEEP_DAYS * DAY) } } });
  const off = await prisma.channelConnection.findMany({ where: { isActive: false, channel: { driver: "YOUTUBE" } }, select: { id: true, credentialsEnc: true } });
  const gone = off.filter((row) => {
    const { goneAt } = decryptJson<{ goneAt?: string }>(row.credentialsEnc);
    return goneAt !== undefined && Date.now() - new Date(goneAt).getTime() > (KEEP_DAYS - 1) * DAY;
  }).map((row) => row.id);
  if (gone.length) await prisma.channelConnection.deleteMany({ where: { id: { in: gone }, isActive: false, interactions: { none: {} } } });
  return count;
}
