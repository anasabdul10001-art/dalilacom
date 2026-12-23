import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Role, ServiceKind } from "@prisma/client";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { hasPaidAccounting, hasPaidHr } from "../src/services/freePlans.service";
import { uniqueEmail } from "./helpers";

// What the admin gives must really open the service, and what he takes back must really close it.
const password = "correct-horse-battery-staple";
let admin: { auth: { Authorization: string } };

async function account(role: Role = "CUSTOMER") {
  const email = uniqueEmail("grant");
  await request(app).post("/auth/register").send({ email, password, fullName: "Grant" });
  const { id } = await prisma.user.update({ where: { email }, data: { role } });
  const login = await request(app).post("/auth/login").send({ email, password });
  return { id, email, auth: { Authorization: `Bearer ${login.body.token}` } };
}
const plan = (service: ServiceKind) => prisma.servicePlan.create({ data: { service, name: `Grant ${crypto.randomUUID().slice(0, 6)}`, durationDays: 30, priceCents: 1000, currency: "USD", isActive: true } });
const give = (email: string, body: object) => request(app).post("/admin/service-grants").set(admin.auth).send({ userEmail: email, days: 10, ...body });
const change = (id: string, body: object) => request(app).patch(`/admin/service-grants/${id}`).set(admin.auth).send(body);
const revoke = (id: string) => request(app).delete(`/admin/service-grants/${id}`).set(admin.auth);

beforeAll(async () => { admin = await account("ADMIN"); });
afterAll(async () => {
  await prisma.servicePlan.updateMany({ where: { name: { startsWith: "Grant " } }, data: { isActive: false } });
  await prisma.$disconnect();
});

describe("accounting and HR grants", () => {
  for (const [service, has] of [["ACCOUNTING", hasPaidAccounting], ["HR", hasPaidHr]] as const) {
    it(`${service}: opens without choosing a plan, pauses, resumes, ends and is revoked`, async () => {
      const u = await account();
      expect(await has(u.id)).toBe(false);
      const grant = await give(u.email, { service });
      expect(grant.status).toBe(201);
      expect(await has(u.id)).toBe(true);
      await change(grant.body.id, { isActive: false });
      expect(await has(u.id)).toBe(false);
      await change(grant.body.id, { isActive: true });
      expect(await has(u.id)).toBe(true);
      await prisma.serviceGrant.update({ where: { id: grant.body.id }, data: { endsAt: new Date(Date.now() - 1000) } });
      expect(await has(u.id)).toBe(false);
      await change(grant.body.id, { permanent: true });
      expect(await has(u.id)).toBe(true);
      expect((await revoke(grant.body.id)).status).toBe(200);
      expect(await has(u.id)).toBe(false);
    });
  }
});

describe("membership grant", () => {
  it("gives a card, and revoking it brings the earlier card back", async () => {
    const u = await account();
    const [own, given] = [await plan("MEMBERSHIP"), await plan("MEMBERSHIP")];
    const mine = await prisma.membership.create({ data: { userId: u.id, planId: own.id, memberNumber: `M${crypto.randomUUID().slice(0, 8)}`, status: "ACTIVE", endDate: new Date(Date.now() + 5 * 86400000), qrSecret: "x" } });
    const latest = () => prisma.membership.findFirst({ where: { userId: u.id, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } });
    const grant = await give(u.email, { service: "MEMBERSHIP", planId: given.id });
    expect(grant.status).toBe(201);
    expect(await latest()).toMatchObject({ planId: given.id, status: "ACTIVE" });
    await revoke(grant.body.id);
    expect((await latest())?.id).toBe(mine.id);
  });
});

describe("shop plan grant", () => {
  const shop = async (planId: string | null, planEndsAt: Date | null) => {
    const u = await account("MERCHANT");
    const category = await prisma.category.create({ data: { name: "g", slug: `g-${crypto.randomUUID().slice(0, 8)}` } });
    await prisma.merchantProfile.create({ data: { userId: u.id, businessName: "Grant shop", categoryId: category.id, approvalStatus: "APPROVED", planId, planEndsAt } });
    const now = () => prisma.merchantProfile.findUniqueOrThrow({ where: { userId: u.id }, select: { planId: true, planEndsAt: true } });
    return { ...u, now };
  };

  it("replaces the shop's plan, and puts the old one back with its date when revoked", async () => {
    const [own, given] = [await plan("MERCHANT_ACCOUNT"), await plan("MERCHANT_ACCOUNT")];
    const ends = new Date(Date.now() + 3 * 86400000);
    const s = await shop(own.id, ends);
    const grant = await give(s.email, { service: "MERCHANT_ACCOUNT", planId: given.id, permanent: true });
    expect((await s.now()).planId).toBe(given.id);
    await revoke(grant.body.id);
    expect(await s.now()).toEqual({ planId: own.id, planEndsAt: ends });
  });

  it("works for a shop without a plan, follows a new end date, and leaves a plan bought later alone", async () => {
    const [given, bought] = [await plan("MERCHANT_ACCOUNT"), await plan("MERCHANT_ACCOUNT")];
    const s = await shop(null, null);
    const grant = await give(s.email, { service: "MERCHANT_ACCOUNT", planId: given.id });
    expect((await s.now()).planId).toBe(given.id);
    const longer = await change(grant.body.id, { days: 40 });
    expect((await s.now()).planEndsAt?.toISOString()).toBe(longer.body.endsAt);
    await change(grant.body.id, { isActive: false });
    expect((await s.now()).planId).toBeNull();
    await change(grant.body.id, { isActive: true });
    const later = new Date(Date.now() + 90 * 86400000);
    await prisma.merchantProfile.update({ where: { userId: s.id }, data: { planId: bought.id, planEndsAt: later } });
    await revoke(grant.body.id);
    expect(await s.now()).toEqual({ planId: bought.id, planEndsAt: later });
  });

  it("refuses a plan of another service", async () => {
    const u = await account();
    expect((await give(u.email, { service: "MERCHANT_ACCOUNT", planId: (await plan("ACCOUNTING")).id })).status).toBe(400);
  });

  it("lists every service's plans for the form, to an administrator only", async () => {
    const accounting = await plan("ACCOUNTING");
    const res = await request(app).get("/admin/service-grants/plans").set(admin.auth);
    expect(res.body).toContainEqual(expect.objectContaining({ id: accounting.id, service: "ACCOUNTING" }));
    expect((await request(app).get("/admin/service-grants/plans").set((await account()).auth)).status).toBe(403);
  });
});
