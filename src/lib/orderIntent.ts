import { normalizeText } from "../services/category.service";

/**
 * Does a customer's message ask to order something or to book an appointment? Word lists only, in the five languages of
 * the platform. A message about cancelling, or about an order or appointment they already have, asks for neither.
 * The Arabic words here are what customers type (dialects included), not texts anyone is shown.
 */
const list = (text: string) => new Set(normalizeText(text).split(" "));

const BOOK_WORDS = list(
  "موعد موعدا الموعد مواعيد المواعيد حجز الحجز للحجز احجز نحجز بحجز " +
  "appointment appointments book booking reserve reservation " +
  "termin termine terminbuchung buchen " +
  "записаться запись записи прием приём забронировать бронь " +
  "записатися запис прийом забронювати",
);

const ORDER_WORDS = list(
  "طلب طلبية اطلب نطلب بطلب اطلبه اطلبها للطلب اشتري نشتري بشتري اشتريه اشتريها شراء الشراء للشراء " +
  "order ordering buy buying purchase " +
  "bestellen bestelle bestellung kaufen kaufe " +
  "заказать заказ закажу заказываю купить куплю " +
  "замовити замовлення замовлю замовляю купити",
);

const NEITHER = [
  // cancelling
  "الغاء", "الغي", "الغيت", "الغيه", "cancel", "cancelled", "canceled", "stornieren", "storniert", "absagen",
  "отменить", "отмена", "отменяю", "скасувати", "скасування", "скасовую",
  // one they already have
  "طلبي", "طلبيتي", "حجزي", "موعدي", "my order", "my booking", "my appointment", "meine bestellung", "meiner bestellung", "mein termin", "meinen termin",
  "мой заказ", "моего заказа", "моя запись", "моє замовлення", "мого замовлення", "мій запис",
].map(normalizeText);

export interface Intent {
  book: boolean;
  order: boolean;
}

export function intentOf(message: string): Intent {
  const text = normalizeText(message.slice(0, 600));
  const padded = ` ${text} `;
  if (NEITHER.some((phrase) => padded.includes(` ${phrase} `))) return { book: false, order: false };
  // "و" is written attached to the word after it ("and I want to book")
  const words = text.split(" ").flatMap((w) => (w.length > 3 && w.startsWith("و") ? [w, w.slice(1)] : [w]));
  return { book: words.some((w) => BOOK_WORDS.has(w)), order: words.some((w) => ORDER_WORDS.has(w)) };
}
