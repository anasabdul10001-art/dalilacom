import { Router } from "express";
import { z } from "zod";
import { route } from "../lib/asyncRoute";
import { sendValidationError } from "../lib/apiError";
import { isSupportedLanguage } from "../lib/languages";
import { translateTexts } from "../services/contentTranslation.service";
import { translateRateLimiter } from "../middleware/rateLimit";

/**
 * The website's safety net: any text a page shows in a language other than the reader's (a word someone forgot to translate,
 * a plan written by the admin in Arabic only) is sent here, translated once by the AI and kept for everybody after.
 */
export const translateRouter = Router();

translateRouter.post("/", translateRateLimiter, route(async (req, res) => {
  const parsed = z.object({ lang: z.string().min(2).max(5), texts: z.array(z.string().min(1).max(400)).min(1).max(60) }).safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);
  const lang = parsed.data.lang.toLowerCase();
  if (!isSupportedLanguage(lang)) return res.json({ translations: {} });
  const found = await translateTexts(parsed.data.texts, lang);
  res.json({ translations: Object.fromEntries(found) });
}));
