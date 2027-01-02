import { renewDueWalletSubscriptions } from "./services/walletRenewal.service";
import { ensureWorldCountries } from "./services/worldGeo.service";
import { route } from "./lib/asyncRoute";
import "dotenv/config";
import { autoAcceptDueReceipts } from "./services/orderReceipt.service";
import path from "path";
import express, { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { authRouter } from "./routes/auth.routes";
import { membershipRouter } from "./routes/membership.routes";
import { merchantRouter } from "./routes/merchant.routes";
import { qrRouter } from "./routes/qr.routes";
import { categoryRouter } from "./routes/category.routes";
import { productCategoryRouter } from "./routes/productCategory.routes";
import { productRouter } from "./routes/product.routes";
import { cartRouter } from "./routes/cart.routes";
import { orderRouter } from "./routes/order.routes";
import { affiliateRouter } from "./routes/affiliate.routes";
import { walletRouter } from "./routes/wallet.routes";
import { responderRouter } from "./routes/responder.routes";
import { webhookRouter } from "./routes/webhook.routes";
import { widgetRouter } from "./routes/widget.routes";
import { purgeOldWebchat } from "./services/webchat.service";
import { adminRouter } from "./routes/admin.routes";
import { adminPagePath } from "./lib/adminPath";
import { geoRouter } from "./routes/geo.routes";
import { addressRouter } from "./routes/address.routes";
import { businessRouter, branchRouter } from "./routes/business.routes";
import { catalogRouter } from "./routes/catalog.routes";
import { storeRouter } from "./routes/store.routes";
import { auctionRouter } from "./routes/auction.routes";
import { settleDueAuctions } from "./services/auction.service";
import { sendDueFollowUps } from "./services/responderFollowUp.service";
import { pollYoutube, purgeOldYoutube } from "./services/youtubePoll.service";
import { scheduledPostRouter } from "./routes/scheduledPost.routes";
import { publishDueScheduledPosts } from "./services/scheduledPost.service";
import { adsRouter } from "./routes/ads.routes";
import { reviewsRouter } from "./routes/reviews.routes";
import { favoritesRouter } from "./routes/favorites.routes";
import { doctorCareRouter } from "./routes/doctorCare.routes";
import { doctorAppointmentsRouter } from "./routes/doctorAppointments.routes";
import { fitnessProfileRouter } from "./routes/fitnessProfile.routes";
import { fitnessPlansRouter } from "./routes/fitnessPlans.routes";
import { fitnessEnrollmentsRouter } from "./routes/fitnessEnrollments.routes";
import { renderSharePage, renderSitemap, searchIndexingOn } from "./lib/shareMeta";
import { routeRouter } from "./routes/route.routes";
import { profileRouter } from "./routes/profile.routes";
import { invoiceRouter } from "./routes/invoice.routes";
import { notificationRouter } from "./routes/notification.routes";
import { planRouter } from "./routes/plan.routes";
import { broadcastRouter } from "./routes/broadcast.routes";
import { socialRouter } from "./routes/social.routes";
import { referralRouter } from "./routes/referral.routes";
import { legalRouter } from "./routes/legal.routes";
import { translateRouter } from "./routes/translate.routes";
import { getSettings } from "./services/settings.service";
import { getVisibleSocialLinks } from "./services/socialLinks.service";
import { landmarkRouter } from "./routes/landmark.routes";
import { searchRouter } from "./routes/search.routes";
import { getAppDownloadInfo, getDownloadableApk, getAppUpdate } from "./services/appRelease.service";
import { findApkMirror } from "./services/apkMirror.service";
import { securityHeaders, staticDocumentSecurityHeaders } from "./lib/securityHeaders";
import { corsMiddleware } from "./lib/corsConfig";
import { localizeResponses } from "./lib/localize";
import { ApiError, sendError, sendValidationError } from "./lib/apiError";
import { renewAllDueAiPackages } from "./services/aiQuota.service";
import { marketplaceRouter } from "./routes/marketplace.routes";
import { accountingRouter } from "./routes/accounting.routes";
import { businessStaffRouter } from "./routes/businessStaff.routes";
import { hrRouter, hrDeviceRouter } from "./routes/hr.routes";
import { billingRouter } from "./routes/billing.routes";
import { sendDueDoctorAppointmentReminders } from "./services/doctorAppointmentReminder.service";
import { alhayatMiddleware } from "./lib/alhayatHost";


const app = express();
// when a real visitor last asked for something (the health check does not count): the background jobs sleep while nobody is around
let lastVisitAt = Date.now();
app.use((req, _res, next) => { if (req.path !== "/health") lastVisitAt = Date.now(); next(); });
app.set("trust proxy", 1); // Render sits behind a proxy — needed for correct req.ip / X-Forwarded-For
// The Al-Hayat newspaper demo answers on its own subdomain only; this must stay before every other middleware.
app.use(alhayatMiddleware);
// One address for the website: a visit to the old Render address (the pages, and the "continue with Facebook/Google" starts, whose
// cookie must live on the same address the provider sends the person back to) moves to PUBLIC_BASE_URL. The API itself keeps
// answering on the old address, so apps that were built before the new domain keep working.
app.use((req, res, next) => {
  const base = process.env.PUBLIC_BASE_URL;
  const host = (req.headers.host ?? "").toLowerCase();
  if (!base || req.method !== "GET" || !host.endsWith(".onrender.com")) return next();
  let wanted = "";
  try { wanted = new URL(base).host.toLowerCase(); } catch { return next(); }
  if (!wanted || wanted === host) return next();
  const isPage = /^\/(app(\/.*)?|privacy\.html|terms\.html|refund\.html|shipping\.html|about\.html|download\.html|data-deletion\.html|reset-password\.html|index\.html)?$/.test(req.path) || req.path === adminPagePath();
  const isSocialStart = /^\/auth\/social\/[a-z]+\/start$/.test(req.path);
  if (!isPage && !isSocialStart) return next();
  return res.redirect(302, base.replace(/\/+$/, "") + req.originalUrl);
});
// These informational pages contain no scripts or inline event handlers, so block event attributes
// there while the interactive pages are being migrated away from inline handlers.
const inlineEventHandlerFreePages = new Set([
  "/about.html",
  "/privacy.html",
  "/terms.html",
  "/refund.html",
  "/shipping.html",
  "/reset-password.html",
  "/download.html",
]);
app.use((req, res, next) => {
  const headers = inlineEventHandlerFreePages.has(req.path) ? staticDocumentSecurityHeaders : securityHeaders;
  headers(req, res, next);
});
// The chat window script and its calls are used from other people's websites.
app.use((req, res, next) => {
  if (req.path === "/widget.js" || req.path.startsWith("/widget-api/")) res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
});
app.use(corsMiddleware);
app.use(localizeResponses);
// rawBody is kept only so Meta webhook signatures can be verified against the exact bytes sent.
app.use(express.json({ verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));

app.get("/health", (_req, res) => res.json({ ok: true }));
// Our social media links that the owner switched on (the website, the Android app and the e-mails show them).
app.get("/social-links", route(async (_req, res) => res.json({ links: await getVisibleSocialLinks() })));

// How long each slide of a section's intro page stays (the super admin sets it; the website and the Android app read it).
app.get("/site-slides", route(async (_req, res) => res.json({ seconds: (await getSettings()).ads.siteSlideSeconds })));

// The developer test console (public/console.html) is for the owner only: the live service sets HIDE_DEV_CONSOLE=true so it exists
// only on the testing address.
app.use((req, res, next) => {
  if (process.env.HIDE_DEV_CONSOLE === "true" && req.method === "GET" && req.path === "/console.html") return res.status(404).send("Not found");
  next();
});

// The admin panel page is not at /admin (the first place anyone tries) but at adminPagePath(); its sign-in still protects it, and the
// /admin/... API paths below are unchanged. /admin and the old /admin.html answer "not found".
app.get(/^\/admin\/?$/, (_req, res) => res.status(404).send("Not found"));
app.get("/admin.html", (_req, res) => res.status(404).send("Not found"));
app.get(/^\/[^/]+\/?$/, (req, res, next) => {
  const panel = adminPagePath();
  if (req.path !== panel && req.path !== panel + "/") return next();
  if (req.path.endsWith("/")) return res.redirect(301, panel);
  res.sendFile(path.join(__dirname, "..", "public", "admin.html"));
});

// Every answer carries the noindex header too, so even a page found through a link is not kept (images, scripts, API replies).
app.use((_req, res, next) => {
  if (!searchIndexingOn()) res.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  next();
});

// The main website: the app is served at the root of the domain (dalilacom.com/), and also at /app/.
// It goes through renderSharePage so a shared link shows a proper preview card (a shop link: that shop's name and details).
app.get(["/", "/app/"], route(async (req, res, next) => {
  try {
    res.type("html").send(await renderSharePage(req.query.merchant));
  } catch (err) {
    next(err);
  }
}));

// The addresses people (and Meta's reviewers) type by hand.
app.get("/data-deletion", (_req, res) => res.redirect(301, "/data-deletion.html"));
app.get("/login", (_req, res) => res.redirect(302, "/app/"));

// Public overview page for the map, store, deals, responder and accounting products.
app.get("/services", (_req, res) => res.sendFile(path.join(__dirname, "../public/services.html")));
app.get("/services/", (_req, res) => res.sendFile(path.join(__dirname, "../public/services.html")));
// robots.txt and llms.txt come before the static files: while indexing is off (the default) every crawler is told to stay out.
// Meta's crawler is the one exception: Facebook Login needs it to read the privacy, terms and data-deletion pages,
// and it draws the preview card when someone shares a dalilacom.com link. It does not index anything for search.
const CLOSED_ROBOTS =
  "# Meta (Facebook Login checks and link previews) may read the site.\n" +
  "User-agent: facebookexternalhit\nAllow: /\n\n" +
  "User-agent: Facebot\nAllow: /\n\n" +
  "# The site is not open to search engines yet.\nUser-agent: *\nDisallow: /\n";
app.get("/robots.txt", (_req, res, next) => {
  if (searchIndexingOn()) return next(); // the open version is the file in public/
  res.type("text/plain").set("X-Robots-Tag", "noindex, nofollow").send(CLOSED_ROBOTS);
});
app.get("/llms.txt", (_req, res, next) => {
  if (searchIndexingOn()) return next();
  res.status(404).type("text/plain").send("Not available yet.\n");
});

// The list of pages for Google and other search engines (the home page and every approved shop).
app.get("/sitemap.xml", route(async (_req, res, next) => {
  try {
    res.type("application/xml").send(await renderSitemap());
  } catch (err) {
    next(err);
  }
}));
// The Android app as a file, for people whose phones cannot use Google Play (Syria). The owner uploads each version in the admin panel
// (it lives in the database); these answer only while the link is switched on there.
app.get("/app-download", route(async (_req, res) => {
  const info = await getAppDownloadInfo();
  res.json({ available: info.hasFile && info.visible, version: info.version ?? null, sizeBytes: info.sizeBytes ?? null, sha256: info.sha256 ?? null, uploadedAt: info.uploadedAt ?? null });
}));
// What the app asks at start: is there a newer version, and has the owner switched the message on. Also where Google Play's page is, when the owner added it.
app.get("/app-update", route(async (_req, res) => {
  const [update, links] = await Promise.all([getAppUpdate(), getVisibleSocialLinks()]);
  res.json({ version: update.version, notify: update.notify, playUrl: links.find((l) => l.platform === "googleplay")?.url ?? null });
}));
// Normally the download goes to our GitHub release (no traffic limit); ?direct=1 always takes the website's own copy.
app.get("/download/dalilacom.apk", route(async (req, res) => {
  if (req.query.direct !== "1") {
    const info = await getAppDownloadInfo();
    const mirror = info.hasFile && info.visible && info.version && info.sha256 ? await findApkMirror(info.version, info.sha256) : null;
    if (mirror) return res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }).redirect(302, mirror);
  }
  const file = await getDownloadableApk();
  if (!file) return res.status(404).type("text/plain").send("Not available");
  res.set({
    "Content-Type": "application/vnd.android.package-archive",
    "Content-Disposition": `attachment; filename="${file.fileName}"`,
    "Content-Length": String(file.data.length),
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  });
  res.end(Buffer.from(file.data));
}));
app.use(express.static(path.join(__dirname, "..", "public")));

