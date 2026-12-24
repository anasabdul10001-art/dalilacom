import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Role } from "@prisma/client";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";

// Two approved shops in different countries, one product each.
let syProduct: string;
let deProduct: string;
let noCountryProduct: string;
const tag = crypto.randomUUID().slice(0, 8);

async function shop(country: string | null, name: string, place: { cityId?: string; lat?: number; lng?: number } = {}) {
  const category = (await prisma.category.findFirst()) ?? (await prisma.category.create({ data: { name: "t", slug: `t-${tag}` } }));
  const user = await prisma.user.create({ data: { email: uniqueEmail("store"), passwordHash: "x", fullName: name, role: Role.MERCHANT, countryCode: country, cityId: place.cityId } });
  const merchant = await prisma.merchantProfile.create({ data: { userId: user.id, businessName: name, categoryId: category.id, latitude: place.lat, longitude: place.lng, approvalStatus: "APPROVED" } });
  const product = await prisma.product.create({
    data: { merchantId: merchant.id, name: `${name} product`, priceCents: 1000, stock: 5, storeSection: "electronics", icon: "📱" },
  });
  return product.id;
}

beforeAll(async () => {
  await prisma.country.upsert({ where: { isoCode2: "DE" }, update: {}, create: { name: "Germany", isoCode2: "DE", currencyCode: "EUR" } }); // an account may only choose a known country
  syProduct = await shop("SY", `سوري ${tag}`);
  deProduct = await shop("DE", `German ${tag}`);
  noCountryProduct = await shop(null, `بلا بلد ${tag}`);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const names = (res: request.Response) => res.body.items.map((p: { id: string }) => p.id);
const list = (country: string) => request(app).get("/store/products").query({ limit: 60 }).set("CF-IPCountry", country);

describe("the store only shows a shopper their own country's shops", () => {
  it("a visitor connecting from Syria sees Syria's shops (and the shops with no country set), not Germany's", async () => {
    const res = await list("SY");
    expect(res.status).toBe(200);
    expect(names(res)).toContain(syProduct);
    expect(names(res)).toContain(noCountryProduct);
    expect(names(res)).not.toContain(deProduct);
  });

  it("a visitor from Germany sees only Germany's shops", async () => {
    const res = await list("DE");
    expect(names(res)).toContain(deProduct);
    expect(names(res)).not.toContain(syProduct);
    expect(names(res)).not.toContain(noCountryProduct);
  });

  it("the account's own country wins over where it connects from", async () => {
    const email = uniqueEmail("shopper");
    const password = "Passw0rd!x";
    await request(app).post("/auth/register").send({ email, password, fullName: "Shopper", countryCode: "DE" });
    const login = await request(app).post("/auth/login").send({ email, password });
    const res = await request(app).get("/store/products").query({ limit: 60 }).set("CF-IPCountry", "SY").set("Authorization", `Bearer ${login.body.token}`);
    expect(names(res)).toContain(deProduct);
    expect(names(res)).not.toContain(syProduct);
  });

  it("the home page and the sections are scoped the same way, and another country's product is not found", async () => {
    const home = await request(app).get("/store/home").set("CF-IPCountry", "DE");
    expect(home.body.country).toBe("DE");
    expect(home.body.newest.map((p: { id: string }) => p.id)).not.toContain(syProduct);
    expect((await request(app).get(`/store/products/${syProduct}`).set("CF-IPCountry", "DE")).status).toBe(404);
    expect((await request(app).get(`/store/products/${deProduct}`).set("CF-IPCountry", "DE")).status).toBe(200);
  });

  it("a visitor whose country cannot be told is treated as the platform's first country", async () => {
    const res = await request(app).get("/store/home");
    expect(res.body.country).toBe("SY");
  });

  it("can be narrowed to one city, or to the shops within some kilometres of the shopper", async () => {
    const country = await prisma.country.upsert({ where: { isoCode2: "XT" }, update: {}, create: { name: "Test Country", isoCode2: "XT", currencyCode: "TST", defaultLanguage: "en" } });
    const cityA = await prisma.geoUnit.create({ data: { countryId: country.id, level: "CITY", name: `A ${tag}` } });
    const cityB = await prisma.geoUnit.create({ data: { countryId: country.id, level: "CITY", name: `B ${tag}` } });
    const inA = await shop("QQ", `shop A ${tag}`, { cityId: cityA.id, lat: 33.51, lng: 36.27 });
    const inB = await shop("QQ", `shop B ${tag}`, { cityId: cityB.id, lat: 36.2, lng: 37.13 });
    const get = (q: object) => request(app).get("/store/products").query({ limit: 60, ...q }).set("CF-IPCountry", "QQ");

    expect(names(await get({}))).toEqual(expect.arrayContaining([inA, inB]));

    const city = names(await get({ scope: "city", cityId: cityA.id }));
    expect(city).toContain(inA);
    expect(city).not.toContain(inB);

    const near = names(await get({ scope: "radius", lat: 33.52, lng: 36.28, radiusKm: 5 }));
    expect(near).toContain(inA);
    expect(near).not.toContain(inB);
    expect(names(await get({ scope: "radius", lat: 33.52, lng: 36.28, radiusKm: 500 }))).toEqual(expect.arrayContaining([inA, inB]));
  });

  it("prices are in the money of the shopper's country", async () => {
    await prisma.country.upsert({ where: { isoCode2: "QQ" }, update: { currencyCode: "QQD" }, create: { name: `Q ${tag}`, isoCode2: "QQ", currencyCode: "QQD" } });
    const market = await request(app).get("/geo/market").set("CF-IPCountry", "QQ");
    expect(market.body).toEqual({ country: "QQ", currencyCode: "QQD" });
    expect((await request(app).get("/store/home").set("CF-IPCountry", "QQ")).body.currency).toBe("QQD");
    expect((await request(app).get("/store/products").set("CF-IPCountry", "QQ")).body.currency).toBe("QQD");
    // a country nobody configured falls back to euros
    expect((await request(app).get("/geo/market").set("CF-IPCountry", "ZY")).body.currencyCode).toBe("EUR");
  });

  it("can list only the products that have a member price", async () => {
    const res = await request(app).get("/store/products").query({ deals: "1", limit: 60 }).set("CF-IPCountry", "SY");
    expect(res.status).toBe(200);
    expect(res.body.items.every((p: { memberDiscountEnabled: boolean }) => p.memberDiscountEnabled)).toBe(true);
  });

  it("while the platform serves a single country, everybody sees that country's shops and prices; with two, they are told apart again", async () => {
    const { resetMarketCache } = await import("../src/services/viewerCountry.service");
    const spy = vi.spyOn(prisma.country, "findMany");
    try {
      spy.mockResolvedValue([{ isoCode2: "SY" }] as never);
      resetMarketCache();
      const alone = await request(app).get("/store/products").query({ limit: 60 }).set("CF-IPCountry", "DE");
      expect(names(alone)).toContain(syProduct); // a visitor from Germany still sees Syria's shops
      expect(names(alone)).toContain(deProduct); // and, with one country only, every shop whatever its owner's account says
      expect((await request(app).get("/store/home").set("CF-IPCountry", "DE")).body.country).toBe("SY");

      spy.mockResolvedValue([{ isoCode2: "SY" }, { isoCode2: "DE" }] as never);
      resetMarketCache();
      const two = await request(app).get("/store/products").query({ limit: 60 }).set("CF-IPCountry", "DE");
      expect(names(two)).toContain(deProduct);
      expect(names(two)).not.toContain(syProduct);
    } finally {
      spy.mockRestore();
      resetMarketCache();
    }
  });
});

describe("search by shop name, listing date and number sold", () => {
  it("finds one shop's products by its name, never another country's shop", async () => {
    const byName = await request(app).get("/store/products").query({ merchant: `سوري ${tag}`, limit: 60 }).set("CF-IPCountry", "SY");
    expect(names(byName)).toEqual([syProduct]);
    const other = await request(app).get("/store/products").query({ merchant: `German ${tag}`, limit: 60 }).set("CF-IPCountry", "SY");
    expect(names(other)).toEqual([]);
  });

  it("narrows by the day a product was listed and by how many were sold", async () => {
    await prisma.product.update({ where: { id: syProduct }, data: { soldCount: 7, createdAt: new Date("2025-03-10T12:00:00Z") } });
    const get = (q: object) => request(app).get("/store/products").query({ merchant: `سوري ${tag}`, ...q }).set("CF-IPCountry", "SY");
    expect(names(await get({ from: "2025-03-10", to: "2025-03-10" }))).toEqual([syProduct]);
    expect(names(await get({ from: "2025-03-11" }))).toEqual([]);
    expect(names(await get({ to: "2025-03-09" }))).toEqual([]);
    expect(names(await get({ minSold: 7 }))).toEqual([syProduct]);
    expect(names(await get({ minSold: 8 }))).toEqual([]);
    expect(names(await get({ maxSold: 6 }))).toEqual([]);
    expect((await get({ from: "not-a-date" })).status).toBe(400);
  });
});

describe("the product page knows the shop's logo", () => {
  it("gives the seller's id, name and logo (the owner's photo, or none), so the page can show a card that opens the shop", async () => {
    const withLogo = await request(app).get(`/store/products/${syProduct}`).set("CF-IPCountry", "SY");
    expect(withLogo.status).toBe(200);
    expect(withLogo.body.merchant).toMatchObject({ name: expect.stringContaining(tag) });
    expect(withLogo.body.merchant.id).toBeTruthy();
    expect(withLogo.body.merchant.avatarUrl).toBeNull(); // no photo set yet

    const product = await prisma.product.findUniqueOrThrow({ where: { id: syProduct }, include: { merchant: true } });
    await prisma.user.update({ where: { id: product.merchant.userId }, data: { avatarUpdatedAt: new Date("2026-01-01T00:00:00Z") } });
    const after = await request(app).get(`/store/products/${syProduct}`).set("CF-IPCountry", "SY");
    expect(after.body.merchant.avatarUrl).toBe(`/profile/avatar/${product.merchant.userId}?v=${new Date("2026-01-01T00:00:00Z").getTime()}`);
  });
});

