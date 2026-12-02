import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

vi.mock("../src/lib/safeFetch", async (original) => ({ ...(await original<typeof import("../src/lib/safeFetch")>()), postJson: vi.fn() }));

import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { deliver, sign, SHEETS_SCRIPT } from "../src/services/responderIntegration.service";
import { postJson, SafeFetchError } from "../src/lib/safeFetch";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: string[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;
const URL_OK = "https://hooks.example.com/abc123";
const posted = () => vi.mocked(postJson).mock.calls.map(([url, body, headers]) => ({ url, body: JSON.parse(body), headers, raw: body }));

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push(body.text);
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
beforeEach(() => { vi.mocked(postJson).mockReset(); vi.mocked(postJson).mockResolvedValue(200); });
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderIntegration.deleteMany({ where: { userId: { in: created } } });
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("integ");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Integration Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `integ ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  const say = (chat: string, text: string) => handleIncoming(connection, { conversationRef: chat, authorName: "Customer " + chat, text, externalId: newId() });
  const connect = async (events: string[], name = "Sheet") => (await request(app).post("/responder/integrations").set(auth).send({ name, url: URL_OK, events })).body;
  return { id, auth, say, connect };
}

const waitFor = async (check: () => boolean) => { for (let i = 0; i < 40 && !check(); i++) await new Promise((r) => setTimeout(r, 50)); };

describe("The owner's programs", () => {
  it("accept only a public https address, and show the secret once", async () => {
    const o = await owner();
    for (const url of ["http://hooks.example.com/a", "https://localhost/a", "https://127.0.0.1/a", "https://10.0.0.5/a", "ftp://x.example.com", "not a url"]) {
      expect((await request(app).post("/responder/integrations").set(o.auth).send({ name: "x", url, events: ["contact.created"] })).status, url).toBe(400);
    }
    expect((await request(app).post("/responder/integrations").set(o.auth).send({ name: "x", url: URL_OK, events: [] })).status).toBe(400);
    expect((await request(app).post("/responder/integrations").set(o.auth).send({ name: "x", url: URL_OK, events: ["something.else"] })).status).toBe(400);

    const made = await o.connect(["contact.created", "needs_person"]);
    expect(made.secret).toMatch(/^[a-f0-9]{48}$/);
    const list = (await request(app).get("/responder/integrations").set(o.auth)).body;
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(made.secret);
    expect(list[0]).toMatchObject({ name: "Sheet", url: URL_OK, events: ["contact.created", "needs_person"], isActive: true });
    expect((await request(app).patch(`/responder/integrations/${made.id}`).set(o.auth).send({ url: "http://insecure.example.com" })).status).toBe(400);
    expect((await request(app).patch(`/responder/integrations/${made.id}`).set(o.auth).send({ isActive: false })).body.isActive).toBe(false);
    const stranger = await owner();
    expect((await request(app).delete(`/responder/integrations/${made.id}`).set(stranger.auth)).status).toBe(404);
    expect((await request(app).delete(`/responder/integrations/${made.id}`).set(o.auth)).status).toBe(200);
    for (let i = 0; i < 5; i++) await o.connect(["contact.created"], `n${i}`);
    expect((await request(app).post("/responder/integrations").set(o.auth).send({ name: "six", url: URL_OK, events: ["contact.created"] })).status).toBe(409);
  });

  it("send a signed test message and remember how it went", async () => {
    const o = await owner();
    const made = await o.connect(["contact.created"]);
    const ok = await request(app).post(`/responder/integrations/${made.id}/test`).set(o.auth);
    expect(ok.body).toMatchObject({ ok: true, integration: { lastStatus: "OK 200" } });
    const [call] = posted();
    expect(call.url).toBe(URL_OK);
    expect(call.body.event).toBe("test");
    expect(call.headers["X-Dalilacom-Signature"]).toBe(sign(made.secret, call.raw));
    expect(call.headers["X-Dalilacom-Event"]).toBe("test");

    vi.mocked(postJson).mockRejectedValueOnce(new SafeFetchError("FAILED", "ECONNREFUSED"));
    const down = await request(app).post(`/responder/integrations/${made.id}/test`).set(o.auth);
    expect(down.body).toMatchObject({ ok: false, integration: { lastStatus: "FAILED (ECONNREFUSED)" } });
    vi.mocked(postJson).mockResolvedValueOnce(500);
    expect(await deliver(made.id, "test", {})).toBe(false);
    vi.mocked(postJson).mockResolvedValueOnce(302); // a redirect (Google's script answers so): the message was taken
    expect(await deliver(made.id, "test", {})).toBe(true);
  });

  it("hear about a new customer, a completed request and a message that needs a person, each only if they listen to it", async () => {
    const o = await owner();
    const all = await o.connect(["contact.created", "flow.completed", "needs_person"], "All");
    const onlyFlows = await o.connect(["flow.completed"], "Flows");
    const off = await o.connect(["contact.created"], "Off");
    await request(app).patch(`/responder/integrations/${off.id}`).set(o.auth).send({ isActive: false });
    await request(app).post("/responder/flows").set(o.auth).send({ name: "Order", keywords: ["order"], steps: [{ question: "Your name?", kind: "NAME" }, { question: "Phone?", kind: "PHONE" }], doneMessage: "Thanks" });

    await o.say("c1", "hello");
    await waitFor(() => posted().some((p) => p.body.event === "contact.created"));
    const created1 = posted().filter((p) => p.body.event === "contact.created");
    expect(created1).toHaveLength(1); // not for the integration that is off, and only once
    expect(created1[0].body.data).toMatchObject({ name: "Customer c1", channel: "Telegram" });
    expect(created1[0].headers["X-Dalilacom-Signature"]).toBe(sign(all.secret, created1[0].raw));
    await o.say("c1", "hello again");
    await new Promise((r) => setTimeout(r, 200));
    expect(posted().filter((p) => p.body.event === "contact.created")).toHaveLength(1); // a known customer is not new

    await o.say("c2", "order");
    await o.say("c2", "Sami Hamed");
    await o.say("c2", "+963 944 123 456");
    await waitFor(() => posted().some((p) => p.body.event === "flow.completed" && p.url === URL_OK));
    const done = posted().filter((p) => p.body.event === "flow.completed");
    expect(done).toHaveLength(2); // the two that listen to it
    expect(done[0].body.data).toMatchObject({ flow: "Order", name: "Sami Hamed", phone: "+963944123456", channel: "Telegram", answers: [{ question: "Your name?", answer: "Sami Hamed" }, { question: "Phone?", answer: "+963944123456" }] });

    await o.say("c3", "this is terrible, I am angry, bad service");
    await waitFor(() => posted().some((p) => p.body.event === "needs_person"));
    const needs = posted().filter((p) => p.body.event === "needs_person");
    expect(needs).toHaveLength(1);
    expect(needs[0].body.data).toMatchObject({ name: "Customer c3", reason: "complaint" });
    void onlyFlows;
  });

  it("gives the script for a Google Sheet", async () => {
    const o = await owner();
    const res = await request(app).get("/responder/integrations/sheets-script").set(o.auth);
    expect(res.body.script).toBe(SHEETS_SCRIPT);
    expect(SHEETS_SCRIPT).toContain("doPost");
  });
});
