import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { createSuggestedPlans, mergeLimits, limitsOfPlan, responderAccess } from "../src/services/responderPlan.service";
import { DEFAULT_FREE_PLAN, UNLIMITED } from "../src/lib/responderLimits";
import { getSettings } from "../src/services/settings.service";
import { restoreFreePlan, setFreePlan } from "./planHelpers";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const password = "correct-horse-battery-staple";

beforeAll(async () => {
  await restoreFreePlan();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
  await prisma.socialChannel.upsert({ where: { key: "webchat" }, update: { driver: "WEBCHAT", isEnabled: true }, create: { key: "webchat", name: "Website chat", driver: "WEBCHAT" } });
});
afterAll(async () => {
  await restoreFreePlan();
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("plans");
  await request(app).post("/auth/register").send({ email, password, fullName: "Plans Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connect = () => prisma.channelConnection.create({ data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) }, include: { channel: true } });
  const connection = await connect();
  const say = async (chat: string, text = "price") => {
    sent.length = 0;
    const row = await handleIncoming(connection, { conversationRef: chat, authorName: "Sami", text, externalId: newId() });
    return { row, out: [...sent] };
  };
  const give = async (limits: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => {
    const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `lim ${newId()}`, durationDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, ...(limits ? { limits: limits as any } : {}), ...extra } });
    await prisma.responderEntitlement.create({ data: { userId: id, planId: plan.id, status: "ACTIVE", source: "GRANT", periodEnd: new Date(Date.now() + 30 * 86400000) } as any });
    return plan;
  };
  return { id, email, auth, say, connect, give };
}

describe("The limits of a plan", () => {
  it("merge: plans together give the most each of them gives, and a plan with no limits limits nothing", () => {
    expect(limitsOfPlan(null)).toEqual(UNLIMITED);
    expect(limitsOfPlan({ flows: 2 })).toEqual({ ...UNLIMITED, flows: 2 });
    const merged = mergeLimits([{ ...DEFAULT_FREE_PLAN.limits }, { ...UNLIMITED, rules: 5, flows: 2, broadcasts: false, widget: false, team: 1, media: false }]);
    expect(merged).toMatchObject({ rules: 5, flows: 2, broadcasts: false, widget: false, team: 1, media: false, followUps: true });
    expect(mergeLimits([{ ...DEFAULT_FREE_PLAN.limits, rules: 3 }, { ...DEFAULT_FREE_PLAN.limits, rules: 8 }]).rules).toBe(8);
  });
});

describe("The free plan", () => {
  it("answers an account with no plan, within its monthly replies, then leaves the rest to the owner", async () => {
    const o = await owner();
    await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" });
    await setFreePlan({ limits: { ...DEFAULT_FREE_PLAN.limits, repliesPerMonth: 2 } });
    const first = await o.say("a1");
    expect(first.row).toMatchObject({ status: "SENT", reply: expect.stringContaining("Five dollars") });
    await o.say("a2");
    const third = await o.say("a3");
    expect(third.row).toMatchObject({ status: "NEEDS_REVIEW", reason: "plan_replies_limit" });
    expect(third.out).toEqual([]);
    const status = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(status).toMatchObject({ onFreePlan: true, running: true, hasActivePlan: false });
    expect(status.planLimits.repliesPerMonth).toBe(2);
    await restoreFreePlan();
  });

  it("never reports Expired for a free account whose old paid period ended, and keeps answering", async () => {
    const o = await owner();
    await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" });
    // an old paid period that has ended: the legacy row reads EXPIRED, the free plan is what answers now
    await prisma.responderSubscription.upsert({
      where: { userId: o.id },
      create: { userId: o.id, status: "EXPIRED", periodEnd: new Date(Date.now() - 86400000) },
      update: { status: "EXPIRED", periodEnd: new Date(Date.now() - 86400000) },
    });
    const status = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(status).toMatchObject({ status: "FREE", subscriptionStatus: "EXPIRED", onFreePlan: true, running: true, privateReplyLimit: 100 });
    const answer = await o.say("expired-free");
    expect(answer.row).toMatchObject({ status: "SENT", reply: expect.stringContaining("Five dollars") });
  });

  it("gives an admin account the open plan permanently: unlimited, no end date, never Expired", async () => {
    const o = await owner();
    await prisma.user.update({ where: { id: o.id }, data: { role: "ADMIN" } });
    await prisma.responderSubscription.upsert({
      where: { userId: o.id },
      create: { userId: o.id, status: "EXPIRED", periodEnd: new Date(Date.now() - 86400000) },
      update: { status: "EXPIRED", periodEnd: new Date(Date.now() - 86400000) },
    });
    const status = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(status).toMatchObject({ status: "ACTIVE", running: true, onFreePlan: false, hasActivePlan: true, periodEnd: null, maxConnections: null, aiReplyLimit: 1000 });
    expect(status.planLimits).toMatchObject({ rules: null, posts: null, repliesPerMonth: null });
    expect(status.activePlans).toEqual([expect.objectContaining({ source: "ADMIN_PERMANENT", periodEnd: null })]);
    // more rules than the free limit, and replies keep working
    for (let i = 1; i <= 5; i++) {
      expect((await request(app).post("/responder/rules").set(o.auth).send({ name: `r${i}`, keywords: [`k${i}`], replyTemplate: "x" })).status).toBe(201);
    }
    const again = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(again.status).toBe("ACTIVE");
    expect(again.periodEnd).toBeNull();
  });

  it("applies an admin service grant: custom limits, permanent, then revoked back to free", async () => {
    const o = await owner();
    const admin = await owner();
    await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    const email = o.email;
    // a non-admin cannot grant
    const refused = await request(app).post("/admin/service-grants").set(o.auth).send({ userEmail: email, service: "RESPONDER_BASIC", permanent: true });
    expect(refused.status).toBe(403);
    // free, permanent, custom limits: 5 rules, 7 private replies, 2 connections, 50 AI
    const created = await request(app).post("/admin/service-grants").set(admin.auth).send({
      userEmail: email, service: "RESPONDER_BASIC", priceCents: 0, permanent: true,
      limits: { rules: 5, posts: 9, repliesPerMonth: 7 }, maxConnections: 2, aiReplyLimit: 50, note: "test grant",
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ permanent: true, endsAt: null, priceCents: 0, grantedBy: { id: admin.id } });
    const status = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(status).toMatchObject({ running: true, onFreePlan: false, maxConnections: 2, aiReplyLimit: 50 });
    expect(status.planLimits).toMatchObject({ rules: 5, posts: 9, repliesPerMonth: 7 });
    for (let i = 1; i <= 5; i++) {
      expect((await request(app).post("/responder/rules").set(o.auth).send({ name: `g${i}`, keywords: [`g${i}`], replyTemplate: "x" })).status).toBe(201);
    }
    expect((await request(app).post("/responder/rules").set(o.auth).send({ name: "g6", keywords: ["g6"], replyTemplate: "x" })).status).toBe(403);
    // listed for the account, with who granted it
    const listed = (await request(app).get(`/admin/service-grants?email=${encodeURIComponent(email)}`).set(admin.auth)).body;
    expect(listed).toEqual([expect.objectContaining({ id: created.body.id, note: "test grant" })]);
    // revoked: back to the free plan, never Expired
    const revoked = await request(app).delete(`/admin/service-grants/${created.body.id}`).set(admin.auth);
    expect(revoked.body).toMatchObject({ isActive: false });
    expect(revoked.body.revokedAt).toBeTruthy();
    const after = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(after).toMatchObject({ status: "FREE", onFreePlan: true, running: true });
  });

  it("an administrator can pause his own responder and it stays paused", async () => {
    const o = await owner();
    await prisma.user.update({ where: { id: o.id }, data: { role: "ADMIN" } });
    expect((await request(app).get("/responder/status").set(o.auth)).body).toMatchObject({ enabled: true, running: true });
    expect((await request(app).patch("/responder/profile").set(o.auth).send({ enabled: false })).body.enabled).toBe(false);
    for (let i = 0; i < 2; i++) expect((await request(app).get("/responder/status").set(o.auth)).body).toMatchObject({ enabled: false, running: false });
    await request(app).patch("/responder/profile").set(o.auth).send({ enabled: true });
    expect((await request(app).get("/responder/status").set(o.auth)).body).toMatchObject({ enabled: true, running: true });
  });

  it("shows the line of DALILACOM under the replies, and a paid plan that removes it does not", async () => {
    const o = await owner();
    await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" });
    const settings = await getSettings();
    const free = await o.say("b1");
    expect(settings.responderBadge.enabled).toBe(true);
    expect(free.row.reply!.length).toBeGreaterThan("Five dollars".length);
    await o.give(null, { removesBadge: true });
    const paid = await o.say("b2");
    expect(paid.row.reply).toBe("Five dollars");
  });

  it("keeps what is not in it closed: rules, flows, sources, programs, team, broadcasts, chat window, follow-ups, media, connections", async () => {
    const o = await owner();
    const rule = (n: number) => request(app).post("/responder/rules").set(o.auth).send({ name: `r${n}`, keywords: [`k${n}`], replyTemplate: "x" });
    for (let i = 1; i <= 3; i++) expect((await rule(i)).status).toBe(201);
    expect((await rule(4)).status).toBe(403);

    const refused = async (label: string, res: request.Response) => { expect(res.status, label).toBe(403); expect(res.body.error.code, label).toBe("PLAN_LIMIT"); };
    await refused("flow", await request(app).post("/responder/flows").set(o.auth).send({ name: "f", keywords: ["f"], steps: [{ question: "q", kind: "TEXT" }] }));
    await refused("knowledge", await request(app).post("/responder/knowledge").set(o.auth).send({ title: "t", text: "some text" }));
    await refused("integration", await request(app).post("/responder/integrations").set(o.auth).send({ name: "i", url: "https://hooks.example.com/a", events: ["contact.created"] }));
    await refused("broadcast", await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "hello" }));
    await refused("follow-up", await request(app).patch("/responder/profile").set(o.auth).send({ followUpEnabled: true }));
    await refused("media", await request(app).patch("/responder/profile").set(o.auth).send({ mediaUnderstanding: true }));
    await refused("story", await request(app).patch("/responder/profile").set(o.auth).send({ storyMentionReply: "thanks" }));
    const webchat = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "webchat" } });
    await refused("chat window", await request(app).post("/responder/connections").set(o.auth).send({ channelId: webchat.id, credentials: { domain: "example-shop.com" } }));
    // turning something off is always allowed
    expect((await request(app).patch("/responder/profile").set(o.auth).send({ followUpEnabled: false })).status).toBe(200);
    // the team: no plan for staff at all
    expect((await request(app).post("/business-staff").set(o.auth).send({ name: "Lina", role: "SUPPORT" })).status).toBe(402);

    // one connection of each kind
    const telegram = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
    await prisma.channelConnection.create({ data: { userId: o.id, channelId: telegram.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) } });
    const second = await request(app).post("/responder/connections").set(o.auth).send({ channelId: telegram.id, credentials: { botToken: "123456:ABCDEFGHIJKLMNOPQRSTUVWX" } });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("PLAN_CONNECTION_LIMIT");
  });

  it("can be switched off, then an account with no plan is not answered; its limits are the admin's to change", async () => {
    const o = await owner();
    await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars" });
    await setFreePlan({ enabled: false });
    expect((await o.say("c1")).row).toMatchObject({ status: "SKIPPED", reason: "basic_plan_required" });
    expect((await responderAccess(o.id)).allowed).toBe(false);
    await setFreePlan({ enabled: true, maxConnections: 3, limits: { ...DEFAULT_FREE_PLAN.limits, rules: 50 } });
    expect((await responderAccess(o.id))).toMatchObject({ allowed: true, free: true, maxConnections: 3, limits: { rules: 50 } });
    await restoreFreePlan();
  });
});

