import request from "supertest";
import { describe, it, expect, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { encryptJson } from "../src/services/crypto.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
afterAll(async () => {
  await prisma.responderInteraction.deleteMany({ where: { userId: { in: created } } });
  await prisma.$disconnect();
});

async function account() {
  const email = uniqueEmail("export");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Export Me" });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

describe("Download my data: the auto-responder", () => {
  it("holds the settings, rules, conversations and customers, and none of the keys or anyone else's records", async () => {
    const mine = await account();
    const other = await account();
    expect((await request(app).get("/profile/export").set(mine.auth)).body.autoResponder).toBeNull();
    const channel = await prisma.socialChannel.upsert({ where: { key: "telegram" }, update: {}, create: { key: "telegram", name: "Telegram", driver: "TELEGRAM" } });
    for (const [who, secret, text] of [[mine, "SECRET-BOT-TOKEN-MINE", "my customer asks"], [other, "SECRET-BOT-TOKEN-OTHER", "someone else's customer"]] as const) {
      const hookToken = `HOOK-${who.id}`;
      const connection = await prisma.channelConnection.create({ data: { userId: who.id, channelId: channel.id, accountName: "My Bot", hookToken, credentialsEnc: encryptJson({ botToken: secret }) } });
      await prisma.responderSubscription.upsert({ where: { userId: who.id }, update: { welcomeMessage: "Welcome" }, create: { userId: who.id, welcomeMessage: "Welcome" } });
      await prisma.responderRule.create({ data: { userId: who.id, name: "price", keywords: ["price"], replyTemplate: "Ten" } });
      const base = { userId: who.id, connectionId: connection.id, conversationRef: "tg:5", authorName: "Sami" };
      await prisma.responderInteraction.create({ data: { ...base, message: text, reply: "Ten", greetings: ["Welcome"], status: "SENT" } });
      await prisma.responderContact.create({ data: { ...base, phone: "+491701234567", tags: ["vip"], note: "likes tea" } });
    }
    const res = await request(app).get("/profile/export").set(mine.auth);
    expect(res.status).toBe(200);
    const data = res.body.autoResponder;
    expect(data.settings.welcomeMessage).toBe("Welcome");
    expect(data.connections).toEqual([expect.objectContaining({ channel: "Telegram", accountName: "My Bot" })]);
    expect(data.rules).toHaveLength(1);
    expect(data.messages).toEqual([expect.objectContaining({ account: "My Bot", message: "my customer asks", reply: "Ten", greetings: ["Welcome"], byOwner: false })]);
    expect(data.customers).toEqual([expect.objectContaining({ authorName: "Sami", phone: "+491701234567", tags: ["vip"], note: "likes tea" })]);
    for (const secret of ["SECRET-BOT-TOKEN", "HOOK-", "credentialsEnc", "hookToken", "someone else", other.id]) expect(res.text).not.toContain(secret);
  });
});
