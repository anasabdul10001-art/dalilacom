import { describe, it, expect, afterAll } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { uniqueEmail } from "./helpers";
import { mergeShopLinks, normalizeShopLink } from "../src/lib/shopSocialLinks";
import { renderSharePage } from "../src/lib/shareMeta";
import { anonymizeAccount } from "../src/services/accountDeletion.service";

const password = "correct-horse-battery-staple";
afterAll(async () => {
  await prisma.$disconnect();
});

describe("a shop's own social links: the address", () => {
  it("takes a user name, with or without @", () => {
    expect(normalizeShopLink("instagram", "@my.shop")).toBe("https://www.instagram.com/my.shop");
    expect(normalizeShopLink("instagram", "my.shop")).toBe("https://www.instagram.com/my.shop");
    expect(normalizeShopLink("tiktok", "myshop")).toBe("https://www.tiktok.com/@myshop");
    expect(normalizeShopLink("youtube", "@myshop")).toBe("https://www.youtube.com/@myshop");
    expect(normalizeShopLink("telegram", "my_shop")).toBe("https://t.me/my_shop");
  });

  it("takes a pasted link, makes it https and drops what sharing added", () => {
    expect(normalizeShopLink("instagram", "http://instagram.com/myshop?igsh=abc&utm_source=qr")).toBe("https://instagram.com/myshop");
    expect(normalizeShopLink("facebook", "m.facebook.com/profile.php?id=100&mibextid=z")).toBe("https://m.facebook.com/profile.php?id=100");
    expect(normalizeShopLink("website", "myshop.com/menu")).toBe("https://myshop.com/menu");
    expect(normalizeShopLink("website", "http://myshop.com")).toBe("http://myshop.com/");
    expect(normalizeShopLink("website", "متجري.com")).toMatch(/^https:\/\/xn--/);
    expect(normalizeShopLink("facebook", "  ")).toBe("");
  });

  it("refuses other sites, the platform without a page, and anything that is not a web address", () => {
    for (const [platform, text] of [
      ["instagram", "https://evil.example/instagram.com"], ["facebook", "https://facebook.com@evil.example/x"], ["facebook", "facebook.com"],
      ["instagram", "www.myshop.com"], ["tiktok", "https://nottiktok.com/x"], ["telegram", "javascript:alert(1)"], ["youtube", "my shop"],
      ["website", "javascript:alert(1)"], ["website", "localhost:4000"], ["website", "http://127.0.0.1/x"], ["website", "myshop"], ["website", "https://a:b@myshop.com"],
      ["website", "https://myshop.com/" + "a".repeat(400)],
    ] as const) expect(() => normalizeShopLink(platform, text), `${platform}: ${text}`).toThrow();
  });

  it("changes only what was sent", () => {
    const stored = { instagram: "https://www.instagram.com/a", tiktok: "https://www.tiktok.com/@a", other: "x" };
    expect(mergeShopLinks(stored, { tiktok: "", telegram: "a_shop" })).toEqual({ instagram: "https://www.instagram.com/a", telegram: "https://t.me/a_shop" });
    expect(mergeShopLinks(null, {})).toEqual({});
  });
});

describe("a shop's own social links: the profile", () => {
  it("are saved, shown on the public page, kept by an older app, refused when wrong, and gone with the account", async () => {
    const tag = crypto.randomUUID().slice(0, 6);
    const category = await prisma.category.create({ data: { name: `Soc ${tag}`, slug: `soc-${tag}` } });
    const email = uniqueEmail("shopsoc");
    await request(app).post("/auth/register").send({ email, password, fullName: "Soc owner" });
    const auth = { Authorization: `Bearer ${(await request(app).post("/auth/login").send({ email, password })).body.token}` };
    const { id } = (await request(app).post("/merchant/register").set(auth).send({ businessName: `Soc Shop ${tag}`, categoryId: category.id, address: "Mazzeh" })).body;
    await prisma.merchantProfile.update({ where: { id }, data: { approvalStatus: "APPROVED" } });

    expect((await request(app).get(`/merchant/${id}`)).body.socialLinks ?? null).toBeNull(); // nothing filled in, nothing to show

    const saved = await request(app).patch("/merchant/me").set(auth).send({ socialLinks: { instagram: "@soc.shop", website: "socshop.com", facebook: "" } });
    expect(saved.status).toBe(200);
    const links = { instagram: "https://www.instagram.com/soc.shop", website: "https://socshop.com/" };
    expect((await request(app).get(`/merchant/${id}`)).body.socialLinks).toEqual(links);
    expect((await request(app).get("/merchant/me").set(auth)).body.socialLinks).toEqual(links);
    expect(await renderSharePage(id)).toContain(`"sameAs":["https://www.instagram.com/soc.shop","https://socshop.com/"]`);

    // an app from before this feature sends the form without the links
    expect((await request(app).patch("/merchant/me").set(auth).send({ phone: "0999" })).status).toBe(200);
    expect((await request(app).get(`/merchant/${id}`)).body.socialLinks).toEqual(links);

    const bad = await request(app).patch("/merchant/me").set(auth).set("Accept-Language", "en").send({ phone: "0111", socialLinks: { tiktok: "https://evil.example/x" } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_SOCIAL_LINK");
    expect(bad.body.error.details).toEqual({ platform: "tiktok" });
    expect(bad.body.error.message).toMatch(/TikTok/);
    expect((await request(app).get(`/merchant/${id}`)).body).toMatchObject({ phone: "0999", socialLinks: links }); // nothing half saved

    const { userId } = await prisma.merchantProfile.findUniqueOrThrow({ where: { id } });
    await anonymizeAccount(userId);
    expect((await prisma.merchantProfile.findUniqueOrThrow({ where: { id } })).socialLinks).toBeNull();
  });
});
