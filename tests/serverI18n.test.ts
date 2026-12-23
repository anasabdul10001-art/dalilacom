import crypto from "crypto";
import request from "supertest";
import { describe, it, expect, vi, afterAll } from "vitest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { emailService } from "../src/services/email.service";
import { notify } from "../src/services/notification.service";
import { translateText, translateHtml, localizeBody, localizeFields, localizeFieldErrors, keepOwnTexts, registeredLanguages } from "../src/i18n";
import { uniqueEmail } from "./helpers";

const sendSpy = vi.spyOn(emailService, "send").mockResolvedValue();
const PASSWORD = "correct-horse-battery-staple";

afterAll(async () => {
  await prisma.$disconnect();
});

async function account(prefix: string, headers: Record<string, string> = {}) {
  const email = uniqueEmail(prefix);
  const res = await request(app).post("/auth/register").set(headers).send({ email, password: PASSWORD, fullName: "I18n Tester" });
  expect(res.status).toBe(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { id: user.id, email, auth: { Authorization: `Bearer ${res.body.token}` } };
}

describe("translateText", () => {
  it("translates whole texts, texts with numbers and names, and leaves everything else alone", () => {
    expect(translateText("الباقة غير موجودة", "en")).toBe("Plan not found");
    expect(translateText("رصيدك 5 والاشتراك يكلّف 9. اشحن محفظتك أولًا.", "en")).toBe("Your balance is 5 and the subscription needs 9. Top up your wallet first.");
    expect(translateText("تبقّى 1 يوم على انتهاء عضويتك. جدّدها لتستمر في الاستفادة من الحسومات.", "en")).toContain("1 day left");
    expect(translateText("تبقّى 3 أيام على انتهاء عضويتك. جدّدها لتستمر في الاستفادة من الحسومات.", "en")).toContain("3 days left");
    expect(translateText("100 دليلكم كوين", "en")).toBe("100 Dalilacom Credits");
    expect(translateText("نص ما إله ترجمة", "en")).toBe("نص ما إله ترجمة");
    expect(translateText("Already English", "en")).toBe("Already English");
    expect(translateText("الباقة غير موجودة", "ar")).toBe("الباقة غير موجودة");
    expect(translateText("الباقة غير موجودة", "zz")).toBe("الباقة غير موجودة"); // a language without a pack stays Arabic
    expect(registeredLanguages()).toContain("en");
  });

  it("translates a page text by text and never touches names between tags", () => {
    const html = '<!doctype html><html lang="ar" dir="rtl"><title>تم الربط ✅</title><body><b>الباقة غير موجودة</b><b>دليلكم الأمل</b></body></html>';
    const out = translateHtml(html, "en");
    expect(out).toContain('<html lang="en" dir="ltr"');
    expect(out).toContain("<title>Connected ✅</title>");
    expect(out).toContain("<b>Plan not found</b>");
    expect(out).toContain("<b>دليلكم الأمل</b>"); // not an exact phrase: left as written
  });

  it("only rewrites message fields of a response body", () => {
    const body = { message: "الباقة غير موجودة", name: "الباقة غير موجودة", items: [{ message: "الباقة غير موجودة" }], error: { code: "X", message: "الباقة غير موجودة" } };
    expect(localizeBody(body, "en")).toEqual({ message: "Plan not found", name: "الباقة غير موجودة", items: [{ message: "الباقة غير موجودة" }], error: { code: "X", message: "Plan not found" } });
  });
});

describe("Arabic the server wrote never reaches a reader of another language", () => {
  const ARABIC = /[\u0621-\u064A]{2}/;
  const others = registeredLanguages().filter((l) => l !== "ur"); // Urdu is written in the same letters
  const sentences = [
    "Sam حجز موعدًا بتاريخ 2026-12-20 10:00.", "تم تثبيت موعدك لدى Sam", "ألغى Sam الموعد.", "موعدك لدى Sam في 2026-12-20 10:00.",
    "السبب: Bad photo. تم إرجاع المبلغ إلى محفظتك.", "تم قبول «Dress» وأصبح الزبائن يشاهدونه.", "«Sam» انضم لفريقك",
    "Sam حاول يسجّل من جهاز جديد (Xiaomi)", "الزبون رفض استلام الطلب ORD-1", "فاتورة بيع #12 — Sam", "مرتجع فاتورة شراء #3",
    "رواتب مستحقة للفترة من 2026-03-01 إلى 2026-03-31 · عدد الموظفين 4", "راتب Sam", "الطلب ORD-12",
    "تبقّى 3 أيام. جدّد الاشتراك ليستمر الرد على زبائنك.", "استخدمت 80 من 100 رد. بعد انتهاء الحصة يستمر المجيب بالقواعد والردود الثابتة.", "اكتملت حصة الذكاء الاصطناعي",
  ];
  it.each(others)("in %s", (lang) => {
    for (const text of sentences) expect(translateText(text, lang), text).not.toMatch(ARABIC);
  });

  it("translates a plan's own name inside a sentence, and no name a person chose", () => {
    expect(translateText("تم منحك خطة «الباقة الأساسية» لمدة 30 يومًا.", "en")).not.toMatch(ARABIC);
    expect(translateText("«مبيعات» انضم لفريقك", "en")).toBe("«مبيعات» joined your team");
  });

  it("translates the listed fields at any depth and leaves the rest, dates included", () => {
    const at = new Date();
    expect(localizeFields({ rows: [{ category: "مبيعات", name: "مبيعات", at }] }, new Set(["category"]), "en")).toEqual({ rows: [{ category: "Sales", name: "مبيعات", at }] });
    expect(localizeFields({ category: "مبيعات" }, new Set(["category"]), "ar")).toEqual({ category: "مبيعات" });
  });

  it("keeps the stored wording when a translated text comes back untouched", () => {
    expect(keepOwnTexts({ category: "Sales", description: "New words" }, { category: "مبيعات", description: "قديم" }, "en")).toEqual({ category: "مبيعات", description: "New words" });
  });

  it("says in plain words why a field was refused", async () => {
    const refusal = { error: { code: "VALIDATION_ERROR", message: "طلب غير صالح", details: { formErrors: [], fieldErrors: { a: ["Too small: expected string to have >=3 characters"], b: ["المنطقة الزمنية غير صالحة"], c: ["Invalid option: expected one of \"A\"|\"B\""] } } } };
    const fields = (lang: string) => (localizeFieldErrors(refusal, lang) as typeof refusal).error.details.fieldErrors;
    expect(fields("en")).toEqual({ a: ["Write at least 3 characters"], b: ["Invalid time zone"], c: ["Check what you wrote"] });
    expect(fields("ar").a).toEqual(["اكتب 3 أحرف على الأقل"]);
    const bad = { email: "x", password: "1", fullName: "S" };
    for (const lang of ["ar", "de"]) {
      const res = await request(app).post("/auth/register").set("Accept-Language", lang).send(bad);
      expect(res.status).toBe(400);
      const texts = Object.values(res.body.error.details.fieldErrors as Record<string, string[]>).flat();
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) {
        expect(text).not.toMatch(/expected|Invalid|Too small/);
        if (lang === "ar") expect(text).toMatch(ARABIC); else expect(text).not.toMatch(ARABIC);
      }
    }
  });
});

