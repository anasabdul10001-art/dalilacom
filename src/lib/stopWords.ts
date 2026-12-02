import { normalizeText } from "../services/category.service";

/** What a customer writes to stop receiving the owner's broadcasts. The Arabic words are what customers type, not texts anyone is shown. */
const STOP_WORDS = new Set(["stop", "unsubscribe", "ايقاف", "توقف", "الغاء الاشتراك", "stopp", "abbestellen", "стоп", "отписаться", "стій", "відписатися"].map(normalizeText));

export const isStopRequest = (text: string): boolean => STOP_WORDS.has(normalizeText(text.slice(0, 40)));

/** What a customer writes to leave a multi-step conversation. */
const CANCEL_WORDS = new Set(["cancel", "الغاء", "إلغاء", "abbrechen", "отмена", "скасувати", "назад"].map(normalizeText));

export const isCancelRequest = (text: string): boolean => CANCEL_WORDS.has(normalizeText(text.slice(0, 30)));
