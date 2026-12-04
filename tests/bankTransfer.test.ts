import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { getSettings, saveSettings } from "../src/services/settings.service";

const password = "correct-horse-battery-staple";
let before: Awaited<ReturnType<typeof getSettings>>["payment"]["bank"];
let planId = "";
const bank = { enabled: true, bankName: "Test Bank", accountName: "Test Owner", iban: "DE00 0000 0000 0000 0000 00", swift: "TESTDEFF", currency: "EUR", instructions: "" };

async function account(prefix: string, role?: "ADMIN") {
  const email = uniqueEmail(prefix);
  expect((await request(app).post("/auth/register").send({ email, password, fullName: prefix })).status).toBe(201);
  if (role) await prisma.user.update({ where: { email }, data: { role } });
  const login = await request(app).post("/auth/login").send({ email, password });
  const row = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { id: row.id, auth: { Authorization: `Bearer ${login.body.token}` } };
}

beforeAll(async () => {
  before = (await getSettings()).payment.bank;
  planId = (await prisma.servicePlan.create({ data: { service: "ACCOUNTING", name: `Bank plan ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 1500, currency: "EUR" } })).id;
});
afterAll(async () => {
  await saveSettings({ payment: { bank: before } } as never); // only the bank part: other test files change the rest at the same time
  await prisma.$disconnect();
});

describe("paying a plan by bank transfer to the owner's account", () => {
  it("is not offered until the owner turns it on with an account holder and a number", async () => {
    await saveSettings({ payment: { bank: { ...bank, enabled: false } } } as never);
    const u = await account("bankoff");
    const opts = await request(app).get(`/billing/pay-options?planId=${planId}`).set(u.auth);
    expect(opts.status).toBe(200);
    expect(opts.body).toMatchObject({ amountCents: 1500, currency: "EUR", methods: { bank: false } });
    expect((await request(app).post("/billing/bank/start").set(u.auth).send({ planId })).status).toBe(503);
  });

  it("gives a code, takes the transfer number, and starts the plan once an admin approves, only once", async () => {
    await saveSettings({ payment: { bank } } as never);
    const u = await account("bankpay");
    const admin = await account("bankadmin", "ADMIN");

    expect((await request(app).get(`/billing/pay-options?planId=${planId}`).set(u.auth)).body.methods.bank).toBe(true);
    const start = await request(app).post("/billing/bank/start").set(u.auth).send({ planId });
    expect(start.status).toBe(201);
    expect(start.body.bank).toMatchObject({ accountName: "Test Owner", iban: bank.iban });
    expect(start.body.payment).toMatchObject({ amountCents: 1500, currency: "EUR", status: "AWAITING" });
    expect(start.body.payment.code).toMatch(/^DL-[A-Z2-9]{6}$/);
    // opening the page again keeps the same code
    expect((await request(app).post("/billing/bank/start").set(u.auth).send({ planId })).body.payment.id).toBe(start.body.payment.id);
    const id = start.body.payment.id;

    // a stranger cannot touch it; the owner of the request sends the number and a receipt photo
    const other = await account("bankother");
    expect((await request(app).post(`/billing/bank/${id}/submit`).set(other.auth).send({ transferNumber: "TRX-1" })).status).toBe(404);
    const png = Buffer.from("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082", "hex");
    expect((await request(app).post(`/billing/bank/${id}/receipt`).set(u.auth).set("Content-Type", "image/png").send(png)).status).toBe(200);
    const sent = await request(app).post(`/billing/bank/${id}/submit`).set(u.auth).send({ transferNumber: "TRX-12345", payerName: "Payer" });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ status: "SUBMITTED", transferNumber: "TRX-12345", hasReceipt: true });

    // the admin sees it waiting, with the receipt, and approves it
    const list = await request(app).get("/admin/bank-transfers?status=SUBMITTED").set(admin.auth);
    expect(list.body.find((p: { id: string }) => p.id === id)).toMatchObject({ code: start.body.payment.code, hasReceipt: true });
    const receipt = await request(app).get(`/admin/bank-transfers/${id}/receipt`).set(admin.auth);
    expect(receipt.status).toBe(200);
    expect(receipt.headers["content-type"]).toContain("image/png");
    expect((await request(app).get("/admin/bank-transfers").set(u.auth)).status).toBe(403);

    const ok = await request(app).post(`/admin/bank-transfers/${id}/approve`).set(admin.auth).send({});
    expect(ok.status).toBe(200);
    expect((await request(app).post(`/admin/bank-transfers/${id}/approve`).set(admin.auth).send({})).status).toBe(409);
    const subs = await prisma.platformSubscription.findMany({ where: { userId: u.id, planId } });
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ provider: "BANK", status: "ACTIVE", amountCents: 1500 });
    expect(subs[0].currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect((await request(app).post(`/billing/bank/${id}/submit`).set(u.auth).send({ transferNumber: "TRX-2" })).status).toBe(409);

    // paying again for the same plan adds its days after the time already paid
    const again = await request(app).post("/billing/bank/start").set(u.auth).send({ planId });
    expect(again.body.payment.id).not.toBe(id);
    await request(app).post(`/billing/bank/${again.body.payment.id}/submit`).set(u.auth).send({ transferNumber: "TRX-777" });
    await request(app).post(`/admin/bank-transfers/${again.body.payment.id}/approve`).set(admin.auth).send({});
    const latest = await prisma.platformSubscription.findFirstOrThrow({ where: { userId: u.id, planId }, orderBy: { currentPeriodEnd: "desc" } });
    expect(latest.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000);
  });

  it("tells the customer why when a transfer is refused, and starts nothing", async () => {
    await saveSettings({ payment: { bank } } as never);
    const u = await account("bankrej");
    const admin = await account("bankadm2", "ADMIN");
    const start = await request(app).post("/billing/bank/start").set(u.auth).send({ planId });
    await request(app).post(`/billing/bank/${start.body.payment.id}/submit`).set(u.auth).send({ transferNumber: "TRX-NOPE" });
    expect((await request(app).post(`/admin/bank-transfers/${start.body.payment.id}/reject`).set(admin.auth).send({ note: "no money arrived" })).status).toBe(200);
    expect(await prisma.platformSubscription.count({ where: { userId: u.id } })).toBe(0);
    const mine = await request(app).get("/billing/bank/mine").set(u.auth);
    expect(mine.body[0]).toMatchObject({ status: "REJECTED", adminNote: "no money arrived" });
    expect(await prisma.notification.count({ where: { userId: u.id, title: "لم يُقبل تحويلك البنكي" } })).toBe(1);
  });
});
