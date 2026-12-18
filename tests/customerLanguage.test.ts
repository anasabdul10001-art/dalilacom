import { describe, it, expect } from "vitest";
import { detectCustomerLanguage } from "../src/lib/customerLanguage";
import { translateText } from "../src/i18n";

describe("Which language a customer wrote in", () => {
  it.each([
    ["ar", "كم سعر هذا المنتج؟"],
    ["ar", "قديش السعر؟ iPhone 15"],
    ["en", "How much is this?"],
    ["en", "price?"],
    ["tr", "Güzel, fiyatı ne kadar? Çok teşekkürler"],
    ["en", "Olá, quanto custa? Não sei"],
    ["de", "Wie viel kostet das?"],
    ["de", "Preis?"],
    ["de", "Hallo, ist das verfügbar?"],
    ["ru", "Сколько стоит доставка?"],
    ["uk", "Скільки коштує доставка?"],
    ["uk", "Дякую, чекаю"],
    ["tr", "Merhaba, fiyatı ne kadar?"],
    ["tr", "Kargo var mi"],
    ["hi", "यह कितने का है?"],
    ["hi", "iPhone 15 की कीमत?"],
    ["ur", "یہ کتنے کا ہے؟"],
    ["ur", "قیمت کیا؟"],
    ["es", "¿Cuánto cuesta?"],
    ["es", "Hola, precio?"],
    ["es", "Camiseta de algodón para hombre"],
    ["es", "Zapatos para las fiestas"],
    ["fr", "Combien ça coûte la livraison?"],
    ["fr", "Bonjour, le prix svp"],
    ["fr", "C'est disponible en noir ?"],
    ["fr", "Robe longue pour les mariages"],
    ["de", "Hast du das in Blau? Je nach Preis nehme ich zwei"],
    ["es", "Hola, ¿tienen envío a París?"],
    ["en", "I don't want it, can't you refund me?"],
    ["en", "New shoes for men"],
  ])("%s: %s", (expected, text) => {
    expect(detectCustomerLanguage(text)).toBe(expected);
  });

  it("cannot judge a message without letters", () => {
    expect(detectCustomerLanguage("👍 100")).toBeNull();
    expect(detectCustomerLanguage("")).toBeNull();
  });

  it("has the fixed customer texts in every language", () => {
    for (const lang of ["en", "de", "ru", "uk", "tr", "hi", "es", "fr"]) {
      for (const text of ["%s", "⚡ بواسطة دليلكم"]) {
        const source = text === "%s" ? "نعتذر منك على هذا الإزعاج 🙏 وصلت رسالتك إلى فريقنا، وسيتواصل معك أحد أعضاء الفريق قريبًا." : text;
        expect(translateText(source, lang)).not.toMatch(/[\u0600-\u06ff]/);
      }
    }
    expect(translateText("My own line", "de")).toBe("My own line");
  });
});
