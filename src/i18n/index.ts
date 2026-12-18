import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from "../lib/languages";
// <i18n-imports>
import { en } from "./en";
import { pack as de } from "./de";
import { pack as ru } from "./ru";
import { pack as uk } from "./uk";
import { pack as tr } from "./tr";
import { pack as hi } from "./hi";
import { pack as ur } from "./ur";
import { pack as es } from "./es";
import { pack as fr } from "./fr";
// </i18n-imports>

/**
 * A language's translation of the server's own texts. Arabic is the source language of the code, so it has
 * no pack; every other language adds one file (src/i18n/<code>.ts) and one line in `PACKS` below.
 * `npm run i18n:add -- <code> "<name>" <rtl|ltr>` creates the file and the line for you.
 */
export interface LanguagePack {
  /** Arabic source text -> translation (whole texts). */
  phrases: Record<string, string>;
  /** Texts with numbers/names inside: regex -> replacement ("$1", or "$T1" for a part that is itself a text of ours, such as a plan's name) or a function. */
  patterns: [RegExp, string | ((match: RegExpMatchArray) => string)][];
  /** Words replaced anywhere inside a text (admin-configurable names such as the credit unit). */
  words?: Record<string, string>;
}

const PACKS: Record<string, LanguagePack> = {
  // <i18n-packs> — `npm run i18n:add` inserts new languages here
  en,
  de,
  ru,
  uk,
  tr,
  hi,
  ur,
  es,
  fr,
  // </i18n-packs>
};

export function languagePack(lang: string): LanguagePack | undefined {
  return PACKS[lang];
}

export function registeredLanguages(): string[] {
  return Object.keys(PACKS);
}

const ARABIC = new RegExp("[" + String.fromCharCode(0x600) + "-" + String.fromCharCode(0x6ff) + "]");

function fillPattern(replacement: string, match: RegExpMatchArray, pack: LanguagePack): string {
  return replacement.replace(/\$(T?)(\d)/g, (_all, own: string, n: string) => {
    const part = match[Number(n)] ?? "";
    return own && Object.prototype.hasOwnProperty.call(pack.phrases, part) ? pack.phrases[part] : part;
  });
}

/** Translates one text into [lang]; text with no entry (or an Arabic reader) comes back unchanged. */
export function translateText(text: string, lang: string): string {
  if (lang === DEFAULT_LANGUAGE || typeof text !== "string" || !ARABIC.test(text)) return text;
  const pack = PACKS[lang];
  if (!pack) return text;
  const trimmed = text.trim();
  let result = text;
  if (Object.prototype.hasOwnProperty.call(pack.phrases, trimmed)) {
    result = text.replace(trimmed, () => pack.phrases[trimmed]);
  } else {
    for (const [re, replacement] of pack.patterns) {
      const match = trimmed.match(re);
      if (match) {
        result = text.replace(trimmed, () => (typeof replacement === "function" ? replacement(match) : fillPattern(replacement, match, pack)));
        break;
      }
    }
  }
  for (const [word, translation] of Object.entries(pack.words ?? {})) {
    if (result.includes(word)) result = result.split(word).join(translation);
  }
  return result;
}

const languageMeta = (lang: string) => SUPPORTED_LANGUAGES.find((l) => l.code === lang);
export const directionOf = (lang: string): "rtl" | "ltr" => languageMeta(lang)?.dir ?? "rtl";

/**
 * Translates a whole HTML page produced by the server (email verification, Facebook linking...): every text
 * between two tags goes through [translateText] on its own — never a blind substring replace, so names and
 * other user data inside the page are left alone — and the page's lang/dir attributes follow the language.
 */
export function translateHtml(html: string, lang: string): string {
  if (lang === DEFAULT_LANGUAGE || !PACKS[lang]) return html;
  return html
    .replace(/>([^<>]+)</g, (_m, text: string) => `>${translateText(text, lang)}<`)
    .replace(/<html lang="ar" dir="rtl"/i, `<html lang="${lang}" dir="${directionOf(lang)}"`);
}

/**
 * Translates the texts the server itself wrote and kept in rows (an accounting category, the line of an invoice, a channel's name)
 * wherever one of [keys] appears in an answer (or only inside the field [within]). Only texts we have a translation for change; what a person typed stays.
 */
