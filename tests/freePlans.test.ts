import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { getSettings, saveSettings } from "../src/services/settings.service";
import { account, hire } from "./hrHelpers";

/** The free plans that never end (owner 2026-12-04): accounting and HR work without a paid plan, within small limits. */
let before: Awaited<ReturnType<typeof getSettings>>["freePlans"];
beforeAll(async () => {
  before = (await getSettings()).freePlans;
  await saveSettings({ freePlans: { accounting: { enabled: true, operationsPerMonth: 2, invoiceScan: false, export: false }, hr: { enabled: true, maxEmployees: 2 } } });
});
afterAll(async () => {
  await saveSettings({ freePlans: before });
  await prisma.$disconnect();
});

const entry = (a: { auth: object }) => request(app).post("/accounting/entries").set(a.auth).send({ type: "INCOME", category: "مبيعات", description: "Tea", amountCents: 500, currency: "EUR" });

describe("free plans", () => {
  it("accounting opens without a plan, counts the operations of the month, and keeps the export and invoice photos for paid plans", async () => {
    const a = await account("freeacc");
    expect((await request(app).get("/accounting/summary").set(a.auth)).status).toBe(200);
    expect((await entry(a)).status).toBe(201);
    expect((await entry(a)).status).toBe(201);
    const third = await entry(a);
    expect(third.status).toBe(402);
    expect(third.body.error.code).toBe("FREE_LIMIT_REACHED");
    expect((await request(app).get("/accounting/summary").set(a.auth)).status).toBe(200); // reading stays open
    expect((await request(app).get("/accounting/export.csv").set(a.auth)).status).toBe(402);
  });

  it("HR lets an owner without a plan start a company with a few employees", async () => {
    const o = await account("freehr");
    expect((await request(app).post("/hr/company").set(o.auth).send({ name: "Free Co" })).status).toBe(201);
    expect((await hire(o)).status).toBe(201);
    expect((await hire(o)).status).toBe(201);
    const third = await hire(o);
    expect(third.status).toBe(402);
    expect(third.body.error.code).toBe("FREE_LIMIT_REACHED");
  });

  it("the prices list carries the free plans, and switching one off closes it again", async () => {
    const catalog = (await request(app).get("/plans/catalog")).body;
    expect(catalog.accountingFree).toMatchObject({ operationsPerMonth: 2, invoiceScan: false, export: false });
    expect(catalog.hrFree).toMatchObject({ maxEmployees: 2 });
    await saveSettings({ freePlans: { accounting: { enabled: false, operationsPerMonth: 2, invoiceScan: false, export: false }, hr: { enabled: true, maxEmployees: 2 } } });
    const a = await account("freeoff");
    expect((await request(app).get("/accounting/summary").set(a.auth)).status).toBe(402);
    expect((await request(app).get("/plans/catalog")).body.accountingFree).toBeNull();
  });
});
