import express, { Router } from "express";
import { route } from "../lib/asyncRoute";
import { sendError } from "../lib/apiError";
import { resolveLanguage } from "../lib/languages";
import { translateText } from "../i18n";
import { requireAuth } from "../middleware/auth";
import { prisma } from "../prisma";
import { appDeepLink } from "../services/metaOAuth.service";
import {
  confirmPendingLink, pendingSignature, pendingSignatureValid, preparePendingLink, readYoutubeState,
  youtubeConfigured, youtubeDialogUrl, YoutubeLinkError, youtubeOpenFor, youtubeState,
} from "../services/youtubeOAuth.service";
import { escapeHtml, page } from "./metaOAuth.routes";

export const youtubeOAuthRouter = Router();

const FAILED = "تعذّر ربط قناة يوتيوب";
const backLink = (web: boolean, params: Record<string, string>) => appDeepLink({ ...params, channel: "youtube" }, web);
const maskEmail = (email: string) => email.replace(/^(.{1,2})[^@]*/, "$1***");

youtubeOAuthRouter.get("/oauth/start", requireAuth, route(async (req, res) => {
  if (!youtubeOpenFor(req.user!.role)) return sendError(res, 403, "YOUTUBE_NOT_OPEN", "ربط يوتيوب غير متاح بعد");
  if (!youtubeConfigured()) return sendError(res, 503, "YOUTUBE_NOT_CONFIGURED", "ربط يوتيوب غير متاح بعد");
  res.json({ url: youtubeDialogUrl(youtubeState(req.user!.id, req.query.platform === "web")) });
}));

/** Google sends the browser back here; nothing is connected yet: this page asks for the owner's express consent. */
youtubeOAuthRouter.get("/oauth/callback", route(async (req, res) => {
  const state = readYoutubeState(req.query.state);
  if (!state) return res.status(400).send(page(FAILED, "<p>رابط الرجوع غير صالح أو انتهت صلاحيته. عد إلى التطبيق وابدأ من جديد.</p>"));
  const fail = (message: string, status = 400) =>
    res.status(status).send(page(FAILED, `<p>${escapeHtml(message)}</p>`, backLink(state.web, { ok: "0", msg: translateText(message, resolveLanguage(req)).slice(0, 200) })));

  if (typeof req.query.code !== "string") return fail("لم تُمنح الصلاحية من غوغل");
  const user = await prisma.user.findUnique({ where: { id: state.userId }, select: { role: true, email: true } });
  if (!user || !youtubeOpenFor(user.role)) return fail("ربط يوتيوب غير متاح بعد", 403);

  let pending: { sessionId: string; channelTitle: string };
  try {
    pending = await preparePendingLink(state.userId, req.query.code);
  } catch (err) {
    if (err instanceof YoutubeLinkError) return fail(err.message, err.status);
    console.warn("[youtube-oauth]", err instanceof Error ? err.message : err);
    return fail("تعذّر الاتصال بيوتيوب. جرّب بعد قليل", 502);
  }

  res.setHeader("Cache-Control", "no-store");
  res.send(page("الموافقة على الرد التلقائي", `
<dl class="facts"><div><dt>القناة</dt><dd>${escapeHtml(pending.channelTitle.slice(0, 150))}</dd></div>
<div><dt>حساب دليلكم</dt><dd dir="ltr">${escapeHtml(maskEmail(user.email))}</dd></div></dl>
<div style="text-align:start">
<p>عند الموافقة يقرأ دليلكم التعليقات الجديدة على فيديوهاتك، وينشر ردودًا علنية باسم قناتك تلقائيًا وفق القواعد والإعدادات التي تختارها.</p>
<p>ويخفي التعليقات التي تحتوي على كلمات حددتها أنت، إن وُجدت.</p>
<p>في الباقة المجانية يُضاف سطر قصير باسم دليلكم أسفل كل رد.</p>
<p>إذا فعّلت الردود الذكية، يُرسل نص التعليق إلى مزوّد ذكاء اصطناعي لكتابة الرد.</p>
<p>يمكنك إيقاف الرد أو حذف القناة في أي وقت من «القنوات»، أو إلغاء الإذن من إعدادات حسابك في غوغل.</p>
</div>
<form method="post" action="/responder/youtube/oauth/confirm">
<input type="hidden" name="session" value="${escapeHtml(pending.sessionId)}"><input type="hidden" name="web" value="${state.web ? 1 : 0}"><input type="hidden" name="sig" value="${escapeHtml(pendingSignature(pending.sessionId, state.web))}">
<button class="btn wide" type="submit">أوافق وأربط القناة</button>
</form>
<p style="margin-top:14px"><a class="muted" href="${escapeHtml(backLink(state.web, { ok: "0", cancelled: "1" }))}">إلغاء</a></p>
<p class="links"><a class="muted" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">شروط خدمة يوتيوب</a><a class="muted" href="https://policies.google.com/privacy" target="_blank" rel="noopener">سياسة خصوصية غوغل</a><a class="muted" href="/privacy.html" target="_blank">سياسة خصوصية دليلكم</a></p>`));
}));

youtubeOAuthRouter.post("/oauth/confirm", express.urlencoded({ extended: false, limit: "4kb" }), route(async (req, res) => {
  const session = typeof req.body?.session === "string" ? req.body.session : "";
  const web = req.body?.web === "1";
  if (!session || !youtubeConfigured() || !pendingSignatureValid(session, web, req.body?.sig)) {
    return res.status(400).send(page(FAILED, "<p>رابط الرجوع غير صالح أو انتهت صلاحيته. عد إلى التطبيق وابدأ من جديد.</p>"));
  }
  try {
    const connection = await confirmPendingLink(session);
    res.send(page("تم ربط قناة يوتيوب", "<p>سيرد المجيب الآلي على التعليقات الجديدة خلال دقائق من نشرها.</p>", backLink(web, { ok: "1", connectionId: connection.id })));
  } catch (err) {
    if (!(err instanceof YoutubeLinkError)) throw err;
    res.status(err.status).send(page(FAILED, `<p>${escapeHtml(err.message)}</p>`, backLink(web, { ok: "0", msg: translateText(err.message, resolveLanguage(req)).slice(0, 200) })));
  }
}));
