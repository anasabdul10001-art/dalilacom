import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import request from "supertest";

// The AI is a tiny dictionary here: the website's safety net is tested without a key.
const calls: string[][] = [];
vi.mock("../src/services/ai.service", async (original) => ({
  ...(await original<typeof import("../src/services/ai.service")>()),
  translateBatch: vi.fn(async (texts: string[], target: string) => {
    calls.push(texts);
    return texts.map((t) => (target === "English" && t === "ردود ثابتة بلا حد" ? "Unlimited fixed replies" : t === "بي بال PayPal" ? t : null));
  }),
}));

import { app } from "../src/server";
import { prisma } from "../src/prisma";

afterAll(async () => { await prisma.$disconnect(); });
beforeEach(async () => { calls.length = 0; await prisma.contentTranslation.deleteMany(); });

describe("the website's translation safety net", () => {
  it("translates a text left in Arabic on an English page, once, and serves it from the cache after", async () => {
    const first = await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد", "PayPal"] });
    expect(first.status).toBe(200);
    expect(first.body.translations).toEqual({ "ردود ثابتة بلا حد": "Unlimited fixed replies" });
    const again = await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد"] });
    expect(again.body.translations).toEqual({ "ردود ثابتة بلا حد": "Unlimited fixed replies" });
    expect(calls.length).toBe(1);
  });

  it("refuses an unknown language quietly and a bad request loudly", async () => {
    expect((await request(app).post("/i18n/translate").send({ lang: "xx", texts: ["نص"] })).body.translations).toEqual({});
    expect((await request(app).post("/i18n/translate").send({ lang: "en", texts: [] })).status).toBe(400);
  });
});

describe("a text the AI leaves as it is", () => {
  it("is remembered as done, so the AI is asked once only", async () => {
    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["بي بال PayPal"] });
    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["بي بال PayPal"] });
    expect(calls.length).toBe(1);
  });
});

describe("the admin's translations page", () => {
  it("lists what the AI made with its original, and a correction by hand stays", async () => {
    const email = `tr-admin-${Date.now()}@example.com`;
    const reg = await request(app).post("/auth/register").send({ email, password: "correct-horse-battery-staple", fullName: "Tr Admin" });
    expect(reg.status).toBe(201);
    await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
    const login = await request(app).post("/auth/login").send({ email, password: "correct-horse-battery-staple" });
    const auth = { Authorization: `Bearer ${login.body.token}` };

    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد"] });
    const list = await request(app).get("/admin/translations?lang=en&q=Unlimited").set(auth);
    expect(list.status).toBe(200);
    const row = list.body.items.find((r: { source: string }) => r.source === "ردود ثابتة بلا حد");
    expect(row.text).toBe("Unlimited fixed replies");

    expect((await request(app).put(`/admin/translations/${row.id}`).set(auth).send({ text: "Unlimited canned replies" })).body.edited).toBe(true);
    await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد"] });
    expect(calls.length).toBe(1); // the corrected one is not translated again
    const again = await request(app).post("/i18n/translate").send({ lang: "en", texts: ["ردود ثابتة بلا حد"] });
    expect(again.body.translations["ردود ثابتة بلا حد"]).toBe("Unlimited canned replies");

    expect((await request(app).get("/admin/translations").set({ Authorization: "Bearer nope" })).status).toBe(401);
    await request(app).delete(`/admin/translations/${row.id}`).set(auth);
    expect((await request(app).get("/admin/translations?q=Unlimited").set(auth)).body.total).toBe(0);
  });
});
