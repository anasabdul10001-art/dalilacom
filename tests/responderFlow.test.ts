import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { handleIncoming } from "../src/services/responder.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
const sent: { text: string; keyboard?: string[] }[] = [];
let seq = 0;
const newId = () => `${Date.now()}${++seq}`;

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (typeof body.text === "string") sent.push({ text: body.text, keyboard: body.reply_markup?.keyboard?.map((row: any[]) => row[0].text) });
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }));
  await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: { driver: "TELEGRAM", isEnabled: true }, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function owner() {
  const email = uniqueEmail("flow");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Flow Owner" });
  const login = await request(app).post("/auth/login").send({ email, password });
  const id = login.body.user.id as string;
  created.push(id);
  const auth = { Authorization: `Bearer ${login.body.token}` };
  const plan = await prisma.servicePlan.create({ data: { service: "RESPONDER_BASIC", name: `flow ${newId()}`, durationDays: 30, trialDays: 30, priceCents: 500, currency: "USD", priceCredits: 500, isActive: true, includesAi: false, aiReplyLimit: 0, removesBadge: true } });
  expect((await request(app).post(`/responder/plans/${plan.id}/trial`).set(auth)).status).toBe(201);
  const channel = await prisma.socialChannel.findUniqueOrThrow({ where: { key: "telegram" } });
  const connection = await prisma.channelConnection.create({
    data: { userId: id, channelId: channel.id, hookToken: crypto.randomBytes(24).toString("hex"), credentialsEnc: encryptJson({ botToken: "1:test" }) },
    include: { channel: true },
  });
  const say = async (chat: string, text: string) => {
    sent.length = 0;
    const row = await handleIncoming(connection, { conversationRef: chat, authorName: "Sami", text, externalId: newId() });
    return { row, out: [...sent] };
  };
  return { id, auth, say };
}

const flow = {
  name: "Order",
  keywords: ["order"],
  steps: [
    { question: "What is your name?", kind: "NAME" },
    { question: "Which size?", kind: "CHOICE", options: ["Small", "Large"] },
    { question: "Your phone number?", kind: "PHONE" },
    { question: "Anything to add?", kind: "TEXT" },
  ],
  doneMessage: "Thanks, we will call you.",
};

describe("Multi-step conversations", () => {
  it("validate what the owner writes", async () => {
    const o = await owner();
    expect((await request(app).post("/responder/flows").set(o.auth).send({ ...flow, steps: [] })).status).toBe(400);
    expect((await request(app).post("/responder/flows").set(o.auth).send({ ...flow, steps: [{ question: "Size?", kind: "CHOICE", options: ["One"] }] })).status).toBe(400);
    expect((await request(app).post("/responder/flows").set(o.auth).send({ ...flow, steps: new Array(9).fill({ question: "q", kind: "TEXT" }) })).status).toBe(400);
    const made = await request(app).post("/responder/flows").set(o.auth).send(flow);
    expect(made.status).toBe(201);
    expect((await request(app).patch(`/responder/flows/${made.body.id}`).set(o.auth).send({ isActive: false })).body).toMatchObject({ isActive: false, name: "Order" });
    expect((await request(app).get("/responder/flows").set(o.auth)).body).toHaveLength(1);
  });

  it("ask the steps one by one, keep the answers, fill the customer list and tell the owner", async () => {
    const o = await owner();
    await request(app).post("/responder/flows").set(o.auth).send(flow);

    let r = await o.say("c1", "I want to order");
    expect(r.out.map((m) => m.text)).toEqual(["What is your name?"]);
    r = await o.say("c1", "Sami Hamed");
    expect(r.out[0]).toMatchObject({ text: "Which size?", keyboard: ["Small", "Large"] });
    r = await o.say("c1", "huge"); // not one of the choices: asked again
    expect(r.out[0].text).toContain("Which size?");
    r = await o.say("c1", "Large");
    expect(r.out[0].text).toBe("Your phone number?");
    r = await o.say("c1", "+963 944 123 456");
    expect(r.out[0].text).toBe("Anything to add?");
    r = await o.say("c1", "Deliver after 5");
    expect(r.out.map((m) => m.text)).toEqual(["Thanks, we will call you."]);
    expect(r.row.reason).toBe("flow_done");

    const done = (await request(app).get("/responder/flow-requests").set(o.auth)).body;
    expect(done).toHaveLength(1);
    expect(done[0].answers.map((a: any) => a.answer)).toEqual(["Sami Hamed", "Large", "+963944123456", "Deliver after 5"]);
    const contact = await prisma.responderContact.findFirstOrThrow({ where: { userId: o.id, conversationRef: "c1" } });
    expect(contact).toMatchObject({ name: "Sami Hamed", phone: "+963944123456" });
    expect(await prisma.notification.count({ where: { userId: o.id, title: "Order" } })).toBe(1);

    // finished: the next message is an ordinary one again, and the word starts a new run
    r = await o.say("c1", "I want to order again");
    expect(r.out[0].text).toBe("What is your name?");
  });

  it("can be left, are dropped after a day, and do not start on a complaint or in a comment", async () => {
    const o = await owner();
    await request(app).post("/responder/flows").set(o.auth).send(flow);

    await o.say("c2", "order");
    const left = await o.say("c2", "cancel");
    expect(left.out[0].text).toMatch(/cancelled|إلغاء/i);
    expect(await prisma.responderFlowRun.count({ where: { userId: o.id, status: "ACTIVE" } })).toBe(0);

    await o.say("c3", "order");
    await prisma.responderFlowRun.updateMany({ where: { userId: o.id, conversationRef: "c3" }, data: { updatedAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    const stale = await o.say("c3", "hello");
    expect(stale.out.some((m) => m.text === "Which size?")).toBe(false);
    expect(await prisma.responderFlowRun.count({ where: { userId: o.id, conversationRef: "c3", status: "ACTIVE" } })).toBe(0);

    const upset = await o.say("c4", "my order is terrible, I am angry, bad service");
    expect(upset.out.some((m) => m.text === "What is your name?")).toBe(false);
    const comment = await o.say("comment:77", "order");
    expect(comment.out.some((m) => m.text === "What is your name?")).toBe(false);
  });

  it("an invalid phone number is asked once more and then accepted as written", async () => {
    const o = await owner();
    await request(app).post("/responder/flows").set(o.auth).send({ ...flow, steps: [{ question: "Phone?", kind: "PHONE" }] });
    await o.say("c5", "order");
    const again = await o.say("c5", "no phone");
    expect(again.out[0].text).toContain("Phone?");
    const done = await o.say("c5", "still no phone");
    expect(done.row.reason).toBe("flow_done");
    const run = (await request(app).get("/responder/flow-requests").set(o.auth)).body[0];
    expect(run.answers[0].answer).toBe("still no phone");
  });
});
