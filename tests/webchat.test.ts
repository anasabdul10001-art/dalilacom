import request from "supertest";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { originMatchesDomain, normalizeDomain } from "../src/services/channels/webchat.driver";
import { purgeOldWebchat } from "../src/services/webchat.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
let seq = 0;
const visitorId = () => `visitor${Date.now()}${++seq}abcdef`.slice(0, 30);
const SITE = "https://www.example-shop.com";

beforeAll(async () => {
  await prisma.socialChannel.upsert({ where: { key: "webchat" }, update: { driver: "WEBCHAT", isEnabled: true }, create: { key: "webchat", name: "Website chat", driver: "WEBCHAT" } });
});
afterAll(async () => {
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("webchat");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Web Chat" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `wc ${Date.now()}${++seq}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "webchat" } });
  const made = await request(app).post("/responder/connections").set(auth).send({ channelId: channel.id, credentials: { domain: "https://www.example-shop.com/", title: "Help", greeting: "Hello there" } });
  expect(made.status).toBe(201);
  const connection = (await request(app).get("/responder/connections").set(auth)).body.find((c: any) => c.driver === "WEBCHAT");
  const key = /data-key="([a-f0-9]+)"/.exec(connection.embedCode)![1];
  return { id, auth, channel, connection, key };
}

describe("The website a window may run on", () => {
  it("matches the site and its subdomains only", () => {
    expect(normalizeDomain("https://www.Example-Shop.com/path?x=1")).toBe("example-shop.com");
    expect(originMatchesDomain("https://www.example-shop.com", "example-shop.com")).toBe(true);
    expect(originMatchesDomain("https://shop.example-shop.com", "example-shop.com")).toBe(true);
    expect(originMatchesDomain("https://example-shop.com.evil.net", "example-shop.com")).toBe(false);
    expect(originMatchesDomain("https://evilexample-shop.com", "example-shop.com")).toBe(false);
    expect(originMatchesDomain(undefined, "example-shop.com")).toBe(false);
    expect(originMatchesDomain("not a url", "example-shop.com")).toBe(false);
  });
});

describe("Connecting the chat window", () => {
  it("needs a real website name, and gives the owner the line to paste", async () => {
    const o = await owner();
    expect(o.connection.embedCode).toMatch(/^<script src=".*\/widget\.js" data-key="[a-f0-9]{48}" async><\/script>$/);
    expect(o.connection.accountName).toBe("example-shop.com");
    const bad = await request(app).post("/responder/connections").set(o.auth).send({ channelId: o.channel.id, credentials: { domain: "localhost" } });
    expect(bad.status).toBe(400);
    const other = await request(app).post("/responder/connections").set(o.auth).send({ channelId: o.channel.id, credentials: { domain: "not a site" } });
    expect(other.status).toBe(400);
  });
});

describe("What the window calls", () => {
  it("is answered only for the owner's website", async () => {
    const o = await owner();
    const ok = await request(app).get(`/widget-api/${o.key}/config`).set("Origin", SITE);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ title: "Help", greeting: "Hello there" });
    expect(ok.headers["access-control-allow-origin"]).toBe(SITE);
    expect(ok.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect((await request(app).get(`/widget-api/${o.key}/config`).set("Origin", "https://evil.example")).status).toBe(403);
    expect((await request(app).get(`/widget-api/${o.key}/config`)).status).toBe(403);
    expect((await request(app).get(`/widget-api/${"0".repeat(48)}/config`).set("Origin", SITE)).status).toBe(403);
    const preflight = await request(app).options(`/widget-api/${o.key}/messages`).set("Origin", SITE).set("Access-Control-Request-Method", "POST");
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-methods"]).toContain("POST");
  });

  it("carries a visitor's message to the responder and its answer (with quick replies) back, to that visitor only", async () => {
    const o = await owner();
    await request(app).post("/responder/rules").set(o.auth).send({ name: "price", keywords: ["price"], replyTemplate: "Five dollars", buttons: ["Order", "Hours"] });
    const v = visitorId();
    const sent = await request(app).post(`/widget-api/${o.key}/messages`).set("Origin", SITE).send({ visitor: v, text: "What is the price?" });
    expect(sent.status).toBe(202);

    let messages: any[] = [];
    for (let i = 0; i < 30 && messages.length < 2; i++) {
      messages = (await request(app).get(`/widget-api/${o.key}/messages`).query({ visitor: v }).set("Origin", SITE)).body.messages;
      if (messages.length < 2) await new Promise((r) => setTimeout(r, 100));
    }
    expect(messages.map((m) => [m.from, m.text])).toEqual([["visitor", "What is the price?"], ["business", "Five dollars"]]);
    expect(messages[1].buttons).toEqual(["Order", "Hours"]);

    // only what is new after the last one the window has
    const after = (await request(app).get(`/widget-api/${o.key}/messages`).query({ visitor: v, after: messages[1].id }).set("Origin", SITE)).body.messages;
    expect(after).toEqual([]);
    // another visitor never sees it
    expect((await request(app).get(`/widget-api/${o.key}/messages`).query({ visitor: visitorId() }).set("Origin", SITE)).body.messages).toEqual([]);
    // an invalid visitor id, an empty message
    expect((await request(app).get(`/widget-api/${o.key}/messages`).query({ visitor: "short" }).set("Origin", SITE)).status).toBe(400);
    expect((await request(app).post(`/widget-api/${o.key}/messages`).set("Origin", SITE).send({ visitor: v, text: "  " })).status).toBe(400);
    expect((await request(app).post(`/widget-api/${o.key}/messages`).set("Origin", "https://evil.example").send({ visitor: v, text: "hi" })).status).toBe(403);

    // the owner sees the conversation and answers it by hand: the visitor gets that too
    const chats = (await request(app).get("/responder/conversations").set(o.auth)).body.conversations;
    expect(chats).toHaveLength(1);
    expect(chats[0].channel).toBe("Website chat");
    const reply = await request(app).post(`/responder/conversations/${chats[0].id}/send`).set(o.auth).send({ reply: "A person here" });
    expect(reply.status).toBe(201);
    const latest = (await request(app).get(`/widget-api/${o.key}/messages`).query({ visitor: v, after: messages[1].id }).set("Origin", SITE)).body.messages;
    expect(latest.map((m: any) => m.text)).toEqual(["A person here"]);

    // not a broadcast audience: the visitor may be gone
    expect((await request(app).get("/responder/broadcasts").set(o.auth)).body.recipients).toBe(0);
  });

  it("limits what one visitor can send in an hour, and forgets old messages", async () => {
    const o = await owner();
    const v = visitorId();
    const connection = await prisma.channelConnection.findFirstOrThrow({ where: { hookToken: o.key } });
    await prisma.webchatMessage.createMany({ data: Array.from({ length: 30 }, () => ({ connectionId: connection.id, visitorId: v, fromVisitor: true, text: "x" })) });
    expect((await request(app).post(`/widget-api/${o.key}/messages`).set("Origin", SITE).send({ visitor: v, text: "one more" })).status).toBe(429);

    await prisma.webchatMessage.updateMany({ where: { connectionId: connection.id }, data: { createdAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
    await purgeOldWebchat();
    expect(await prisma.webchatMessage.count({ where: { connectionId: connection.id } })).toBe(0);
  });
});
