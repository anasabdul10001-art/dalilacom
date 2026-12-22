/**
 * The general comment reply (owner decision 2026-12-22): a comment on a rule's posts that matches no
 * keyword still gets one public answer and one private message, unless it is only an emoji or a
 * common thank-you. Pure text logic, kept apart so it can be tested without the database.
 */

/** Default wording of the «السؤال عن السعر» template keywords, dot included («علّق بنقطة»). */
export const PRICE_KEYWORDS = ["سعر", "السعر", "بكم", "كم", "قديش", "ثمن", "تكلفة", "."];

export const DEFAULT_GENERAL_REPLY_PUBLIC = "أهلاً فيك 🌿 بعتنا لك التفاصيل على الخاص";
export const DEFAULT_GENERAL_REPLY_PRIVATE =
  "أهلاً {name}، شكراً لتعليقك. التفاصيل والسعر والطلب عند المحل — راسلنا هون على الصفحة ومنرد عليك بكل التفاصيل.";

/** Same folding the rest of the responder matching uses: no diacritics, unified letters, punctuation to spaces. */
export function normalizeForMatch(input: string): string {
  const folded = input
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىئ]/g, "ي")
    .replace(/ؤ/g, "و");
  return folded.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

/**
 * Does one rule keyword match this comment/message?
 * - A dot keyword matches a comment that is only dots («.», «..») — normalising would erase it.
 * - A very short keyword («كم») must stand as its own word, so «كمان» and «حكم» do not match it.
 * - Anything else keeps the responder's usual substring matching on the normalised text.
 */
export function keywordMatches(text: string, keyword: string): boolean {
  const key = keyword.trim();
  if (!key) return false;
  if (/^[.。．…]+$/.test(key)) return /^[.。．…\s]+$/.test(text.trim()) && text.trim().length > 0;
  const normalizedText = normalizeForMatch(text);
  const normalizedKey = normalizeForMatch(key);
  if (!normalizedKey) return false;
  if (normalizedKey.length <= 2) return normalizedText.split(" ").includes(normalizedKey);
  return normalizedText.includes(normalizedKey);
}

/** A comment of nothing but emoji/punctuation (a lone dot is a price comment, not this). */
export function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^[.。．…\s]+$/.test(trimmed)) return false;
  return !/[\p{L}\p{N}]/u.test(trimmed);
}

const THANKS = ["شكرا", "شكراً", "يسلمو", "يعطيك العافية", "يعطيكم العافية", "تمام", "اوك", "ok", "okay", "مشكور", "مشكورين", "الله يعطيك العافية"];

/** A short thank-you/acknowledgement with nothing asked: «شكراً», «تمام 🙏», «ok». */
export function isThanksOnly(text: string): boolean {
  const normalized = normalizeForMatch(text);
  if (!normalized) return false;
  return THANKS.some((word) => {
    const w = normalizeForMatch(word);
    return normalized === w || normalized === `${w} كتير` || normalized === `${w} كثير`;
  });
}

/** Whether an unmatched comment deserves the general reply at all. */
export function deservesGeneralReply(text: string): boolean {
  return !isEmojiOnly(text) && !isThanksOnly(text);
}