describe("The server answers in the language the client asks for", () => {
  it("returns Arabic by default and English for ?lang=en or Accept-Language", async () => {
    const wrong = { email: uniqueEmail("nobody"), password: "wrong-password-123" };
    const ar = await request(app).post("/auth/login").send(wrong);
    expect(ar.body.error.message).toBe("البريد الإلكتروني أو كلمة السر غير صحيحة");
    const byQuery = await request(app).post("/auth/login").query({ lang: "en" }).send(wrong);
    expect(byQuery.body.error.message).toBe("Incorrect email or password");
    const byHeader = await request(app).post("/auth/login").set("Accept-Language", "en-US,en;q=0.9").send(wrong);
    expect(byHeader.body.error.message).toBe("Incorrect email or password");
    expect(byHeader.body.error.code).toBeTruthy(); // the machine-readable code never changes
  });

  it("shows an error the server wrote in English as Arabic to an Arabic reader, and leaves English readers alone", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const ar = await request(app).get(`/merchant/${id}`);
    expect(ar.status).toBe(404);
    expect(ar.body.error.message).toBe("المحل غير موجود");
    expect(ar.body.error.code).toBe("NOT_FOUND");
    const en = await request(app).get(`/merchant/${id}`).query({ lang: "en" });
    expect(en.body.error.message).toBe("Merchant not found");
    const unknown = await request(app).get("/no-such-route");
    expect(unknown.body.error.message).toBe("غير موجود");
  });

  it("translates success messages and server-made pages", async () => {
    const forgot = await request(app).post("/auth/forgot-password").set("Accept-Language", "en").send({ email: uniqueEmail("ghost") });
    expect(forgot.body.message).toBe("If this email is registered, we sent a password reset link");

    const page = await request(app).get("/auth/verify-email").query({ token: "not-a-real-token-at-all" }).set("Accept-Language", "en");
    expect(page.status).toBe(400);
    expect(page.text).toContain("The verification link isn't valid.");
    expect(page.text).toContain('lang="en" dir="ltr"');
    const arPage = await request(app).get("/auth/verify-email").query({ token: "not-a-real-token-at-all" });
    expect(arPage.text).toContain("رابط التحقق غير صالح.");
    expect(arPage.text).toContain('dir="rtl"');
  });

  it("sends the verification email in the language of the request", async () => {
    sendSpy.mockClear();
    const en = await account("mailen", { "Accept-Language": "en" });
    const enMail = sendSpy.mock.calls.find((c) => c[0].to === en.email)![0];
    expect(enMail.subject).toBe("Confirm your email — Dalilacom");
    expect(enMail.text).toContain("valid for 24 hours");
    expect(enMail.text).toContain("/auth/verify-email?token=");

    const ar = await account("mailar");
    const arMail = sendSpy.mock.calls.find((c) => c[0].to === ar.email)![0];
    expect(arMail.subject).toBe("تأكيد بريدك الإلكتروني — دليلكم");
  });

  it("remembers the language on the account and rejects unknown ones", async () => {
    const user = await account("langprofile", { "Accept-Language": "en" });
    expect((await request(app).get("/profile/me").set(user.auth)).body.language).toBe("en"); // taken from the sign-up request
    expect((await request(app).patch("/profile/me").set(user.auth).send({ language: "ar" })).body.language).toBe("ar");
    expect((await request(app).patch("/profile/me").set(user.auth).send({ language: "xx" })).status).toBe(400);
  });

  it("names the pricing page and the responder channels in English", async () => {
    const catalog = await request(app).get("/plans/catalog").query({ lang: "en" });
    expect(catalog.body.creditName).toBe("Dalilacom Credits");
    const names = catalog.body.services.flatMap((s: { plans: { name: string }[] }) => s.plans.map((p) => p.name));
    expect(names).toContain("Open");
    const open = catalog.body.services.flatMap((s: { plans: { name: string; description: string | null; features: unknown[] }[] }) => s.plans).find((p: { name: string }) => p.name === "Open");
    expect(JSON.stringify([open.description, open.features])).not.toMatch(/[\u0600-\u06ff]/);

    const user = await account("channels");
    const channels = await request(app).get("/responder/channels").query({ lang: "en" }).set(user.auth);
    expect(channels.status).toBe(200);
    const telegram = channels.body.find((c: { key: string }) => c.key === "telegram");
    if (telegram) expect(telegram.fields[0].label).toBe("Bot Token (from @BotFather)");
  });
});

