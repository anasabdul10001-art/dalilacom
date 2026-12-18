import { normalizeText } from "../services/category.service";

/** What a customer writes to stop receiving the owner's broadcasts. The Arabic words are what customers type, not texts anyone is shown. */
const STOP_WORDS = new Set(["stop", "unsubscribe", "ايقاف", "توقف", "الغاء الاشتراك", "stopp", "abbestellen", "стоп", "отписаться", "стій", "відписатися", "dur", "durdur", "abonelikten çık", "रुको", "बंद करो", "बंद करें", "سبسکرپشن ختم", "بند کرو", "بند کریں", "روکیں", "parar", "baja", "darme de baja", "cancelar suscripción", "cancelar suscripcion", "arrêter", "arreter", "arrêtez", "arretez", "me désabonner", "me desabonner", "se désabonner", "désabonner", "désinscrire"].map(normalizeText));

export const isStopRequest = (text: string): boolean => STOP_WORDS.has(normalizeText(text.slice(0, 40)));

/** What a customer writes to leave a multi-step conversation. */
const CANCEL_WORDS = new Set(["cancel", "الغاء", "إلغاء", "abbrechen", "отмена", "скасувати", "назад", "iptal", "vazgeç", "रद्द", "कैंसल", "वापस", "منسوخ", "کینسل", "واپس", "cancelar", "volver", "salir", "annuler", "retour", "quitter"].map(normalizeText));

export const isCancelRequest = (text: string): boolean => CANCEL_WORDS.has(normalizeText(text.slice(0, 30)));
