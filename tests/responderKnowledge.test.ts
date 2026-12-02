import request from "supertest";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { restoreFreePlan, unlimitedFreePlan } from "./planHelpers";

vi.mock("../src/lib/safeFetch", async (original) => ({ ...(await original<typeof import("../src/lib/safeFetch")>()), fetchPageText: vi.fn() }));

import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { fetchPageText, htmlToText, isPrivateAddress, parsePublicUrl, SafeFetchError } from "../src/lib/safeFetch";
import { knowledgeFor, passagesOf } from "../src/services/responderKnowledge.service";
import { uniqueEmail } from "./helpers";

const created: string[] = [];
beforeAll(async () => { await unlimitedFreePlan(); });
afterAll(async () => { await restoreFreePlan(); await prisma.responderKnowledge.deleteMany({ where: { userId: { in: created } } }); await prisma.$disconnect(); });

async function account() {
  const email = uniqueEmail("know");
  const password = "correct-horse-battery-staple";
  await request(app).post("/auth/register").send({ email, password, fullName: "Knowledge" });
  const login = await request(app).post("/auth/login").send({ email, password });
  created.push(login.body.user.id);
  return { id: login.body.user.id as string, auth: { Authorization: `Bearer ${login.body.token}` } };
}

describe("Reading a page safely", () => {
  it("refuses every address that is not a public one", () => {
    for (const a of ["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.1.2.3"]) expect(isPrivateAddress(a), a).toBe(true);
    for (const a of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111"]) expect(isPrivateAddress(a), a).toBe(false);
  });

  it("refuses addresses that are not web pages of a public host", () => {
    for (const u of ["ftp://example.com/a", "file:///etc/passwd", "http://localhost/x", "http://127.0.0.1/x", "http://[::1]/x", "http://169.254.169.254/latest", "https://user:pw@example.com/", "https://example.com:8080/", "not a url", "http://db.internal/x"]) {
      expect(() => parsePublicUrl(u), u).toThrow(SafeFetchError);
    }
    expect(parsePublicUrl("https://example.com/menu").hostname).toBe("example.com");
  });

  it("turns a page into its text", () => {
    const page = htmlToText("<html><head><title>Our shop &amp; menu</title><style>p{}</style></head><body><nav>Home</nav><script>alert(1)</script><h1>Opening hours</h1><p>Mon&nbsp;to Fri 9 &#8211; 5</p><ul><li>Tea</li><li>Coffee</li></ul></body></html>");
    expect(page.title).toBe("Our shop & menu");
    expect(page.text).toContain("Opening hours");
    expect(page.text).toContain("Tea");
    expect(page.text).not.toMatch(/alert|Home|p\{\}/);
  });
});

describe("The owner's notes", () => {
  it("are cut into passages and only the ones that fit the question are handed to the AI", async () => {
    expect(passagesOf("a\nb\nc")).toEqual(["a\nb\nc"]);
    expect(passagesOf("x".repeat(1500)).length).toBeGreaterThan(1);
    const o = await account();
    const filler = Array.from({ length: 40 }, (_, i) => `Line ${i} about something else entirely`).join("\n");
    await prisma.responderKnowledge.create({ data: { userId: o.id, kind: "TEXT", title: "Policy", content: `${filler}\nWe accept returns within 14 days with the receipt.\n${filler}` } });
    const hit = await knowledgeFor(o.id, "can I return the item?");
    expect(hit).toContain("returns within 14 days");
    expect(hit).toContain("[Policy]");
    expect(hit!.length).toBeLessThan(2600);
    expect(await knowledgeFor(o.id, "do you ship to Mars")).toBeUndefined(); // a large collection is not guessed at
    expect(await knowledgeFor((await account()).id, "anything")).toBeUndefined();
  });

  it("a small collection is given whole when no word fits", async () => {
    const o = await account();
    await prisma.responderKnowledge.create({ data: { userId: o.id, kind: "TEXT", title: "Hours", content: "Open every day from nine." } });
    expect(await knowledgeFor(o.id, "zzz qqq")).toContain("Open every day from nine.");
  });
});

describe("Teaching the AI over the API", () => {
  it("keeps notes, reads a page of the owner's site, refreshes it and deletes it", async () => {
    const o = await account();
    const text = await request(app).post("/responder/knowledge").set(o.auth).send({ title: "Delivery", text: "We deliver on Tuesdays." });
    expect(text.status).toBe(201);
    expect(text.body).toMatchObject({ title: "Delivery", kind: "TEXT", length: 23 });
    expect((await request(app).post("/responder/knowledge").set(o.auth).send({ title: "x", text: "y".repeat(20001) })).status).toBe(400);

    vi.mocked(fetchPageText).mockResolvedValueOnce({ title: "Our menu", text: "Falafel 5 dollars, tea 1 dollar, open daily." });
    const page = await request(app).post("/responder/knowledge").set(o.auth).send({ url: "https://example.com/menu" });
    expect(page.status).toBe(201);
    expect(page.body).toMatchObject({ title: "Our menu", kind: "URL", url: "https://example.com/menu" });

    vi.mocked(fetchPageText).mockResolvedValueOnce({ title: "Our menu", text: "Falafel 6 dollars now, tea 1 dollar, open daily." });
    const again = await request(app).post(`/responder/knowledge/${page.body.id}/refresh`).set(o.auth);
    expect(again.status).toBe(200);
    expect(again.body.preview).toContain("Falafel 6");
    expect((await request(app).post(`/responder/knowledge/${text.body.id}/refresh`).set(o.auth)).status).toBe(400);

    vi.mocked(fetchPageText).mockRejectedValueOnce(new SafeFetchError("ADDRESS_NOT_ALLOWED"));
    expect((await request(app).post("/responder/knowledge").set(o.auth).send({ url: "https://internal.example.com/" })).status).toBe(400);
    vi.mocked(fetchPageText).mockRejectedValueOnce(new SafeFetchError("FAILED", "HTTP 404"));
    expect((await request(app).post("/responder/knowledge").set(o.auth).send({ url: "https://example.com/gone" })).status).toBe(502);

    expect((await request(app).get("/responder/knowledge").set(o.auth)).body).toHaveLength(2);
    expect((await request(app).delete(`/responder/knowledge/${text.body.id}`).set(o.auth)).status).toBe(200);
    expect((await request(app).get("/responder/knowledge").set(o.auth)).body).toHaveLength(1);
  });

  it("is private to the account and limited in number", async () => {
    const a = await account();
    const b = await account();
    const made = await request(app).post("/responder/knowledge").set(a.auth).send({ title: "Mine", text: "secret price list" });
    expect((await request(app).delete(`/responder/knowledge/${made.body.id}`).set(b.auth)).status).toBe(404);
    expect((await request(app).get("/responder/knowledge").set(b.auth)).body).toEqual([]);
    for (let i = 0; i < 9; i++) expect((await request(app).post("/responder/knowledge").set(a.auth).send({ title: `n${i}`, text: "note" })).status).toBe(201);
    expect((await request(app).post("/responder/knowledge").set(a.auth).send({ title: "one too many", text: "note" })).status).toBe(409);
  });
});
