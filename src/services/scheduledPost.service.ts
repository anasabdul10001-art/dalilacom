import { prisma } from "../prisma";
import { decryptJson } from "./crypto.service";
import { responderAccess } from "./responderPlan.service";

/**
 * Post scheduling for a merchant's own Facebook Page / Instagram account (owner, 2027-01-02),
 * next to the auto-responder. Publishing needs pages_manage_posts / instagram_content_publish,
 * which Meta has not approved yet: until then a due post fails with Meta's own error, stored
 * on the row and shown to the owner — never a fake success.
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v21.0";
export const FREE_SCHEDULED_PER_MONTH = 10;

export class ScheduledPostError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

interface MetaCredentials { pageId?: string; pageAccessToken?: string; instagramAccountId?: string }

async function graph(path: string, token: string, body: Record<string, string>): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    throw new Error(data?.error?.message ?? `Meta HTTP ${res.status}`);
  }
  return data;
}

async function graphGet(path: string, token: string): Promise<any> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw new Error(data?.error?.message ?? `Meta HTTP ${res.status}`);
  return data;
}

export async function createScheduledPost(userId: string, input: {
  connectionId: string; mediaUrl?: string; mediaType: "VIDEO" | "IMAGE" | "TEXT";
  caption?: string; scheduledAt: Date;
}) {
  const connection = await prisma.channelConnection.findFirst({
    where: { id: input.connectionId, userId, isActive: true },
    include: { channel: true },
  });
  if (!connection) throw new ScheduledPostError("CONNECTION_NOT_FOUND", "الحساب المربوط غير موجود", 404);
  const driver = connection.channel.driver;
  if (driver !== "FACEBOOK" && driver !== "INSTAGRAM") {
    throw new ScheduledPostError("UNSUPPORTED_CHANNEL", "الجدولة متاحة لفيسبوك وإنستغرام فقط");
  }
  if (input.mediaType !== "TEXT" && !input.mediaUrl) {
    throw new ScheduledPostError("MEDIA_REQUIRED", "أضف رابط الفيديو أو الصورة");
  }
  if (driver === "INSTAGRAM" && input.mediaType === "TEXT") {
    throw new ScheduledPostError("MEDIA_REQUIRED", "إنستغرام يحتاج فيديو أو صورة");
  }
  const access = await responderAccess(userId);
  if (access.free) {
    const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
    const used = await prisma.scheduledPost.count({ where: { userId, createdAt: { gte: start } } });
    if (used >= FREE_SCHEDULED_PER_MONTH) {
      throw new ScheduledPostError("PLAN_LIMIT", `وصلت إلى حد الباقة المجانية (${FREE_SCHEDULED_PER_MONTH} منشورات مجدولة بالشهر)`, 409);
    }
  }
  return prisma.scheduledPost.create({
    data: {
      userId, connectionId: connection.id, platform: driver,
      mediaUrl: input.mediaUrl ?? null, mediaType: input.mediaType,
      caption: input.caption ?? null, scheduledAt: input.scheduledAt,
    },
  });
}

export const listScheduledPosts = (userId: string) =>
  prisma.scheduledPost.findMany({ where: { userId }, orderBy: { scheduledAt: "desc" }, take: 100 });

export async function cancelScheduledPost(userId: string, id: string) {
  const post = await prisma.scheduledPost.findFirst({ where: { id, userId } });
  if (!post) throw new ScheduledPostError("NOT_FOUND", "المنشور غير موجود", 404);
  if (post.status !== "SCHEDULED") throw new ScheduledPostError("NOT_CANCELLABLE", "لا يمكن إلغاء منشور نُشر أو يُنشر الآن", 409);
  return prisma.scheduledPost.update({ where: { id }, data: { status: "CANCELLED" } });
}

async function publishOne(postId: string): Promise<void> {
  const post = await prisma.scheduledPost.findUnique({
    where: { id: postId }, include: { connection: { include: { channel: true } } },
  });
  if (!post || post.status !== "SCHEDULED") return;
  await prisma.scheduledPost.update({ where: { id: postId }, data: { status: "PUBLISHING", attempts: { increment: 1 } } });
  try {
    const creds = decryptJson<MetaCredentials>(post.connection.credentialsEnc);
    const token = creds.pageAccessToken;
    if (!token) throw new Error("لا يوجد توكن للصفحة — أعد ربط الحساب");
    let platformPostId: string; let permalink: string | null = null;
    if (post.platform === "FACEBOOK") {
      const pageId = creds.pageId ?? post.connection.externalAccountId;
      if (!pageId) throw new Error("لا يوجد رقم صفحة — أعد ربط الحساب");
      if (post.mediaType === "VIDEO") {
        const r = await graph(`${pageId}/videos`, token, { file_url: post.mediaUrl!, description: post.caption ?? "" });
        platformPostId = r.id;
      } else if (post.mediaType === "IMAGE") {
        const r = await graph(`${pageId}/photos`, token, { url: post.mediaUrl!, caption: post.caption ?? "" });
        platformPostId = r.post_id ?? r.id;
      } else {
        const r = await graph(`${pageId}/feed`, token, { message: post.caption ?? "" });
        platformPostId = r.id;
      }
      permalink = `https://www.facebook.com/${platformPostId}`;
    } else {
      const igId = creds.instagramAccountId ?? post.connection.externalAccountId;
      if (!igId) throw new Error("لا يوجد حساب إنستغرام مربوط — أعد الربط");
      const container = await graph(`${igId}/media`, token, post.mediaType === "VIDEO"
        ? { media_type: "REELS", video_url: post.mediaUrl!, caption: post.caption ?? "" }
        : { image_url: post.mediaUrl!, caption: post.caption ?? "" });
      // Wait for the container to finish processing (video especially).
      for (let i = 0; i < 30; i++) {
        const st = await graphGet(`${container.id}?fields=status_code`, token);
        if (st.status_code === "FINISHED") break;
        if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram container ${st.status_code}`);
        await new Promise((r) => setTimeout(r, 5000));
      }
      const published = await graph(`${igId}/media_publish`, token, { creation_id: container.id });
      platformPostId = published.id;
      const info = await graphGet(`${platformPostId}?fields=permalink`, token).catch(() => null);
      permalink = info?.permalink ?? null;
    }
    await prisma.scheduledPost.update({
      where: { id: postId },
      data: { status: "PUBLISHED", platformPostId, permalink, error: null },
    });
  } catch (err) {
    const fresh = await prisma.scheduledPost.findUnique({ where: { id: postId } });
    const attempts = fresh?.attempts ?? 1;
    await prisma.scheduledPost.update({
      where: { id: postId },
      data: {
        status: attempts >= 3 ? "FAILED" : "SCHEDULED",
        scheduledAt: attempts >= 3 ? post.scheduledAt : new Date(Date.now() + attempts * 5 * 60_000),
        error: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

/** Worker tick: publish everything due. Called every minute from server.ts. */
export async function publishDueScheduledPosts(): Promise<number> {
  const due = await prisma.scheduledPost.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } },
    orderBy: { scheduledAt: "asc" }, take: 20, select: { id: true },
  });
  for (const p of due) await publishOne(p.id);
  return due.length;
}

export async function publishNow(userId: string, id: string) {
  const post = await prisma.scheduledPost.findFirst({ where: { id, userId } });
  if (!post) throw new ScheduledPostError("NOT_FOUND", "المنشور غير موجود", 404);
  if (post.status !== "SCHEDULED") throw new ScheduledPostError("NOT_SCHEDULED", "المنشور ليس مجدولاً", 409);
  await prisma.scheduledPost.update({ where: { id }, data: { scheduledAt: new Date() } });
  await publishOne(id);
  return prisma.scheduledPost.findUnique({ where: { id } });
}
