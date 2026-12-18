/**
 * Which language a customer wrote in, for the few fixed texts the responder sends by itself (AI replies are asked to
 * follow the customer's language in their prompt). It only has to choose among the platform's own languages: another
 * Latin-script language gets English. Null means the text has no letters to judge by.
 */
export type CustomerLanguage = "ar" | "en" | "de" | "ru" | "uk" | "tr" | "hi" | "ur" | "es";

const ARABIC = /[؀-ۿ]/g;
const CYRILLIC = /[Ѐ-ӿ]/g;
const LATIN = /[A-Za-zÀ-ɏ]/g;
const DEVANAGARI = /[ऀ-ॣ]/g;
// Urdu shares the Arabic script: letters Arabic does not have, and a few everyday words without them.
const URDU = /[ٹڈڑںھہۂۃےۓ]|(^|\s)(کیا|کتنی|کی|کا|سلام علیکم|شکریہ)(?=\s|[؟?!۔،]|$)/;

// Letters Ukrainian has and Russian does not, and a few everyday words without them.
const UKRAINIAN = /[іїєґ]|(^|[^а-яё])(дякую|будь ласка|добрий|що|коли|чому|замовлення)(?![а-яё])/i;
const GERMAN_WORDS = /(^|[^a-zäöüß])(ich|ist|nicht|und|der|die|das|ein|eine|wie|was|wann|wo|bitte|danke|hallo|preis|kostet|viel|lieferung|bestellung|habe|haben|gibt|mein|meine|sehr|schlecht|kaputt)(?![a-zäöüß])/gi;
// Letters Turkish has and German does not, and a few everyday words without them.
const TURKISH = /[ğış]|İ|(^|[^a-zçöü])(merhaba|selam|evet|fiyat|fiyati|kac|kaç|nerede|nasil|siparis|teslimat|kargo|istiyorum|lutfen|lütfen|tesekkur|tesekkurler|teşekkürler|var mi|ne kadar|ne zaman)(?![a-zçöü])/i;
// Letters and words Spanish has and the platform's other languages do not. The last group needs two hits: each word alone exists elsewhere.
const SPANISH = /[ñ¿¡]|[a-z](ción|ciones)(?![a-záéíóúü])|(^|[^a-záéíóúü])(hola|gracias|precio|precios|cuanto|cuánto|cuanta|cuánta|cuantos|cuántos|cuesta|cuestan|donde|dónde|cuándo|quiero|quisiera|tienen|tienes|necesito|puedo|envio|envío|envíos|pedido|buenos|buenas|por favor|usted|ustedes|hombre|mujer|nuevo|nueva|cancelar|tienda)(?![a-záéíóúü])/i;
const SPANISH_SMALL = /(^|[^a-záéíóúü])(para|los|las|el|por|muy|sin|con|está|están)(?![a-záéíóúü])/gi;
const NOT_SPANISH = /[ãõçàèìòù]/i;
// Letters of other Latin-script languages that also use ö or ü.
const NOT_GERMAN = /[çğışñãõâêôîûłśżź]/i;

export function detectCustomerLanguage(text: string): CustomerLanguage | null {
  const arabic = text.match(ARABIC)?.length ?? 0;
  const cyrillic = text.match(CYRILLIC)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  const devanagari = text.match(DEVANAGARI)?.length ?? 0;
  if (devanagari && devanagari >= Math.max(arabic, cyrillic, latin)) return "hi";
  if (!arabic && !cyrillic && !latin) return null;
  if (arabic >= cyrillic && arabic >= latin) return URDU.test(text) ? "ur" : "ar";
  if (cyrillic >= latin) return UKRAINIAN.test(text) ? "uk" : "ru";
  if (TURKISH.test(text)) return "tr";
  if (!NOT_SPANISH.test(text) && (SPANISH.test(text) || (text.match(SPANISH_SMALL)?.length ?? 0) >= 2)) return "es";
  if (NOT_GERMAN.test(text)) return "en";
  const germanWords = text.match(GERMAN_WORDS)?.length ?? 0;
  return /[äöüß]/i.test(text) || germanWords >= 2 || /(^|\s)(preis|kostet|lieferung|bestellung|danke|bitte)(?![a-z])/i.test(text) ? "de" : "en";
}
