import { describe, it, expect } from "vitest";
import { detectCustomerLanguage } from "../src/lib/customerLanguage";
import { translateText } from "../src/i18n";

describe("Which language a customer wrote in", () => {
  it.each([
    ["ar", "كم سعر هذا المنتج؟"],
    ["ar", "قديش السعر؟ iPhone 15"],
    ["en", "How much is this?"],
    ["en", "price?"],
    ["en", "Güzel, fiyatı ne kadar? Çok teşekkürler"],
    ["de", "Wie viel kostet das?"],
    ["de", "Preis?"],
    ["de", "Hallo, ist das verfügbar?"],
    ["ru", "Сколько стоит доставка?"],
    ["uk", "Скільки коштує доставка?"],
    ["uk", "Дякую, чекаю"],
  ])("%s: %s", (expected, text) => {
    expect(detectCustomerLanguage(text)).toBe(expected);
  });

  it("cannot judge a message without letters", () => {
    expect(detectCustomerLanguage("👍 100")).toBeNull();
    expect(detectCustomerLanguage("")).toBeNull();
  });

  it("has the fixed customer texts in every language", () => {
    for (const lang of ["en", "de", "ru", "uk"]) {
      for (const text of ["%s", "⚡ بواسطة دليلكم"]) {
        const source = text === "%s" ? "نعتذر منك على هذا الإزعاج 🙏 وصلت رسالتك إلى فريقنا، وسيتواصل معك أحد أعضاء الفريق قريبًا." : text;
        expect(translateText(source, lang)).not.toMatch(/[\u0600-\u06ff]/);
      }
    }
    expect(translateText("My own line", "de")).toBe("My own line");
  });
});
