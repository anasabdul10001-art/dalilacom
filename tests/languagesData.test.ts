import fs from "fs";
import vm from "vm";
import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/server";
import { prisma } from "../src/prisma";
import { ensureWorldCountries } from "../src/services/worldGeo.service";
import { PRODUCT_CATEGORY_TR, STORE_SECTION_TR } from "../src/data/localNames";
import { SUPPORTED_LANGUAGES } from "../src/lib/languages";
import { STORE_SECTIONS, localizeSection } from "../src/lib/storeSections";

afterAll(async () => {
  await prisma.$disconnect();
});

const CYRILLIC = /[Ѐ-ӿ]/;

describe("Names in the languages beyond Arabic and English", () => {
  it("shows country names in the reader's language, with no Arabic or English left", async () => {
    await ensureWorldCountries();
    const de = (await request(app).get("/geo/countries?lang=de")).body.find((c: { isoCode2: string }) => c.isoCode2 === "FR");
    expect(de.nameEnglish).toBe("Frankreich");
    const ru = (await request(app).get("/geo/countries?lang=ru")).body.find((c: { isoCode2: string }) => c.isoCode2 === "FR");
    expect(ru.nameEnglish).toMatch(CYRILLIC);
    const en = (await request(app).get("/geo/countries?lang=en")).body.find((c: { isoCode2: string }) => c.isoCode2 === "FR");
    expect(en.nameEnglish).toBe("France");
  });

  it("names every store section and product category in German, Russian and Ukrainian", () => {
    for (const section of STORE_SECTIONS) {
      for (const lang of ["de", "ru", "uk", "tr", "hi", "ur", "es", "fr"]) expect(STORE_SECTION_TR[section.id]?.[lang], `${section.id} ${lang}`).toBeTruthy();
    }
    expect(localizeSection(STORE_SECTIONS[0], "ru").nameEn).toMatch(CYRILLIC);
    expect(localizeSection(STORE_SECTIONS[0], "en").nameEn).toBe(STORE_SECTIONS[0].nameEn);
    for (const [slug, names] of Object.entries(PRODUCT_CATEGORY_TR)) {
      for (const lang of ["de", "ru", "uk", "tr", "hi", "ur", "es", "fr"]) expect(names[lang]?.trim(), `${slug} ${lang}`).toBeTruthy();
    }
    expect(Object.values(PRODUCT_CATEGORY_TR).every((n) => CYRILLIC.test(n.ru) && CYRILLIC.test(n.uk))).toBe(true);
  });
});

describe("French words", () => {
  it("finds a profession typed without its accents or its joined letters", async () => {
    const { withoutAccents, normalizeText } = await import("../src/services/category.service");
    expect(withoutAccents(normalizeText("Médecin"))).toBe("medecin");
    expect(withoutAccents(normalizeText("Maçon"))).toBe("macon");
    expect(withoutAccents(normalizeText("Œufs"))).toBe("oeufs");
  });

  it("reads orders, bookings, cancelling and leaving in French", async () => {
    const { intentOf } = await import("../src/lib/orderIntent");
    const { isStopRequest, isCancelRequest } = await import("../src/lib/stopWords");
    expect(intentOf("Je voudrais commander deux pizzas")).toEqual({ book: false, order: true });
    expect(intentOf("Puis-je prendre rendez-vous demain ?")).toEqual({ book: true, order: false });
    expect(intentOf("Rendez-moi mon argent")).toEqual({ book: false, order: false });
    expect(intentOf("Où est ma commande ?")).toEqual({ book: false, order: false });
    expect(intentOf("Je veux annuler mon rendez-vous")).toEqual({ book: false, order: false });
    expect(isStopRequest("Arrêter")).toBe(true);
    expect(isCancelRequest("annuler")).toBe(true);
  });
});

describe("The names of the languages in the menus", () => {
  it("are written in the language on screen", () => {
    const context = vm.createContext({ window: { alert() {}, confirm() {}, prompt() {} }, document: {}, navigator: {} });
    vm.runInContext(fs.readFileSync("public/app/i18n.js", "utf8"), context);
    for (const l of SUPPORTED_LANGUAGES) vm.runInContext(`LANGS.${l.code} = { name: ${JSON.stringify(l.name)}, dir: "${l.dir}" }`, context);
    const names = (screen: string) => vm.runInContext(`LANG = "${screen}"; Object.keys(LANGS).map(langName)`, context) as string[];
    expect(names("ar")).toEqual(["العربية", "الإنجليزية", "الألمانية", "الروسية", "الأوكرانية", "التركية", "الهندية", "الأردية", "الإسبانية", "الفرنسية"]);
    expect(names("en")).toEqual(["Arabic", "English", "German", "Russian", "Ukrainian", "Turkish", "Hindi", "Urdu", "Spanish", "French"]);
    expect(names("fr")[0]).toBe("Arabe");
    expect(names("ur")).toContain("فرانسیسی");
    for (const l of SUPPORTED_LANGUAGES) expect(new Set(names(l.code)).size).toBe(SUPPORTED_LANGUAGES.length);
  });
});

describe("Spanish search words", () => {
  it("finds a profession typed without its accents", async () => {
    const { withoutAccents, normalizeText } = await import("../src/services/category.service");
    expect(withoutAccents(normalizeText("Médicos"))).toBe("medicos");
    expect(withoutAccents("يأتي")).toBe("يأتي");
    expect(withoutAccents("हिन्दी")).toBe("हिन्दी");
  });

  it("reads orders, bookings, cancelling and leaving in Spanish", async () => {
    const { intentOf } = await import("../src/lib/orderIntent");
    const { isStopRequest, isCancelRequest } = await import("../src/lib/stopWords");
    expect(intentOf("Quiero comprar dos")).toEqual({ book: false, order: true });
    expect(intentOf("¿Puedo reservar una cita?")).toEqual({ book: true, order: false });
    expect(intentOf("¿Dónde está mi pedido?")).toEqual({ book: false, order: false });
    expect(isStopRequest("Parar")).toBe(true);
    expect(isCancelRequest("cancelar")).toBe(true);
  });
});