app.use("/auth/social", socialRouter);
app.use("/legal", legalRouter);
app.use("/i18n/translate", translateRouter);
app.use("/auth", authRouter);
app.use("/membership", membershipRouter);
app.use("/landmarks", landmarkRouter);
app.use("/search", searchRouter);
app.use("/merchant", merchantRouter);
app.use("/qr", qrRouter);
app.use("/categories", categoryRouter);
app.use("/product-categories", productCategoryRouter);
app.use("/products", productRouter);
app.use("/cart", cartRouter);
app.use("/orders", orderRouter);
app.use("/affiliates", affiliateRouter);
app.use("/wallet", walletRouter);
app.use("/responder", responderRouter);
app.use("/scheduled-posts", scheduledPostRouter);
app.use("/hooks", webhookRouter);
app.use("/widget-api", widgetRouter);
app.use("/admin", adminRouter);
app.use("/geo", geoRouter);
app.use("/addresses", addressRouter);
app.use("/businesses", businessRouter);
app.use("/branches", branchRouter);
app.use("/catalog", catalogRouter);
app.use("/store", storeRouter);
app.use("/auctions", auctionRouter);
app.use("/marketplace", marketplaceRouter);
app.use("/accounting", accountingRouter);
app.use("/business-staff", businessStaffRouter);
app.use("/hr/device", hrDeviceRouter);
app.use("/hr", hrRouter);
app.use("/billing", billingRouter);
app.use("/ads", adsRouter);
app.use("/reviews", reviewsRouter);
app.use("/favorites", favoritesRouter);
app.use("/doctor-care", doctorCareRouter);
app.use("/appointments", doctorAppointmentsRouter);
app.use("/fitness-profile", fitnessProfileRouter);
app.use("/fitness-plans", fitnessPlansRouter);
app.use("/fitness-enrollments", fitnessEnrollmentsRouter);
app.use("/route", routeRouter);
app.use("/profile", profileRouter);
app.use("/invoices", invoiceRouter);
app.use("/notifications", notificationRouter);
app.use("/plans", planRouter);
app.use("/referral", referralRouter);
app.use("/broadcasts", broadcastRouter);

