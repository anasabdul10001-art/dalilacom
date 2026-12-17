import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { decryptJson, encryptJson } from "../src/services/crypto.service";
import { forgetYoutubeConnections, pollYoutube, purgeOldYoutube } from "../src/services/youtubePoll.service";
import { resetYoutubeQuota } from "../src/services/youtubeApi";
import { YOUTUBE_SCOPE, youtubeState } from "../src/services/youtubeOAuth.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
let seq = 0;
let grantedScope = YOUTUBE_SCOPE;
let threads: any[] = [];
let channelId = "";
let tokenError = false;
let quotaError = false;
let calls: { url: string; method: string; body?: any }[] = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fetchStub = vi.fn(async (input: any, init?: any) => {
  const url = String(input);
  calls.push({ url, method: init?.method ?? "GET", body: init?.body });
  if (url.startsWith("https://oauth2.googleapis.com/token")) {
    if (tokenError) return json({ error: "invalid_grant" }, 400);
    return json({ access_token: "access", refresh_token: `refresh-${channelId}`, expires_in: 3600, scope: grantedScope });
  }
  if (url.startsWith("https://oauth2.googleapis.com/revoke")) return json({});
  if (quotaError) return json({ error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } }, 403);
  if (url.includes("/channels?")) return json({ items: channelId ? [{ id: channelId, snippet: { title: "<Shop> TV", description: "We sell shoes" } }] : [] });
  if (url.includes("/commentThreads?")) return json({ items: threads.filter(() => url.includes(channelId)) });
  if (url.includes("/playlistItems?")) return json({ items: [{ snippet: { title: "First video", resourceId: { videoId: "vid1" } } }] });
  if (url.includes("/comments/setModerationStatus?")) return new Response(null, { status: 204 });
  if (url.includes("/comments?")) return json({ id: "reply1" });
  throw new Error(`unexpected call ${url}`);
});

const comment = (id: string, text: string, extra: { author?: string; at?: Date; replies?: string[] } = {}) => ({
  snippet: { videoId: "vid1", topLevelComment: { id, snippet: { authorDisplayName: "@viewer", authorChannelId: { value: extra.author ?? "UCviewer" }, textOriginal: text, publishedAt: (extra.at ?? new Date(Date.now() + 1000)).toISOString() } } },
  replies: { comments: (extra.replies ?? []).map((author) => ({ snippet: { authorChannelId: { value: author } } })) },
});
const replies = () => calls.filter((c) => /\/comments\?/.test(c.url)).map((c) => JSON.parse(c.body).snippet);