export function localizeFields<T>(body: T, keys: ReadonlySet<string>, lang: string, within?: string): T {
  if (lang === DEFAULT_LANGUAGE || !PACKS[lang]) return body;
  const walk = (value: unknown, active: boolean): unknown => {
    if (Array.isArray(value)) return value.map((item) => walk(item, active));
    if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value; // dates and the like stay as they are
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === "string" && active && keys.has(k) ? translateText(v, lang) : walk(v, active || k === within)]));
  };
  return walk(body, within === undefined) as T;
}

/** Why a field was refused, in plain Arabic: the checker's own wording is English and technical. */
function plainFieldError(text: string): string {
  if (ARABIC.test(text)) return text;
  if (/received (undefined|null)$/.test(text)) return "هذه الخانة مطلوبة";
  if (text === "Invalid email address") return "البريد الإلكتروني غير صحيح";
  if (text === "Invalid URL") return "الرابط غير صحيح";
  if (/^Invalid ISO (date|datetime|time)$/.test(text)) return "التاريخ غير صحيح";
  const size = text.match(/^Too (?:small|big): expected (string|number) to (?:have|be) (>=|<=|>)(-?[\d.]+)/);
  if (size) {
    const [, kind, sign, limit] = size;
    if (kind === "number") return sign === ">" ? `يجب أن يكون الرقم أكبر من ${limit}` : `يجب أن يكون الرقم ${limit} أو ${sign === ">=" ? "أكثر" : "أقل"}`;
    return sign === "<=" ? `النص طويل، الحد الأقصى ${limit} حرفًا` : limit === "1" ? "هذه الخانة مطلوبة" : `اكتب ${limit} أحرف على الأقل`;
  }
  return "تأكد من المعلومات المكتوبة";
}

/**
 * A text read in another language may come back untouched when its row is saved again: the stored wording is kept then, so the
 * server still recognises its own texts (a category that the reports add up, for example).
 */
export function keepOwnTexts<T extends object>(sent: T, stored: object, lang: string): T {
  const before = stored as Record<string, unknown>;
  return Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, typeof v === "string" && typeof before[k] === "string" && v === translateText(before[k] as string, lang).trim() ? before[k] : v])) as T;
}

/** The reasons a form was refused, field by field, in the reader's language (the apps show the first one in a message). */
export function localizeFieldErrors(body: unknown, lang: string): unknown {
  const error = (body as { error?: { details?: { fieldErrors?: unknown; formErrors?: unknown } } } | null | undefined)?.error;
  const details = error && typeof error === "object" ? error.details : undefined;
  if (!details || typeof details !== "object" || !details.fieldErrors || typeof details.fieldErrors !== "object") return body;
  const say = (list: unknown) => (Array.isArray(list) ? list.map((text) => (typeof text === "string" ? translateText(plainFieldError(text), lang) : text)) : list);
  const fieldErrors = Object.fromEntries(Object.entries(details.fieldErrors).map(([field, list]) => [field, say(list)]));
  return { ...(body as object), error: { ...error, details: { ...details, fieldErrors, formErrors: say(details.formErrors) } } };
}

const MESSAGE_KEYS = new Set(["message", "creditName"]);

/**
 * JSON responses carry their human-readable text in `message`, `creditName` and `error.message`. Only those are
 * translated (and only at the top level), so no field a user typed can ever be rewritten.
 */
export function localizeBody(body: unknown, lang: string): unknown {
  if (lang === DEFAULT_LANGUAGE || !PACKS[lang] || body === null || typeof body !== "object" || Array.isArray(body)) return body;
  const source = body as Record<string, unknown>;
  const out: Record<string, unknown> = { ...source };
  for (const key of Object.keys(out)) {
    if (MESSAGE_KEYS.has(key) && typeof out[key] === "string") out[key] = translateText(out[key] as string, lang);
  }
  const error = source.error;
  if (typeof error === "string") out.error = translateText(error, lang);
  else if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    out.error = { ...(error as object), message: translateText((error as { message: string }).message, lang) };
  }
  return out;
}