app.use((_req, res) => {
  sendError(res, 404, "NOT_FOUND", "Not found");
});

// Unified error envelope for anything a route handler throws or forwards via next(err)
// (section: Unified API Error Format). Never leaks a stack trace to the client.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    return sendError(res, err.status, err.code, err.message, err.details);
  }
  if (err instanceof ZodError) {
    return sendValidationError(res, err);
  }
  // body-parser errors carry their own 4xx status (too large, malformed...) — don't report those as 500s.
  const parserErr = err as { status?: number; type?: string } | null;
  if (parserErr && parserErr.type && typeof parserErr.status === "number" && parserErr.status >= 400 && parserErr.status < 500) {
    const tooLarge = parserErr.status === 413;
    return sendError(res, parserErr.status, tooLarge ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST", tooLarge ? "الملف كبير جدًا" : "طلب غير صالح");
  }
  console.error("Unhandled error:", err);
  return sendError(res, 500, "INTERNAL_ERROR", "حدث خطأ غير متوقع");
});

const port = Number(process.env.PORT ?? 4000);
if (process.env.NODE_ENV !== "test") {
  app.listen(port, () => {
    console.log(`DALILACOM API listening on :${port}`);
  });
  // every country of the world is listed from the start; cities are added as people pick them
  ensureWorldCountries().then((n) => { if (n) console.log(`Listed ${n} new countries`); }).catch((err) => console.error("Listing countries failed:", err instanceof Error ? err.message : err));
  // Background jobs. The database (Neon free plan) sleeps after 5 idle minutes and is billed by the hour it is awake, so these
  // must NOT poll every minute (that kept it awake 24/7 and used the whole monthly allowance with no real users). All jobs share
  // ONE tick every 15 minutes (the database wakes once per tick, then sleeps), and when nobody has visited for 30 minutes the tick only runs every 3 hours. The testing service (an onrender.com address)
  // does not run them at all: it shares the live service's database, and the live one already does the work.
  const baseHost = (() => { try { return new URL(process.env.PUBLIC_BASE_URL || "").host; } catch { return ""; } })();
  const runJobs = process.env.BACKGROUND_JOBS !== "off" && !baseHost.endsWith(".onrender.com");
  if (runJobs) {
    const logFail = (what: string) => (err: unknown) => console.error(`${what} failed:`, err instanceof Error ? err.message : err);
    let lastRunAt = 0;
    const IDLE_AFTER = 30 * 60 * 1000, IDLE_EVERY = 3 * 60 * 60 * 1000;
    const tick = () => {
      // nobody has visited for 30 minutes: only look once every 3 hours (nothing new can have been created without a visit)
      if (Date.now() - lastVisitAt > IDLE_AFTER && Date.now() - lastRunAt < IDLE_EVERY) return;
      lastRunAt = Date.now();
      // AI packages that ended are renewed from the shop's wallet (also done at the moment a shop looks, for a service that slept)
      renewAllDueAiPackages().catch(logFail("AI package renewal"));
      // subscriptions paid from the wallet renew by themselves until the person stops them
      renewDueWalletSubscriptions().catch(logFail("Wallet renewal"));
      sendDueDoctorAppointmentReminders().catch(logFail("Appointment reminder"));
      // delivered orders nobody answered for 10 days count as accepted
      autoAcceptDueReceipts().catch(logFail("Receipt auto-accept"));
      // auctions whose time is up get their winner (also done at the moment someone looks at one)
      settleDueAuctions().catch(logFail("Auction settling"));
      // customers who went quiet after an answer (the timers of a restarted process are gone: this catches them)
      sendDueFollowUps().catch(logFail("Responder follow-ups"));
      // chat window messages are kept 30 days
      purgeOldWebchat().catch(logFail("Chat window clean-up"));
      // comments read from YouTube too (its rules)
      purgeOldYoutube().catch(logFail("YouTube clean-up"));
    };
    setTimeout(tick, 60_000).unref();
    setInterval(tick, 15 * 60 * 1000).unref();
    // New YouTube comments. Looks every minute whether a round is due (every 2 minutes, less often with many channels); a round that finds nothing new does not wake the database.
    setInterval(() => pollYoutube().catch(logFail("YouTube comments")), 60_000).unref();
    setInterval(() => publishDueScheduledPosts().catch(logFail("Scheduled posts")), 60_000).unref();
  } else {
    console.log("Background jobs are off on this service");
  }
}

export { app };
