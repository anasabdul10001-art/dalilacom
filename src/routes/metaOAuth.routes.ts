import { route } from "../lib/asyncRoute";
import { Router } from "express";
import { ChannelDriver } from "@prisma/client";
import { prisma } from "../prisma";
import { sendError } from "../lib/apiError";
import { requireAuth } from "../middleware/auth";
import { resolveLanguage } from "../lib/languages";
import { translateText } from "../i18n";
import { instagramOpenFor, META_NOT_OPEN_MESSAGE, metaOpenFor } from "../lib/metaAccess";
import {
  appDeepLink,
  connectFromSession,
  createSession,
  exchangeCodeForPages,
  metaDialogUrl,
  metaOAuthConfigured,
  metaRedirectUri,
  metaScopes,
  MetaOAuthError,
  MetaPage,
  readSession,
  signPickerToken,
  signState,
  stateIsWeb,
  verifyPickerToken,
  verifyState,
} from "../services/metaOAuth.service";

export const metaOAuthRouter = Router();

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function page(title: string, body: string, deepLink?: string, autoRedirect = true): string {
  const link = deepLink
    ? `<p><a class="btn"${autoRedirect ? ' data-auto-redirect="true"' : ""} href="${escapeHtml(deepLink)}">${autoRedirect ? "عد إلى تطبيق دليلكم" : "افتح تطبيق دليلكم لاختيار الصفحة"}</a></p>`
    : "";
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@700&family=Tajawal:wght@400;700&display=swap"><style>
body{font-family:Tajawal,system-ui,-apple-system,"Segoe UI",sans-serif;background:#f5f5f6;color:#1c1c20;margin:0;padding:32px 16px;text-align:center}
.card{max-width:480px;margin:0 auto;background:#fff;border:1px solid #e6e6ea;border-radius:16px;padding:28px 24px}
.logo{display:block;height:44px;width:auto;margin:0 auto 18px}
h1{font-family:Cairo,Tajawal,system-ui,sans-serif;font-size:22px;line-height:1.5;margin:0 0 12px}p{line-height:1.7;color:#44444a;margin:0 0 12px}
.btn{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:48px;margin-top:8px;background:#f48050;color:#1c1c20;text-decoration:none;padding:10px 24px;border:0;border-radius:14px;font:inherit;font-weight:700;cursor:pointer}
.btn:focus-visible,a:focus-visible{outline:3px solid #c4552b;outline-offset:2px}
.pg{display:block;text-align:start;border:1px solid #e6e6ea;border-radius:14px;padding:14px;margin:10px 0}
.pg b{display:block;margin-bottom:8px}.pg a{margin-inline-end:8px}
.facts{margin:0 0 18px;border:1px solid #e6e6ea;border-radius:14px;text-align:start}
.facts div{display:flex;justify-content:space-between;gap:16px;padding:12px 14px}.facts div+div{border-top:1px solid #e6e6ea}
.facts dt{color:#6b6b70}.facts dd{margin:0;font-weight:700;overflow-wrap:anywhere}
.wide{width:100%}.links{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 16px;margin-top:18px}
.muted{color:#6b6b70;font-size:14px}</style></head>
<body><div class="card"><img class="logo" src="/brand/logo-full-horizontal-color.png" alt="DALILACOM"><h1>${escapeHtml(title)}</h1>${body}${link}</div>${autoRedirect && deepLink ? '<script src="/meta-oauth-return.js" defer></script>' : ""}</body></html>`;
}

/* ---------------- what the app asks before showing the button ---------------- */

metaOAuthRouter.get("/oauth/status", requireAuth, route(async (req, res) => {
  res.json({
    available: metaOAuthConfigured() && metaOpenFor(req.user!.role),
    // Connecting a channel only configures it; the account chooses and activates a plan separately.
    redirectUri: metaRedirectUri(),
    scopes: metaScopes(await instagramOpenFor(req.user!.id)),
    deepLink: appDeepLink(),
  });
}));

/* ---------------- step 1: the app opens this URL in a browser / Custom Tab ---------------- */

metaOAuthRouter.get("/oauth/start", requireAuth, route(async (req, res) => {
  if (!metaOpenFor(req.user!.role)) return sendError(res, 403, "META_NOT_OPEN", META_NOT_OPEN_MESSAGE);
  if (!metaOAuthConfigured()) {
    return sendError(
      res,
      503,
      "META_NOT_CONFIGURED",
      "ربط فيسبوك غير مفعّل بعد — يحتاج إلى تطبيق Meta Developer (META_APP_ID و META_APP_SECRET) وموافقة على الصلاحيات.",
    );
  }
  const state = signState(req.user!.id, req.query.platform === "web");
  const withInstagram = await instagramOpenFor(req.user!.id);
  res.json({
    url: metaDialogUrl(req.user!.id, state, withInstagram),
    // Phones with the Facebook app installed hand a facebook.com link opened from another app to the Facebook app, whose
    // in-app page cannot show this dialog. This link stays on our own domain and then moves on by script (no tap), which
    // keeps the dialog in the browser.
    launchUrl: `${new URL(metaRedirectUri()).origin}/responder/meta/oauth/go?state=${encodeURIComponent(state)}`,
    redirectUri: metaRedirectUri(),
    scopes: metaScopes(withInstagram),
    expiresInMinutes: 15,
  });
}));

/** The app opens this in the phone's browser; the signed state proves who started it. */
metaOAuthRouter.get("/oauth/go", route(async (req, res) => {
  const state = typeof req.query.state === "string" ? req.query.state : undefined;
  const userId = verifyState(state);
  if (!userId || !metaOAuthConfigured()) {
    return res.status(400).send(page("تعذّر إكمال الربط", "<p>رابط البدء غير صالح أو انتهت صلاحيته. عد إلى التطبيق وابدأ من جديد.</p>"));
  }
  const target = metaDialogUrl(userId, state, await instagramOpenFor(userId));
  res.redirect(302, target);
}));

/* ---------------- step 2: Facebook sends the merchant's browser back here ---------------- */

metaOAuthRouter.get("/oauth/callback", route(async (req, res) => {
  const rawState = typeof req.query.state === "string" ? req.query.state : undefined;
  const userId = verifyState(rawState);
  if (!userId) {
    return res
      .status(400)
      .send(page("تعذّر إكمال الربط", "<p>رابط الرجوع غير صالح أو انتهت صلاحيته. عد إلى التطبيق وابدأ من جديد.</p>"));
  }
  const web = stateIsWeb(rawState);
  const back = (params: Record<string, string> = {}) => appDeepLink(params, web);
  // The message inside the return link is not page text, so the page translation does not reach it.
  const inReaderLanguage = (text: string) => translateText(text, resolveLanguage(req));

  if (typeof req.query.error === "string") {
    const reason = typeof req.query.error_description === "string" ? req.query.error_description : req.query.error;
    return res.status(400).send(page("تم إلغاء الربط", `<p>لم تُمنح الصلاحية: ${escapeHtml(reason.slice(0, 300))}</p>`, back({ ok: "0", msg: reason.slice(0, 200) })));
  }

  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  if (!code) return res.status(400).send(page("تعذّر إكمال الربط", "<p>لم يصلنا كود التفويض من فيسبوك.</p>"));

  let pages: MetaPage[];
  let skipped: { id: string; name: string }[] = [];
  let diag: string | undefined;
  try {
    ({ pages, skipped, diag } = await exchangeCodeForPages(code));
  } catch (err) {
    const message = err instanceof MetaOAuthError ? err.message : "تعذّر الاتصال بفيسبوك";
    return res.status(502).send(page("تعذّر إكمال الربط", `<p>${escapeHtml(message.slice(0, 300))}</p>`, back({ ok: "0", msg: inReaderLanguage(message).slice(0, 200) })));
  }

  if (pages.length === 0) {
    const names = skipped.map((p) => escapeHtml(p.name.slice(0, 80))).join("، ");
    const detail = skipped.length > 0
      ? names
        ? `<p>وجدنا «${names}» لكن فيسبوك لم يمنحنا صلاحية الإدارة عليها. يحدث هذا غالبًا عندما تكون الصفحة ضمن حافظة أعمال وليس لديك عليها وصول مباشر كمدير صفحة. أضف نفسك مدير صفحة مباشرة من إعدادات الصفحة (وصول فيسبوك الكامل) وجرّب من جديد.</p>`
        : "<p>وجدنا صفحة لكن فيسبوك لم يمنحنا صلاحية الإدارة عليها. يحدث هذا غالبًا عندما تكون الصفحة ضمن حافظة أعمال وليس لديك عليها وصول مباشر كمدير صفحة. أضف نفسك مدير صفحة مباشرة من إعدادات الصفحة (وصول فيسبوك الكامل) وجرّب من جديد.</p>"
      : "<p>ليس في حسابك صفحات فيسبوك تديرها، أو لم تمنح صلاحية الوصول إلى صفحاتك.</p>";
    return res.status(400).send(page("لم نجد صفحات", detail, back({ ok: "0", msg: (inReaderLanguage(skipped.length > 0 ? "وجدنا الصفحة لكن فيسبوك لم يمنحنا صلاحية الإدارة عليها" : "ليس في حسابك صفحات فيسبوك تديرها، أو لم تمنح صلاحية الوصول إلى صفحاتك") + (diag ? ` [${diag}]` : "")).slice(0, 400) })));
  }

  const sessionId = await createSession(userId, pages);

  // One Page: there is nothing to choose, so finish straight away, unless it has an Instagram account to offer as well.
  const offerInstagram = !!pages[0].instagramAccountId && (await instagramOpenFor(userId));
  if (pages.length === 1 && !offerInstagram) {
    try {
      const connection = await connectFromSession({ userId, sessionId, pageId: pages[0].id, driver: "FACEBOOK" });
      return res.send(
        page(`تم ربط «${pages[0].name.slice(0, 150)}» ✅`, "<p>أصبح المجيب الآلي يردّ على تعليقات ورسائل صفحتك.</p>", back({ ok: "1", connectionId: connection.id })),
      );
    } catch (err) {
      const message = err instanceof MetaOAuthError ? err.message : "تعذّر ربط الصفحة";
      return res.status(400).send(page("تعذّر ربط الصفحة", `<p>${escapeHtml(message.slice(0, 300))}</p>`, back({ ok: "0", msg: inReaderLanguage(message).slice(0, 200) })));
    }
  }

  // Several Pages: let the merchant pick, in the browser, with signed links.
  const rows = pages
    .map((p) => {
      const pageName = escapeHtml(p.name.slice(0, 150));
      const fbParams = new URLSearchParams({ session: sessionId, page: p.id, driver: "FACEBOOK", sig: signPickerToken(sessionId, p.id, "FACEBOOK"), ...(web ? { web: "1" } : {}) });
      const fb = `<a class="btn" href="/responder/meta/oauth/pick?${escapeHtml(fbParams.toString())}">ربط الصفحة</a>`;
      const ig = p.instagramAccountId
        ? `<a class="btn" href="/responder/meta/oauth/pick?${escapeHtml(new URLSearchParams({ session: sessionId, page: p.id, driver: "INSTAGRAM", sig: signPickerToken(sessionId, p.id, "INSTAGRAM"), ...(web ? { web: "1" } : {}) }).toString())}">${p.instagramUsername ? `ربط إنستغرام (@${escapeHtml(p.instagramUsername.slice(0, 100))})` : "ربط إنستغرام"}</a>`
        : "";
      return `<div class="pg"><b>${pageName}</b>${fb}${ig}</div>`;
    })
    .join("");

  res.send(
    page(
      "اختر الصفحة التي تريد ربطها",
      `${rows}<p class="muted">الربط صالح 15 دقيقة. إذا لم تجد صفحتك، تأكد من أنك منحت صلاحية الوصول إلى صفحاتك.</p>`,
      // No auto-redirect here: the merchant may prefer to pick right here in the browser. The button
      // hands the session to the app so it can show its own picker instead.
      web ? undefined : back({ session: sessionId }),
      false,
    ),
  );
}));

/* ---------------- step 3 (browser path): the merchant clicked one of the Pages ---------------- */

metaOAuthRouter.get("/oauth/pick", route(async (req, res) => {
  const sessionId = typeof req.query.session === "string" ? req.query.session : "";
  const pageId = typeof req.query.page === "string" ? req.query.page : "";
  const driver = (typeof req.query.driver === "string" ? req.query.driver : "FACEBOOK") as ChannelDriver;
  const sig = typeof req.query.sig === "string" ? req.query.sig : undefined;
  const web = req.query.web === "1";

  if (!sessionId || !pageId || !verifyPickerToken(sessionId, pageId, driver, sig)) {
    return res.status(400).send(page("رابط غير صالح", "<p>هذا الرابط غير موقّع أو انتهت صلاحيته. عد إلى التطبيق وابدأ من جديد.</p>"));
  }

  const owner = await sessionOwner(sessionId);
  if (!owner) {
    return res.status(400).send(page("انتهت صلاحية الربط", "<p>عد إلى التطبيق وابدأ الربط من جديد.</p>"));
  }
  try {
    const connection = await connectFromSession({ userId: owner, sessionId, pageId, driver });
    return res.send(page("تم الربط ✅", "<p>أصبح المجيب الآلي مربوطًا. عد إلى التطبيق لترى القناة.</p>", appDeepLink({ ok: "1", connectionId: connection.id }, web)));
  } catch (err) {
    const message = err instanceof MetaOAuthError ? err.message : "تعذّر الربط";
    return res.status(400).send(page("تعذّر الربط", `<p>${escapeHtml(message.slice(0, 300))}</p>`, appDeepLink({ ok: "0", msg: translateText(message, resolveLanguage(req)).slice(0, 200) }, web)));
  }
}));

/** The owner of a (still usable) session, used by the browser path which has no app token. */
async function sessionOwner(sessionId: string): Promise<string | null> {
  const session = await prisma.metaOAuthSession.findUnique({
    where: { id: sessionId },
    select: { userId: true, consumedAt: true, expiresAt: true },
  });
  if (!session || session.consumedAt || session.expiresAt.getTime() < Date.now()) return null;
  return session.userId;
}

/* ---------------- step 3 (app path): the app shows the picker itself ---------------- */

metaOAuthRouter.get("/oauth/session/:id", requireAuth, route(async (req, res) => {
  const pages = await readSession(req.params.id, req.user!.id);
  if (!pages) return sendError(res, 404, "SESSION_INVALID", "انتهت صلاحية الربط — ابدأ من جديد");
  res.json({
    sessionId: req.params.id,
    pages: pages.map((p) => ({
      id: p.id,
      name: p.name,
      hasInstagram: Boolean(p.instagramAccountId),
      instagramUsername: p.instagramUsername ?? null,
    })),
  });
}));

metaOAuthRouter.post("/oauth/complete", requireAuth, route(async (req, res) => {
  const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
  const pageId = typeof req.body?.pageId === "string" ? req.body.pageId : "";
  const driver: ChannelDriver = req.body?.driver === "INSTAGRAM" ? "INSTAGRAM" : "FACEBOOK";
  if (!sessionId || !pageId) return sendError(res, 400, "BAD_REQUEST", "sessionId و pageId مطلوبان");

  try {
    const connection = await connectFromSession({ userId: req.user!.id, sessionId, pageId, driver });
    res.status(201).json(connection);
  } catch (err) {
    if (err instanceof MetaOAuthError) return sendError(res, err.status, err.code, err.message);
    throw err;
  }
}));