describe("Notifications and invoices follow the reader's language", () => {
  it("writes push/email in the recipient's language but keeps the inbox translatable", async () => {
    sendSpy.mockClear();
    const user = await account("notifen");
    await prisma.user.update({ where: { id: user.id }, data: { language: "en" } });

    await notify({ userId: user.id, type: "MEMBERSHIP_EXPIRING", title: "عضويتك تنتهي قريبًا", body: "تبقّى 3 أيام على انتهاء عضويتك. جدّدها لتستمر في الاستفادة من الحسومات." });
    const mail = sendSpy.mock.calls.find((c) => c[0].to === user.email && c[0].subject.includes("membership"))![0];
    expect(mail.subject).toBe("Your membership is about to expire");
    expect(mail.text).toContain("3 days left");

    const stored = await prisma.notification.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.title).toBe("عضويتك تنتهي قريبًا"); // the original is kept

    const asEnglish = await request(app).get("/notifications").set(user.auth).set("Accept-Language", "en");
    expect(asEnglish.body.items[0].title).toBe("Your membership is about to expire");
    const asArabic = await request(app).get("/notifications").set(user.auth);
    expect(asArabic.body.items[0].title).toBe("عضويتك تنتهي قريبًا");
  });

  it("prints an invoice in English, left to right, with the product name as the merchant wrote it", async () => {
    const owner = await account("i18nshop");
    const category = await prisma.category.upsert({ where: { slug: "i18n-test-cat" }, update: {}, create: { name: "I18n Test", slug: "i18n-test-cat" } });
    await prisma.merchantProfile.create({ data: { userId: owner.id, businessName: `متجر ${crypto.randomUUID().slice(0, 4)}`, categoryId: category.id, approvalStatus: "APPROVED" } });
    await prisma.user.update({ where: { id: owner.id }, data: { role: "MERCHANT" } });
    const product = await request(app).post("/products").set(owner.auth).send({ name: "ملغي", priceCents: 5000, stock: 5, categoryId: category.id }); // a name that is also an Arabic phrase
    expect(product.status).toBe(201);

    const customer = await account("i18nbuyer");
    await request(app).post("/cart/items").set(customer.auth).send({ productId: product.body.id, quantity: 1 });
    const order = (await request(app).post("/cart/checkout").set(customer.auth)).body[0];

    const en = (await request(app).get(`/invoices/order/${order.id}`).query({ lang: "en" }).set(customer.auth)).text;
    expect(en).toContain('<html lang="en" dir="ltr"');
    expect(en).toContain("Order invoice");
    expect(en).toContain("Invoice number");
    expect(en).toContain("Pending");
    expect(en).toContain("Total");
    expect(en).toContain("<td>ملغي</td>"); // user data is shown exactly as written
    expect(en).toMatch(/October|November|December|January|February|March|April|May|June|July|August|September/);
    expect(en).toContain("direction:ltr");

    const ar = (await request(app).get(`/invoices/order/${order.id}`).set(customer.auth)).text;
    expect(ar).toContain('<html lang="ar" dir="rtl"');
    expect(ar).toContain("فاتورة طلب");
    expect(ar).toContain("direction:rtl");
  });
});