describe("A paid plan or the trial, and what happens when it ends", () => {
  it("opens the features its limits allow, and the account falls back to the free plan when it ends", async () => {
    const o = await owner();
    const plan = await o.give({ ...UNLIMITED, flows: 1, broadcasts: true, rules: null });
    const flow = { name: "f", keywords: ["f"], steps: [{ question: "q", kind: "TEXT" }] };
    expect((await request(app).post("/responder/flows").set(o.auth).send(flow)).status).toBe(201);
    expect((await request(app).post("/responder/flows").set(o.auth).send({ ...flow, name: "g" })).status).toBe(403); // the plan has one
    expect((await request(app).get("/responder/status").set(o.auth)).body).toMatchObject({ onFreePlan: false, hasActivePlan: true });

    await prisma.responderEntitlement.updateMany({ where: { userId: o.id, planId: plan.id }, data: { periodEnd: new Date(Date.now() - 1000) } });
    const status = (await request(app).get("/responder/status").set(o.auth)).body;
    expect(status).toMatchObject({ onFreePlan: true, running: true, hasActivePlan: false });
    expect((await request(app).post("/responder/broadcasts").set(o.auth).send({ text: "hello" })).status).toBe(403);
    // nothing was deleted: the flow is still there
    expect((await request(app).get("/responder/flows").set(o.auth)).body).toHaveLength(1);
  });
});