async function owner(role: "ADMIN" | "CUSTOMER" = "ADMIN") {
  const email = uniqueEmail("youtube");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "You Tube" });
  await prisma.user.update({ where: { email }, data: { role } });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  return { id, email, auth: { Authorization: `Bearer ${login.body.token}` } };
}
async function connected() {
  const o = await owner();
  channelId = `UCtest${Date.now()}${++seq}`;
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `yt ${Date.now()}${++seq}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(o.auth)).status).toBe(201);
  const asked = await request(app).get("/responder/youtube/oauth/callback").query({ code: "c", state: youtubeState(o.id, true) });
  expect(asked.status).toBe(200);
  const form = Object.fromEntries([...asked.text.matchAll(/name="(session|web|sig)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const done = await request(app).post("/responder/youtube/oauth/confirm").type("form").send(form);
  expect(done.status).toBe(200);
  const connection = await prisma.channelConnection.findFirstOrThrow({ where: { userId: o.id } });
  await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], mode: "FIXED", replyTemplate: "Ten dollars {name}", appliesTo: "COMMENT" });
  calls = [];
  return { ...o, asked, form, done, connection };
}

beforeAll(async () => {
  process.env.YOUTUBE_CLIENT_ID = "yt-client";
  process.env.YOUTUBE_CLIENT_SECRET = "yt-secret";
  vi.stubGlobal("fetch", fetchStub);
  await prisma.socialChannel.upsert({ where: { key: "youtube" }, update: { driver: "YOUTUBE", isEnabled: true }, create: { key: "youtube", name: "YouTube", driver: "YOUTUBE" } });
  await prisma.channelConnection.updateMany({ where: { channel: { driver: "YOUTUBE" } }, data: { isActive: false } });
});
beforeEach(() => {
  grantedScope = YOUTUBE_SCOPE; threads = []; tokenError = false; quotaError = false; calls = [];
  delete process.env.YOUTUBE_REPLIES_PER_CHANNEL;
  resetYoutubeQuota();
  forgetYoutubeConnections();
});
afterAll(async () => {
  await prisma.channelConnection.updateMany({ where: { userId: { in: created } }, data: { isActive: false } });
  for (const key of ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_PUBLIC_ACCESS"]) delete process.env[key];
  vi.unstubAllGlobals();
  await prisma.$disconnect();
});

describe("Connecting a YouTube channel", () => {
  it("is shown to an admin only, until Google has verified the app", async () => {
    const admin = await owner(), customer = await owner("CUSTOMER");
    const listed = async (auth: any) => (await request(app).get("/responder/channels").set(auth)).body.some((c: any) => c.driver === "YOUTUBE");
    expect(await listed(admin.auth)).toBe(true);
    expect(await listed(customer.auth)).toBe(false);
    expect((await request(app).get("/responder/youtube/oauth/start").set(customer.auth)).status).toBe(403);
    const start = await request(app).get("/responder/youtube/oauth/start?platform=web").set(admin.auth);
    const url = new URL(start.body.url);
    expect(url.searchParams.get("scope")).toBe(YOUTUBE_SCOPE);
    expect(url.searchParams.get("access_type")).toBe("offline");
    process.env.YOUTUBE_PUBLIC_ACCESS = "true";
    expect(await listed(customer.auth)).toBe(true);
    delete process.env.YOUTUBE_PUBLIC_ACCESS;
  });

  it("connects only after the owner agreed, and only once", async () => {
    const o = await owner();
    channelId = `UCtest${Date.now()}${++seq}`;
    const asked = await request(app).get("/responder/youtube/oauth/callback").query({ code: "c", state: youtubeState(o.id, true) });
    expect(asked.text).toContain("&lt;Shop&gt; TV");
    expect(asked.text).not.toContain("refresh-");
    expect(asked.text).not.toContain(o.email);
    expect(await prisma.channelConnection.count({ where: { userId: o.id } })).toBe(0);
    const form = Object.fromEntries([...asked.text.matchAll(/name="(session|web|sig)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    expect((await request(app).post("/responder/youtube/oauth/confirm").type("form").send({ ...form, sig: "x" })).status).toBe(400);
    const done = await request(app).post("/responder/youtube/oauth/confirm").type("form").send(form);
    expect(done.text).toContain("ok=1");
    const row = await prisma.channelConnection.findFirstOrThrow({ where: { userId: o.id } });
    const saved = decryptJson<any>(row.credentialsEnc);
    expect(saved).toMatchObject({ channelId, refreshToken: `refresh-${channelId}` });
    expect(saved.consentAt).toBeTruthy();
    expect((await request(app).post("/responder/youtube/oauth/confirm").type("form").send(form)).status).toBe(409);
    expect((await request(app).get(`/responder/connections/${row.id}/posts`).set(o.auth)).body[0]).toMatchObject({ id: "vid1", text: "First video" });
    // deleting it gives the permission back to Google
    calls = [];
    expect((await request(app).delete(`/responder/connections/${row.id}`).set(o.auth)).status).toBe(200);
    expect(calls.some((c) => c.url.includes("/revoke"))).toBe(true);
  });

  it("refuses a forged state, a missing permission, an account without a channel, and pasted credentials", async () => {
    const o = await owner();
    expect((await request(app).get("/responder/youtube/oauth/callback").query({ code: "c", state: "a.b" })).status).toBe(400);
    channelId = "UCx"; grantedScope = "openid";
    expect((await request(app).get("/responder/youtube/oauth/callback").query({ code: "c", state: youtubeState(o.id, true) })).text).toContain("لم تُمنح صلاحية إدارة التعليقات");
    grantedScope = YOUTUBE_SCOPE; channelId = "";
    expect((await request(app).get("/responder/youtube/oauth/callback").query({ code: "c", state: youtubeState(o.id, true) })).text).toContain("لا توجد قناة يوتيوب");
    const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "youtube" } });
    expect((await request(app).post("/responder/connections").set(o.auth).send({ channelId: channel.id, credentials: { refreshToken: "x" } })).status).toBe(400);
    expect(await prisma.channelConnection.count({ where: { userId: o.id } })).toBe(0);
  });
});

describe("Answering comments", () => {
  it("answers a new comment once, and leaves old ones, the channel's own and those already answered alone", async () => {
    const o = await connected();
    threads = [
      comment("new1", "what is the price?"),
      comment("own1", "price list below", { author: channelId }),
      comment("done1", "price please", { replies: [channelId] }),
      comment("old1", "price?", { at: new Date(Date.now() - 60 * 60 * 1000) }),
    ];
    await pollYoutube(true);
    await pollYoutube(true);
    forgetYoutubeConnections(); // a restart forgets what was handled: the database still knows
    await pollYoutube(true);
    expect(replies()).toEqual([{ parentId: "new1", textOriginal: "Ten dollars viewer" }]);
    const rows = await prisma.responderInteraction.findMany({ where: { connectionId: o.connection.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "SENT", postId: "vid1", externalId: "new1" });
  });

  it("does not touch the database when nothing is new", async () => {
    const o = await connected();
    threads = [comment("a1", "price?")];
    await pollYoutube(true);
    const spy = vi.spyOn(prisma.channelConnection, "findUnique");
    const list = vi.spyOn(prisma.channelConnection, "findMany");
    await pollYoutube(true);
    expect(spy).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    spy.mockRestore(); list.mockRestore();
    expect(o.connection.id).toBeTruthy();
  });

  it("keeps a comment for the owner once the channel's daily limit is reached", async () => {
    const o = await connected();
    process.env.YOUTUBE_REPLIES_PER_CHANNEL = "1";
    threads = [comment("l2", "price?"), comment("l1", "price?")]; // newest first, as YouTube sends them
    await pollYoutube(true);
    expect(replies().map((r) => r.parentId)).toEqual(["l1"]);
    expect(await prisma.responderInteraction.findFirst({ where: { connectionId: o.connection.id, externalId: "l2" } })).toMatchObject({ status: "NEEDS_REVIEW", reason: "youtube_daily_limit" });
  });

  it("hides a comment with the owner's forbidden words", async () => {
    const o = await connected();
    await prisma.responderSubscription.update({ where: { userId: o.id }, data: { hideWords: ["scam"] } });
    threads = [comment("h1", "this is a scam")];
    await pollYoutube(true);
    expect(calls.find((c) => c.url.includes("setModerationStatus"))).toMatchObject({ method: "POST" });
    expect(replies()).toHaveLength(0);
  });

  it("does not answer what was written while the connection was switched off", async () => {
    const o = await connected();
    await request(app).patch(`/responder/connections/${o.connection.id}`).set(o.auth).send({ isActive: false });
    threads = [comment("p1", "price?", { at: new Date() })];
    await pollYoutube(true);
    expect(calls.filter((c) => c.url.includes("commentThreads") && c.url.includes(channelId))).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 20));
    await request(app).patch(`/responder/connections/${o.connection.id}`).set(o.auth).send({ isActive: true });
    await pollYoutube(true);
    expect(replies()).toHaveLength(0);
  });

  it("stops for the day when YouTube says the quota is used up", async () => {
    await connected();
    quotaError = true;
    await pollYoutube(true);
    const before = calls.length;
    await pollYoutube(true);
    expect(calls.filter((c) => c.url.includes("commentThreads")).length).toBe(1);
    expect(calls.length).toBe(before);
  });

  it("switches the connection off and tells the owner when Google took the permission back", async () => {
    const o = await connected();
    await prisma.responderInteraction.create({ data: { userId: o.id, connectionId: o.connection.id, conversationRef: "comment:g1", authorName: "x", message: "y", status: "SENT", externalId: "g1" } });
    tokenError = true;
    await pollYoutube(true);
    const row = await prisma.channelConnection.findUniqueOrThrow({ where: { id: o.connection.id } });
    expect(row.isActive).toBe(false);
    // the dead permission and what was read with it are gone at once, the empty connection before 30 days are over
    expect(decryptJson<any>(row.credentialsEnc).refreshToken).toBeUndefined();
    expect(await prisma.responderInteraction.count({ where: { connectionId: row.id } })).toBe(0);
    await purgeOldYoutube();
    expect(await prisma.channelConnection.count({ where: { id: row.id } })).toBe(1);
    await prisma.channelConnection.update({ where: { id: row.id }, data: { credentialsEnc: encryptJson({ goneAt: new Date(Date.now() - 30 * 86_400_000).toISOString() }) } });
    await purgeOldYoutube();
    expect(await prisma.channelConnection.count({ where: { id: row.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: o.id, title: "توقف الربط بقناة يوتيوب" } })).toBe(1);
  });

  it("deletes what it read after 30 days", async () => {
    const o = await connected();
    const row = (externalId: string, days: number) => ({ userId: o.id, connectionId: o.connection.id, conversationRef: `comment:${externalId}`, authorName: "x", message: "y", status: "SENT" as const, externalId, createdAt: new Date(Date.now() - days * 86_400_000) });
    await prisma.responderInteraction.createMany({ data: [row("o31", 31), row("o29", 29)] });
    await purgeOldYoutube();
    expect((await prisma.responderInteraction.findMany({ where: { connectionId: o.connection.id } })).map((r) => r.externalId)).toEqual(["o29"]);
  });
});
