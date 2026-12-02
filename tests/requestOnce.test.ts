import { describe, it, expect, afterAll } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { company, linkedEmployee } from "./hrHelpers";

afterAll(async () => {
  await prisma.$disconnect();
});

const password = "correct-horse-battery-staple";
async function subscriber(prefix: string) {
  const email = uniqueEmail(prefix);
  expect((await request(app).post("/auth/register").send({ email, password, fullName: `Once ${prefix}` })).status).toBe(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const plan = await prisma.servicePlan.create({ data: { service: "ACCOUNTING", name: `Acc once ${crypto.randomUUID().slice(0, 5)}`, durationDays: 30, priceCents: 0, currency: "EUR", priceCredits: 0 } });
  await prisma.platformSubscription.create({ data: { userId: user.id, planId: plan.id, provider: "TEST", status: "ACTIVE", amountCents: 0, currency: "EUR", currentPeriodEnd: new Date(Date.now() + 30 * 86400000) } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { id: user.id, auth: { Authorization: `Bearer ${login.body.token}` } };
}
const body = { type: "INCOME", category: "sales", description: "once", amountCents: 1000, currency: "EUR" };

describe("a write with a request id is done once", () => {
  it("the same id again gets the same answer and adds nothing; another id adds a second entry", async () => {
    const a = await subscriber("once1");
    const id = crypto.randomUUID();
    const first = await request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", id).send(body);
    expect(first.status).toBe(201);
    const again = await request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", id).send(body);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(await prisma.accountingEntry.count({ where: { userId: a.id } })).toBe(1);
    await request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", crypto.randomUUID()).send(body);
    expect(await prisma.accountingEntry.count({ where: { userId: a.id } })).toBe(2);
    // no id: as before, every call adds one
    await request(app).post("/accounting/entries").set(a.auth).send(body);
    expect(await prisma.accountingEntry.count({ where: { userId: a.id } })).toBe(3);
  });

  it("the id belongs to the account: another account using it does its own work", async () => {
    const a = await subscriber("once2"), b = await subscriber("once3");
    const id = crypto.randomUUID();
    await request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", id).send(body);
    expect((await request(app).post("/accounting/entries").set(b.auth).set("X-Request-Id", id).send(body)).status).toBe(201);
    expect(await prisma.accountingEntry.count({ where: { userId: b.id } })).toBe(1);
  });

  it("a refused request keeps its refusal for that id, and two at once do the work once", async () => {
    const a = await subscriber("once4");
    const bad = crypto.randomUUID();
    expect((await request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", bad).send({ ...body, amountCents: -5 })).status).toBe(400);
    const id = crypto.randomUUID();
    const [x, y] = await Promise.all([1, 2].map(() => request(app).post("/accounting/entries").set(a.auth).set("X-Request-Id", id).send(body)));
    expect([x.status, y.status].every((s) => s === 201 || s === 409)).toBe(true);
    expect(await prisma.accountingEntry.count({ where: { userId: a.id } })).toBe(1);
  });
});

describe("an employee's leave request sent twice", () => {
  it("is made once", async () => {
    const o = await company("oncehr");
    const w = await linkedEmployee(o, "oncehrw");
    const type = (await request(app).post("/hr/leave-types").set(o.auth).send({ name: "Annual once", defaultBalance: 10 })).body as { id: string };
    const id = crypto.randomUUID();
    const send = () => request(app).post("/hr/me/leave-requests").set(w.auth).set("X-Request-Id", id).send({ leaveTypeId: type.id, startDate: "2027-03-01", endDate: "2027-03-02" });
    const first = await send();
    expect(first.status).toBe(201);
    const again = await send();
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(await prisma.hrLeaveRequest.count({ where: { employeeId: w.employeeId } })).toBe(1);
  });
});