describe("The one paid plan", () => {
  it("is the $2/month open plan with 1,000 AI replies, and no other responder price stays active", async () => {
    const email = uniqueEmail("planadmin");
    await request(app).post("/auth/register").send({ email, password, fullName: "Plan Admin" });
    await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
    const login = await request(app).post("/auth/login").send({ email, password });
    created.push(login.body.user.id);
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const first = await request(app).post("/admin/responder/suggested-plans").set(auth);
    expect(first.status).toBe(201);
    expect([...first.body.created, ...first.body.existing]).toEqual(["المفتوحة"]);
    const active = await prisma.servicePlan.findMany({ where: { service: { in: ["RESPONDER_BASIC", "RESPONDER_CUSTOMER", "RESPONDER_MERCHANT"] }, isActive: true }, include: { features: true } });
    expect(active).toHaveLength(1);
    const open = active[0];
    expect(open).toMatchObject({ name: "المفتوحة", priceCents: 200, currency: "USD", durationDays: 30, includesAi: true, aiReplyLimit: 1000, maxConnections: null, removesBadge: true, trialDays: 0 });
    expect(open.limits).toMatchObject({ rules: null, repliesPerMonth: null, posts: null, welcome: true });
    expect(open.features.map((f) => f.text)).toContain("1000 رد ذكاء اصطناعي بالشهر");

    const again = await request(app).post("/admin/responder/suggested-plans").set(auth);
    expect(again.body.created).toHaveLength(0);
    expect(again.body.existing).toEqual(["المفتوحة"]);

    const patched = await request(app).patch(`/plans/${open.id}`).set(auth).send({ limits: { rules: null, repliesPerMonth: null, posts: null, welcome: true, flows: 5, broadcasts: true, widget: true, team: 4, knowledge: 3, integrations: 1, media: true, followUps: true, storyMention: true } });
    expect(patched.status).toBe(200);
    expect(patched.body.limits).toMatchObject({ flows: 5, team: 4, media: true });
    expect((await request(app).patch(`/plans/${open.id}`).set(auth).send({ limits: { flows: "many" } })).status).toBe(400);
    await request(app).post("/admin/responder/suggested-plans").set(auth);
    const saved = await request(app).put("/admin/settings").set(auth).send({ responder: { free: { enabled: true, maxConnections: 2, limits: { rules: 7 } } } });
    expect(saved.status).toBe(200);
    expect(saved.body.responder.free).toMatchObject({ enabled: true, maxConnections: 2, limits: { rules: 7, repliesPerMonth: 100, posts: 5, welcome: true } });
    await restoreFreePlan();
  });
});
