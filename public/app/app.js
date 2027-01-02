// Same-origin — this page is served by the API itself (public/app/), so no CORS/base-URL needed.
const API_BASE = "";

initLanguage(); // language files are loaded by now (index.html order)

// A phone/keyboard set to Arabic or Persian types its own digit shapes, which parseInt/parseFloat reject.
// Every number typed into a form goes through latinDigits() first. (Built from char codes so no Arabic text sits in the code.)
/** A country, governorate, city or neighbourhood named in the reader's language. */
function geoName(u) {
  return LANG === "ar" ? u.nameArabic || u.name : u.nameEnglish || u.name;
}

function latinDigits(text) {
  const ch = (n) => String.fromCharCode(n);
  return String(text == null ? "" : text)
    .replace(new RegExp("[" + ch(0x660) + "-" + ch(0x669) + "]", "g"), (d) => d.charCodeAt(0) - 0x660)
    .replace(new RegExp("[" + ch(0x6f0) + "-" + ch(0x6f9) + "]", "g"), (d) => d.charCodeAt(0) - 0x6f0)
    .replace(new RegExp("[" + ch(0x66b) + ch(0x60c) + ",]", "g"), ".")
    .replace(new RegExp("[" + ch(0x66c) + "\\s]", "g"), "");
}

const S = {
  currency: "EUR",
  token: localStorage.getItem("dlk_token") || null,
  _actAs: localStorage.getItem("dlk_actas") || null, // the business this account works for as staff (null: its own accounting)
  role: localStorage.getItem("dlk_role") || null,
  screen: S_initialScreen(),
  homeTab: "discover", // «الرئيسية» landing hidden until ready (owner, 2026-12-21); opens on normal content after the city gate
  merchantTab: "home",
  params: {},
  stack: [],
  busy: false,
  error: null,
  qrTimer: null,
  qrTick: null,
};

function S_initialScreen() {
  return "home";
}

/* ---------------- light / dark mode ---------------- */

// Light is the main look. It becomes dark only when the user turns dark mode on with the switch in the account
// settings (the choice is remembered); the device's own dark setting is deliberately ignored.
function currentTheme() {
  let saved = null;
  try { saved = localStorage.getItem("dlk_theme"); } catch (e) {}
  return saved === "dark" ? "dark" : "light";
}
function applyTheme() { document.documentElement.setAttribute("data-theme", currentTheme()); }
function toggleTheme() {
  try { localStorage.setItem("dlk_theme", currentTheme() === "dark" ? "light" : "dark"); } catch (e) {}
  applyTheme();
  render();
}
applyTheme();

/* ---------------- helpers ---------------- */

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Money in the currency of the shopper's country (S.currency, from /geo/market): dollars in Syria for now, euros elsewhere unless set. */
const CURRENCY_SYMBOL = { USD: "$", EUR: "€", GBP: "£", TRY: "₺" };

/**
 * Everything DALILACOM itself sells is priced and shown in US dollars. The wallet keeps its own internal unit
 * (`creditsPerUsd` of them make one dollar, set by the super admin); the unit is never shown to anyone.
 */
let CREDITS_PER_USD = 100;
fetch(API_BASE + "/wallet/rate").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.creditsPerUsd > 0 && d.creditsPerUsd !== CREDITS_PER_USD) { CREDITS_PER_USD = d.creditsPerUsd; if (typeof render === "function") render(); } }).catch(() => {});
function usdNum(credits) {
  const v = (Number(credits) || 0) / CREDITS_PER_USD;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
/** A wallet amount as dollars, e.g. "2 دولار" / "$2". */
function usd(credits) { return t("pricing.usd", { n: usdNum(credits) }); }

function fmt(cents, codeOverride) {
  const code = codeOverride || S.currency || "EUR";
  const amount = (Number(cents || 0) / 100).toFixed(2);
  const sym = CURRENCY_SYMBOL[code];
  if (!sym) return `${amount} ${code}`;
  return LANG === "en" ? `${sym}${amount}` : `${amount} ${sym}`;
}

/**
 * A product's price as its shop wants shoppers to see it (Syria prices in pounds or dollars): the pound amount, the dollar
 * amount, or both. Anywhere else, or when the shop has no dollar rate, it is the plain amount.
 */
function priceText(p, member) {
  const M = S.currency;
  const canon = member ? p.memberPriceCents : p.priceCents;
  const alt = member ? p.altMemberPriceCents : p.altPriceCents;
  if (!p.altCurrency || alt == null) return fmt(canon);
  const d = p.displayCurrency || M;
  const as = (c) => fmt(c === M ? canon : alt, c);
  if (d === "BOTH") return as(M) + " · " + as(p.altCurrency);
  return as(d === M ? M : p.altCurrency);
}

/** The money this shop writes its prices in (its one pricing setting), once it is known. */
function shopMoneyCode() {
  if (S._shopPricing === undefined) {
    S._shopPricing = null;
    api("GET", "/merchant/me").then(({ ok, data }) => { if (ok) { S._shopPricing = { priceCurrency: data.priceCurrency || null }; render(); } });
  }
  return (S._shopPricing && S._shopPricing.priceCurrency) || S.currency;
}

/** The shop's own view of a product's price: what it typed, and the market amount it comes to. */
function ownPriceText(p) {
  return p.enteredPriceCents != null ? `${fmt(p.enteredPriceCents, shopMoneyCode())} (${fmt(p.priceCents)})` : fmt(p.priceCents);
}

/** Syria prices in pounds or dollars: the other markets have one money only. */
const hasTwoMoneys = () => S.currency === "SYP" || S.currency === "USD";

async function loadMarket() {
  const { ok, data } = await api("GET", "/geo/market");
  if (ok && data.currencyCode && data.currencyCode !== S.currency) { S.currency = data.currencyCode; render(); }
}

function errMsg(data, fallback) {
  if (!data || !data.error) return fallback;
  if (typeof data.error === "string") return data.error;
  if (data.error.code === "AUTH_MISSING_TOKEN") return "سجّل دخولك أولًا لتكمل";
  // a refused field is named in plain words (the server's own wording for it is technical)
  const fields = (data.error.details && data.error.details.fieldErrors) || {};
  const FIELD_TEXT = {
    email: "البريد الإلكتروني غير صحيح، اكتبه بهذا الشكل: name@example.com",
    newEmail: "البريد الإلكتروني الجديد غير صحيح، اكتبه بهذا الشكل: name@example.com",
    password: "يجب أن تكون كلمة السر 8 أحرف أو أكثر",
    newPassword: "يجب أن تكون كلمة السر الجديدة 8 أحرف أو أكثر",
    fullName: "اكتب اسمك (حرفين أو أكثر)",
    phone: "رقم الهاتف غير صحيح (6 أرقام على الأقل)",
  };
  for (const key of Object.keys(fields)) if (FIELD_TEXT[key]) return FIELD_TEXT[key];
  const fieldError = Object.values(fields).flat()[0];
  return fieldError || data.error.message || fallback;
}

async function api(method, path, body) {
  // The server answers (errors, pages, names) in the app's language, not the browser's.
  const headers = { "Content-Type": "application/json", "Accept-Language": LANG };
  if (S.token) headers["Authorization"] = "Bearer " + S.token;
  const picked = localCity(); // a visitor's chosen country decides the shops and the money they see
  if (picked && picked.countryCode) headers["X-Viewer-Country"] = picked.countryCode;
  if (path.startsWith("/hr/me")) { // the phone lock: this browser is one "phone" for the employee
    try { let id = localStorage.getItem("dlc_device_id"); if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); localStorage.setItem("dlc_device_id", id); } headers["X-Device-Id"] = id; headers["X-Device-Name"] = "Web"; } catch (e) { /* storage blocked: the server asks for the id */ }
  }
  if (S._actAs && (path.startsWith("/accounting") || (/^\/(merchant\/discounts|broadcasts)/.test(path) && S._site && S._site.accounting === "marketing") || (path.startsWith("/responder/") && S._site && S._site.accounting === "replies"))) headers["X-Business-Owner"] = S._actAs; // offers and announcements only from the marketer tab
  try {
    const res = await fetch(API_BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (window.autoTranslateNoteNames) window.autoTranslateNoteNames(data, 0, path); // names and private texts in the answer are never auto-translated
    if (method !== "GET" && res.ok && S._onboarding) S._onboarding.at = 0; // any write may change the setup checklist
    if (res.status === 401 && S.token) {
      // An expired/revoked session drops the visitor back onto the (public) store, not a login wall.
      clearToken();
      S.homeTab = "discover";
      reset("home");
    }
    if (method === "POST" && !res.ok && data?.error?.code === "INSUFFICIENT_BALANCE" && S.token && !/^\/(billing|membership|responder\/plans|marketplace\/subscribe|merchant\/store-plans)/.test(path)) {
      setTimeout(() => offerShortfallPay(path, body, data.error.details), 300);
    }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: "تعذّر الاتصال بالخادم، تحقق من الإنترنت" } };
  }
}

function setToken(token, role) {
  S.token = token;
  S.role = role;
  S._profileServiceActivity = null;
  localStorage.setItem("dlk_token", token);
  localStorage.setItem("dlk_role", role);
  if (S._discover) loadFavIds();
  loadMarket(); // the account's own country decides the currency
  saveAccountLanguage(); // push notifications and emails are written in this language
  claimStoredJoin(); // a code from a referral link, for accounts made with Google or Facebook
  chooseLanding(); // signed in with an active subscription: open on that service
  ensureCity(); // the first sign-in asks for the city (a choice made as a visitor is copied to the account)
}

function saveAccountLanguage() {
  if (!S.token) return;
  api("PATCH", "/profile/me", { language: LANG }).catch(() => {});
}

function clearToken() {
  S.token = null;
  S.role = null;
  S._hr = null;
  localStorage.removeItem("dlk_token");
  localStorage.removeItem("dlk_actas"); S._actAs = null; S._staff = null;
  localStorage.removeItem("dlk_role");
  if (S._discover) S._discover.favIds = [];
  S._favorites = null;
  S.account = null;
  S._refMe = null;
  S._onboarding = null;
  S._mprof = null;
  S._profile = null;
  S._shopNotif = null;
  S._profileServiceActivity = null;
  loadMarket();
}

function stopQrLoop() {
  if (S.qrTimer) clearTimeout(S.qrTimer);
  if (S.qrTick) clearInterval(S.qrTick);
  S.qrTimer = null;
  S.qrTick = null;
}


/* ---- shareable deep links (design phase 3, 2026-12-21) ----
   A shop, an offer and a product each own a query-string link on this same page:
   ?merchant=ID, ?merchant=ID&offer=ID, ?merchant=ID&product=ID (product alone works too).
   Opening one writes it into the address bar with pushState, so the link can be copied
   or shared as-is, and the browser back button walks the same stack as the in-app one. */
const DLK_LINK_KEYS = ["merchant", "offer", "product"];
let DLK_DEPTH = 0; // how many history entries this page pushed (the in-app back button rides them)
let DLK_RESTORING = false; // true while popstate is putting a screen back: no new history entry then

/** The link parameters the current screen owns (empty for every other screen). */
function dlkLinkParams() {
  const p = S.params || {};
  if (S.screen === "merchantDetail" && p.merchantId) return { merchant: p.merchantId };
  if (S.screen === "offerDetail" && p.offerId) return p.merchantId ? { merchant: p.merchantId, offer: p.offerId } : { offer: p.offerId };
  if (S.screen === "productDetail" && p.productId) return p.merchantId ? { merchant: p.merchantId, product: p.productId } : { product: p.productId };
  return {};
}
/** A full shareable URL for a shop / offer / product, built the same way the address bar shows it. */
function dlkShareUrl(params) {
  const q = new URLSearchParams();
  DLK_LINK_KEYS.forEach((k) => { if (params && params[k]) q.set(k, params[k]); });
  return location.origin + location.pathname + (q.toString() ? "?" + q.toString() : "");
}
/** A history snapshot of where the person is. Draft passwords never enter history state. */
function dlkSnapshot() {
  const clean = (v) => {
    if (!v || typeof v !== "object") return v;
    try {
      const copy = JSON.parse(JSON.stringify(v));
      if (copy.draft) delete copy.draft.password;
      return copy;
    } catch (e) { return {}; }
  };
  return { dlk: 1, depth: DLK_DEPTH, screen: S.screen, params: clean(S.params), homeTab: S.homeTab, merchantTab: S.merchantTab,
    stack: (S.stack || []).map((x) => ({ screen: x.screen, params: clean(x.params), homeTab: x.homeTab, merchantTab: x.merchantTab })) };
}
/** Write the current screen's link into the address bar ("push" for a new screen, "replace" in place).
    Only the three link keys are touched; anything else in the query (join codes, billing returns) stays. */
function dlkSyncUrl(mode) {
  if (DLK_RESTORING || typeof history === "undefined") return;
  try {
    const q = new URLSearchParams(location.search);
    DLK_LINK_KEYS.forEach((k) => q.delete(k));
    const mine = dlkLinkParams();
    DLK_LINK_KEYS.forEach((k) => { if (mine[k]) q.set(k, mine[k]); });
    const url = location.pathname + (q.toString() ? "?" + q.toString() : "");
    if (mode === "push") { DLK_DEPTH += 1; history.pushState(dlkSnapshot(), "", url); }
    else history.replaceState(dlkSnapshot(), "", url);
  } catch (e) { /* a browser that refuses history writes still gets a working page */ }
}
/** Share (or copy) a deep link: the phone's share sheet when there is one, the clipboard otherwise. */
function shareDeepLink(title, params) {
  const url = dlkShareUrl(params);
  if (navigator.share) navigator.share({ title, text: t("place.shareText", { name: title }), url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast(t("place.linkCopied")), () => prompt(t("place.copyLink"), url));
  else prompt(t("place.copyLink"), url);
}
// The browser back/forward buttons restore the exact screen that entry was pushed for.
// An entry with no snapshot (the page as first loaded) is read from its link instead.
window.addEventListener("popstate", (ev) => {
  stopQrLoop();
  DLK_RESTORING = true;
  try {
    const snap = ev.state && ev.state.dlk ? ev.state : null;
    if (snap) {
      DLK_DEPTH = snap.depth || 0;
      S.stack = snap.stack || [];
      S.screen = snap.screen || "home";
      S.params = snap.params || {};
      S.homeTab = snap.homeTab || S.homeTab;
      S.merchantTab = snap.merchantTab || S.merchantTab;
    } else {
      DLK_DEPTH = 0;
      const q = new URLSearchParams(location.search);
      S.stack = [];
      S.screen = "home"; S.homeTab = "discover"; S.params = {};
      if (q.get("offer")) { S.screen = "offerDetail"; S.params = { merchantId: q.get("merchant") || undefined, offerId: q.get("offer") }; }
      else if (q.get("product")) { S.screen = "productDetail"; S.params = { merchantId: q.get("merchant") || undefined, productId: q.get("product") }; }
      else if (q.get("merchant")) { S.screen = "merchantDetail"; S.params = { merchantId: q.get("merchant") }; }
    }
    S.error = null;
    render();
  } finally { DLK_RESTORING = false; }
});

function go(screen, params) {
  stopQrLoop();
  S.stack.push({ screen: S.screen, params: S.params, homeTab: S.homeTab, merchantTab: S.merchantTab });
  S.screen = screen;
  S.params = params || {};
  S.error = null;
  dlkSyncUrl("push"); // the new screen owns its link in the address bar (phase 3)
  render();
}

function back() {
  stopQrLoop();
  // When this page pushed the current entry, the browser's own back restores the previous
  // screen (and its link) through popstate — one stack for both back buttons.
  if (DLK_DEPTH > 0 && !DLK_RESTORING) { history.back(); return; }
  const prev = S.stack.pop() || { screen: "home", params: {}, homeTab: "home", merchantTab: "home" };
  S.screen = prev.screen;
  S.params = prev.params;
  S.homeTab = prev.homeTab || S.homeTab;
  S.merchantTab = prev.merchantTab || S.merchantTab;
  S.error = null;
  dlkSyncUrl("replace");
  render();
}

/** Not open yet: the buttons stay, a tap only says it is coming (flip these when the Meta app and the auto-responder are ready). */
const SOON = { facebookLogin: true, responder: false };

function reset(screen) {
  stopQrLoop();
  S.stack = [];
  S.screen = screen;
  S.params = {};
  S.error = null;
  DLK_DEPTH = 0; // a fresh root: the in-app back button has nothing behind it here
  dlkSyncUrl("replace");
  render();
}

function resumeAfterAuthentication() {
  const next = S._afterLogin;
  try { sessionStorage.removeItem("dlk_after_login"); } catch (e) {}
  if (!next) return false;
  S._afterLogin = null;
  S.stack = [];
  S.screen = next.screen;
  S.params = next.params || {};
  if (next.screen === "productDetail") S._productDetail = null; // loaded again, now as a signed-in shopper
  dlkSyncUrl("replace");
  if (next.screen !== "doctorAppointments") { render(); return true; }
  S._appointmentUi = { loading: true, doctorId: S.params.doctorId };
  render();
  if (S.params.doctorId) loadDoctorSlots(S.params.doctorId); else loadAppointmentDashboard();
  return true;
}

/** Where to return after signing in. Also kept for the tab: signing in with Google or Facebook reloads the page. */
function setAfterLogin(screen, params) {
  S._afterLogin = { screen, params };
  try { sessionStorage.setItem("dlk_after_login", JSON.stringify(S._afterLogin)); } catch (e) {}
}

/** A plan length for people: 30 days is "month", 365 is "year", anything else stays in days. */
function planPeriodLabel(days) { return days === 30 ? t("pricing.month") : days === 365 ? t("pricing.year") : t("pricing.days", { n: days }); }
function planEvery(days) { return days === 30 ? t("pricing.everyMonth") : days === 365 ? t("pricing.everyYear") : t("pricing.everyDays", { n: days }); }

function setHomeTab(tab) {
  if (tab === "landing" && !LANDING_VISIBLE) tab = "discover";
  // The auto-responder is a whole screen of its own: the middle button opens it (guests are taken to sign in first).
  if (tab === "responder") {
    if (SOON.responder) return toast(t("soon.responder"));
    S._resp = null;
    (S._site = S._site || {}).responder = "home";
    return go("responder");
  }
  // the store is the first tab (and the page the site opens on): guests may browse it too; coming back to it starts fresh
  if (tab === "store" && (S.screen !== "home" || S.homeTab !== "store")) S._store = null;
  if (tab !== "card") stopQrLoop();
  if (tab === "hr") S._hr = null; // the HR tabs come from the account's records: read them again each time the tab opens (a plan or a company may have been added)
  // the deals tab is the map of the shops with a discount; it shares the map's state with the plain map tab
  if (tab === "deals" || tab === "discover") {
    const d = discoverState();
    const mapDeals = tab === "discover" && S._dealsMapMode;
    S._dealsMapMode = false;
    d.discountsOnly = tab === "deals" || !!mapDeals;
    if (tab === "deals") { S._dealsIntro = false; S._deals = null; }
  }
  S.homeTab = tab;
  if (tab !== "landing") armCityGate(); // content only after the city is chosen; the landing story itself is free to read
  if (S.screen === "home") dlkSyncUrl("replace"); // leaving a shop/offer/product link behind on a tab
  render();
}

function setMerchantTab(tab) {
  S.merchantTab = tab;
  render();
}

function root() {
  return document.getElementById("screen-body");
}

/* ---- the round floating buttons: the member card for everyone, the discount button for shops ---- */

const FAB_HIDDEN = ["login", "register", "merchantRegister", "locationSearch", "forgot", "socialEmail", "merchantMode"];
const FAB_STORE = ["store", "productDetail"]; // the shop's discount button is not shown on the store screens
const FAB_CARD_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.6"/><path d="M2.5 10h19"/><path d="M6.5 15h4"/></svg>`;
const FAB_TAG_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>`;

/** The Dalilacom mark (the letter D with its arrows) stays in the top corner of every page, so people always see whose site this is. */
/** Light/dark toggle outside the account, before sign-in (owner, 2026-12-21); it lived on the hidden landing. */
function themeToggleHtml() {
  return `<button class="theme-toggle-fab" onclick="toggleTheme()" aria-label="${esc(t("theme.toggle"))}">${currentTheme() === "dark" ? "☀️" : "🌙"}</button>`;
}

function brandMarkHtml() {
  if (["login", "register", "responder"].includes(S.screen)) return "";
  return `<button class="brand-mark" onclick="go('home')" aria-label="DALILACOM"><img class="bm-d" src="/brand/logo.png" alt="" /><img class="on-light" src="${logoSrc("horizontal", "color")}" alt="" /><img class="on-dark" src="${logoSrc("horizontal", "white")}" alt="" aria-hidden="true" /></button>`;
}

function isMapScreen() { return S.screen === "home" && S.homeTab === "discover"; }
function showCardFab() { return !FAB_HIDDEN.includes(S.screen) && !(S.screen === "home" && S.homeTab === "card"); }
/** The discount button (add / give a discount) lives in the deals section only (owner, 2026-12-04). */
function showDiscFab() { return S.role === "MERCHANT" && !!S.token && S.screen === "home" && S.homeTab === "deals"; }

function cardFabButton(cls) {
  return `<button class="${cls} card-fab" title="${esc(t("deals.myCard"))}" aria-label="${esc(t("deals.myCard"))}" onclick="openMyCard()">${FAB_CARD_SVG}</button>`;
}
function discFabButton(cls) {
  return `<button id="fab-disc" class="${cls} disc-fab" title="${esc(t("fab.discount"))}" aria-label="${esc(t("fab.discount"))}" onclick="S._mfabOpen=!S._mfabOpen;render()">${FAB_TAG_SVG}</button>`;
}

/** Inside the map the two sit where the language and theme buttons were. */
function mapFabsHtml() {
  const third = showDiscFab() ? discFabButton("map-fab lang-fab") : showLangFab() ? langFabButton("map-fab lang-fab globe-fab") + langMenuHtml("") : "";
  return `${showCardFab() ? cardFabButton("map-fab theme-fab") : ""}${third}`;
}

/* ---- the language button: a visitor changes the language right here, without an account (signed-in people also have it in their settings) ---- */

const FAB_LANG_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 4 5.7 4 9s-1.4 6.3-4 9c-2.6-2.7-4-5.7-4-9s1.4-6.3 4-9z"/></svg>`;
/** No floating language button (owner, 2026-12-04): visitors pick it in the city question and on sign-in; accounts in their settings. */
function showLangFab() { return false; }
function langFabButton(cls) {
  return `<button class="${cls}" title="${esc(t("acct.language"))}" aria-label="${esc(t("acct.language"))}" onclick="toggleLangMenu()">${FAB_LANG_SVG}</button>`;
}
/** The language as one button that opens a list: on the sign-in pages and the city question, where the visitor starts. */
const LANG_DD_CHEVRON = `<svg class="lang-dd-chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
const LANG_DD_CHECK = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
function langChipsHtml() {
  const key = langMenuKey() + ":dd";
  const open = S._langMenu === key;
  return `<div class="lang-dd${open ? " open" : ""}">
    <button type="button" class="lang-dd-btn" aria-haspopup="listbox" aria-expanded="${open}" onclick="S._langMenu=S._langMenu==='${key}'?false:'${key}';render()">
      <span class="lang-dd-globe">${FAB_LANG_SVG}</span><span class="lang-dd-name">${esc(langName(LANG))}</span>${LANG_DD_CHEVRON}
    </button>
    ${open ? `<div class="lang-dd-shade" onclick="S._langMenu=false;render()"></div>
    <div class="lang-dd-menu" role="listbox">${Object.keys(LANGS).map((code) => `<button type="button" role="option" aria-selected="${code === LANG}" class="${code === LANG ? "active" : ""}" onclick="setLang('${code}')"><span class="lang-dd-code">${esc(code.toUpperCase())}</span><span class="lang-dd-label">${esc(langName(code))}</span>${code === LANG ? LANG_DD_CHECK : ""}</button>`).join("")}</div>` : ""}
  </div>`;
}

/** On every other page they stand in a column; the discount menu and the hints open beside the discount button. */
function floatingButtonsHtml() {
  const card = showCardFab();
  const disc = showDiscFab();
  const lang = showLangFab();
  if (!card && !disc && !lang) return "";
  const stack = isMapScreen() ? "" : `<div class="fab-stack">${lang ? langFabButton("rfab globe-fab") : ""}${disc ? discFabButton("rfab") : ""}${card ? cardFabButton("rfab") : ""}</div>${lang ? langMenuHtml(" in-stack") : ""}`;
  if (!disc) return stack;
  mfabStartTips();
  return `${stack}
  ${S._mfabOpen ? `<div class="mfab-shade" onclick="S._mfabOpen=false;render()"></div>` : ""}
  <div id="mfab-pop" class="mfab-pop">
    <div id="mfab-tip" class="mfab-tip" style="display:none"><button class="mfab-tip-x" onclick="mfabTipClose(event)" aria-label="x">✕</button><span id="mfab-tip-text" onclick="mfabGo('add')"></span></div>
    ${S._mfabOpen ? `<div class="mfab-menu">
      <button onclick="mfabGo('add')"><span>➕</span>${esc(t("fab.addDiscount"))}</button>
      <button onclick="mfabGo('give')"><span>🎟️</span>${esc(t("fab.giveDiscount"))}</button>
    </div>` : ""}
  </div>`;
}

/** The menu and the hints open beside the discount button, wherever it is on the page. */
function placeDiscPopup() {
  const pop = document.getElementById("mfab-pop");
  const btn = document.getElementById("fab-disc");
  if (!pop || !btn) return;
  const r = btn.getBoundingClientRect();
  pop.style.bottom = Math.max(8, window.innerHeight - r.bottom) + "px";
  if (document.documentElement.dir === "rtl") { pop.style.right = window.innerWidth - r.left + 10 + "px"; pop.style.left = "auto"; }
  else { pop.style.left = r.right + 10 + "px"; pop.style.right = "auto"; }
}

/** Every so often a short hint says why a discount is good for the shop (the true reasons), until the shop closes it. */
let _mfabTimer = null;
function mfabStartTips() {
  if (S._mfabTipsOff === undefined) S._mfabTipsOff = tipsOffNow();
  if (_mfabTimer || S._mfabTipsOff) return;
  const tips = t("fab.tips").split("||");
  let i = 0;
  const show = () => {
    const box = document.getElementById("mfab-tip");
    const text = document.getElementById("mfab-tip-text");
    if (!box || !text || S._mfabTipsOff || S._mfabOpen) return;
    text.textContent = tips[i++ % tips.length];
    box.style.display = "";
    placeDiscPopup();
    setTimeout(() => { const b = document.getElementById("mfab-tip"); if (b) b.style.display = "none"; }, 9000);
  };
  setTimeout(show, 5000);
  _mfabTimer = setInterval(show, 38000);
}
const tipsOffNow = () => { if (typeof S._mfabTipsOff === "boolean") return S._mfabTipsOff; try { return localStorage.getItem("dlk_fab_tips_off") === "1"; } catch (e) { return false; } };
function setTipsOff(off) {
  S._mfabTipsOff = off;
  try { if (off) localStorage.setItem("dlk_fab_tips_off", "1"); else localStorage.removeItem("dlk_fab_tips_off"); } catch (e) {}
  if (!off) _mfabTimer = null; // the hints start again
  render();
}

function mfabTipClose(ev) {
  ev.stopPropagation();
  S._mfabTipsOff = true;
  try { localStorage.setItem("dlk_fab_tips_off", "1"); } catch (e) {}
  const b = document.getElementById("mfab-tip");
  if (b) b.style.display = "none";
}

function mfabGo(what) {
  S._mfabOpen = false;
  if (what === "add") { S._disc = null; return go("discounts"); }
  S.merchantTab = "redeem"; // where a member's code is scanned and the discount given
  if (S.screen !== "merchantMode") return go("merchantMode");
  render();
}

/** The card is a page of the home screen; a guest is taken to sign in first. */
function openMyCard() {
  if (!S.token) return go("login");
  reset("home");
  setHomeTab("card");
}

/** Language and light/dark live in the account settings now. */
function lookAndLanguageHtml() {
  return `<div class="card">
    <div class="section-title" style="margin-top:0">${esc(t("acct.look"))}</div>
    <div class="switch-row"><span>${esc(t("acct.dark"))}</span>
      <label class="switch"><input type="checkbox" ${currentTheme() === "dark" ? "checked" : ""} onchange="toggleTheme()" /><span class="track"></span></label></div>
    <div style="margin-top:10px"><strong>${esc(t("acct.language"))}</strong>
      <div class="lang-dd-full" style="margin-top:8px">${langChipsHtml()}</div></div>
    ${S.role === "MERCHANT" ? `<div class="switch-row" style="margin-top:12px"><span>${esc(t("acct.fabTips"))}</span>
      <label class="switch"><input type="checkbox" ${tipsOffNow() ? "" : "checked"} onchange="setTipsOff(!this.checked)" /><span class="track"></span></label></div>` : ""}
  </div>`;
}

// Our own social media pages: the owner sets them (and switches each on or off) in the admin panel; until they load, Facebook shows.
let SOCIAL_LINKS = [{ platform: "facebook", url: "https://www.facebook.com/Dalilacomsy" }];
const SOCIAL_NAME = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", googleplay: "Google Play" };
const SOCIAL_GLYPH = {
  facebook: '<path fill="#fff" d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.6V21h3z"/>',
  instagram: '<rect x="5.2" y="5.2" width="13.6" height="13.6" rx="4.1" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.3" cy="7.7" r="1.05" fill="#fff"/>',
  youtube: '<rect x="3.4" y="6.4" width="17.2" height="11.2" rx="3.2" fill="#fff"/><path d="M10.2 9.5v5l4.4-2.5z" fill="#f48050"/>',
  googleplay: '<path fill="#fff" d="M8 5.5v13l11-6.5z"/>', // white Play triangle like every other social glyph (owner fix 2026-12-21)
  tiktok: '<path d="M13.3 4.6v10.1a2.9 2.9 0 1 1-2.9-2.9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.3 4.6c.3 2.1 1.7 3.6 4 3.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
};
SOCIAL_GLYPH.telegram = '<path fill="#fff" fill-rule="evenodd" d="M19.9 5.1 4.2 11.2c-.8.3-.8 1.1 0 1.4l3.9 1.2 1.5 4.6c.2.6.9.7 1.3.3l2.2-2 4 2.9c.5.4 1.2.1 1.3-.5l2.6-13c.1-.8-.4-1.3-1.1-1zM9.5 13.5l7.3-4.9-5.8 5.9-.3 2.5z"/>';
SOCIAL_GLYPH.website = '<g fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="7.6"/><path d="M4.4 12h15.2M12 4.4c2.2 2.1 3.3 4.6 3.3 7.6s-1.1 5.5-3.3 7.6c-2.2-2.1-3.3-4.6-3.3-7.6s1.1-5.5 3.3-7.6z"/></g>';
// A shop's own pages (it fills them in, all optional), in the order they are shown; the example is what the empty field shows.
const SHOP_SOCIAL = [["facebook", "facebook.com/myshop"], ["instagram", "instagram.com/myshop"], ["tiktok", "tiktok.com/@myshop"], ["youtube", "youtube.com/@myshop"], ["telegram", "t.me/myshop"], ["website", "myshop.com"]];
/** Round icons to the pages the shop filled in; nothing at all when it filled in none. */
function shopSocialHtml(links) {
  const shown = SHOP_SOCIAL.filter(([p]) => /^https?:\/\//.test((links || {})[p] || ""));
  if (!shown.length) return "";
  return `<nav class="shop-social" aria-label="${esc(t("mp.secSocial"))}">${shown.map(([p]) => `<a class="follow-icon" href="${esc(links[p])}" target="_blank" rel="noopener nofollow ugc" aria-label="${esc(t("shopSocial." + p))}" title="${esc(t("shopSocial." + p))}"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${SOCIAL_GLYPH[p]}</svg></a>`).join("")}</nav>`;
}
let APP_DOWNLOAD = false; // the owner switched the direct download of the Android app on (admin panel)
async function loadAppDownloadLink() {
  try {
    const res = await fetch(API_BASE + "/app-download");
    if (!res.ok) return;
    const data = await res.json();
    if (!!data.available !== APP_DOWNLOAD) { APP_DOWNLOAD = !!data.available; render(); }
  } catch (e) { /* the link simply stays hidden */ }
}
async function loadSocialLinks() {
  try {
    const res = await fetch(API_BASE + "/social-links");
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.links) && JSON.stringify(data.links) !== JSON.stringify(SOCIAL_LINKS)) { SOCIAL_LINKS = data.links; render(); }
  } catch (e) { /* the icons simply stay as they are */ }
}

/** The logo in the language of the screen: the Arabic lettering, or the English logo (wide) for every other language. kind: vertical | horizontal; tone: color | white | black. */
function logoSrc(kind, tone) {
  return LANG === "ar" ? `/brand/logo-full-${kind}-${tone}.png` : `/brand/logo-en-horizontal-${tone}.png`;
}

/** The essential pages (about, privacy, terms, returns, shipping): small links at the bottom of the main screens. */
function legalLinksHtml() {
  const L = [["about", "legal.about"], ["impressum", "legal.impressum"], ["privacy", "legal.privacy"], ["terms", "legal.terms"], ["refund", "legal.refund"], ["shipping", "legal.shipping"]];
  return '<nav class="legal-links" aria-label="legal"><a href="/services" target="_blank" rel="noopener">' + esc(t("services.overview")) + '</a>' + L.map(([p, k]) => '<a href="/' + p + '.html" target="_blank" rel="noopener">' + esc(t(k)) + '</a>').join("") + '</nav>';
}

/** Small round icons to our pages (the ones switched on in the admin panel), with the line that other pages with the name are not ours. */
function followUsHtml(withNote) {
  if (!SOCIAL_LINKS.length && !APP_DOWNLOAD) return "";
  const icons = SOCIAL_LINKS.map((l) => `<a class="follow-icon" href="${esc(l.url)}" target="_blank" rel="noopener" aria-label="${esc(SOCIAL_NAME[l.platform] || l.platform)}" title="${esc(SOCIAL_NAME[l.platform] || l.platform)}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${SOCIAL_GLYPH[l.platform] || ""}</svg></a>`).join("");
  return `<div class="follow-us">
    <span class="follow-label">${esc(t("follow.us"))}</span>
    <div class="follow-icons">${icons}</div>
    ${APP_DOWNLOAD ? `<a class="follow-apk" href="/download.html" target="_blank" rel="noopener">${esc(t("follow.download"))}</a>` : ""}
    ${withNote ? `<small>${esc(t("follow.official"))}</small>` : ""}
  </div>`;
}

/** A slim floating bar on the edge of the screen, always in sight: our pages, the Play page, and the direct download of the Android app. */
function socialDockHtml() {
  if (FAB_HIDDEN.includes(S.screen) || (!SOCIAL_LINKS.length && !APP_DOWNLOAD)) return "";
  const icon = (href, name, glyph) => `<a class="dock-icon" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${esc(name)}" title="${esc(name)}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${glyph}</svg></a>`;
  const apk = APP_DOWNLOAD ? icon("/download.html", t("follow.download"), '<path d="M12 4v10m0 0-4-4m4 4 4-4M5 19h14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>') : "";
  dockStartTimer(); // shown open for a few seconds when it first appears, then it folds to a small arrow
  const arrow = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // on the auto-responder page the bar stays open and never folds away
  return `<nav class="social-dock${S._dockOpen !== false || S.screen === "responder" ? " open" : ""}" id="social-dock" aria-label="${esc(t("follow.us"))}">
    <div class="dock-icons">${SOCIAL_LINKS.map((l) => icon(l.url, SOCIAL_NAME[l.platform] || l.platform, SOCIAL_GLYPH[l.platform] || "")).join("")}${apk}</div>
    <button class="dock-tab" onclick="dockToggle()" aria-label="${esc(t("follow.us"))}" title="${esc(t("follow.us"))}">${arrow}</button>
  </nav>`;
}

/** The bar of our pages stays open for 5 seconds, then folds to a small arrow; the arrow opens it again (again for 5 seconds). */
let _dockTimer = null;
function dockSet(open) {
  S._dockOpen = open;
  const el = document.getElementById("social-dock");
  if (el) el.classList.toggle("open", open || S.screen === "responder");
  clearTimeout(_dockTimer);
  if (open && S.screen !== "responder") _dockTimer = setTimeout(() => dockSet(false), 5000);
}
function dockToggle() { dockSet(!(S._dockOpen !== false)); }
function dockStartTimer() {
  if (S._dockStarted) return;
  S._dockStarted = true;
  S._dockOpen = true;
  _dockTimer = setTimeout(() => dockSet(false), 5000);
}

/**
 * The row of filters over the map scrolls by touch, but a mouse had no way to see the rest: it gets two arrows (shown only on the
 * side that has more), the wheel, and click-and-drag.
 */
function chipsMetrics(row) {
  const max = row.scrollWidth - row.clientWidth;
  const fromLeft = getComputedStyle(row).direction === "rtl" ? max + row.scrollLeft : row.scrollLeft; // RTL scrollLeft runs from 0 down to -max
  return { max, fromLeft };
}

function chipsArrows(row) {
  const wrap = row.parentElement;
  const m = chipsMetrics(row);
  wrap.querySelector(".chips-arrow.left").classList.toggle("show", m.fromLeft > 2);
  wrap.querySelector(".chips-arrow.right").classList.toggle("show", m.fromLeft < m.max - 2);
}

function chipsScroll(btn, dir) {
  const row = btn.parentElement.querySelector(".float-chips");
  row.scrollBy({ left: dir * Math.max(120, row.clientWidth * 0.7), behavior: "smooth" });
}

function wireChipRows(restoreAt) {
  document.querySelectorAll(".float-chips").forEach((row) => {
    if (restoreAt != null) row.scrollLeft = restoreAt;
    chipsArrows(row);
    row.addEventListener("scroll", () => chipsArrows(row), { passive: true });
    // the wheel moves the row sideways while the pointer is over it (and leaves the page alone when there is nothing to scroll)
    row.addEventListener("wheel", (e) => {
      if (chipsMetrics(row).max <= 2 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      row.scrollBy({ left: getComputedStyle(row).direction === "rtl" ? -e.deltaY : e.deltaY }); // scrolling down reads on, which is leftwards in Arabic
    }, { passive: false });
    // click and drag with a mouse (a finger already scrolls it); a drag does not count as a click on a chip
    let drag = null;
    row.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag = { x: e.clientX, at: row.scrollLeft, moved: false };
    });
    window.addEventListener("pointermove", (e) => {
      if (!drag || !document.body.contains(row)) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 5) drag.moved = true;
      if (drag.moved) row.scrollLeft = drag.at - dx;
    });
    window.addEventListener("pointerup", () => { if (drag && drag.moved) { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; row.addEventListener("click", stop, { capture: true, once: true }); } drag = null; });
  });
}

async function render() {
  const el = root();
  if (!el) return;
  el.classList.toggle("map-mode", S.screen === "home" && S.homeTab === "discover");
  el.dataset.screen = S.screen || "";
  document.body.classList.toggle("navigating", !!(S._route && S._route.phase === "navigating"));
  const active = document.activeElement;
  // the map search box keeps its own element through every redraw: a new one lost the caret (Arabic letters came out reversed), the undo history and the typing in progress
  const keepQ = active && (active.id === "disc-q" || active.id === "mr-name" || active.id === "loc-search-q") ? active : null;
  const caret = keepQ ? [keepQ.selectionStart, keepQ.selectionEnd] : null;
  const chipsAt = el.querySelector(".float-chips") ? el.querySelector(".float-chips").scrollLeft : null; // the row of filters stays where the person scrolled it
  // Owner decision 2026-12-21: no content before the city is chosen.
  el.innerHTML = S._cityGateRequired
    ? brandMarkHtml() + themeToggleHtml() + cityGateHtml()
    : brandMarkHtml() + themeToggleHtml() + renderScreen() + photoMenuHtml() + (S.screen === "home" && S.homeTab === "landing" ? "" : floatingButtonsHtml() + socialDockHtml()) + landmarkClaimHtml() + landmarkSimilarHtml() + adImageAddHtml() + cityGateHtml() + locBlockedHtml() + mainNavHtml();
  syncTabGlow();
  wireUpAfterRender();
  makeClickablesFocusable(el);
  wireChipRows(chipsAt);
  placeDiscPopup();
  trDom(el); // translate the rendered Arabic when another language is on
  if (keepQ) {
    const fresh = document.getElementById(keepQ.id);
    if (fresh && fresh !== keepQ) {
      if (keepQ.value !== fresh.value) keepQ.value = fresh.value; // a change made by the app (clear, a pick) wins over what is there
      keepQ.placeholder = fresh.placeholder;
      fresh.replaceWith(keepQ);
      keepQ.focus({ preventScroll: true });
      try { const n = keepQ.value.length; keepQ.setSelectionRange(Math.min(caret[0], n), Math.min(caret[1], n)); } catch (e) {}
    }
  }
  if (S.screen === "locationSearch") renderLocationSearchMap();
}

/** Cards and rows that open something on a click are not buttons in the page: give them a place in the Tab order and a role, so a keyboard or a screen reader reaches them too. */
function makeClickablesFocusable(box) {
  box.querySelectorAll("div[onclick], article[onclick], li[onclick], span[onclick]").forEach((e) => {
    if (e.hasAttribute("tabindex") || e.closest("button, a")) return;
    if (/shade|backdrop|overlay/.test(e.className)) return; // the dark layer behind a menu only closes it
    e.tabIndex = 0;
    if (!e.hasAttribute("role")) e.setAttribute("role", "button");
  });
}
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter" && ev.key !== " ") return;
  const e = ev.target;
  if (!e || !e.getAttribute || e.getAttribute("role") !== "button" || !e.hasAttribute("onclick") || /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) return;
  ev.preventDefault();
  e.click();
});

function statusBadge(status) {
  const map = {
    PENDING: ["warning", "بانتظار الموافقة"],
    APPROVED: ["success", "معتمد"],
    REJECTED: ["danger", "مرفوض"],
  };
  const [cls, label] = map[status] || ["neutral", status];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

const ORDER_STATUS_LABEL = {
  PENDING: "قيد الانتظار",
  CONFIRMED: "مؤكد",
  PREPARING: "قيد التحضير",
  SHIPPED: "تم الشحن",
  DELIVERED: "تم التسليم",
  CANCELLED: "ملغى",
};
const ORDER_STATUS_CLASS = {
  PENDING: "warning",
  CONFIRMED: "info",
  PREPARING: "warning",
  SHIPPED: "info",
  DELIVERED: "success",
  CANCELLED: "danger",
};
const ORDER_TRANSITIONS = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};
const ORDER_ACTION_LABEL = {
  CONFIRMED: "تأكيد الطلب",
  PREPARING: "بدء التحضير",
  SHIPPED: "تم الشحن",
  DELIVERED: "تم التسليم",
};

/** How an order is being paid and how far it is settled (section 54): only cash on delivery exists today. */
function payLineHtml(payment) {
  if (!payment) return "";
  const done = payment.status === "PAID_CASH" || payment.status === "PAID_ONLINE";
  const labels = { COD: "الدفع عند الاستلام", BANK_ALSHAM: "بنك الشام", SYRIATEL: "سيرياتل كاش", MTN: "MTN كاش", ONLINE: "دفع إلكتروني" };
  return `<p class="muted">💳 ${esc(payLabel(payment.method, labels[payment.method]))} · <b class="${done ? "ok" : ""}">${esc(t("pay." + payment.status))}</b></p>${payment.recipientAccount ? `<p class="muted">حوّل إلى ${esc(payment.recipientName || "")} · <span dir="ltr">${esc(payment.recipientAccount)}</span>${payLinkHtml(payment)}${payment.reference ? `<br>رقم العملية: ${esc(payment.reference)}` : ""}</p>` : ""}`;
}

/** Ways of paying a shop straight into its own account; Dalilacom never holds the money. */
const SELLER_TRANSFERS = ["BANK_ALSHAM", "SYRIATEL", "MTN", "IBAN", "PAYPAL", "CARD_LINK"];
const DIRECT_METHODS = ["IBAN", "PAYPAL", "CARD_LINK"];
const payLabel = (method, fallback) => (DIRECT_METHODS.includes(method) ? t("paym." + method) : fallback || PAYMENT_LABELS[method] || method);
function payLinkHtml(payment) {
  const link = payment.recipientAccount || "";
  const safe = link.startsWith("https://paypal.me/") || link.startsWith("https://buy.stripe.com/");
  return safe && payment.status === "PENDING" ? `<br><a class="btn small outline" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(t("paym.payNow"))}</a>` : "";
}

/** The shop's button once the order is on its way: the cash was handed over. */
function confirmCashButton(ord, small) {
  const p = ord.payment;
  if (!p || p.method !== "COD" || p.status !== "PENDING" || !["SHIPPED", "DELIVERED"].includes(ord.status)) return "";
  return `<button class="btn ${small ? "small " : ""}outline" style="${small ? "width:auto;" : ""}margin-top:8px" onclick="confirmCash('${ord.id}')">💵 ${esc(t("pay.confirmCash"))}</button>`;
}

async function confirmCash(id) {
  const { ok, data } = await api("POST", `/orders/${id}/payment/confirm-cash`);
  if (!ok) return toast(errMsg(data, "تعذّر التأكيد"));
  toast(t("pay.cashConfirmed"));
  S._mOrders = null; S._orderDetail = null;
  render();
}

function confirmTransferButton(ord) {
  const p = ord.payment;
  if (!(ord.customer || ord.user) || !p || !SELLER_TRANSFERS.includes(p.method) || p.status !== "PENDING" || !p.reference) return "";
  return `<button class="btn outline" style="margin-top:8px" onclick="confirmTransfer('${ord.id}')">تأكيد وصول التحويل</button>`;
}
async function confirmTransfer(id) {
  const { ok, data } = await api("POST", `/orders/${id}/payment/confirm-transfer`);
  if (!ok) return toast(errMsg(data, "تعذّر التأكيد"));
  toast("تم تأكيد وصول التحويل"); S._mOrders = null; S._orderDetail = null; render();
}
function transferReferenceForm(ord) {
  const p = ord.payment;
  if (!p || !SELLER_TRANSFERS.includes(p.method) || p.status !== "PENDING" || ord.customer) return "";
  if (p.reference) return `<p class="muted">رقم التحويل الذي أرسلته: ${esc(p.reference)}. بانتظار تأكيد صاحب المتجر.</p>`;
  return `<div class="field"><label>رقم العملية بعد التحويل</label><input id="transfer-reference" maxlength="100" placeholder="اكتب رقم العملية الظاهر في تطبيقك" /></div><button class="btn outline" onclick="submitTransfer('${ord.id}')">أرسلت التحويل</button>`;
}
async function submitTransfer(id) {
  const reference = qs("transfer-reference")?.value?.trim();
  if (!reference || reference.length < 3) return toast("أدخل رقم العملية أولًا");
  const { ok, data } = await api("POST", `/orders/${id}/payment/submit-transfer`, { reference });
  if (!ok) return toast(errMsg(data, "تعذّر حفظ رقم العملية"));
  await loadOrderDetail(id);
}

function orderBadge(status) {
  return `<span class="badge ${ORDER_STATUS_CLASS[status] || "neutral"}">${esc(ORDER_STATUS_LABEL[status] || status)}</span>`;
}

/* ---------------- icons ---------------- */

const ICON = {
  home: '<svg viewBox="0 0 24 24"><path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v9a1 1 0 0 0 1 1h4v-6h2v6h4a1 1 0 0 0 1-1v-9"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7a1 1 0 0 1 .7.3l7.8 7.8a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0l-7.8-7.8a1 1 0 0 1-.3-.7Z"/><circle cx="8" cy="8" r="1.3"/></svg>',
  card: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/></svg>',
  bot: '<svg viewBox="0 0 24 24"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 16.5h6"/><circle cx="12" cy="3.5" r="1"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="m3.5 6.5 5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5L3.5 20Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.6-3.6"/></svg>',
  bag: '<svg viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
  store: '<svg viewBox="0 0 24 24"><path d="M4 9 5.5 4h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M5.5 11.5V20h13v-8.5"/><path d="M10 20v-4.5h4V20"/></svg>',
  cart: '<svg viewBox="0 0 24 24"><circle cx="9" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/><path d="M3 4h2l2.2 11h10.4L20 8H6.2"/></svg>',
  orders: '<svg viewBox="0 0 24 24"><path d="M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2Z"/><path d="M8 9h8M8 13h8"/></svg>',
  users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.5-3.2 3-5 6-5s5.5 1.8 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.2c2.4.2 4 1.6 4.5 4.3"/></svg>',
  calculator: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8v3H8zM8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.3"/><path d="M5 20c1.3-3.6 4-5.4 7-5.4s5.7 1.8 7 5.4"/></svg>',
  scan: '<svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M20 8V5a1 1 0 0 0-1-1h-3M4 16v3a1 1 0 0 0 1 1h3M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M4 12h16" stroke-dasharray="2.5 2.5"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M3.5 7 12 3l8.5 4-8.5 4-8.5-4Z"/><path d="M3.5 7v10L12 21l8.5-4V7"/><path d="M12 11v10"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15Z"/><path d="M10 21h4"/></svg>',
};

/* ---------------- screen router ---------------- */

function renderScreen() {
  if (S.busy) return spinner();
  switch (S.screen) {
    case "login": return screenLogin();
    case "register": return screenRegister();
    case "home": return screenHomeShell();
    case "merchantDetail": return screenMerchantDetail();
    case "offerDetail": return screenOfferDetail();
    case "productDetail": return screenProductDetail();
    case "orderDetail": return screenOrderDetail();
    case "merchantRegister": return screenMerchantRegister();
    case "locationSearch": return screenLocationSearch();
    case "merchantMode": return screenMerchantModeShell();
    case "shippingMethods": return screenShipping();
    case "merchantBranches": return screenBranches();
    case "storePlans": return screenStorePlans();
    case "aiPlans": return screenAiPlans();
    case "productEdit": return screenProductEdit();
    case "affiliateMine": return screenAffiliateMine();
    case "marketing": return screenMarketing();
    case "discountHistory": return screenDiscountHistory();
    case "adminReview": return screenAdminReview();
    case "wallet": return screenWallet();
    case "responder": return screenResponder();
    case "favorites": return screenFavorites();
    case "marketplace": return screenMarketplace();
    case "marketplaceStore": return screenMarketplaceStore();
    case "accounting": return screenAccounting();
    case "allPlans": return screenAllPlans();
    case "planPay": return screenPlanPay();
    case "store": return screenStore();
    case "productWizard": return screenProductWizard();
    case "discounts": return screenDiscounts();
    case "discountForm": return screenDiscountForm();
    case "adBook": return screenAdBook();
    case "myAds": return screenMyAds();
    case "merchantHours": return screenMerchantHours();
    case "merchantProfile": return screenMerchantProfile();
    case "profileEdit": return screenProfileEdit();
    case "doctorCare": return screenDoctorCare();
    case "doctorAppointments": return screenDoctorAppointments();
    case "fitnessProfile": return screenFitnessProfile();
    case "fitnessPlans": return screenFitnessPlans();
    case "myFitnessPlans": return screenMyFitnessPlans();
    case "account": return screenAccount();
    case "forgot": return screenForgot();
    case "socialEmail": return screenSocialEmail();
    case "pricing": return screenPricing();
    default: return screenLogin();
  }
}

function spinner() {
  return `<div class="center-pad"><div class="spinner"></div></div>`;
}

function errorBanner() {
  return S.error ? `<div class="error-banner">${esc(S.error)}</div>` : "";
}

/* ================= AUTH ================= */

// Login/register are reachable by guests from the map, so they always offer a way back to it.
function backToMap() {
  S.homeTab = "discover";
  reset("home");
}

/* ---- Continue with Google / Facebook: the server runs the sign-in, this page only opens its link ---- */

function socialButtonsHtml() {
  if (!S._social) {
    S._social = { loaded: false, google: false, facebook: false };
    api("GET", "/auth/social/providers").then(({ ok, data }) => {
      S._social = { loaded: true, google: ok && data.google, facebook: ok && data.facebook };
      if (S._social.google || S._social.facebook) render();
    });
  }
  const p = S._social;
  const showFb = p.facebook || SOON.facebookLogin;
  if (!p.google && !showFb) return "";
  const ICONS = { google: `<svg class="social-ico" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.12 24.5c0 -1.56 -0.14 -3.06 -0.4 -4.5H24v8.51h11.84c-0.51 2.75 -2.06 5.08 -4.39 6.64v5.52h7.11c4.16 -3.83 6.56 -9.47 6.56 -16.17z"/><path fill="#34A853" d="M24 46c5.94 0 10.92 -1.97 14.56 -5.33l-7.11 -5.52c-1.97 1.32 -4.49 2.1 -7.45 2.1 -5.73 0 -10.58 -3.87 -12.31 -9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s0.25 -2.86 0.69 -4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24c0 3.55 0.85 6.91 2.34 9.88l7.35 -5.7z"/><path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31 -6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73 -5.2 6.58 -9.07 12.31 -9.07z"/></svg>`, facebook: `<svg class="social-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"/><path fill="#1877F2" d="M24 12.073c0 -6.627 -5.373 -12 -12 -12s-12 5.373 -12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0 -3.007 1.792 -4.669 4.533 -4.669 1.312 0 2.686 0.235 2.686 0.235v2.953H15.83c-1.491 0 -1.956 0.925 -1.956 1.874v2.25h3.328l-0.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>` };
  const link = (provider, key) => `<a class="btn outline social-btn" href="/auth/social/${provider}/start?platform=web&lang=${encodeURIComponent(LANG)}">${ICONS[provider]}<span>${esc(t(key))}</span></a>`;
  const fbSoon = `<button type="button" class="btn outline social-btn soon" onclick="toast(t('soon.facebook'))">${ICONS.facebook}<span>${esc(t("social.facebook"))}</span></button>`;
  const fb = SOON.facebookLogin ? fbSoon : p.facebook ? link("facebook", "social.facebook") : "";
  return `<div class="social-or">${esc(t("social.or"))}</div>${p.google ? link("google", "social.google") : ""}${fb}`;
}

/** Back from the provider: a one-time ticket becomes a session, or the reason it did not work is shown on the login screen. */
async function bootSocialReturn() {
  const q = new URLSearchParams(location.search);
  const ticket = q.get("ticket");
  const failure = q.get("social_error");
  const pending = q.get("social_pending");
  if (!ticket && !failure && !pending) return false;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  try { S._afterLogin = JSON.parse(sessionStorage.getItem("dlk_after_login")) || null; } catch (e) {}
  if (pending) {
    // Facebook shared no email: ask for one instead of turning the person away
    S.stack = [];
    S.screen = "socialEmail";
    S.params = { pending, name: q.get("name") || "" };
    S.error = null;
    render();
    return true;
  }
  if (ticket) {
    const { ok, data } = await api("POST", "/auth/social/exchange", { ticket });
    if (ok) {
      setToken(data.token, data.user.role);
      if (!resumeAfterAuthentication()) reset("home");
      return true;
    }
  }
  S.stack = [];
  S.screen = "login";
  S.params = {};
  S.error = t("social.error." + failure) !== "social.error." + failure ? t("social.error." + failure) : t("social.failed");
  render();
  return true;
}

function screenSocialEmail() {
  return `
    ${authLogoHtml()}
    <h1 class="screen-title">أكمل تسجيلك</h1>
    <p class="screen-sub">${S.params.name ? esc(S.params.name) + "، " : ""}لم يشاركنا فيسبوك بريدك الإلكتروني. اكتب بريدك وسنرسل لك رابطًا لتأكيده.</p>
    <div class="field"><label>البريد الإلكتروني</label><input id="se-email" placeholder="name@example.com" type="email" dir="ltr" autocomplete="email" /></div>
    ${errorBanner()}
    <button class="btn" onclick="doSocialEmail()">إنشاء الحساب</button>
    <div class="auth-switch"><button class="link-btn" onclick="reset('login')">رجوع</button></div>
  `;
}

async function doSocialEmail() {
  const email = qs("se-email").value.trim();
  if (!email) { S.error = "اكتب بريدك الإلكتروني"; return render(); }
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/auth/social/complete", { pending: S.params.pending, email });
  S.busy = false;
  if (ok) { setToken(data.token, data.user.role); if (!resumeAfterAuthentication()) reset("home"); return; }
  const code = data && data.error && data.error.code;
  S.error = code === "EMAIL_IN_USE" ? "هذا البريد الإلكتروني مسجّل لدينا. سجّل الدخول بكلمة السر أولًا، أو استخدم بريدًا آخر." : code === "BAD_STATE" ? "انتهت صلاحية الدخول. ابدأ من جديد." : errMsg(data, "تعذّر إنشاء الحساب");
  render();
}

function screenForgot() {
  const done = S.params.sent;
  return `
    ${backRow()}
    ${authLogoHtml()}
    <h1 class="screen-title">نسيت كلمة السر</h1>
    <p class="screen-sub">اكتب البريد الإلكتروني لحسابك وسنرسل لك رابطًا لتعيين كلمة سر جديدة.</p>
    ${done ? `<div class="card">${esc(done)}</div>` : `
      <div class="field"><label>البريد الإلكتروني</label><input id="f-email" placeholder="name@example.com" type="email" dir="ltr" autocomplete="email" value="${esc(S.params.email || "")}" /></div>
      ${errorBanner()}
      <button class="btn" onclick="doForgot()">أرسل الرابط</button>`}
  `;
}

async function doForgot() {
  const email = qs("f-email").value.trim();
  S.params.email = email;
  if (!email) { S.error = "اكتب بريدك الإلكتروني"; return render(); }
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/auth/forgot-password", { email });
  S.busy = false;
  if (ok) S.params.sent = data.message || "إذا كان البريد مسجّلًا فسيصلك رابط خلال دقائق.";
  else S.error = errMsg(data, "تعذّر الإرسال");
  render();
}

/** What a person gets from an account: only things that exist today (section 17: nothing promised that is not built). */
function authFeaturesHtml() {
  const rows = [["💳", 1], ["🏷️", 2], ["🛍️", 3], ["📍", 4]];
  return `<div class="auth-feats"><h2>${esc(t("auth.feat.title"))}</h2>${rows.map(([ic, n]) => `<div class="auth-feat"><span class="ic">${ic}</span><div><b>${esc(t("auth.feat." + n + ".t"))}</b><small>${esc(t("auth.feat." + n + ".s"))}</small></div></div>`).join("")}</div>`;
}

function screenLogin() {
  const draft = S.params.draft || {};
  return `
    <button class="back-btn" onclick="backToMap()">‹ رجوع للخريطة</button>
    ${authLogoHtml()}
    <h1 class="screen-title">تسجيل الدخول</h1>
    <p class="screen-sub">أهلًا بك في دليلكم — أدخل بياناتك</p>
    <div class="field"><label>البريد الإلكتروني</label><input id="f-email" type="email" placeholder="name@example.com" value="${esc(draft.email || "")}" /></div>
    <div class="field"><label>كلمة السر</label><input id="f-password" type="password" placeholder="••••••••" value="${esc(draft.password || "")}" /></div>
    <div class="auth-forgot"><button class="link-btn" onclick="go('forgot')">نسيت كلمة السر؟</button></div>
    ${errorBanner()}
    <button class="btn" onclick="doLogin()">دخول</button>
    ${socialButtonsHtml()}
    <p class="auth-switch">ليس لديك حساب؟ <button class="link-btn" onclick="reset('register')">سجّل حسابًا جديدًا</button></p>
    ${authFeaturesHtml()}
    ${followUsHtml(true)}
    ${legalLinksHtml()}
  `;
}

async function doLogin() {
  const email = qs("f-email").value.trim();
  const password = qs("f-password").value;
  S.params.draft = { email, password };
  if (!email) { S.error = "اكتب البريد الإلكتروني"; return render(); }
  if (!password) { S.error = "اكتب كلمة السر"; return render(); }
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/auth/login", { email, password });
  S.busy = false;
  if (ok) {
    setToken(data.token, data.user.role);
    if (!resumeAfterAuthentication()) reset("home");
  } else {
    S.error = "البريد الإلكتروني أو كلمة السر غير صحيحين، تأكد وجرّب من جديد";
    render();
  }
}

/** The full logo on the sign-in pages: the dark-lettered one on light themes, the white-lettered one on the dark theme (CSS picks). */
function authLogoHtml() {
  return langChipsHtml() + `<img class="auth-logo on-light" src="${logoSrc("vertical", "color")}" alt="DALILACOM" /><img class="auth-logo on-dark" src="${logoSrc("vertical", "white")}" alt="" aria-hidden="true" />`;
}


/** The shop-owner section of sign-up (design phase 4): free first, the free store, the AI photo
    reading, and the three steps — only what exists today, no paid price before it is approved. */
function ownerRegisterHtml() {
  const steps = [1, 2, 3].map((n) => `<li><span>${n}</span><div><b>${esc(t("reg.owner.step" + n + "t"))}</b><small>${esc(t("reg.owner.step" + n + "s"))}</small></div></li>`).join("");
  return `<section class="owner-reg">
    <span class="owner-reg-free">${esc(t("reg.owner.free"))}</span>
    <h2>${esc(t("reg.owner.title"))}</h2>
    <p>${esc(t("reg.owner.sub"))}</p>
    <div class="owner-reg-tiles">
      <div><b>🛍️ ${esc(t("reg.owner.storeT"))}</b><small>${esc(t("reg.owner.storeS"))}</small></div>
      <div><b>📸 ${esc(t("reg.owner.aiT"))}</b><small>${esc(t("reg.owner.aiS"))}</small></div>
    </div>
    <ol class="owner-reg-steps">${steps}</ol>
  </section>`;
}

function screenRegister() {
  const intent = S.params.intent || "CUSTOMER";
  const draft = S.params.draft || {};
  if (!S._regGeo) { S._regGeo = { countries: [], regions: [], cities: [], loading: true }; loadRegGeo(); }
  const g = S._regGeo;
  const countryOpts = g.countries.map((c) => `<option value="${esc(c.isoCode2)}" ${draft.country === c.isoCode2 ? "selected" : ""}>${esc(geoName(c))}</option>`).join("");
  const regionOpts = g.regions.map((c) => `<option value="${esc(c.id)}" ${draft.region === c.id ? "selected" : ""}>${esc(geoName(c))}</option>`).join("");
  const cityOpts = g.cities.map((c) => `<option value="${esc(c.id)}" ${draft.city === c.id ? "selected" : ""}>${esc(geoName(c))}</option>`).join("");
  const cityHint = g.regions.length && !draft.region ? "— اختر المحافظة أولًا —" : g.cities.length ? "— اختر المدينة —" : "— اختر الدولة أولًا —";
  return `
    <button class="back-btn" onclick="backToMap()">‹ رجوع للخريطة</button>
    <h1 class="screen-title">${esc(t("reg.titleFree"))}</h1>
    <p class="screen-sub">${esc(t("reg.who"))}</p>
    <div class="intent-cards">
      <button class="intent-card ${intent === "MERCHANT" ? "on" : ""}" onclick="setRegisterIntent('MERCHANT')">
        <span class="ic">🏪</span><div><b>${esc(t("reg.bizTitle"))}</b><small>${esc(t("reg.bizSub"))}</small></div></button>
      <button class="intent-card ${intent === "CUSTOMER" ? "on" : ""}" onclick="setRegisterIntent('CUSTOMER')">
        <span class="ic">👤</span><div><b>${esc(t("reg.userTitle"))}</b><small>${esc(t("reg.userSub"))}</small></div></button>
    </div>
    ${intent === "MERCHANT" ? ownerRegisterHtml() : ""}
    <div class="field"><label>الاسم الكامل</label><input id="f-name" placeholder="مثال: أحمد محمد" value="${esc(draft.name || "")}" /></div>
    <div class="field"><label>البريد الإلكتروني</label><input id="f-email" type="email" placeholder="name@example.com" value="${esc(draft.email || "")}" /></div>
    <div class="field"><label>كلمة السر (8 أحرف على الأقل)</label><input id="f-password" type="password" placeholder="••••••••" value="${esc(draft.password || "")}" /></div>
    <div class="field"><label>الدولة</label><select id="f-country" onchange="regPickCountry()"><option value="">— اختر الدولة —</option>${countryOpts}</select></div>
    ${g.regions.length ? `<div class="field"><label>المحافظة</label><select id="f-region" onchange="regPickRegion()"><option value="">— اختر المحافظة —</option>${regionOpts}</select></div>` : ""}
    <div class="field"><label>المدينة</label><select id="f-city" ${g.cities.length ? "" : "disabled"}><option value="">${cityHint}</option>${cityOpts}</select></div>
    <div class="field"><label>${esc(t("ref.codeOptional"))}</label><input id="f-ref" placeholder="مثال: AB12CD" dir="ltr" autocapitalize="characters" value="${esc(draft.ref !== undefined ? draft.ref : storedJoin())}" /></div>
    ${errorBanner()}
    <label class="check-row"><input type="checkbox" id="f-terms" ${draft.terms ? "checked" : ""} /> <span>${esc(t("reg.acceptTerms"))}</span></label>
    <button class="btn" onclick="doRegister()">إنشاء الحساب</button>
    ${socialButtonsHtml()}
    <p class="auth-switch">هل لديك حساب أصلًا؟ <button class="link-btn" onclick="reset('login')">سجّل الدخول</button></p>
    ${authFeaturesHtml()}
    ${followUsHtml(true)}
    ${legalLinksHtml()}
  `;
}

function snapshotRegisterDraft() {
  S.params.draft = {
    name: qs("f-name") ? qs("f-name").value : (S.params.draft || {}).name,
    email: qs("f-email") ? qs("f-email").value : (S.params.draft || {}).email,
    password: qs("f-password") ? qs("f-password").value : (S.params.draft || {}).password,
    country: qs("f-country") ? qs("f-country").value : (S.params.draft || {}).country,
    region: qs("f-region") ? qs("f-region").value : (S.params.draft || {}).region,
    city: qs("f-city") ? qs("f-city").value : (S.params.draft || {}).city,
    ref: qs("f-ref") ? qs("f-ref").value : (S.params.draft || {}).ref,
    terms: qs("f-terms") ? qs("f-terms").checked : (S.params.draft || {}).terms,
  };
}

/** Syria opens pre-chosen with Aleppo (design phase 4) — a default the person can change, never a lock. */
async function regPreselectAleppo() {
  const g = S._regGeo;
  const draft = S.params.draft || (S.params.draft = {});
  if (draft.country !== "SY" || draft.region || draft.city) return;
  const isAleppo = (u) => /حلب|aleppo/i.test([u.nameArabic, u.nameEnglish, u.name].filter(Boolean).join(" "));
  const region = g.regions.find(isAleppo);
  if (region) {
    draft.region = region.id;
    await loadRegCities(region.id);
    const city = g.cities.find(isAleppo);
    if (city) draft.city = city.id;
  } else {
    const city = g.cities.find(isAleppo); // no governorate level for this list: the city stands alone
    if (city) draft.city = city.id;
  }
}

/** The lists on the sign-up page: country, then its governorates, then the cities of the chosen governorate (Syria/Aleppo pre-chosen when they are there). */
async function loadRegGeo() {
  const { ok, data } = await api("GET", "/geo/countries");
  const g = S._regGeo;
  g.loading = false;
  g.countries = ok ? data : [];
  if (S.screen === "register") snapshotRegisterDraft(); // keep what the person already typed while the lists were loading
  const draft = S.params.draft || (S.params.draft = {});
  if (!draft.country) { const sy = g.countries.find((c) => c.isoCode2 === "SY"); if (sy) draft.country = "SY"; }
  await loadRegRegions(draft.country);
  await regPreselectAleppo();
  render();
}

async function loadRegRegions(isoCode) {
  const g = S._regGeo;
  g.regions = [];
  g.cities = [];
  const country = g.countries.find((c) => c.isoCode2 === isoCode);
  if (!country) return;
  const regions = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "REGION" }));
  if (regions.ok && regions.data.length) { g.regions = regions.data; return; }
  // a country with no governorates in our list: its cities come straight under it
  const cities = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "CITY" }));
  if (cities.ok) g.cities = cities.data;
}

async function loadRegCities(regionId) {
  const g = S._regGeo;
  g.cities = [];
  if (!regionId) return;
  const { ok, data } = await api("GET", "/geo/units?" + new URLSearchParams({ parentId: regionId, level: "CITY" }));
  if (ok) g.cities = data;
}

async function regPickCountry() {
  snapshotRegisterDraft();
  S.params.draft.region = "";
  S.params.draft.city = "";
  await loadRegRegions(S.params.draft.country);
  await regPreselectAleppo();
  render();
}

async function regPickRegion() {
  snapshotRegisterDraft();
  S.params.draft.city = "";
  await loadRegCities(S.params.draft.region);
  render();
}

function setRegisterIntent(intent) {
  snapshotRegisterDraft();
  S.params.intent = intent;
  render();
}

async function doRegister() {
  snapshotRegisterDraft();
  const fullName = qs("f-name").value.trim();
  const email = qs("f-email").value.trim();
  const password = qs("f-password").value;
  if (!fullName) { S.error = "اكتب اسمك"; return render(); }
  if (!email) { S.error = "اكتب البريد الإلكتروني"; return render(); }
  if (password.length < 8) { S.error = "يجب أن تكون كلمة السر 8 أحرف أو أكثر"; return render(); }
  if (!qs("f-terms").checked) { S.error = t("reg.mustAccept"); return render(); }
  S.busy = true; S.error = null; render();
  const body = { email, password, fullName, acceptTerms: true };
  const d = S.params.draft || {};
  if (d.country) body.countryCode = d.country;
  if (d.city) body.cityId = d.city;
  if (d.ref && d.ref.trim()) body.referralCode = d.ref.trim();
  const { ok, data } = await api("POST", "/auth/register", body);
  S.busy = false;
  if (ok) {
    forgetJoin();
    setToken(data.token, data.user.role);
    if (resumeAfterAuthentication()) return;
    const wantsMerchant = S.params.intent === "MERCHANT";
    reset("home");
    if (wantsMerchant) go("merchantRegister");
  } else {
    S.error = errMsg(data, "تعذّر إنشاء الحساب");
    render();
  }
}

/** "Download my data" (GDPR right of access): the server's JSON saved as a file. */
async function downloadMyData() {
  let res;
  try { res = await fetch(API_BASE + "/profile/export", { headers: { Authorization: "Bearer " + S.token, "Accept-Language": LANG } }); } catch (e) { return toast(t("profile.exportFailed")); }
  if (!res.ok) return toast(t("profile.exportFailed"));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = "dalilacom-my-data.json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function deleteMyAccount() {
  if (!confirm(t("profile.deleteConfirm"))) return;
  const password = prompt(t("profile.deletePassword"));
  if (password === null) return;
  const { ok, data } = await api("DELETE", "/profile/me", { confirm: true, password: password || undefined });
  if (!ok) return toast(errMsg(data, t("profile.deleteFailed")));
  clearToken();
  S.homeTab = "discover";
  reset("home");
  toast(t("profile.deleted"));
}

function doLogout() {
  api("POST", "/auth/logout");
  clearToken();
  S._mstat = null; S._ship = null; S._shipPick = {};
  S.homeTab = "discover";
  reset("home");
}


/* ---- the main landing story: one giant hero transforming through numbered chapters ---- */

function landingRegister() { armCityGate(() => go("register")); }
function landingBrowse() { navTab("discover"); }

function landingPhotos() {
  document.querySelectorAll("img[data-b64]:not([src])").forEach((im) => {
    fetch(im.dataset.b64).then(r => r.text()).then(txt => { im.src = "data:image/jpeg;base64," + txt.trim(); }).catch(() => {});
  });
}
function landingReveal() {
  landingPhotos();
  const els = document.querySelectorAll(".lp-section:not(.in)");
  if (!("IntersectionObserver" in window)) { els.forEach(e => e.classList.add("in")); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
  }, { threshold: 0.18 });
  els.forEach(e => io.observe(e));
}

/* Real photographic scenes, vertical scroll: photo, explanation right underneath.
   No tapping to reveal (owner, 2026-12-21). */
function screenLanding() {
  const sections = [
    { img: "img/landing_store.b64.txt", title: t("landing.c1t"), tint: "#2a1508",
      body: t("landing.d1") },
    { img: "img/landing_accounting.b64.txt", title: t("landing.c2t"), tint: "#0c2018",
      body: t("landing.d2") },
    { img: "img/landing_chat.b64.txt", title: t("landing.c3t"), tint: "#1d1230",
      body: t("landing.d3") },
    { img: "img/landing_city.b64.txt", title: t("landing.c4t"), tint: "#0d1830",
      body: t("landing.d4") },
  ];
  setTimeout(landingReveal, 30);
  return `
  <section class="lp">
    <div class="lp-hero">
      <img class="lp-hero-img" data-b64="img/landing_store.b64.txt" alt="" />
      <div class="lp-hero-shade"></div>
      <div class="lp-hero-in">
        <div class="lp-top"><img class="lp-logo" src="${logoSrc("horizontal", "white")}" alt="DALILACOM" />
        <button class="lp-theme" onclick="toggleTheme()" aria-label="${esc(t("theme.toggle"))}">${currentTheme() === "dark" ? esc(t("theme.light")) : esc(t("theme.dark"))}</button></div>
        <div class="lp-spacer"></div>
        <div class="lp-kicker">${esc(t("landing.kicker"))}</div>
        <h1 class="lp-title">${esc(t("landing.title"))}</h1>
        <p class="lp-sub">${esc(t("landing.sub"))}</p>
      </div>
    </div>
    ${sections.map((x, i) => `
    <div class="lp-section" style="background:linear-gradient(180deg, ${x.tint}, #140d08)">
      <div class="lp-num">0${i + 1}</div>
      <img class="lp-photo" data-b64="${x.img}" alt="${esc(x.title)}" loading="lazy" />
      <h2 class="lp-h">${esc(x.title)}</h2>
      <p class="lp-body">${esc(x.body)}</p>
    </div>`).join("")}
    <div class="lp-end">
      <p class="lp-body">${esc(t("landing.d0"))}</p>
      <button class="landing-btn primary" onclick="landingRegister()">${esc(t("landing.register"))}</button>
      <button class="landing-btn ghost" onclick="landingBrowse()">${esc(t("landing.browse"))}</button>
      <div class="landing-free">${esc(t("landing.free"))}</div>
    </div>
  </section>`;
}

/* ================= HOME SHELL ================= */

const LANDING_VISIBLE = false; // landing code stays dormant, returns later as a sub-section (owner, 2026-12-21)
const HOME_TABS = [
  ...(LANDING_VISIBLE ? [{ id: "landing", label: "tab.home", icon: "home" }] : []),
  { id: "store", label: "tab.store", icon: "store" },
  { id: "discover", label: "tab.map", icon: "map" },
  { id: "deals", label: "tab.deals", icon: "tag" },
  { id: "responder", label: "tab.responder", icon: "bot", hero: true },
  { id: "hr", label: "tab.hr", icon: "users" },
  { id: "accounting", label: "tab.accounting", icon: "calculator" },
  { id: "profile", label: "tab.account", icon: "user" },
];

function screenHomeShell() {
  const needsAccount = ["card", "cart", "orders", "profile"].includes(S.homeTab) && !S.token;
  const body = needsAccount ? guestPrompt(S.homeTab) : {
    landing: screenLanding,
    store: screenStore,
    hr: screenHr,
    card: tabCard,
    deals: tabDeals,
    discover: tabDiscover,
    cart: tabCart,
    orders: tabOrders,
    accounting: screenAccounting,
    profile: tabProfile,
  }[S.homeTab]();
  return `
    <div>${body}</div>
  `;
}

/** The main bar (Store, Map, Deals, Responder, HR, Accounting, Account): drawn by render() on EVERY screen, in every language, so it never disappears. The shop's own dashboard has its own bar in the same place. */
function mainNavActiveTab() {
  if (S.screen === "home") return ["cart", "orders"].includes(S.homeTab) ? "profile" : S.homeTab;
  if (S.screen === "responder") return "responder";
  if (S.screen === "accounting") return "accounting";
  if (S.screen === "offerDetail") return "deals";
  if (["store", "marketplace", "marketplaceStore", "productDetail", "merchantDetail"].includes(S.screen)) return "store";
  if (["account", "profileEdit", "wallet", "favorites", "orderDetail", "allPlans"].includes(S.screen)) return "profile";
  return "";
}
function mainNavHtml() {
  if (S.screen === "merchantMode") return "";
  const on = mainNavActiveTab();
  return `<div class="tabbar" id="home-tabbar">
      ${HOME_TABS.map((tab) => `
        <button class="${on === tab.id ? "active" : ""} ${tab.hero ? "hero" : ""}" onclick="navTab('${tab.id}')">
          ${ICON[tab.icon]}<span>${esc(t(tab.label))}</span>
        </button>`).join("")}
    </div>`;
}
/* The lit line of the bottom bar (the side rail on a wide screen): it rises like a hill around the open page's icon and travels to
   the next one. The same bar as in the Android app (GlassTabBar.kt). The bar is drawn anew with every render, so the place is kept here. */
const TAB_GLOW = { key: "", at: 0, up: 0, half: 36, frame: 0 };
function drawTabGlow() {
  const bar = document.querySelector(".tabbar");
  if (!bar) return;
  let svg = bar.querySelector(":scope > .tab-glow");
  if (!svg) {
    bar.insertAdjacentHTML("afterbegin", `<svg class="tab-glow" aria-hidden="true"><path class="tg-hill"/><path class="tg-soft"/><path class="tg-line"/></svg>`);
    svg = bar.firstElementChild;
  }
  const W = bar.clientWidth, H = bar.clientHeight, rail = H > W;
  const length = rail ? H : W, r = rail ? 0 : 26, half = TAB_GLOW.half;
  const top = 1 + ((rail ? W : H) - 5) * TAB_GLOW.up; // how far the hill reaches into the bar
  const rtl = getComputedStyle(bar).direction === "rtl";
  // u runs along the bar, v from its lit edge inwards: the lower edge of the bar, or the rail's edge beside the page
  const P = (u, v) => (rail ? [rtl ? v : W - v, u] : [u, H - v]).map((n) => n.toFixed(1)).join(" ");
  const c = TAB_GLOW.at, a = c - half, b = c + half;
  const hill = `C${P(c - half * 0.5, 1)} ${P(c - half * 0.8, top)} ${P(c, top)}C${P(c + half * 0.8, top)} ${P(c + half * 0.5, 1)} ${P(b, 1)}`;
  const line = (a > r ? `M${P(r * 0.29, 1 + r * 0.29)}Q${P(r * 0.55, 1)} ${P(r, 1)}L${P(a, 1)}` : `M${P(a, 1)}`) + hill
    + (b < length - r ? `L${P(length - r, 1)}Q${P(length - r * 0.55, 1)} ${P(length - r * 0.29, 1 + r * 0.29)}` : "");
  svg.children[0].setAttribute("d", `M${P(a, 1)}${hill}Z`);
  svg.children[1].setAttribute("d", line);
  svg.children[2].setAttribute("d", line);
}
function syncTabGlow() {
  const bar = document.querySelector(".tabbar");
  if (!bar) { TAB_GLOW.key = ""; return; }
  const rail = bar.clientHeight > bar.clientWidth;
  const on = bar.querySelector("button.active");
  const at = !on ? TAB_GLOW.at : rail ? on.offsetTop + on.offsetHeight / 2 : on.offsetLeft + on.offsetWidth / 2;
  const up = on ? 1 : 0;
  // a wide name gets a wider hill, so the line runs around the word and not across it
  const half = !on ? TAB_GLOW.half : rail ? 46 : Math.max(34, on.querySelector("span").offsetWidth * 0.75 + 5);
  const key = `${bar.id}|${rail}|${bar.clientWidth}|${document.documentElement.dir}`; // another bar, or another size: no journey from the old place
  const from = { at: TAB_GLOW.up ? TAB_GLOW.at : at, up: TAB_GLOW.up, half: TAB_GLOW.half };
  cancelAnimationFrame(TAB_GLOW.frame);
  if (TAB_GLOW.key !== key || matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden || (Math.abs(from.at - at) < 1 && from.up === up)) {
    Object.assign(TAB_GLOW, { key, at, up, half });
    drawTabGlow();
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, Math.max(0, (now - start) / 420));
    const e = 1 + 1.8 * Math.pow(t - 1, 3) + 0.8 * Math.pow(t - 1, 2); // quick, with a small overshoot at the end
    TAB_GLOW.at = from.at + (at - from.at) * e;
    TAB_GLOW.up = from.up + (up - from.up) * Math.min(1, t * 1.6);
    TAB_GLOW.half = from.half + (half - from.half) * t;
    drawTabGlow();
    if (t < 1) TAB_GLOW.frame = requestAnimationFrame(step);
  };
  Object.assign(TAB_GLOW, from);
  drawTabGlow();
  TAB_GLOW.frame = requestAnimationFrame(step);
}
window.addEventListener("resize", syncTabGlow);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => syncTabGlow());

/** A tap on the main bar from any screen: go back to the home shell on that tab. */
function navTab(id) {
  if (S.screen === "responder" && id === "responder") return;
  if (S.screen !== "home") {
    stopQrLoop();
    S.stack = [];
    S.screen = "home";
    S.params = {};
    S.error = null;
  }
  setHomeTab(id);
}

/* ---- Card tab ---- */

function tabCard() {
  if (!S._card) S._card = { loading: true };
  loadCardIfNeeded();
  const c = S._card;
  if (c.loading) return spinner();
  if (!c.memberNumber) {
    const group = ((c.catalog && c.catalog.services) || []).find((g) => g.service === "MEMBERSHIP");
    return `
      <h1 class="screen-title">بطاقتي</h1>
      ${serviceIntroHtml(group ? group.plans : [], c.catalog ? c.catalog.creditName : "", "card", "subscribePlan")}
      ${errorBanner()}
    `;
  }
  const left = c.endDate ? Math.ceil((new Date(c.endDate).getTime() - Date.now()) / 86400000) : null;
  const renewBtn = `<button class="btn small" onclick="openRenew()">${esc(t("card.renew"))}</button>`;
  const statusCard = c.status === "EXPIRED"
    ? `<div class="card"><strong>${esc(t("card.expired"))}</strong><div style="height:8px"></div>${renewBtn}</div>`
    : left !== null && (c.isTrial || left <= 7)
      ? `<div class="card"><strong>${esc(t(c.isTrial ? "card.trialLeft" : "card.endsSoon", { n: Math.max(left, 0) }))}</strong>${left <= 7 ? `<div style="height:8px"></div>${renewBtn}` : ""}</div>`
      : "";
  return `
    <button class="btn small outline" style="width:auto;margin-bottom:8px" onclick="setHomeTab('deals')">‹ ${esc(t("deals.back"))}</button>
    <h1 class="screen-title">بطاقتي</h1>
    ${statusCard}
    <div class="member-card">
      <div class="label">DALILACOM MEMBER</div>
      <div class="label" style="margin-top:10px">Member ID</div>
      <div class="member-number">${esc(c.memberNumber)}</div>
      <div class="label">Valid Until</div>
      <div style="font-size:13px;margin-top:2px">${esc((c.validUntil || "").slice(0, 10))}</div>
    </div>
    <div class="qr-wrap"><div id="qr-canvas"></div></div>
    <div class="otp-code">${fullCodeText(c.memberNumber, c.code)}</div>
    <div class="countdown">يتجدد خلال ${c.secondsRemaining ?? 0} ثانية</div>
    ${errorBanner()}
  `;
}

async function loadCardIfNeeded() {
  if (S._cardLoaded === S.homeTab && S._card && !S._card.forceReload) return;
  S._cardLoaded = S.homeTab;
  S._card = { loading: true };
  const me = await api("GET", "/membership/me");
  if (!me.ok) {
    const catalog = await api("GET", "/plans/catalog");
    S._card = { loading: false, catalog: catalog.ok ? catalog.data : null };
    render();
    return;
  }
  S._card = { loading: false, memberNumber: me.data.memberNumber, validUntil: me.data.endDate, endDate: me.data.endDate, status: me.data.status, isTrial: !!me.data.isTrial };
  render();
  startQrLoop();
}

async function subscribePlan(planId) {
  if (!S.token) return go("login");
  if (await isPaidPlan(planId)) return openPlanPay(planId);
  S.busy = true; render();
  const { ok, data } = await api("POST", "/membership/subscribe", { planId });
  S.busy = false;
  if (ok) {
    S._card = { loading: true };
    S._cardLoaded = null;
    render();
    loadCardIfNeeded();
  } else {
    S.error = errMsg(data, "تعذّر الاشتراك في العضوية");
    render();
  }
}

async function startQrLoop() {
  stopQrLoop();
  async function tick() {
    const { ok, data } = await api("GET", "/qr/mine");
    if (!ok) return;
    S._card.code = data.code;
    S._card.secondsRemaining = data.expiresInSeconds;
    renderQrOnly();
    let remaining = data.expiresInSeconds;
    S.qrTick = setInterval(() => {
      remaining -= 1;
      S._card.secondsRemaining = remaining;
      const el = document.querySelector(".countdown");
      if (el) el.textContent = tr(`يتجدد خلال ${remaining} ثانية`);
      if (remaining <= 0) clearInterval(S.qrTick);
    }, 1000);
    S.qrTimer = setTimeout(tick, data.expiresInSeconds * 1000);
  }
  tick();
}

/** The code a cashier can type in one field: the member number's digits, then the 6-digit code that changes every 45 seconds ("5276 4426 0196 3873"). */
function fullCodeText(memberNumber, code) {
  const digits = String(memberNumber || "").replace(/\D/g, "") + String(code || "");
  return digits ? digits.replace(/(.{4})/g, "$1 ").trim() : "------";
}

/** The other way round: whatever the cashier typed (with spaces, dashes or the DLK- prefix) becomes the member number and the code. */
function parseFullCode(text) {
  const digits = latinDigits(String(text || "")).replace(/\D/g, "");
  if (digits.length < 7) return null;
  return { memberNumber: "DLK-" + digits.slice(0, -6), code: digits.slice(-6) };
}

function renderQrOnly() {
  const codeEl = document.querySelector(".otp-code");
  if (codeEl) codeEl.textContent = fullCodeText(S._card.memberNumber, S._card.code);
  const qrEl = qs("qr-canvas");
  if (qrEl && window.QRCode) {
    qrEl.innerHTML = "";
    new QRCode(qrEl, { text: `${S._card.memberNumber}:${S._card.code}`, width: 160, height: 160, colorDark: "#1c1413", colorLight: "#ffffff" });
  }
}

/* ---- Discover tab (map-first, usable without an account) ---- */

const DAMASCUS = { lat: 33.5138, lng: 36.2765 }; // only the starting view when nothing else is known
// Day names follow the current language (read at use time, so switching language updates every screen).
const DAY_LABEL = new Proxy({}, { get: (_, key) => (typeof key === "string" ? t("day." + key) : undefined) });
const DAY_ORDER = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];

function fmtClock(time) {
  const h = Number(time.slice(0, 2));
  return `${h % 12 || 12}:${time.slice(3, 5)} ${h >= 12 ? t("time.pm") : t("time.am")}`;
}

function openBadge(st) {
  if (!st || !st.hasHours) return "";
  if (st.isOpen) return `<span class="badge success">${esc(st.alwaysOpen ? t("hours.alwaysOpen") : t("hours.openUntil", { time: fmtClock(st.closesAt) }))}</span>`;
  const day = st.opensDay === "today" ? t("hours.today") : st.opensDay === "tomorrow" ? t("hours.tomorrow") : DAY_LABEL[st.opensDay] || "";
  return st.opensAt ? `<span class="badge danger">${esc(t("hours.opensAt", { day, time: fmtClock(st.opensAt) }))}</span>` : `<span class="badge danger">${esc(t("hours.closed"))}</span>`;
}

function readRecent() {
  try { return JSON.parse(localStorage.getItem("dlk_recent") || "[]"); } catch (e) { return []; }
}
function pushRecent(q) {
  q = (q || "").trim();
  if (!q) return;
  try { localStorage.setItem("dlk_recent", JSON.stringify([q, ...readRecent().filter((x) => x !== q)].slice(0, 6))); } catch (e) {}
}

/* The list starts with the places around the person only, never the whole world (owner, 2026-12-12): 10 km around their position,
   or around the middle of their chosen city while the position is not known; the distance buttons widen it. */
const DISCOVER_RADIUS_KM = 10;
function discoverCenter(d) { return d.searchCenter || d.userLoc || d.cityCenter || null; }

function discoverState() {
  if (!S._discover) {
    S._discover = {
      loading: true, query: "", categoryId: "", categories: [], merchants: [],
      openNow: false, discountsOnly: false, radiusKm: DISCOVER_RADIUS_KM,
      userLoc: null, searchCenter: null, cityCenter: null, searchLabel: "", locError: null, locAsked: false,
      favIds: [], suggest: null, showSuggest: false, areaDirty: false, bounds: null, browse: null,
    };
    loadCategories().then(() => searchMerchants());
    loadFavIds();
  }
  return S._discover;
}

function openLocationSearch() {
  const d = discoverState();
  S._locationSearch = {
    query: "", suggestions: [], center: d.searchCenter || d.userLoc || null,
    label: d.searchLabel || (d.userLoc ? t("location.myLocation") : ""), radiusKm: d.radiusKm || 10,
  };
  go("locationSearch");
}

function screenLocationSearch() {
  const p = S._locationSearch || (S._locationSearch = { query: "", suggestions: [], center: null, label: "", radiusKm: 10 });
  return `<div class="location-search-page">
    <div id="location-search-map" class="location-search-map"></div>
    <div class="location-search-panel">
      <div class="location-search-title"><button class="loc-back" onclick="back()">‹</button><b>${esc(t("location.title"))}</b></div>
      <div class="location-search-field"><span>⌕</span><input id="loc-search-q" autocomplete="off" placeholder="${esc(t("location.placeholder"))}" value="${esc(p.query)}" oninput="locationSearchTyped(this.value)" onkeydown="if(event.key==='Enter'){locationPickFirst()}" /><button onclick="useLocationSearchMyLocation()" title="${esc(t("location.myLocation"))}">📍</button></div>
      ${p.suggestions.length ? `<div class="location-search-suggestions">${p.suggestions.map((x,i)=>`<button onclick="chooseSearchLocation(${i})"><b>📍 ${esc(x.label)}</b>${x.city?`<small>${esc(x.city)}</small>`:""}</button>`).join("")}</div>` : ""}
      ${p.label ? `<div class="location-current">${esc(p.label)}</div>` : `<div class="location-current">${esc(t("location.choosePlace"))}</div>`}
      <label class="location-radius-label"><span>${esc(t("location.radius"))}</span><b>${p.radiusKm} ${esc(t("unit.km"))}</b></label>
      <input class="location-radius-slider" type="range" min="1" max="100" step="1" value="${p.radiusKm}" oninput="setLocationSearchRadius(this.value)" />
      <div class="location-radius-ends"><span>1 ${esc(t("unit.km"))}</span><span>100 ${esc(t("unit.km"))}</span></div>
      <button class="btn location-search-apply" onclick="applyLocationSearch()">${esc(t("location.showResults"))}</button>
    </div>
  </div>`;
}

let locationSearchTimer = null;
function locationSearchTyped(value) {
  const p = S._locationSearch;
  if (!p) return;
  p.query = value;
  if (locationSearchTimer) clearTimeout(locationSearchTimer);
  if (value.trim().length < 3) { p.suggestions = []; return render(); }
  locationSearchTimer = setTimeout(async () => {
    const query = p.query.trim();
    const { ok, data } = await api("GET", "/geo/suggest?q=" + encodeURIComponent(query));
    if (S.screen !== "locationSearch" || p.query.trim() !== query) return;
    p.suggestions = ok && Array.isArray(data) ? data.slice(0, 6) : [];
    render();
  }, 450);
  render();
}
function locationPickFirst() { if (S._locationSearch?.suggestions?.length) chooseSearchLocation(0); }
function chooseSearchLocation(index) {
  const p = S._locationSearch, place = p && p.suggestions[index];
  if (!place) return;
  p.center = { lat: Number(place.latitude), lng: Number(place.longitude) };
  p.label = place.label || place.address || "";
  p.query = p.label;
  p.suggestions = [];
  render();
}
function setLocationSearchRadius(value) {
  if (!S._locationSearch) return;
  S._locationSearch.radiusKm = Math.max(1, Math.min(100, Number(value) || 1));
  const label = document.querySelector(".location-radius-label b");
  if (label) label.textContent = S._locationSearch.radiusKm + " " + t("unit.km");
  syncLocationSearchCircle();
}
function useLocationSearchMyLocation() {
  const p = S._locationSearch;
  if (!navigator.geolocation) return toast(t("loc.unavailable"));
  if (geoBlocked()) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    p.center = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    p.label = t("location.myLocation"); p.query = ""; p.suggestions = [];
    render();
  }, (err) => toast(locErrorText(err.code)), { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 });
}
function applyLocationSearch() {
  const p = S._locationSearch;
  if (!p || !p.center) return toast(t("location.choosePlace"));
  const d = discoverState();
  d.searchCenter = p.center; d.searchLabel = p.label; d.radiusKm = p.radiusKm;
  d.bounds = null; d.areaDirty = false; d.selectedId = null;
  S._radiusFit = true; S._radiusDrawn = "";
  back();
  searchMerchants();
}

function renderLocationSearchMap() {
  const slot = document.getElementById("location-search-map");
  if (!slot || typeof L === "undefined") return;
  if (!S._locSearchMap) {
    const mapEl = document.createElement("div");
    mapEl.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    slot.appendChild(mapEl);
    S._locSearchMapEl = mapEl;
    const map = L.map(mapEl, { attributionControl: false, zoomControl: true }).setView([DAMASCUS.lat, DAMASCUS.lng], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    L.control.attribution({ prefix: false }).addAttribution("© OpenStreetMap").addTo(map);
    S._locSearchMap = map;
    map.on("click", (e) => {
      const p = S._locationSearch;
      if (!p) return;
      p.center = { lat: e.latlng.lat, lng: e.latlng.lng }; p.label = t("location.mapPin");
      syncLocationSearchCircle();
      const label = document.querySelector(".location-current"); if (label) label.textContent = p.label;
    });
  } else if (S._locSearchMapEl.parentElement !== slot) slot.appendChild(S._locSearchMapEl);
  S._locSearchMap.invalidateSize();
  syncLocationSearchCircle();
}
function syncLocationSearchCircle() {
  const p = S._locationSearch, map = S._locSearchMap;
  if (!p || !map) return;
  if (S._locSearchCircle) map.removeLayer(S._locSearchCircle);
  if (S._locSearchMarker) map.removeLayer(S._locSearchMarker);
  if (!p.center) return;
  S._locSearchCircle = L.circle([p.center.lat, p.center.lng], { radius: p.radiusKm * 1000, color: "#347a28", weight: 2, fillColor: "#397d2e", fillOpacity: 0.16 }).addTo(map);
  S._locSearchMarker = L.marker([p.center.lat, p.center.lng], { draggable: true }).addTo(map);
  S._locSearchMarker.on("dragend", () => {
    const ll = S._locSearchMarker.getLatLng(); p.center = { lat: ll.lat, lng: ll.lng }; p.label = t("location.mapPin"); syncLocationSearchCircle();
    const label = document.querySelector(".location-current"); if (label) label.textContent = p.label;
  });
  const key = `${p.center.lat},${p.center.lng},${p.radiusKm}`;
  if (S._locSearchViewKey !== key) {
    S._locSearchViewKey = key;
    // the circle goes in the part of the map the white panel leaves free, when there is enough of it
    const panel = document.querySelector(".location-search-panel");
    const covered = panel ? panel.offsetTop + panel.offsetHeight : 0;
    const top = map.getSize().y - covered > 200 ? covered + 24 : 36;
    map.fitBounds(S._locSearchCircle.getBounds(), { paddingTopLeft: [36, top], paddingBottomRight: [36, 36], maxZoom: 14, animate: false });
  }
}

// Filters, distance and ordering are applied client-side so toggling a chip never refetches.
function visibleMerchants(d) {
  const center = discoverCenter(d);
  let list = d.merchants.map((m) =>
    center && m.latitude != null && m.longitude != null
      ? { ...m, distanceKm: haversineKm(center.lat, center.lng, m.latitude, m.longitude) }
      : m);
  if (d.openNow) list = list.filter((m) => m.openStatus && m.openStatus.isOpen);
  if (d.discountsOnly) list = list.filter((m) => (m.discounts || []).length > 0);
  // "search this area" shows what is inside the map the person moved to; otherwise only what is within the chosen distance
  if (d.radiusKm && center && !d.bounds) list = list.filter((m) => m.distanceKm != null && m.distanceKm <= d.radiusKm);
  return list.sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || a.businessName.localeCompare(b.businessName));
}

function sheetHeights() {
  const H = (root() && root().clientHeight) || 640;
  // the thin strip sits just above the bottom tab bar (which covers the lowest part of the sheet)
  const map = document.getElementById("mapfull");
  const bar = document.querySelector(".tabbar");
  // (on a wide screen the tab bar is a rail at the side and covers nothing of the sheet)
  const barTop = bar ? bar.getBoundingClientRect().top : 0;
  const covered = map && bar && barTop > window.innerHeight / 2 ? Math.max(0, map.getBoundingClientRect().bottom - barTop) : bar ? 0 : 77;
  return { min: Math.round(covered) + 58, peek: 232, half: Math.round(H * 0.55), full: Math.max(320, H - 150) };
}

/* ---- Deals tab: the discount map ---- */

function dealsIntroHidden() {
  try { return localStorage.getItem("dalilacom.dealsIntro") === "hidden"; } catch (e) { return false; }
}
function dismissDealsIntro() { S._dealsIntro = false; render(); }
function hideDealsIntroForever() {
  try { localStorage.setItem("dalilacom.dealsIntro", "hidden"); } catch (e) {}
  dismissDealsIntro();
}

/** The card with our pages (social icons), the app download and the essential pages: opened by the "Follow us" chip on the map, so a visitor with no account sees them. */
function openLinks() { S._linksOpen = true; render(); }
function closeLinks() { S._linksOpen = false; render(); }
function linksModalHtml() {
  if (!S._linksOpen) return "";
  return `<div class="deals-intro" onclick="closeLinks()">
    <div class="deals-box" onclick="event.stopPropagation()">
      ${followUsHtml(true)}
      ${legalLinksHtml()}
      <button class="btn" onclick="closeLinks()">${esc(t("follow.close"))}</button>
    </div>
  </div>`;
}

function dealsIntroHtml() {
  if (!S._dealsIntro) return "";
  return `
    <div class="deals-intro" onclick="dismissDealsIntro()">
      <div class="deals-box" onclick="event.stopPropagation()">
        <div class="deals-emoji">🎁</div>
        <h2>${esc(t("deals.introTitle"))}</h2>
        <p>${esc(t("deals.introText"))}</p>
        <button class="btn" onclick="dismissDealsIntro()">${esc(t("deals.ok"))}</button>
        <button class="deals-never" onclick="hideDealsIntroForever()">${esc(t("deals.never"))}</button>
      </div>
    </div>`;
}

function tabDeals() {
  if (!S._deals) {
    S._deals = { loading: true, shops: [], products: [], kind: "all", q: "", shop: "", product: "", area: "", profession: "", productCategory: "", shopCategory: "", sort: "near", filtersOpen: false };
    loadDealsPage();
  }
  const d = S._deals;
  const all = buildDealEntries(d);
  const visible = filterDealEntries(d, all);
  const shopCategories = uniqueDealValues(all.map((x) => ({ id: x.merchant.categoryId || x.merchant.category?.id || "", name: x.merchant.category?.name || x.merchant.category?.nameArabic || x.merchant.category?.nameEnglish || "" })));
  const productCategories = uniqueDealValues(all.filter((x) => x.kind === "product").map((x) => ({ id: x.product.section?.id || x.product.section?.name || "", name: x.product.section?.name || "" })));
  const areas = [...new Set(all.flatMap((x) => x.kind === "shop" ? [x.merchant.address, ...(x.merchant.branches || []).flatMap((b) => [b.city, b.address])] : [x.merchant?.address]).filter(Boolean).map((x) => String(x).trim()).filter(Boolean))].slice(0, 80);
  const activeFilters = [d.shop, d.product, d.area, d.profession, d.productCategory].filter(Boolean).length;
  return `
    <main class="deals-page">
      <section class="deals-hero">
        <div><span class="deals-kicker">✨ ${esc(t("dealsPage.kicker"))}</span><h1>${esc(t("dealsPage.title"))}</h1><p>${esc(t("dealsPage.sub"))}</p></div>
        <div class="deals-hero-art">🏷️</div>
      </section>
      <div class="deals-segments">
        ${[["all", t("dealsPage.all")], ["shop", t("dealsPage.shops")], ["product", t("dealsPage.products")]].map(([id, label]) => `<button class="${d.kind === id ? "on" : ""}" onclick="dealSet('kind','${id}')">${esc(label)}</button>`).join("")}
      </div>
      <div class="deals-search"><span>⌕</span><input type="search" placeholder="${esc(t("dealsPage.search"))}" value="${esc(d.q)}" oninput="dealSet('q',this.value)" /><button onclick="openDealsMap()" title="${esc(t("dealsPage.map"))}">⌖</button></div>
      <button class="deals-filter-toggle" onclick="dealSet('filtersOpen',${!d.filtersOpen})"><span>☷ ${esc(t("dealsPage.filters"))}${activeFilters ? ` <b>${activeFilters}</b>` : ""}</span><span>${d.filtersOpen ? "⌃" : "⌄"}</span></button>
      ${d.filtersOpen ? `<section class="deals-filter-panel">
        <div class="deals-filter-grid">
          <label>${esc(t("dealsPage.productName"))}<input value="${esc(d.product)}" placeholder="${esc(t("dealsPage.productNameHint"))}" oninput="dealSet('product',this.value)" /></label>
          <label>${esc(t("dealsPage.shopName"))}<input value="${esc(d.shop)}" placeholder="${esc(t("dealsPage.shopNameHint"))}" oninput="dealSet('shop',this.value)" /></label>
          <label>${esc(t("dealsPage.area"))}<input list="deal-areas" value="${esc(d.area)}" placeholder="${esc(t("dealsPage.areaHint"))}" oninput="dealSet('area',this.value)" /><datalist id="deal-areas">${areas.map((a) => `<option value="${esc(a)}"></option>`).join("")}</datalist></label>
          <label>${esc(t("dealsPage.profession"))}<select onchange="dealSet('profession',this.value)"><option value="">${esc(t("dealsPage.anyProfession"))}</option>${shopCategories.map((x) => `<option value="${esc(x.id)}" ${d.profession === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
          <label>${esc(t("dealsPage.productCategory"))}<select onchange="dealSet('productCategory',this.value)"><option value="">${esc(t("dealsPage.anyCategory"))}</option>${productCategories.map((x) => `<option value="${esc(x.id)}" ${d.productCategory === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        </div>
        <div class="deals-filter-footer"><button class="link-btn" onclick="resetDealFilters()">${esc(t("dealsPage.clear"))}</button><label>${esc(t("dealsPage.sort"))}<select onchange="dealSet('sort',this.value)"><option value="near" ${d.sort === "near" ? "selected" : ""}>${esc(t("dealsPage.nearest"))}</option><option value="discount" ${d.sort === "discount" ? "selected" : ""}>${esc(t("dealsPage.highest"))}</option></select></label></div>
      </section>` : `<div class="deals-quick-filters">${[["shop", "🏪 " + t("dealsPage.shops")], ["product", "🛍️ " + t("dealsPage.products")], ["area", "📍 " + t("dealsPage.area")], ["profession", "🧰 " + t("dealsPage.profession")]].map(([key, label]) => `<button onclick="dealSet('filtersOpen',true)">${esc(label)} ⌄</button>`).join("")}</div>`}
      <div class="deals-results-head"><div><b>${esc(d.loading ? t("dealsPage.loading") : t("dealsPage.resultCount", { n: visible.length }))}</b><small>${esc(d.userLoc ? t("dealsPage.sortedNear") : t("dealsPage.locHint"))}</small></div><button onclick="openDealsMap()">⌖ ${esc(t("dealsPage.map"))}</button></div>
      ${d.loading ? `<div class="deals-loading">${spinner()}<p>${esc(t("dealsPage.loadingAll"))}</p></div>` : visible.length ? `<div class="deals-list">${visible.map(dealEntryCard).join("")}</div>` : `<div class="deals-empty"><span>🔎</span><b>${esc(t("dealsPage.emptyTitle"))}</b><p>${esc(t("dealsPage.emptySub"))}</p><button class="btn outline" onclick="resetDealFilters()">${esc(t("dealsPage.clear"))}</button></div>`}
    </main>`;
}

async function loadDealsPage() {
  const state = S._deals;
  if (!state) return;
  const shopsPromise = api("GET", "/merchant");
  const products = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const { ok, data } = await api("GET", `/store/products?deals=1&sort=new&limit=60&offset=${offset}`);
    if (!ok || !data || !data.items) break;
    products.push(...data.items);
    total = Number(data.total || 0);
    offset += data.items.length;
    if (!data.items.length) break;
  }
  const shopsRes = await shopsPromise;
  if (S._deals !== state) return;
  state.merchants = shopsRes.ok ? shopsRes.data : [];
  state.shops = state.merchants.filter((m) => (m.discounts || []).length);
  state.products = products;
  state.loading = false;
  render();
}

function dealSet(key, value) { if (!S._deals) return; S._deals[key] = value; render(); }
function resetDealFilters() {
  if (!S._deals) return;
  Object.assign(S._deals, { q: "", shop: "", product: "", area: "", profession: "", productCategory: "", sort: "near" });
  render();
}
function uniqueDealValues(items) {
  const map = new Map();
  items.forEach((x) => { if (x.id && x.name) map.set(x.id, x); });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, LANG));
}
function buildDealEntries(state) {
  const merchants = new Map((state.merchants || state.shops || []).map((m) => [m.id, m]));
  const entries = [];
  (state.shops || []).forEach((merchant) => (merchant.discounts || []).forEach((discount) => entries.push({ kind: "shop", merchant, discount })));
  (state.products || []).forEach((product) => entries.push({ kind: "product", product, merchant: merchants.get(product.merchant?.id) || { id: product.merchant?.id, businessName: product.merchant?.name, address: "" } }));
  const loc = discoverState().userLoc;
  entries.forEach((x) => {
    const m = x.merchant;
    x.distanceKm = loc && m && m.latitude != null && m.longitude != null ? haversineKm(loc.lat, loc.lng, m.latitude, m.longitude) : null;
  });
  return entries;
}
function filterDealEntries(state, entries) {
  const q = (state.q || "").trim().toLocaleLowerCase(LANG);
  const shopQ = (state.shop || "").trim().toLocaleLowerCase(LANG);
  const productQ = (state.product || "").trim().toLocaleLowerCase(LANG);
  const areaQ = (state.area || "").trim().toLocaleLowerCase(LANG);
  return entries.filter((x) => {
    if (state.kind !== "all" && x.kind !== state.kind) return false;
    const merchant = x.merchant || {};
    const shopName = (merchant.businessName || "").toLocaleLowerCase(LANG);
    const category = merchant.category || {};
    const catId = merchant.categoryId || category.id || "";
    const address = [merchant.address, ...(merchant.branches || []).flatMap((b) => [b.city, b.address])].filter(Boolean).join(" ").toLocaleLowerCase(LANG);
    if (q && ![shopName, address, x.discount?.title, x.discount?.description, x.product?.name, category.name, category.nameArabic, category.nameEnglish].filter(Boolean).join(" ").toLocaleLowerCase(LANG).includes(q)) return false;
    if (shopQ && !shopName.includes(shopQ)) return false;
    if (productQ && !(x.product?.name || x.discount?.title || "").toLocaleLowerCase(LANG).includes(productQ)) return false;
    if (areaQ && !address.includes(areaQ)) return false;
    if (state.profession && catId !== state.profession) return false;
    const prodCategory = x.product?.section?.id || x.product?.section?.name || "";
    if (state.productCategory && (x.kind !== "product" || prodCategory !== state.productCategory)) return false;
    return true;
  }).sort((a, b) => state.sort === "discount"
    ? (dealPercent(b) - dealPercent(a)) || ((a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity))
    : (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || (b.discount?.percent || dealPercent(b)) - (a.discount?.percent || dealPercent(a)));
}
function dealPercent(x) { return x.kind === "shop" ? Number(x.discount?.percent || 0) : x.product?.priceCents ? Math.round((1 - (x.product.memberPriceCents || x.product.priceCents) / x.product.priceCents) * 100) : 0; }
function dealEntryCard(x) {
  const distance = x.distanceKm == null ? "" : `<span>📍 ${x.distanceKm < 1 ? Math.round(x.distanceKm * 1000) + " " + esc(t("unit.m")) : x.distanceKm.toFixed(1) + " " + esc(t("unit.km"))}</span>`;
  if (x.kind === "product") {
    const p = x.product;
    const pct = dealPercent(x);
    return `<article class="deal-product-card" onclick="go('productDetail',{productId:'${p.id}',merchantId:'${x.merchant.id || ""}'})"><div class="deal-product-image">${storePic(p)}<b>−${pct}%</b></div><div class="deal-product-copy"><small>${esc(x.merchant.businessName || p.merchant?.name || "")}</small><strong>${esc(p.name)}</strong><p>${esc(priceText(p, true))} <s>${esc(priceText(p, false))}</s></p><div class="deal-meta">${distance}${p.section?.name ? `<span>${esc(p.section.name)}</span>` : ""}</div><span class="deal-card-link">${esc(t("dealsPage.viewProduct"))}</span></div></article>`;
  }
  const m = x.merchant, d = x.discount;
  const scope = d.scope === "PRODUCTS" && d.productNames?.length ? d.productNames.slice(0, 2).join("، ") : d.scope === "SECTION" ? d.section?.name || t("disc.onAll") : t("dealsPage.wholeShop");
  // «تفاصيل العرض» opens the offer's own page (price, expiry, shop, contact, share) — never the about tab (phase 3)
  const open = `go('offerDetail',{merchantId:'${m.id}',offerId:'${d.id}'})`;
  const expiry = d.endDate ? `<span class="deal-expiry">⏳ ${esc(t("disc.until", { date: new Date(d.endDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) }))}</span>` : "";
  return `<article class="deal-shop-card" onclick="${open}"><div class="deal-shop-icon">🏪</div><div class="deal-shop-copy"><small>${esc(m.category?.name || m.category?.nameArabic || t("dealsPage.shop"))}</small><strong>${esc(m.businessName)}</strong><span class="deal-shop-off">${esc(d.title)} · <b>−${d.percent}%</b></span><p>${esc(scope)}</p><div class="deal-meta">${distance}${m.address ? `<span>📍 ${esc(m.address)}</span>` : ""}${expiry}</div><span class="deal-card-link">${esc(t("dealsPage.viewOffer"))}</span></div><span class="deal-heart">♡</span></article>`;
}
function openDealsMap() {
  const d = discoverState();
  d.discountsOnly = true; d.radiusKm = DISCOVER_RADIUS_KM; d.bounds = null; d.selectedId = null; d.query = ""; d.categoryId = "";
  S._dealsMapMode = true;
  setHomeTab("discover");
  searchMerchants();
}

function tabDiscover() {
  const d = discoverState();
  const deals = S.homeTab === "deals";
  if (deals) d.discountsOnly = true;
  // position is asked only when the person taps a near-me control (design phase 2, 2026-12-21)
  const list = visibleMerchants(d);
  if (d.selectedId) list.sort((x, y) => (y.id === d.selectedId) - (x.id === d.selectedId));
  S._visible = list; // the pins on the map: all of them
  // the list below shows only the shop whose pin was touched (the pins stay), until the person asks for all of them again
  const picked = d.selectedId ? list.filter((m) => m.id === d.selectedId) : [];
  const sheetList = picked.length ? picked : list;
  if (d.selectedId && !picked.length) d.selectedId = null; // the touched shop is not among the results anymore
  const sheetPx = sheetHeights()[S._sheet || "peek"];
  return `
    ${linksModalHtml()}
    ${landmarkModalHtml()}
    <div class="mapfull ${S._sheet === "min" ? "sheet-min" : ""} ${S._route ? "routing" : ""} ${S._route && S._route.phase === "navigating" ? "navigating" : ""}" id="mapfull" style="--sheet-h:${sheetPx}px">
      <div id="discover-map-slot"></div>

      <div class="map-top home-hero">
        <div class="home-hero-title"><b>${esc(t("home.heroTitle"))}</b><small>${esc(t("home.heroSub"))}</small></div>
        ${routeBarHtml()}
        <div class="map-search">
          <div class="searchbox">
            <span class="search-ico">🔍</span>
            <input id="disc-q" placeholder="${esc(t("search.placeholder"))}" value="${esc(d.query)}" autocomplete="off"
              oninput="onDiscoverQuery(this.value)" onfocus="onDiscoverFocus()" onblur="onDiscoverBlur()" onkeydown="if(event.key==='Enter'){onDiscoverSubmit()}" />
            ${d.query ? `<button class="clear-x" onmousedown="onDiscoverClear()">✕</button>` : ""}
            <button class="location-search-btn" onclick="openLocationSearch()" title="${esc(t("location.title"))}">📍</button>
            ${S.token ? "" : `<button class="login-pill" onclick="go('login')">${esc(t("login.pill"))}</button>`}
          </div>
          ${suggestHtml(d)}
        </div>
        <div class="float-chips-wrap">
        <button class="chips-arrow left" type="button" aria-label="‹" onclick="chipsScroll(this, -1)">‹</button>
        <div class="float-chips">
          <button class="chip ${LM.on ? "active" : ""}" onclick="lmToggle()">🕌 ${esc(t("lm.chip"))}</button>
          <button class="chip ${!d.categoryId && !d.openNow && (deals || !d.discountsOnly) ? "active" : ""}" onclick="onDiscoverReset()">${esc(t("filter.all"))}</button>
          <button class="chip ${d.openNow ? "active" : ""}" onclick="toggleDiscoverFlag('openNow')">${esc(t("filter.openNow"))}</button>
          ${deals ? "" : `<button class="chip ${d.discountsOnly ? "active" : ""}" onclick="toggleDiscoverFlag('discountsOnly')">${esc(t("filter.discounts"))}</button>`}
          ${categoryChipsHtml(d)}
        </div>
        <button class="chips-arrow right" type="button" aria-label="›" onclick="chipsScroll(this, 1)">›</button>
        </div>
        ${d.locError ? `<div class="float-note">📍 ${esc(d.locError)} <button class="chip" style="margin-top:6px" onclick="requestDiscoverLocation(true)">${esc(t("loc.retry"))}</button></div>` : ""}
      </div>

      <button id="area-btn" class="area-btn" style="display:${d.areaDirty ? "block" : "none"}" onclick="searchThisArea()">${esc(t("area.search"))}</button>
      <button class="map-fab" title="${esc(t("fab.myLocation"))}" onclick="requestDiscoverLocation(true)">📍</button>
      ${mapFabsHtml()}

      ${navBottomHtml()}
      <div class="sheet ${S._sheet === "min" ? "is-min" : ""}" id="sheet">
        <div class="sheet-handle" onpointerdown="sheetDragStart(event)" onclick="sheetToggle()"><span></span></div>
        <div class="sheet-head" onpointerdown="sheetDragStart(event)" onclick="sheetHeadTap(event)">
          <strong class="t-full">${esc(deals ? t("deals.sheetTitle") : discoverCenter(d) ? t("sheet.nearby") : t("sheet.directory"))}</strong>
          <strong class="t-min">${esc(t("sheet.directory"))}</strong>
          <span class="badge info sheet-count">${esc(t("sheet.count", { n: sheetList.length }))}</span>
          <button class="sheet-collapse" onclick="sheetCollapse(event)" aria-label="${esc(t("sheet.collapse"))}" title="${esc(t("sheet.collapse"))}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        ${(discoverCenter(d) || d.bounds || deals) ? `<div class="sheet-chips">
          ${d.bounds ? `<button class="chip active" onclick="clearSearchArea()">${esc(t("area.clear"))}</button>` : ""}
          ${deals && !d.userLoc ? `<button class="chip" onclick="requestDiscoverLocation(true)">📍 ${esc(t("deals.locate"))}</button>` : ""}
          ${discoverCenter(d) ? (deals ? [1, 3, 5, 10, 25, 50] : [2, 5, 10, 25, 50]).map((r) => `<button class="chip ${d.radiusKm === r ? "active" : ""}" onclick="setDiscoverRadius(${r})">${esc(t("radius.km", { n: r }))}</button>`).join("") : ""}
        </div>` : ""}
        <div class="sheet-list">
          ${picked.length ? `<button class="show-all" onclick="clearSelectedMerchant()">↩ ${esc(t("sheet.showAll", { n: list.length }))}</button>` : ""}
          ${placeRowsHtml(d)}
          ${d.loading ? spinner() : (sheetList.length ? sheetList.map(merchantRowHtml).join("") : `<div class="empty-state">${esc(d.radiusKm ? t("sheet.emptyRadius", { n: d.radiusKm }) : deals ? t("deals.empty") : t("sheet.empty"))}</div>`)}
        </div>
      </div>
      ${browseHtml(d)}
    </div>
  `;
}

// The sheet follows the finger and snaps to peek / half / full.
function sheetDragStart(e) {
  if (window.innerWidth >= 900) return; // the wide screens have a side panel, no line to pull
  const box = document.getElementById("mapfull");
  const sheet = document.getElementById("sheet");
  if (!box || !sheet) return;
  const heights = sheetHeights();
  const startY = e.clientY;
  const startH = sheet.getBoundingClientRect().height;
  let moved = false;
  sheet.classList.add("dragging");
  const move = (ev) => {
    const dy = ev.clientY - startY;
    if (Math.abs(dy) > 6) moved = true;
    box.style.setProperty("--sheet-h", Math.min(heights.full, Math.max(heights.min, startH - dy)) + "px");
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    sheet.classList.remove("dragging");
    if (!moved) return;
    const h = parseFloat(box.style.getPropertyValue("--sheet-h"));
    S._sheet = Object.entries(heights).sort((a, b) => Math.abs(a[1] - h) - Math.abs(b[1] - h))[0][0];
    box.style.setProperty("--sheet-h", heights[S._sheet] + "px");
    sheet.classList.toggle("is-min", S._sheet === "min");
    S._sheetMoved = true;
    setTimeout(() => { S._sheetMoved = false; }, 60);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/** A tap on the title bar opens the list again when it is pulled down to the strip (a pull on it moves the sheet like the line above it). */
function sheetHeadTap(e) {
  if (S._sheetMoved || e.target.closest(".sheet-collapse")) return;
  if (S._sheet === "min") { S._sheet = "peek"; applySheetHeight(); }
}

function sheetToggle() {
  if (S._sheetMoved) return;
  const order = ["min", "peek", "half", "full"];
  S._sheet = order[(order.indexOf(S._sheet || "peek") + 1) % 4];
  applySheetHeight();
}

function applySheetHeight() {
  const box = document.getElementById("mapfull");
  if (box) box.style.setProperty("--sheet-h", sheetHeights()[S._sheet || "peek"] + "px");
  const sheet = document.getElementById("sheet");
  if (sheet) sheet.classList.toggle("is-min", S._sheet === "min");
  if (box) box.classList.toggle("sheet-min", S._sheet === "min");
  setTimeout(() => { if (S._map) S._map.invalidateSize(); }, 320);
}

/** The arrow in the title row: down to the thin strip (only "Places directory" stays), and up again from there. */
function sheetCollapse(e) {
  if (e) e.stopPropagation();
  S._sheet = S._sheet === "min" ? "peek" : "min";
  applySheetHeight();
}

// Tapping a pin brings that place to the top of the sheet.
function clearSelectedMerchant() {
  if (!S._discover || !S._discover.selectedId) return;
  S._discover.selectedId = null;
  S._mapKey = "";
  render();
  const list = document.querySelector(".sheet-list");
  if (list) list.scrollTop = 0;
}

function selectMerchant(id) {
  if (S._discover.selectedId === id) return clearSelectedMerchant(); // touching the same pin again brings the whole list back
  S._discover.selectedId = id;
  if (S._sheet === "full") S._sheet = "half";
  render();
  const list = document.querySelector(".sheet-list");
  if (list) list.scrollTop = 0;
}

function suggestHtml(d) {
  if (!d.showSuggest) return "";
  if (!d.query.trim()) {
    const recent = readRecent();
    if (!recent.length) return "";
    return `<div class="suggest-box"><div class="suggest-head">${esc(t("search.recent"))}</div>${recent.map((q) => `<div class="suggest-item" onmousedown="pickRecent('${esc(q).replace(/'/g, "&#39;")}')">🕘 ${esc(q)}</div>`).join("")}</div>`;
  }
  const s = d.suggest;
  const items = (d.sugItems || []).slice(0, 8);
  if ((!s || !s.categories.length) && !items.length) return "";
  return `<div class="suggest-box">
    ${(s ? s.categories : []).map((c) => `<div class="suggest-item" onmousedown="pickCategory('${c.id}')">${esc(c.icon || "🗂️")} ${esc(c.path || c.name)}${c.merchantCount ? ` <span class="muted">· ${esc(t("browse.count", { n: c.merchantCount }))}</span>` : ""}</div>`).join("")}
    ${items.map((i) => `<div class="suggest-item" onmousedown="pickSuggestItem('${i.id}','${i.type}')">${i.type === "landmark" ? esc(i.kind.icon) : "🏪"} ${esc(i.name)} <span class="muted">· ${esc(i.type === "landmark" ? i.kind.name : catName(i.category))}</span>${suggestDistance(i.distanceKm)}</div>`).join("")}
  </div>`;
}

let suggestTimer = null;
function onDiscoverQuery(v) {
  const d = S._discover;
  d.query = v;
  d.showSuggest = true;
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(async () => {
    if (!d.query.trim()) { d.suggest = null; clearSearchPlaces(); return searchMerchants(); }
    await runUnifiedSearch(false);
    searchMerchants();
  }, 280);
}

/* ---- one search for shops and public places (mosques, schools, castles...): the nearest and best first ---- */

/** Where the nearness is measured from: the person's place, else the middle of the map; the server falls back to the chosen city. */
function searchRef() {
  const d = S._discover;
  if (d.userLoc) return { lat: d.userLoc.lat, lng: d.userLoc.lng };
  if (S._map) { const c = S._map.getCenter(); return { lat: c.lat, lng: c.lng }; }
  return null;
}

async function runUnifiedSearch(fit) {
  const d = S._discover;
  const q = d.query.trim();
  if (!q) return;
  const params = new URLSearchParams({ q, limit: 40, lang: LANG });
  const ref = searchRef();
  if (ref) { params.set("lat", ref.lat); params.set("lng", ref.lng); }
  const city = typeof localCity === "function" ? localCity() : null;
  if (city && city.id) params.set("cityId", city.id);
  const [cat, uni] = await Promise.all([
    api("GET", "/merchant/suggest?lang=" + LANG + "&q=" + encodeURIComponent(q)),
    api("GET", "/search?" + params.toString()),
  ]);
  if (d.query.trim() !== q) return; // the person kept typing: a newer answer is coming
  d.suggest = cat.ok ? cat.data : null;
  d.sugItems = uni.ok && uni.data.items ? uni.data.items : [];
  d.lmResults = d.sugItems.filter((i) => i.type === "landmark");
  S._searchLm = d.lmResults;
  if (fit) fitSearchResults(); else { lmDraw(); render(); }
}

function clearSearchPlaces() {
  const d = S._discover;
  d.sugItems = []; d.lmResults = []; d.pulseId = null;
  S._searchLm = [];
  lmDraw();
}

/** The map goes to the results: one result is zoomed on, several are all shown with the best one marked. */
function fitSearchResults() {
  const d = S._discover;
  const found = (d.sugItems || []).filter((i) => i.latitude != null && i.longitude != null).slice(0, 8);
  d.pulseId = d.lmResults && d.lmResults[0] ? d.lmResults[0].id : null;
  S._lmOpen = null;
  render();
  lmDraw();
  if (!S._map || !found.length) return;
  clearTimeout(S._pulseTimer);
  S._pulseTimer = setTimeout(() => { d.pulseId = null; lmDraw(); }, 9000);
  moveMap(() => {
    if (found.length === 1) S._map.setView([found[0].latitude, found[0].longitude], found[0].kind && found[0].kind.slug === "main_street" ? 15 : 17);
    else S._map.fitBounds(found.map((i) => [i.latitude, i.longitude]), { padding: [60, 60], maxZoom: 16 });
  });
}

/** One place picked from the list: the map goes to it, a ring pulses around it and its card opens. */
function flyToPlace(id) {
  const d = S._discover;
  const item = (d.lmResults || []).find((x) => x.id === id);
  if (!item) return;
  d.showSuggest = false;
  d.pulseId = id;
  S._lmOpen = item.place || null;
  render();
  lmDraw();
  clearTimeout(S._pulseTimer);
  S._pulseTimer = setTimeout(() => { d.pulseId = null; lmDraw(); }, 9000);
  if (S._map) moveMap(() => S._map.setView([item.latitude, item.longitude], item.kind && item.kind.slug === "main_street" ? 15 : 17));
}

function pickSuggestItem(id, type) {
  if (type === "shop") return go("merchantDetail", { merchantId: id });
  flyToPlace(id);
}

function suggestDistance(km) {
  return km == null ? "" : ` <span class="muted">· ${km < 1 ? Math.round(km * 1000) + " " + esc(t("unit.m")) : km.toFixed(1) + " " + esc(t("unit.km"))}</span>`;
}
function onDiscoverFocus() { const d = S._discover; if (d.showSuggest) return; d.showSuggest = true; render(); } // already open: nothing to redraw (a redraw puts the focus back, which would call this again)
function onDiscoverBlur() { setTimeout(() => { const a = document.activeElement; if (a && a.id === "disc-q") return; if (S._discover && S._discover.showSuggest) { S._discover.showSuggest = false; render(); } }, 200); }
async function onDiscoverSubmit() { const d = S._discover; pushRecent(d.query); d.showSuggest = false; render(); if (d.query.trim()) { await runUnifiedSearch(true); searchMerchants(); } }
function onDiscoverClear() { S._discover.query = ""; S._discover.suggest = null; clearSearchPlaces(); searchMerchants(); }
async function pickRecent(q) { S._discover.query = q; S._discover.showSuggest = false; pushRecent(q); render(); await runUnifiedSearch(true); searchMerchants(); }
function pickCategory(id) { S._discover.query = ""; S._discover.categoryId = id; S._discover.showSuggest = false; searchMerchants(); }
function onDiscoverReset() { Object.assign(S._discover, { categoryId: "", openNow: false, discountsOnly: S.homeTab === "deals" }); searchMerchants(); }
function toggleDiscoverFlag(flag) { S._discover[flag] = !S._discover[flag]; render(); }
function setDiscoverRadius(km) { S._discover.radiusKm = km; S._radiusFit = true; render(); }
function onDiscoverCategory(id) { S._discover.categoryId = S._discover.categoryId === id ? "" : id; searchMerchants(); }

/* The person's own opt-in to let nearby shops reach them: the page tells the server roughly where they are only while it is on. */
function shareLocationOn() {
  try { return localStorage.getItem("dlk_share_loc") === "1"; } catch (e) { return false; }
}

function reportLocation(loc) {
  if (S.token && shareLocationOn()) api("PUT", "/profile/location", { latitude: loc.lat, longitude: loc.lng, consent: true });
}

// Shop announcements (an offer or a new product from a shop) arrive as two notification types on the server.
// One switch on the account page turns both off or back on.
const SHOP_NOTIF_TYPES = ["NEW_OFFER", "NEW_PRODUCT"];
async function loadShopNotif() {
  S._shopNotif = { loading: true, on: true };
  const r = await api("GET", "/notifications/preferences");
  const rows = r.ok && Array.isArray(r.data) ? r.data : [];
  S._shopNotif = { loading: false, on: !SHOP_NOTIF_TYPES.every(type => (rows.find(x => x.type === type) || {}).mode === "OFF") };
  render();
}
async function setShopNotif(on) {
  const r = await api("PUT", "/notifications/preferences", { preferences: SHOP_NOTIF_TYPES.map(type => ({ type, mode: on ? "FULL" : "OFF" })) });
  S._shopNotif = { loading: false, on: r.ok ? on : !on };
  render();
}

async function setShareLocation(on) {
  try { localStorage.setItem("dlk_share_loc", on ? "1" : "0"); } catch (e) {}
  if (on) { if (S._discover && S._discover.userLoc) reportLocation(S._discover.userLoc); }
  else { await api("DELETE", "/profile/location"); S._pickOwner = null; S._myLoc = null; }
  render();
}

function requestDiscoverLocation(recenter) {
  const d = discoverState();
  if (!navigator.geolocation) { d.locError = t("loc.unsupported"); return render(); }
  if (geoBlocked()) { d.locError = locErrorText(1); return render(); }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      d.userLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      d.locError = null;
      reportLocation(d.userLoc);
      if (recenter) S._centeredUser = false;
      render();
    },
    (err) => {
      d.locError = locErrorText(err && err.code);
      render();
    },
    // not high accuracy: on an iPhone that can wait a long time indoors and then fail; a minute-old fix is fine here
    { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 },
  );
}

// Why the position could not be had, with what to do about it on this device.
function locErrorText(code) {
  const ua = navigator.userAgent || "";
  if (/FBAN|FBAV|Instagram|Line\/|MicroMessenger|TikTok/i.test(ua)) return t("loc.inapp");
  if (code === 1) return /iPhone|iPad|iPod/i.test(ua) ? t("loc.deniedIos") : t("loc.denied");
  return t("loc.unavailable");
}

async function searchMerchants() {
  const d = S._discover;
  d.loading = true; render();
  const params = new URLSearchParams();
  if (d.query) params.set("q", d.query);
  if (d.categoryId) params.set("categoryId", d.categoryId);
  if (d.bounds) Object.entries(d.bounds).forEach(([k, v]) => params.set(k, v));
  // without the person's own position the list is limited to their chosen city (it may have been chosen since the last time)
  if (!d.userLoc && !d.searchCenter) {
    const city = localCity();
    if (city && city.id) {
      const unit = await api("GET", "/geo/units/" + encodeURIComponent(city.id));
      if (unit.ok && unit.data.latitude != null && unit.data.longitude != null) {
        if (!d.cityCenter) S._radiusFit = true; // the map goes to the city the first time
        d.cityCenter = { lat: unit.data.latitude, lng: unit.data.longitude };
      }
    }
  }
  const { ok, data } = await api("GET", "/merchant?" + params.toString());
  d.loading = false;
  d.areaDirty = false;
  d.merchants = ok ? data : [];
  S._mapKey = "";
  render();
}

// "Search this area": reload with the rectangle the map is currently showing.
function searchThisArea() {
  if (!S._map) return;
  const b = S._map.getBounds();
  S._discover.bounds = { minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() };
  searchMerchants();
}
function clearSearchArea() { S._discover.bounds = null; searchMerchants(); }

/* ---- the map itself: one Leaflet instance, kept alive across re-renders ---- */

function moveMap(fn) {
  S._ignoreMoveUntil = Date.now() + 700;
  fn();
}

function merchantMapPoints(merchant) {
  const points = Array.isArray(merchant.locations) && merchant.locations.length
    ? merchant.locations
    : [{ id: merchant.branchId || "main", branchName: merchant.branchName, address: merchant.address, latitude: merchant.latitude, longitude: merchant.longitude }];
  return points.filter((p) => p.latitude != null && p.longitude != null).map((p) => ({ ...merchant, ...p, _mapPlaceId: p.id || "main" }));
}

/* ---- public places on the map: mosques, schools, hospitals, parks, streets... (they belong to nobody's account) ---- */

const LM = { on: true, items: [], timer: null, drawn: "" };
try { if (localStorage.getItem("dlk_landmarks") === "off") LM.on = false; } catch (e) {}
// how close the map must be before a kind is drawn (mosques are many, so they wait for a closer view)
const LM_ZOOM_12 = ["main_street", "hospital", "park", "neighborhood", "airport", "train_station", "university"];
const LM_ZOOM_14 = ["mosque", "church", "school", "kindergarten", "police", "fire_station", "post_office", "market"];
function lmMinZoom(slug) { return LM_ZOOM_12.includes(slug) ? 12 : LM_ZOOM_14.includes(slug) ? 14 : 13; }

function lmSchedule() {
  clearTimeout(LM.timer);
  LM.timer = setTimeout(lmFetch, 350);
}

async function lmFetch() {
  const map = S._map;
  if (!map || !S._lmLayer) return;
  if (!LM.on || map.getZoom() < 12) { LM.items = []; lmDraw(); return; }
  const b = map.getBounds();
  const params = new URLSearchParams({ minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast(), zoom: map.getZoom(), limit: 300 });
  const { ok, data } = await api("GET", "/landmarks?" + params.toString());
  LM.items = ok && data.items ? data.items : [];
  lmDraw();
}

/** The places a search found: bigger than the ordinary ones, with their name; the best one gets a pulsing ring. */
function lmDrawResults() {
  const hits = (S._searchLm || []).filter((p) => p.latitude != null && p.longitude != null);
  const pulse = S._discover ? S._discover.pulseId : null;
  hits.forEach((p, i) => {
    const top = p.id === pulse; // the ring pulses around the one just picked (or the best one of a search)
    const best = i === 0; // the nearest-and-best stays a little bigger
    if (p.kind.geometry === "LINE" && p.place && Array.isArray(p.place.path)) p.place.path.forEach((seg) => L.polyline(seg, { color: p.kind.color, weight: top ? 6 : 4, opacity: 0.75 }).on("click", () => flyToPlace(p.id)).addTo(S._lmLayer));
    const html = `<div class="lm-hit ${top ? "top" : ""} ${best ? "best" : ""}" style="--c:${esc(p.kind.color)}">${top ? `<span class="lm-pulse"></span><span class="lm-pulse two"></span>` : ""}<span class="lm-hit-ico">${esc(p.kind.icon)}</span><span class="lm-hit-name" dir="auto">${esc(p.name)}</span></div>`;
    L.marker([p.latitude, p.longitude], { icon: L.divIcon({ className: "", html, iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: top ? 800 : best ? 500 : 300 }).on("click", () => flyToPlace(p.id)).addTo(S._lmLayer);
  });
}

function lmDraw() {
  const map = S._map;
  if (!map || !S._lmLayer) return;
  S._lmLayer.clearLayers();
  lmDrawResults();
  if (!LM.on) return;
  const z = map.getZoom();
  LM.items.forEach((p) => {
    if (z < lmMinZoom(p.kind.slug)) return;
    if (p.kind.geometry === "LINE" && Array.isArray(p.path)) {
      p.path.forEach((seg) => L.polyline(seg, { color: p.kind.color, weight: 3, opacity: 0.4 }).on("click", () => lmOpen(p.id)).addTo(S._lmLayer));
      if (z >= 14) {
        L.marker([p.latitude, p.longitude], { icon: L.divIcon({ className: "", html: `<span class="lm-street-label">${esc(p.name)}</span>`, iconSize: [0, 0] }), zIndexOffset: -500 }).on("click", () => lmOpen(p.id)).addTo(S._lmLayer);
      }
      return;
    }
    // from afar a small soft dot; from 15 a small round icon; from 16 its name beside it
    const icon = z < 15
      ? L.divIcon({ className: "", html: `<div class="lm-dot" style="background:${esc(p.kind.color)}" title="${esc(p.name)}"></div>`, iconSize: [12, 12], iconAnchor: [6, 6] })
      : L.divIcon({ className: "", html: `<div class="lm-poi" title="${esc(p.name)}"><div class="lm-pico">${esc(p.kind.icon)}</div>${z >= 16 ? `<span class="lm-name" dir="auto">${esc(p.name)}</span>` : ""}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    L.marker([p.latitude, p.longitude], { icon, zIndexOffset: -500 }).on("click", () => lmOpen(p.id)).addTo(S._lmLayer);
  });
}

function lmToggle() {
  LM.on = !LM.on;
  try { localStorage.setItem("dlk_landmarks", LM.on ? "on" : "off"); } catch (e) {}
  render();
  if (LM.on) lmFetch(); else lmDraw();
}

function lmFind(id) { return LM.items.find((x) => x.id === id) || ((S._searchLm || []).find((x) => x.id === id) || {}).place || null; }
function lmOpen(id) { S._lmOpen = lmFind(id); render(); }
function lmClose() { S._lmOpen = null; render(); }
function lmDirections(id) { const p = lmFind(id); S._lmOpen = null; if (p) startRoute(p.id, "driving"); }

/* ---- claiming a public place: "this place is mine" ---- */

function shrinkJpeg(file, maxSide) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode"));
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.85);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function lmClaimOpen(id) {
  const place = (LM.items.find((x) => x.id === id)) || (S._lmOpen && S._lmOpen.id === id ? S._lmOpen : null) || (S._lmSimilarPlace && S._lmSimilarPlace.id === id ? S._lmSimilarPlace : null);
  if (!place) return;
  if (!S.token) { S._lmOpen = null; S._lmSimilar = null; toast(t("lm.signIn")); go("login"); return; }
  S._lmOpen = null; S._lmSimilar = null;
  S._lmClaim = { place, claim: null, busy: false, error: "", loading: true };
  render();
  const { ok, data } = await api("GET", "/landmarks/" + id + "/my-claim");
  S._lmClaim.loading = false;
  S._lmClaim.claim = ok ? data.claim : null;
  render();
}
function lmClaimClose() { S._lmClaim = null; render(); }

async function lmClaimSubmit() {
  const c = S._lmClaim;
  if (!c || c.busy) return;
  const phone = qs("lmc-phone").value.trim();
  const files = [...(qs("lmc-files").files || [])].slice(0, 5);
  if (phone.length < 6) { c.error = t("lm.needPhone"); return render(); }
  if (!files.length) { c.error = t("lm.needPhoto"); return render(); }
  c.busy = true; c.error = ""; render();
  const made = await api("POST", "/landmarks/" + c.place.id + "/claims", { role: qs("lmc-role").value, phone, note: qs("lmc-note").value.trim() || null });
  if (!made.ok) { c.busy = false; c.error = errMsg(made.data, t("lm.failed")); return render(); }
  c.error = await lmUploadProof(made.data.id, files);
  c.busy = false;
  c.claim = { id: made.data.id, status: "PENDING" };
  render();
}

/** The photos go one by one (shrunk first); returns an error text, or "" when all went. */
async function lmUploadProof(claimId, files) {
  for (const f of files) {
    try {
      const blob = await shrinkJpeg(f, 1800);
      const res = await fetch(API_BASE + "/landmarks/claims/" + claimId + "/files?name=" + encodeURIComponent(f.name || "proof.jpg"), { method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: "Bearer " + S.token }, body: blob });
      if (!res.ok) return errMsg(await res.json().catch(() => ({})), t("lm.photoFailed"));
    } catch (e) { return t("lm.photoFailed"); }
  }
  return "";
}

async function lmClaimWithdraw() {
  const c = S._lmClaim;
  if (!c || !c.claim) return;
  const { ok, data } = await api("POST", "/landmarks/claims/" + c.claim.id + "/withdraw");
  if (!ok) { c.error = errMsg(data, t("lm.failed")); return render(); }
  c.claim = null; render();
}

async function lmClaimResend() {
  const c = S._lmClaim;
  if (!c || !c.claim || c.busy) return;
  const files = [...(qs("lmc-files").files || [])].slice(0, 5);
  c.busy = true; c.error = ""; render();
  if (files.length) c.error = await lmUploadProof(c.claim.id, files);
  if (!c.error) {
    const { ok, data } = await api("POST", "/landmarks/claims/" + c.claim.id + "/resubmit", { note: (qs("lmc-note") && qs("lmc-note").value.trim()) || null });
    if (ok) c.claim = { ...c.claim, status: "PENDING" }; else c.error = errMsg(data, t("lm.failed"));
  }
  c.busy = false; render();
}

function landmarkClaimHtml() {
  const c = S._lmClaim;
  if (!c) return "";
  const p = c.place, cl = c.claim;
  let body;
  if (c.loading) body = spinner();
  else if (cl && cl.status === "PENDING") body = `<p>⏳ ${esc(t("lm.pending"))}</p><button class="btn ghost" onclick="lmClaimWithdraw()">${esc(t("lm.withdraw"))}</button>`;
  else if (cl && cl.status === "APPROVED") body = `<p>✅ ${esc(t("lm.approved"))}</p>`;
  else if (cl && cl.status === "NEEDS_INFO") body = `<p>❓ ${esc(t("lm.needsInfo"))}</p><p><b>${esc(cl.message || "")}</b></p>
      <div class="field"><label>${esc(t("lm.addPhotos"))}</label><input id="lmc-files" type="file" accept="image/*" multiple></div>
      <div class="field"><label>${esc(t("lm.note"))}</label><textarea id="lmc-note" rows="2" maxlength="600"></textarea></div>
      <button class="btn" ${c.busy ? "disabled" : ""} onclick="lmClaimResend()">${esc(t("lm.resend"))}</button>`;
  else body = `${cl && cl.status === "REJECTED" ? `<p class="error-banner">${esc(t("lm.rejected"))} ${esc(cl.message || "")}</p>` : ""}
      <p class="muted">${esc(t("lm.claimIntro"))}</p>
      <div class="field"><label>${esc(t("lm.role"))}</label><select id="lmc-role"><option value="MANAGER">${esc(t("lm.roleManager"))}</option><option value="OWNER">${esc(t("lm.roleOwner"))}</option><option value="AUTHORIZED">${esc(t("lm.roleAuthorized"))}</option></select></div>
      <div class="field"><label>${esc(t("lm.phone"))}</label><input id="lmc-phone" dir="ltr" inputmode="tel" placeholder="+963 9xx xxx xxx"></div>
      <div class="field"><label>${esc(t("lm.note"))}</label><textarea id="lmc-note" rows="2" maxlength="600" placeholder="مثال: أنا مدير المشفى منذ 2020"></textarea></div>
      <div class="field"><label>${esc(t("lm.photos"))}</label><input id="lmc-files" type="file" accept="image/*" multiple></div>
      <button class="btn" ${c.busy ? "disabled" : ""} onclick="lmClaimSubmit()">${esc(t("lm.send"))}</button>`;
  return `<div class="deals-intro" onclick="lmClaimClose()">
    <div class="deals-box lm-card" onclick="event.stopPropagation()" style="max-height:88vh;overflow:auto">
      <div class="lm-head"><span class="lm-ico" style="background:${esc(p.kind.color)}">${esc(p.kind.icon)}</span><div><h3>${esc(t("lm.claimTitle"))}</h3><small>${esc(p.name)}</small></div></div>
      ${c.error ? `<p class="error-banner">${esc(c.error)}</p>` : ""}
      ${body}
      <div class="lm-actions"><button class="btn ghost" onclick="lmClaimClose()">${esc(t("follow.close"))}</button></div>
    </div>
  </div>`;
}

/** Before a shop is registered: is there a public place of the same name close by? Then offer to claim it instead of a duplicate. */
async function lmCheckSimilar(name, lat, lng, address) {
  // with a pin: the same name close to it; without one: the same name and an address that does not contradict
  const params = new URLSearchParams({ name });
  if (lat != null && lng != null) { params.set("lat", lat); params.set("lng", lng); }
  if (address) params.set("address", address);
  const { ok, data } = await api("GET", "/landmarks/similar?" + params.toString());
  return ok && data.items ? data.items : [];
}

function landmarkSimilarHtml() {
  const m = S._lmSimilar;
  if (!m) return "";
  const first = m.items[0];
  return `<div class="deals-intro" onclick="S._lmSimilar=null;render()">
    <div class="deals-box lm-card" onclick="event.stopPropagation()">
      <div class="lm-head"><span class="lm-ico" style="background:#1b5fa6">${esc(first.kind.icon)}</span><div><h3>${esc(t("lm.similarTitle"))}</h3></div></div>
      <p>${esc(t("lm.similarText"))}</p>
      ${m.items.slice(0, 3).map((x) => `<p><b>${esc(x.kind.icon)} ${esc(x.name)}</b>${x.address ? `<br><small class="muted">${esc(x.address)}</small>` : ""}</p>`).join("")}
      <div class="lm-actions" style="flex-direction:column">
        <button class="btn" onclick="lmClaimFromSimilar(0)">${esc(t("lm.claimIt"))}</button>
        <button class="btn ghost" onclick="lmSimilarContinue()">${esc(t("lm.notSame"))}</button>
      </div>
    </div>
  </div>`;
}

async function lmClaimFromSimilar(i) {
  const x = S._lmSimilar && S._lmSimilar.items[i];
  if (!x) return;
  const { ok, data } = await api("GET", "/landmarks/" + x.id);
  if (!ok) return toast(t("lm.failed"));
  S._lmSimilarPlace = data;
  lmClaimOpen(x.id);
}
function lmSimilarContinue() { S._lmSimilarOk = true; S._lmSimilar = null; submitMerchantRegister(); }

function landmarkModalHtml() {
  const p = S._lmOpen;
  if (!p) return "";
  const phone = p.phone ? `<p>📞 <a href="tel:${esc(p.phone)}" dir="ltr">${esc(p.phone)}</a></p>` : "";
  return `<div class="deals-intro" onclick="lmClose()">
    <div class="deals-box lm-card" onclick="event.stopPropagation()">
      <div class="lm-head"><span class="lm-ico" style="background:${esc(p.kind.color)}">${esc(p.kind.icon)}</span><div><h3>${esc(p.name)}</h3><small>${esc(p.kind.name)}${p.sector ? " · " + esc(t(p.sector === "PUBLIC" ? "lm.public" : "lm.private")) : ""}</small></div></div>
      ${p.description ? `<p>${esc(p.description)}</p>` : ""}
      ${p.address ? `<p>📍 ${esc(p.address)}</p>` : ""}
      ${phone}
      ${p.claimable ? `<p class="lm-claim-note">🏥 ${esc(t("lm.claimable"))}</p>` : ""}
      <div class="lm-actions">
        ${p.claimable ? `<button class="btn outline" onclick="lmClaimOpen('${esc(p.id)}')">${esc(t("lm.claimBtn"))}</button>` : ""}
        <button class="btn" onclick="lmDirections('${esc(p.id)}')">🧭 ${esc(t("lm.directions"))}</button>
        <button class="btn ghost" onclick="lmClose()">${esc(t("follow.close"))}</button>
      </div>
    </div>
  </div>`;
}

function renderDiscoverMap() {
  const slot = document.getElementById("discover-map-slot");
  if (!slot || typeof L === "undefined") return;
  if (!S._map) {
    const el = document.createElement("div");
    el.style.cssText = "height:100%;width:100%";
    S._mapEl = el;
    const map = L.map(el, { attributionControl: false, zoomControl: false }).setView([DAMASCUS.lat, DAMASCUS.lng], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    L.control.attribution({ prefix: false }).addAttribution("© OpenStreetMap").addTo(map);
    L.control.zoom({ position: "topright" }).addTo(map);
    S._cluster = typeof L.markerClusterGroup === "function" ? L.markerClusterGroup({ maxClusterRadius: 50 }) : L.layerGroup();
    map.addLayer(S._cluster);
    S._lmLayer = L.layerGroup().addTo(map); // under the shops' pins
    map.on("click", () => clearSelectedMerchant()); // a touch on the empty map (a pin does not pass its touch on)
    S._userLayer = L.layerGroup().addTo(map);
    map.on("moveend", () => {
      lmSchedule();
      if (Date.now() < (S._ignoreMoveUntil || 0)) return;
      if (S._discover) S._discover.areaDirty = true;
      const btn = document.getElementById("area-btn");
      if (btn) btn.style.display = "block";
    });
    S._map = map;
    S._mapKey = "";
    lmSchedule();
  }
  slot.appendChild(S._mapEl); // re-parenting keeps the view, zoom and markers
  S._map.invalidateSize();
  syncMapMarkers();
}

// The chosen distance is drawn as a circle around the user, and the camera moves to frame it.
function syncRadiusLayer() {
  const d = S._discover;
  const map = S._map;
  const center = discoverCenter(d);
  const key = d.radiusKm && center ? `${d.radiusKm}|${center.lat}|${center.lng}` : "";
  if (key !== S._radiusDrawn) {
    S._radiusDrawn = key;
    if (S._radiusLayer) { map.removeLayer(S._radiusLayer); S._radiusLayer = null; }
    if (key) S._radiusLayer = L.circle([center.lat, center.lng], { radius: d.radiusKm * 1000, color: "#f48050", weight: 2, dashArray: "6 6", fillColor: "#f48050", fillOpacity: 0.06, interactive: false }).addTo(map);
  }
  if (!S._radiusFit) return;
  S._radiusFit = false;
  const sheetPx = sheetHeights()[S._sheet || "peek"];
  const pad = { paddingTopLeft: [20, 150], paddingBottomRight: [20, sheetPx + 20], animate: false };
  if (S._radiusLayer) {
    moveMap(() => map.fitBounds(S._radiusLayer.getBounds(), pad));
  } else if (center) {
    // "Any distance": frame the user together with every place on the map.
    const pts = (S._visible || []).flatMap(merchantMapPoints).map((m) => [m.latitude, m.longitude]);
    pts.push([center.lat, center.lng]);
    moveMap(() => map.fitBounds(L.latLngBounds(pts), { ...pad, maxZoom: 15 }));
  }
}

function syncMapMarkers() {
  const d = S._discover;
  const map = S._map;
  const located = (S._visible || []).flatMap(merchantMapPoints);

  syncRouteLayer();
  syncRadiusLayer();
  S._userLayer.clearLayers();
  if (d.userLoc) {
    L.circleMarker([d.userLoc.lat, d.userLoc.lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#1e6fe0", fillOpacity: 1 }).addTo(S._userLayer).bindPopup("موقعك");
  }
  if (d.searchCenter && (!d.userLoc || d.searchCenter.lat !== d.userLoc.lat || d.searchCenter.lng !== d.userLoc.lng)) {
    L.circleMarker([d.searchCenter.lat, d.searchCenter.lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#397d2e", fillOpacity: 1 }).addTo(S._userLayer).bindPopup(esc(d.searchLabel || t("location.title")));
  }

  const key = located.map((m) => `${m.id}:${m._mapPlaceId}`).join(",") + "|" + (d.selectedId || "");
  if (key !== S._mapKey) {
    S._mapKey = key;
    S._cluster.clearLayers();
    located.forEach((m) => {
      const hasDiscount = (m.discounts || []).length > 0;
      const selected = d.selectedId === m.id;
      // the pin carries the shop's logo, or the first letter of its name; a shop with a discount wears a small tag on top
      const size = selected ? 46 : 38;
      const bg = selected ? "#111" : hasDiscount ? "#f48050" : "#8a7a78";
      const inner = m.avatarUrl
        ? `<img src="${esc(m.avatarUrl)}" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;transform:rotate(45deg);background:#fff">`
        : `<span style="transform:rotate(45deg);font-weight:800;font-size:${selected ? 19 : 16}px;line-height:1">${esc((m.businessName || "?").trim().slice(0, 1).toUpperCase())}</span>`;
      const badge = hasDiscount ? `<span style="position:absolute;top:-9px;right:-9px;width:20px;height:20px;border-radius:50%;background:#ffb300;color:#111;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:11px;box-shadow:0 2px 5px rgba(0,0,0,.4);z-index:2">🏷️</span>` : "";
      const icon = L.divIcon({
        className: "",
        html: `<div style="position:relative;width:${size}px;height:${size}px"><div style="background:${bg};color:#fff;width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;box-shadow:0 3px 8px rgba(0,0,0,.4);border:3px solid ${bg}">${inner}</div>${badge}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size],
      });
      L.marker([m.latitude, m.longitude], { icon, zIndexOffset: selected ? 1000 : 0, title: [m.businessName, m.branchName || m.address].filter(Boolean).join(" — ") }).on("click", () => selectMerchant(m.id)).addTo(S._cluster);
    });
    // Nothing known about the user yet: open on their chosen city, else on Aleppo where the shops are.
    // Framing every merchant at once zoomed out to the whole region (design phase 2, 2026-12-21).
    if (!d.userLoc && located.length && !S._fitted) {
      S._fitted = true;
      const c = d.cityCenter || { lat: 36.2021, lng: 37.1343 };
      moveMap(() => map.setView([c.lat, c.lng], d.cityCenter ? 13 : 12, { animate: false }));
    }
  }
  if (d.userLoc && !S._centeredUser) {
    S._centeredUser = true;
    moveMap(() => map.setView([d.userLoc.lat, d.userLoc.lng], 14, { animate: false }));
  }
}

function flattenCategories(cats) {
  const out = [];
  for (const c of cats) { out.push(c); for (const ch of c.children || []) out.push(ch); }
  return out;
}

/** The public places a search found, above the shops: a tap goes to the place on the map. */
function placeRowsHtml(d) {
  const places = d.query && d.query.trim() ? (d.lmResults || []).slice(0, 6) : [];
  if (!places.length) return "";
  return `<div class="muted place-rows-head">${esc(t("sr.places"))}</div>` + places.map((p) => `
    <div class="card place-card clickable" onclick="flyToPlace('${p.id}')">
      <div class="title-line"><div style="display:flex;align-items:center;gap:10px;min-width:0">
        <span class="place-ico" style="background:${esc(p.kind.color)}">${esc(p.kind.icon)}</span>
        <div style="min-width:0"><strong>${esc(p.name)}</strong><p class="muted" style="margin:0">${esc(p.kind.name)}${p.address ? " · " + esc(p.address) : ""}</p></div>
      </div>${p.distanceKm != null ? `<span class="badge neutral">${p.distanceKm < 1 ? Math.round(p.distanceKm * 1000) + " " + esc(t("unit.m")) : p.distanceKm.toFixed(1) + " " + esc(t("unit.km"))}</span>` : ""}</div>
    </div>`).join("");
}

function merchantRowHtml(m) {
  const saved = S._discover && S._discover.favIds.includes(m.id);
  const selected = S._discover && S._discover.selectedId === m.id;
  const hasCoords = m.latitude != null && m.longitude != null;
  return `
    <div class="card place-card clickable ${selected ? "selected" : ""}" aria-label="${esc(m.businessName)}" onclick="go('merchantDetail', {merchantId:'${m.id}'})">
      <div class="title-line">
        <div style="display:flex;align-items:center;gap:10px;min-width:0">
          ${avatarHtml(m.avatarUrl, m.businessName)}
          <div style="min-width:0"><strong>${esc(m.businessName)}</strong><p class="muted" style="margin:0">${esc(catName(m.category))}${m.branchName ? " · 🏬 " + esc(m.branchName) : ""}${m.address ? " · " + esc(m.address) : ""}</p></div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          ${m.distanceKm != null ? `<span class="badge neutral">${m.distanceKm < 1 ? Math.round(m.distanceKm * 1000) + " " + esc(t("unit.m")) : m.distanceKm.toFixed(1) + " " + esc(t("unit.km"))}</span>` : ""}
          <button class="heart ${saved ? "on" : ""}" title="${esc(t("card.save"))}" onclick="event.stopPropagation();toggleFav('${m.id}')">${saved ? "♥" : "♡"}</button>
        </div>
      </div>
      <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px">
        ${openBadge(m.openStatus)}
        ${(m.discounts || []).map((dc) => `<span class="badge info offer-badge" onclick="event.stopPropagation();go('offerDetail',{merchantId:'${m.id}',offerId:'${dc.id}'})">🏷️ ${esc(dc.title)} — ${dc.percent}%${dc.peopleLeft != null ? " · " + esc(t("disc.placesLeftShort", { n: dc.peopleLeft })) : ""}${dc.endDate ? ` · ⏳ ${countdownHtml(dc.endDate)}` : ""}</span>`).join("")}
      </div>
      <div class="place-card-actions">
        ${hasCoords ? `<button class="btn small outline" style="width:auto" onclick="event.stopPropagation();startRoute('${m.id}')">${esc(t("card.directions"))}</button>` : ""}
      </div>
    </div>`;
}

async function loadCategories() {
  const { ok, data } = await api("GET", "/categories?lang=" + LANG);
  S._discover.categories = ok ? data : [];
}

/* ---- saved places ---- */

async function loadFavIds() {
  if (!S.token) return;
  const { ok, data } = await api("GET", "/favorites/ids");
  if (ok && S._discover) { S._discover.favIds = data; render(); }
}

async function toggleFav(id) {
  if (!S.token) return go("login");
  const d = discoverState();
  const saved = d.favIds.includes(id);
  d.favIds = saved ? d.favIds.filter((x) => x !== id) : [...d.favIds, id]; // optimistic
  render();
  const { ok } = await api(saved ? "DELETE" : "PUT", "/favorites/" + id);
  if (!ok) { d.favIds = saved ? [...d.favIds, id] : d.favIds.filter((x) => x !== id); render(); }
  if (S._favorites) S._favorites = null;
}

function screenFavorites() {
  if (!S._favorites) { S._favorites = { loading: true }; loadFavorites(); }
  const f = S._favorites;
  if (f.loading) return backRow() + spinner();
  return `
    ${backRow()}
    <h1 class="screen-title">أماكني المحفوظة</h1>
    ${f.list.length === 0 ? `<div class="empty-state">لم تحفظ أي مكان بعد — اضغط ♡ على أي محل</div>` : f.list.map(merchantRowHtml).join("")}
  `;
}
async function loadFavorites() {
  const { ok, data } = await api("GET", "/favorites");
  S._favorites = { loading: false, list: ok ? data : [] };
  render();
}

/* ---- guests: everything account-bound explains itself instead of failing ---- */

function guestPrompt(tab) {
  const icons = { card: "💳", cart: "🛒", orders: "📦", profile: "👤" };
  const perks = { card: 3, cart: 2, orders: 2, profile: 3 }[tab];
  return `
    <div class="guest-prompt">
      <div class="guest-ico">${icons[tab]}</div>
      <h1 class="screen-title" style="margin:0">${esc(t(`guest.${tab}.title`))}</h1>
      <p class="screen-sub">${esc(t(`guest.${tab}.sub`))}</p>
      <ul>${Array.from({ length: perks }, (_, i) => `<li>✓ ${esc(t(`guest.${tab}.p${i + 1}`))}</li>`).join("")}</ul>
      <button class="btn" onclick="go('login')">${esc(t("guest.login"))}</button>
      <div style="height:10px"></div>
      <button class="btn outline" onclick="go('register')">${esc(t("guest.register"))}</button>
    </div>`;
}

/* ---- Cart tab ---- */

function tabCart() {
  if (!S._cart) { S._cart = { loading: true }; loadCart(); }
  const c = S._cart;
  if (c.loading) return `<h1 class="screen-title">سلتي</h1>${spinner()}`;
  const items = c.items || [];
  return `
    <h1 class="screen-title">سلتي</h1>
    ${items.length === 0 ? `<div class="empty-state cart-empty"><span class="cart-empty-ico"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h2.6l2.3 11.2a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2l1.7-7.3H6.2"/></svg></span><div>سلتك فارغة</div><button class="btn" onclick="openStore()">${esc(t("cart.browse"))}</button></div>` : items.map(cartItemHtml).join("")}
    ${items.length > 0 ? `
      ${(c.shipping || []).filter((x) => x.methods.length).map((x) => shipChoiceHtml(x, items)).join("")}
      ${(c.payments || []).map((x) => payChoiceHtml(x, items)).join("")}
      ${needsAddress(c) ? addressFormHtml() : ""}
      <div class="divider"></div>
      ${shipTotal(c) > 0 ? `<div class="title-line"><span>${esc(t("ship.title"))}</span><span class="price">${fmt(shipTotal(c))}</span></div>` : ""}
      <div class="title-line"><strong>الإجمالي</strong><span class="price" style="color:var(--primary)">${fmt(c.totalCents + shipTotal(c))}</span></div>
      <p class="muted">بعد التحويل، أدخل رقم العملية في تفاصيل الطلب ليؤكد صاحب المتجر وصول المبلغ.</p>
      <div style="height:10px"></div>
      <button class="btn" onclick="doCheckout()">إتمام الطلب</button>
    ` : ""}
    ${errorBanner()}
  `;
}

/** True unless every shop in the cart was chosen as a pickup: then the order needs an address to go to. */
function needsAddress(c) {
  const pick = S._shipPick || {};
  const shops = [...new Set((c.items || []).map((i) => i.product.merchant.id))];
  return shops.some((id) => {
    const group = (c.shipping || []).find((x) => x.merchantId === id);
    const m = group && group.methods.find((mm) => mm.id === pick[id]);
    return !m || m.kind !== "PICKUP";
  });
}
function addrGet() {
  if (!S._addr) { try { S._addr = JSON.parse(localStorage.getItem("dlk-addr") || "null"); } catch (e) { S._addr = null; } }
  return S._addr || { text: "", phone: "" };
}
function addrSet(k, v) {
  S._addr = Object.assign(addrGet(), { [k]: v });
  try { localStorage.setItem("dlk-addr", JSON.stringify(S._addr)); } catch (e) { /* only a convenience */ }
}
function addressFormHtml() {
  const a = addrGet();
  return `<div class="card"><div class="section-title" style="margin-top:0">📍 ${esc(t("addr.title"))}</div>
    <textarea rows="2" placeholder="${esc(t("addr.ph"))}" oninput="addrSet('text',this.value)">${esc(a.text)}</textarea>
    <input type="tel" inputmode="tel" placeholder="${esc(t("addr.phone"))}" value="${esc(a.phone)}" oninput="addrSet('phone',this.value)" style="margin-top:8px"></div>`;
}

/** What the chosen shipping methods cost, all shops together. */
function shipTotal(c) {
  const pick = S._shipPick || {};
  return (c.shipping || []).reduce((sum, x) => sum + ((x.methods.find((m) => m.id === pick[x.merchantId]) || {}).costCents || 0), 0);
}

function pickShip(merchantId, methodId) {
  S._shipPick = S._shipPick || {};
  S._shipPick[merchantId] = methodId;
  render();
}

const PAYMENT_LABELS = { COD: "الدفع عند الاستلام", BANK_ALSHAM: "بنك الشام", SYRIATEL: "سيرياتل كاش", MTN: "MTN كاش" };
function pickPayment(merchantId, method) { S._paymentPick = S._paymentPick || {}; S._paymentPick[merchantId] = method; render(); }
function payChoiceHtml(x, items) {
  const shop = (items.find((i) => i.product.merchant.id === x.merchantId) || { product: { merchant: { businessName: "" } } }).product.merchant.businessName;
  const choices = x.methods || ["COD"], picked = (S._paymentPick || {})[x.merchantId] || "COD";
  return `<div class="card"><div class="section-title" style="margin-top:0">💳 طريقة الدفع · ${esc(shop)}</div>${choices.map((m) => `<label class="ship-opt ${picked === m ? "on" : ""}"><input type="radio" name="pay-${x.merchantId}" ${picked === m ? "checked" : ""} onchange="pickPayment('${x.merchantId}','${m}')"><span>${esc(payLabel(m))}</span></label>`).join("")}<p class="muted">${esc(t("paym.direct"))}</p></div>`;
}

function shipChoiceHtml(x, items) {
  const shop = (items.find((i) => i.product.merchant.id === x.merchantId) || { product: { merchant: { businessName: "" } } }).product.merchant.businessName;
  const pick = (S._shipPick || {})[x.merchantId];
  return `
    <div class="card ship-choice">
      <div class="section-title" style="margin-top:0">🚚 ${esc(t("ship.chooseFor", { shop }))}</div>
      ${x.methods.map((m) => `<label class="ship-opt ${pick === m.id ? "on" : ""}"><input type="radio" name="ship-${x.merchantId}" ${pick === m.id ? "checked" : ""} onchange="pickShip('${x.merchantId}','${m.id}')"><span>${esc(m.name)}</span><b>${m.costCents ? fmt(m.costCents) : esc(t("ship.free"))}</b></label>`).join("")}
    </div>`;
}

function cartItemHtml(i) {
  const discounted = i.unitPriceCents < i.regularPriceCents;
  return `
    <div class="card">
      <div class="title-line">
        <strong>${esc(i.product.name)}</strong>
        <button class="link-btn" style="padding:0" onclick="removeCartItem('${i.id}')">حذف</button>
      </div>
      <p class="muted">${esc(i.product.merchant.businessName)}</p>
      <p>${discounted ? `<span class="price strike">${fmt(i.regularPriceCents)}</span> <span class="price" style="color:var(--primary)">${fmt(i.unitPriceCents)}</span>` : `<span class="price">${fmt(i.unitPriceCents)}</span>`}</p>
      <div class="list-row" style="margin-top:8px">
        <div class="stepper qty-stepper">
          <button aria-label="${esc(t("qty.less"))}" onclick="changeCartQty('${i.id}', ${i.quantity - 1})">−</button>
          <span>${i.quantity}</span>
          <button aria-label="${esc(t("qty.more"))}" onclick="changeCartQty('${i.id}', ${i.quantity + 1})">+</button>
        </div>
        <span class="price">${fmt(i.lineTotalCents)}</span>
      </div>
    </div>`;
}

async function loadCart() {
  const { ok, data } = await api("GET", "/cart");
  S._cart = { loading: false, items: ok ? data.items : [], shipping: ok ? data.shipping || [] : [], payments: ok ? data.payments || [] : [], totalCents: ok ? data.totalCents : 0 };
  // a shop with a single method needs no choosing
  S._shipPick = S._shipPick || {};
  (S._cart.shipping || []).forEach((x) => { if (x.methods.length === 1) S._shipPick[x.merchantId] = x.methods[0].id; });
  S._paymentPick = S._paymentPick || {};
  (S._cart.payments || []).forEach((x) => { if (!x.methods.includes(S._paymentPick[x.merchantId])) S._paymentPick[x.merchantId] = "COD"; });
  render();
}

async function removeCartItem(id) {
  await api("DELETE", "/cart/items/" + id);
  loadCart();
}
async function changeCartQty(id, qty) {
  if (qty <= 0) return removeCartItem(id);
  await api("PATCH", "/cart/items/" + id, { quantity: qty });
  loadCart();
}
async function addToCart(productId, quantity) {
  const { ok, data } = await api("POST", "/cart/items", { productId, quantity });
  return { ok, data };
}

async function doCheckout() {
  const pick = S._shipPick || {};
  const missing = ((S._cart && S._cart.shipping) || []).some((x) => x.methods.length && !x.methods.some((m) => m.id === pick[x.merchantId]));
  if (missing) { S.error = t("ship.pickAll"); return render(); }
  const addr = addrGet();
  const withAddress = needsAddress(S._cart || {});
  if (withAddress && (addr.text.trim().length < 5 || addr.phone.trim().length < 6)) { S.error = t("addr.need"); return render(); }
  const shipping = {};
  ((S._cart && S._cart.shipping) || []).forEach((x) => { if (pick[x.merchantId]) shipping[x.merchantId] = pick[x.merchantId]; });
  S.busy = true; render();
  const paymentMethods = {};
  ((S._cart && S._cart.payments) || []).forEach((x) => { paymentMethods[x.merchantId] = (S._paymentPick || {})[x.merchantId] || "COD"; });
  const { ok, data } = await api("POST", "/cart/checkout", withAddress ? { shipping, paymentMethods, address: addr.text.trim(), phone: addr.phone.trim() } : { shipping, paymentMethods });
  S.busy = false;
  if (ok) {
    S._cart = null;
    S._orders = null;
    S.homeTab = "orders";
    render();
  } else {
    S.error = errMsg(data, "تعذّر إتمام الطلب");
    S._cart.loading = false;
    render();
  }
}

/* ---- Orders tab ---- */

function tabOrders() {
  if (!S._orders) { S._orders = { loading: true }; loadOrders(); }
  const o = S._orders;
  if (o.loading) return `<h1 class="screen-title">طلباتي</h1>${spinner()}`;
  const list = o.list || [];
  return `
    <h1 class="screen-title">طلباتي</h1>
    ${(o.won || []).map((w) => `<div class="card clickable auc-won" onclick="go('productDetail',{productId:'${w.product.id}'})"><div class="title-line"><strong>🎉 ${esc(w.product.name)}</strong><span class="price">${fmt(w.currentBidCents)}</span></div><p class="muted">${esc(t("auc.wonList"))}</p></div>`).join("")}
    ${list.length === 0 ? `<div class="empty-state">لا توجد لديك طلبات بعد</div>` : list.map((ord) => `
      <div class="card clickable" onclick="go('orderDetail', {orderId:'${ord.id}'})">
        <div class="title-line"><strong>${esc(ord.orderNumber)}</strong>${orderBadge(ord.status)}</div>
        <p class="muted">${esc(ord.merchant ? ord.merchant.businessName : "")}</p>
        <p class="price">${fmt(ord.totalCents)}</p>
      </div>`).join("")}
  `;
}

async function loadOrders() {
  const [{ ok, data }, won] = await Promise.all([api("GET", "/orders/mine"), api("GET", "/auctions/won/list")]);
  S._orders = { loading: false, list: ok ? data : [], won: won.ok ? won.data : [] };
  render();
}

/* ---- Accountant: money movement and stock for any signed-in account ---- */
/* ---- The three sections (accounting, auto-responder, HR) work like small sites of their own: a tab bar whose first tab is a home page that is always there ---- */

const SITES = {
  accounting: { icon: "🧮", tabs: ["summary", "reports", "entry", "recurring", "sale", "purchases", "parties", "invoices", "stock", "locations", "tax", "statements"], art: ["bars", "receipt", "stock"], features: ["📒", "📦", "🧾", "📊"], details: 4 },
  responder: { icon: "🤖", tabs: ["overview", "channels", "rules", "chats", "inbox", "schedule"], art: ["chat", "orbit", "ai"], features: ["💬", "⚙️", "✨", "📥"], details: 4 },
  hr: { icon: "👥", tabs: [], art: ["team", "payslip", "calendar"], features: ["🕒", "🏖️", "💵", "🤝"] },
};
function siteTab(kind) { return (S._site && S._site[kind]) || "home"; }
function setSiteTab(kind, tab) {
  S._site = S._site || {}; S._site[kind] = tab;
  if (kind === "responder" && tab !== "home" && S._resp) S._resp.tab = tab;
  S.error = null; render(); window.scrollTo(0, 0);
}
function siteShell(kind, active, body) {
  const cfg = SITES[kind];
  const tabIds = kind === "hr" ? hrTabs() : kind === "accounting" ? accTabs() : cfg.tabs;
  const tabs = [["home", t("site.tab.home")], ["prices", t("site.tab.prices")], ...tabIds.map((id) => [id, t("site." + kind + ".tab." + id)])];
  return `<div class="site site-${kind}">
    <div class="site-bar"><span class="site-logo">${cfg.icon}</span><b>${esc(t("sec." + kind + ".kicker"))}</b></div>
    ${kind === "accounting" && S.token ? staffSwitcherHtml() : ""}
    ${tabs.length ? `<nav class="site-tabs">${tabs.map(([id, label]) => `<button class="${id === active ? "on" : ""}" onclick="setSiteTab('${kind}','${id}')">${esc(label)}</button>`).join("")}</nav>` : ""}
    ${body}
  </div>`;
}
/* ---- A section's own prices page: the plans side by side, monthly or yearly, the one people pick most marked ---- */
const SITE_SERVICES = { accounting: ["ACCOUNTING"], hr: ["HR"], responder: ["RESPONDER_BASIC", "RESPONDER_MERCHANT", "RESPONDER_CUSTOMER"] };
function sitePlans(kind) {
  const groups = (S._sitePrices && S._sitePrices.catalog && S._sitePrices.catalog.services) || [];
  for (const service of SITE_SERVICES[kind]) {
    const group = groups.find((g) => g.service === service);
    if (group && group.plans.length) return group.plans;
  }
  return [];
}
async function loadSitePrices() {
  const { ok, data } = await api("GET", "/plans/catalog");
  S._sitePrices = { loading: false, catalog: ok ? data : null };
  render();
}
const isYearly = (plan) => plan.durationDays >= 360;
function sitePricesHtml(kind) {
  if (!S._sitePrices) { S._sitePrices = { loading: true }; loadSitePrices(); }
  if (S._sitePrices.loading) return skeleton("list", 3);
  const all = sitePlans(kind);
  if (!all.length) return `<div class="empty-state">${esc(t("pricing.empty"))}</div>`;
  const monthly = all.filter((p) => !isYearly(p)), yearly = all.filter(isYearly);
  const byPrice = (a, b) => (a.priceCredits ?? 0) - (b.priceCredits ?? 0);
  // how much a year saves against twelve months of the plan at the same place in the list
  const saving = (() => {
    const m = [...monthly].sort(byPrice), y = [...yearly].sort(byPrice);
    let best = 0;
    y.forEach((plan, i) => { const per = m[i]?.priceCredits; if (per && plan.priceCredits != null) best = Math.max(best, Math.round((1 - plan.priceCredits / (per * 12)) * 100)); });
    return best;
  })();
  // a toggle when both lengths have several plans; otherwise every plan is shown together
  const toggle = monthly.length > 1 && yearly.length > 1;
  const period = toggle ? ((S._site && S._site[kind + "Period"]) || "month") : "all";
  const shown = period === "all" ? all : period === "year" ? yearly : monthly;
  // the admin's pick; else the middle of three or more; with only a month and a year, the year is marked as the better deal
  const marked = shown.find((p) => p.featured) || (shown.length >= 3 ? [...shown].sort(byPrice)[Math.floor(shown.length / 2)] : null);
  const bestValue = !marked && saving > 0 ? shown.find(isYearly) : null;
  const featuredId = (marked || bestValue || {}).id;
  // the length is in the toggle or the price line, so it leaves the name; when the names are then the same, the card is named by its length
  const bare = (plan) => planNameInLang(plan.name).replace(/\s*[(\-—–]\s*(شهري|سنوي|monthly|yearly|annual)\s*\)?\s*$/i, "").trim();
  const sameNames = new Set(shown.map(bare)).size < shown.length;
  const nameOf = (plan) => sameNames ? t(isYearly(plan) ? "prices.yearly" : "prices.monthly") : bare(plan);
  // a plan without its own list shows what the section offers
  const sectionFeats = SITES[kind].features.map((_, n) => ({ text: t("sec." + kind + ".f" + (n + 1) + ".t"), included: true }));
  const trial = Math.max(0, ...all.map((p) => p.trialDays || 0));
  const card = (plan) => {
    const hot = plan.id === featuredId;
    const perMonth = isYearly(plan) && plan.priceCredits ? usd(Math.round(plan.priceCredits / 12)) : "";
    const label = !S.token ? t("prices.startNow") : plan.trialDays > 0 ? t("prices.startTrial") : t("prices.choose");
    const feats = (plan.features || []).length ? plan.features : sectionFeats;
    const included = feats.filter((f) => f.included), excluded = feats.filter((f) => !f.included);
    return `<article class="price-card${hot ? " hot" : ""}">
      ${hot ? `<span class="price-ribbon">${esc(t(plan === bestValue ? "prices.bestValue" : "prices.popular"))}</span>` : ""}
      <h3>${esc(nameOf(plan))}</h3>
      ${plan.description ? `<p class="price-desc">${esc(plan.description)}</p>` : ""}
      <div class="price-amount">
        ${plan.discountPercent > 0 && plan.originalPriceCredits ? `<s>${esc(usd(plan.originalPriceCredits))}</s>` : ""}
        <b>${esc(planPriceText(plan))}</b><span>/ ${esc(t(isYearly(plan) ? "pricing.year" : "pricing.month"))}</span>
      </div>
      ${perMonth ? `<p class="price-per">${esc(t("prices.perMonth", { price: perMonth }))}</p>` : ""}
      ${plan.discountPercent > 0 ? `<span class="badge success">${esc(t("pricing.discountOff", { n: plan.discountPercent }))}</span>` : ""}
      ${plan.trialDays > 0 ? `<p class="price-trial">${esc(t("pricing.trial", { n: plan.trialDays }))}</p>` : ""}
      <button class="btn ${hot ? "" : "outline"}" ${S.busy || plan.priceCredits === null ? "disabled" : ""} onclick="sitePickPlan('${kind}','${plan.id}')">${esc(label)}</button>
      ${included.length || excluded.length ? `<ul class="price-feats">${included.map((f) => `<li>${esc(f.text)}</li>`).join("")}${excluded.map((f) => `<li class="off">${esc(f.text)}</li>`).join("")}</ul>` : ""}
    </article>`;
  };
  return `<section class="prices">
    <div class="prices-head">
      <h2>${esc(t("prices.title"))}</h2>
      <p>${esc(trial > 0 ? t("prices.subTrial", { n: trial }) : t("prices.sub"))}</p>
      ${toggle ? `<div class="price-switch">
        <button class="${period === "month" ? "on" : ""}" onclick="setSitePeriod('${kind}','month')">${esc(t("prices.monthly"))}</button>
        <button class="${period === "year" ? "on" : ""}" onclick="setSitePeriod('${kind}','year')">${esc(t("prices.yearly"))}${saving > 0 ? ` <small>${esc(t("prices.save", { n: saving }))}</small>` : ""}</button>
      </div>` : saving > 0 ? `<p class="price-save-note">${esc(t("prices.yearSaves", { n: saving }))}</p>` : ""}
    </div>
    <div class="price-grid">${freePlanCardHtml(kind)}${shown.map(card).join("")}</div>
    <p class="prices-foot">${esc(t("prices.foot"))}</p>
  </section>${errorBanner()}`;
}
/** A section's free plan that never ends (owner 2026-12-04): small limits, nothing to buy. An account without a paid plan is on it. */
function freePlanCardHtml(kind) {
  const cat = (S._sitePrices && S._sitePrices.catalog) || {};
  let included = [], excluded = [], desc = "";
  if (kind === "responder") {
    const free = cat.responderFree;
    if (!free) return "";
    const l = free.limits || {}, n = free.maxConnections;
    desc = t("prices.free.desc");
    included = [
      n === 1 ? t("prices.free.oneConnection") : n == null ? t("prices.free.anyConnections") : t("prices.free.connections", { n }),
      l.repliesPerMonth == null ? t("prices.free.repliesAny") : t("prices.free.replies", { n: l.repliesPerMonth }),
      l.rules == null ? t("prices.free.rulesAny") : t("prices.free.rules", { n: l.rules }),
      l.posts == null ? t("prices.free.postsAny") : t("prices.free.posts", { n: l.posts }),
      ...(l.welcome === false ? [] : [t("prices.free.welcome")]),
    ];
    excluded = [t("prices.free.noAi"), ...(l.broadcasts ? [] : [t("prices.free.noBroadcasts")]), ...(l.flows ? [] : [t("prices.free.noFlows")])];
  } else if (kind === "accounting") {
    const free = cat.accountingFree;
    if (!free) return "";
    desc = t("prices.free.accDesc");
    included = [free.operationsPerMonth == null ? t("prices.free.opsAny") : t("prices.free.ops", { n: free.operationsPerMonth }), t("prices.free.accBasics")];
    excluded = [...(free.invoiceScan ? [] : [t("prices.free.noScan")]), ...(free.export ? [] : [t("prices.free.noExport")]), t("prices.free.noStaff")];
  } else if (kind === "hr") {
    const free = cat.hrFree;
    if (!free) return "";
    desc = t("prices.free.hrDesc");
    included = [free.maxEmployees == null ? t("prices.free.employeesAny") : t("prices.free.employees", { n: free.maxEmployees }), t("prices.free.hrBasics")];
  } else return "";
  included.push(t("prices.free.noEnd"));
  const label = !S.token ? t("prices.startNow") : t("prices.free.start");
  const action = !S.token ? "go('register')" : siteCta(kind)[0].action;
  return `<article class="price-card">
      <h3>${esc(t("prices.free.name"))}</h3>
      <p class="price-desc">${esc(desc)}</p>
      <div class="price-amount"><b>${esc(t("pricing.usd", { n: 0 }))}</b><span>/ ${esc(t("prices.free.forever"))}</span></div>
      <button class="btn outline" onclick="${action}">${esc(label)}</button>
      <ul class="price-feats">${included.map((f) => `<li>${esc(f)}</li>`).join("")}${excluded.map((f) => `<li class="off">${esc(f)}</li>`).join("")}</ul>
    </article>`;
}
function setSitePeriod(kind, period) { S._site = S._site || {}; S._site[kind + "Period"] = period; render(); }
/** The button on a plan: a guest creates an account first; the responder buys through its own plans, the others through billing. */
async function sitePickPlan(kind, id) {
  if (!S.token) return go("register");
  const plan = sitePlans(kind).find((p) => p.id === id);
  if (!plan || S.busy) return;
  if (kind === "responder") {
    if (!S._resp || S._resp.loading) { S._resp = { loading: true, tab: "overview" }; await loadResponder(); }
    const went = await respChoosePlan(id);
    if (went !== "pay" && !S.error) setSiteTab("responder", "overview");
    return;
  }
  await startServicePlan(plan.id, plan.service, plan.source, plan.priceCredits === 0, plan.trialDays);
}

/** The main buttons of a site's home page, for whoever is looking (a guest, or someone signed in). */
function siteCta(kind) {
  if (!S.token) return [{ label: t("site.login"), action: "go('login')" }, { label: t("site.register"), action: "go('register')", outline: true }];
  if (kind === "hr") {
    // from the account's real HR records: its first tab, or the plans page when nothing makes a section relevant yet
    const first = hrTabs()[0];
    return [first ? { label: t("site.open.hr"), action: `setSiteTab('hr','${first}')` } : { label: t("hr.getPlan"), action: "S._allPlans=null;go('allPlans')" }];
  }
  return [{ label: t("site.open." + kind), action: `setSiteTab('${kind}','${kind === "accounting" ? accTabs()[0] : SITES[kind].tabs[0]}')` }];
}
const siteButtons = (list) => list.map((b) => `<button class="btn ${b.outline ? "outline" : ""}" onclick="${b.action}">${esc(b.label)}</button>`).join("");

/** The moving pictures of the slides: small scenes made of HTML and CSS (they replay each time their slide comes round). */
function siteArt(kind, i) {
  const x = (k) => esc(t("site.art." + k));
  // every slide is a photo that shows what its text says, with a small label from the product laid over it
  const photo = (file, inner = "") => `<div class="art art-photo"><img src="/app/img/${file}_photo.jpg" alt="" loading="lazy" decoding="async">${inner}</div>`;
  const chip = (cls, html) => `<span class="ph-chip ${cls}">${html}</span>`;
  switch (SITES[kind].art[i]) {
    case "chat": return photo("responder_night", chip("tl", x("chat1")) + chip("br pri", x("chat2")));
    case "orbit": return photo("responder_devices");
    case "ai": return photo("responder_owner", `<div class="ph-row">${chip("", x("kw1"))}${chip("", x("kw2"))}${chip("", x("kw3"))}</div>`);
    case "bars": return photo("accounting_exec", chip("tl good", x("net") + " + 1,250"));
    case "receipt": return photo("accounting_scan", chip("tl", x("invoice") + " 86.40") + '<span class="ph-scan"></span>');
    case "stock": return photo("accounting_stock", chip("tl low", x("item3") + " · " + x("low")));
    case "team": return photo("hr_team", chip("tl good", "✓ " + x("present") + " 5/5"));
    case "payslip": return photo("hr_payroll", chip("tl good", x("netpay") + " 1,840"));
    default: return photo("hr_leave", chip("tl good", x("leave") + " ✓"));
  }
}
/** A site's home page: the moving slides, a few figures, what it offers, how it works, common questions, and the button again. */
function siteLanding(kind) {
  const k = "site." + kind + ".", ctas = siteButtons(siteCta(kind));
  const slides = [0, 1, 2].map((i) => `<div class="site-slide ${i === 0 ? "on" : ""}">
      ${siteArt(kind, i)}
      <div class="site-slide-text"><h2>${esc(t(k + "slide" + (i + 1) + ".t"))}</h2><p>${esc(t(k + "slide" + (i + 1) + ".d"))}</p><div class="site-actions">${ctas}</div></div>
    </div>`).join("");
  return `
    <section class="site-slider" data-i="0">${slides}<div class="site-dots">${[0, 1, 2].map((i) => `<button class="${i === 0 ? "on" : ""}" onclick="siteSlideTo(this,${i})" aria-label="${i + 1}"></button>`).join("")}</div></section>
    ${(() => {
      if (S._actAs || !["accounting", "responder", "hr"].includes(kind)) return "";
      // every paid section has a free plan that never ends (owner 2026-12-04: no free trial months any more)
      const title = t("site.offerTitle");
      return `<div class="site-offer" role="button" style="cursor:pointer" onclick="setSiteTab('${kind}','prices')"><span aria-hidden="true">🎁</span><div><b>${esc(title)}</b><small>${esc(t("site.offerSub"))}</small></div><span class="site-offer-go">${esc(t("prices.see"))} ‹</span></div>`;
    })()}
    <div class="site-stats">${[1, 2, 3].map((n) => `<div><b>${esc(t(k + "st" + n + ".n"))}</b><span>${esc(t(k + "st" + n + ".l"))}</span></div>`).join("")}</div>
    <h2 class="site-h">${esc(t("site.featuresTitle"))}</h2>
    <div class="site-grid">${SITES[kind].features.map((icon, n) => `<div class="site-feat"><span>${icon}</span><b>${esc(t("sec." + kind + ".f" + (n + 1) + ".t"))}</b><p>${esc(t("sec." + kind + ".f" + (n + 1) + ".d"))}</p></div>`).join("")}</div>
    ${SITES[kind].details ? `<h2 class="site-h">${esc(t("site.detailsTitle"))}</h2>
    <div class="site-details">${Array.from({ length: SITES[kind].details }, (_, n) => `<div class="site-detail"><span>${SITES[kind].features[n]}</span><div><b>${esc(t(k + "d" + (n + 1) + ".t"))}</b><ul>${[1, 2, 3].map((m) => `<li>${esc(t(k + "d" + (n + 1) + ".b" + m))}</li>`).join("")}</ul></div></div>`).join("")}</div>` : ""}
    <h2 class="site-h">${esc(t("site.stepsTitle"))}</h2>
    <ol class="site-steps">${[1, 2, 3].map((n) => `<li><span>${n}</span><div><b>${esc(t("sec." + kind + ".s" + n))}</b><p>${esc(t(k + "s" + n + ".d"))}</p></div></li>`).join("")}</ol>
    <h2 class="site-h">${esc(t("site.faq"))}</h2>
    <div class="site-faq">${[1, 2, 3, 4].map((n) => `<details><summary>${esc(t(k + "faq" + n + ".q"))}</summary><p>${esc(t(k + "faq" + n + ".a"))}</p></details>`).join("")}</div>
    <section class="site-cta"><h2>${esc(t("site.ctaTitle"))}</h2><p>${esc(t("site.ctaSub"))}</p><div class="site-actions">${ctas}</div></section>`;
}
function siteSlideStep(el, d) {
  const slides = el.querySelectorAll(".site-slide");
  if (!slides.length) return;
  let i = Number(el.dataset.i || 0);
  slides[i].classList.remove("on");
  i = (i + d + slides.length) % slides.length;
  el.dataset.i = String(i);
  slides[i].classList.add("on");
  el.querySelectorAll(".site-dots button").forEach((b, n) => b.classList.toggle("on", n === i));
}
function siteSlideTo(btn, i) {
  const el = btn.closest(".site-slider");
  siteSlideStep(el, i - Number(el.dataset.i || 0));
}
let SITE_SLIDE_MS = 11000;
(function siteSlideLoop() {
  document.querySelectorAll(".site-slider").forEach((el) => { if (!document.hidden) siteSlideStep(el, 1); });
  setTimeout(siteSlideLoop, SITE_SLIDE_MS);
})();
async function loadSiteSlides() {
  try {
    const res = await fetch(API_BASE + "/site-slides");
    if (!res.ok) return;
    const data = await res.json();
    if (data.seconds >= 3 && data.seconds <= 60) SITE_SLIDE_MS = data.seconds * 1000;
  } catch (e) { /* the slides keep the default time */ }
}

// Human resources lives inside DALILACOM (hr.js): the home page is always there, the tools are the tabs the account's own records allow.
function screenHr() {
  const tab = siteTab("hr");
  if (S.token && !hrState().ov) hrLoadOverview();
  if (tab === "prices") return siteShell("hr", "prices", sitePricesHtml("hr"));
  if (tab === "home" || !S.token || !hrTabs().includes(tab)) return siteShell("hr", "home", siteLanding("hr"));
  return siteShell("hr", tab, hrBody(tab));
}

function screenAccounting() {
  const tab = siteTab("accounting");
  // the home page is always there (and is all a guest sees); the tools are the other tabs
  if (tab === "prices") return siteShell("accounting", "prices", sitePricesHtml("accounting"));
  if (tab === "home" || !S.token) return siteShell("accounting", "home", siteLanding("accounting") + staffJoinCard());
  if (tab === "staff" && !S._actAs) return siteShell("accounting", tab, staffTab());
  if (tab === "mywork") return siteShell("accounting", tab, staffMyWork());
  if (tab === "deliveries") return siteShell("accounting", tab, staffDeliveries());
  if (tab === "marketing") return siteShell("accounting", tab, staffMarketing());
  if (tab === "replies") return siteShell("accounting", tab, staffReplies());
  if (S._actAs && !staffActing()) return siteShell("accounting", tab, skeleton("tiles")); // the workplaces are still loading
  if (S._actAs && !accTabs().includes(tab)) return siteShell("accounting", accTabs()[0], staffMyWork());
  if (!S._accounting || S._accounting.loading) {
    if (!S._accounting) { S._accounting = { loading: true }; loadAccounting(); }
    return siteShell("accounting", tab, skeleton("tiles"));
  }
  const a = S._accounting;
  if (a.requiresPlan) return siteShell("accounting", tab, `<div class="card empty-state"><p>${esc(t("site.planNeeded"))}</p><button class="btn" onclick="S._allPlans=null;go('allPlans')">${esc(t("site.plans"))}</button></div>`);
  const totals = a.summary?.totals || [];
  const cards = {
    summary: `
    <div class="panel-title">${esc(t("accounting.month"))}</div>
    ${totals.length ? totals.map(x => `<div class="muted" style="margin:6px 2px"><b>${esc(x.currency)}</b></div>
      <div class="tiles">${uiTile(t("accounting.income"), fmt(x.incomeCents, x.currency), "income")}${uiTile(t("accounting.expenses"), fmt(x.expensesCents, x.currency), "expense")}${uiTile(t("accounting.net"), fmt(x.netCents, x.currency), "net", !(x.payrollCents > 0))}${x.payrollCents > 0 ? uiTile(t("accounting.payrollLabel"), fmt(x.payrollCents, x.currency), "payroll") : ""}</div>`).join("") : uiEmpty("📒", t("accounting.noEntries"))}
    <p class="muted">${esc(t("accounting.inventory"))}: ${a.summary?.inventory?.products || 0} ${esc(t("accounting.products"))} · ${esc(t("accounting.units"))}: ${a.summary?.inventory?.units || 0}</p>
    ${a.low && (a.low.out + a.low.low) ? `<div class="badge warning" style="margin:6px 0;cursor:pointer" onclick="setSiteTab('accounting','stock')">${esc(t("accounting.low.title"))}: ${a.low.out ? esc(t("accounting.low.out")) + " " + a.low.out : ""}${a.low.out && a.low.low ? " · " : ""}${a.low.low ? esc(t("accounting.low.low")) + " " + a.low.low : ""}</div>` : ""}
    <div class="btn-row"><button class="btn soft" onclick="downloadAccounting()">⬇ ${esc(t("accounting.export"))}</button><button class="btn soft" onclick="printAccountingReport()">🖨 ${esc(t("accounting.print"))}</button></div>
    ${accountingCashCard(a.cash)}
    ${unifiedSummaryCard(a.unified)}
    <div class="panel-title" style="margin-top:16px">${esc(t("accounting.recent"))}</div>
    ${(a.summary?.recent || []).map(e => `<div class="item"><span class="avatar" style="--h:${accOut(e) ? 4 : 140}">${accOut(e) ? "↓" : "↑"}</span><div class="item-main">
        <div class="item-title">${esc(e.description)}</div>
        <div class="item-sub">${esc(e.category)} · <bdi>${new Date(e.occurredAt).toLocaleDateString()}</bdi></div>
        ${e.source === "PAYROLL" || e.payMethod ? `<div class="chips">${e.source === "PAYROLL" ? uiChip(t(e.payrollDue ? "accounting.payrollDueLabel" : "accounting.payrollLabel"), "warn") : ""}${e.payMethod ? uiChip(t("accounting.pay." + e.payMethod)) : ""}</div>` : ""}
        ${e.source === "MANUAL" || e.source === "INVOICE" ? `<div class="btn-row"><button class="btn small soft" onclick="accountingEditEntry('${e.id}')" aria-label="${esc(t("accounting.edit"))}">✎ ${esc(t("accounting.edit"))}</button><button class="btn small outline" onclick="accountingDeleteEntry('${e.id}')" aria-label="${esc(t("accounting.delete"))}">🗑</button></div>` : ""}
      </div><div class="item-end ${accOut(e) ? "out" : "in"}">${accOut(e) ? "−" : "+"}${esc(fmt(Math.abs(e.amountCents), e.currency))}</div></div>`).join("") || uiEmpty("🧾", t("accounting.noEntries"))}`,
    entry: `
    <div class="card"><div class="section-title">${esc(t("accounting.addEntry"))}</div>
      <div class="field"><label>${esc(t("accounting.entryType"))}</label><select id="acc-type"><option value="INCOME">${esc(t("accounting.income"))}</option><option value="EXPENSE">${esc(t("accounting.expenses"))}</option></select></div>
      <div class="field"><label>${esc(t("accounting.pay"))}</label><select id="acc-pay"><option value="CASH">${esc(t("accounting.pay.CASH"))}</option><option value="BANK">${esc(t("accounting.pay.BANK"))}</option><option value="WALLET">${esc(t("accounting.pay.WALLET"))}</option></select></div>
      <div class="field"><label>${esc(t("accounting.category"))}</label><input id="acc-category" placeholder="${esc(t("accounting.categoryHint"))}" /></div>
      <div class="field"><label>${esc(t("accounting.description"))}</label><input id="acc-description" /></div>
      <div class="field"><label>${esc(t("accounting.amount"))}</label><input id="acc-amount" type="number" min="0.01" step="0.01" inputmode="decimal" /></div>
      <button class="btn" onclick="accountingAddEntry()">${esc(t("accounting.save"))}</button>
    </div>`,
    invoices: `
    <div class="card"><div class="section-title">${esc(t("accounting.invoicePhoto"))}</div>
      <p class="muted">${esc(t("accounting.invoicePhotoHelp"))}</p>
      <div class="field"><input type="file" accept="image/jpeg,image/png,image/webp" onchange="accountingScanInvoice(this)" /></div>
      ${a.invoiceDraft ? `<div class="badge warning">${esc(t("accounting.reviewBeforeSave"))}</div>
        <div class="field"><label>${esc(t("accounting.description"))}</label><input id="acc-invoice-description" value="${esc([a.invoiceDraft.extracted?.supplier,a.invoiceDraft.extracted?.description].filter(Boolean).join(" — "))}" /></div>
        <div class="field"><label>${esc(t("accounting.amount"))}</label><input id="acc-invoice-amount" type="number" min="0.01" step="0.01" value="${a.invoiceDraft.extracted?.totalCents ? (a.invoiceDraft.extracted.totalCents/100).toFixed(2) : ""}" /></div>
        <div class="field"><label>${esc(t("accounting.category"))}</label><input id="acc-invoice-category" value="${esc(t("accounting.purchases"))}" /></div>
        <button class="btn" onclick="accountingConfirmInvoice()">${esc(t("accounting.confirmInvoice"))}</button>` : ""}
    </div>`,
    reports: accountingReportCard(),
    parties: accountingPartiesCard(),
    purchases: accountingBuyCard(a),
    recurring: accountingRecurringCard(a),
    tax: accountingTaxCard(a),
    statements: accountingStatementsCard(),
    sale: accountingSaleCard(a),
    locations: accountingLocationsCard(a),
    stock: `
    ${S._count ? accountingCountCard(a) : accountingLowCard(a)}
    <div class="card"><div class="section-title">${esc(t("accounting.inventory"))} (${a.products?.length || 0})</div>
      <div class="field"><label>${esc(t("accounting.searchBarcode"))}</label><div style="display:flex;gap:8px"><input id="acc-barcode" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();accountingLookupBarcode()}"/><button class="btn outline" onclick="accountingScan()">${esc(t("accounting.scan"))}</button></div></div>
      <div id="acc-scanner" hidden><video id="acc-video" playsinline style="width:100%;max-height:220px"></video><button class="btn outline" onclick="accountingStopScan()">${esc(t("accounting.stopScan"))}</button></div>
      <div class="field"><label>${esc(t("accounting.product"))}</label><input id="acc-product-name" /></div>
      <div class="field"><label>${esc(t("accounting.salePrice"))}</label><input id="acc-sale-price" type="number" min="0" step="0.01" /></div>
      <div class="field"><label>${esc(t("accounting.costPrice"))}</label><input id="acc-cost-price" type="number" min="0" step="0.01" /></div>
      <div class="field"><label>${esc(t("accounting.quantity"))}</label><input id="acc-quantity" type="number" min="0" step="1" value="0" /></div>
      <button class="btn" onclick="accountingAddProduct()">${esc(t("accounting.addProduct"))}</button>
      ${(a.products || []).map(p => `<div class="title-line" style="margin-top:12px"><div><strong>${esc(p.name)}</strong><div class="muted">${esc(p.barcode || p.sku || "")} · ${esc(t("accounting.stock"))}: ${p.quantity} ${esc(p.unit)} · ${esc(t("accounting.costPrice"))}: ${fmt(p.costCents,p.currency)}</div></div><div><button class="btn small outline" onclick="accountingSell('${p.id}')">${esc(t("accounting.sell"))}</button><button class="btn small outline" onclick="accountingSetCost('${p.id}')">${esc(t("accounting.setCost"))}</button>${p.isStoreProduct ? "" : `<button class="btn small outline" onclick="accountingSetBarcode('${p.id}')">${esc(t("accounting.bc.edit"))}</button>`}${p.isStoreProduct ? "" : `<button class="btn small outline" onclick="accountingSetMin('${p.id}')">${esc(t("accounting.low.min"))}${p.lowStockAt ? ": " + p.lowStockAt : ""}</button>`}${p.isStoreProduct ? "" : `<button class="btn small outline" onclick="accountingSetTax('${p.id}')">${esc(t("accounting.tax.product"))}</button>`}<button class="btn small outline" onclick="accountingMoves('${p.id}')">${esc(t("accounting.moves"))}</button><button class="btn small outline" onclick="accountingAdjustStock('${p.id}',true)">+</button><button class="btn small outline" onclick="accountingAdjustStock('${p.id}',false)">−</button>${p.isStoreProduct ? "" : `<button class="btn small outline" onclick="accountingDeleteProduct('${p.id}')" aria-label="${esc(t("accounting.delete"))}">🗑</button>`}</div></div>`).join("")}
    </div>`,
  };
  return siteShell("accounting", tab, (cards[tab] || cards.summary) + errorBanner());
}
async function loadAccounting() {
  const cashDay = S._accCashDay || new Date().toISOString().slice(0, 10);
  const [summary, products, cash, sales, low, partiesRes, purchases, recurring, taxRates, taxSettings, unified] = await Promise.all([api("GET", "/accounting/summary"), api("GET", "/accounting/products"), api("GET", `/accounting/cash?day=${cashDay}&currency=${encodeURIComponent(S.currency || "EUR")}`), api("GET", "/accounting/sales"), api("GET", "/accounting/stock/low"), api("GET", "/accounting/parties"), api("GET", "/accounting/purchases"), api("GET", "/accounting/recurring"), api("GET", "/accounting/tax/rates"), api("GET", "/accounting/settings"), api("GET", "/accounting/unified-summary")]);
  const locsRes = await api("GET", "/accounting/locations");
  const requiresPlan = summary.status === 402 || products.status === 402;
  S._accounting = { loading: false, requiresPlan, locations: locsRes.ok && Array.isArray(locsRes.data) ? locsRes.data : [], unified: unified.ok ? unified.data : null, summary: summary.ok ? summary.data : null, products: products.ok ? products.data : [], cash: cash.ok ? cash.data : null, sales: sales.ok ? sales.data : [], low: low.ok ? low.data : null, customers: partiesRes.ok ? partiesRes.data.parties.filter((x) => x.kind === "CUSTOMER") : [], suppliers: partiesRes.ok ? partiesRes.data.parties.filter((x) => x.kind === "SUPPLIER") : [], purchases: purchases.ok ? purchases.data : [], recurring: recurring.ok ? recurring.data : [], taxRates: taxRates.ok ? taxRates.data : [], taxSettings: taxSettings.ok ? taxSettings.data : { pricesIncludeTax: true, defaultTaxRateId: null }, error: !summary.ok && !requiresPlan && !S._actAs ? errMsg(summary.data, "تعذّر تحميل المحاسبة") : "" };
  render();
}
/* ---- financial statements (experimental): the income statement of a period and a simplified financial position ---- */
function stmState() {
  if (!S._stm) { const today = repDay(0); S._stm = { from: today.slice(0, 8) + "01", to: today, data: null, loading: false }; }
  return S._stm;
}
async function stmLoad() {
  const r = stmState(); if (r.loading) return; r.loading = true;
  const { ok, data } = await api("GET", `/accounting/statements?from=${r.from}&to=${r.to}`);
  r.loading = false; r.data = ok ? data : { empty: true }; render();
}
function stmSet(key, value) { const r = stmState(); r[key] = value; r.data = null; render(); }
function stmPreset(p) { const r = stmState(), today = repDay(0); r.to = today; r.from = p === "year" ? today.slice(0, 5) + "01-01" : p === "last30" ? repDay(-29) : today.slice(0, 8) + "01"; r.data = null; render(); }
const stmRow = (label, cents, c, opts) => { opts = opts || {}; return `<div class="item" style="${opts.strong ? "font-weight:800;border-top:1px solid var(--line,#ece0dd)" : ""}"><div class="item-main"><div class="item-title" style="${opts.sub ? "padding-inline-start:14px;font-weight:500" : ""}">${esc(label)}</div></div><div class="item-end ${cents < 0 ? "out" : ""}">${esc(fmt(cents, c))}</div></div>`; };
function stmHtml(d) {
  const c = d.currency, I = d.incomeStatement, P = d.position;
  const methodLabel = { CASH: "accounting.stm.cash", BANK: "accounting.stm.bank", WALLET: "accounting.stm.wallet" };
  return `<div class="panel-title">${esc(t("accounting.stm.income"))}</div><div class="card">
      ${stmRow(t("accounting.stm.sales"), I.salesCents, c, { sub: true })}${I.returnsCents ? stmRow(t("accounting.stm.returns"), -I.returnsCents, c, { sub: true }) : ""}${I.otherIncomeCents ? stmRow(t("accounting.stm.other"), I.otherIncomeCents, c, { sub: true }) : ""}
      ${stmRow(t("accounting.stm.revenue"), I.revenueCents, c, { strong: true })}${stmRow(t("accounting.stm.cogs"), -I.costOfGoodsCents, c, { sub: true })}${stmRow(t("accounting.stm.gross"), I.grossProfitCents, c, { strong: true })}
      ${I.expenses.length ? `<div class="muted" style="margin:8px 2px">${esc(t("accounting.stm.expenses"))}</div>${I.expenses.map((x) => stmRow(x.category, -x.amountCents, c, { sub: true })).join("")}${stmRow(t("accounting.stm.opex"), -I.operatingExpensesCents, c, { strong: true })}` : ""}
      ${stmRow(t("accounting.stm.net"), I.netProfitCents, c, { strong: true })}</div>
    <div class="panel-title" style="margin-top:14px">${esc(t("accounting.stm.position"))}</div><div class="card">
      <div class="muted" style="margin:0 2px">${esc(t("accounting.stm.assets"))}</div>
      ${P.cash.map((x) => stmRow(t(methodLabel[x.method]), x.cents, c, { sub: true })).join("")}${stmRow(t("accounting.stm.receivables"), P.receivablesCents, c, { sub: true })}${stmRow(t("accounting.stm.inventory"), P.inventoryCents, c, { sub: true })}${P.taxClaimCents ? stmRow(t("accounting.stm.taxClaim"), P.taxClaimCents, c, { sub: true }) : ""}
      ${stmRow(t("accounting.stm.totalAssets"), P.totalAssetsCents, c, { strong: true })}
      <div class="muted" style="margin:8px 2px">${esc(t("accounting.stm.liabilities"))}</div>
      ${stmRow(t("accounting.stm.payables"), P.payablesCents, c, { sub: true })}${P.taxPayableCents ? stmRow(t("accounting.stm.taxPayable"), P.taxPayableCents, c, { sub: true }) : ""}${stmRow(t("accounting.stm.totalLiabilities"), P.totalLiabilitiesCents, c, { strong: true })}
      ${stmRow(t("accounting.stm.equity"), P.equityCents, c, { strong: true })}${stmRow(t("accounting.stm.profitToDate"), P.profitToDateCents, c, { sub: true })}${stmRow(t("accounting.stm.balancing"), P.otherEquityCents, c, { sub: true })}
      <p class="muted" style="font-size:12px;margin:8px 2px 0">${esc(t("accounting.stm.balancingHelp"))}</p></div>`;
}
function accountingStatementsCard() {
  const r = stmState(); if (!r.data && !r.loading) stmLoad();
  const d = r.data && !r.data.empty ? r.data : null;
  const chips = [["month", "accounting.rep.month"], ["last30", "accounting.rep.last30"], ["year", ""]].map(([id, k]) => `<button class="chip" style="cursor:pointer" onclick="stmPreset('${id}')">${esc(id === "year" ? new Date().getUTCFullYear() : t(k))}</button>`).join("");
  const head = `<div class="card"><div class="section-title">${esc(t("accounting.stm.title"))}</div><div class="badge warning" style="margin-bottom:10px;white-space:normal">${esc(t("accounting.stm.warn"))}</div>
    <div class="chips" style="margin-bottom:10px">${chips}</div>
    <div class="row"><div class="field"><label>${esc(t("accounting.rep.from"))}</label><input type="date" value="${esc(r.from)}" onchange="stmSet('from',this.value)" /></div><div class="field"><label>${esc(t("accounting.rep.to"))}</label><input type="date" value="${esc(r.to)}" onchange="stmSet('to',this.value)" /></div></div>
    ${d && d.currencies.length > 1 ? `<div class="field"><label>${esc(t("accounting.rep.currency"))}</label><select onchange="stmCurrency(this.value)">${d.currencies.map((x) => `<option ${x === d.currency ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>` : ""}
    ${d ? `<div class="btn-row"><button class="btn soft" onclick="stmPrint()">🖨 ${esc(t("accounting.stm.print"))}</button></div>` : ""}</div>`;
  if (r.loading || !r.data) return head + `<div class="card">${skeleton("tiles")}</div>`;
  if (!d) return head + `<div class="card">${uiEmpty("📊", t("accounting.rep.empty"))}</div>`;
  return head + stmHtml(d);
}
async function stmCurrency(c) {
  const r = stmState(); r.loading = true; render();
  const { ok, data } = await api("GET", `/accounting/statements?from=${r.from}&to=${r.to}&currency=${encodeURIComponent(c)}`);
  r.loading = false; r.data = ok ? data : { empty: true }; render();
}
function stmPrint() {
  const d = stmState().data; if (!d || d.empty) return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=900"); if (!win) return toast(t("accounting.allowPrint"));
  const st = (S._accounting || {}).taxSettings || {};
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.stm.title"))}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#222;max-width:760px;margin:auto}h1{color:#f48050}.item{display:flex;justify-content:space-between;border-bottom:1px solid #eee;padding:6px 0}.item-end{font-weight:700}.panel-title{font-weight:800;margin-top:18px;color:#c4552b}.muted{color:#666}.card{margin:6px 0}.w{background:#fff3cd;padding:8px 12px;border-radius:8px}@media print{button{display:none}}</style><h1>${esc(t("accounting.stm.title"))}</h1><p>${st.businessName ? esc(st.businessName) + " · " : ""}${esc(d.from)} → ${esc(d.to)} · ${esc(d.currency)}</p><p class="w">${esc(t("accounting.stm.warn"))}</p>${stmHtml(d)}<script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- tax (experimental): rates, how prices are written, a rate per product, and the tax report ---- */
/** The tax of the lines of an invoice, the same way the server computes it (so the preview matches the saved invoice). */
function taxPreview(items, discount, include, rateBpOf) {
  const subtotal = items.reduce((sum, i) => sum + i.gross, 0); let left = discount; let total = 0, tax = 0;
  items.forEach((i, idx) => {
    const d = idx === items.length - 1 ? left : Math.round(discount * i.gross / subtotal); left -= d;
    const base = i.gross - d, bp = rateBpOf(i);
    const tx = bp > 0 ? (include ? Math.round(base * bp / (10000 + bp)) : Math.round(base * bp / 10000)) : 0;
    tax += tx; total += include ? base : base + tx;
  });
  return { total, tax };
}
function accRateBp(productId) {
  const a = S._accounting || {}; const rates = (a.taxRates || []).filter((r) => r.active);
  const def = rates.find((r) => r.id === (a.taxSettings || {}).defaultTaxRateId);
  const p = (a.products || []).find((x) => x.id === productId);
  const own = p && p.taxRateId ? rates.find((r) => r.id === p.taxRateId) : null;
  return (own || def || { rateBp: 0 }).rateBp;
}
function repTaxState() {
  if (!S._taxRep) { const today = repDay(0); S._taxRep = { from: today.slice(0, 8) + "01", to: today, data: null, loading: false }; }
  return S._taxRep;
}
async function taxReportLoad() {
  const r = repTaxState(); if (r.loading) return; r.loading = true;
  const { ok, data } = await api("GET", `/accounting/tax/report?from=${r.from}&to=${r.to}`);
  r.loading = false; r.data = ok ? data : { byRate: [], empty: true }; render();
}
function taxReportSet(key, value) { const r = repTaxState(); r[key] = value; r.data = null; render(); }
function accountingTaxCard(a) {
  const st = a.taxSettings || { pricesIncludeTax: true, defaultTaxRateId: null }, rates = a.taxRates || [];
  const r = repTaxState(); if (!r.data && !r.loading) taxReportLoad();
  const rateRows = rates.length === 0 ? `<p class="muted">${esc(t("accounting.tax.noRates"))}</p>` : rates.map((x) => `<div class="item"><div class="item-main"><div class="item-title">${esc(x.name)} · ${x.ratePercent}%</div>${x.active ? "" : `<div class="chips">${uiChip(t("accounting.rec.paused"), "warn")}</div>`}</div><button class="btn small outline" onclick="taxRateToggle('${x.id}',${x.active ? "false" : "true"})">${esc(t(x.active ? "accounting.tax.off" : "accounting.tax.on"))}</button></div>`).join("");
  const d = r.data && !r.data.empty ? r.data : null, c = d ? d.currency : (S.currency || "EUR");
  const rep = !d ? (r.loading || !r.data ? skeleton("tiles") : "") : `<div class="tiles">${uiTile(t("accounting.tax.output"), fmt(d.outputTaxCents, c), "income")}${uiTile(t("accounting.tax.input"), fmt(d.inputTaxCents, c), "expense")}${uiTile(t(d.payableCents >= 0 ? "accounting.tax.payable" : "accounting.tax.claim"), fmt(Math.abs(d.payableCents), c), "net", true)}</div>
    ${d.byRate.length ? `<table class="plain-table" style="width:100%;margin-top:8px"><thead><tr><th>${esc(t("accounting.tax.rate"))}</th><th>${esc(t("accounting.tax.sales"))}: ${esc(t("accounting.tax.base"))}</th><th>${esc(t("accounting.tax.taxCol"))}</th><th>${esc(t("accounting.tax.purchases"))}: ${esc(t("accounting.tax.base"))}</th><th>${esc(t("accounting.tax.taxCol"))}</th></tr></thead><tbody>${d.byRate.map((x) => `<tr><td>${x.ratePercent}%</td><td>${esc(fmt(x.outputBaseCents, c))}</td><td>${esc(fmt(x.outputTaxCents, c))}</td><td>${esc(fmt(x.inputBaseCents, c))}</td><td>${esc(fmt(x.inputTaxCents, c))}</td></tr>`).join("")}</tbody></table>` : ""}
    <div class="btn-row"><button class="btn soft" onclick="taxReportPrint()">🖨 ${esc(t("accounting.tax.print"))}</button></div>`;
  return `<div class="card"><div class="section-title">${esc(t("accounting.tax.title"))}</div><div class="badge warning" style="margin-bottom:10px;white-space:normal">${esc(t("accounting.tax.warn"))}</div>
      <div class="field"><label>${esc(t("accounting.tax.prices"))}</label><select id="tax-incl"><option value="1" ${st.pricesIncludeTax ? "selected" : ""}>${esc(t("accounting.tax.incl"))}</option><option value="0" ${!st.pricesIncludeTax ? "selected" : ""}>${esc(t("accounting.tax.excl"))}</option></select></div>
      <div class="field"><label>${esc(t("accounting.tax.default"))}</label><select id="tax-default"><option value="">${esc(t("accounting.tax.none"))}</option>${rates.filter((x) => x.active).map((x) => `<option value="${x.id}" ${st.defaultTaxRateId === x.id ? "selected" : ""}>${esc(x.name)} · ${x.ratePercent}%</option>`).join("")}</select></div>
      <div class="field"><label>${esc(t("accounting.tax.number"))}</label><input id="tax-number" value="${esc(st.taxNumber || "")}" maxlength="60" /></div>
      <div class="field"><label>${esc(t("accounting.tax.business"))}</label><input id="tax-business" value="${esc(st.businessName || "")}" maxlength="120" /></div>
      <button class="btn" onclick="taxSettingsSave(this)">${esc(t("accounting.tax.save"))}</button></div>
    <div class="card"><div class="section-title">${esc(t("accounting.tax.rates"))}</div>${rateRows}
      <div class="row"><div class="field"><label>${esc(t("accounting.tax.rateName"))}</label><input id="tax-rate-name" maxlength="60" /></div><div class="field"><label>${esc(t("accounting.tax.ratePct"))}</label><input id="tax-rate-pct" inputmode="decimal" /></div></div>
      <button class="btn soft" onclick="taxRateAdd(this)">${esc(t("accounting.tax.addRate"))}</button></div>
    <div class="card"><div class="section-title">${esc(t("accounting.tax.report"))}</div>
      <div class="row"><div class="field"><label>${esc(t("accounting.rep.from"))}</label><input type="date" value="${esc(r.from)}" onchange="taxReportSet('from',this.value)" /></div><div class="field"><label>${esc(t("accounting.rep.to"))}</label><input type="date" value="${esc(r.to)}" onchange="taxReportSet('to',this.value)" /></div></div>${rep}</div>`;
}
async function taxSettingsSave(btn) {
  const v = (id) => (document.getElementById(id) || {}).value || "";
  const body = { pricesIncludeTax: v("tax-incl") === "1", defaultTaxRateId: v("tax-default") || null, taxNumber: v("tax-number").trim() || null, businessName: v("tax-business").trim() || null };
  const res = await uiBusy(btn, () => api("PUT", "/accounting/settings", body));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.tax.saved")); S._taxRep = null; S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function taxRateAdd(btn) {
  const name = ((document.getElementById("tax-rate-name") || {}).value || "").trim(); const pct = Number(String((document.getElementById("tax-rate-pct") || {}).value || "").replace(",", "."));
  if (!name || !(pct >= 0 && pct <= 100)) return toast(t("accounting.invalidAmount"));
  const res = await uiBusy(btn, () => api("POST", "/accounting/tax/rates", { name, ratePercent: pct }));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.tax.rateAdded")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function taxRateToggle(id, active) {
  const res = await api("PATCH", "/accounting/tax/rates/" + id, { active });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  S._taxRep = null; S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingSetTax(id) {
  const a = S._accounting; const rates = (a.taxRates || []).filter((x) => x.active);
  const pick = await uiPick(t("accounting.tax.productPick"), [["", t("accounting.tax.productDefault")], ...rates.map((x) => [x.id, x.name + " · " + x.ratePercent + "%"])]); if (pick === null) return;
  const res = await api("PATCH", "/accounting/products/" + id, { taxRateId: pick || null });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.low.minSaved")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
function taxReportPrint() {
  const d = repTaxState().data; if (!d || d.empty) return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=800"); if (!win) return toast(t("accounting.allowPrint"));
  const c = d.currency, st = d.settings || {};
  const rows = d.byRate.map((x) => `<tr><td>${x.ratePercent}%</td><td>${esc(fmt(x.outputBaseCents, c))}</td><td>${esc(fmt(x.outputTaxCents, c))}</td><td>${esc(fmt(x.inputBaseCents, c))}</td><td>${esc(fmt(x.inputTaxCents, c))}</td></tr>`).join("");
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.tax.report"))}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{color:#f48050}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ddd;padding:7px;text-align:start}th{background:#f7f3f3}.w{background:#fff3cd;padding:8px 12px;border-radius:8px}@media print{button{display:none}}</style><h1>${esc(t("accounting.tax.report"))}</h1><p>${st.businessName ? esc(st.businessName) + " · " : ""}${st.taxNumber ? esc(st.taxNumber) + " · " : ""}${esc(d.from)} → ${esc(d.to)} · ${esc(c)}</p><p class="w">${esc(t("accounting.tax.warn"))}</p><table><thead><tr><th>${esc(t("accounting.tax.rate"))}</th><th>${esc(t("accounting.tax.sales"))}: ${esc(t("accounting.tax.base"))}</th><th>${esc(t("accounting.tax.taxCol"))}</th><th>${esc(t("accounting.tax.purchases"))}: ${esc(t("accounting.tax.base"))}</th><th>${esc(t("accounting.tax.taxCol"))}</th></tr></thead><tbody>${rows}</tbody></table><p>${esc(t("accounting.tax.output"))}: <b>${esc(fmt(d.outputTaxCents, c))}</b> · ${esc(t("accounting.tax.input"))}: <b>${esc(fmt(d.inputTaxCents, c))}</b> · ${esc(t(d.payableCents >= 0 ? "accounting.tax.payable" : "accounting.tax.claim"))}: <b>${esc(fmt(Math.abs(d.payableCents), c))}</b></p><script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- recurring entries: rent, electricity, subscriptions: written by themselves on their day ---- */
function accountingRecurringCard(a) {
  const list = a.recurring || [];
  const rows = list.length === 0 ? uiEmpty("🔁", t("accounting.rec.empty")) : list.map((r) => `<div class="item"><span class="avatar" style="--h:${r.type === "EXPENSE" ? 4 : 140}">${r.type === "EXPENSE" ? "↓" : "↑"}</span><div class="item-main"><div class="item-title">${esc(r.description)}</div><div class="item-sub">${esc(r.category)} · ${esc(t("accounting.rec." + r.frequency))}${r.payMethod ? " · " + esc(t("accounting.pay." + r.payMethod)) : ""}</div><div class="item-sub">${r.active ? esc(t("accounting.rec.next")) + ": <bdi>" + esc(r.nextDue) + "</bdi>" : uiChip(t("accounting.rec.paused"), "warn")}${r.endDate ? " · " + esc(t("accounting.rec.end")) + ": <bdi>" + esc(r.endDate) + "</bdi>" : ""}</div>
      <div class="btn-row"><button class="btn small soft" onclick="accountingRecAmount('${r.id}')">${esc(t("accounting.rec.changeAmount"))}</button><button class="btn small outline" onclick="accountingRecToggle('${r.id}',${r.active ? "false" : "true"})">${esc(t(r.active ? "accounting.rec.pause" : "accounting.rec.resume"))}</button><button class="btn small outline" onclick="accountingRecDelete('${r.id}')" aria-label="${esc(t("accounting.rec.delete"))}">🗑</button></div></div><div class="item-end ${r.type === "EXPENSE" ? "out" : "in"}">${r.type === "EXPENSE" ? "−" : "+"}${esc(fmt(r.amountCents, r.currency))}</div></div>`).join("");
  const today = new Date().toISOString().slice(0, 10);
  return `<div class="card"><div class="section-title">${esc(t("accounting.rec.title"))}</div><p class="muted" style="margin:0 0 10px">${esc(t("accounting.rec.help"))}</p>${rows}</div>
    <div class="card"><div class="section-title">${esc(t("accounting.rec.add"))}</div>
      <div class="row"><div class="field"><label>${esc(t("accounting.rec.type"))}</label><select id="rec-type"><option value="EXPENSE">${esc(t("accounting.expenses"))}</option><option value="INCOME">${esc(t("accounting.income"))}</option></select></div>
        <div class="field"><label>${esc(t("accounting.rec.freq"))}</label><select id="rec-freq"><option value="MONTHLY">${esc(t("accounting.rec.MONTHLY"))}</option><option value="WEEKLY">${esc(t("accounting.rec.WEEKLY"))}</option><option value="YEARLY">${esc(t("accounting.rec.YEARLY"))}</option></select></div></div>
      <div class="field"><label>${esc(t("accounting.category"))}</label><input id="rec-category" placeholder="${esc(t("accounting.categoryHint"))}" maxlength="50" /></div>
      <div class="field"><label>${esc(t("accounting.description"))}</label><input id="rec-description" maxlength="240" /></div>
      <div class="row"><div class="field"><label>${esc(t("accounting.amount"))}</label><input id="rec-amount" inputmode="decimal" /></div>
        <div class="field"><label>${esc(t("accounting.pay"))}</label><select id="rec-pay"><option value="CASH">${esc(t("accounting.pay.CASH"))}</option><option value="BANK">${esc(t("accounting.pay.BANK"))}</option><option value="WALLET">${esc(t("accounting.pay.WALLET"))}</option></select></div></div>
      <div class="row"><div class="field"><label>${esc(t("accounting.rec.start"))}</label><input id="rec-start" type="date" value="${today}" /></div><div class="field"><label>${esc(t("accounting.rec.endOpt"))}</label><input id="rec-end" type="date" /></div></div>
      <label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input id="rec-backfill" type="checkbox" /> ${esc(t("accounting.rec.backfill"))}</label>
      <button class="btn" onclick="accountingRecAdd(this)">${esc(t("accounting.rec.add"))}</button></div>`;
}
async function accountingRecAdd(btn) {
  const v = (id) => (document.getElementById(id) || {}).value || "";
  const amount = Math.round(Number(v("rec-amount").replace(",", ".")) * 100);
  if (!v("rec-category").trim() || v("rec-description").trim().length < 2 || !(amount > 0)) return toast(t("accounting.invalidAmount"));
  const body = { type: v("rec-type"), category: v("rec-category").trim(), description: v("rec-description").trim(), amountCents: amount, currency: S.currency || "EUR", payMethod: v("rec-pay"), frequency: v("rec-freq"), startDate: v("rec-start") || new Date().toISOString().slice(0, 10), backfill: !!(document.getElementById("rec-backfill") || {}).checked };
  if (v("rec-end")) body.endDate = v("rec-end");
  const res = await uiBusy(btn, () => api("POST", "/accounting/recurring", body));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.rec.added")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingRecToggle(id, active) {
  const res = await api("PATCH", "/accounting/recurring/" + id, { active });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.rec.updated")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingRecAmount(id) {
  const r = (S._accounting.recurring || []).find((x) => x.id === id); if (!r) return;
  const raw = await uiPrompt(t("accounting.amount"), (r.amountCents / 100).toFixed(2), { numeric: true }); if (raw === null) return;
  const v = Number(raw.replace(",", ".")); if (!(v > 0)) return toast(t("accounting.invalidAmount"));
  const res = await api("PATCH", "/accounting/recurring/" + id, { amountCents: Math.round(v * 100) });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.rec.updated")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingRecDelete(id) {
  if (!confirm(t("accounting.rec.deleteConfirm"))) return;
  const res = await api("DELETE", "/accounting/recurring/" + id);
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.rec.deleted")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}

/* ---- returns: goods back from a customer, or back to a supplier ---- */
async function accountingReturnOpen(kind, id) {
  const { ok, data } = await api("GET", `/accounting/${kind}/${id}`);
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  const isSale = kind === "sales";
  const lines = data.lines.filter((l) => l.quantity - (l.returnedQuantity || 0) > 0);
  if (!lines.length) return toast(t("accounting.ret.all"));
  const box = document.createElement("div"); box.className = "ui-ask";
  box.innerHTML = `<div class="ui-ask-card" role="dialog" aria-modal="true" style="max-height:85vh;overflow:auto"><label>${esc(t("accounting.ret.title"))}</label>
    ${lines.map((l) => { const left = l.quantity - (l.returnedQuantity || 0); return `<div class="item"><div class="item-main"><div class="item-title">${esc(l.name)}</div><div class="item-sub">${esc(t(isSale ? "accounting.ret.sold" : "accounting.ret.bought"))}: ${l.quantity}${l.returnedQuantity ? " · " + esc(t("accounting.ret.back")) + ": " + l.returnedQuantity : ""}</div></div><input class="ret-in" data-line="${esc(l.id)}" data-max="${left}" inputmode="numeric" placeholder="0–${left}" style="width:84px" /></div>`; }).join("")}
    <div class="field" style="margin-top:8px"><label>${esc(t("accounting.ret.method"))}</label><select id="ret-method">${["CASH", "BANK", "WALLET"].map((m) => `<option value="${m}" ${data.payMethod === m ? "selected" : ""}>${esc(t("accounting.pay." + m))}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("accounting.ret.note"))}</label><input id="ret-note" maxlength="240" /></div>
    <div class="btn-row"><button class="btn small" data-ok>${esc(t("accounting.ret.save"))}</button><button class="btn small outline" data-no>${esc(t("accounting.ret.cancel"))}</button></div></div>`;
  box.addEventListener("click", async (e) => {
    if (e.target === box || e.target.closest("[data-no]")) return box.remove();
    if (!e.target.closest("[data-ok]")) return;
    const items = [...box.querySelectorAll(".ret-in")].map((i) => ({ lineId: i.dataset.line, quantity: Math.floor(Number(i.value)), max: Number(i.dataset.max) })).filter((i) => i.quantity > 0);
    if (!items.length) return toast(t("accounting.ret.none"));
    if (items.some((i) => i.quantity > i.max)) return toast(t("accounting.invalidAmount"));
    const body = { items: items.map((i) => ({ lineId: i.lineId, quantity: i.quantity })), refundMethod: box.querySelector("#ret-method").value };
    const note = box.querySelector("#ret-note").value.trim(); if (note) body.note = note;
    const res = await api("POST", `/accounting/${kind}/${id}/returns`, body);
    if (!res.ok) {
      const d = res.data && res.data.error && res.data.error.details;
      return toast(d && d.name ? t("accounting.ret.stockShort") + ": " + d.name : errMsg(res.data, t("accounting.deleteFailed")));
    }
    box.remove();
    toast(t("accounting.ret.done", { total: fmt(res.data.totalCents, data.currency) }));
    if (res.data.debtCents > 0) setTimeout(() => toast(t("accounting.ret.detail", { refund: fmt(res.data.refundCents, data.currency), debt: fmt(res.data.debtCents, data.currency) })), 1800);
    S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
  });
  document.body.appendChild(box);
}

/* ---- purchases from suppliers: stock in at cost, money out, a debt for what is not paid ---- */
function buyState() { return (S._buy = S._buy || { items: [], partyId: "", paid: "", pay: "CASH", note: "", done: null }); }
function buyTotal(st) { return st.items.reduce((sum, i) => sum + i.cost * i.qty, 0); }
function accountingBuyCard(a) {
  const st = buyState();
  const products = (a.products || []).filter((p) => !p.isStoreProduct);
  if (st.done) {
    const d = st.done;
    return `<div class="card"><div class="badge success">${esc(t("accounting.buy.saved", { n: d.number }))}</div>${accountingBuyLines(d)}
      <div class="btn-row"><button class="btn" onclick="accountingBuyPrint('${d.id}')">🖨 ${esc(t("accounting.buy.print"))}</button><button class="btn soft" onclick="accountingBuyNew()">${esc(t("accounting.buy.new"))}</button></div></div>${accountingBuyRecent(a)}`;
  }
  if (!products.length) return `<div class="card">${uiEmpty("📦", t("accounting.buy.noProducts"))}</div>${accountingBuyRecent(a)}`;
  const cur = st.items[0] ? st.items[0].currency : products[0].currency;
  const net = buyTotal(st);
  const buyTax = st.items.reduce((sum, i) => sum + Math.round(i.cost * i.qty * accRateBp(i.productId) / 10000), 0);
  const total = net + buyTax;
  const lines = st.items.length === 0 ? `<p class="muted">${esc(t("accounting.buy.empty"))}</p>` : st.items.map((i, idx) => `<div class="item"><div class="item-main"><div class="item-title">${esc(i.name)}</div><div class="item-sub">${i.qty} × ${esc(fmt(i.cost, i.currency))}</div></div><div class="item-end">${esc(fmt(i.cost * i.qty, i.currency))}</div><button class="btn small outline" onclick="accountingBuyStep(${idx},-1)" aria-label="${esc(t("accounting.bc.less"))}">−</button><button class="btn small outline" onclick="accountingBuyStep(${idx},1)" aria-label="${esc(t("accounting.bc.more"))}">+</button><button class="btn small outline" onclick="accountingBuyRemove(${idx})" aria-label="${esc(t("accounting.sale.remove"))}">✕</button></div>`).join("");
  return `<div class="card"><div class="section-title">${esc(t("accounting.buy.title"))}</div><p class="muted" style="margin:0 0 10px">${esc(t("accounting.buy.help"))}</p>
    <div class="field"><label>${esc(t("accounting.sale.product"))}</label><select id="buy-product" onchange="accountingBuyPick(this.value)"><option value="">${esc(t("accounting.sale.pickFirst"))}</option>${products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(t("accounting.sale.stock"))}: ${p.quantity}</option>`).join("")}</select></div>
    <div class="row"><div class="field"><label>${esc(t("accounting.sale.qty"))}</label><input id="buy-qty" inputmode="numeric" value="1" /></div><div class="field"><label>${esc(t("accounting.buy.cost"))}</label><input id="buy-cost" inputmode="decimal" /></div></div>
    <button class="btn soft" onclick="accountingBuyAdd()">${esc(t("accounting.sale.add"))}</button>
    <div class="row" style="margin-top:10px"><div class="field"><label>${esc(t("accounting.buy.barcode"))}</label><input id="buy-barcode" autocomplete="off" inputmode="text" onkeydown="if(event.key==='Enter'){event.preventDefault();accountingBuyAddBarcode()}" /></div><div class="field"><label>&nbsp;</label><button class="btn small soft" onclick="accountingBuyAddBarcode()">${esc(t("accounting.sale.addBarcode"))}</button></div></div>
    <div class="panel-title" style="margin-top:12px">${esc(t("accounting.buy.title"))}</div>${lines}
    <div class="field"><label>${esc(t("accounting.buy.supplier"))}</label><select onchange="buyState().partyId=this.value"><option value="">${esc(t("accounting.buy.noSupplier"))}</option>${(a.suppliers || []).map((c) => `<option value="${esc(c.id)}" ${st.partyId === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("accounting.buy.paidNow"))}</label><input inputmode="decimal" value="${esc(st.paid || "")}" oninput="buyState().paid=this.value;accountingBuyTotals()" /></div>
    <div class="field"><label>${esc(t("accounting.pay"))}</label><select onchange="buyState().pay=this.value">${["CASH", "BANK", "WALLET"].map((m) => `<option value="${m}" ${st.pay === m ? "selected" : ""}>${esc(t("accounting.pay." + m))}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("accounting.buy.note"))}</label><input value="${esc(st.note)}" oninput="buyState().note=this.value" maxlength="240" /></div>
    <div class="tiles" id="buy-total-tile">${uiTile(t("accounting.buy.total"), fmt(total, cur), "expense", true)}${buyTax ? uiTile(t("accounting.tax.onTop"), fmt(buyTax, cur), "payroll", true) : ""}</div>
    <button class="btn" style="margin-top:10px" onclick="accountingBuySave(this)" ${st.items.length ? "" : "disabled"}>${esc(t("accounting.buy.save"))}</button></div>${accountingBuyRecent(a)}`;
}
function accountingBuyTotals() {
  const st = buyState(), buyTax = st.items.reduce((sum, i) => sum + Math.round(i.cost * i.qty * accRateBp(i.productId) / 10000), 0), total = buyTotal(st) + buyTax; const cur = st.items[0] ? st.items[0].currency : (S._accounting.products[0] || {}).currency || "EUR";
  const raw = String(st.paid || "").replace(",", ".").trim(); const left = raw === "" ? 0 : Math.max(total - Math.round(Number(raw) * 100), 0);
  const el = document.getElementById("buy-total-tile"); if (el) el.innerHTML = uiTile(t("accounting.buy.total"), fmt(total, cur), "expense", true) + (left > 0 ? uiTile(t("accounting.buy.remaining"), fmt(left, cur), "payroll", true) : "");
}
function accountingBuyLines(d) {
  return `<table class="plain-table" style="width:100%;margin:10px 0"><thead><tr><th>${esc(t("accounting.sale.item"))}</th><th>${esc(t("accounting.sale.qty"))}</th><th>${esc(t("accounting.buy.cost"))}</th><th>${esc(t("accounting.sale.lineTotal"))}</th></tr></thead><tbody>${d.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.quantity}</td><td>${esc(fmt(l.unitCostCents, d.currency))}</td><td>${esc(fmt(l.lineTotalCents, d.currency))}</td></tr>`).join("")}</tbody></table>
    <p class="muted">${esc(t("accounting.buy.total"))}: <b>${esc(fmt(d.totalCents, d.currency))}</b> · ${esc(t("accounting.pay." + d.payMethod))}${d.paidCents < d.totalCents ? ` · ${esc(t("accounting.buy.remaining"))}: <b>${esc(fmt(d.totalCents - d.paidCents, d.currency))}</b>` : ""}${d.supplierName ? " · " + esc(d.supplierName) : ""}</p>`;
}
function accountingBuyRecent(a) {
  const list = a.purchases || [];
  return `<div class="panel-title" style="margin-top:16px">${esc(t("accounting.buy.recent"))}</div>` + (list.length === 0 ? uiEmpty("🧾", t("accounting.buy.noRecent")) : list.slice(0, 8).map((p) => `<div class="item"><span class="avatar" style="--h:30">#${p.number}</span><div class="item-main"><div class="item-title">${esc(p.supplierName || t("accounting.buy.number", { n: p.number }))}</div><div class="item-sub"><bdi>${esc(new Date(p.occurredAt).toLocaleDateString())}</bdi> · ${esc(t("accounting.pay." + p.payMethod))}</div><div class="btn-row"><button class="btn small soft" onclick="accountingBuyPrint('${p.id}')">🖨 ${esc(t("accounting.buy.print"))}</button><button class="btn small outline" onclick="accountingReturnOpen('purchases','${p.id}')">${esc(t("accounting.ret.btn"))}</button></div></div><div class="item-end out">${esc(fmt(p.totalCents, p.currency))}</div></div>`).join(""));
}
function accountingBuyPick(id) { const p = (S._accounting.products || []).find((x) => x.id === id); const el = document.getElementById("buy-cost"); if (p && el) el.value = (p.costCents / 100).toFixed(2); }
function accountingBuyAdd() {
  const id = (document.getElementById("buy-product") || {}).value; const qty = Math.floor(Number((document.getElementById("buy-qty") || {}).value));
  const cost = Math.round(Number(String((document.getElementById("buy-cost") || {}).value || "").replace(",", ".")) * 100);
  if (!id) return toast(t("accounting.sale.pickFirst"));
  if (!(qty > 0) || !(cost > 0)) return toast(t("accounting.invalidAmount"));
  const p = (S._accounting.products || []).find((x) => x.id === id); if (!p) return;
  const st = buyState(); const have = st.items.find((i) => i.productId === id);
  if (have) { have.cost = Math.round((have.qty * have.cost + qty * cost) / (have.qty + qty)); have.qty += qty; } else st.items.push({ productId: id, name: p.name, qty, cost, currency: p.currency });
  render();
}
/** A code as typed by a person or a reader: Arabic digits become the digits printed under the bars. */
function barcodeClean(v) { return String(v || "").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 15)).trim(); }
/** The product of a barcode: from the loaded list at once (a fast reader does not wait), else from the server. */
async function accountingFindByBarcode(code) {
  const here = ((S._accounting || {}).products || []).find((x) => x.barcode === code);
  if (here) return here;
  const { ok, data } = await api("GET", "/accounting/products/barcode/" + encodeURIComponent(code));
  return ok && data ? data : null;
}
/** Goods coming in with a barcode reader: each scan adds one piece at the known cost of the product. */
async function accountingBuyAddBarcode() {
  const input = document.getElementById("buy-barcode");
  const code = barcodeClean((input || {}).value); if (!code) return;
  input.value = "";
  const refocus = () => setTimeout(() => { const el = document.getElementById("buy-barcode"); if (el) el.focus(); }, 60);
  const p = await accountingFindByBarcode(code);
  if (!p) { accountingBeep(); toast(t("accounting.buy.newProduct")); return refocus(); }
  if (String(p.id).startsWith("store:")) { accountingBeep(); toast(t("accounting.buy.storeProduct", { name: p.name })); return refocus(); }
  const st = buyState(); const have = st.items.find((i) => i.productId === p.id);
  if (!have && !(p.costCents > 0)) {
    accountingBeep(); toast(t("accounting.buy.needCost", { name: p.name }));
    const pick = document.getElementById("buy-product"); if (pick) pick.value = p.id;
    const cost = document.getElementById("buy-cost"); if (cost) { cost.value = ""; cost.focus(); }
    return;
  }
  if (have) have.qty += 1; else st.items.push({ productId: p.id, name: p.name, qty: 1, cost: p.costCents, currency: p.currency });
  render();
  refocus();
}
function accountingBuyStep(idx, d) { const line = buyState().items[idx]; if (!line || line.qty + d < 1) return; line.qty += d; render(); }
function accountingBuyRemove(idx) { buyState().items.splice(idx, 1); render(); }
function accountingBuyNew() { S._buy = null; render(); }
async function accountingBuySave(btn) {
  const st = buyState(); if (!st.items.length) return;
  const body = { items: st.items.map((i) => ({ productId: i.productId, quantity: i.qty, unitCostCents: i.cost })), payMethod: st.pay };
  if (st.partyId) body.partyId = st.partyId; if (st.note.trim()) body.note = st.note.trim();
  const raw = String(st.paid || "").replace(",", ".").trim();
  if (raw !== "") { const pc = Math.round(Number(raw) * 100); if (!(pc >= 0)) { S._saleSaving = false; return toast(t("accounting.invalidAmount")); } body.paidCents = pc; }
  const res = await uiBusy(btn, () => api("POST", "/accounting/purchases", body));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  S._buy = { items: [], partyId: "", paid: "", pay: "CASH", note: "", done: res.data };
  toast(t("accounting.buy.saved", { n: res.data.number }));
  S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingBuyPrint(id) {
  const { ok, data } = await api("GET", "/accounting/purchases/" + id);
  if (!ok) return toast(errMsg(data, t("accounting.exportFailed")));
  const win = window.open("", "_blank", "noopener,noreferrer,width=800,height=900"); if (!win) return toast(t("accounting.allowPrint"));
  const rows = data.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.quantity}</td><td>${esc(fmt(l.unitCostCents, data.currency))}</td><td>${esc(fmt(l.lineTotalCents, data.currency))}</td></tr>`).join("");
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.buy.number", { n: data.number }))}</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#222;max-width:720px;margin:auto}h1{color:#f48050;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border-bottom:1px solid #ddd;padding:8px;text-align:start}th{background:#f7f3f3}.t{text-align:end;font-size:18px}@media print{button{display:none}}</style><h1>${esc(t("accounting.buy.number", { n: data.number }))}</h1><p>${esc(new Date(data.occurredAt).toLocaleString())}${data.supplierName ? " · " + esc(data.supplierName) : ""} · ${esc(t("accounting.pay." + data.payMethod))}</p><table><thead><tr><th>${esc(t("accounting.sale.item"))}</th><th>${esc(t("accounting.sale.qty"))}</th><th>${esc(t("accounting.buy.cost"))}</th><th>${esc(t("accounting.sale.lineTotal"))}</th></tr></thead><tbody>${rows}</tbody></table><p class="t"><b>${esc(t("accounting.buy.total"))}: ${esc(fmt(data.totalCents, data.currency))}</b></p>${data.paidCents < data.totalCents ? `<p class="t">${esc(t("accounting.buy.remaining"))}: ${esc(fmt(data.totalCents - data.paidCents, data.currency))}</p>` : ""}<script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- customers and suppliers: who owes whom, payments, and a statement ---- */
function partiesState() { return (S._parties = S._parties || { kind: "CUSTOMER", data: null, detail: null, loading: false }); }
async function partiesLoad() {
  const p = partiesState(); if (p.loading) return; p.loading = true;
  const { ok, data } = await api("GET", "/accounting/parties");
  p.loading = false; p.data = ok ? data : { parties: [], receivable: [], payable: [] }; render();
}
async function partiesOpen(id) {
  const p = partiesState();
  const { ok, data } = await api("GET", "/accounting/parties/" + id);
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  p.detail = data; render(); window.scrollTo(0, 0);
}
function partiesClose() { partiesState().detail = null; partiesState().data = null; render(); }
function partiesKind(k) { const p = partiesState(); p.kind = k; p.detail = null; render(); }
const partyBal = (balances) => (balances && balances.length ? balances.map((b) => fmt(b.balanceCents, b.currency)).join(" · ") : t("accounting.party.settled"));
function accountingPartiesCard() {
  const p = partiesState();
  if (!p.data && !p.loading) partiesLoad();
  if (!p.data) return `<div class="card">${skeleton("tiles")}</div>`;
  if (p.detail) return partyDetailCard(p.detail);
  const isC = p.kind === "CUSTOMER";
  const list = p.data.parties.filter((x) => x.kind === p.kind);
  const tot = isC ? p.data.receivable : p.data.payable;
  const chips = `<div class="chips" style="margin-bottom:10px"><button class="chip ${isC ? "info" : ""}" style="cursor:pointer" onclick="partiesKind('CUSTOMER')">${esc(t("accounting.party.customers"))}</button><button class="chip ${!isC ? "info" : ""}" style="cursor:pointer" onclick="partiesKind('SUPPLIER')">${esc(t("accounting.party.suppliers"))}</button></div>`;
  const totals = `<div class="tiles">${tot.length ? tot.map((x) => uiTile(t(isC ? "accounting.party.receivable" : "accounting.party.payable"), fmt(x.cents, x.currency), isC ? "income" : "expense", true)).join("") : uiTile(t(isC ? "accounting.party.receivable" : "accounting.party.payable"), "0", "net", true)}</div>`;
  const rows = list.length === 0 ? uiEmpty("👥", t("accounting.party.empty")) : list.map((x) => `<div class="item"><span class="avatar" style="--h:${isC ? 140 : 30}">${esc(x.name.slice(0, 1).toUpperCase())}</span><div class="item-main"><div class="item-title">${esc(x.name)}</div><div class="item-sub">${x.phone ? "<bdi>" + esc(x.phone) + "</bdi> · " : ""}${esc(t("accounting.party.balance"))}: <b>${esc(partyBal(x.balances))}</b></div><div class="btn-row"><button class="btn small soft" onclick="partiesOpen('${x.id}')">${esc(t("accounting.party.statement"))}</button></div></div></div>`).join("");
  return `<div class="card">${chips}${totals}</div>${rows}
    <div class="card"><div class="field"><label>${esc(t("accounting.party.name"))}</label><input id="party-name" maxlength="120" /></div><div class="field"><label>${esc(t("accounting.party.phone"))}</label><input id="party-phone" inputmode="tel" maxlength="40" /></div>
      <button class="btn soft" onclick="partiesAdd(this)">${esc(t("accounting.party.add"))}</button></div>`;
}
async function partiesAdd(btn) {
  const name = (document.getElementById("party-name") || {}).value || ""; if (name.trim().length < 2) return toast(t("accounting.party.name"));
  const phone = ((document.getElementById("party-phone") || {}).value || "").trim();
  const p = partiesState();
  const res = await uiBusy(btn, () => api("POST", "/accounting/parties", { kind: p.kind, name: name.trim(), ...(phone ? { phone } : {}) }));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.party.added")); p.data = null; S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
function partyDetailCard(d) {
  const rows = d.entries.length === 0 ? uiEmpty("🧾", t("accounting.party.empty")) : d.entries.map((e) => `<div class="item"><span class="avatar" style="--h:${e.kind === "PAYMENT" ? 140 : 4}">${e.kind === "PAYMENT" ? "↓" : "↑"}</span><div class="item-main"><div class="item-title">${esc(e.kind === "PAYMENT" ? t("accounting.party.paymentRow") : t("accounting.party.chargeRow"))}${e.saleNumber ? " · " + esc(t("accounting.party.invoice", { n: e.saleNumber })) : ""}${e.purchaseNumber ? " · " + esc(t("accounting.party.purchaseInvoice", { n: e.purchaseNumber })) : ""}</div><div class="item-sub"><bdi>${esc(new Date(e.occurredAt).toLocaleDateString())}</bdi>${e.payMethod ? " · " + esc(t("accounting.pay." + e.payMethod)) : ""}${e.note ? " · " + esc(e.note) : ""}</div><div class="item-sub">${esc(t("accounting.party.after"))}: <b>${esc(fmt(e.balanceAfterCents, e.currency))}</b></div></div><div class="item-end ${e.kind === "PAYMENT" ? "in" : "out"}">${e.kind === "PAYMENT" ? "−" : "+"}${esc(fmt(e.amountCents, e.currency))}</div></div>`).join("");
  return `<div class="card"><div class="section-title">${esc(d.name)}</div>
    <div class="tiles">${uiTile(t("accounting.party.balance"), partyBal(d.balances), d.kind === "CUSTOMER" ? "income" : "expense", true)}</div>
    <div class="btn-row"><button class="btn" onclick="partyPay('${d.id}')">${esc(t("accounting.party.pay"))}</button><button class="btn soft" onclick="partyCharge('${d.id}')">${esc(t("accounting.party.charge"))}</button></div>
    <div class="btn-row"><button class="btn small soft" onclick="partyPrint()">🖨 ${esc(t("accounting.party.print"))}</button><button class="btn small outline" onclick="partyArchive('${d.id}')">${esc(t("accounting.party.archive"))}</button><button class="btn small outline" onclick="partiesClose()">${esc(t("accounting.party.back"))}</button></div></div>
    <div class="panel-title" style="margin-top:14px">${esc(t("accounting.party.statement"))}</div>${rows}`;
}
async function partyPay(id) {
  const d = partiesState().detail; if (!d || !d.balances.length) return toast(t("accounting.party.settled"));
  const cur = d.balances[0].currency;
  const raw = await uiPrompt(t("accounting.party.payAmount"), (d.balances[0].balanceCents / 100).toFixed(2), { numeric: true }); if (raw === null) return;
  const v = Number(raw.replace(",", ".")); if (!(v > 0)) return toast(t("accounting.invalidAmount"));
  const method = await uiPick(t("accounting.pay"), [["CASH", t("accounting.pay.CASH")], ["BANK", t("accounting.pay.BANK")], ["WALLET", t("accounting.pay.WALLET")]]); if (!method) return;
  const res = await api("POST", `/accounting/parties/${id}/payments`, { amountCents: Math.round(v * 100), currency: cur, payMethod: method });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.party.saved")); await partiesOpen(id); S._accounting = { ...S._accounting, loading: true }; const keep = partiesState().detail; await loadAccounting(); partiesState().detail = keep; render();
}
async function partyCharge(id) {
  const raw = await uiPrompt(t("accounting.party.chargeAmount"), "", { numeric: true }); if (raw === null) return;
  const v = Number(raw.replace(",", ".")); if (!(v > 0)) return toast(t("accounting.invalidAmount"));
  const book = await uiPick(t("accounting.party.book"), [["1", t("accounting.party.bookYes")], ["0", t("accounting.party.bookNo")]]); if (book === null) return;
  const res = await api("POST", `/accounting/parties/${id}/charges`, { amountCents: Math.round(v * 100), currency: S.currency || "EUR", book: book === "1" });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.party.saved")); await partiesOpen(id); S._accounting = { ...S._accounting, loading: true }; const keep = partiesState().detail; await loadAccounting(); partiesState().detail = keep; render();
}
async function partyArchive(id) {
  const res = await api("PATCH", "/accounting/parties/" + id, { archived: true });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.party.archived")); partiesState().detail = null; partiesState().data = null; S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
function partyPrint() {
  const d = partiesState().detail; if (!d) return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=800,height=900"); if (!win) return toast(t("accounting.allowPrint"));
  const rows = d.entries.slice().reverse().map((e) => `<tr><td>${esc(new Date(e.occurredAt).toLocaleDateString())}</td><td>${esc(e.kind === "PAYMENT" ? t("accounting.party.paymentRow") : t("accounting.party.chargeRow"))}${e.saleNumber ? " " + esc(t("accounting.party.invoice", { n: e.saleNumber })) : ""}</td><td>${esc(fmt(e.amountCents, e.currency))}</td><td><b>${esc(fmt(e.balanceAfterCents, e.currency))}</b></td></tr>`).join("");
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(d.name)}</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#222;max-width:760px;margin:auto}h1{color:#f48050}table{width:100%;border-collapse:collapse;margin:14px 0}th,td{border-bottom:1px solid #ddd;padding:8px;text-align:start}th{background:#f7f3f3}@media print{button{display:none}}</style><h1>${esc(d.name)}</h1><p>${esc(t("accounting.party.balance"))}: <b>${esc(partyBal(d.balances))}</b> · ${esc(new Date().toLocaleDateString())}</p><table><thead><tr><th>${esc(t("accounting.date"))}</th><th></th><th>${esc(t("accounting.amount"))}</th><th>${esc(t("accounting.party.after"))}</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- reports: any period, by day / week / month, by category and by product ---- */
function repDay(offset) { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); }
function repState() {
  if (!S._rep) { const today = repDay(0); S._rep = { preset: "month", from: today.slice(0, 8) + "01", to: today, groupBy: "day", currency: "", data: null, loading: false }; }
  return S._rep;
}
function accountingReportPreset(p) {
  const r = repState(); r.preset = p; const today = repDay(0);
  if (p === "today") { r.from = today; r.to = today; r.groupBy = "day"; }
  else if (p === "week") { r.from = repDay(-6); r.to = today; r.groupBy = "day"; }
  else if (p === "month") { r.from = today.slice(0, 8) + "01"; r.to = today; r.groupBy = "day"; }
  else if (p === "last30") { r.from = repDay(-29); r.to = today; r.groupBy = "day"; }
  r.data = null; render();
}
function accountingReportSet(key, value) { const r = repState(); r[key] = value; if (key === "from" || key === "to") r.preset = "custom"; r.data = null; render(); }
async function accountingReportLoad() {
  const r = repState(); if (r.loading) return; r.loading = true;
  const q = new URLSearchParams({ from: r.from, to: r.to, groupBy: r.groupBy }); if (r.currency) q.set("currency", r.currency);
  const { ok, data } = await api("GET", "/accounting/reports?" + q.toString());
  r.loading = false; r.error = ok ? "" : errMsg(data, t("accounting.exportFailed"));
  r.data = ok ? data : { empty: true }; if (ok && !r.currency) r.currency = data.currency;
  render();
}
function accountingReportCard() {
  const r = repState();
  if (!r.data && !r.loading) accountingReportLoad();
  const d = r.data && !r.data.empty ? r.data : null;
  const chips = [["today", "accounting.rep.today"], ["week", "accounting.rep.week"], ["month", "accounting.rep.month"], ["last30", "accounting.rep.last30"], ["custom", "accounting.rep.custom"]].map(([id, k]) => `<button class="chip ${r.preset === id ? "info" : ""}" style="cursor:pointer" onclick="accountingReportPreset('${id}')">${esc(t(k))}</button>`).join("");
  const controls = `<div class="chips" style="margin-bottom:10px">${chips}</div>
    <div class="row"><div class="field"><label>${esc(t("accounting.rep.from"))}</label><input type="date" value="${esc(r.from)}" onchange="accountingReportSet('from',this.value)" /></div><div class="field"><label>${esc(t("accounting.rep.to"))}</label><input type="date" value="${esc(r.to)}" onchange="accountingReportSet('to',this.value)" /></div></div>
    <div class="row"><div class="field"><label>${esc(t("accounting.rep.group"))}</label><select onchange="accountingReportSet('groupBy',this.value)">${[["day", "accounting.rep.day"], ["week", "accounting.rep.weekly"], ["month", "accounting.rep.monthly"]].map(([v, k]) => `<option value="${v}" ${r.groupBy === v ? "selected" : ""}>${esc(t(k))}</option>`).join("")}</select></div>
      ${d && d.currencies.length > 1 ? `<div class="field"><label>${esc(t("accounting.rep.currency"))}</label><select onchange="accountingReportSet('currency',this.value)">${d.currencies.map((c) => `<option ${c === r.currency ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>` : ""}</div>`;
  if (r.loading || !r.data) return `<div class="card">${controls}${skeleton("tiles")}</div>`;
  if (!d) return `<div class="card">${controls}${uiEmpty("📊", r.error || t("accounting.rep.empty"))}</div>`;
  const c = d.currency, T = d.totals;
  const max = Math.max(1, ...d.series.map((x) => Math.abs(x.netCents)));
  const bars = d.series.length === 0 ? uiEmpty("📊", t("accounting.rep.empty")) : d.series.map((x) => `<div style="display:flex;align-items:center;gap:8px;margin:5px 0"><span class="muted" style="width:86px;font-size:12px"><bdi>${esc(x.period)}</bdi></span><div style="flex:1;background:var(--sand,#f4efec);border-radius:8px;height:18px;overflow:hidden"><div style="height:100%;width:${Math.max(3, Math.round(Math.abs(x.netCents) / max * 100))}%;background:${x.netCents >= 0 ? "var(--success)" : "var(--danger)"}"></div></div><b style="width:96px;text-align:end;font-size:13px">${esc(fmt(x.netCents, c))}</b></div>`).join("");
  const cats = d.byCategory.map((x) => `<div class="item"><span class="avatar" style="--h:${x.type === "EXPENSE" ? 4 : 140}">${x.type === "EXPENSE" ? "↓" : "↑"}</span><div class="item-main"><div class="item-title">${esc(x.category)}</div><div class="item-sub">${x.entries}</div></div><div class="item-end ${x.type === "EXPENSE" ? "out" : "in"}">${x.type === "EXPENSE" ? "−" : "+"}${esc(fmt(x.amountCents, c))}</div></div>`).join("");
  const prods = d.byProduct.length === 0 ? "" : `<div class="panel-title" style="margin-top:14px">${esc(t("accounting.rep.byProduct"))}</div><table class="plain-table" style="width:100%"><thead><tr><th>${esc(t("accounting.sale.product"))}</th><th>${esc(t("accounting.rep.qty"))}</th><th>${esc(t("accounting.rep.revenue"))}</th><th>${esc(t("accounting.rep.profit"))}</th></tr></thead><tbody>${d.byProduct.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.quantity}</td><td>${esc(fmt(p.revenueCents, c))}</td><td style="color:${p.profitCents >= 0 ? "var(--success)" : "var(--danger)"}"><b>${esc(fmt(p.profitCents, c))}</b></td></tr>`).join("")}</tbody></table><p class="muted" style="font-size:12px">${esc(t("accounting.rep.productNote"))}</p>`;
  return `<div class="card"><div class="section-title">${esc(t("accounting.rep.title"))}</div>${controls}
    <div class="tiles">${uiTile(t("accounting.income"), fmt(T.incomeCents, c), "income")}${uiTile(t("accounting.expenses"), fmt(T.expensesCents, c), "expense")}${uiTile(t("accounting.net"), fmt(T.netCents, c), "net", true)}
      ${uiTile(t("accounting.rep.sales"), fmt(T.salesCents, c), "income")}${T.returnsCents ? uiTile(t("accounting.ret.btn"), fmt(T.returnsCents, c), "expense") : ""}${uiTile(t("accounting.rep.cogs"), fmt(T.costOfGoodsCents, c), "expense")}${uiTile(t("accounting.rep.gross"), fmt(T.grossProfitCents, c), "net")}${uiTile(t("accounting.rep.other"), fmt(T.otherExpensesCents, c), "expense")}
      ${T.invoices ? uiTile(t("accounting.rep.invoices"), String(T.invoices), "net") : ""}${T.discountCents ? uiTile(t("accounting.rep.discounts"), fmt(T.discountCents, c), "payroll") : ""}</div>
    <div class="btn-row"><button class="btn soft" onclick="accountingReportCsv()">⬇ ${esc(t("accounting.rep.csv"))}</button><button class="btn soft" onclick="accountingReportPrint()">🖨 ${esc(t("accounting.rep.print"))}</button></div></div>
    <div class="panel-title" style="margin-top:14px">${esc(t("accounting.rep.series"))}</div><div class="card">${bars}</div>
    <div class="panel-title" style="margin-top:14px">${esc(t("accounting.rep.byCategory"))}</div>${cats || uiEmpty("📊", t("accounting.rep.empty"))}${prods}`;
}
function accountingReportCsv() {
  const r = repState(), d = r.data; if (!d || d.empty) return;
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const num = (c) => (c / 100).toFixed(2);
  const rows = [["from", d.from], ["to", d.to], ["currency", d.currency], [], ["income", num(d.totals.incomeCents)], ["expenses", num(d.totals.expensesCents)], ["net", num(d.totals.netCents)], [], ["period", "income", "expenses", "net"], ...d.series.map((x) => [x.period, num(x.incomeCents), num(x.expensesCents), num(x.netCents)]), [], ["category", "type", "amount"], ...d.byCategory.map((x) => [x.category, x.type, num(x.amountCents)]), [], ["product", "quantity", "revenue", "cost", "profit"], ...d.byProduct.map((p) => [p.name, p.quantity, num(p.revenueCents), num(p.costCents), num(p.profitCents)])];
  const blob = new Blob(["\uFEFF" + rows.map((x) => x.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `dalilacom-report-${d.from}-${d.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
}
function accountingReportPrint() {
  const r = repState(), d = r.data; if (!d || d.empty) return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=800"); if (!win) return toast(t("accounting.allowPrint"));
  const c = d.currency, T = d.totals;
  const series = d.series.map((x) => `<tr><td>${esc(x.period)}</td><td>${esc(fmt(x.incomeCents, c))}</td><td>${esc(fmt(x.expensesCents, c))}</td><td><b>${esc(fmt(x.netCents, c))}</b></td></tr>`).join("");
  const prods = d.byProduct.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.quantity}</td><td>${esc(fmt(p.revenueCents, c))}</td><td>${esc(fmt(p.costCents, c))}</td><td><b>${esc(fmt(p.profitCents, c))}</b></td></tr>`).join("");
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.rep.title"))}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{color:#f48050}table{width:100%;border-collapse:collapse;margin:10px 0 20px}th,td{border:1px solid #ddd;padding:7px;text-align:start}th{background:#f7f3f3}@media print{button{display:none}}</style><h1>${esc(t("accounting.rep.title"))}</h1><p>${esc(d.from)} → ${esc(d.to)} · ${esc(c)}</p><p>${esc(t("accounting.income"))}: <b>${esc(fmt(T.incomeCents, c))}</b> · ${esc(t("accounting.expenses"))}: <b>${esc(fmt(T.expensesCents, c))}</b> · ${esc(t("accounting.net"))}: <b>${esc(fmt(T.netCents, c))}</b></p><h3>${esc(t("accounting.rep.series"))}</h3><table><thead><tr><th></th><th>${esc(t("accounting.income"))}</th><th>${esc(t("accounting.expenses"))}</th><th>${esc(t("accounting.net"))}</th></tr></thead><tbody>${series}</tbody></table>${prods ? `<h3>${esc(t("accounting.rep.byProduct"))}</h3><table><thead><tr><th>${esc(t("accounting.sale.product"))}</th><th>${esc(t("accounting.rep.qty"))}</th><th>${esc(t("accounting.rep.revenue"))}</th><th>${esc(t("accounting.rep.cost"))}</th><th>${esc(t("accounting.rep.profit"))}</th></tr></thead><tbody>${prods}</tbody></table>` : ""}<script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- stock watch: low and out, the movements of a product, a physical count ---- */
function accountingLowCard(a) {
  const low = a.low;
  const head = `<div class="panel-title">${esc(t("accounting.low.title"))}</div>`;
  if (!low) return "";
  const list = low.items.length === 0 ? `<p class="muted">${esc(t("accounting.low.none"))}</p>` : low.items.map((i) => `<div class="item"><span class="avatar" style="--h:${i.level === "OUT" ? 4 : 40}">${i.level === "OUT" ? "!" : "↓"}</span><div class="item-main"><div class="item-title">${esc(i.name)}</div><div class="item-sub">${esc(t("accounting.low.left", { n: i.quantity }))}${i.lowStockAt ? " · " + esc(t("accounting.low.min")) + ": " + i.lowStockAt : ""}</div><div class="chips">${uiChip(t(i.level === "OUT" ? "accounting.low.out" : "accounting.low.low"), i.level === "OUT" ? "bad" : "warn")}</div></div></div>`).join("");
  return `${head}<div class="card">${list}<div class="btn-row"><button class="btn small soft" onclick="accountingCountStart()">${esc(t("accounting.count.start"))}</button></div></div>`;
}
async function accountingSetMin(id) {
  const p = (S._accounting?.products || []).find((x) => x.id === id); if (!p) return;
  const raw = await uiPrompt(t("accounting.low.minPrompt"), String(p.lowStockAt || 0), { numeric: true }); if (raw === null) return;
  const v = Math.floor(Number(raw)); if (!(v >= 0)) return toast(t("accounting.invalidAmount"));
  const res = await api("PATCH", `/accounting/products/${id}`, { lowStockAt: v });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.low.minSaved")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingMoves(id) {
  const { ok, data } = await api("GET", `/accounting/products/${id}/movements`);
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  const box = document.createElement("div"); box.className = "ui-ask";
  box.innerHTML = `<div class="ui-ask-card" role="dialog" aria-modal="true" style="max-height:80vh;overflow:auto"><label>${esc(t("accounting.moves"))}</label>${data.length === 0 ? `<p class="muted">${esc(t("accounting.moves.none"))}</p>` : data.map((m) => `<div class="item"><div class="item-main"><div class="item-title">${esc(t("accounting.move." + m.action))}: ${m.action === "ADJUSTMENT" ? "→ " : (m.action === "STOCK_OUT" ? "−" : "+")}${m.quantity}</div><div class="item-sub"><bdi>${esc(new Date(m.occurredAt).toLocaleString())}</bdi>${m.note ? " · " + esc(m.note) : ""}</div></div></div>`).join("")}<div class="btn-row"><button class="btn small outline" data-no>${esc(t("accounting.moves.close"))}</button></div></div>`;
  box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("[data-no]")) box.remove(); });
  trDom(box); // built outside render(): translate its texts (the movement notes written by the server) here
  document.body.appendChild(box);
}
function accountingCountStart() { S._count = true; render(); }
function accountingCountCancel() { S._count = false; render(); }
function accountingCountCard(a) {
  const rows = (a.products || []).filter((p) => !p.isStoreProduct || true).map((p) => `<div class="item"><div class="item-main"><div class="item-title">${esc(p.name)}</div><div class="item-sub">${esc(t("accounting.count.book"))}: ${p.quantity}</div></div><input class="count-in" data-id="${esc(p.id)}" inputmode="numeric" placeholder="${esc(t("accounting.count.counted"))}" style="width:92px" /></div>`).join("");
  return `<div class="card"><div class="section-title">${esc(t("accounting.count.start"))}</div><p class="muted">${esc(t("accounting.count.help"))}</p>
    <div class="field"><label>${esc(t("accounting.bc.countScan"))}</label><input id="count-barcode" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();accountingCountScan()}" /></div><p id="count-last" class="muted" role="status"></p>${rows}<div class="btn-row"><button class="btn" onclick="accountingCountApply(this)">${esc(t("accounting.count.apply"))}</button><button class="btn outline" onclick="accountingCountCancel()">${esc(t("accounting.count.cancel"))}</button></div></div>`;
}
/** Counting with a reader: every scan is one piece more of that product. The page is not redrawn, so nothing typed is lost. */
async function accountingCountScan() {
  const input = document.getElementById("count-barcode");
  const code = barcodeClean((input || {}).value); if (!code) return;
  input.value = "";
  const p = await accountingFindByBarcode(code);
  const box = p && [...document.querySelectorAll(".count-in")].find((i) => i.dataset.id === p.id);
  if (!box) { accountingBeep(); return toast(t("accounting.sale.notFound")); }
  box.value = String((Math.floor(Number(box.value)) || 0) + 1);
  const last = document.getElementById("count-last"); if (last) last.textContent = t("accounting.bc.counted", { name: p.name, n: box.value });
}
async function accountingCountApply(btn) {
  const items = [...document.querySelectorAll(".count-in")].filter((i) => i.value.trim() !== "").map((i) => ({ productId: i.dataset.id, countedQuantity: Math.floor(Number(i.value)) })).filter((i) => i.countedQuantity >= 0);
  if (!items.length) return toast(t("accounting.invalidAmount"));
  const res = await uiBusy(btn, () => api("POST", "/accounting/stock/count", { items }));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  const d = res.data;
  toast(d.changed.length ? t("accounting.count.done", { n: d.changed.length }) : t("accounting.count.same"));
  if (d.skipped.length) setTimeout(() => toast(t("accounting.count.skipped", { n: d.skipped.length })), 1800);
  S._count = false; S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}

/* ---- a sales invoice: several products in one sale ---- */
function saleState() { return (S._sale = S._sale || { items: [], customer: "", discount: "", mode: "amount", pay: "CASH", done: null }); }
function saleSubtotal(st) { return st.items.reduce((sum, i) => sum + i.price * i.qty, 0); }
function saleDiscount(st, subtotal) {
  const v = Number(String(st.discount || "").replace(",", ".")) || 0;
  return st.mode === "percent" ? Math.round(subtotal * Math.min(Math.max(v, 0), 100) / 100) : Math.round(v * 100);
}
function accountingSaleCard(a) {
  const st = saleState();
  const products = saleProducts(a);
  const cur = st.items[0] ? st.items[0].currency : (products[0] ? products[0].currency : (S.currency || "EUR"));
  if (st.done) {
    const d = st.done;
    return `<div class="card"><div class="badge success">${esc(t("accounting.sale.saved", { n: d.number }))}</div>
      ${accountingSaleLines(d)}
      <div class="btn-row"><button class="btn" onclick="accountingSalePrint('${d.id}')">🖨 ${esc(t("accounting.sale.print"))}</button>${receiptWidthSelectHtml()}<button class="btn soft" onclick="accountingSaleNew()">${esc(t("accounting.sale.new"))}</button></div></div>${accountingSaleRecent(a)}`;
  }
  if (!products.length) return `<div class="card">${uiEmpty("📦", t("accounting.sale.noProducts"))}</div>${accountingSaleRecent(a)}`;
  const sub = saleSubtotal(st), disc = saleDiscount(st, sub);
  const taxView = st.items.length ? taxPreview(st.items.map((i) => ({ gross: i.price * i.qty, productId: i.productId })), disc, (a.taxSettings || {}).pricesIncludeTax !== false, (i) => accRateBp(i.productId)) : { total: 0, tax: 0 };
  const lines = st.items.length === 0 ? `<p class="muted">${esc(t("accounting.sale.empty"))}</p>` : st.items.map((i, idx) => `<div class="item"><div class="item-main"><div class="item-title">${esc(i.name)}</div><div class="item-sub">${i.qty} × ${esc(fmt(i.price, i.currency))}</div></div><div class="item-end">${esc(fmt(i.price * i.qty, i.currency))}</div><button class="btn small outline" onclick="accountingSaleStep(${idx},-1)" aria-label="${esc(t("accounting.bc.less"))}">−</button><button class="btn small outline" onclick="accountingSaleStep(${idx},1)" aria-label="${esc(t("accounting.bc.more"))}">+</button><button class="btn small outline" onclick="accountingSaleRemove(${idx})" aria-label="${esc(t("accounting.sale.remove"))}">✕</button></div>`).join("");
  return `<div class="card"><div class="section-title">${esc(t("accounting.sale.title"))}</div>
    ${saleLocationField(a)}
    <div class="row"><div class="field"><label>${esc(t("accounting.sale.product"))}</label><select id="sale-product"><option value="">${esc(t("accounting.sale.pickFirst"))}</option>${products.filter((p) => p.quantity > 0 && p.salePriceCents > 0).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(fmt(p.salePriceCents, p.currency))} · ${esc(t("accounting.sale.stock"))}: ${p.quantity}</option>`).join("")}</select></div>
      <div class="field"><label>${esc(t("accounting.sale.qty"))}</label><input id="sale-qty" inputmode="numeric" value="1" /></div></div>
    <button class="btn soft" onclick="accountingSaleAdd()">${esc(t("accounting.sale.add"))}</button>
    <div class="row" style="margin-top:10px"><div class="field"><label>${esc(t("accounting.buy.barcode"))}</label><input id="sale-barcode" autocomplete="off" inputmode="text" onkeydown="if(event.key==='Enter'){event.preventDefault();accountingSaleAddBarcode()}" /></div><div class="field"><label>&nbsp;</label><button class="btn small soft" onclick="accountingSaleAddBarcode()">${esc(t("accounting.sale.addBarcode"))}</button></div></div>
    <button class="btn soft" style="margin-top:8px" onclick="accountingSaleScan()">${esc(t("accounting.sale.scanCamera"))}</button>
    <div id="sale-scanner" ${saleScanStream ? "" : "hidden"} style="margin-top:8px"><video id="sale-scan-video" playsinline muted style="width:100%;max-height:260px;border-radius:12px;background:#000"></video><p class="muted" id="sale-scan-note">${esc(saleScanNote || t("accounting.sale.scanHint"))}</p><button class="btn outline" onclick="accountingSaleStopScan()">${esc(t("accounting.stopScan"))}</button></div>
    <div class="panel-title" style="margin-top:12px">${esc(t("accounting.sale.title"))}</div>${lines}
    <div class="field"><label>${esc(t("accounting.sale.party"))}</label><select onchange="saleState().partyId=this.value;accountingSaleTotals()"><option value="">${esc(t("accounting.sale.noParty"))}</option>${(a.customers || []).map((c) => `<option value="${esc(c.id)}" ${st.partyId === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("accounting.sale.customer"))}</label><input value="${esc(st.customer)}" oninput="saleState().customer=this.value" maxlength="120" /></div>
    <div class="field"><label>${esc(t("accounting.sale.paidNow"))}</label><input inputmode="decimal" value="${esc(st.paid || "")}" oninput="saleState().paid=this.value;accountingSaleTotals()" /></div>
    <div class="row"><div class="field"><label>${esc(t("accounting.sale.discount"))}</label><input id="sale-discount" inputmode="decimal" value="${esc(st.discount)}" oninput="saleState().discount=this.value;accountingSaleTotals()" /></div>
      <div class="field"><label>&nbsp;</label><select onchange="saleState().mode=this.value;accountingSaleTotals()"><option value="amount" ${st.mode === "amount" ? "selected" : ""}>${esc(t("accounting.sale.discountAmount"))}</option><option value="percent" ${st.mode === "percent" ? "selected" : ""}>${esc(t("accounting.sale.discountPercent"))}</option></select></div></div>
    <div class="field"><label>${esc(t("accounting.pay"))}</label><select onchange="saleState().pay=this.value">${["CASH", "BANK", "WALLET"].map((m) => `<option value="${m}" ${st.pay === m ? "selected" : ""}>${esc(t("accounting.pay." + m))}</option>`).join("")}</select></div>
    ${st.locationId ? "" : `<div class="field"><label>${esc(t("accounting.sale.channel"))}</label><select onchange="saleState().channel=this.value">${["SHOP", "STREET", "DISTRIBUTOR", "WHOLESALE"].map((m) => `<option value="${m}" ${(st.channel || "SHOP") === m ? "selected" : ""}>${esc(t("accounting.channel." + m))}</option>`).join("")}</select></div>`}
    <div class="tiles">${uiTile(t("accounting.sale.subtotal"), fmt(sub, cur), "net")}<div id="sale-total-tile">${uiTile(t("accounting.sale.total"), fmt(taxView.total || Math.max(sub - disc, 0), cur), "income")}${taxView.tax ? uiTile(t((a.taxSettings || {}).pricesIncludeTax !== false ? "accounting.tax.inInvoice" : "accounting.tax.onTop"), fmt(taxView.tax, cur), "payroll") : ""}</div></div>
    <div class="btn-row" style="margin-top:10px"><button class="btn" onclick="accountingSaleSave(this)" ${st.items.length ? "" : "disabled"}>${esc(t("accounting.sale.save"))}</button><button class="btn" onclick="accountingSaleSave(this,true)" ${st.items.length ? "" : "disabled"}>🖨 ${esc(t("accounting.sale.savePrint"))}</button>${receiptWidthSelectHtml()}</div></div>${accountingSaleRecent(a)}`;
}
function accountingSaleTotals() {
  const st = saleState(), sub = saleSubtotal(st), disc = saleDiscount(st, sub);
  const cur = st.items[0] ? st.items[0].currency : (S.currency || "EUR");
  const tv = st.items.length ? taxPreview(st.items.map((i) => ({ gross: i.price * i.qty, productId: i.productId })), disc, ((S._accounting || {}).taxSettings || {}).pricesIncludeTax !== false, (i) => accRateBp(i.productId)) : { total: 0, tax: 0 };
  const total = tv.total || Math.max(sub - disc, 0);
  const paidRaw = String(st.paid || "").replace(",", ".").trim();
  const left = paidRaw === "" ? 0 : Math.max(total - Math.round(Number(paidRaw) * 100), 0);
  const el = document.getElementById("sale-total-tile"); if (el) el.innerHTML = uiTile(t("accounting.sale.total"), fmt(total, cur), "income") + (tv.tax ? uiTile(t(((S._accounting || {}).taxSettings || {}).pricesIncludeTax !== false ? "accounting.tax.inInvoice" : "accounting.tax.onTop"), fmt(tv.tax, cur), "payroll") : "") + (left > 0 ? uiTile(t("accounting.sale.remaining"), fmt(left, cur), "expense") : "");
}
function accountingSaleLines(d) {
  return `<table class="plain-table" style="width:100%;margin:10px 0"><thead><tr><th>${esc(t("accounting.sale.item"))}</th><th>${esc(t("accounting.sale.qty"))}</th><th>${esc(t("accounting.sale.price"))}</th><th>${esc(t("accounting.sale.lineTotal"))}</th></tr></thead><tbody>${d.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.quantity}</td><td>${esc(fmt(l.unitPriceCents, d.currency))}</td><td>${esc(fmt(l.lineTotalCents, d.currency))}</td></tr>`).join("")}</tbody></table>
    <p class="muted">${esc(t("accounting.sale.subtotal"))}: <b>${esc(fmt(d.subtotalCents, d.currency))}</b>${d.discountCents ? ` · ${esc(t("accounting.sale.discount"))}: <b>−${esc(fmt(d.discountCents, d.currency))}</b>` : ""} · ${esc(t("accounting.sale.total"))}: <b>${esc(fmt(d.totalCents, d.currency))}</b>${d.taxCents ? ` · ${esc(t(d.pricesIncludeTax ? "accounting.tax.inInvoice" : "accounting.tax.onTop"))}: <b>${esc(fmt(d.taxCents, d.currency))}</b>` : ""} · ${esc(t("accounting.pay." + d.payMethod))}</p>`;
}
function accountingSaleRecent(a) {
  const list = a.sales || [];
  return `<div class="panel-title" style="margin-top:16px">${esc(t("accounting.sale.recent"))}</div>` + (list.length === 0 ? uiEmpty("🧾", t("accounting.sale.noRecent")) : list.slice(0, 8).map((s) => `<div class="item"><span class="avatar" style="--h:140">#${s.number}</span><div class="item-main"><div class="item-title">${esc(s.customerName || t("accounting.sale.number", { n: s.number }))}</div><div class="item-sub"><bdi>${esc(new Date(s.occurredAt).toLocaleDateString())}</bdi> · ${esc(t("accounting.pay." + s.payMethod))}${s.channel && s.channel !== "SHOP" ? " · " + esc(t("accounting.channel." + s.channel)) : ""}${s.locationId ? " · " + esc(((a.locations || []).find((l) => l.id === s.locationId) || {}).name || "") : ""}</div><div class="btn-row"><button class="btn small soft" onclick="accountingSalePrint('${s.id}')">🖨 ${esc(t("accounting.sale.print"))}</button><button class="btn small outline" onclick="accountingReturnOpen('sales','${s.id}')">${esc(t("accounting.ret.btn"))}</button></div></div><div class="item-end in">${esc(fmt(s.totalCents, s.currency))}</div></div>`).join(""));
}
function accountingSaleAdd() {
  const id = (document.getElementById("sale-product") || {}).value; const qty = Math.floor(Number((document.getElementById("sale-qty") || {}).value));
  if (!id) return toast(t("accounting.sale.pickFirst"));
  if (!(qty > 0)) return toast(t("accounting.invalidAmount"));
  const p = saleProducts(S._accounting).find((x) => x.id === id); if (!p) return;
  accountingSalePush(p, qty);
}
function accountingSalePush(p, qty) {
  const st = saleState();
  const have = st.items.find((i) => i.productId === p.id);
  const total = (have ? have.qty : 0) + qty;
  if (total > p.quantity) { toast(t("accounting.sale.short", { name: p.name })); return false; }
  if (have) have.qty = total; else st.items.push({ productId: p.id, name: p.name, qty, price: p.salePriceCents, currency: p.currency });
  render();
  return true;
}
/** A short beep (a reader scan the app does not know, or cannot sell): the cashier hears it without looking at the screen. */
function accountingBeep(freq) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq || 330; g.gain.value = 0.12; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
    o.onended = () => ctx.close();
  } catch (e) { /* no sound is fine */ }
}
/** One scanned/typed code into the sale: returns the line to show and whether it was accepted. */
async function accountingSaleAddCode(code) {
  const found = await accountingFindByBarcode(code);
  if (!found) return { text: t("accounting.sale.notFound"), ok: false };
  const data = { ...found };
  if (saleState().locationId) { const here = saleProducts(S._accounting).find((x) => x.id === data.id); data.quantity = here ? here.quantity : 0; }
  if (!(data.salePriceCents > 0) || !(data.quantity > 0)) return { text: t("accounting.sale.short", { name: data.name }), ok: false };
  if (!accountingSalePush(data, 1)) return { text: t("accounting.sale.short", { name: data.name }), ok: false };
  const line = saleState().items.find((i) => i.productId === data.id);
  return { text: t("accounting.sale.scanAdded", { name: data.name, n: line ? line.qty : 1 }), ok: true };
}
/** A USB or Bluetooth reader types the code and presses Enter: the item is added and the field is ready for the next scan. */
async function accountingSaleAddBarcode() {
  const input = document.getElementById("sale-barcode");
  const code = barcodeClean((input || {}).value); if (!code) return;
  input.value = "";
  const refocus = () => setTimeout(() => { const el = document.getElementById("sale-barcode"); if (el) el.focus(); }, 60);
  const r = await accountingSaleAddCode(code);
  if (!r.ok) { accountingBeep(); toast(r.text); } else { accountingBeep(880); if (navigator.vibrate) navigator.vibrate(50); }
  refocus();
}
/* Camera scanning inside the sale: the camera stays open and products pass in front of it one after
   another. A code that stays in view counts once; it counts again after 1.5s out of sight. */
let saleScanStream = null, saleScanNote = "";
async function accountingSaleScan() {
  if (saleScanStream) return;
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) return toast(t("accounting.scannerUnavailable"));
  try {
    saleScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch (_) { saleScanStream = null; return toast(t("accounting.sale.cameraDenied")); }
  saleScanNote = "";
  render();
  const detector = new BarcodeDetector();
  let lastCode = "", lastSeen = 0, busy = false;
  const scan = async () => {
    if (!saleScanStream) return;
    const video = document.getElementById("sale-scan-video");
    if (!video) { requestAnimationFrame(scan); return; } // the screen re-rendered; the next frame finds the new element
    if (video.srcObject !== saleScanStream) { video.srcObject = saleScanStream; video.play().catch(() => {}); }
    try {
      const found = await detector.detect(video);
      if (found.length && !busy) {
        const code = barcodeClean(found[0].rawValue), now = Date.now();
        const repeated = code === lastCode && now - lastSeen < 1500;
        if (code === lastCode) lastSeen = now;
        if (code && !repeated) {
          lastCode = code; lastSeen = now; busy = true;
          const r = await accountingSaleAddCode(code);
          saleScanNote = r.text;
          accountingBeep(r.ok ? 880 : 330);
          if (r.ok && navigator.vibrate) navigator.vibrate(50);
          const note = document.getElementById("sale-scan-note"); if (note) note.textContent = r.text;
          busy = false; lastSeen = Date.now();
        }
      }
    } catch (_) { /* a frame the detector cannot read yet */ }
    requestAnimationFrame(scan);
  };
  scan();
}
function accountingSaleStopScan() {
  if (saleScanStream) saleScanStream.getTracks().forEach((tr) => tr.stop());
  saleScanStream = null; saleScanNote = "";
  render();
}
function accountingSaleStep(idx, d) {
  const st = saleState(), line = st.items[idx]; if (!line || line.qty + d < 1) return;
  if (d > 0) { const p = saleProducts(S._accounting).find((x) => x.id === line.productId); if (p && line.qty + d > p.quantity) return toast(t("accounting.sale.short", { name: line.name })); }
  line.qty += d; render();
}
function accountingSaleRemove(idx) { saleState().items.splice(idx, 1); render(); }
function accountingSaleNew() { S._sale = null; render(); }
async function accountingSaleSave(btn, printAfter) {
  const st = saleState(); if (!st.items.length || S._saleSaving) return;
  S._saleSaving = true;
  const sub = saleSubtotal(st);
  const body = { items: st.items.map((i) => ({ productId: i.productId, quantity: i.qty })), payMethod: st.pay, channel: st.channel || "SHOP", locationId: st.locationId || undefined, customerName: st.customer.trim() || undefined };
  if (st.partyId) body.partyId = st.partyId;
  const paidRaw = String(st.paid || "").replace(",", ".").trim();
  if (paidRaw !== "") { const pc = Math.round(Number(paidRaw) * 100); if (!(pc >= 0)) { S._saleSaving = false; return toast(t("accounting.invalidAmount")); } body.paidCents = pc; }
  const v = Number(String(st.discount || "").replace(",", ".")) || 0;
  if (v > 0) { if (st.mode === "percent") body.discountPercent = Math.min(v, 100); else body.discountCents = Math.round(v * 100); }
  if (sub <= 0) { S._saleSaving = false; return; }
  const res = await uiBusy(btn, () => api("POST", "/accounting/sales", body));
  S._saleSaving = false;
  if (!res.ok) {
    const d = res.data && res.data.error && res.data.error.details;
    return toast(d && d.name ? t("accounting.sale.short", { name: d.name }) : errMsg(res.data, t("accounting.deleteFailed")));
  }
  S._sale = { items: [], customer: "", discount: "", mode: "amount", pay: "CASH", channel: st.channel || "SHOP", locationId: st.locationId || "", partyId: "", paid: "", done: res.data };
  toast(t("accounting.sale.saved", { n: res.data.number }));
  if (printAfter) accountingSalePrint(res.data.id, res.data);
  S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
/* Thermal receipt width (58/80 mm), remembered between sales. */
function receiptWidthMm() { return localStorage.getItem("dlk_receipt_mm") === "58" ? 58 : 80; }
function receiptWidthSelectHtml() {
  const w = receiptWidthMm();
  return `<label class="muted">${esc(t("accounting.sale.receiptWidth"))} <select onchange="localStorage.setItem('dlk_receipt_mm',this.value)"><option value="58" ${w === 58 ? "selected" : ""}>58mm</option><option value="80" ${w === 80 ? "selected" : ""}>80mm</option></select></label>`;
}
/** A QR of the invoice summary as a PNG data URI (the QR library already loaded for the membership card), or "". */
function receiptQrDataUri(text) {
  try {
    if (!window.QRCode) return "";
    const box = document.createElement("div");
    box.style.cssText = "position:absolute;left:-9999px;top:0";
    document.body.appendChild(box);
    new QRCode(box, { text, width: 240, height: 240, colorDark: "#000000", colorLight: "#ffffff" });
    const canvas = box.querySelector("canvas");
    const uri = canvas ? canvas.toDataURL("image/png") : "";
    box.remove();
    return uri;
  } catch (_) { return ""; }
}
/** Prints a sale as a thermal receipt (58/80 mm) through the system print dialog, where the shop
    picks its printer. This is not a direct Bluetooth ESC/POS link. */
async function accountingSalePrint(id, known) {
  let data = known;
  if (!data) {
    const res = await api("GET", "/accounting/sales/" + id);
    if (!res.ok) return toast(errMsg(res.data, t("accounting.exportFailed")));
    data = res.data;
  }
  const win = window.open("", "_blank", "noopener,noreferrer,width=420,height=900");
  if (!win) return toast(t("accounting.allowPrint"));
  const w = receiptWidthMm();
  const paid = data.paidCents > 0 ? data.paidCents : data.totalCents;
  const remaining = Math.max(data.totalCents - paid, 0);
  const biz = (S._accounting || {}).taxSettings || {};
  const qr = receiptQrDataUri([biz.businessName, t("accounting.sale.number", { n: data.number }), new Date(data.occurredAt).toLocaleString(), fmt(data.totalCents, data.currency)].filter(Boolean).join("\n"));
  const rows = data.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="n">${l.quantity}</td><td class="n">${esc(fmt(l.unitPriceCents, data.currency))}</td><td class="n">${esc(fmt(l.lineTotalCents, data.currency))}</td></tr>`).join("");
  const line = (label, cents, bold) => `<div class="r${bold ? " b" : ""}"><span>${esc(label)}</span><span>${esc(fmt(cents, data.currency))}</span></div>`;
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.sale.number", { n: data.number }))}</title><style>@page{size:${w}mm auto;margin:2mm}body{font-family:Arial,sans-serif;width:${w - 4}mm;margin:0 auto;color:#000;font-size:${w === 58 ? 11 : 13}px}h1{font-size:${w === 58 ? 15 : 18}px;text-align:center;margin:2px 0}.c{text-align:center}.muted{color:#333;font-size:90%}table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border-bottom:1px dashed #999;padding:3px 1px;text-align:start}.n{text-align:end}.r{display:flex;justify-content:space-between;padding:2px 0}.b{font-weight:bold;font-size:115%}hr{border:none;border-top:1px dashed #999;margin:6px 0}img.qr{display:block;margin:6px auto;width:28mm;height:28mm}@media print{button{display:none}}</style>${biz.businessName ? `<h1>${esc(biz.businessName)}</h1>` : ""}${biz.taxNumber ? `<div class="c muted">${esc(biz.taxNumber)}</div>` : ""}<div class="c b">${esc(t("accounting.sale.number", { n: data.number }))}</div><div class="c muted">${esc(new Date(data.occurredAt).toLocaleString())}${data.customerName ? " · " + esc(data.customerName) : ""} · ${esc(t("accounting.pay." + data.payMethod))}</div><table><thead><tr><th>${esc(t("accounting.sale.item"))}</th><th class="n">${esc(t("accounting.sale.qty"))}</th><th class="n">${esc(t("accounting.sale.price"))}</th><th class="n">${esc(t("accounting.sale.lineTotal"))}</th></tr></thead><tbody>${rows}</tbody></table>${line(t("accounting.sale.subtotal"), data.subtotalCents)}${data.discountCents ? line(t("accounting.sale.discount"), -data.discountCents) : ""}${data.taxCents ? line(t(data.pricesIncludeTax ? "accounting.tax.inInvoice" : "accounting.tax.onTop"), data.taxCents) : ""}<hr>${line(t("accounting.sale.total"), data.totalCents, true)}${line(t("accounting.sale.paid"), paid)}${remaining > 0 ? line(t("accounting.sale.remaining"), remaining) : ""}${qr ? `<img class="qr" src="${qr}">` : ""}<div class="c muted">دليلكم · Dalilacom</div><script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/** The cash box of one day: opening + cash in - cash out = what should be in the box; counting it closes the day. */
// accounting + HR together: shown only to an owner who has both (the server sends nothing otherwise), so nobody sees an empty section
function unifiedSummaryCard(res) {
  const u = res && res.summary;
  if (!u || !u.totals || !u.totals.length) return "";
  const line = (label, value, net) => `<div class="unified-line${net ? " net" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  return `<div class="unified-card"><h3>${esc(t("unified.title"))}</h3>
    <p>${esc(t("unified.note"))} · ${esc(t("unified.employees"))}: ${u.employees || 0}</p>
    ${u.totals.map((x) => `${u.totals.length > 1 ? `<div class="unified-cur">${esc(x.currency)}</div>` : ""}
      ${line(t("accounting.income"), fmt(x.incomeCents, x.currency))}${line(t("unified.salariesPaid"), fmt(x.payrollPaidCents, x.currency))}${line(t("unified.salariesDue"), fmt(x.payrollDueCents, x.currency))}${line(t("unified.net"), fmt(x.netCents, x.currency), true)}`).join("")}</div>`;
}
function accountingCashCard(c) {
  if (!c) return "";
  const cur = c.currency;
  const diff = c.differenceCents;
  const other = c.methods.filter((m) => m.payMethod !== "CASH" && (m.incomeCents || m.expensesCents));
  return `<div class="panel-title" style="margin-top:16px">${esc(t("accounting.cash.title"))}</div>
    <div class="card">
      <p class="muted" style="margin:0 0 10px">${esc(t("accounting.cash.help"))}</p>
      <div class="field"><label>${esc(t("accounting.cash.day"))}</label><input type="date" value="${esc(c.day)}" onchange="accountingCashDay(this.value)" /></div>
      <div class="tiles">${uiTile(t("accounting.cash.opening"), fmt(c.openingCents, cur), "net")}${uiTile(t("accounting.cash.in"), fmt(c.cashInCents, cur), "income")}${uiTile(t("accounting.cash.out"), fmt(c.cashOutCents, cur), "expense")}${uiTile(t("accounting.cash.expected"), fmt(c.expectedCents, cur), "net", true)}</div>
      ${c.withDistributorsCents || c.handedOverCents ? `<p class="muted" style="margin:6px 0">${esc(t("accounting.cash.withDist"))}: ${esc(fmt(c.withDistributorsCents || 0, cur))} · ${esc(t("accounting.cash.handedToday"))}: ${esc(fmt(c.handedOverCents || 0, cur))}</p>` : ""}<div class="chips" style="margin-top:6px">${c.openingSource === "previous" ? uiChip(t("accounting.cash.openingPrev"), "info") : ""}</div>
      ${c.closed ? `<div class="badge ${diff === 0 ? "success" : "warning"}" style="margin:8px 0">${esc(t("accounting.cash.closed"))} · ${esc(t("accounting.cash.counted"))}: ${esc(fmt(c.countedCents, cur))} · ${diff === 0 ? esc(t("accounting.cash.diffOk")) : esc(t("accounting.cash.diff")) + ": " + esc((diff > 0 ? "+" : "−") + fmt(Math.abs(diff), cur))}</div>
        <div class="btn-row"><button class="btn small outline" onclick="accountingCashReopen(this)">${esc(t("accounting.cash.reopen"))}</button></div>`
      : `<div class="field"><label>${esc(t("accounting.cash.counted"))}</label><input id="acc-cash-counted" inputmode="decimal" /></div>
        <div class="btn-row"><button class="btn small" onclick="accountingCashClose(this)">${esc(t("accounting.cash.close"))}</button><button class="btn small soft" onclick="accountingCashOpening()">${esc(t("accounting.cash.setOpening"))}</button></div>`}
      ${c.unspecified && (c.unspecified.incomeCents || c.unspecified.expensesCents) ? `<div class="muted" style="margin-top:10px">${esc(t("accounting.cash.unspecified"))}: +${esc(fmt(c.unspecified.incomeCents, cur))} −${esc(fmt(c.unspecified.expensesCents, cur))}</div>` : ""}
      ${other.length ? `<div class="muted" style="margin-top:10px">${esc(t("accounting.cash.other"))}: ${other.map((m) => esc(t("accounting.pay." + m.payMethod)) + " +" + esc(fmt(m.incomeCents, cur)) + " −" + esc(fmt(m.expensesCents, cur))).join(" · ")}</div>` : ""}
    </div>`;
}
async function accountingCashDay(day) { S._accCashDay = day || null; S._accounting = { ...S._accounting, loading: true }; await loadAccounting(); }
async function accountingCashClose(btn) {
  const c = S._accounting?.cash; if (!c) return;
  const raw = (qs("acc-cash-counted")?.value || "").replace(",", ".");
  const counted = Number(raw);
  if (raw === "" || !Number.isFinite(counted) || counted < 0) return toast(t("accounting.invalidAmount"));
  const res = await uiBusy(btn, () => api("POST", "/accounting/cash/close", { day: c.day, currency: c.currency, countedCents: Math.round(counted * 100) }));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.cash.closedDone")); await loadAccounting();
}
async function accountingCashReopen(btn) {
  const c = S._accounting?.cash; if (!c) return;
  const res = await uiBusy(btn, () => api("DELETE", `/accounting/cash/close?day=${c.day}&currency=${encodeURIComponent(c.currency)}`));
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.cash.reopened")); await loadAccounting();
}
async function accountingCashOpening() {
  const c = S._accounting?.cash; if (!c) return;
  const raw = await uiPrompt(t("accounting.cash.opening"), (c.openingCents / 100).toFixed(2), { numeric: true }); if (raw === null) return;
  const v = Number(raw.replace(",", ".")); if (!Number.isFinite(v) || v < 0) return toast(t("accounting.invalidAmount"));
  const res = await api("PUT", "/accounting/cash/opening", { day: c.day, currency: c.currency, openingCents: Math.round(v * 100) });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t("accounting.cash.openingSaved")); await loadAccounting();
}
function accIsOut(e) { return e.type === "EXPENSE" || e.type === "PAYOUT"; }
/** Money going out: an expense or a payout, or an income taken back by a return (a negative amount). */
function accOut(e) { return accIsOut(e) !== (e.amountCents < 0); }
function accountingCents(id) { return Math.round(Number(qs(id)?.value || 0) * 100); }
async function accountingAddEntry() {
  const body = { type: qs("acc-type").value, category: qs("acc-category").value.trim(), description: qs("acc-description").value.trim(), amountCents: accountingCents("acc-amount"), currency: S.currency || "EUR", payMethod: qs("acc-pay")?.value || "CASH" };
  const { ok, data } = await api("POST", "/accounting/entries", body);
  if (!ok) return toast(errMsg(data, "تعذّر حفظ الحركة"));
  toast(t("accounting.saved")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingAddProduct() {
  const body = { name: qs("acc-product-name").value.trim(), barcode: barcodeClean(qs("acc-barcode").value) || null, salePriceCents: accountingCents("acc-sale-price"), costCents: accountingCents("acc-cost-price"), quantity: Number(qs("acc-quantity").value || 0), currency: S.currency || "EUR" };
  const { ok, data } = await api("POST", "/accounting/products", body);
  if (!ok) return toast(errMsg(data, "تعذّر إضافة المنتج"));
  toast(t("accounting.saved")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingScanInvoice(input) {
  const file = input?.files?.[0]; if (!file) return;
  try {
    const response = await fetch("/accounting/invoices/scan", { method: "POST", headers: { Authorization: "Bearer " + S.token, "Content-Type": file.type }, body: file });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return toast(errMsg(data, t("accounting.invoiceScanFailed")));
    S._accounting.invoiceDraft = data; render();
  } catch (_) { toast(t("accounting.invoiceScanFailed")); }
}
async function accountingConfirmInvoice() {
  const draft = S._accounting?.invoiceDraft; if (!draft?.id) return;
  const body = { description: qs("acc-invoice-description").value.trim(), amountCents: accountingCents("acc-invoice-amount"), category: qs("acc-invoice-category").value.trim(), currency: draft.extracted?.currency || S.currency || "EUR", ...(draft.extracted?.date ? { occurredAt: new Date(`${draft.extracted.date}T12:00:00`).toISOString() } : {}) };
  const { ok, data } = await api("POST", `/accounting/invoices/${draft.id}/confirm`, body);
  if (!ok) return toast(errMsg(data, t("accounting.invoiceSaveFailed")));
  toast(t("accounting.saved")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingSell(id) {
  const product = (S._accounting?.products || []).find(p => p.id === id);
  const quantity = Number(await uiPrompt(t("accounting.sellQuantity"), "1", { numeric: true }));
  if (!quantity) return;
  const payMethod = await uiPick(t("accounting.sellPay"), [["CASH", t("accounting.pay.CASH")], ["BANK", t("accounting.pay.BANK")], ["WALLET", t("accounting.pay.WALLET")]]);
  if (!payMethod) return;
  const { ok, data } = await api("POST", `/accounting/products/${id}/sell`, { quantity, payMethod });
  if (!ok) return toast(errMsg(data, "تعذّر تسجيل البيع"));
  toast(t("accounting.saved")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingAdjustStock(id, isIn) {
  const quantity = Number(await uiPrompt(t(isIn ? "accounting.addQuantity" : "accounting.removeQuantity"), "1", { numeric: true }));
  if (!quantity) return;
  const { ok, data } = await api("POST", `/accounting/products/${id}/stock`, { action: isIn ? "STOCK_IN" : "STOCK_OUT", quantity, note: isIn ? "إدخال يدوي" : "إخراج يدوي" });
  if (!ok) return toast(errMsg(data, "تعذّر تعديل الجرد"));
  S._accounting = { loading: true }; await loadAccounting();
}
/** Gives a product its barcode, changes it, or removes it (empty). A reader types the code in the box and presses Enter. */
async function accountingSetBarcode(id) {
  const p = (S._accounting?.products || []).find((x) => x.id === id); if (!p) return;
  const raw = await uiPrompt(t("accounting.bc.prompt", { name: p.name }), p.barcode || ""); if (raw === null) return;
  const code = barcodeClean(raw);
  if (code === (p.barcode || "")) return;
  const res = await api("PATCH", `/accounting/products/${id}`, { barcode: code || null });
  if (!res.ok) return toast(errMsg(res.data, t("accounting.deleteFailed")));
  toast(t(code ? "accounting.bc.saved" : "accounting.bc.removed")); S._accounting = { ...S._accounting, loading: true }; await loadAccounting();
}
async function accountingSetCost(id) {
  const product = (S._accounting?.products || []).find(p => p.id === id); if (!product) return;
  const raw = await uiPrompt(t("accounting.costPrice"), (product.costCents / 100).toFixed(2), { numeric: true }); if (raw === null) return;
  const amount = Number(raw.replace(",", ".")); if (!Number.isFinite(amount) || amount < 0) return toast(t("accounting.invalidAmount"));
  const { ok, data } = await api("POST", `/accounting/products/${id}/stock`, { action: "ADJUSTMENT", quantity: product.quantity, unitCostCents: Math.round(amount * 100), note: "تحديث تكلفة الشراء" });
  if (!ok) return toast(errMsg(data, "تعذّر تحديث تكلفة المنتج"));
  S._accounting = { loading: true }; await loadAccounting();
}
async function accountingDeleteProduct(id) {
  if (!confirm(t("accounting.confirmDelete"))) return;
  const { ok, data } = await api("DELETE", `/accounting/products/${id}`);
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  toast(t("accounting.deleted")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingDeleteEntry(id) {
  if (!confirm(t("accounting.confirmDelete"))) return;
  const { ok, data } = await api("DELETE", `/accounting/entries/${id}`);
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  toast(t("accounting.deleted")); S._accounting = { loading: true }; await loadAccounting();
}
async function accountingEditEntry(id) {
  const entry = (S._accounting?.summary?.recent || []).find(e => e.id === id); if (!entry) return;
  const description = await uiPrompt(t("accounting.description"), entry.description); if (description === null) return;
  const raw = await uiPrompt(t("accounting.amount"), (entry.amountCents / 100).toFixed(2), { numeric: true }); if (raw === null) return;
  const amount = Number(raw.replace(",", ".")); if (!Number.isFinite(amount) || amount <= 0) return toast(t("accounting.invalidAmount"));
  const { ok, data } = await api("PATCH", `/accounting/entries/${id}`, { description: description.trim(), amountCents: Math.round(amount * 100) });
  if (!ok) return toast(errMsg(data, t("accounting.deleteFailed")));
  toast(t("accounting.saved")); S._accounting = { loading: true }; await loadAccounting();
}
let accountingStream = null;
async function accountingScan() {
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) return toast(t("accounting.scannerUnavailable"));
  try {
    const scanner = document.getElementById("acc-scanner");
    const video = document.getElementById("acc-video");
    scanner.hidden = false;
    accountingStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.srcObject = accountingStream; await video.play();
    const detector = new BarcodeDetector();
    const scan = async () => {
      if (!accountingStream) return;
      const found = await detector.detect(video);
      if (found.length) { qs("acc-barcode").value = found[0].rawValue; accountingStopScan(); await accountingLookupBarcode(); return; }
      requestAnimationFrame(scan);
    };
    scan();
  } catch (_) { accountingStopScan(); toast(t("accounting.scannerUnavailable")); }
}
function accountingStopScan() { if (accountingStream) accountingStream.getTracks().forEach(t => t.stop()); accountingStream = null; if (qs("acc-scanner")) qs("acc-scanner").hidden = true; }
async function accountingLookupBarcode() {
  const code = barcodeClean(qs("acc-barcode")?.value); if (!code) return;
  qs("acc-barcode").value = code;
  const { ok, data } = await api("GET", `/accounting/products/barcode/${encodeURIComponent(code)}`);
  if (ok) { qs("acc-product-name").value = data.name; qs("acc-sale-price").value = (data.salePriceCents / 100).toFixed(2); qs("acc-cost-price").value = (data.costCents / 100).toFixed(2); qs("acc-quantity").value = "0"; toast(t("accounting.barcodeExists", { name: data.name })); }
  else { toast(errMsg(data, t("accounting.newBarcode"))); qs("acc-product-name")?.focus(); }
}
async function downloadAccounting() {
  try {
    const response = await fetch("/accounting/export.csv", { headers: { Authorization: "Bearer " + S.token } });
    if (!response.ok) throw new Error();
    const url = URL.createObjectURL(await response.blob()); const a = document.createElement("a"); a.href = url; a.download = "dalilacom-accounting.csv"; a.click(); URL.revokeObjectURL(url);
  } catch (_) { toast(t("accounting.exportFailed")); }
}
async function printAccountingReport() {
  const { ok, data } = await api("GET", "/accounting/entries");
  if (!ok) return toast(errMsg(data, t("accounting.exportFailed")));
  const rows = (data || []).map(e => `<tr><td>${esc(new Date(e.occurredAt).toLocaleDateString())}</td><td>${esc(e.type === "INCOME" ? t("accounting.income") : t("accounting.expenses"))}</td><td>${esc(e.category)}</td><td>${esc(e.description)}</td><td>${esc(fmt(e.amountCents, e.currency))}</td></tr>`).join("");
  const win = window.open("", "_blank", "noopener,noreferrer,width=900,height=700");
  if (!win) return toast(t("accounting.allowPrint"));
  win.document.write(`<!doctype html><html lang="${LANG}" dir="${LANGS[LANG].dir}"><meta charset="utf-8"><title>${esc(t("accounting.title"))}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{color:#f48050}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:start}th{background:#f7f3f3}@media print{button{display:none}}</style><h1>${esc(t("accounting.title"))}</h1><p>${esc(new Date().toLocaleDateString())}</p><table><thead><tr><th>${esc(t("accounting.date"))}</th><th>${esc(t("accounting.entryType"))}</th><th>${esc(t("accounting.category"))}</th><th>${esc(t("accounting.description"))}</th><th>${esc(t("accounting.amount"))}</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()<\/script></html>`);
  win.document.close();
}

/* ---- Profile tab ---- */

function loadProfileServiceActivity() {
  if (S._profileServiceActivity || !S.token) return;
  S._profileServiceActivity = { loading: true };
  const requests = [api("GET", "/doctor-care"), api("GET", "/appointments/mine"), api("GET", "/fitness-plans/mine")];
  if (S.role === "CUSTOMER") requests.push(api("GET", "/fitness-enrollments/mine"));
  if (S.role === "MERCHANT") requests.push(api("GET", "/merchant/me"));
  Promise.all(requests).then(results => {
    const [care, appointments, plans] = results;
    const enrollmentData = S.role === "CUSTOMER" ? results[3] : null;
    const merchant = S.role === "MERCHANT" ? results[3] : null;
    const doctorCare = care.ok ? care.data : null;
    S._profileServiceActivity = {
      hasMedicalActivity: !!((doctorCare?.requests || []).length || (doctorCare?.doctors || []).length || (appointments.ok && (appointments.data.items || []).length)),
      isDoctor: !!(doctorCare?.mode === "DOCTOR"),
      hasTrainingActivity: !!((plans.ok && (plans.data.items || []).length) || (enrollmentData?.ok && (enrollmentData.data.items || []).length)),
      isFitnessProvider: !!(merchant?.ok && merchant.data.isFitnessProvider),
      loadedAt: Date.now(),
    };
    render();
  }).catch(() => { S._profileServiceActivity = { hasMedicalActivity: false, isDoctor: false, hasTrainingActivity: false, isFitnessProvider: false, loadedAt: Date.now() }; render(); });
}

function profileServiceLinksHtml() {
  if (S._profileServiceActivity && !S._profileServiceActivity.loading && Date.now() - (S._profileServiceActivity.loadedAt || 0) > 30000) S._profileServiceActivity = null;
  if (!S._profileServiceActivity) loadProfileServiceActivity();
  const activity = S._profileServiceActivity;
  if (!activity || activity.loading) return "";
  if (S.role === "CUSTOMER") return `${activity.hasMedicalActivity ? `<button class="btn outline" style="max-width:280px" onclick="openDoctorCare()">🩺 ${esc(t("care.title"))}</button><div style="height:8px"></div><button class="btn outline" style="max-width:280px" onclick="openDoctorAppointments()">📅 ${esc(t("appointment.myAppointments"))}</button><div style="height:8px"></div>` : ""}${activity.hasTrainingActivity ? `<button class="btn outline" style="max-width:280px" onclick="openMyFitnessPlans()">🏋️ ${esc(t("fitness.myPlans"))}</button>` : ""}`;
  if (S.role === "MERCHANT" && activity.isDoctor) return `<button class="btn outline" style="max-width:280px" onclick="openDoctorCare()">🩺 ${esc(t("care.title"))}</button><div style="height:8px"></div><button class="btn outline" style="max-width:280px" onclick="openDoctorAppointments()">📅 ${esc(t("appointment.myAppointments"))}</button><div style="height:8px"></div>`;
  return "";
}

/* ---- The account page: a header, three quick tiles, then the rest grouped in sections that open one at a time ---- */

// some labels already start with their own emoji: the row has an icon of its own, so that is dropped
function plainLabel(text) { return String(text).replace(/^[^\p{L}\p{N}]+/u, ""); }
// The account page draws line icons, not emoji (one look with the app): each symbol the rows pass maps to a small svg.
const PROF_SVG = (() => {
  const g = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return {
    "⚙️": g('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
    "⬇️": g('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    "↩︎": g('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>'),
    "♥": g('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>'),
    "⭐": g('<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z"/>'),
    "🏋️": g('<path d="M6 7v10M18 7v10M3 9.5v5M21 9.5v5M6 12h12"/>'),
    "🏪": '<span class="prof-svg">' + ICON.store + '</span>',
    "👛": g('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2.5"/><path d="M16 13.5h.01"/>'),
    "📋": g('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>'),
    "📍": g('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>'),
    "📢": g('<path d="M4 10v4h3l7 4V6l-7 4H4ZM18 9a4 4 0 0 1 0 6"/>'),
    "📣": g('<path d="M4 10v4h3l7 4V6l-7 4H4ZM18 9a4 4 0 0 1 0 6"/>'),
    "📦": '<span class="prof-svg">' + ICON.box + '</span>',
    "🛍️": '<span class="prof-svg">' + ICON.bag + '</span>',
    "🛒": '<span class="prof-svg">' + ICON.cart + '</span>',
    "🤝": g('<path d="M3 11l4-4 5 3 5-3 4 4-6 6-3-2-3 2Z"/><path d="M9 14l2 2"/>'),
    "🧾": '<span class="prof-svg">' + ICON.orders + '</span>',
    "🛡️": g('<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6Z"/>'),
    "🩺": g('<path d="M6 4v5a4 4 0 0 0 8 0V4M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>'),
    "📷": g('<path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.4"/>'),
    "✍️": g('<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>'),
    "🚚": g('<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/>'),
    "✨": g('<path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6ZM18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z"/>'),
    "🏷️": '<span class="prof-svg">' + ICON.tag + '</span>',
    "🏬": g('<path d="M4 20V6l8-3 8 3v14M9 20v-4h6v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01"/>'),
    "🕒": g('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    "💰": g('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>'),
  };
})();
const profIco = (sym) => PROF_SVG[sym] || sym;

function profRow(icon, label, onclick, sub) {
  return `<button class="prof-row" onclick="${onclick}"><span class="prof-row-ico">${profIco(icon)}</span><span class="prof-row-text"><b>${esc(plainLabel(label))}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="prof-chev"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span></button>`;
}
function profSection(id, icon, title, sub, body) {
  const open = (S._profAcc || {}).open === id;
  return `<section class="acc ${open ? "open" : ""}">
    <button class="acc-head" onclick="toggleProfSection('${id}')" aria-expanded="${open}">
      <span class="acc-ico">${profIco(icon)}</span>
      <span class="acc-title"><b>${esc(title)}</b><small>${esc(sub)}</small></span>
      <span class="acc-chev"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
    </button>
    ${open ? `<div class="acc-body">${body}</div>` : ""}
  </section>`;
}
function toggleProfSection(id) {
  S._profAcc = S._profAcc || {};
  S._profAcc.open = S._profAcc.open === id ? null : id;
  render();
}

function tabProfile() {
  if (!S._sellerPays) { S._sellerPays = { loading: true, methods: [] }; loadSellerPaymentMethods(); }
  if (S.role === "MERCHANT" && !S._fitnessAccessChecked) loadFitnessAccess();
  if (S._profile == null) { S._profile = {}; loadProfile(); }
  if (S.account == null) { S.account = {}; loadAccountInfo(); }
  if (S._refMe == null) loadRefMe();
  const p = S._profile;

  const buy = [
    profRow("🛒", t("profile.myCart"), "setHomeTab('cart')"),
    profRow("📦", t("tab.orders"), "setHomeTab('orders')"),
    profRow("♥", t("profile.favorites"), "go('favorites')"),
    profRow("🧾", t("dh.titleMine"), "openDiscountHistory('mine')"),
    profRow("🛍️", t("prof.usedMarket"), "S._market=null;go('marketplace')"),
  ].join("");

  const wallet = [
    profRow("👛", t("profile.walletBalance"), "go('wallet')"),
    profRow("⭐", t("plans.title"), "S._allPlans=null;go('allPlans')"),
    // every payout service here is Syrian: the server says available:false outside Syria, and the box is not shown at all
    `<div class="acc-sub">${sellerPayoutSettingsHtml()}</div>`,
  ].join("");

  const business = S.role === "MERCHANT"
    ? [
        profRow("🏪", t("profile.merchantMode"), "S._mstat=null;S.merchantTab='catalog';go('merchantMode')"),
        profRow("🛍️", t("sp.title"), "openStorePlans()"),
        profRow("📍", t("profile.mapListing"), "S._mprof=null;go('merchantProfile')"),
        profRow("📢", t("profile.myAds"), "S._myAds=null;go('myAds')"),
        profRow("🤝", t("profile.affiliates"), "openMyMarketingTeam()"),
      ].join("")
    : S.role === "CUSTOMER"
      ? [
          profRow("📍", t("profile.registerMerchant"), "go('merchantRegister',{mode:'map'})", t("profile.mapActivitySub")),
          profRow("🛍️", t("profile.openOnlineStore"), "go('merchantRegister',{mode:'store'})", t("profile.startSellingSub")),
        ].join("")
      : "";

  const marketing = S._refMe ? profRow("📣", t(S._refMe.isMarketer ? "ref.title" : "ref.become"), "go('marketing')") : "";

  const fitness = S._fitnessAccess
    ? profRow("🏋️", t("fitness.profile"), "openFitnessProfile()") + profRow("📋", t("fitness.plansTitle"), "openFitnessPlans()")
    : "";
  const serviceLinks = profileServiceLinksHtml();
  const services = fitness + (serviceLinks ? `<div class="acc-legacy">${serviceLinks}</div>` : "");

  const privacy = `
    <div class="switch-row"><span>${esc(t("profile.shareLocation"))}</span><label class="switch"><input type="checkbox" ${shareLocationOn() ? "checked" : ""} onchange="setShareLocation(this.checked)" /><span class="track"></span></label></div>
    <p class="muted" style="margin:4px 0 10px">${esc(t("profile.shareLocationSub"))}</p>
    ${shareLocationOn() ? myLocationHtml() : ""}`;

  if (S._shopNotif == null) loadShopNotif();
  const shopNotif = `
    <div class="switch-row"><span>${esc(t("profile.shopNotif"))}</span><label class="switch"><input type="checkbox" ${S._shopNotif && S._shopNotif.on ? "checked" : ""} ${S._shopNotif && S._shopNotif.loading ? "disabled" : ""} onchange="setShopNotif(this.checked)" /><span class="track"></span></label></div>
    <p class="muted" style="margin:4px 0 10px">${esc(t("profile.shopNotifSub"))}</p>`;

  const account = [
    shopNotif,
    profRow("⚙️", t("profile.account"), "S._acct=null;go('account')"),
    profRow("⬇️", t("profile.exportData"), "downloadMyData()"),
    profRow("↩︎", t("profile.logout"), "doLogout()"),
    `<button class="link-btn acc-danger" onclick="deleteMyAccount()">${esc(t("profile.deleteAccount"))}</button>`,
  ].join("");

  return `
    <div class="prof">
      <div class="prof-head">
        ${avatarHtml(p.avatarUrl, p.fullName, "huge")}
        <h1>${esc(p.fullName || t("profile.myAccount"))}</h1>
        ${p.bio ? `<p class="muted">${esc(p.bio)}</p>` : ""}
        <button class="prof-edit" onclick="go('profileEdit')"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg> ${esc(plainLabel(t("profile.edit")))}</button>
      </div>
      <div class="prof-quick">
        <button onclick="setHomeTab('cart')"><span>🛒</span>${esc(plainLabel(t("profile.myCart")))}</button>
        <button onclick="setHomeTab('orders')"><span>📦</span>${esc(plainLabel(t("tab.orders")))}</button>
        <button onclick="toggleProfSection('wallet')"><span>👛</span>${esc(plainLabel(t("profile.wallet")))}</button>
      </div>
      ${verifyBannerHtml()}
      <div class="acc-list">
        ${profSection("buy", "🛒", t("prof.sec.buy"), t("prof.sec.buySub"), buy)}
        ${profSection("wallet", "👛", t("prof.sec.wallet"), t("prof.sec.walletSub"), wallet)}
        ${business ? profSection("business", "🏪", t("prof.sec.business"), t("prof.sec.businessSub"), business) : ""}
        ${marketing ? profSection("marketing", "📣", t("prof.sec.marketing"), t("prof.sec.marketingSub"), marketing) : ""}
        ${services ? profSection("services", "🩺", t("prof.sec.services"), t("prof.sec.servicesSub"), services) : ""}
        ${profSection("privacy", "📍", t("prof.sec.privacy"), t("prof.sec.privacySub"), privacy)}
        ${S.role === "ADMIN" ? profSection("admin", "🛡️", t("prof.sec.admin"), t("prof.sec.adminSub"), profRow("📣", t("adr.title"), "S._adr=null;go('adminReview')")) : ""}
        ${profSection("account", "⚙️", t("prof.sec.account"), t("prof.sec.accountSub"), account)}
      </div>
      ${followUsHtml(true)}
      ${legalLinksHtml()}
    </div>
  `;
}

const PAYOUT_OPTIONS = [["BANK_ALSHAM", "بنك الشام"], ["SYRIATEL", "سيرياتل كاش"], ["MTN", "MTN كاش"]];
/** The ways this person can be paid: the server leaves the Syrian ones out abroad. */
function payoutOptions() {
  const providers = S._sellerPays?.providers || [];
  return [...PAYOUT_OPTIONS, ...DIRECT_METHODS.map((p) => [p, t("paym." + p)])].filter(([p]) => providers.includes(p));
}
function sellerPayoutSettingsHtml() {
  const state = S._sellerPays || { loading: true, methods: [] };
  if (state.loading) return `<div class="card" style="width:min(100%,420px)">جارٍ تحميل وسائل استلام الأموال…</div>`;
  const byProvider = Object.fromEntries((state.methods || []).map((method) => [method.provider, method]));
  return `<div class="card" style="width:min(100%,420px);text-align:right"><div class="section-title" style="margin-top:0">كيف تستلم أموال مبيعاتك؟</div><p class="muted">اختر الوسائل التي لديك. لن تظهر للزبون إلا بعد أن يطلب منك منتجًا.</p><p class="muted">${esc(t("paym.direct"))}</p>${payoutOptions().map(([provider, label]) => { const method = byProvider[provider] || {}; return `<div class="payout-item"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="payout-on-${provider}" ${method.isEnabled ? "checked" : ""}><strong>${esc(label)}</strong></label><div class="field"><label>الاسم المسجل</label><input id="payout-name-${provider}" value="${esc(method.recipientName || "")}" placeholder="الاسم كما يظهر في الحساب" /></div><div class="field"><label>${esc(t("paym.account." + (DIRECT_METHODS.includes(provider) ? provider : "other")))}</label><input id="payout-account-${provider}" value="${esc(method.accountNumber || "")}" dir="ltr" /></div></div>`; }).join("")}<button class="btn" ${state.saving ? "disabled" : ""} onclick="saveSellerPaymentMethods()">${state.saving ? "جارٍ الحفظ…" : "حفظ وسائل الاستلام"}</button></div>`;
}
async function loadSellerPaymentMethods() {
  const { ok, data } = await api("GET", "/profile/payment-methods");
  S._sellerPays = { loading: false, providers: ok ? data.providers : [], methods: ok ? data.methods : [], available: ok ? data.available !== false : true, error: ok ? "" : errMsg(data, "تعذّر تحميل وسائل الاستلام") };
  render();
}
async function saveSellerPaymentMethods() {
  const providers = S._sellerPays.providers || [];
  const methods = payoutOptions().flatMap(([provider]) => {
    const enabled = qs(`payout-on-${provider}`)?.checked;
    const recipientName = qs(`payout-name-${provider}`)?.value.trim() || "";
    const accountNumber = qs(`payout-account-${provider}`)?.value.trim() || "";
    if (!enabled && !recipientName && !accountNumber) return [];
    if (!recipientName || !accountNumber) { S.error = "أكمل الاسم ورقم الحساب لكل وسيلة اخترتها"; return null; }
    return [{ provider, recipientName, accountNumber, isEnabled: enabled }];
  });
  if (methods.some((entry) => entry === null)) return render();
  S._sellerPays.saving = true; render();
  const { ok, data } = await api("PUT", "/profile/payment-methods", { methods, managed: providers });
  S._sellerPays = { loading: false, providers, methods: ok ? data.methods : S._sellerPays.methods, available: ok ? data.available !== false : S._sellerPays.available, error: ok ? "" : errMsg(data, "تعذّر الحفظ") };
  if (!ok) S.error = S._sellerPays.error; else toast("تم حفظ وسائل الاستلام");
  render();
}
function openDoctorCare() { S._doctorCare = null; S._careSelected = null; S._careRecords = null; go("doctorCare"); }
async function loadDoctorCare() {
  const { ok, data } = await api("GET", "/doctor-care");
  S._doctorCare = ok ? data : { error: errMsg(data, t("care.loadFailed")) };
  render();
}
async function loadCareRecords(id) {
  S._careSelected = id;
  S._careRecords = null;
  render();
  const { ok, data } = await api("GET", `/doctor-care/connections/${encodeURIComponent(id)}/records`);
  S._careRecords = ok ? data.items || [] : [];
  if (!ok) toast(errMsg(data, t("care.loadFailed")));
  render();
}
function screenDoctorCare() {
  const d = S._doctorCare;
  if (!d) { loadDoctorCare(); return spinner(); }
  if (d.error) return `<div class="screen-pad">${backRow()}<p class="error-banner">${esc(d.error)}</p></div>`;
  const selected = S._careSelected;
  const connection = d.mode === "DOCTOR" ? (d.patients || []).find(x => x.id === selected) : (d.doctors || []).find(x => x.id === selected);
  const records = S._careRecords || [];
  const statusText = (s) => ({ PENDING: t("care.pending"), ACTIVE: t("care.active"), REVOKED: t("care.revoked"), DECLINED: t("care.declined") }[s] || s);
  return `<div class="screen-pad" style="max-width:760px;margin:auto;padding:20px">
    ${backRow()}
    <h1 class="screen-title">🩺 ${esc(t("care.title"))}</h1>
    <p class="muted">${esc(t("care.privacy"))}</p>
    ${d.mode === "DOCTOR" ? `<h2>${esc(t("care.myPatients"))}</h2>
      ${!d.doctor.approved ? `<p class="error-banner">${esc(t("care.needApproval"))}</p>` : `<form onsubmit="event.preventDefault();requestPatient()" class="card" style="padding:16px"><label>${esc(t("care.patientEmail"))}</label><input id="care-email" type="email" autocomplete="email" required placeholder="name@example.com"><button class="btn" style="margin-top:10px">${esc(t("care.sendRequest"))}</button></form>`}
      ${(d.patients || []).map(p => `<div class="card" style="padding:14px;margin:10px 0"><b>${esc(p.patient.fullName)}</b><div class="muted">${esc(p.patient.email)} · ${esc(statusText(p.status))}</div>${p.status === "ACTIVE" ? `<button class="btn outline" onclick="loadCareRecords('${esc(p.id)}')">${esc(t("care.openRecord"))}</button>` : ""}</div>`).join("") || `<p class="empty">${esc(t("care.emptyPatients"))}</p>`}`
      : `<h2>${esc(t("care.requests"))}</h2>
      ${(d.requests || []).map(x => `<div class="card" style="padding:14px;margin:10px 0"><b>${esc(x.doctor.businessName)}</b><p>${esc(t("care.requestExplain"))}</p><button class="btn" onclick="answerCareRequest('${esc(x.id)}',true)">${esc(t("care.accept"))}</button> <button class="btn outline" onclick="answerCareRequest('${esc(x.id)}',false)">${esc(t("care.decline"))}</button></div>`).join("") || `<p class="empty">${esc(t("care.noRequests"))}</p>`}
      <h2>${esc(t("care.myDoctors"))}</h2>
      ${(d.doctors || []).map(x => `<div class="card" style="padding:14px;margin:10px 0"><b>${esc(x.doctor.businessName)}</b><div class="muted">${esc(statusText(x.status))}</div>${x.status !== "PENDING" ? `<button class="btn outline" onclick="loadCareRecords('${esc(x.id)}')">${esc(t("care.openRecord"))}</button>` : ""}${x.status === "ACTIVE" ? ` <button class="link-btn" onclick="revokeCare('${esc(x.id)}')">${esc(t("care.revoke"))}</button>` : ""}</div>`).join("") || `<p class="empty">${esc(t("care.noDoctors"))}</p>`}`}
    ${connection && (connection.status === "ACTIVE" || (d.mode === "PATIENT" && connection.status === "REVOKED")) ? `<section style="margin-top:20px"><h2>${esc(t("care.records"))}</h2>${records.map(r => `<article class="card" style="padding:14px;margin:10px 0"><b>${esc(t("care.kind." + r.kind))}: ${esc(r.title)}</b><div class="muted">${esc(new Date(r.createdAt).toLocaleString())} · ${esc(r.authorName || "")}</div><p style="white-space:pre-wrap">${esc(r.body)}</p></article>`).join("") || `<p class="empty">${esc(t("care.noRecords"))}</p>`}${d.mode === "DOCTOR" ? `<form onsubmit="event.preventDefault();addCareRecord('${esc(connection.id)}')" class="card" style="padding:14px"><label>${esc(t("care.kindLabel"))}</label><select id="care-kind"><option value="VISIT">${esc(t("care.kind.VISIT"))}</option><option value="DIAGNOSIS">${esc(t("care.kind.DIAGNOSIS"))}</option><option value="MEDICATION">${esc(t("care.kind.MEDICATION"))}</option><option value="INSTRUCTIONS">${esc(t("care.kind.INSTRUCTIONS"))}</option><option value="FOLLOW_UP">${esc(t("care.kind.FOLLOW_UP"))}</option></select><input id="care-record-title" required minlength="2" maxlength="100" placeholder="${esc(t("care.recordTitle"))}"><textarea id="care-record-body" required minlength="2" maxlength="4000" placeholder="${esc(t("care.recordBody"))}"></textarea><button class="btn">${esc(t("care.saveRecord"))}</button></form>` : ""}</section>` : ""}
  </div>`;
}
async function requestPatient() {
  const email = document.getElementById("care-email")?.value?.trim();
  const { ok, data } = await api("POST", "/doctor-care/requests", { email });
  if (!ok) return toast(errMsg(data, t("care.actionFailed")));
  toast(t("care.requestSent")); loadDoctorCare();
}
async function answerCareRequest(id, accept) {
  const { ok, data } = await api("POST", `/doctor-care/requests/${encodeURIComponent(id)}/respond`, { accept });
  if (!ok) return toast(errMsg(data, t("care.actionFailed")));
  S._careSelected = null; loadDoctorCare();
}
async function revokeCare(id) {
  if (!confirm(t("care.revokeConfirm"))) return;
  const { ok, data } = await api("POST", `/doctor-care/connections/${encodeURIComponent(id)}/revoke`, {});
  if (!ok) return toast(errMsg(data, t("care.actionFailed")));
  S._careSelected = null; loadDoctorCare();
}
async function addCareRecord(id) {
  const kind = document.getElementById("care-kind")?.value;
  const title = document.getElementById("care-record-title")?.value?.trim();
  const body = document.getElementById("care-record-body")?.value?.trim();
  const { ok, data } = await api("POST", `/doctor-care/connections/${encodeURIComponent(id)}/records`, { kind, title, body });
  if (!ok) return toast(errMsg(data, t("care.actionFailed")));
  toast(t("care.saved")); loadCareRecords(id);
}

function openDoctorAppointments(doctorId) {
  S._appointmentUi = { doctorId: doctorId || null, loading: true };
  go("doctorAppointments", doctorId ? { doctorId } : {});
  if (doctorId) loadDoctorSlots(doctorId); else loadAppointmentDashboard();
}
async function loadDoctorSlots(doctorId) {
  const { ok, data } = await api("GET", `/appointments/doctors/${encodeURIComponent(doctorId)}/slots?days=31`);
  S._appointmentUi = { ...(S._appointmentUi || {}), loading: false, schedule: ok ? data : null, error: ok ? null : errMsg(data, t("appointment.loadFailed")) };
  render();
}
async function loadAppointmentDashboard() {
  const [mine, care, merchant] = await Promise.all([api("GET", "/appointments/mine"), api("GET", "/doctor-care"), api("GET", "/merchant/me")]);
  const isDoctor = care.ok && care.data.mode === "DOCTOR";
  const isFitness = merchant.ok && merchant.data.isFitnessProvider;
  const dashboard = { loading: false, mine: mine.ok ? mine.data.items || [] : [], doctorMode: isDoctor || isFitness, isFitness, approved: (isDoctor && care.data.doctor.approved) || (isFitness && merchant.data.approvalStatus === "APPROVED") };
  if (dashboard.approved) {
    const [settings, appointments] = await Promise.all([api("GET", "/appointments/settings"), api("GET", "/appointments/doctor/mine")]);
    dashboard.settings = settings.ok ? settings.data : null;
    dashboard.doctorAppointments = appointments.ok ? appointments.data.items || [] : [];
  }
  S._appointmentUi = dashboard; render();
}
function screenDoctorAppointments() {
  const ui = S._appointmentUi;
  const doctorId = S.params.doctorId;
  if (!ui || ui.loading) return `<div class="screen-pad">${backRow()}${spinner()}</div>`;
  if (doctorId) {
    const schedule = ui.schedule;
    if (!schedule) return `<div class="screen-pad">${backRow()}<p class="error-banner">${esc(ui.error || t("appointment.loadFailed"))}</p></div>`;
    const days = schedule.days || [];
    const selectedDate = ui.selectedDate || days.find(d => d.slots.length)?.date;
    const day = days.find(d => d.date === selectedDate);
    return `<div class="screen-pad" style="max-width:760px;margin:auto;padding:20px">${backRow()}<h1 class="screen-title">${esc(t("appointment.title"))}</h1><h2>${esc(schedule.doctor.name)}</h2>${schedule.doctor.address ? `<p>📍 ${esc(schedule.doctor.address)}</p>` : ""}<p class="muted">${esc(t("appointment.duration", { n: schedule.slotMinutes || 30 }))}</p>
      ${days.length ? `<label>${esc(t("appointment.chooseDay"))}</label><select onchange="S._appointmentUi.selectedDate=this.value;S._appointmentUi.selectedStart=null;render()">${days.map(d => `<option value="${esc(d.date)}" ${d.date === selectedDate ? "selected" : ""}>${esc(new Date(d.date + "T12:00:00").toLocaleDateString())}${d.slots.length ? ` · ${d.slots.length} ${esc(t("appointment.available"))}` : ` · ${esc(t("appointment.none"))}`}</option>`).join("")}</select>
      <label>${esc(t("appointment.kind"))}</label><select id="appointment-kind" onchange="S._appointmentUi.kind=this.value"><option value="VISIT" ${ui.kind !== "FOLLOW_UP" ? "selected" : ""}>${esc(t("appointment.visit"))}</option><option value="FOLLOW_UP" ${ui.kind === "FOLLOW_UP" ? "selected" : ""}>${esc(t("appointment.followUp"))}</option></select>
      <label style="display:block;margin-top:12px"><input id="appointment-share-medical" type="checkbox" ${ui.shareMedical ? "checked" : ""} onchange="S._appointmentUi.shareMedical=this.checked"> ${esc(t("appointment.shareMedical"))}</label><p class="muted">${esc(t("appointment.shareMedicalHelp"))}</p><label>${esc(t("appointment.visitReason"))}</label><textarea maxlength="1000" oninput="S._appointmentUi.visitReason=this.value">${esc(ui.visitReason || "")}</textarea>
      <h3>${esc(t("appointment.chooseTime"))}</h3>${day?.slots.length ? `<div style="display:flex;flex-wrap:wrap;gap:8px">${day.slots.map(s => `<button class="btn ${ui.selectedStart === s.startsAt ? "" : "outline"}" onclick="S._appointmentUi.selectedStart='${esc(s.startsAt)}';render()">${esc(s.time)}</button>`).join("")}</div><button class="btn" style="margin-top:16px" ${!ui.selectedStart ? "disabled" : ""} onclick="bookDoctorAppointment('${esc(doctorId)}')">${esc(t("appointment.book"))}</button>` : `<p class="muted">${esc(t("appointment.dayFull"))}</p>`}` : `<p class="muted">${esc(t("appointment.noAvailability"))}</p>`}
      <p class="muted">${esc(t("appointment.noRecordNeeded"))}</p><p class="muted">${esc(t("appointment.shareInfo"))}</p></div>`;
  }
  const status = (s) => ({ CONFIRMED: t("appointment.confirmed"), CANCELLED: t("appointment.cancelled"), COMPLETED: t("appointment.completed"), NO_SHOW: t("appointment.noShow") }[s] || s);
  const card = (x, doctorSide) => `<div class="card" style="padding:14px;margin:8px 0"><b>${esc(doctorSide ? x.patient.fullName : x.doctor.businessName)}</b><div class="muted">${esc(new Date(x.startsAt).toLocaleString())} · ${esc(status(x.status))} · ${esc(t(x.kind === "FOLLOW_UP" ? "appointment.followUp" : "appointment.visit"))}</div>${doctorSide ? `<div class="muted">${esc(x.patient.email)}${x.patient.phone ? " · " + esc(x.patient.phone) : ""}</div>${x.medicalFileShared ? `${x.visitReason ? `<div><b>${esc(t("appointment.visitReason"))}:</b> ${esc(x.visitReason)}</div>` : ""}${x.latestDiagnosis ? `<div class="card" style="padding:10px;margin-top:8px"><b>${esc(t("appointment.diagnosis"))}: ${esc(x.latestDiagnosis.title || "")}</b><div>${esc(x.latestDiagnosis.body || "")}</div></div>` : `<div class="muted">${esc(t("appointment.noDiagnosis"))}</div>`}` : `<div class="muted">${esc(t("appointment.noMedicalShare"))}</div>`}` : x.doctor.address ? `<div class="muted">${esc(x.doctor.address)}</div>` : ""}${x.status === "CONFIRMED" && new Date(x.startsAt) > new Date() ? `<button class="link-btn" onclick="cancelDoctorAppointment('${esc(x.id)}')">${esc(t("appointment.cancel"))}</button>` : ""}</div>`;
  let doctorPanel = "";
  if (ui.doctorMode) {
    if (!ui.approved) doctorPanel = `<h2>${esc(t("appointment.doctorBookings"))}</h2><p class="muted">${esc(t("care.needApproval"))}</p>`;
    else {
      const hoursNotice = ui.settings?.hasHours ? "" : `<p class="error-banner">${esc(t("appointment.hoursNeeded"))} <button class="link-btn" onclick="S._merchantHours=null;go('merchantHours')">${esc(t("appointment.setHours"))}</button></p>`;
      const durations = [10, 15, 20, 30, 45, 60].map(n => `<option value="${n}" ${Number(ui.settings?.slotMinutes || 30) === n ? "selected" : ""}>${n} ${esc(t("appointment.minutes"))}</option>`).join("");
      const upcoming = (ui.doctorAppointments || []).map(x => card(x, true)).join("") || `<p class="empty">${esc(t("appointment.noBookings"))}</p>`;
      doctorPanel = `<h2>${esc(t(ui.isFitness ? "appointment.trainerBookings" : "appointment.doctorBookings"))}</h2>${hoursNotice}<form class="card" style="padding:14px" onsubmit="event.preventDefault();saveDoctorAppointmentSettings()"><label><input id="appointment-enabled" type="checkbox" ${ui.settings?.enabled ? "checked" : ""}> ${esc(t("appointment.enable"))}</label><label>${esc(t("appointment.slotDuration"))}</label><select id="appointment-duration">${durations}</select><label>${esc(t("appointment.advanceDays"))}</label><input id="appointment-advance" type="number" min="7" max="90" value="${Number(ui.settings?.advanceDays || 30)}"><button class="btn">${esc(t("appointment.saveSettings"))}</button></form>${upcoming}`;
    }
  }
  return `<div class="screen-pad" style="max-width:760px;margin:auto;padding:20px">${backRow()}<h1 class="screen-title">${esc(t("appointment.myAppointments"))}</h1><h2>${esc(t("appointment.myBookings"))}</h2>${ui.mine.length ? ui.mine.map(x => card(x, false)).join("") : `<p class="empty">${esc(t("appointment.noBookings"))}</p>`}${doctorPanel}</div>`;
}
async function bookDoctorAppointment(doctorId) {
  const startsAt = S._appointmentUi?.selectedStart;
  if (!startsAt) return;
  if (!S.token) { setAfterLogin("doctorAppointments", { doctorId }); toast(t("appointment.loginRequired")); return go("login"); }
  const { ok, data } = await api("POST", `/appointments/doctors/${encodeURIComponent(doctorId)}/book`, { startsAt, kind: S._appointmentUi.kind || "VISIT", shareMedicalFile: S._appointmentUi.shareMedical === true, visitReason: S._appointmentUi.visitReason || "" });
  if (!ok) { toast(errMsg(data, t("appointment.bookFailed"))); loadDoctorSlots(doctorId); return; }
  toast(t("appointment.booked")); S._appointmentUi.selectedStart = null; loadDoctorSlots(doctorId);
  S._profileServiceActivity = null;
}
async function saveDoctorAppointmentSettings() {
  const body = { enabled: document.getElementById("appointment-enabled")?.checked, slotMinutes: Number(document.getElementById("appointment-duration")?.value), advanceDays: Number(document.getElementById("appointment-advance")?.value) };
  const { ok, data } = await api("PUT", "/appointments/settings", body);
  if (!ok) return toast(errMsg(data, t("appointment.saveFailed")));
  toast(t("appointment.settingsSaved")); loadAppointmentDashboard();
}
async function cancelDoctorAppointment(id) {
  if (!confirm(t("appointment.cancelConfirm"))) return;
  const { ok, data } = await api("POST", `/appointments/${encodeURIComponent(id)}/cancel`, {});
  if (!ok) return toast(errMsg(data, t("appointment.cancelFailed")));
  toast(t("appointment.cancelled")); loadAppointmentDashboard();
}

function openMyMarketingTeam() {
  if (S.role !== "MERCHANT") return toast(t("profile.merchantOnlyTeam"));
  S.merchantTab = "catalog";
  S._catalog = null;
  S._openMarketingTeam = true;
  go("merchantMode");

}

/* ================= MARKETING: my referral link, the people I brought, what I earned ================= */

const JOIN_KEY = "dlk_join";

/** A link with ?join=CODE remembers the code until the person signs up (or signs in with Google or Facebook). */
function captureJoin() {
  const q = new URLSearchParams(location.search);
  const code = (q.get("join") || "").trim().toUpperCase();
  if (!code) return;
  try { localStorage.setItem(JOIN_KEY, code); } catch (e) {}
  q.delete("join");
  try { history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q.toString() : "")); } catch (e) {}
}
const storedJoin = () => { try { return localStorage.getItem(JOIN_KEY) || ""; } catch (e) { return ""; } };
const forgetJoin = () => { try { localStorage.removeItem(JOIN_KEY); } catch (e) {} };

/** A person who signed in or up with a social account claims the remembered code once. */
async function claimStoredJoin() {
  const code = storedJoin();
  if (!code || !S.token) return;
  forgetJoin();
  await api("POST", "/referral/use", { code });
  S._refMe = null;
}

async function loadRefMe() {
  const { ok, data } = await api("GET", "/referral/me");
  S._refMe = ok ? data : { isMarketer: false };
  render();
}

async function refUseCode() {
  const code = (qs("ref-code") || {}).value || "";
  if (!code.trim()) return;
  const { ok, data } = await api("POST", "/referral/use", { code: code.trim() });
  toast(ok && data.ok ? t("ref.ok") : data && data.reason === "ALREADY" ? t("ref.already") : t("ref.bad"));
  S._refMe = null;
  S._acct = null;
  if (S.screen === "account") loadAccount();
}

function refCopy(text) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast(t("ref.copied")), () => prompt(t("ref.link"), text));
  else prompt(t("ref.link"), text);
}

/** The card shown on the account settings of a person who came without a code: "have a referral code?". */
function refEnterCardHtml() {
  const me = S._refMe;
  if (!me) { loadRefMe(); return ""; }
  if (me.isMarketer || me.referred) return "";
  return `<div class="card">
    <div class="section-title" style="margin-top:0">${esc(t("ref.enter"))}</div>
    <div class="field"><input id="ref-code" placeholder="مثال: AB12CD" dir="ltr" autocapitalize="characters" /></div>
    <button class="btn small" onclick="refUseCode()">${esc(t("ref.apply"))}</button>
  </div>`;
}

/** Not a marketer yet: ask to become one (online or in the field), or enter a referral code. */
function becomeMarketerHtml(me) {
  const req = me.request;
  const status = req && req.status === "PENDING" ? `<div class="card" style="border-color:var(--primary)">${esc(t("ref.pending"))}</div>`
    : req && req.status === "REJECTED" ? `<p class="muted">${esc(t("ref.rejected"))}</p>` : "";
  const form = req && req.status === "PENDING" ? "" : `
    <div class="card">
      <p class="muted">${esc(t("ref.becomeSub"))}</p>
      <div class="field"><label>${esc(t("ref.phone"))}</label><input id="ref-phone" placeholder="+963 9xx xxx xxx" dir="ltr" inputmode="tel" /></div>
      <div class="field"><label>${esc(t("ref.note"))}</label><input id="ref-note" placeholder="مثال: صاحب محل في حي المزة" /></div>
      <div class="intent-cards">
        <button class="intent-card" onclick="refRequest('ELECTRONIC')"><span class="ic">💻</span><div><b>${esc(t("ref.electronic"))}</b><small>${esc(t("ref.electronicSub"))}</small></div></button>
        <button class="intent-card" onclick="refRequest('FIELD')"><span class="ic">🚶</span><div><b>${esc(t("ref.field"))}</b><small>${esc(t("ref.fieldSub"))}</small></div></button>
      </div>
    </div>`;
  return `<h1 class="screen-title">📣 ${esc(t("ref.become"))}</h1>${status}${form}${refEnterCardHtml()}`;
}

async function refRequest(channel) {
  const phone = ((qs("ref-phone") || {}).value || "").trim();
  const note = ((qs("ref-note") || {}).value || "").trim();
  const { ok, data } = await api("POST", "/referral/request", { channel, phone: phone || undefined, note: note || undefined });
  toast(ok ? t("ref.sent") : errMsg(data, t("ref.bad")));
  S._refMe = null;
  render();
}

function screenMarketing() {
  const me = S._refMe;
  if (!me) { loadRefMe(); return backRow() + spinner(); }
  if (!me.isMarketer) return backRow() + becomeMarketerHtml(me);
  const manager = me.kind === "MANAGER";
  return `
    ${backRow()}
    <h1 class="screen-title">📣 ${esc(t("ref.title"))}</h1>
    <p class="screen-sub">${esc(t(manager ? "ref.subManager" : "ref.sub"))} <span class="badge neutral">${esc(t(me.channel === "FIELD" ? "ref.field" : "ref.electronic"))}</span></p>
    <div class="card">
      <div class="field"><label>${esc(t("ref.link"))}</label><input readonly dir="ltr" value="${esc(me.link)}" onclick="this.select()" /></div>
      <div class="row">
        <button class="btn small" onclick="refCopy('${esc(me.link)}')">${esc(t("ref.copy"))}</button>
        <button class="btn small outline" onclick="refCopy('${esc(me.code)}')">${esc(t("ref.code"))}: ${esc(me.code)}</button>
      </div>
    </div>
    <div class="card">
      <div class="list-row"><span>${esc(t("ref.people"))}</span><strong>${me.people}</strong></div>
      <div class="list-row"><span>${esc(t("ref.earned"))}</span><strong style="color:var(--primary)">${esc(usd(me.earned))}</strong></div>
      ${manager ? `<div class="list-row"><span>${esc(t("ref.teamPeople"))}</span><strong>${me.teamPeople}</strong></div>
      <div class="list-row"><span>${esc(t("ref.fromTeam"))}</span><strong>${esc(usd(me.earnedFromTeam))}</strong></div>` : ""}
    </div>
    ${manager ? `<div class="section-title">${esc(t("ref.team"))}</div>
      ${me.team.length ? me.team.map((m) => `<div class="card"><div class="title-line"><strong>${esc(m.name)}</strong>${m.active ? "" : `<span class="badge neutral">${esc(t("ref.off"))}</span>`}</div>
        <p class="muted">${esc(t("ref.memberRow", { n: m.people, e: m.earned + " " + cn }))}</p></div>`).join("") : `<p class="muted">${esc(t("ref.noTeam"))}</p>`}` : ""}
  `;
}

/* ================= ADMIN: review the announcements shops want to send ================= */

function screenAdminReview() {
  if (S.role !== "ADMIN") return backRow() + `<div class="empty-state">${esc(t("adr.adminOnly"))}</div>`;
  if (!S._adr) { S._adr = { loading: true, items: [], rejecting: null }; loadAdminReview(); }
  const a = S._adr;
  if (a.loading) return backRow() + `<h1 class="screen-title">${esc(t("adr.title"))}</h1>${spinner()}`;
  return `
    ${backRow()}
    <div class="adr-head">
      <h1 class="screen-title">${esc(t("adr.title"))}</h1>
      <button class="btn small outline" style="width:auto" onclick="S._adr=null;render()">↻ ${esc(t("adr.refresh"))}</button>
    </div>
    <div class="adr-hint">${esc(t("adr.hint"))}</div>
    ${a.msg ? `<div class="adr-note">${esc(a.msg)}</div>` : ""}
    ${a.err ? `<div class="error-banner">${esc(a.err)}</div>` : ""}
    ${a.items.length ? a.items.map(adrCardHtml).join("") : `<div class="empty-state">${esc(t("adr.empty"))}</div>`}
  `;
}

function adrCardHtml(it) {
  const a = S._adr;
  const shop = (it.sender && ((it.sender.merchantProfile && it.sender.merchantProfile.businessName) || it.sender.email)) || "—";
  const where = it.scope === "RADIUS" ? t("adr.radius", { n: it.radiusKm != null ? it.radiusKm : "?" }) : it.scope === "FOLLOWERS" ? t("adr.followers") : t("adr.place");
  const verdict = it.aiVerdict === "OK" ? "ok" : it.aiVerdict === "REVIEW" ? "warn" : "none";
  const verdictText = t(verdict === "ok" ? "adr.aiOk" : verdict === "warn" ? "adr.aiReview" : "adr.aiNone");
  const reasons = (it.aiReasons || []).filter(Boolean);
  const busy = a.busyId === it.id;
  return `
    <div class="adr-card">
      <div class="adr-top">
        <div class="adr-av">${esc(String(shop).trim().slice(0, 1).toUpperCase())}</div>
        <div class="adr-shop"><b>${esc(shop)}</b><small>${esc(it.sender && it.sender.fullName ? it.sender.fullName : "")}</small></div>
      </div>
      <h3 class="adr-title">${esc(it.title)}</h3>
      <div class="adr-body">${esc(it.body)}</div>
      <div class="adr-chips">
        <span class="adr-chip">🎯 ${esc(t("adr.reach", { where, n: it.targeted }))}</span>
        ${it.productId ? `<span class="adr-chip">${esc(t("adr.hasProduct"))}</span>` : ""}
        ${it.discountId ? `<span class="adr-chip">${esc(t("adr.hasOffer"))}</span>` : ""}
      </div>
      <div class="adr-ai ${verdict}">
        <b>${verdict === "ok" ? "✓" : verdict === "warn" ? "⚠" : "•"} ${esc(t("adr.ai", { v: verdictText }))}</b>
        ${reasons.length ? `<ul>${reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
      </div>
      ${a.rejecting === it.id ? `
        <div class="field"><label>${esc(t("adr.reason"))}</label><textarea id="adr-reason" rows="2" placeholder="${esc(t("adr.reasonPh"))}"></textarea></div>
        <div class="adr-actions">
          <button class="btn danger" ${busy ? "disabled" : ""} onclick="adrReject('${esc(it.id)}')">${esc(t("adr.confirmRefuse"))}</button>
          <button class="btn outline" onclick="S._adr.rejecting=null;render()">${esc(t("adr.cancel"))}</button>
        </div>` : `
        <div class="adr-actions">
          <button class="btn adr-ok" ${busy ? "disabled" : ""} onclick="adrApprove('${esc(it.id)}')">✓ ${esc(t("adr.publish"))}</button>
          <button class="btn outline adr-no" ${busy ? "disabled" : ""} onclick="S._adr.rejecting='${esc(it.id)}';render()">✕ ${esc(t("adr.refuse"))}</button>
        </div>`}
    </div>`;
}

async function loadAdminReview() {
  const { ok, data } = await api("GET", "/broadcasts?status=PENDING_REVIEW");
  const prev = S._adr || {};
  S._adr = { loading: false, items: ok ? data : [], rejecting: null, err: ok ? null : errMsg(data, t("adr.failed")), msg: prev.msg };
  render();
}

async function adrApprove(id) {
  S._adr.busyId = id; render();
  const { ok, data } = await api("POST", `/broadcasts/${id}/approve`);
  const msg = ok ? t("adr.published") : null;
  await loadAdminReview();
  S._adr.msg = msg; S._adr.err = ok ? null : errMsg(data, t("adr.failed"));
  render();
}

async function adrReject(id) {
  const reason = ((qs("adr-reason") || {}).value || "").trim();
  if (reason.length < 3) { S._adr.err = t("adr.needReason"); return render(); }
  S._adr.busyId = id; render();
  const { ok, data } = await api("POST", `/broadcasts/${id}/reject`, { reason });
  const msg = ok ? t("adr.refused") : null;
  await loadAdminReview();
  S._adr.msg = msg; S._adr.err = ok ? null : errMsg(data, t("adr.failed"));
  render();
}

/* ================= THE DISCOUNTS THAT WERE APPLIED: a list for the customer and one for the shop ================= */

function openDiscountHistory(mode) {
  S._dh = { mode, loading: true, items: [], summary: null };
  go("discountHistory");
  loadDiscountHistory();
}

async function loadDiscountHistory() {
  const mine = S._dh.mode === "mine";
  const { ok, data } = await api("GET", mine ? "/qr/transactions/mine" : "/qr/transactions/shop");
  if (!S._dh) return;
  const items = ok ? (mine ? data : data.items) : [];
  const summary = mine
    ? { count: items.length, billCents: items.reduce((n, x) => n + x.billAmountCents, 0), discountCents: items.reduce((n, x) => n + x.discountAmountCents, 0) }
    : ok ? data.summary : null;
  S._dh = { ...S._dh, loading: false, items, summary, failed: !ok };
  render();
}

function screenDiscountHistory() {
  if (!S._dh) { S._dh = { mode: "mine", loading: true, items: [], summary: null }; loadDiscountHistory(); }
  const d = S._dh;
  const mine = d.mode === "mine";
  const head = `${backRow()}<h1 class="screen-title">🧾 ${esc(t(mine ? "dh.titleMine" : "dh.titleShop"))}</h1>`;
  if (d.loading) return head + spinner();
  if (d.failed) return head + `<div class="error-banner">${esc(t("dh.failed"))}</div>`;
  const when = (iso) => new Date(iso).toLocaleString(LANG, { dateStyle: "medium", timeStyle: "short" });
  return `${head}
    <div class="card dh-sum">
      <div><b>${d.summary.count}</b><small>${esc(t("dh.count"))}</small></div>
      <div><b>${fmt(d.summary.billCents)}</b><small>${esc(t("dh.bills"))}</small></div>
      <div><b style="color:var(--primary)">${fmt(d.summary.discountCents)}</b><small>${esc(t(mine ? "dh.saved" : "dh.given"))}</small></div>
    </div>
    ${d.items.length ? d.items.map((x) => `
      <div class="card dh-item">
        <div class="title-line"><strong>${esc(mine ? (x.merchant && x.merchant.businessName) || "" : x.memberName || "")}</strong><small class="muted">${esc(when(x.createdAt))}</small></div>
        <div class="list-row"><span>${esc(t("dh.bill"))}</span><span>${fmt(x.billAmountCents)}</span></div>
        <div class="list-row"><span>${esc(t("dh.discount", { p: x.discountPercent }))}</span><span class="price" style="color:var(--primary)">− ${fmt(x.discountAmountCents)}</span></div>
        <div class="list-row"><strong>${esc(t("dh.final"))}</strong><strong>${fmt(x.finalAmountCents)}</strong></div>
        <button class="btn small outline" style="margin-top:8px" onclick="exportDocument('/invoices/discount/${esc(x.transactionRef)}')">📄 ${esc(t("dh.receipt"))}</button>
      </div>`).join("") : `<div class="empty-state">${esc(t(mine ? "dh.emptyMine" : "dh.emptyShop"))}</div>`}
  `;
}

/* ================= AFFILIATE — MY EARNINGS (customer side) ================= */

function screenAffiliateMine() {
  if (!S._affMine) { S._affMine = { loading: true }; loadAffiliateMine(); }
  const a = S._affMine;
  if (a.loading) return backRow() + spinner();
  const list = a.list || [];
  return `
    ${backRow()}
    <h1 class="screen-title">مسوّقياتي</h1>
    <p class="screen-sub">أصحاب الأنشطة الذين أنت مسوّق لديهم، وعمولاتك من كل واحد</p>
    ${list.length === 0 ? `<div class="empty-state">لم تنضم كمسوّق لأي صاحب نشاط بعد — صاحب النشاط هو من يضيفك إلى فريقه</div>` : list.map((x) => `
      <div class="card">
        <div class="title-line"><strong>${esc(x.merchant.businessName)}</strong><span class="badge ${x.isActive ? "success" : "neutral"}">${x.isActive ? "نشط" : "غير نشط"}</span></div>
        <p class="muted">عمولتك: ${x.commissionType === "PERCENT" ? x.commissionValue + "% من كل عملية" : fmt(x.commissionValue) + " لكل عملية"}</p>
        <p class="muted">زبائن أحلتهم: ${x.referredCount} — إجمالي عمولاتك: <strong style="color:var(--primary)">${fmt(x.totalCommissionCents)}</strong></p>
        ${x.sampleLink
          ? `<div class="field"><label>رابط الإحالة (انسخه وشاركه)</label><input readonly value="${esc(x.sampleLink)}" onclick="this.select()" /></div>`
          : `<p class="muted">كودك: <strong>${esc(x.referralCode)}</strong> — لا توجد لهذا النشاط منتجات بعد لتولّد رابطًا</p>`}
      </div>`).join("")}
  `;
}

async function loadAffiliateMine() {
  const { ok, data } = await api("GET", "/affiliates/mine");
  const list = ok ? data : [];
  // Build one example shareable link per affiliation using any live product of that merchant —
  // the backend records which product a referral link pointed to, so the link needs a real one.
  await Promise.all(list.map(async (x) => {
    const prodRes = await api("GET", "/products?merchantId=" + x.merchant.id);
    const firstProduct = prodRes.ok && prodRes.data[0];
    if (firstProduct) {
      const url = new URL(location.href);
      url.search = `?product=${firstProduct.id}&ref=${x.referralCode}`;
      x.sampleLink = url.toString();
    }
  }));
  S._affMine = { loading: false, list };
  render();
}

/* ================= MERCHANT DETAIL ================= */

function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = tr(message);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function shareMerchant() {
  const m = S._merchantDetail && S._merchantDetail.merchant;
  if (m) shareDeepLink(m.businessName, { merchant: m.id });
}
function shareOffer() {
  const d = S._offerDetail;
  if (d && d.offer) shareDeepLink(d.offer.title, { merchant: d.merchant && d.merchant.id, offer: d.offer.id });
}
function shareProduct() {
  const p = S._productDetail && S._productDetail.product;
  if (p) shareDeepLink(p.name, { merchant: p.merchant && p.merchant.id, product: p.id });
}

function hoursTable(m) {
  const hours = m.openingHours || {};
  if (!m.openStatus || !m.openStatus.hasHours) return "";
  // "Today" is the platform's day (Damascus), the same clock the server uses for open/closed.
  const todayKey = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Damascus" })).getDay()];
  return `
    <div class="section-title">${esc(t("hours.title"))}</div>
    <div class="card hours-table">
      ${DAY_ORDER.map((day) => {
        const ranges = hours[day] || [];
        const text = ranges.length ? ranges.map((r) => (r.open === r.close ? t("hours.allDay") : `${fmtClock(r.open)} – ${fmtClock(r.close)}`)).join(t("hours.sep")) : t("hours.closed");
        return `<div class="hours-line ${day === todayKey ? "today" : ""}"><span>${DAY_LABEL[day]}</span><span class="${ranges.length ? "" : "muted"}">${text}</span></div>`;
      }).join("")}
    </div>`;
}

function screenMerchantDetail() {
  if (!S._merchantDetail || S._merchantDetail.id !== S.params.merchantId) {
    const initialTab = S.params.tab === "offers" ? "offers" : "home";
    S._merchantDetail = { id: S.params.merchantId, loading: true, tab: initialTab, q: "", sort: "popular" };
    loadMerchantDetail(S.params.merchantId, initialTab);
  }
  const m = S._merchantDetail;
  if (m.loading) return `<div class="store">${backRow()}${spinner()}</div>`;
  if (!m.merchant) return `<div class="store">${backRow()}<div class="empty-state"><div>${esc(t("place.notFound"))}</div><p class="muted">${esc(t("place.notFoundHint"))}</p><button class="btn" style="width:auto" onclick="setHomeTab('discover')">${esc(t("place.backToMap"))}</button></div></div>`;
  const x = m.merchant;
  const hasCoords = x.latitude != null && x.longitude != null;
  const phone = (x.phone || "").trim();
  const wa = (x.whatsapp || "").replace(/\D/g, "");
  const saved = S._discover && S._discover.favIds.includes(x.id);
  const products = m.products || [];
  const avg = x.rating || 0; // the shop's own rating (from the people it delivered to)
  const votes = x.ratingCount || 0;
  const followers = x.followersCount || 0;
  const sold = products.reduce((n, p) => n + (p.soldCount || 0), 0);
  const q = (m.q || "").trim().toLowerCase();
  const sorted = [...products].filter((p) => !q || p.name.toLowerCase().includes(q)).sort({
    popular: (p1, p2) => p2.soldCount - p1.soldCount,
    new: () => 0,
    rating: (p1, p2) => p2.rating - p1.rating,
    price_asc: (p1, p2) => p1.priceCents - p2.priceCents,
    price_desc: (p1, p2) => p2.priceCents - p1.priceCents,
  }[m.sort] || (() => 0));
  const deals = products.filter((p) => p.memberDiscountEnabled);
  let body;
  if (m.tab === "reviews") {
    body = `<section class="store-sec rv-sec">
      ${m.reviews ? `${reviewSummary(m.reviews.summary)}
        ${reviewAction("shop", x.id, m.reviews, x.businessName)}
        <div class="rv-list">${reviewList(m.reviews.items)}</div>` : ""}
    </section>`;
  } else if (m.tab === "about") {
    body = `
      <section class="store-sec">
        ${x.bio ? `<p class="place-bio" style="margin-top:0">${esc(x.bio)}</p>` : ""}
        ${x.address ? `<div class="place-row">📍 ${esc(x.address)}</div>` : ""}
        ${phone ? `<div class="place-row">📞 <a href="tel:${esc(phone)}">${esc(phone)}</a></div>` : ""}
        ${(x.branches || []).length ? `<div class="section-title">🏬 ${esc(t("br.shopBranches", { n: x.branches.length + (hasCoords ? 1 : 0) }))}</div>${x.branches.map((b) => `<div class="place-row"><b>${esc(b.name)}</b>${b.city || b.address ? " — " + esc([b.city, b.address].filter(Boolean).join("، ")) : ""}${b.phone ? ` · <a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>` : ""} · <a href="https://www.google.com/maps/dir/?api=1&destination=${b.latitude},${b.longitude}" target="_blank" rel="noopener">${esc(t("card.directions"))}</a></div>`).join("")}` : ""}
        ${hoursTable(x)}
      </section>`;
  } else if (m.tab === "offers") {
    body = `<section class="store-sec">
      <div class="store-sec-head"><h2>🏷️ ${esc(t("shop.tabOffers"))}</h2><small>${(x.discounts || []).length}</small></div>
      ${(x.discounts || []).length ? x.discounts.map((d) => customerDiscountCard(d, x.id)).join("") : `<div class="empty">${esc(t("shop.noOffers"))}</div>`}
    </section>`;
  } else if (m.tab === "all") {
    body = `
      <div class="store-bar"><h2>${esc(t("shop.allProducts"))} <small>${sorted.length}</small></h2>
        <select class="store-sort" onchange="S._merchantDetail.sort=this.value;render()">
          ${[["popular", "الأكثر مبيعًا"], ["rating", "الأعلى تقييمًا"], ["price_asc", "السعر: من الأقل"], ["price_desc", "السعر: من الأعلى"]].map(([v, l]) => `<option value="${v}" ${m.sort === v ? "selected" : ""}>${esc(l)}</option>`).join("")}
        </select></div>
      ${sorted.length ? `<div class="store-grid">${sorted.map(storeCard).join("")}</div>` : `<div class="empty">${esc(t("place.noProducts"))}</div>`}`;
  } else {
    body = products.length ? `
      ${deals.length ? storeSection(t("store.deals"), deals, "deals-shop") : ""}
      <section class="store-sec">
        <div class="store-sec-head"><h2>${esc(t("shop.bestInShop"))}</h2><button onclick="S._merchantDetail.tab='all';render()">${esc(t("store.seeAll"))} ›</button></div>
        <div class="store-grid">${[...products].sort((p1, p2) => p2.soldCount - p1.soldCount).slice(0, 10).map(storeCard).join("")}</div>
      </section>` : (x.discounts || []).length ? `<section class="store-sec">
      <div class="store-sec-head"><h2>🏷️ ${esc(t("shop.tabOffers"))}</h2><small>${x.discounts.length}</small></div>
      ${x.discounts.map((d) => customerDiscountCard(d, x.id)).join("")}
    </section>` : `<section class="store-sec">
        ${x.bio ? `<p class="place-bio" style="margin-top:0">${esc(x.bio)}</p>` : ""}
        ${x.address ? `<div class="place-row">📍 ${esc(x.address)}</div>` : ""}
        ${phone ? `<div class="place-row">📞 <a href="tel:${esc(phone)}">${esc(phone)}</a></div>` : ""}
        ${hoursTable(x)}
      </section>`;
  }
  return `
    <div class="store shop-page">
      <div class="store-head">
        <button class="store-icon-btn" onclick="back()" aria-label="back">›</button>
        <b class="store-brand" style="font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.businessName)}</b>
        ${products.length ? `<form class="store-search" onsubmit="event.preventDefault();S._merchantDetail.tab='all';S._merchantDetail.q=qs('shop-q').value;render()">
          <input id="shop-q" type="search" value="${esc(m.q || "")}" placeholder="${esc(t("shop.searchIn"))}" />
          <button type="submit" aria-label="search">${ICON.search}</button>
        </form>
        <button class="store-icon-btn store-cart" onclick="storeToCart()" aria-label="cart">${ICON.bag}</button>` : ""}
      </div>
      <div class="shop-cover">
        <div class="shop-id">
          ${avatarHtml(x.avatarUrl, x.businessName, "big")}
          <div class="shop-id-text">
            <h1>${esc(x.isFitnessProvider ? (x.fitnessProfile?.displayName || x.businessName) : x.businessName)} <span class="shop-verified" title="${esc(t("shop.verified"))}">✓</span></h1>
            ${x.isFitnessProvider && x.fitnessProfile?.displayName && x.fitnessProfile.displayName !== x.businessName ? `<small>${esc(x.businessName)}</small>` : ""}
            <p>${esc(catName(x.category))}${x.distanceKm != null ? " · " + x.distanceKm.toFixed(1) + " " + esc(t("unit.km")) : ""}</p>
            ${x.address ? `<p class="shop-cover-address">📍 ${esc(x.address)}</p>` : ""}
            <div class="shop-stats">
              ${votes ? `<span><b class="star">★ ${avg.toFixed(1)}</b> (${votes})</span>` : ""}
              ${followers ? `<span><b>${storeCount(followers)}</b> ${esc(t("shop.followers"))}</span>` : ""}
              ${products.length ? `<span><b>${products.length}</b> ${esc(t("shop.products"))}</span>` : ""}
              ${sold ? `<span><b>${storeCount(sold)}</b> ${esc(t("shop.sold"))}</span>` : ""}
              ${openBadge(x.openStatus)}
            </div>
          </div>
          <button class="shop-follow ${saved ? "on" : ""}" onclick="followShop('${x.id}')">${saved ? "✓ " + esc(t("place.saved")) : "+ " + esc(t("shop.follow"))}</button>
        </div>
      </div>
      <div class="shop-sheet">
      <div class="shop-actions">
        ${phone ? `<a href="tel:${esc(phone)}"><span>📞</span>${esc(t("place.call"))}</a>` : ""}
        ${wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener"><span>💬</span>${esc(t("place.whatsapp"))}</a>` : ""}
        ${hasCoords ? `<button onclick="startRoute('${x.id}')"><span>🧭</span>${esc(t("place.directions"))}</button>` : ""}
        ${x.appointmentBookingEnabled ? `<button onclick="openDoctorAppointments('${esc(x.id)}')"><span>📅</span>${esc(t("appointment.book"))}</button>` : ""}
        <button onclick="shareMerchant()"><span>📤</span>${esc(t("place.share"))}</button>
      </div>
      ${shopSocialHtml(x.socialLinks)}
      ${x.isFitnessProvider && x.fitnessProfile ? `<section class="card" style="padding:16px;margin:14px 0"><h2>${esc(x.fitnessProfile.displayName || x.businessName)}</h2>${x.fitnessProfile.headline ? `<p>${esc(x.fitnessProfile.headline)}</p>` : ""}${x.fitnessProfile.yearsExperience != null ? `<p class="muted">${esc(t("fitness.yearsValue", { n: x.fitnessProfile.yearsExperience }))}</p>` : ""}${(x.fitnessProfile.specialties || []).length ? `<h3>${esc(t("fitness.specialties"))}</h3><div>${x.fitnessProfile.specialties.map(s => `<span class="chip">${esc(s)}</span>`).join(" ")}</div>` : ""}${(x.fitnessProfile.achievements || []).length ? `<h3>${esc(t("fitness.achievements"))}</h3><ul>${x.fitnessProfile.achievements.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}${(x.fitnessProfile.certifications || []).length ? `<h3>${esc(t("fitness.certifications"))}</h3><ul>${x.fitnessProfile.certifications.map(c => `<li>${esc(c)}</li>`).join("")}</ul><small class="muted">${esc(t("fitness.certificationPublicNote"))}</small>` : ""}${(x.discounts || []).length ? `<h3>${esc(t("fitness.currentOffers"))}</h3>${x.discounts.map(d => `<div class="card" style="padding:10px;margin:6px 0"><b>${esc(d.percent)}% · ${esc(d.title)}</b>${d.description ? `<div>${esc(d.description)}</div>` : ""}${d.endDate ? `<small class="muted">${esc(t("fitness.offerEnds"))} ${esc(new Date(d.endDate).toLocaleDateString())}</small>` : ""}</div>`).join("")}` : ""}</section>` : ""}
      ${x.isFitnessProvider && x.fitnessProfile ? ('<section class="card" style="padding:16px;margin:12px 0"><h3>' + esc(t("fitness.certificatePhotos")) + '</h3><small class="muted">' + esc(t("fitness.certificationPublicNote")) + '</small>' + (x.fitnessProfile.certificationPhotoIds || []).map(function(id){return '<img src="/store/photos/' + encodeURIComponent(id) + '" alt="" style="width:120px;height:120px;object-fit:cover;border-radius:8px;margin:4px">';}).join("") + '<h3>' + esc(t("fitness.monthlyOffers")) + '</h3>' + (x.fitnessOffers || []).map(function(o){return '<div class="card" style="padding:12px;margin:8px 0"><b>' + esc(o.title) + '</b><div>' + esc(o.durationMonths) + ' ' + esc(t("fitness.months")) + ' · ' + esc((o.priceCents/100).toLocaleString()) + ' ' + esc(o.currency) + '</div>' + (o.description ? '<p>' + esc(o.description) + '</p>' : '') + (S.role === "CUSTOMER" ? '<button class="btn" ' + ((S._fitnessRequestedOfferIds || {})[o.id] ? 'disabled' : '') + ' onclick="requestFitnessOffer(\'' + esc(o.id) + '\')">' + esc(({ REQUESTED: t("fitness.statusRequested"), ACCEPTED: t("fitness.statusAccepted") })[(S._fitnessRequestedOfferIds || {})[o.id]] || t("fitness.requestJoin")) + '</button>' : (!S.token ? '<button class="btn outline" onclick="go(\'login\')">' + esc(t("fitness.requestJoin")) + '</button>' : '')) + '</div>';}).join("") + fitnessPaymentHtml(x.fitnessProfile) + '</section>') : ''}
      <div class="store-tabs">
        ${[["home", t("shop.tabHome")], ["all", t("shop.tabAll")], ["offers", t("shop.tabOffers") + ((x.discounts || []).length ? ` (${x.discounts.length})` : "")], ["reviews", t("rv.title") + (votes ? ` (${votes})` : "")], ["about", t("shop.tabAbout")]].filter(([id]) => id === "home" || id === "about" || (id === "all" && products.length) || (id === "offers" && (x.discounts || []).length) || (id === "reviews" && votes)).map(([id, label]) => `<button class="${m.tab === id ? "on" : ""}" onclick="S._merchantDetail.tab='${id}';render()">${esc(label)}</button>`).join("")}
      </div>
      ${body}
      </div>
    </div>`;
}

/** Following a shop needs an account (a customer's or a shop's); a visitor is taken to sign in. */
async function followShop(id) {
  if (!S.token) { toast(t("rv.needAccountFollow")); return go("login"); }
  await toggleFav(id);
  if (S._merchantDetail && S._merchantDetail.merchant) {
    const saved = S._discover && S._discover.favIds.includes(id);
    S._merchantDetail.merchant.followersCount = Math.max(0, (S._merchantDetail.merchant.followersCount || 0) + (saved ? 1 : -1));
  }
  render();
}

/* ---- merchant: opening hours editor ---- */

function screenMerchantHours() {
  if (!S._hours) { S._hours = { loading: true }; loadMerchantHours(); }
  const h = S._hours;
  if (h.loading) return backRow() + spinner();
  return `
    ${backRow()}
    <h1 class="screen-title">ساعات العمل</h1>
    <p class="screen-sub">حدّد أيام دوامك وأوقاته — يظهر للزبائن «مفتوح الآن» أو «مغلق». وإذا أغلقت بعد منتصف الليل فاكتب وقت إغلاق أصغر من وقت الفتح (مثلًا 18:00 – 02:00).</p>
    ${errorBanner()}
    <div class="row" style="gap:8px;margin-bottom:10px">
      <button class="btn outline" onclick="hoursCopyToAll()">${esc(t("hours.copyAll"))}</button>
      <button class="btn outline" onclick="hoursAlways()">${esc(t("hours.always"))}</button>
    </div>
    ${DAY_ORDER.map((day) => {
      const x = h.days[day];
      return `<div class="card">
        <label class="row" style="gap:8px;align-items:center;cursor:pointer">
          <input type="checkbox" style="width:auto" ${x.on ? "checked" : ""} onchange="hoursSet('${day}','on',this.checked)" />
          <strong>${DAY_LABEL[day]}</strong>${x.on ? "" : `<span class="muted">مغلق</span>`}
        </label>
        ${x.on ? `<label class="row" style="gap:8px;align-items:center;cursor:pointer;margin-top:8px"><input type="checkbox" style="width:auto" ${x.open === x.close ? "checked" : ""} onchange="hoursDayAlways('${day}',this.checked)" /><span>${esc(t("hours.day24"))}</span></label>` : ""}
        ${x.on && x.open !== x.close ? `<div class="row" style="gap:8px;margin-top:8px">
          <div class="field" style="flex:1;margin:0"><label>من</label><input type="time" value="${x.open}" onchange="hoursSet('${day}','open',this.value)" /></div>
          <div class="field" style="flex:1;margin:0"><label>إلى</label><input type="time" value="${x.close}" onchange="hoursSet('${day}','close',this.value)" /></div>
        </div>` : ""}
      </div>`;
    }).join("")}
    <button class="btn" onclick="saveMerchantHours()">حفظ ساعات العمل</button>
    ${h.msg ? `<p class="muted" style="text-align:center;margin-top:8px">${esc(h.msg)}</p>` : ""}
  `;
}

async function loadMerchantHours() {
  const { ok, data } = await api("GET", "/merchant/me");
  const stored = (ok && data.openingHours) || {};
  const days = {};
  DAY_ORDER.forEach((day) => {
    const first = (stored[day] || [])[0];
    days[day] = { on: !!first, open: first ? first.open : "09:00", close: first ? first.close : "22:00" };
  });
  S._hours = { loading: false, days, msg: "" };
  render();
}

function hoursSet(day, field, value) {
  S._hours.days[day][field] = value;
  S._hours.msg = "";
  if (field === "on") render(); // every other field is already in state, so nothing typed is lost
}

function hoursCopyToAll() {
  const firstOn = DAY_ORDER.map((d) => S._hours.days[d]).find((x) => x.on);
  if (!firstOn) { S._hours.msg = "فعّل يومًا واحدًا على الأقل أولًا"; return render(); }
  DAY_ORDER.forEach((d) => { S._hours.days[d] = { on: true, open: firstOn.open, close: firstOn.close }; });
  render();
}

/** Open around the clock, every day (open and close are the same time, which the server reads as 24 hours). */
function hoursAlways() {
  DAY_ORDER.forEach((d) => { S._hours.days[d] = { on: true, open: "00:00", close: "00:00" }; });
  S._hours.msg = "";
  render();
}

function hoursDayAlways(day, on) {
  const x = S._hours.days[day];
  if (on) { x.open = "00:00"; x.close = "00:00"; } else { x.open = "09:00"; x.close = "22:00"; }
  render();
}

async function saveMerchantHours() {
  const openingHours = {};
  DAY_ORDER.forEach((day) => {
    const x = S._hours.days[day];
    if (x.on && x.open && x.close) openingHours[day] = [{ open: x.open, close: x.close }];
  });
  const { ok, data } = await api("PUT", "/merchant/me/hours", { openingHours: Object.keys(openingHours).length ? openingHours : null });
  S.error = null;
  S._hours.msg = ok ? "✅ تم حفظ ساعات العمل" : errMsg(data, "تعذّر الحفظ");
  render();
}

function backRow() {
  return `<button class="back-btn" onclick="back()">‹ رجوع</button>`;
}

// Opens the phone's maps app with real turn-by-turn directions — routing is Google Maps' job.
function directionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function loadMerchantDetail(id, initialTab = "home") {
  const [mRes, pRes, rvRes, enrollmentRes] = await Promise.all([api("GET", "/merchant/" + id), api("GET", "/store/products?limit=60&merchantId=" + id), api("GET", "/reviews/shops/" + id + "?limit=10"), S.role === "CUSTOMER" && S.token ? api("GET", "/fitness-enrollments/mine") : Promise.resolve({ ok: false })]);
  const merchant = mRes.ok ? mRes.data : null;
  const loc = S._discover && S._discover.userLoc;
  // /merchant/:id doesn't compute distance; derive it from the location the map view already asked for.
  if (merchant && loc && merchant.latitude != null && merchant.longitude != null) {
    merchant.distanceKm = haversineKm(loc.lat, loc.lng, merchant.latitude, merchant.longitude);
  }
  if (enrollmentRes?.ok) S._fitnessRequestedOfferIds = Object.fromEntries((enrollmentRes.data.items || []).filter(e => ["REQUESTED", "ACCEPTED"].includes(e.status)).map(e => [e.offer?.id, e.status]));
  S._merchantDetail = { id, loading: false, merchant, products: pRes.ok ? pRes.data.items : [], reviews: rvRes.ok ? rvRes.data : null, tab: initialTab, q: "", sort: "popular" };
  render();
}


/* ================= OFFER DETAIL (design phase 3) =================
   One offer on its own page: the discount, what it covers, its price when the offer is tied to
   products, when it ends, the shop behind it, and how to reach that shop. The link is
   ?merchant=ID&offer=ID and opens here directly, for guests too. There is no single-offer
   endpoint, so the offer is read from its shop's own record (the same data the cards show). */

function screenOfferDetail() {
  const key = (S.params.merchantId || "") + ":" + S.params.offerId;
  if (!S._offerDetail || S._offerDetail.key !== key) {
    S._offerDetail = { key, loading: true, merchant: null, offer: null, products: [] };
    loadOfferDetail(S.params.merchantId, S.params.offerId);
  }
  const d = S._offerDetail;
  if (d.loading) return `<div class="store offer-page">${backRow()}${spinner()}</div>`;
  if (!d.offer || !d.merchant) {
    return `<div class="store offer-page">${backRow()}<div class="empty-state"><div>${esc(t("offer.notFound"))}</div><p class="muted">${esc(t("offer.notFoundHint"))}</p><button class="btn" style="width:auto" onclick="navTab('deals')">${esc(t("tab.deals"))}</button></div></div>`;
  }
  const x = d.merchant, o = d.offer;
  const phone = (x.phone || "").trim();
  const wa = (x.whatsapp || "").replace(/\D/g, "");
  const hasCoords = x.latitude != null && x.longitude != null;
  const ended = o.endDate && new Date(o.endDate).getTime() <= Date.now();
  // A price only when the record truly carries one, or through the products the offer covers.
  const ownPrice = o.priceCents != null ? o.priceCents : o.offerPriceCents != null ? o.offerPriceCents : o.discountedPriceCents;
  const ownWas = o.originalPriceCents != null ? o.originalPriceCents : o.wasPriceCents;
  const covered = (d.products || []).filter((p) =>
    o.scope === "PRODUCTS" ? (o.productIds || []).includes(p.id)
    : o.scope === "SECTION" && o.section ? p.section && p.section.id === o.section.id
    : false);
  const facts = [
    [t("offer.discount"), "−" + o.percent + "%"],
    [t("offer.scope"), discScopeText(o)],
    o.endDate ? [t("offer.ends"), new Date(o.endDate).toLocaleDateString(LANG, { day: "numeric", month: "long", year: "numeric" })] : [t("offer.ends"), t("disc.noEnd")],
    o.perCustomerLimit ? [t("disc.limits"), t("disc.perCustomer", { n: o.perCustomerLimit })] : null,
    o.maxCustomers && o.peopleLeft != null ? [t("disc.limits"), t("disc.placesLeft", { n: o.peopleLeft, max: o.maxCustomers })] : null,
  ].filter(Boolean);
  return `
    <div class="store offer-page">
      <div class="pd-crumbs"><button onclick="back()">‹ ${esc(t("tab.deals"))}</button> / <span>${esc(t("dealsPage.viewOffer"))}</span></div>
      <section class="offer-hero">
        <span class="offer-hero-pct">−${esc(o.percent)}%</span>
        <div class="offer-hero-text">
          <small>${esc(x.businessName)}</small>
          <h1>${esc(o.title)}</h1>
          <p>${esc(discScopeText(o))}</p>
          ${ended ? `<span class="badge danger">${esc(t("cd.ended"))}</span>`
            : o.endDate ? `<span class="offer-hero-cd">⏳ ${esc(t("cd.endsIn"))} ${countdownHtml(o.endDate)}</span>` : ""}
        </div>
      </section>
      ${ownPrice != null ? `<div class="pd-price-box offer-price"><b class="sale">${fmt(ownPrice)}</b>${ownWas != null && ownWas > ownPrice ? `<s>${fmt(ownWas)}</s>` : ""}<div class="pd-member">${esc(t("offer.price"))}</div></div>` : ""}
      ${o.description ? `<p class="pd-desc offer-desc">${esc(o.description)}</p>` : ""}
      <div class="pd-specs offer-facts">${facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>
      <button class="pd-seller" onclick="go('merchantDetail',{merchantId:'${x.id}'})">
        ${avatarHtml(x.avatarUrl, x.businessName, "big")}
        <span class="pd-seller-text"><small>${esc(catName(x.category))}${x.address ? " · " + esc(x.address) : ""}</small><b>${esc(x.businessName)}</b></span>
        <span class="pd-seller-go">${esc(t("offer.visitShop"))}</span>
      </button>
      ${openBadge(x.openStatus)}
      <div class="shop-actions offer-actions">
        ${phone ? `<a href="tel:${esc(phone)}"><span>📞</span>${esc(t("place.call"))}</a>` : ""}
        ${wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener"><span>💬</span>${esc(t("place.whatsapp"))}</a>` : ""}
        ${hasCoords ? `<button onclick="startRoute('${x.id}')"><span>🧭</span>${esc(t("place.directions"))}</button>` : ""}
        <button onclick="shareOffer()"><span>📤</span>${esc(t("place.share"))}</button>
      </div>
      ${covered.length ? `<section class="store-sec store-sec-deals"><div class="store-sec-head"><h2>${esc(t("offer.products"))}</h2></div><div class="store-grid">${covered.map(storeCard).join("")}</div></section>` : ""}
    </div>`;
}

async function loadOfferDetail(merchantId, offerId) {
  let merchant = null;
  if (merchantId) {
    const res = await api("GET", "/merchant/" + encodeURIComponent(merchantId));
    if (res.ok) merchant = res.data;
  }
  if (!merchant || !(merchant.discounts || []).some((o) => o.id === offerId)) {
    // an offer link without its shop (or a stale shop id): find the shop that carries this offer
    const list = await api("GET", "/merchant");
    const found = list.ok && Array.isArray(list.data) ? list.data.find((m) => (m.discounts || []).some((o) => o.id === offerId)) : null;
    if (found) merchant = found;
  }
  const offer = merchant ? (merchant.discounts || []).find((o) => o.id === offerId) || null : null;
  let products = [];
  if (merchant && offer && offer.scope !== "ALL") {
    const pRes = await api("GET", "/store/products?limit=60&merchantId=" + encodeURIComponent(merchant.id));
    if (pRes.ok) products = pRes.data.items || [];
  }
  // the address bar learns the shop too, so a copied link is the full ?merchant=&offer= form
  if (merchant && S.screen === "offerDetail" && S.params.offerId === offerId && S.params.merchantId !== merchant.id) {
    S.params.merchantId = merchant.id;
    dlkSyncUrl("replace");
  }
  S._offerDetail = { key: (merchantId || "") + ":" + offerId, loading: false, merchant, offer, products };
  if (merchant) S._offerDetail.key = merchant.id + ":" + offerId;
  render();
}

/* ================= PRODUCT DETAIL ================= */

/* ================= STORE: like a marketplace, every shop's products in one place ================= */

const storeSecName = (x) => (x ? (LANG === "ar" ? x.name : x.nameEn || x.name) : "");

function openStore() {
  S._store = null;
  S.stack = [];
  S.screen = "home";
  S.homeTab = "store";
  S.params = {};
  DLK_DEPTH = 0;
  dlkSyncUrl("replace");
  render();
}

function storeState() {
  if (!S._store) {
    S._store = { loading: true, q: "", section: "", sort: "popular", home: null, items: [], total: 0, cartCount: 0, more: false, scope: "country", cityId: "", regionId: "", radiusKm: 10, pos: null, geo: null, locError: null, deals: false, scopeOpen: false };
    try { Object.assign(S._store, JSON.parse(localStorage.getItem("dlk_store_scope") || "{}")); } catch (e) {}
    if (S._store.scope === "radius") storeLocate().then(() => storeReload());
    if (S._store.scope === "city") storeLoadGeo();
    loadStoreHome();
    loadStoreCartCount();
  }
  return S._store;
}

/** The place filter as query parameters: the whole country (the default), one governorate/city, or some km around the shopper. */
function storeScopeParams(st, params) {
  if (st.scope === "city" && (st.cityId || st.regionId)) { params.set("scope", "city"); params.set("cityId", st.cityId || st.regionId); }
  else if (st.scope === "radius" && st.pos) { params.set("scope", "radius"); params.set("radiusKm", String(st.radiusKm)); params.set("lat", String(st.pos.lat)); params.set("lng", String(st.pos.lng)); }
  return params;
}

function storeSaveScope() {
  const st = S._store;
  try { localStorage.setItem("dlk_store_scope", JSON.stringify({ scope: st.scope, cityId: st.cityId, regionId: st.regionId, radiusKm: st.radiusKm })); } catch (e) {}
}

function storeReload() {
  const st = S._store;
  if (!st) return;
  loadStoreHome();
  if (st.q || st.section || st.deals) loadStoreList(false);
}

async function storeLocate() {
  const st = S._store;
  st.locError = null;
  try { st.pos = await locateUser(); }
  catch (e) { st.pos = null; st.locError = t("store.needLocation"); }
}

async function storeSetScope(scope) {
  const st = S._store;
  st.scope = scope;
  storeSaveScope();
  if (scope === "city") storeLoadGeo();
  if (scope === "radius" && !st.pos) { render(); await storeLocate(); }
  storeReload();
}

async function storeSetRadius(km) {
  const st = S._store;
  st.radiusKm = km;
  storeSaveScope();
  if (!st.pos) await storeLocate();
  storeReload();
}

/** The governorates of the shopper's country, and the cities of the chosen governorate. */
async function storeLoadGeo() {
  const st = S._store;
  if (!st.geo) st.geo = { regions: [], cities: [], loaded: false };
  const code = st.home ? st.home.country : "SY";
  const countries = await api("GET", "/geo/countries");
  const country = countries.ok ? countries.data.find((c) => c.isoCode2 === code) : null;
  if (country) {
    st.geo.countryName = LANG === "ar" ? country.nameArabic || country.name : country.nameEnglish || country.name;
    const regions = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "REGION" }));
    if (regions.ok && regions.data.length) st.geo.regions = regions.data;
    else {
      const cities = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "CITY" }));
      if (cities.ok) st.geo.cities = cities.data;
    }
  }
  if (st.regionId) await storeLoadCities(st.regionId);
  st.geo.loaded = true;
  render();
}

async function storeLoadCities(regionId) {
  const st = S._store;
  st.geo.cities = [];
  if (!regionId) return;
  const { ok, data } = await api("GET", "/geo/units?" + new URLSearchParams({ parentId: regionId, level: "CITY" }));
  if (ok) st.geo.cities = data;
}

async function storePickRegion(id) {
  const st = S._store;
  st.regionId = id;
  st.cityId = "";
  storeSaveScope();
  await storeLoadCities(id);
  storeReload();
}

function storePickCity(id) {
  const st = S._store;
  st.cityId = id;
  storeSaveScope();
  storeReload();
}

/** One slim line above the slides: where (the whole country / a city / around me) and the filter; each opens its choices under the line. */
function storeTools(st) {
  const where = storeScopeBar(st), filter = storeFilterPanel(st);
  return `<div class="store-tools"><div class="store-tools-row">${where.pill}${filter.pill}</div>${where.panel}${filter.panel}</div>`;
}

function storeScopeBar(st) {
  const g = st.geo;
  const unit = (x) => (LANG === "ar" ? x.nameArabic || x.name : x.nameEnglish || x.name);
  const countryLabel = st.countryName || (g && g.countryName) || (st.home ? st.home.country : "");
  const chosen = (list, id) => { const u = (list || []).find((x) => x.id === id); return u ? unit(u) : ""; };
  const where = st.scope === "city"
    ? `${countryLabel} · ${chosen(g && g.cities, st.cityId) || chosen(g && g.regions, st.regionId) || t("store.cityScope")}`
    : st.scope === "radius" ? `${t("store.aroundMe")} · ${st.radiusKm} ${t("unit.km")}` : countryLabel;
  const opt = (id, label) => `<button class="${st.scope === id ? "on" : ""}" onclick="storeSetScope('${id}')">${label}</button>`;
  let more = "";
  if (st.scope === "city") {
    more = !g || !g.loaded ? `<span class="muted">…</span>` : `
      ${g.regions.length ? `<select onchange="storePickRegion(this.value)"><option value="">${esc(t("store.allGovernorates"))}</option>${g.regions.map((r) => `<option value="${r.id}" ${st.regionId === r.id ? "selected" : ""}>${esc(unit(r))}</option>`).join("")}</select>` : ""}
      ${g.cities.length ? `<select onchange="storePickCity(this.value)"><option value="">${esc(t("store.allCities"))}</option>${g.cities.map((c) => `<option value="${c.id}" ${st.cityId === c.id ? "selected" : ""}>${esc(unit(c))}</option>`).join("")}</select>` : ""}`;
  } else if (st.scope === "radius") {
    more = [5, 10, 25, 50, 100].map((km) => `<button class="${st.radiusKm === km ? "on" : ""}" onclick="storeSetRadius(${km})">${km} ${esc(t("unit.km"))}</button>`).join("")
      + (st.locError ? `<span class="error-text">${esc(st.locError)}</span>` : "");
  }
  return {
    pill: `<button class="store-where-pill" aria-expanded="${!!st.scopeOpen}" onclick="storeToggleScope()"><b>${esc(where)}</b><span class="dd-chev-wrap${st.scopeOpen ? " up" : ""}"><svg class="dd-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></button>`,
    panel: st.scopeOpen ? `<div class="store-where"><div class="store-where-panel">
        <div class="store-where-opts">${opt("country", "🌍 " + esc(countryLabel || t("store.country")))}${opt("city", "🏙️ " + esc(t("store.cityScope")))}${opt("radius", "📡 " + esc(t("store.aroundMe")))}</div>
        ${more ? `<div class="store-where-more">${more}</div>` : ""}
      </div></div>` : "",
  };
}

async function loadStoreHome() {
  const [{ ok, data }, banners] = await Promise.all([
    api("GET", "/store/home?" + storeScopeParams(S._store || {}, new URLSearchParams())),
    api("GET", "/store/banners"),
  ]);
  const st = S._store;
  if (!st) return;
  if (banners.ok) st.banners = { list: banners.data.banners, seconds: banners.data.intervalSeconds, idx: 0 };
  st.loading = false;
  st.home = ok ? data : { sections: [], bestSellers: [], deals: [], newest: [] };
  if (ok && data.currency) S.currency = data.currency;
  render();
  if (ok && !st.countryName) {
    const countries = await api("GET", "/geo/countries");
    const c = countries.ok ? countries.data.find((x) => x.isoCode2 === data.country) : null;
    if (c && S._store === st) { st.countryName = LANG === "ar" ? geoName(c) : c.nameEnglish || c.name; render(); }
  }
}

async function loadStoreCartCount() {
  if (!S.token || !S._store) return;
  const { ok, data } = await api("GET", "/cart");
  if (ok && S._store) { S._store.cartCount = data.items.reduce((n, i) => n + i.quantity, 0); render(); }
}

async function loadStoreList(append) {
  const st = S._store;
  st.busy = true;
  if (!append) { st.items = []; st.total = 0; }
  render();
  const params = new URLSearchParams({ sort: st.sort, limit: "24", offset: String(append ? st.items.length : 0) });
  if (st.q) params.set("q", st.q);
  if (st.section) params.set("section", st.section);
  if (st.deals) params.set("deals", "1");
  if (st.auctions) params.set("auctions", "1");
  if (st.mName) params.set("merchant", st.mName);
  if (st.from) params.set("from", st.from);
  if (st.to) params.set("to", st.to);
  if (st.minSold) params.set("minSold", String(st.minSold));
  storeScopeParams(st, params);
  const { ok, data } = await api("GET", "/store/products?" + params);
  st.busy = false;
  if (ok) { st.items = append ? st.items.concat(data.items) : data.items; st.total = data.total; }
  render();
}

/** A photo as a small JPEG (long side at most `max` px), so it travels fast on a weak connection. */
function downscaleImage(file, max = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("image"))), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
    img.src = url;
  });
}

/** Sends raw image bytes (not JSON) with the signed-in person's token. */
async function postImage(path, blob) {
  const headers = { "Content-Type": "image/jpeg" };
  if (S.token) headers.Authorization = "Bearer " + S.token;
  try {
    const res = await fetch(path, { method: "POST", headers, body: blob });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: t("photo.offline") } };
  }
}

function storeSearch(ev) {
  if (ev) ev.preventDefault();
  const st = S._store;
  st.byPhoto = null;
  st.q = qs("store-q").value.trim();
  st.deals = false; st.auctions = false;
  if (!st.q && !st.section) { render(); return; }
  loadStoreList(false);
}

function storePickSection(id) {
  const st = S._store;
  st.section = id;
  st.deals = false; st.auctions = false;
  if (!id && !st.q) { render(); return; }
  loadStoreList(false);
}

/** The auctions that are still taking bids, the ones ending first on top. */
function storePickAuctions() {
  const st = S._store;
  st.q = ""; st.section = ""; st.deals = false; st.auctions = true; st.byPhoto = null; st.sort = "ending";
  loadStoreList(false);
}

function storeSetSort(v) { S._store.sort = v; loadStoreList(false); }

/** The shop-name / date / sales filter is on. */
function storeAdvOn(st) { return !!(st.mName || st.from || st.to || st.minSold); }

function storeFilterPanel(st) {
  const on = storeAdvOn(st);
  return {
    pill: `<button class="store-where-pill store-adv-btn${on ? " on" : ""}" aria-expanded="${!!st.advOpen}" onclick="storeToggleFilter()"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>${esc(t("store.fOpen"))}${on ? " •" : ""}</button>`,
    panel: st.advOpen ? `<div class="store-adv-panel">
        <label>${esc(t("store.fMerchant"))}<input type="search" maxlength="80" value="${esc(st.mName || "")}" oninput="S._store.mName=this.value.trim()" onkeydown="if(event.key==='Enter')storeApplyAdv()"></label>
        <label>${esc(t("store.fFrom"))}<input type="date" value="${esc(st.from || "")}" onchange="S._store.from=this.value"></label>
        <label>${esc(t("store.fTo"))}<input type="date" value="${esc(st.to || "")}" onchange="S._store.to=this.value"></label>
        <label>${esc(t("store.fMinSold"))}<input type="number" inputmode="numeric" min="0" value="${st.minSold || ""}" oninput="S._store.minSold=Math.max(0,parseInt(latinDigits(this.value),10)||0)"></label>
        <div class="store-adv-actions"><button class="btn" onclick="storeApplyAdv()">${esc(t("store.fApply"))}</button>${on ? `<button class="btn outline" onclick="storeClearAdv()">${esc(t("store.fClear"))}</button>` : ""}</div>
      </div>` : "",
  };
}

function storeToggleFilter() {
  S._store.advOpen = !S._store.advOpen;
  S._store.scopeOpen = false;
  render();
}

function storeApplyAdv() {
  const st = S._store;
  st.byPhoto = null; st.deals = false; st.auctions = false; st.advOpen = false;
  if (st.sort === "ending") st.sort = "popular";
  if (!storeAdvOn(st) && !st.q && !st.section) { render(); return; }
  loadStoreList(false);
}

function storeClearAdv() {
  const st = S._store;
  st.mName = ""; st.from = ""; st.to = ""; st.minSold = 0; st.advOpen = false;
  if (!st.q && !st.section) { render(); return; }
  loadStoreList(false);
}

function storeBack() {
  const st = S._store;
  if (st && (st.q || st.section || st.deals || st.auctions || st.byPhoto || storeAdvOn(st))) { st.q = ""; st.section = ""; st.mName = ""; st.from = ""; st.to = ""; st.minSold = 0; st.deals = false; st.auctions = false; st.byPhoto = null; window.scrollTo(0, 0); render(); return; }
  if (S.screen === "home") return; // on the store tab there is nothing behind it: only a search or a filter can be left
  S._store = null;
  back();
}

/** "See all" of a home row: the member deals, the best sellers or the newest, as a full list. */
function storeSeeAll(kind) {
  const st = S._store;
  st.q = ""; st.section = "";
  st.deals = kind === "deals"; st.auctions = false;
  st.sort = kind === "new" ? "new" : "popular";
  loadStoreList(false);
}

function storeToggleScope() {
  S._store.scopeOpen = !S._store.scopeOpen;
  S._store.advOpen = false;
  render();
}

function storeToCart() {
  if (!S.token) return go("login");
  S.homeTab = "cart";
  reset("home");
}

async function storeAdd(id, ev) {
  if (ev) ev.stopPropagation();
  if (!S.token) return go("login");
  const { ok, data } = await addToCart(id, 1);
  if (!ok) { S.error = errMsg(data, "تعذّرت إضافة المنتج إلى السلة"); render(); return; }
  S._cart = null;
  S.error = null;
  const st = S._store;
  if (st) { st.cartCount += 1; st.justAdded = id; render(); setTimeout(() => { if (S._store === st && st.justAdded === id) { st.justAdded = null; render(); } }, 1600); }
  else toast(t("store.addedToCart"));
}

/** The product picture: its photo when it has one, otherwise a soft tile with its icon (the shops' own photos replace it). */
function storePic(p) {
  if (p.imageUrl) return `<div class="store-pic"><img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" loading="lazy" /></div>`;
  return `<div class="store-pic" style="--h:${Number(p.hue) || 0}"><span class="store-emoji">${esc(p.icon || "🛍️")}</span></div>`;
}

/** The member discount in percent (0 when there is none). */
function storeOff(p) {
  return p.memberDiscountEnabled && p.priceCents > 0 ? Math.round((1 - p.memberPriceCents / p.priceCents) * 100) : 0;
}

/* ---------------- the big rotating banners ---------------- */

/** The slides: the Dalilacom brand slide first (moving), then the admin's banners (or the deals invitation while there are none). */
function storeSlideList(st, home) {
  const list = st.banners && st.banners.list ? st.banners.list : [];
  // brand slide first, then only real admin banners: no house promos, no empty-banner invitation (design quick wins 2026-12-21)
  return [{ brand: true }, ...list];
}

/** A big slide that introduces one section of the app (the paid ones say the first months are free). */
/** The free days of the auto-responder's launch offer, from the plans (the admin changes them): 0 = no offer. Read once. */
function responderOfferDays() {
  if (S._offerDays === undefined) {
    S._offerDays = 30;
    api("GET", "/plans/responder-offer").then(({ ok, data }) => { if (ok && typeof data.trialDays === "number") { S._offerDays = data.trialDays; render(); } });
  }
  return S._offerDays;
}
/** "A month free", "14 days free"... for a number of free days. */
function freeDaysLabel(days) {
  if (days === 30) return t("promo.free1m");
  if (days === 60) return t("promo.free2m");
  if (days > 0 && days % 30 === 0) return t("promo.freeMonths", { n: days / 30 });
  return t("promo.freeDays", { n: days });
}
/** The badge of a section's tile: the free period of the offer, or nothing when there is none. */
function promoBadge(key) {
  return ["accounting", "hr", "responder"].includes(key) ? t("promo.free3") : "";
}

function storePromoSlide(key, on, i) {
  const p = STORE_PROMOS.find((x) => x.key === key);
  const trial = !!promoBadge(key);
  return `
    <button class="store-slide promo-slide photo-slide pr-${key} ${on ? "on" : ""}" onclick="storeBannerGo(${i})">
      <img class="sl-photo" src="/app/img/promo_${key}.jpg" alt="" ${i === 0 ? "" : 'loading="lazy"'} decoding="async">
      <span class="bs-text">
        ${trial ? `<span class="ps-badge">${esc(promoBadge(key))}</span>` : ""}
        <h1>${esc(t("promo." + key + "T"))}<br><em>${esc(t("promo." + key + "S"))}</em></h1>
        <span class="btn-pill">${esc(t(trial ? "promo.start" : "promo.open"))}</span>
      </span>
    </button>`;
}

function storeSlider(st, home) {
  const list = storeSlideList(st, home);
  st.slides = list;
  const idx = Math.min(st.slideIdx || 0, list.length - 1);
  return `
    <div class="store-slider" id="store-slider" ontouchstart="storeSwipeStart(event)" ontouchend="storeSwipeEnd(event)">
      ${list.map((b, i) => b.invite ? `
        <button class="store-slide invite-slide photo-slide ${i === idx ? "on" : ""}" onclick="storeBannerGo(${i})">
          <img class="sl-photo" src="/app/img/promo_invite.jpg" alt="" loading="lazy" decoding="async">
          <span class="bs-logo"><img src="${logoSrc("vertical", "white")}" alt="" aria-hidden="true" /></span>
          <span class="bs-text">
            <h1>${esc(t("ads.inviteT"))}<br><em>${esc(t("ads.inviteS"))}</em></h1>
            <span class="btn-pill">${esc(t("ads.bookBanner"))}</span>
          </span>
        </button>` : b.promo ? storePromoSlide(b.promo, i === idx, i) : b.brand ? `
        <button class="store-slide brand-slide photo-slide ${i === idx ? "on" : ""}" onclick="storeBannerGo(${i})" aria-label="DALILACOM">
          <img class="sl-photo" src="/app/img/promo_brand.jpg" alt="" decoding="async">
          <span class="bs-logo"><img src="${logoSrc("vertical", "white")}" alt="DALILACOM" /></span>
          <span class="bs-text">
            <h1>${esc(t("store.brandTag1"))}<br><em>${esc(t("store.brandTag2"))}</em></h1>
            <span class="btn-pill">${esc(t("store.shopNow"))}</span>
          </span>
        </button>` : `
        <button class="store-slide bg-${esc(b.bg)} ${b.imageUrl ? "has-img" : ""} ${i === idx ? "on" : ""}" ${b.imageUrl ? `style="background-image:url('${esc(b.imageUrl)}')"` : ""} onclick="storeBannerGo(${i})">
          <span class="store-slide-text">
            <h1>${esc(b.title)}</h1>
            ${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ""}
            ${b.buttonText ? `<span class="btn-pill">${esc(b.buttonText)}</span>` : ""}
          </span>
        </button>`).join("")}
      ${list.length > 1 ? `
        <button class="store-slide-arrow prev" onclick="storeBannerStep(-1)" aria-label="prev">›</button>
        <button class="store-slide-arrow next" onclick="storeBannerStep(1)" aria-label="next">‹</button>
        <div class="store-dots">${list.map((_, i) => `<i class="${i === idx ? "on" : ""}" onclick="storeBannerShow(${i})"></i>`).join("")}</div>` : ""}
    </div>`;
}

/** Moves to another slide without redrawing the page (so a tap in progress, or a scroll, is not disturbed). */
function storeBannerShow(i) {
  const st = S._store;
  if (!st || !st.slides) return;
  const n = st.slides.length;
  st.slideIdx = ((i % n) + n) % n;
  document.querySelectorAll("#store-slider .store-slide").forEach((el, k) => el.classList.toggle("on", k === st.slideIdx));
  document.querySelectorAll("#store-slider .store-dots i").forEach((el, k) => el.classList.toggle("on", k === st.slideIdx));
  storeSliderRestart();
}

/** On a phone the slides turn with the finger (the arrows are only for a mouse). A swipe is not a tap: it opens nothing. */
function storeSwipeStart(e) { const p = e.changedTouches[0]; S._swipe = { x: p.clientX, y: p.clientY }; }
function storeSwipeEnd(e) {
  const from = S._swipe;
  S._swipe = null;
  if (!from) return;
  const p = e.changedTouches[0];
  const dx = p.clientX - from.x;
  if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(p.clientY - from.y)) return;
  e.preventDefault();
  const forward = document.documentElement.dir === "rtl" ? dx > 0 : dx < 0;
  storeBannerStep(forward ? 1 : -1);
}

function storeBannerStep(d) { storeBannerShow(((S._store && S._store.slideIdx) || 0) + d); }

/** The slides change by themselves, as often as the admin set; the timer lives only while the store is on screen. */
function storeSliderRestart() {
  if (S._sliderTimer) { clearInterval(S._sliderTimer); S._sliderTimer = null; }
  const st = S._store;
  if (S.screen !== "store" || !st || !st.slides || st.slides.length < 2) return;
  S._sliderTimer = setInterval(() => {
    if (S.screen !== "store" || !S._store || !document.getElementById("store-slider")) { clearInterval(S._sliderTimer); S._sliderTimer = null; return; }
    const cur = S._store;
    cur.slideIdx = ((cur.slideIdx || 0) + 1) % cur.slides.length;
    document.querySelectorAll("#store-slider .store-slide").forEach((el, k) => el.classList.toggle("on", k === cur.slideIdx));
    document.querySelectorAll("#store-slider .store-dots i").forEach((el, k) => el.classList.toggle("on", k === cur.slideIdx));
  }, Math.max(2, Number(st.banners && st.banners.seconds) || 5) * 1000);
}

function storeBannerGo(i) {
  const b = S._store.slides && S._store.slides[i];
  if (!b) return;
  if (b.brand) { storeSeeAll("deals"); return; }
  if (b.invite) { openAdBooking("banner"); return; }
  if (b.promo) { const p = STORE_PROMOS.find((x) => x.key === b.promo); if (p) new Function(p.go)(); return; }
  if (b.id) api("POST", "/store/banners/" + b.id + "/click");
  const { type, value } = b.target || {};
  if (type === "product" && value) go("productDetail", { productId: value });
  else if (type === "section" && value) storePickSection(value);
  else if (type === "shop" && value) go("merchantDetail", { merchantId: value });
  else if (type === "deals") storeSeeAll("deals");
  else if (type === "url" && /^https:\/\//.test(value || "")) window.open(value, "_blank", "noopener");
}

/* ---------------- the advertising spaces beside the banner ---------------- */

/** A space nobody holds yet: a Dalilacom tile that invites people to advertise there, so no space is ever empty. */
function storeSlotPh(i) {
  const v = i % 3;
  return `
    <div class="store-slot is-ph ph-${v}" role="button" tabindex="0" onclick="openAdBooking('space')">
      <div class="ph-body">
        <img class="ph-logo" src="${logoSrc("vertical", "white")}" alt="" aria-hidden="true" />
        <span class="ph-text"><b>${esc(t("ads.ph" + v + "t"))}</b><small>${esc(t("ads.ph" + v + "s"))}</small></span>
        <span class="ph-cta">${esc(t("ads.phCta"))}</span>
      </div>
    </div>`;
}

/** Until shops rent the spaces, they introduce the app's own sections, so the store is never empty. Each one opens its section. */
const STORE_PROMOS = [
  { key: "map", icon: "🗺️", go: "setHomeTab('discover')" },
  { key: "deals", icon: "🏷️", go: "setHomeTab('deals')" },
  { key: "card", icon: "💳", go: "openMyCard()" },
  { key: "accounting", icon: "🧮", go: "setHomeTab('accounting')" },
  { key: "hr", icon: "👥", go: "setHomeTab('hr')" },
  { key: "responder", icon: "🤖", go: "setHomeTab('responder')" },
];
function storePromoTile(i) {
  const p = STORE_PROMOS[i % STORE_PROMOS.length];
  // the paid sections say right on the tile that they have a free plan
  const trial = !!promoBadge(p.key);
  return `
    <div class="store-slot is-ph has-photo pk-${p.key}" role="button" tabindex="0" onclick="${p.go}">
      <img class="ph-photo" src="/app/img/promo_${p.key}.jpg" alt="" loading="lazy" decoding="async">
      ${trial ? `<span class="ph-badge">${esc(promoBadge(p.key))}</span>` : ""}
      <div class="ph-body">
        <span class="ph-text"><b>${esc(t("promo." + p.key + "T"))}</b><small>${esc(t("promo." + p.key + "S"))}</small></span>
        <span class="ph-cta">${esc(t(trial ? "promo.start" : "promo.open"))}</span>
      </div>
    </div>`;
}

/** Only spaces a shop actually rented. Empty spaces stay empty: no house promo tiles in the consumer store (design quick wins 2026-12-21). */
function storeSlotsHtml(home, from, to) {
  const list = (home.slots || []).filter((s) => s.ad);
  return list.slice(from, to).map(storeSlot).join("");
}

/** One space: a shop's paid product (marked as an ad) or, while nobody rented it, a best seller with an invitation to advertise. */
function storeSlot(sl) {
  const p = sl.product;
  const off = storeOff(p);
  return `
    <div class="store-slot ${sl.ad ? "is-ad" : ""}" role="button" tabindex="0" onclick="storeSlotOpen('${sl.adId || ""}','${p.id}')">
      ${sl.creativeUrl ? `<div class="store-pic"><img src="${esc(sl.creativeUrl)}" alt="" loading="lazy"></div>` : storePic(p)}
      ${sl.ad ? `<span class="store-slot-tag">${esc(t("ads.tag"))}</span>` : `<span class="store-slot-here" onclick="event.stopPropagation();openAdBooking()">📢 ${esc(t("ads.here"))}</span>`}
      <span class="store-slot-info">
        <b>${priceText(p, !!p.memberDiscountEnabled)}</b>
        ${off ? `<em>-${off}%</em>` : ""}
        <small>${esc(p.name)}</small>
      </span>
      <button class="store-bag" onclick="storeAdd('${p.id}', event)" aria-label="${esc(t("store.add"))}">${ICON.bag}</button>
    </div>`;
}

function storeSlotOpen(adId, productId) {
  if (adId) api("POST", "/ads/" + adId + "/click");
  go("productDetail", { productId });
}

/* ---------------- renting a space (shops) ---------------- */

function openAdBooking(kind) {
  if (!S.token) return go("login");
  S._adBook = null;
  S._adKind = kind === "banner" ? "banner" : "space";
  go("adBook");
}

/** The calendar of the store's advertising spaces: green = free, yellow = nearly full, red = full; grey = the chosen length does not fit. */
function adCalendarHtml(a) {
  if (!a.avail) return `<p class="muted">${esc(t("ads.cal.loading"))}</p>`;
  const first = new Date(a.avail[0].date + "T00:00:00Z");
  const weekStart = LANG === "ar" ? 6 : 0; // Saturday for Arabic, Sunday otherwise
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const names = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 7 + ((weekStart + i) % 7))).toLocaleDateString(LANG, { weekday: "narrow", timeZone: "UTC" }));
  const sel = a.start ? String(a.start).slice(0, 10) : a.avail[0].date;
  const cells = a.avail.map((d, i) => {
    const day = new Date(d.date + "T00:00:00Z");
    const cls = d.free === 0 ? "full" : d.free <= 2 ? "few" : "ok";
    const month = day.getUTCDate() === 1 || i === 0 ? `<em>${esc(day.toLocaleDateString(LANG, { month: "short", timeZone: "UTC" }))}</em>` : "";
    return `<button class="cal-day ${cls} ${d.canStart ? "" : "blocked"} ${sel === d.date ? "sel" : ""}" ${d.canStart ? "" : "disabled"} title="${esc(t("ads.cal.free", { n: d.free }))}" onclick="adPickDay('${d.date}')">${month}<b>${day.getUTCDate()}</b></button>`;
  });
  return `<div class="cal">
    <div class="cal-head">${names.map((n) => `<span>${esc(n)}</span>`).join("")}</div>
    <div class="cal-grid">${'<span></span>'.repeat(lead)}${cells.join("")}</div>
    <div class="cal-legend"><span><i class="ok"></i>${esc(t("ads.cal.ok"))}</span><span><i class="few"></i>${esc(t("ads.cal.few"))}</span><span><i class="full"></i>${esc(t("ads.cal.full"))}</span><span><i class="blocked"></i>${esc(t("ads.cal.blocked"))}</span></div>
  </div>`;
}

function adPickDay(date) {
  const a = S._adBook;
  a.start = date === a.avail[0].date ? "" : date; // today means "now"
  a.error = null;
  render();
}

async function loadAdAvail() {
  const a = S._adBook;
  if (!a || S.role !== "MERCHANT" || !a.days) return;
  const days = a.days;
  const { ok, data } = await api("GET", "/ads/availability?days=" + days);
  if (S._adBook === a && a.days === days) { a.avail = ok ? data.days : null; render(); }
}

function screenAdBook() {
  if (!S._adBook) { S._adBook = { loading: true, productId: "", days: 0, start: "" }; loadAdBook(); }
  const a = S._adBook;
  if (a.loading) return `${backRow()}${spinner()}`;
  a.kind = a.kind || S._adKind || "space";
  if (S.role === "MERCHANT" && !a.done) {
    const seg = `<div class="wiz-seg" style="margin:6px 0 14px">
      <button class="${a.kind === "space" ? "on" : ""}" onclick="S._adBook.kind='space';S._adBook.error=null;render()">${esc(t("ads.kindSpace"))}</button>
      <button class="${a.kind === "banner" ? "on" : ""}" onclick="S._adBook.kind='banner';S._adBook.error=null;render()">${esc(t("ads.kindBanner"))}</button></div>`;
    if (a.kind === "banner") return `${backRow()}<h1 class="screen-title">${esc(t("ads.bookTitle"))}</h1>${seg}${screenBannerBooking(a)}`;
    a.seg = seg;
  }
  if (S.role !== "MERCHANT") {
    return `${backRow()}
      <h1 class="screen-title">${esc(t("ads.bookTitle"))}</h1>
      <p class="screen-sub">${esc(t("ads.needShop"))}</p>
      <button class="btn" style="max-width:260px" onclick="go('merchantRegister',{mode:'store'})">${esc(t("profile.openOnlineStore"))}</button>`;
  }
  if (a.done) {
    return `${backRow()}
      <div class="success-banner" style="margin-top:12px">${esc(a.done.autoApprove ? t("ads.doneLive") : t("ads.doneWaiting"))}</div>${a.imageProblem ? `<div class="error-banner" style="margin-top:8px">${esc(t("ads.imgLater"))}</div>` : ""}
      <div style="height:14px"></div>
      <button class="btn" style="max-width:260px" onclick="S._myAds=null;back();go('myAds')">${esc(t("profile.myAds"))}</button>`;
  }
  const pk = a.packages || [];
  const chosen = pk.find((p) => p.days === a.days);
  const enough = chosen ? a.balance >= chosen.credits : true;
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t("ads.bookTitle"))}</h1>
    ${a.seg || ""}
    <p class="screen-sub">${esc(t("ads.bookSub"))}</p>
    ${!a.products.length ? `<div class="error-banner">${esc(t("ads.noProducts"))}</div>` : `
    <div class="field"><label>${esc(t("ads.pickProduct"))}</label>
      <select onchange="S._adBook.productId=this.value;render()">
        <option value="">—</option>
        ${a.products.map((p) => `<option value="${p.id}" ${a.productId === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select></div>
    <div class="field"><label>${esc(t("ads.pickDays"))}</label>
      <div class="ad-packs">${pk.map((p) => `
        <button class="ad-pack ${a.days === p.days ? "on" : ""}" onclick="S._adBook.days=${p.days};S._adBook.avail=null;loadAdAvail();render()">
          <b>${esc(t("ads.daysN", { n: p.days }))}</b><span>${esc(usd(p.credits))}</span>
        </button>`).join("")}</div></div>
    <div class="field"><label>${esc(t("ads.pickStart"))}</label>${adCalendarHtml(a)}</div>
    ${adImageHtml("space")}
    <div class="card" style="margin-top:6px">
      <div class="list-row"><span>${esc(t("ads.yourBalance"))}</span><span class="price">${esc(usd(a.balance))}</span></div>
      ${chosen ? `<div class="list-row"><span>${esc(t("ads.price"))}</span><span class="price" style="color:var(--primary)">${esc(usd(chosen.credits))}</span></div>` : ""}
      ${!a.autoApprove ? `<p class="muted" style="margin:8px 0 0">${esc(t("ads.reviewNote"))}</p>` : ""}
    </div>
    ${a.error ? `<div class="error-banner">${esc(a.error)}</div>` : ""}
    ${a.nextAvailable ? `<button class="btn outline" style="margin-top:8px" onclick="S._adBook.start='${esc(a.nextAvailable)}';S._adBook.nextAvailable=null;S._adBook.error=null;render()">${esc(t("ads.useNext", { when: new Date(a.nextAvailable).toLocaleString(LANG, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }))}</button>` : ""}
    ${!enough ? `<button class="btn outline" style="margin-top:8px" onclick="go('wallet')">${esc(t("ads.topUp"))}</button>` : ""}
    <div style="height:12px"></div>
    <button class="btn" ${!a.productId || !a.days || a.busy || !enough ? "disabled" : ""} onclick="submitAdBooking()">${esc(a.busy ? t("ads.booking") : t("ads.book"))}</button>`}`;
}

/* ---------------- the picture of an ad booking: the exact size is written, and the photo is cut to it here ---------------- */

const AD_SIZES = { banner: [1600, 600], space: [800, 500] }; // the server tells the same sizes in /ads/packages
function adSize(kind) { const s = (S._adBook && S._adBook.sizes) || null; return s && s[kind] ? [s[kind].width, s[kind].height] : AD_SIZES[kind]; }
S._adImg = S._adImg || {};

/** The photo brought to exactly w x h: "fill" cuts the edges and keeps the middle, "whole" keeps all of it on a plain background. */
function fitAdPhoto(file, w, h, mode) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        const cover = Math.max(w / img.width, h / img.height);
        if (mode === "whole") {
          // the photo whole, centred; the edges are filled with a soft copy of itself so no empty bars show
          ctx.filter = "blur(24px)";
          ctx.drawImage(img, (w - img.width * cover) / 2, (h - img.height * cover) / 2, img.width * cover, img.height * cover);
          ctx.filter = "none";
          const fit = Math.min(w / img.width, h / img.height);
          ctx.drawImage(img, (w - img.width * fit) / 2, (h - img.height * fit) / 2, img.width * fit, img.height * fit);
        } else {
          ctx.drawImage(img, (w - img.width * cover) / 2, (h - img.height * cover) / 2, img.width * cover, img.height * cover);
        }
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.86);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function adImageRebuild(kind) {
  const im = S._adImg[kind];
  if (!im || !im.file) return;
  const [w, h] = adSize(kind);
  try {
    const blob = await fitAdPhoto(im.file, w, h, im.mode);
    if (im.url) URL.revokeObjectURL(im.url);
    im.blob = blob; im.url = URL.createObjectURL(blob); im.error = "";
  } catch (e) { im.error = t("ads.imgReadFail"); }
  render();
}
function adImagePicked(kind, input) {
  const file = input.files && input.files[0];
  if (!file) return;
  S._adImg[kind] = { file, mode: "fill", blob: null, url: "", error: "" };
  adImageRebuild(kind);
}
function adImageMode(kind, mode) { if (S._adImg[kind]) { S._adImg[kind].mode = mode; adImageRebuild(kind); } }
function adImageClear(kind) { if (S._adImg[kind] && S._adImg[kind].url) URL.revokeObjectURL(S._adImg[kind].url); S._adImg[kind] = null; render(); }

/** The picture part of a booking form: the written size, the picker, and the preview as the store will show it. */
function adImageHtml(kind) {
  const [w, h] = adSize(kind);
  const im = S._adImg[kind];
  return `<div class="field ad-image"><label>${esc(t("ads.imgLabel"))}</label>
    <p class="muted" style="margin:0 0 6px">${esc(t("ads.imgSize", { w, h }))} ${esc(t("ads.imgAuto"))}</p>
    <input type="file" accept="image/*" onchange="adImagePicked('${kind}', this)">
    ${im && im.error ? `<div class="error-banner" style="margin-top:6px">${esc(im.error)}</div>` : ""}
    ${im && im.url ? `<div class="ad-preview" style="aspect-ratio:${w} / ${h}"><img src="${esc(im.url)}" alt=""></div>
      <div class="chips-row" style="margin-top:6px">
        <button class="chip ${im.mode === "fill" ? "active" : ""}" onclick="adImageMode('${kind}','fill')">${esc(t("ads.imgFill"))}</button>
        <button class="chip ${im.mode === "whole" ? "active" : ""}" onclick="adImageMode('${kind}','whole')">${esc(t("ads.imgWhole"))}</button>
        <button class="chip" onclick="adImageClear('${kind}')">✕ ${esc(t("ads.imgRemove"))}</button>
      </div>` : ""}
  </div>`;
}

/** Sends the prepared picture of a booking (raw JPEG). Returns an error text, or "" when it went (or there was none). */
async function adImageUpload(kind, bookingId) {
  const im = S._adImg[kind];
  if (!im || !im.blob) return "";
  const path = kind === "banner" ? "/ads/banners/" + bookingId + "/image" : "/ads/" + bookingId + "/image";
  try {
    const res = await fetch(API_BASE + path, { method: "PUT", headers: { "Content-Type": "image/jpeg", "Accept-Language": LANG, Authorization: "Bearer " + S.token }, body: im.blob });
    if (!res.ok) return errMsg(await res.json().catch(() => ({})), t("ads.imgUploadFail"));
  } catch (e) { return t("ads.imgUploadFail"); }
  adImageClear(kind);
  return "";
}

/** From "my ads": add or change the picture of a booking that is still waiting. */
function adImageAddOpen(kind, id) { S._adImg[kind] = null; S._adImgFor = { kind, id, busy: false, error: "" }; render(); }
function adImageAddClose() { S._adImgFor = null; render(); }
async function adImageAddSend() {
  const f = S._adImgFor;
  if (!f || f.busy) return;
  const im = S._adImg[f.kind];
  if (!im || !im.blob) { f.error = t("ads.imgPick"); return render(); }
  f.busy = true; f.error = ""; render();
  const err = await adImageUpload(f.kind, f.id);
  f.busy = false;
  if (err) { f.error = err; return render(); }
  S._adImgFor = null;
  loadMyAds();
}
function adImageAddHtml() {
  const f = S._adImgFor;
  if (!f) return "";
  S._adBook = S._adBook || {};
  return `<div class="deals-intro" onclick="adImageAddClose()">
    <div class="deals-box lm-card" onclick="event.stopPropagation()" style="max-height:88vh;overflow:auto">
      <h3>${esc(t("ads.imgAddTitle"))}</h3>
      ${f.error ? `<p class="error-banner">${esc(f.error)}</p>` : ""}
      ${adImageHtml(f.kind)}
      <div class="lm-actions"><button class="btn" ${f.busy ? "disabled" : ""} onclick="adImageAddSend()">${esc(t("ads.imgSend"))}</button><button class="btn ghost" onclick="adImageAddClose()">${esc(t("follow.close"))}</button></div>
    </div>
  </div>`;
}

/** A big banner: choose the length, leave a number, pay; the team calls to agree what the banner says. */
function screenBannerBooking(a) {
  const pk = a.bannerPackages || [];
  const chosen = pk.find((p) => p.days === a.bannerDays);
  const enough = chosen ? a.balance >= chosen.credits : true;
  const starts = [["", t("ads.startNow")]];
  for (let d = 1; d <= 14; d++) {
    const dt = new Date(); dt.setDate(dt.getDate() + d); dt.setHours(0, 0, 0, 0);
    starts.push([dt.toISOString(), d === 1 ? t("ads.tomorrow") : dt.toLocaleDateString(LANG, { weekday: "long", day: "numeric", month: "short" })]);
  }
  if (a.bannerDone) {
    return `<div class="success-banner">${esc(t("ads.bannerDone"))}</div>${a.imageProblem ? `<div class="error-banner" style="margin-top:8px">${esc(t("ads.imgLater"))}</div>` : ""}<div style="height:14px"></div>
      <button class="btn" style="max-width:260px" onclick="S._myAds=null;back();go('myAds')">${esc(t("profile.myAds"))}</button>`;
  }
  if (!pk.length) return `<div class="error-banner">${esc(t("ads.noBannerPacks"))}</div>`;
  return `
    <p class="screen-sub">${esc(t("ads.bannerSub"))}</p>
    <div class="field"><label>${esc(t("ads.pickDays"))}</label>
      <div class="ad-packs">${pk.map((p) => `
        <button class="ad-pack ${a.bannerDays === p.days ? "on" : ""}" onclick="S._adBook.bannerDays=${p.days};render()">
          <b>${esc(t("ads.daysN", { n: p.days }))}</b><span>${esc(usd(p.credits))}</span>
        </button>`).join("")}</div></div>
    <div class="field"><label>${esc(t("ads.pickStart"))}</label>
      <select onchange="S._adBook.bannerStart=this.value">${starts.map(([v, l]) => `<option value="${esc(v)}" ${a.bannerStart === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("ads.phone"))} *</label>
      <input type="tel" inputmode="tel" value="${esc(a.phone || "")}" oninput="S._adBook.phone=this.value" placeholder="+963 9xx xxx xxx"></div>
    <div class="field"><label>${esc(t("ads.whatsapp"))}</label>
      <input type="tel" inputmode="tel" value="${esc(a.whatsapp || "")}" oninput="S._adBook.whatsapp=this.value" placeholder="+963 9xx xxx xxx"></div>
    ${adImageHtml("banner")}
    <div class="field"><label>${esc(t("ads.note"))}</label>
      <textarea rows="3" maxlength="600" oninput="S._adBook.note=this.value" placeholder="${esc(t("ads.notePh"))}">${esc(a.note || "")}</textarea></div>
    <div class="card" style="margin-top:6px">
      <div class="list-row"><span>${esc(t("ads.yourBalance"))}</span><span class="price">${esc(usd(a.balance))}</span></div>
      ${chosen ? `<div class="list-row"><span>${esc(t("ads.price"))}</span><span class="price" style="color:var(--primary)">${esc(usd(chosen.credits))}</span></div>` : ""}
      <p class="muted" style="margin:8px 0 0">${esc(t("ads.bannerNote"))}</p>
    </div>
    ${a.error ? `<div class="error-banner">${esc(a.error)}</div>` : ""}
    ${!enough ? `<button class="btn outline" style="margin-top:8px" onclick="go('wallet')">${esc(t("ads.topUp"))}</button>` : ""}
    <div style="height:12px"></div>
    <button class="btn" ${!a.bannerDays || !(a.phone || "").trim() || a.busy || !enough ? "disabled" : ""} onclick="submitBannerBooking()">${esc(a.busy ? t("ads.booking") : t("ads.bookBannerSend"))}</button>`;
}

async function submitBannerBooking() {
  const a = S._adBook;
  a.busy = true; a.error = null; render();
  const body = { days: a.bannerDays, phone: a.phone.trim() };
  if (a.bannerStart) body.start = a.bannerStart;
  if ((a.whatsapp || "").trim()) body.whatsapp = a.whatsapp.trim();
  if ((a.note || "").trim()) body.note = a.note.trim();
  const { ok, data } = await api("POST", "/ads/banners", body);
  a.busy = false;
  if (ok) {
    a.bannerDone = true;
    const problem = await adImageUpload("banner", data.id);
    if (problem) a.imageProblem = problem;
  } else a.error = errMsg(data, t("ads.failed"));
  render();
}

async function loadAdBook() {
  const [pk, mine, me] = await Promise.all([api("GET", "/ads/packages"), S.role === "MERCHANT" ? api("GET", "/products/mine") : Promise.resolve({ ok: true, data: [] }), S.role === "MERCHANT" ? api("GET", "/merchant/me") : Promise.resolve({ ok: false })]);
  const a = S._adBook;
  if (!a) return;
  a.loading = false;
  a.packages = pk.ok ? pk.data.packages : [];
  a.balance = pk.ok ? pk.data.balance || 0 : 0;
  a.autoApprove = pk.ok ? pk.data.autoApprove : false;
  a.bannerPackages = pk.ok ? pk.data.bannerPackages || [] : [];
  if (pk.ok && pk.data.sizes) a.sizes = pk.data.sizes;
  if (a.bannerPackages.length) a.bannerDays = a.bannerPackages[0].days;
  if (me.ok) { a.phone = me.data.phone || ""; a.whatsapp = me.data.whatsapp || ""; }
  a.products = mine.ok ? mine.data.filter((p) => p.isActive && p.stock > 0) : [];
  if (a.packages.length) a.days = a.packages[0].days;
  render();
  loadAdAvail();
}

async function submitAdBooking() {
  const a = S._adBook;
  a.busy = true; a.error = null; a.nextAvailable = null;
  render();
  const body = { productId: a.productId, days: a.days };
  if (a.start) body.start = a.start;
  const { ok, data } = await api("POST", "/ads", body);
  a.busy = false;
  if (ok) {
    a.done = { autoApprove: data.status === "ACTIVE" };
    const hadPicture = !!(S._adImg.space && S._adImg.space.blob);
    const problem = await adImageUpload("space", data.id);
    if (problem) a.imageProblem = problem;
    else if (hadPicture) a.done.autoApprove = false; // a picture sent with it waits to be looked at, even when the booking was approved by itself
  }
  else {
    a.error = errMsg(data, t("ads.failed"));
    if (data && data.error && data.error.details && data.error.details.nextAvailable) a.nextAvailable = data.error.details.nextAvailable;
  }
  render();
}

function screenMyAds() {
  if (!S._myAds) { S._myAds = { loading: true }; loadMyAds(); }
  const m = S._myAds;
  if (m.loading) return `${backRow()}<h1 class="screen-title">${esc(t("profile.myAds"))}</h1>${spinner()}`;
  const day = (d) => new Date(d).toLocaleDateString(LANG, { day: "numeric", month: "short" });
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t("profile.myAds"))}</h1>
    <button class="btn" style="max-width:260px;margin-bottom:12px" onclick="openAdBooking()">📢 ${esc(t("ads.bookCta"))}</button>
    ${errorBanner()}
    ${(m.banners || []).length ? `<div class="section-title">${esc(t("ads.myBanners"))}</div>${m.banners.map((b) => `
      <div class="card">
        <div class="title-line"><strong>${esc(t("ads.daysN", { n: b.days }))}</strong><span class="badge ${b.status === "SCHEDULED" ? "success" : b.status === "PENDING" || b.status === "CONTACTED" ? "warning" : "neutral"}">${esc(t("ads.bb." + b.status))}</span></div>
        <p class="muted">${new Date(b.requestedStart).toLocaleDateString(LANG, { day: "numeric", month: "short" })} · ${esc(usd(b.credits))} · ${esc(b.phone)}</p>
        ${b.rejectionReason ? `<p class="muted">${esc(b.rejectionReason)}</p>` : ""}
        ${b.status === "PENDING" || b.status === "CONTACTED" ? `<button class="btn outline small" style="width:auto" onclick="adImageAddOpen('banner','${b.id}')">🖼️ ${esc(t(b.hasImage ? "ads.imgChange" : "ads.imgAdd"))}</button> ` : ""}${b.hasImage ? `<span class="muted">✓ ${esc(t("ads.imgSent"))}</span> ` : ""}
        ${b.status === "PENDING" ? `<button class="btn outline small" style="width:auto" onclick="cancelMyBanner('${b.id}')">${esc(t("ads.cancel"))}</button>` : ""}
      </div>`).join("")}<div class="section-title">${esc(t("ads.mySpaces"))}</div>` : ""}
    ${m.list.length === 0 ? `<div class="empty-state">${esc(t("ads.none"))}</div>` : m.list.map((a) => `
      <div class="card">
        <div class="title-line"><strong>${esc(a.product.name)}</strong><span class="badge ${a.state === "LIVE" ? "success" : a.state === "PENDING" || a.state === "SCHEDULED" ? "warning" : "neutral"}">${esc(t("ads.state." + a.state))}</span></div>
        <p class="muted">${esc(t("ads.daysN", { n: a.days }))} · ${day(a.startsAt)} → ${day(a.endsAt)} · ${esc(usd(a.credits))}</p>
        <p class="muted">👁 ${a.impressions} · 👆 ${a.clicks}</p>
        ${a.rejectionReason ? `<p class="muted">${esc(a.rejectionReason)}</p>` : ""}
        ${a.state === "PENDING" ? `<button class="btn outline small" style="width:auto" onclick="adImageAddOpen('space','${a.id}')">🖼️ ${esc(t(a.hasImage ? "ads.imgChange" : "ads.imgAdd"))}</button> ` : ""}${a.hasImage ? `<span class="muted">✓ ${esc(t("ads.imgSent"))}</span> ` : ""}
        ${a.state === "PENDING" ? `<button class="btn outline small" style="width:auto" onclick="cancelMyAd('${a.id}')">${esc(t("ads.cancel"))}</button>` : ""}
      </div>`).join("")}`;
}

async function loadMyAds() {
  const [{ ok, data }, banners] = await Promise.all([api("GET", "/ads/mine"), api("GET", "/ads/banners/mine")]);
  S._myAds = { loading: false, list: ok ? data : [], banners: banners.ok ? banners.data : [] };
  render();
}

async function cancelMyBanner(id) {
  if (!confirm(t("ads.cancelConfirm"))) return;
  const { ok, data } = await api("POST", "/ads/banners/" + id + "/cancel");
  if (!ok) S.error = errMsg(data, t("ads.failed"));
  loadMyAds();
}

async function cancelMyAd(id) {
  if (!confirm(t("ads.cancelConfirm"))) return;
  const { ok, data } = await api("POST", "/ads/" + id + "/cancel");
  if (!ok) S.error = errMsg(data, t("ads.failed"));
  loadMyAds();
}

/* ---------------- a product from a photo (for shops that are not used to typing) ---------------- */

/** The language the product's words are written in: what the shop chose last time, else the language of the page. */
function wizSavedLang() {
  try { const saved = localStorage.getItem("dlk_content_lang"); if (saved && LANGS[saved]) return saved; } catch (e) {}
  return LANG;
}

/** A list to choose the language the AI writes the product in (not the language of the page). */
function wizLangHtml(note) {
  const w = S._wiz, open = S._langMenu === "wiz";
  return `<div class="field lang-dd-full"><label>${esc(t("wiz.contentLang"))}</label>
    <div class="lang-dd${open ? " open" : ""}${open && S._langUp ? " up" : ""}" translate="no">
      <button type="button" class="lang-dd-btn" aria-haspopup="listbox" aria-expanded="${open}" onclick="wizLangToggle(this)">
        <span class="lang-dd-globe">${FAB_LANG_SVG}</span><span class="lang-dd-name">${esc(langName(w.lang))}</span>${LANG_DD_CHEVRON}
      </button>
      ${open ? `<div class="lang-dd-shade" onclick="S._langMenu=false;render()"></div>
      <div class="lang-dd-menu" role="listbox">${Object.keys(LANGS).map((code) => `<button type="button" role="option" aria-selected="${code === w.lang}" class="${code === w.lang ? "active" : ""}" onclick="wizSetLang('${code}')"><span class="lang-dd-code">${esc(code.toUpperCase())}</span><span class="lang-dd-label">${esc(langName(code))}</span>${code === w.lang ? LANG_DD_CHECK : ""}</button>`).join("")}</div>` : ""}
    </div>
    <p class="muted" style="font-size:12.5px;margin:6px 0 0">${esc(note)}</p></div>`;
}

/** The list opens towards the side with more room, so the bottom bar never covers its end. */
function wizLangToggle(btn) {
  const r = btn.getBoundingClientRect();
  S._langUp = window.innerHeight - r.bottom - 110 < r.top;
  S._langMenu = S._langMenu === "wiz" ? false : "wiz";
  render();
}

function wizKeepLang(code) {
  S._wiz.lang = code;
  try { localStorage.setItem("dlk_content_lang", code); } catch (e) {}
}

/** Before the photo is looked at it is only a choice; after it, the words are written again in the new language. */
function wizSetLang(code) {
  const w = S._wiz;
  S._langMenu = false;
  if (!LANGS[code] || code === w.lang) return render();
  const before = w.lang;
  wizKeepLang(code);
  if (w.step === "form") wizAnalyze(before); else render();
}

function openProductWizard() {
  S._langMenu = false;
  S._pcat = null; S._wiz = { lang: wizSavedLang(), step: "photos", photos: [], specs: [], stock: "", auction: 0, condition: "NEW", section: "", categoryId: "", name: "", description: "", price: "", alternatives: [], busy: false, error: null };
  go("productWizard");
  if (!S._wizSections) api("GET", "/store/sections?all=1").then((r) => { if (r.ok) { S._wizSections = r.data; render(); } });
}

const voiceOk = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

/** Fills a field by voice: tap the microphone, say it, and the words are added. */
function wizVoice(field) {
  const w = S._wiz;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) return;
  if (S._rec) { try { S._rec.stop(); } catch (e) {} S._rec = null; w.listening = null; render(); return; }
  const rec = new Rec();
  rec.lang = { ar: "ar-SY", de: "de-DE", ru: "ru-RU", uk: "uk-UA", tr: "tr-TR", hi: "hi-IN", ur: "ur-PK", es: "es-ES", fr: "fr-FR" }[w.lang] || "en-US";
  rec.interimResults = false;
  rec.onresult = (e) => {
    const said = Array.from(e.results).map((r) => r[0].transcript).join(" ").trim();
    if (said) w[field] = ((w[field] || "") + " " + said).trim();
  };
  rec.onend = () => { S._rec = null; w.listening = null; render(); };
  rec.onerror = () => { S._rec = null; w.listening = null; render(); };
  S._rec = rec;
  w.listening = field;
  rec.start();
  render();
}

function screenProductWizard() {
  if (!S._wiz) openProductWizard();
  const w = S._wiz;
  if (S.role !== "MERCHANT") return `${backRow()}<div class="error-banner">${esc(t("ads.needShop"))}</div>`;
  const stepNo = { photos: 1, analyzing: 2, form: 3, done: 3 }[w.step];
  const head = `${backRow()}<div class="wiz-steps">${[1, 2, 3].map((n) => `<i class="${n <= stepNo ? "on" : ""}"></i>`).join("")}</div>`;

  if (w.step === "photos") {
    return `${head}
      <h1 class="screen-title">${esc(t("wiz.photoTitle"))}</h1>
      <p class="screen-sub">${esc(t("wiz.photoSub"))}</p>
      <div class="info-banner">${esc(t("photo.rules"))}</div>
      <div class="wiz-photos">
        ${w.photos.map((p, i) => `<div class="wiz-photo"><img src="${esc(p.preview)}" alt=""><button onclick="wizRemovePhoto(${i})" aria-label="x">✕</button>${i === 0 ? `<span>${esc(t("wiz.mainPhoto"))}</span>` : ""}</div>`).join("")}
        ${w.photos.length < 4 ? `<label class="wiz-add"><input type="file" accept="image/*" multiple onchange="wizPickFiles(this)" hidden><b>🖼️</b><span>${esc(t("wiz.pickPhoto"))}</span></label>` : ""}
      </div>
      ${w.uploading ? `<p class="muted" style="text-align:center">${esc(t("wiz.uploading"))}</p>` : ""}
      ${wizLangHtml(t("wiz.contentLangSub"))}
      ${w.error ? `<div class="error-banner">${esc(w.error)}</div>` : ""}
      <button class="btn wiz-go" ${w.photos.length === 0 || w.uploading ? "disabled" : ""} onclick="wizAnalyze()">${esc(t("wiz.next"))} ›</button>
      <button class="link-btn" style="display:block;margin:10px auto 0" onclick="go('productEdit', {productId:null})">${esc(t("wiz.manual"))}</button>`;
  }
  if (w.step === "analyzing") {
    return `${head}<div class="wiz-wait"><div class="spinner"></div><h2>${esc(t("wiz.analyzing"))}</h2><p class="muted">${esc(t("wiz.analyzingSub"))}</p></div>`;
  }
  if (w.step === "done") {
    return `${head}
      <div class="wiz-done"><div class="wiz-done-ico">${w.moderation === "REJECTED" ? "⚠️" : w.moderation === "PENDING" ? "⏳" : "🎉"}</div>
        <h1>${esc(t(w.moderation === "REJECTED" ? "wiz.rejectedTitle" : w.moderation === "PENDING" ? "wiz.pendingTitle" : "wiz.doneTitle"))}</h1>
        <p class="muted">${esc(w.moderation === "REJECTED" ? t("wiz.rejectedSub", { why: w.moderationNote || "" }) : t(w.moderation === "PENDING" ? "wiz.pendingSub" : "wiz.doneSub"))}</p>
        <button class="btn" onclick="openProductWizard()">📷 ${esc(t("wiz.another"))}</button>
        <div style="height:10px"></div>
        ${w.moderation === "APPROVED" || !w.moderation
          ? `<button class="btn outline" onclick="go('productDetail',{productId:'${w.createdId}'})">${esc(t("wiz.viewIt"))}</button>`
          : `<button class="btn outline" onclick="go('productEdit',{productId:'${w.createdId}'})">${esc(t("wiz.editIt"))}</button>`}
        <div style="height:10px"></div>
        <button class="btn secondary" onclick="backToShop()">🏪 ${esc(t("wiz.backToShop"))}</button>
        <div style="height:10px"></div>
        <button class="btn secondary" onclick="backToAccount()">👤 ${esc(t("wiz.backToAccount"))}</button>
      </div>`;
  }
  const cur = S.currency || "EUR";
  const mic = (field) => (voiceOk() ? `<button type="button" class="wiz-mic ${w.listening === field ? "on" : ""}" onclick="wizVoice('${field}')" aria-label="mic">${w.listening === field ? "⏺" : "🎤"}</button>` : "");
  return `${head}
    <h1 class="screen-title">${esc(t("wiz.reviewTitle"))}</h1>
    ${w.aiAvailable === false ? `<div class="info-banner">${esc(t("wiz.noAi"))}</div>` : `<p class="screen-sub">${esc(t("wiz.reviewSub"))}</p>`}
    ${w.quota ? `<p class="muted" style="font-size:12px;margin:0 0 8px">✨ ${esc(w.quota.subscription && w.quota.subscription.left > 0 ? t("ai.subLeft", { n: w.quota.subscription.left, total: w.quota.subscription.uses, date: new Date(w.quota.subscription.endDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) }) : w.quota.freeLeft > 0 ? t("ai.freeLeft", { n: w.quota.freeLeft, total: w.quota.freePerMonth }) : w.quota.creditsPerUse > 0 ? t("ai.paidPer", { n: usdNum(w.quota.creditsPerUse), balance: usdNum(w.quota.balance) }) : t("ai.noMore"))}</p>` : ""}
    <div class="wiz-top">${w.photos.slice(0, 4).map((p) => `<img src="${esc(p.preview)}" alt="">`).join("")}</div>

    ${w.aiAvailable === false ? "" : wizLangHtml(t("wiz.contentLangRedo"))}

    <div class="field"><label>${esc(t("wiz.name"))}</label>
      <div class="wiz-row"><input dir="${LANGS[w.lang].dir}" value="${esc(w.name)}" oninput="S._wiz.name=this.value" placeholder="${esc(t("wiz.namePh"))}">${mic("name")}</div>
      ${w.alternatives.length ? `<div class="wiz-chips">${w.alternatives.map((n) => `<button onclick="S._wiz.name='${esc(n).replace(/'/g, "&#39;")}';render()">${esc(n)}</button>`).join("")}</div>` : ""}</div>

    <div class="field"><label>${esc(t("wiz.section"))}</label>
      ${pcatPickerHtml(w.categoryId, "wizPickCategory")}</div>

    <div class="field"><label>${esc(t("wiz.condition"))}</label>
      <div class="wiz-seg"><button class="${w.condition === "NEW" ? "on" : ""}" onclick="S._wiz.condition='NEW';render()">${esc(t("wiz.cond.NEW"))}</button><button class="${w.condition === "USED" ? "on" : ""}" onclick="S._wiz.condition='USED';render()">${esc(t("wiz.cond.USED"))}</button></div></div>

    <div class="field"><label>${esc(t("wiz.description"))}</label>
      <div class="wiz-row"><textarea dir="${LANGS[w.lang].dir}" rows="4" oninput="S._wiz.description=this.value" placeholder="${esc(t("wiz.descPh"))}">${esc(w.description)}</textarea>${mic("description")}</div>
      ${w.lang === LANG ? `<button class="link-btn" onclick="wizAutoDescription()">✨ ${esc(t("wiz.autoDesc"))}</button>` : ""}</div>

    <div class="field"><label>${esc(t("wiz.specs"))}</label>
      ${w.specs.map((x, i) => `<div class="wiz-spec"><input value="${esc(x.label)}" onchange="S._wiz.specs[${i}].label=this.value" placeholder="${esc(t("wiz.specLabel"))}"><input value="${esc(x.value)}" onchange="S._wiz.specs[${i}].value=this.value" placeholder="${esc(t("wiz.specValue"))}"><button onclick="S._wiz.specs.splice(${i},1);render()" aria-label="x">✕</button></div>`).join("")}
      <button class="link-btn" onclick="S._wiz.specs.push({label:'',value:''});render()">+ ${esc(t("wiz.addSpec"))}</button></div>

    <div class="field"><label>${esc(t("auc.sell"))}</label>
      <div class="wiz-seg"><button class="${!w.auction ? "on" : ""}" onclick="S._wiz.auction=0;render()">${esc(t("auc.fixed"))}</button><button class="${w.auction ? "on" : ""}" onclick="S._wiz.auction=S._wiz.auction||72;render()">🔨 ${esc(t("auc.auction"))}</button></div>
      ${w.auction ? `<p class="muted" style="margin:6px 0">${esc(t("auc.sellHelp"))}</p>
      <label>${esc(t("auc.duration"))}</label>
      <div class="wiz-seg">${[24, 72, 168].map((h) => `<button class="${w.auction === h ? "on" : ""}" onclick="S._wiz.auction=${h};render()">${esc(t("auc.d" + h))}</button>`).join("")}</div>` : ""}</div>

    <div class="field"><label>${esc(w.auction ? t("auc.startPrice") : t("wiz.price"))} (${esc(hasTwoMoneys() ? (shopMoneyCode() === "USD" ? "$" : "SYP") : cur === "EUR" ? "€" : cur)})</label>
      <input class="wiz-price" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(w.price)}" oninput="S._wiz.price=this.value" placeholder="0.00">
      ${w.priceHint ? `<p class="muted" style="margin:6px 0 0">💡 ${esc(t("wiz.priceHint", { min: fmt(w.priceHint.min), max: fmt(w.priceHint.max) }))}</p>` : ""}</div>

    ${w.auction ? "" : `<div class="field"><label>${esc(t("wiz.stock"))}</label>
      <input type="number" inputmode="numeric" min="1" value="${esc(w.stock)}" oninput="S._wiz.stock=this.value" placeholder="${esc(t("wiz.stockPh"))}"></div>`}

    ${w.error ? `<div class="error-banner">${esc(w.error)}</div>` : ""}
    <button class="btn wiz-go" ${w.busy ? "disabled" : ""} onclick="wizPublish()">✅ ${esc(w.busy ? t("wiz.publishing") : t("wiz.publish"))}</button>`;
}

async function wizPickFiles(input) {
  const w = S._wiz;
  const files = Array.from(input.files || []).slice(0, 4 - w.photos.length);
  input.value = "";
  if (!files.length) return;
  w.uploading = true; w.error = null; render();
  for (const file of files) {
    try {
      const blob = await downscaleImage(file, 1280, 0.82);
      const { ok, data } = await postImage("/products/photos", blob);
      if (ok) w.photos.push({ id: data.id, url: data.url, preview: URL.createObjectURL(blob) });
      else w.error = errMsg(data, t("photo.failed"));
    } catch (e) { w.error = t("photo.failed"); }
  }
  w.uploading = false;
  render();
}

/** Back to merchant mode (the shop's own screen), as if its button had just been pressed. */
function backToShop() {
  S.homeTab = "profile";
  S.stack = [{ screen: "home", params: {}, homeTab: "profile", merchantTab: "home" }];
  S.merchantTab = "catalog"; S.screen = "merchantMode"; S.params = {}; S.error = null; S._catalog = null;
  render();
}

/** Back to the account tab, as if it had just been pressed. */
function backToAccount() {
  S.homeTab = "profile";
  reset("home");
}

/* ---- monthly AI packages: a fixed price for a number of uses ---- */

async function openAiPlans() {
  S._aip = { loading: true, packages: [], quota: null, busy: null, error: null };
  go("aiPlans");
  const { ok, data } = await api("GET", "/products/ai-packages");
  S._aip.loading = false;
  if (ok) { S._aip.packages = data.packages; S._aip.quota = data.quota; }
  else S._aip.error = errMsg(data, t("photo.failed"));
  render();
}

function screenAiPlans() {
  if (!S._aip) { openAiPlans(); return spinner(); }
  const f = S._aip;
  if (f.loading) return `${backRow()}<h1 class="screen-title">${esc(t("ai.plansTitle"))}</h1>${spinner()}`;
  const q = f.quota;
  const sub = q && q.subscription;
  const day = (iso) => new Date(iso).toLocaleDateString(LANG, { day: "numeric", month: "short", year: "numeric" });
  return `
    ${backRow()}
    <h1 class="screen-title">✨ ${esc(t("ai.plansTitle"))}</h1>
    <p class="screen-sub">${esc(t("ai.plansSub"))}</p>
    ${sub ? `<div class="card ai-current"><b>${esc(sub.name)}</b><p style="margin:4px 0 0">${esc(t("ai.subLeft", { n: sub.left, total: sub.uses, date: day(sub.endDate) }))}</p>
      <label class="switch-row" style="margin-top:8px"><span>${esc(t("ai.autoRenew"))}</span><span class="switch"><input type="checkbox" ${sub.autoRenew ? "checked" : ""} onchange="setAiAutoRenew(this.checked)" /><span class="track"></span></span></label>
      <p class="muted" style="margin:4px 0 0;font-size:12px">${esc(sub.autoRenew ? t("ai.autoRenewOn") : t("ai.autoRenewOff"))}</p></div>` : `<div class="info-banner">${esc(t("ai.noPlan"))}</div>`}
    ${q ? `<p class="muted">${esc(t("ai.balanceLine", { n: usdNum(q.balance) }))} · <a onclick="S._wallet=null;go('wallet')">${esc(t("ai.topUp"))}</a></p>` : ""}
    ${f.error ? `<div class="error-banner">${esc(f.error)}</div>` : ""}
    ${f.packages.map((p) => `
      <div class="card ai-pack">
        <div class="title-line"><strong>${esc(LANG === "ar" ? p.name : t("ai.pkg." + p.id) === "ai.pkg." + p.id ? p.name : t("ai.pkg." + p.id))}</strong><span class="price" style="color:var(--primary)">${esc(t("ai.price", { n: usdNum(p.credits) }))}</span></div>
        <p class="muted" style="margin:6px 0">${esc(t("ai.packLine", { uses: p.uses, days: p.days }))}</p>
        <button class="btn" ${f.busy ? "disabled" : ""} onclick="buyAiPackage('${p.id}')">${esc(f.busy === p.id ? t("ai.buying") : sub ? t("ai.addMore") : t("ai.buy"))}</button>
      </div>`).join("")}
    ${f.packages.length === 0 ? `<div class="empty-state">${esc(t("ai.noPackages"))}</div>` : ""}
    <p class="muted" style="font-size:12px">${esc(t("ai.plansNote"))}</p>`;
}

async function setAiAutoRenew(on) {
  const f = S._aip;
  f.error = null;
  const { ok, data } = await api("PATCH", "/products/ai-subscription", { autoRenew: on });
  if (ok) f.quota = data.quota; else f.error = errMsg(data, t("photo.failed"));
  render();
}

async function buyAiPackage(id) {
  const f = S._aip;
  const pack = f.packages.find((p) => p.id === id);
  if (!pack || !confirm(t("ai.confirmBuy", { name: pack.name, n: usdNum(pack.credits) }))) return;
  f.busy = id; f.error = null; render();
  const { ok, data } = await api("POST", "/products/ai-subscribe", { packageId: id });
  f.busy = null;
  if (ok) { f.quota = data.quota; S._pm = null; toast(t("ai.bought")); }
  else f.error = errMsg(data, t("photo.failed"));
  render();
}

/* ---- editing a product photo: tidy it, remove the background, studio light, change the colour — and go back ---- */

const PHOTO_COLORS = { red: "#d32f2f", blue: "#1976d2", green: "#2e7d32", black: "#111111", white: "#f5f5f5", gold: "#d4af37", silver: "#b0b7bd", pink: "#ec7fa9", purple: "#7b3fa0", orange: "#f57c00", yellow: "#f2c200", brown: "#7b4a2d", gray: "#8a8a8a", beige: "#d9c3a0", navy: "#1b2a5a" };

async function openPhotoMenu(ctx, url) {
  S._pm = { ctx, url, busy: false, error: null, quota: (S._pm && S._pm.quota) || null };
  render();
  const { ok, data } = await api("GET", "/products/ai-quota");
  if (ok && S._pm) { S._pm.quota = data; render(); }
}
function closePhotoMenu() { S._pm = null; render(); }

/** Swaps one photo for its edited copy in whichever screen is being edited; the old one is remembered for undo. */
function replacePhoto(oldUrl, data) {
  const m = S._pm;
  if (m.ctx === "wiz") {
    const p = S._wiz.photos.find((x) => x.url === oldUrl);
    if (p) { p.id = data.id; p.url = data.url; p.preview = data.url; p.enhanced = true; }
  } else {
    const im = S._prodEdit.images;
    const i = im.indexOf(oldUrl);
    if (i >= 0) im[i] = data.url;
  }
  m.url = data.url;
}

async function photoDo(action, color) {
  const m = S._pm;
  if (!m || m.busy) return;
  if (m.ctx === "pe") snapshotProdEditDraft();
  m.busy = true; m.error = null; render();
  const id = m.url.split("/").pop();
  const { ok, data } = await api("POST", `/products/photos/${id}/edit`, color ? { action, color } : { action });
  m.busy = false;
  if (!ok) { m.error = errMsg(data, t("photo.failed")); return render(); }
  S._photoHist = S._photoHist || {};
  S._photoHist[data.url] = [...(S._photoHist[m.url] || []), m.url];
  replacePhoto(m.url, data);
  if (data.quota) m.quota = { ...(m.quota || {}), ...data.quota };
  render();
}

function photoUndo() {
  const m = S._pm;
  const stack = (S._photoHist || {})[m.url] || [];
  if (!stack.length) return;
  const prev = stack[stack.length - 1];
  const rest = stack.slice(0, -1);
  const pid = prev.split("/").pop();
  replacePhoto(m.url, { id: pid, url: prev });
  S._photoHist[prev] = rest;
  render();
}

function photoMenuHtml() {
  const m = S._pm;
  if (!m) return "";
  const q = m.quota;
  const aiOff = q && q.photoEdit === false;
  const hasUndo = ((S._photoHist || {})[m.url] || []).length > 0;
  const quotaLine = !q ? "" : q.subscription && q.subscription.left > 0 ? t("ai.subLeft", { n: q.subscription.left, total: q.subscription.uses, date: new Date(q.subscription.endDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) }) : q.freeLeft > 0 ? t("ai.freeLeft", { n: q.freeLeft, total: q.freePerMonth }) : q.creditsPerUse > 0 ? t("ai.paidPer", { n: usdNum(q.creditsPerUse), balance: usdNum(q.balance) }) : t("ai.noMore");
  const btn = (label, fn, ai) => `<button class="pm-act" ${m.busy || (ai && aiOff) ? "disabled" : ""} onclick="${fn}">${label}</button>`;
  return `
    <div class="pm-overlay" onclick="closePhotoMenu()">
      <div class="pm-box" onclick="event.stopPropagation()">
        <div class="pm-head"><b>${esc(t("ai.editTitle"))}</b><button class="link-btn" onclick="closePhotoMenu()" aria-label="x">✕</button></div>
        <div class="pm-img"><img src="${esc(m.url)}" alt="">${m.busy ? `<div class="pm-wait"><div class="spinner"></div><span>${esc(t("ai.working"))}</span></div>` : ""}</div>
        ${quotaLine ? `<p class="pm-quota">✨ ${esc(quotaLine)}</p>` : ""}
        ${aiOff ? `<p class="muted" style="font-size:12px">${esc(t("ai.unavailable"))}</p>` : ""}
        ${m.error ? `<div class="error-banner">${esc(m.error)}</div>` : ""}
        ${btn("🧼 " + esc(t("ai.clean")), "photoDo('clean')", false)}
        ${btn("✂️ " + esc(t("ai.whiteBg")), "photoDo('white_bg')", true)}
        ${btn("💡 " + esc(t("ai.studio")), "photoDo('studio')", true)}
        <div class="pm-colors"><span>🎨 ${esc(t("ai.recolor"))}</span>
          <div>${Object.entries(PHOTO_COLORS).map(([k, hex]) => `<button class="pm-dot" style="background:${hex}" title="${esc(t("color." + k))}" aria-label="${esc(t("color." + k))}" ${m.busy || aiOff ? "disabled" : ""} onclick="photoDo('recolor','${k}')"></button>`).join("")}</div>
        </div>
        ${hasUndo ? `<button class="pm-act pm-undo" ${m.busy ? "disabled" : ""} onclick="photoUndo()">↩️ ${esc(t("ai.undo"))}</button>` : ""}
        <button class="link-btn" style="display:block;margin:8px auto" onclick="S._pm=null;openAiPlans()">📦 ${esc(t("ai.plansTitle"))}</button>
        <button class="btn" onclick="closePhotoMenu()">${esc(t("ai.done"))}</button>
      </div>
    </div>`;
}

function wizRemovePhoto(i) { S._wiz.photos.splice(i, 1); render(); }

/** The AI looks at the first photo and suggests the words; whatever it cannot do, the shop simply types or says. */
async function wizAnalyze(langBefore) {
  const w = S._wiz;
  const again = !!langBefore; // only the words change; the category and condition the shop chose stay
  w.step = "analyzing"; w.error = null; render();
  const { ok, data } = await api("POST", "/products/ai-draft", { photoId: w.photos[0].id, lang: w.lang });
  w.step = "form";
  if (ok) {
    w.aiAvailable = data.available;
    w.priceHint = data.priceHint;
    w.quota = data.quota || null;
    const d = data.draft;
    if (d) {
      w.name = d.name; w.alternatives = d.alternatives || []; w.description = d.description || ""; w.specs = d.specs || [];
      if (d.section && !again) w.section = d.section;
      if (data.productCategoryId && !w.categoryId) { w.categoryId = data.productCategoryId; if (S._pcat && S._pcat.tree.length) pcatPick("wizPickCategory", data.productCategoryId); }
      if (d.condition && !again) w.condition = d.condition;
    } else if (data.available) { w.error = t("wiz.aiMiss"); if (again) wizKeepLang(langBefore); }
  } else if (again) { wizKeepLang(langBefore); w.error = errMsg(data, t("wiz.aiMiss")); } // the words already there stay
  else { w.aiAvailable = false; w.error = errMsg(data, null); }
  render();
}

/** No AI needed: a plain sentence from what was chosen, for a shop that would rather not write. */
function wizAutoDescription() {
  const w = S._wiz;
  if (!w.name) { w.error = t("wiz.needName"); render(); return; }
  const parts = [t("wiz.autoLine", { name: w.name, cond: t("wiz.cond." + w.condition) })];
  w.specs.filter((x) => x.label && x.value).forEach((x) => parts.push(`${x.label}: ${x.value}.`));
  w.description = parts.join(" ");
  w.error = null;
  render();
}

function wizPickCategory(id) { S._wiz.categoryId = id; render(); }

async function wizPublish() {
  const w = S._wiz;
  const price = Number(String(w.price).replace(",", "."));
  if (!w.name.trim()) { w.error = t("wiz.needName"); return render(); }
  if (!w.categoryId) { w.error = t("wiz.needSection"); return render(); }
  if (!(price > 0)) { w.error = t("wiz.needPrice"); return render(); }
  const stock = w.auction ? 1 : parseInt(latinDigits(String(w.stock)), 10);
  if (!(stock >= 1)) { w.error = t("wiz.needStock"); return render(); }
  if (!(await shipGuard())) return;
  w.busy = true; w.error = null; render();
  const body = {
    name: w.name.trim(), description: w.description.trim() || undefined, priceCents: Math.round(price * 100), stock,
    productCategoryId: w.categoryId, condition: w.condition, images: w.photos.map((p) => p.url), ...(w.auction ? { auctionHours: w.auction } : {}),
    specs: w.specs.filter((x) => x.label.trim() && x.value.trim()).map((x) => ({ label: x.label.trim(), value: x.value.trim() })),
  };
  const { ok, data } = await api("POST", "/products", body);
  w.busy = false;
  if (ok) { w.step = "done"; w.createdId = data.id; w.moderation = data.moderation; w.moderationNote = data.moderationNote; S._catalog = null; }
  else w.error = errMsg(data, t("wiz.failed"));
  render();
}

/* ---------------- ratings and comments (everyone reads; only people who received the order write) ---------------- */

const starsText = (n) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));

/** The big average, the bars (how many gave 5, 4, ...) and the number of ratings. */
function reviewSummary(sum) {
  if (!sum || !sum.count) return `<p class="muted" style="margin:6px 0">${esc(t("rv.none"))}</p>`;
  return `
    <div class="rv-sum">
      <div class="rv-avg"><b>${sum.average.toFixed(1)}</b><span class="star">${starsText(sum.average)}</span><small>${esc(t("rv.count", { n: sum.count }))}</small></div>
      <div class="rv-bars">${[5, 4, 3, 2, 1].map((k) => `<div><span>${k}★</span><i><u style="width:${Math.round((sum.distribution[k] / sum.count) * 100)}%"></u></i><em>${sum.distribution[k]}</em></div>`).join("")}</div>
    </div>`;
}

function reviewList(items, shopField) {
  return (items || []).map((r) => `
    <div class="rv-item">
      <div class="rv-head"><span class="star">${starsText(r.stars)}</span><b>${esc(shopField ? r[shopField] : r.name)}</b>${r.verified ? `<small class="rv-ok">✓ ${esc(t("rv.verified"))}</small>` : ""}<small class="muted">${new Date(r.createdAt).toLocaleDateString(LANG, { day: "numeric", month: "short", year: "numeric" })}</small></div>
      ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}
    </div>`).join("");
}

/** The note and the button under a summary: write when allowed, otherwise say who may. */
function reviewAction(kind, id, data, title) {
  if (!S.token) return `<p class="muted rv-note">${esc(t("rv.needBuy"))}</p>`;
  if (!data.canReview) return `<p class="muted rv-note">${esc(t("rv.needBuy"))}</p>`;
  return `<button class="btn outline rv-write" onclick="openReview('${kind}','${id}','${esc(title).replace(/'/g, "&#39;")}',${data.mine ? data.mine.stars : 0},'${esc((data.mine && data.mine.comment) || "").replace(/'/g, "&#39;").replace(/\n/g, " ")}')">✍️ ${esc(data.mine ? t("rv.edit") : t("rv.write"))}</button>`;
}

/** The little window: choose the stars, write a few words, send. */
function openReview(kind, id, title, stars, comment) {
  S._rv = { kind, id, title, stars: stars || 0, comment: comment || "", busy: false, error: null };
  renderReviewModal();
}

function closeReview() { S._rv = null; renderReviewModal(); }

function renderReviewModal() {
  let box = document.getElementById("rv-modal");
  if (!S._rv) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement("div"); box.id = "rv-modal"; document.body.appendChild(box); }
  const r = S._rv;
  box.innerHTML = `
    <div class="rv-back" onclick="closeReview()"></div>
    <div class="rv-card">
      <h3>${esc(r.title)}</h3>
      <div class="rv-pick">${[1, 2, 3, 4, 5].map((n) => `<button class="${n <= r.stars ? "on" : ""}" onclick="S._rv.stars=${n};renderReviewModal()" aria-label="${n}">★</button>`).join("")}</div>
      <textarea rows="4" maxlength="1000" placeholder="${esc(t("rv.placeholder"))}" oninput="S._rv.comment=this.value">${esc(r.comment)}</textarea>
      ${r.error ? `<div class="error-banner">${esc(r.error)}</div>` : ""}
      <div class="rv-actions"><button class="btn outline" onclick="closeReview()">${esc(t("rv.cancel"))}</button><button class="btn" ${r.busy || !r.stars ? "disabled" : ""} onclick="submitReview()">${esc(t("rv.send"))}</button></div>
    </div>`;
  trDom(box);
}

async function submitReview() {
  const r = S._rv;
  r.busy = true; r.error = null; renderReviewModal();
  const path = { product: "/reviews/products/", shop: "/reviews/shops/", customer: "/reviews/customers/" }[r.kind] + r.id;
  const { ok, data } = await api("PUT", path, { stars: r.stars, comment: r.comment.trim() || undefined });
  if (!ok) { r.busy = false; r.error = errMsg(data, t("rv.failed")); return renderReviewModal(); }
  S._rv = null;
  renderReviewModal();
  toast(t("rv.thanks"));
  // the pages that show reviews or "rate me" buttons load again
  S._productDetail = null; S._merchantDetail = null; S._orderDetail = null; S._orders = null; S._mOrders = null;
  render();
}

/** The product page's pictures: the big one and a row of small ones to pick from. */
function storeGallery(prod, idx) {
  const imgs = prod.images && prod.images.length ? prod.images : [];
  if (!imgs.length) return `<div class="pd-pic">${storePic(prod)}</div>`;
  const cur = Math.min(idx, imgs.length - 1);
  return `
    <div class="pd-pic">
      <div class="pd-main"><div class="store-pic"><img src="${esc(imgs[cur])}" alt="${esc(prod.name)}" /></div></div>
      ${imgs.length > 1 ? `<div class="pd-thumbs">${imgs.map((u, i) => `<button class="${i === cur ? "on" : ""}" onclick="storePickImage(${i})"><img src="${esc(u)}" alt="" /></button>`).join("")}</div>` : ""}
    </div>`;
}

function storePickImage(i) {
  S._productDetail.imgIdx = i;
  render();
}

function storeCount(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k+" : String(n); }

function storePrice(p) {
  if (p.auction) return `<div class="store-price"><b>${fmt(p.auction.currentBidCents)}</b></div><div class="store-off">🔨 ${esc(t("auc.badge"))} · ${esc(t("auc.bids", { n: p.auction.bidCount }))}</div>`;
  return p.memberDiscountEnabled
    ? `<div class="store-price sale"><b>${priceText(p, true)}</b><s>${priceText(p, false)}</s></div><div class="store-off">${esc(t("store.offLabel", { n: storeOff(p) }))}</div>`
    : `<div class="store-price"><b>${priceText(p, false)}</b></div>`;
}

function storeCard(p) {
  const added = S._store && S._store.justAdded === p.id;
  return `
    <div class="store-card" onclick="go('productDetail',{productId:'${p.id}'})">
      <div class="store-card-img">
        ${storePic(p)}
        ${p.images && p.images[1] ? `<img class="store-alt" src="${esc(p.images[1])}" alt="" loading="lazy" />` : ""}
        ${p.soldCount >= 8000 ? `<span class="store-tag hot">${esc(t("store.best"))}</span>` : ""}
        ${p.auction ? `<span class="store-tag hot">🔨 ${esc(t("auc.badge"))}</span>` : `<button class="store-bag ${added ? "done" : ""}" onclick="storeAdd('${p.id}', event)" aria-label="${esc(t("store.add"))}">${added ? "✓" : ICON.bag}</button>`}
      </div>
      <div class="store-card-body">
        <div class="store-name">${esc(p.name)}</div>
        ${storePrice(p)}
        ${p.section ? `<div class="store-hash">${esc(storeSecName(p.section))}</div>` : ""}
        <div class="store-meta">${p.ratingCount ? `<span class="star">★ ${p.rating.toFixed(1)}</span>` : ""}${p.soldCount ? `<span>${esc(t("store.soldShort", { n: storeCount(p.soldCount) }))}</span>` : ""}</div>
      </div>
    </div>`;
}

function storeSection(title, items, kind) {
  if (!items || !items.length) return "";
  return `
    <section class="store-sec store-sec-${esc(kind)}">
      <div class="store-sec-head"><h2>${esc(title)}</h2><button onclick="storeSeeAll('${kind}')">${esc(t("store.seeAll"))} ›</button></div>
      <div class="store-grid">${items.slice(0, 10).map(storeCard).join("")}</div>
    </section>`;
}

function screenMarketplace() {
  if (!S._market) { S._market = { loading: true, settings: {}, listings: [] }; loadMarketplace(); }
  const m = S._market;
  if (m.loading) return `<h1 class="screen-title">سوق المنتجات</h1>${spinner()}`;
  const mine = m.mine || [];
  const quota = m.quota || { used: 0, freeLimit: 0, remaining: 0, paid: false };
  const products = m.listings || [];
  const statusText = { PENDING_REVIEW: 'بانتظار مراجعة الإدارة', ACTIVE: 'منشور', SOLD: 'مُباع', HIDDEN: 'مخفي', REJECTED: 'مرفوض بعد مراجعة الذكاء الاصطناعي' };
  return `<div class="mkt">${backRow()}<h1 class="screen-title">سوق المنتجات</h1>
    <p class="muted">بيع وشراء المنتجات بين مستخدمي دليلكم. الإعلانات تظهر بعد مراجعتها.</p>
    <div class="mkt-search"><input id="mp-search" type="search" placeholder="ابحث عن منتج" value="${esc(m.q || '')}" onkeydown="if(event.key==='Enter')searchMarketplace()"><button class="btn" onclick="searchMarketplace()">بحث</button></div>
    ${S.token && !m.store ? `<div class="card"><h3>افتح متجرك الخاص</h3><p class="muted">بعد إنشاء متجرك تستطيع إضافة المنتجات ومشاركة صفحة متجرك مع الناس.</p><input id="mp-store-name" maxlength="70" placeholder="اسم المتجر"><textarea id="mp-store-description" maxlength="500" placeholder="وصف المتجر (اختياري)"></textarea><button class="btn" onclick="saveMyMarketplaceStore()">إنشاء المتجر</button><p id="mp-store-msg" class="muted"></p></div>` : ''}
    ${S.token && m.store ? `<div class="card"><h3>متجري: ${esc(m.store.name)}</h3><p>${esc(m.store.description || '')}</p><button class="btn outline" onclick="go('marketplaceStore',{storeId:'${esc(m.store.id)}'})">عرض متجري للناس</button></div><div class="card"><h3>منتج جديد بمتجري</h3><p class="muted">المجاني المتبقي هذا الشهر: ${quota.remaining} من ${quota.freeLimit}${quota.paid ? ' · لديك باقة فعالة' : ''}</p>
      ${quota.remaining <= 0 && !quota.paid ? `<p>استهلكت إعلاناتك المجانية. اختر باقة للمتابعة:</p>${(m.plans || []).map(p => `<button class="btn outline" onclick="buyMarketplacePlan('${esc(p.id)}')">${esc(p.name)} · ${p.priceCredits == null ? 'السعر غير محدد' : esc(usd(p.priceCredits))}</button>`).join('')}` : ''}
      <input id="mp-title" maxlength="80" placeholder="اسم المنتج"><textarea id="mp-description" maxlength="1000" placeholder="وصف مختصر"></textarea>
      <input id="mp-price" type="number" min="0.01" step="0.01" placeholder="السعر"><select id="mp-condition"><option value="USED">مستعمل</option>${m.settings.allowNewProducts || quota.paid ? '<option value="NEW">جديد</option>' : ''}</select>
      <input id="mp-category" maxlength="60" placeholder="التصنيف (اختياري)"><input id="mp-phone" maxlength="30" placeholder="رقم للتواصل (اختياري)"><label>صورة المنتج (اختياري) <input id="mp-photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <button class="btn" onclick="createMarketplaceListing()">إضافة المنتج</button><p id="mp-form-msg" class="muted"></p></div>
      <div class="card"><h3>إعلاناتي</h3>${mine.length ? mine.map(x => `<p><b>${esc(x.title)}</b> · ${esc(statusText[x.status] || x.status)}${x.reviewNote ? `<br><small class="muted">السبب: ${esc(x.reviewNote)}</small>` : ''} ${x.status === 'ACTIVE' ? `<button class="small" onclick="setMarketplaceStatus('${esc(x.id)}','SOLD')">تم البيع</button>` : ''}</p>`).join('') : '<p class="muted">لا توجد لديك إعلانات بعد</p>'}</div>` : !S.token ? `<div class="card mkt-guest"><span>سجّل دخولك لتضيف إعلانك.</span><button class="btn" onclick="go('login')">تسجيل الدخول</button></div>` : ''}
    <h2>متاجر المستخدمين</h2>${products.length ? products.map(x => `<article class="card">${x.imageUrl ? `<img src="${esc(x.imageUrl)}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:12px">` : ''}<h3>${esc(x.title)}</h3><p>${esc(x.description || '')}</p><b>${fmt(x.priceCents, x.currency)}</b><p class="muted">${x.condition === 'USED' ? 'مستعمل' : 'جديد'} · <button class="link-btn" onclick="go('marketplaceStore',{storeId:'${esc(x.storeId)}'})">متجر ${esc(x.sellerName || '')}</button>${x.contactPhone ? ` · للتواصل: ${esc(x.contactPhone)}` : ''}</p></article>`).join('') : '<div class="empty-state">لا توجد منتجات منشورة حاليًا</div>'}</div>`;
}

async function loadMarketplace(q) {
  const s = await api('GET', '/marketplace/settings');
  const l = await api('GET', '/marketplace/listings' + (q ? '?q=' + encodeURIComponent(q) : ''));
  let own = { data: {} };
  if (S.token) own = await api('GET', '/marketplace/mine');
  S._market = { loading: false, settings: s.ok ? s.data : {}, listings: l.ok ? l.data.listings : [], q: q || '', mine: own.data.listings || [], store: own.data.store || null, quota: own.data.quota, plans: own.data.plans || [] };
  render();
}

async function saveMyMarketplaceStore() {
  const msg = document.getElementById('mp-store-msg');
  const name = document.getElementById('mp-store-name').value.trim();
  if (name.length < 2) { msg.textContent = 'اكتب اسمًا للمتجر (حرفين على الأقل).'; return; }
  const { ok, data } = await api('PUT', '/marketplace/my-store', { name, description: document.getElementById('mp-store-description').value.trim() || undefined });
  if (!ok) { msg.textContent = errMsg(data, 'تعذّر إنشاء المتجر'); return; }
  await loadMarketplace(S._market?.q || '');
}

function screenMarketplaceStore() {
  if (!S._marketStore) { S._marketStore = { loading: true }; loadMarketplaceStore(S.params.storeId); }
  const d = S._marketStore;
  if (d.loading) return spinner();
  if (!d.store) return `${backRow()}<div class="empty-state">المتجر غير موجود</div>`;
  return `<div class="mkt">${backRow()}<h1 class="screen-title">${esc(d.store.name)}</h1><p class="muted">${esc(d.store.description || '')}</p>${d.listings.length ? d.listings.map(x => `<article class="card">${x.imageUrl ? `<img src="${esc(x.imageUrl)}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:12px">` : ''}<h3>${esc(x.title)}</h3><p>${esc(x.description || '')}</p><b>${fmt(x.priceCents, x.currency)}</b><p class="muted">${x.condition === 'USED' ? 'مستعمل' : 'جديد'}${x.contactPhone ? ` · للتواصل: ${esc(x.contactPhone)}` : ''}</p></article>`).join('') : '<div class="empty-state">لا توجد منتجات منشورة في المتجر بعد</div>'}</div>`;
}

async function loadMarketplaceStore(id) {
  const { ok, data } = await api('GET', '/marketplace/stores/' + encodeURIComponent(id));
  S._marketStore = { loading: false, store: ok ? data.store : null, listings: ok ? data.listings : [] };
  render();
}

function searchMarketplace() { loadMarketplace(document.getElementById('mp-search')?.value || ''); }

async function createMarketplaceListing() {
  const msg = document.getElementById('mp-form-msg');
  const title = document.getElementById('mp-title').value.trim();
  const price = Number(latinDigits(document.getElementById('mp-price').value));
  if (title.length < 2 || !(price > 0)) { msg.textContent = 'اكتب اسم المنتج وسعرًا صحيحًا.'; return; }
  let imageUrl;
  const file = document.getElementById('mp-photo').files?.[0];
  if (file) {
    const headers = { 'Content-Type': file.type, 'Authorization': 'Bearer ' + S.token };
    const upload = await fetch('/marketplace/photos', { method: 'POST', headers, body: file });
    const photo = await upload.json().catch(() => ({}));
    if (!upload.ok) { msg.textContent = 'تعذّر رفع الصورة.'; return; }
    imageUrl = photo.url;
  }
  const { ok, data } = await api('POST', '/marketplace/listings', { title, description: document.getElementById('mp-description').value.trim(), priceCents: Math.round(price * 100), currency: S.currency || 'EUR', condition: document.getElementById('mp-condition').value, category: document.getElementById('mp-category').value.trim() || undefined, contactPhone: document.getElementById('mp-phone').value.trim() || undefined, imageUrl });
  if (!ok) { msg.textContent = errMsg(data, 'تعذّر إرسال الإعلان'); return; }
  await loadMarketplace(S._market?.q || '');
  toast('وصل إعلانك للإدارة للمراجعة');
}

async function setMarketplaceStatus(id, status) {
  const { ok, data } = await api('PATCH', '/marketplace/listings/' + id, { status });
  if (!ok) return toast(errMsg(data, 'تعذّر تحديث الإعلان'));
  loadMarketplace(S._market?.q || '');
}

async function buyMarketplacePlan(planId) {
  if (await isPaidPlan(planId)) return openPlanPay(planId);
  const { ok, data } = await api('POST', '/marketplace/subscribe', { planId });
  if (!ok) return toast(errMsg(data, 'تعذّر شراء الباقة'));
  loadMarketplace(S._market?.q || '');
}

function screenStore() {
  const st = storeState();
  const home = st.home;
  const sections = home ? home.sections : [];
  const filtering = !!(st.q || st.section || st.deals || st.auctions || st.byPhoto || storeAdvOn(st));
  const activeSection = sections.find((x) => x.id === st.section);
  let body;
  if (st.loading) body = spinner();
  else if (filtering) {
    const title = st.byPhoto ? t("photo.resultsFor", { name: st.byPhoto.title || "" }) : st.q ? `${t("store.resultsFor")} «${st.q}»` : st.mName ? `${t("store.resultsFor")} «${st.mName}»` : st.auctions ? t("auc.filter") : st.deals ? t("store.deals") : storeSecName(activeSection) || t("store.best");
    body = `
      ${st.byPhoto ? `<div class="photo-seen">${st.byPhoto.preview ? `<img src="${esc(st.byPhoto.preview)}" alt="">` : ""}<span>${esc(t("photo.seen"))}: <b>${esc(st.byPhoto.title || "")}</b></span></div>` : ""}
      <div class="store-bar"><h2>${esc(title)} <small>${st.total ? st.total : ""}</small></h2>
        ${st.byPhoto ? "" : `<select class="store-sort" onchange="storeSetSort(this.value)">
          ${[["popular", "الأكثر مبيعًا"], ["new", "الأحدث"], ["rating", "الأعلى تقييمًا"], ["price_asc", "السعر: من الأقل"], ["price_desc", "السعر: من الأعلى"], ...(st.auctions ? [["ending", t("auc.sortEnding")]] : [])].map(([v, l]) => `<option value="${v}" ${st.sort === v ? "selected" : ""}>${esc(l)}</option>`).join("")}
        </select>`}</div>
      ${st.busy && !st.items.length ? spinner() : st.items.length
        ? `<div class="store-grid">${st.items.map(storeCard).join("")}</div>
           ${st.items.length < st.total ? `<div class="store-more"><button class="btn outline" ${st.busy ? "disabled" : ""} onclick="loadStoreList(true)">${esc(t("store.more"))}</button></div>` : ""}`
        : `<div class="empty">${esc(t("store.noResults"))}</div>`}`;
  } else {
    body = `
      <div class="store-hero">
        <div class="store-picks">${storeSlotsHtml(home, 0, 3)}</div>
        ${storeSlider(st, home)}
        <div class="store-picks">${storeSlotsHtml(home, 3, 6)}</div>
      </div>
      <div class="store-slotstrip">${storeSlotsHtml(home, 0, 6)}</div>
      <nav class="home-bento" aria-label="${esc(t("tab.store"))}">
        <button class="bento-wide" onclick="navTab('deals')"><span>🏷️</span><b>${esc(t("tab.deals"))}</b><small>${esc(t("home.bentoDeals"))}</small></button>
        <button onclick="navTab('discover')"><span>🗺️</span><b>${esc(t("tab.map"))}</b><small>${esc(t("home.bentoMap"))}</small></button>
        <button onclick="openMyCard()"><span>💳</span><b>${esc(t("deals.myCard"))}</b><small>${esc(t("home.bentoCard"))}</small></button>
        <button class="bento-wide bento-owner" onclick="go('register',{intent:'MERCHANT'})"><span>🏪</span><b>${esc(t("reg.bizTitle"))}</b><small>${esc(t("reg.owner.free"))}</small></button>
      </nav>
      ${sections.length ? `<div class="store-circles">${sections.map((x) => `
        <button onclick="storePickSection('${x.id}')"><span><img src="${esc(x.image)}" alt="" loading="lazy"></span><em>${esc(storeSecName(x))}</em></button>`).join("")}</div>` : ""}
      ${storeSection(t("store.best"), home.bestSellers, "best")}
      ${storeSection(t("store.deals"), home.deals, "deals")}
      ${storeSection(t("store.newest"), home.newest, "new")}
      ${!home.bestSellers.length && !home.newest.length ? `<div class="store-empty"><span class="store-empty-ico">${ICON.bag}</span><b>${esc(t("store.emptyT"))}</b><small>${esc(t("store.emptyS"))}</small>${S.role !== "MERCHANT" ? `<button class="btn" onclick="${S.token ? "go('merchantRegister',{mode:'store'})" : "go('login')"}">${esc(t("profile.openOnlineStore"))}</button>` : ""}<button class="btn outline" onclick="navTab('discover')">${esc(t("home.bentoMap"))}</button></div>` : ""}
      <div class="store-sell-group">${!filtering ? `<section class="store-seller-cta"><div><b>🔨 ${esc(t("auc.sellCta"))}</b><small>${esc(t("auc.sellCtaSub"))}</small></div><button onclick="startAuctionSale()">${esc(t("auc.sellCtaBtn"))}</button></section>` : ""}${S.token && S.role === "CUSTOMER" ? `<section class="store-seller-cta"><div><b>🛍️ ${esc(t("merchant.storeFrontCta"))}</b><small>${esc(t("merchant.storeFrontSub"))}</small></div><button onclick="go('merchantRegister',{mode:'store'})">${esc(t("profile.openOnlineStore"))}</button></section>` : ""}</div>
      ${followUsHtml(false)}
      ${legalLinksHtml()}`;
  }
  return `
    <div class="store store-page">
      <div class="store-head">
        ${S.screen === "store" || filtering ? `<button class="store-icon-btn" onclick="storeBack()" aria-label="back">›</button>` : ""}
        <b class="store-brand">${esc(t("tab.store"))}</b>
        <form class="store-search" onsubmit="storeSearch(event)">
          <input id="store-q" type="search" value="${esc(st.q)}" placeholder="${esc(t("store.searchPlaceholder"))}" />
          <button type="submit" aria-label="search">${ICON.search}</button>
        </form>
        <button class="store-icon-btn store-cart" onclick="storeToCart()" aria-label="cart">${ICON.bag}${st.cartCount ? `<span class="store-badge">${st.cartCount}</span>` : ""}</button>
      </div>
      <div class="store-tabs">
        <button class="${!st.section && !st.deals && !st.auctions ? "on" : ""}" onclick="storePickSection('')">${esc(t("store.all"))}</button>
        <button class="${st.auctions ? "on" : ""}" onclick="storePickAuctions()">🔨 ${esc(t("auc.filter"))}</button>
        ${sections.map((x) => `<button class="${st.section === x.id ? "on" : ""}" onclick="storePickSection('${x.id}')">${esc(storeSecName(x))}</button>`).join("")}
      </div>
      ${storeTools(st)}
      ${errorBanner()}
      ${body}
    </div>`;
}

function plainSoldBy(text) { return String(text).replace(/[:：]\s*$/, ""); }
function screenProductDetail() {
  if (!S._productDetail || S._productDetail.id !== S.params.productId) {
    S._productDetail = { id: S.params.productId, loading: true, qty: 1 };
    loadProductDetail(S.params.productId);
  }
  const p = S._productDetail;
  if (p.loading) return `<div class="store">${backRow()}${spinner()}</div>`;
  if (!p.product) return `<div class="store">${backRow()}<div class="empty-state"><div>هذا المنتج غير متوفر</div><p class="muted">${esc(t("product.notFoundHint"))}</p><button class="btn" style="width:auto" onclick="openStore()">${esc(t("cart.browse"))}</button></div></div>`;
  const prod = p.product;
  const available = prod.stock > 0;
  const off = storeOff(prod);
  return `
    <div class="store pd-page">
      <div class="pd-crumbs"><button onclick="back()">‹ ${esc(t("tab.store"))}</button>${prod.section ? ` / <span>${esc(storeSecName(prod.section))}</span>` : ""}<button class="pd-share" onclick="shareProduct()">📤 ${esc(t("place.share"))}</button></div>
      <div class="pd">
        ${storeGallery(prod, p.imgIdx || 0)}
        <div class="pd-info">
          <h1 class="pd-title">${esc(prod.name)}</h1>
          <div class="pd-rate">
            ${prod.ratingCount ? `<span class="star">${"★".repeat(Math.round(prod.rating))}${"☆".repeat(5 - Math.round(prod.rating))}</span> <b>${prod.rating.toFixed(1)}</b> <span>${esc(t("store.ratings", { n: prod.ratingCount }))}</span>` : ""}
            ${prod.soldCount ? `<span class="dot">·</span><span>${esc(t("store.soldShort", { n: storeCount(prod.soldCount) }))}</span>` : ""}
          </div>
          ${prod.auction ? auctionHeadHtml(prod, p) : ""}
          <div class="pd-price-box" ${prod.auction ? `style="display:none"` : ""}>
            ${prod.memberDiscountEnabled
              ? `<b class="sale">${priceText(prod, true)}</b><s>${priceText(prod, false)}</s><span class="store-tag off inline">-${off}%</span>
                 <div class="pd-member">⭐ ${esc(t("store.memberPrice"))}</div>`
              : `<b>${priceText(prod, false)}</b>`}
          </div>
          <button class="pd-seller" onclick="go('merchantDetail',{merchantId:'${prod.merchant.id}'})">
            ${avatarHtml(prod.merchant.avatarUrl, prod.merchant.name, "big")}
            <span class="pd-seller-text"><small>${esc(plainSoldBy(t("store.soldBy")))}</small><b>${esc(prod.merchant.name)}</b></span>
            <span class="pd-seller-go">${esc(t("store.visitShop"))}</span>
          </button>
          ${prod.description ? `<p class="pd-desc">${esc(prod.description)}</p>` : ""}
          ${(prod.specs && prod.specs.length) || prod.condition ? `<div class="pd-specs">
            ${prod.condition ? `<div><span>${esc(t("wiz.condition"))}</span><b>${esc(t("wiz.cond." + prod.condition))}</b></div>` : ""}
            ${(prod.specs || []).map((x) => `<div><span>${esc(x.label)}</span><b>${esc(x.value)}</b></div>`).join("")}
          </div>` : ""}
          <div class="pd-rows" ${prod.auction ? `style="display:none"` : ""}>
            <div><span>${esc(t("store.availability"))}</span>${available ? `<b class="${prod.stock <= 5 ? "low" : "ok"}">✓ ${esc(t("store.stockCount", { n: prod.stock }))}</b>` : `<b class="low">${esc(t("store.unavailable"))}</b>`}</div>
          </div>
          ${(prod.shipping || []).length ? `<div class="pd-ship"><b>🚚 ${esc(t("ship.methods"))}</b>${prod.shipping.map((m) => `<div><span>${esc(m.name)}</span><span>${m.costCents ? fmt(m.costCents) : esc(t("ship.free"))}</span></div>`).join("")}</div>` : ""}
          ${prod.auction ? auctionBodyHtml(prod, p) : ""}
          ${available && !prod.auction ? `
            <div class="stepper qty-stepper"><button aria-label="${esc(t("qty.less"))}" onclick="changeProductQty(-1)">−</button><span aria-live="polite">${p.qty}</span><button aria-label="${esc(t("qty.more"))}" onclick="changeProductQty(1)">+</button></div>
            <div class="pd-actions">
              <button class="btn" ${p.adding ? "disabled" : ""} onclick="addProductToCart(false)">${ICON.bag} ${esc(t("store.add"))}</button>
              <button class="btn outline" ${p.adding ? "disabled" : ""} onclick="addProductToCart(true)">${esc(t("store.buyNow"))}</button>
            </div>
            ${p.added ? `<div class="success-banner">${esc(t("store.addedToCart"))} ✓ <button class="link-btn" style="padding:0" onclick="storeToCart()">${esc(t("store.goToCart"))}</button></div>` : ""}` : ""}
          ${errorBanner()}
        </div>
      </div>
      <section class="store-sec rv-sec">
        <div class="store-sec-head"><h2>${esc(t("rv.title"))}</h2></div>
        ${p.reviews ? `${reviewSummary(p.reviews.summary)}
          ${reviewAction("product", prod.id, p.reviews, prod.name)}
          <div class="rv-list">${reviewList(p.reviews.items)}</div>
          ${p.reviews.items.length < p.reviews.summary.count ? `<button class="btn outline" style="width:auto;margin:10px auto 0;display:block" onclick="moreProductReviews()">${esc(t("store.more"))}</button>` : ""}` : ""}
      </section>
      ${prod.related && prod.related.length ? `<section class="store-sec"><div class="store-sec-head"><h2>${esc(t("store.related"))}</h2></div><div class="store-grid">${prod.related.map(storeCard).join("")}</div></section>` : ""}
    </div>`;
}

async function loadProductDetail(id) {
  const [{ ok, data }, rv] = await Promise.all([api("GET", "/store/products/" + id), api("GET", "/reviews/products/" + id + "?limit=10")]);
  S._productDetail = { id, loading: false, product: ok ? data : null, qty: 1, reviews: rv.ok ? rv.data : null };
  // the address bar gains the shop, so the copied link is the full ?merchant=&product= form (phase 3)
  if (ok && data.merchant && S.screen === "productDetail" && S.params.productId === id && S.params.merchantId !== data.merchant.id) {
    S.params.merchantId = data.merchant.id;
    dlkSyncUrl("replace");
  }
  if (ok && data.auction) { const au = await api("GET", "/auctions/" + id); if (au.ok) S._productDetail.auc = au.data; }
  render();
}

/* ---------------- online auctions on the store ---------------- */

/** Anyone can sell something of their own by auction: a personal seller profile is opened for the account the first time, then the add-product steps start with the auction chosen. */
async function startAuctionSale() {
  if (!S.token) return go("login");
  if (S.role !== "MERCHANT") {
    const { ok, data } = await api("POST", "/merchant/personal-seller");
    if (!ok) return toast(errMsg(data, t("auc.failed")));
    S.role = "MERCHANT"; localStorage.setItem("dlk_role", "MERCHANT");
    S._shopStatus = null; S._catalog = null; S._mstat = null; S._onboarding = null;
  }
  openProductWizard();
  S._wiz.auction = 72;
  render();
}

/** "2 days 3 hours" / "5 hours 10 minutes" / "3 minutes 20 seconds" until [endsAt]. */
function auctionTimeLeft(endsAt) {
  const s = Math.max(0, Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return t("auc.left.d", { d, h });
  if (h) return t("auc.left.h", { h, m });
  return t("auc.left.m", { m, s: s % 60 });
}

function auctionHeadHtml(prod, p) {
  const a = p.auc || prod.auction;
  return `<div class="pd-price-box auc-box"><small>🔨 ${esc(t(a.bidCount ? "auc.current" : "auc.startsAt"))}</small><b>${fmt(a.currentBidCents)}</b><span class="muted">${esc(t("auc.bids", { n: a.bidCount }))}</span></div>`;
}

function auctionBodyHtml(prod, p) {
  const a = p.auc || prod.auction;
  const open = a.status === "OPEN" && new Date(a.endsAt) > new Date();
  const bids = (p.auc && p.auc.bids) || [];
  const list = bids.length ? `<div class="auc-bids"><b>${esc(t("auc.history"))}</b>${bids.map((b) => `<div class="${b.mine ? "mine" : ""}"><span>${fmt(b.amountCents)}</span><span>${new Date(b.at).toLocaleString(LANG, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${b.mine ? " · " + esc(t("auc.you")) : ""}</span></div>`).join("")}</div>` : "";
  if (open) {
    return `<div class="auc-panel">
      <div class="auc-time">⏳ ${esc(t("auc.endsIn"))} <b id="auc-left" data-end="${esc(a.endsAt)}">${esc(auctionTimeLeft(a.endsAt))}</b></div>
      ${a.youLead ? `<div class="success-banner">✓ ${esc(t("auc.youLead"))}</div>` : ""}
      ${S.token
        ? `<div class="field"><label>${esc(t("auc.yourBid"))} · ${esc(t("auc.min", { amount: fmt(a.minNextBidCents) }))}</label>
            <input id="auc-amount" type="number" inputmode="decimal" min="0" step="0.01" value="${(a.minNextBidCents / 100).toFixed(2)}"></div>
            <button class="btn" ${p.bidding ? "disabled" : ""} onclick="placeAuctionBid()">🔨 ${esc(t("auc.bidBtn"))}</button>`
        : `<button class="btn" onclick="go('login')">${esc(t("auc.signIn"))}</button>`}
      <p class="muted" style="font-size:12px">${esc(t("auc.rule"))}</p>
      ${list}
      ${errorBanner()}</div>`;
  }
  if (a.youWon && a.status === "WON") return auctionCheckoutHtml(prod, p, a) + list;
  if (a.youWon && a.status === "PAID") return `<div class="auc-panel"><div class="success-banner">✓ ${esc(t("auc.paid"))}</div>${list}</div>`;
  return `<div class="auc-panel"><div class="info-banner">${esc(t(a.bidCount ? "auc.endedSold" : "auc.endedNoBids"))}</div>${list}</div>`;
}

function auctionCheckoutHtml(prod, p, a) {
  const ship = prod.shipping || [];
  if (ship.length === 1 && !p.ship) p.ship = ship[0].id;
  const pay = (p.auc && p.auc.paymentMethods) || ["COD"];
  const picked = p.pay || "COD";
  return `<div class="auc-panel">
    <div class="success-banner">🎉 ${esc(t("auc.won"))}</div>
    <p class="muted">${esc(t("auc.wonSub", { date: new Date(a.claimDeadline).toLocaleDateString(LANG, { day: "numeric", month: "long" }) }))}</p>
    ${ship.length ? `<div class="card"><div class="section-title" style="margin-top:0">🚚 ${esc(t("auc.shipping"))}</div>${ship.map((m) => `<label class="ship-opt ${p.ship === m.id ? "on" : ""}"><input type="radio" name="auc-ship" ${p.ship === m.id ? "checked" : ""} onchange="aucPick('ship','${m.id}')"><span>${esc(m.name)}</span><b>${m.costCents ? fmt(m.costCents) : esc(t("ship.free"))}</b></label>`).join("")}</div>` : ""}
    <div class="card"><div class="section-title" style="margin-top:0">💳 ${esc(t("auc.payment"))}</div>${pay.map((m) => `<label class="ship-opt ${picked === m ? "on" : ""}"><input type="radio" name="auc-pay" ${picked === m ? "checked" : ""} onchange="aucPick('pay','${m}')"><span>${esc(payLabel(m))}</span></label>`).join("")}</div>
    ${addressFormHtml()}
    <button class="btn" ${p.buying ? "disabled" : ""} onclick="completeAuctionPurchase()">${esc(t("auc.buy", { amount: fmt(a.currentBidCents) }))}</button>
    ${errorBanner()}</div>`;
}

function aucPick(kind, v) { S._productDetail[kind] = v; render(); }

async function placeAuctionBid() {
  const p = S._productDetail;
  const cents = Math.round(parseFloat(latinDigits(String(qs("auc-amount").value).replace(",", "."))) * 100);
  if (!(cents > 0)) return;
  if (!confirm(t("auc.confirmBid", { amount: fmt(cents) }))) return;
  p.bidding = true; S.error = null; render();
  const { ok, data } = await api("POST", `/auctions/${p.id}/bids`, { amountCents: cents });
  if (ok) toast(t("auc.placed")); else S.error = errMsg(data, t("auc.failed"));
  await loadProductDetail(p.id);
}

async function completeAuctionPurchase() {
  const p = S._productDetail;
  const ship = p.product.shipping || [];
  const addr = addrGet();
  if (ship.length && !p.ship) { S.error = t("ship.pickAll"); return render(); }
  if (addr.text.trim().length < 5 || addr.phone.trim().length < 6) { S.error = t("addr.need"); return render(); }
  p.buying = true; S.error = null; render();
  const { ok, data } = await api("POST", `/auctions/${p.id}/checkout`, { shippingId: p.ship || undefined, paymentMethod: p.pay || "COD", address: addr.text.trim(), phone: addr.phone.trim() });
  p.buying = false;
  if (ok) { S._orders = null; S._productDetail = null; S.homeTab = "orders"; reset("home"); return; }
  S.error = errMsg(data, t("auc.failed"));
  render();
}

// the countdown ticks every second; every ten seconds the bids are looked at again, and when the time is up the page asks the server for the result
let AUC_TICK = 0;
setInterval(() => {
  const el = document.getElementById("auc-left");
  const p = S._productDetail;
  if (!el || !p || !p.auc) return;
  if (new Date(el.dataset.end).getTime() <= Date.now()) { if (!p.refreshing) { p.refreshing = true; loadProductDetail(p.id); } return; }
  el.textContent = auctionTimeLeft(el.dataset.end);
  if (++AUC_TICK % 10 === 0) {
    api("GET", "/auctions/" + p.id).then(({ ok, data }) => {
      if (ok && S._productDetail === p && (data.bidCount !== p.auc.bidCount || data.endsAt !== p.auc.endsAt || data.status !== p.auc.status)) { p.auc = data; render(); }
    });
  }
}, 1000);

async function moreProductReviews() {
  const p = S._productDetail;
  const { ok, data } = await api("GET", `/reviews/products/${p.id}?limit=10&offset=${p.reviews.items.length}`);
  if (ok) { p.reviews.items = p.reviews.items.concat(data.items); render(); }
}

function changeProductQty(delta) {
  const p = S._productDetail;
  const next = p.qty + delta;
  if (next >= 1 && next <= p.product.stock) { p.qty = next; render(); }
}

async function addProductToCart(thenCart) {
  if (!S.token) { setAfterLogin("productDetail", { productId: S.params.productId }); return go("login"); }
  const p = S._productDetail;
  p.adding = true; render();
  const { ok, data } = await addToCart(p.id, p.qty);
  p.adding = false;
  if (ok) { p.added = true; S._cart = null; S.error = null; if (S._store) S._store.cartCount += p.qty; if (thenCart) return storeToCart(); }
  else { S.error = errMsg(data, "تعذّرت إضافة المنتج إلى السلة"); }
  render();
}

/* ================= ORDER DETAIL ================= */

/** The receiver's answer for a delivered order: accept or reject, or accepted by itself after 10 days. The shop sees the state only. */
function receiptHtml(ord) {
  if (ord.status !== "DELIVERED" || !ord.receiptStatus) return "";
  if (ord.customer) { // the shop's view
    const key = ord.receiptStatus === "ACCEPTED" && ord.receiptAuto ? "ACCEPTED_AUTO" : ord.receiptStatus;
    return `<div class="card"><div class="section-title">${esc(t("rcpt.title"))}</div><p>${esc(t("rcpt.shop." + key))}</p>${ord.receiptNote ? `<p class="muted">${esc(t("rcpt.reason", { note: ord.receiptNote }))}</p>` : ""}</div>`;
  }
  if (ord.receiptStatus === "PENDING") {
    const due = new Date(new Date(ord.deliveredAt).getTime() + 10 * 86400000).toLocaleDateString();
    return `<div class="card"><div class="section-title">${esc(t("rcpt.title"))}</div><p class="muted">${esc(t("rcpt.pending", { date: due }))}</p>
      <div class="btn-row"><button class="btn" onclick="receiptAnswer('${ord.id}','ACCEPT',this)">${esc(t("rcpt.accept"))}</button><button class="btn outline" onclick="receiptAnswer('${ord.id}','REJECT',this)">${esc(t("rcpt.reject"))}</button></div></div>`;
  }
  const text = ord.receiptStatus === "ACCEPTED" ? (ord.receiptAuto ? t("rcpt.acceptedAuto") : t("rcpt.accepted")) : t("rcpt.rejected");
  return `<div class="card"><div class="section-title">${esc(t("rcpt.title"))}</div><p>${esc(text)}</p>${ord.receiptNote ? `<p class="muted">${esc(t("rcpt.reason", { note: ord.receiptNote }))}</p>` : ""}</div>`;
}
async function receiptAnswer(orderId, decision, btn) {
  let note;
  if (decision === "REJECT") { note = await uiPrompt(t("rcpt.reasonPrompt"), ""); if (note === null || note.trim().length < 3) return; note = note.trim(); }
  await uiBusy(btn, async () => {
    const res = await api("POST", `/orders/${orderId}/receipt`, { decision, note });
    if (!res.ok) return toast((res.data && res.data.error && res.data.error.message) || t("staff.error"));
    toast(t("rcpt.thanks")); S._orderDetail = null; S._orders = null; render();
  });
}

function screenOrderDetail() {
  if (!S._orderDetail || S._orderDetail.id !== S.params.orderId) {
    S._orderDetail = { id: S.params.orderId, loading: true };
    loadOrderDetail(S.params.orderId);
  }
  const o = S._orderDetail;
  if (o.loading) return backRow() + spinner();
  if (!o.order) return backRow() + `<div class="error-banner">الطلب غير موجود</div>`;
  const ord = o.order;
  const canCancel = (ORDER_TRANSITIONS[ord.status] || []).includes("CANCELLED");
  return `
    ${backRow()}
    <div class="title-line"><h1 class="screen-title">${esc(ord.orderNumber)}</h1>${orderBadge(ord.status)}</div>
    <p class="screen-sub">${esc(ord.merchant ? ord.merchant.businessName : "")}</p>
    ${ord.cancelReason ? `<p class="muted">سبب الإلغاء: ${esc(ord.cancelReason)}</p>` : ""}
    <div class="section-title">المنتجات</div>
    ${(ord.items || []).map((it) => `
      <div class="list-row" style="padding:6px 0">
        <span>${esc(it.productName)} × ${it.quantity}</span>
        <span class="price">${fmt(it.unitPriceCents * it.quantity)}</span>
      </div>`).join("")}
    <div class="divider"></div>
    ${orderDeliveryHtml(ord)}
    ${ord.shippingName ? `<div class="list-row" style="padding:6px 0"><span>🚚 ${esc(ord.shippingName)}</span><span class="price">${ord.shippingCents ? fmt(ord.shippingCents) : esc(t("ship.free"))}</span></div>` : ""}
    <div class="title-line"><strong>الإجمالي</strong><span class="price" style="color:var(--primary)">${fmt(ord.totalCents)}</span></div>
    ${ord.memberDiscountCents > 0 ? `<p class="muted">وفّرت ${fmt(ord.memberDiscountCents)} بسعر أعضاء دليلكم</p>` : ""}
    ${receiptHtml(ord)}
    ${payLineHtml(ord.payment)}
    ${transferReferenceForm(ord)}
    ${ord.customer ? confirmCashButton(ord, false) : ""}
    ${confirmTransferButton(ord)}
    ${ord.status === "DELIVERED" && ord.rated ? `
      <div class="section-title">${esc(t("rv.rateTitle"))}</div>
      <div class="rv-rate-list">
        <button class="btn outline" onclick="openReview('shop','${ord.merchant.id}','${esc(ord.merchant.businessName).replace(/'/g, "&#39;")}',0,'')">🏪 ${esc(t("rv.rateShop"))} ${ord.rated.shop ? "✓" : ""}</button>
        ${(ord.items || []).map((it) => `<button class="btn outline" onclick="openReview('product','${it.productId}','${esc(it.productName).replace(/'/g, "&#39;")}',0,'')">📦 ${esc(it.productName)} ${ord.rated.products.includes(it.productId) ? "✓" : ""}</button>`).join("")}
      </div>` : ""}
    ${ord.status === "DELIVERED" && ord.customer ? `
      <div class="section-title">${esc(t("rv.customerTitle"))}</div>
      <p class="muted">${ord.customerRating.ratingCount ? `<span class="star">${starsText(ord.customerRating.rating)}</span> ${ord.customerRating.rating.toFixed(1)} (${ord.customerRating.ratingCount})` : esc(t("rv.customerNone"))}</p>
      <button class="btn outline" onclick="openReview('customer','${ord.customer.id}','${esc(ord.customer.fullName).replace(/'/g, "&#39;")}',0,'')">⭐ ${esc(ord.ratedCustomer ? t("rv.edit") : t("rv.rateCustomer"))}</button>` : ""}
    <button class="btn outline" style="margin-top:10px" onclick="exportDocument('/invoices/order/${ord.id}')">📄 تصدير الفاتورة PDF</button>
    ${canCancel ? `<div style="height:16px"></div><button class="btn danger" ${S.busy ? "disabled" : ""} onclick="cancelOrder()">إلغاء الطلب</button>` : ""}
    ${errorBanner()}
  `;
}

/** Where the order goes (or that the customer collects it), the phone, and the outside courier with its tracking number. */
function orderDeliveryHtml(ord) {
  const line = (k, v) => `<div class="list-row" style="padding:4px 0"><span class="muted">${esc(t(k))}</span><span>${esc(v)}</span></div>`;
  if (ord.shippingKind === "PICKUP") return `<p class="muted">🏪 ${esc(t("ship.kind.PICKUP"))}</p>`;
  return (ord.deliveryAddress ? line("ord.addr", ord.deliveryAddress) : "") + (ord.deliveryPhone ? line("ord.phone", ord.deliveryPhone) : "")
    + (ord.courierCompany ? line("ord.courier", ord.courierCompany) : "") + (ord.trackingNumber ? line("ord.tracking", ord.trackingNumber) : "");
}

async function loadOrderDetail(id) {
  const { ok, data } = await api("GET", "/orders/" + id);
  S._orderDetail = { id, loading: false, order: ok ? data : null };
  render();
}

async function cancelOrder() {
  S.busy = true; render();
  const { ok, data } = await api("POST", `/orders/${S._orderDetail.id}/cancel`);
  S.busy = false;
  if (ok) { S._orderDetail.order = data; S._orders = null; }
  else S.error = errMsg(data, "تعذّر إلغاء الطلب");
  render();
}

/* ================= MERCHANT REGISTER ================= */

function screenMerchantRegister() {
  const mode = S.params.mode === "store" ? "store" : "map";
  if (!S._merchReg || S._merchReg.mode !== mode) { S._merchReg = { categories: [], mode }; pickReset(null, null); api("GET", "/categories?lang=" + LANG).then((r) => { if (S._merchReg && S._merchReg.mode === mode) { S._merchReg.categories = r.ok ? r.data : []; render(); } }); }
  const m = S._merchReg;
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t(mode === "store" ? "merchant.storeTitle" : "merchant.mapTitle"))}</h1>
    <p class="screen-sub">${esc(t(mode === "store" ? "merchant.storeIntro" : "merchant.mapIntro"))}</p>
    <div class="section-title">${esc(t("mp.secName"))}</div>
    <div class="field"><label>${esc(t(mode === "store" ? "merchant.storeName" : "merchant.mapName"))}</label><input id="mr-name" placeholder="${esc(t("merchant.startNamePlaceholder"))}" value="${esc(m.name || "")}" oninput="mrNameTyped(this.value)" /></div>
    <div class="section-title">${esc(t("merchant.startType"))}</div>
    ${mrGuessHtml(m)}
    ${categoryPickerHtml(m.categories, m.selectedCat, "selectMerchCategory")}
    <div class="section-title">${esc(t("mp.secContact"))}</div>
    ${mode === "store" ? `<div class="info-banner">${esc(t("merchant.storeNoMap"))}</div>` : `<div class="field"><label>${esc(t("mp.address"))}</label><input id="mr-address" placeholder="${esc(t("mp.addressPh"))}" value="${esc(m.address || "")}" oninput="addressTyped('mr',this.value)" /><div id="addr-suggest-mr">${addressSuggestionHtml("mr")}</div></div>${pickerHtml(t("merchant.mapPin"))}`}
    <div class="row">
      <div class="field"><label>الهاتف (اختياري)</label><input id="mr-phone" placeholder="+963 9xx xxx xxx" value="${esc(m.phone || "")}" /></div>
      <div class="field"><label>واتساب (اختياري)</label><input id="mr-whatsapp" placeholder="مثال: 963912345678" value="${esc(m.whatsapp || "")}" /></div>
    </div>
    ${errorBanner()}
    <button class="btn" ${S.busy ? "disabled" : ""} onclick="submitMerchantRegister()">${esc(t("merchant.startSubmit"))}</button>
  `;
}

function snapshotMerchRegDraft() {
  const m = S._merchReg;
  m.name = qs("mr-name") ? qs("mr-name").value : m.name;
  m.address = qs("mr-address") ? qs("mr-address").value : m.address;
  m.phone = qs("mr-phone") ? qs("mr-phone").value : m.phone;
  m.whatsapp = qs("mr-whatsapp") ? qs("mr-whatsapp").value : m.whatsapp;
}

function selectMerchCategory(id) {
  snapshotMerchRegDraft();
  S._merchReg.selectedCat = id;
  S._merchReg.catAuto = false; // the person chose: the name never overrides it again
  S._merchReg.catManual = true;
  render();
}

/* What the shop's name says about its work: while the person types the name, the profession is guessed (its words, then the AI) and chosen for them until they choose themselves. */
let mrGuessTimer = null;
let mrGuessSeq = 0;
function mrNameTyped(value) {
  const m = S._merchReg;
  if (!m) return;
  clearTimeout(mrGuessTimer);
  const name = value.trim();
  if (name.length < 3) { if (m.guess) { m.guess = null; if (m.catAuto) { m.selectedCat = null; m.catAuto = false; } render(); } return; }
  mrGuessTimer = setTimeout(async () => {
    const seq = ++mrGuessSeq;
    const { ok, data } = await api("GET", "/categories/for-name?lang=" + LANG + "&name=" + encodeURIComponent(name));
    if (seq !== mrGuessSeq || !S._merchReg || S.screen !== "merchantRegister") return;
    const items = ok && data && Array.isArray(data.items) ? data.items : [];
    m.guess = items.length ? items : null;
    if (items.length && !m.catManual) { m.selectedCat = items[0].id; m.catAuto = true; }
    else if (!items.length && m.catAuto) { m.selectedCat = null; m.catAuto = false; }
    snapshotMerchRegDraft();
    render();
  }, 600);
}

function mrGuessHtml(m) {
  if (!m.guess || !m.guess.length) return "";
  const chip = (g) => {
    const parent = (g.path || "").split(" › ").slice(-2, -1)[0];
    return `<button type="button" class="chip ${m.selectedCat === g.id ? "active" : ""}" onclick="selectMerchCategory('${g.id}')">${esc((g.icon ? g.icon + " " : "") + g.name)}${parent ? ` <small class="muted">· ${esc(parent)}</small>` : ""}</button>`;
  };
  const picked = m.catAuto ? m.guess.find((g) => g.id === m.selectedCat) : null;
  return `<div class="info-banner mr-guess"><div>✨ ${esc(t("mr.guessTitle"))}</div>
    <div class="chip-row" style="flex-wrap:wrap;margin-top:6px">${m.guess.map(chip).join("")}</div>
    ${picked ? `<div class="muted" style="font-size:12px;margin-top:6px">${esc(t("mr.guessAuto", { name: picked.name }))}</div>` : ""}</div>`;
}

async function submitMerchantRegister() {
  snapshotMerchRegDraft();
  const businessName = qs("mr-name").value.trim();
  const categoryId = S._merchReg.selectedCat;
  if (!businessName || !categoryId) { S.error = "املأ اسم المحل واختر تصنيفًا"; return render(); }
  const mode = S._merchReg.mode || "map";
  const address = qs("mr-address") ? qs("mr-address").value.trim() : "";
  const phone = qs("mr-phone").value.trim();
  const whatsapp = (qs("mr-whatsapp").value || "").replace(/\D/g, "");
  const online = catIsOnline(S._merchReg.categories, categoryId);
  const pin = mode !== "store" && !online && S._pick && S._pick.lat != null ? { latitude: S._pick.lat, longitude: S._pick.lng } : {};
  if (mode !== "store" && !online && !pin.latitude && !address) { S.error = t("addr.need"); return render(); } // map listings need a pin or written address
  const proposed = S._catSugOpen && (S._catSug || "").trim().length >= 2 ? { suggestedCategory: S._catSug.trim() } : {};
  if (mode !== "store" && !online && !S._lmSimilarOk && (pin.latitude || address)) {
    const similar = await lmCheckSimilar(businessName, pin.latitude, pin.longitude, address);
    if (similar.length) { S._lmSimilar = { items: similar }; return render(); }
  }
  S._lmSimilarOk = false;
  S.busy = true; render();
  const { ok, data } = await api("POST", "/merchant/register", { businessName, categoryId, address: address || undefined, phone: phone || undefined, whatsapp: whatsapp || undefined, storeOnly: S._merchReg.mode === "store", ...pin, ...proposed });
  S.busy = false;
  if (ok) {
    S.role = "MERCHANT";
    localStorage.setItem("dlk_role", "MERCHANT");
    S._merchReg = null;
    S._catSug = ""; S._catSugOpen = false;
    S._onboarding = null;
    S.merchantTab = "catalog"; S._catalog = null; S._mstat = null;
    reset("merchantMode");
    toast(data.approvalStatus === "APPROVED" ? (mode === "store" ? "✅ حساب متجرك جاهز. اختر الباقة وأضف منتجاتك." : "✅ تم تسجيل نشاطك، وأصبح ظاهرًا على الخريطة.") : data.approvalStatus === "REJECTED" ? tr("لم يُقبل الطلب:") + " " + (data.reason || tr("راجع البيانات وحاول مرة أخرى")) : (mode === "store" ? "وصل طلب فتح متجرك، وهو قيد المراجعة." : "وصل طلب إضافة نشاطك على الخريطة، وهو قيد المراجعة."));
  } else {
    S.error = errMsg(data, "تعذّر تسجيل حساب النشاط");
    render();
  }
}

/* ---- merchant: pin the shop on the map ---- */

// One Leaflet instance kept alive across re-renders (re-parented into #pick-slot each time).
function pickerHtml(label) {
  const p = S._pick || {};
  return `
    <div class="field">
      <label>${label ? esc(label) : "موقع نشاطك على الخريطة — بهذه الطريقة يجدك الزبائن"}</label>
      <div id="pick-slot" class="pick-map"></div>
      <div class="row" style="margin-top:6px;gap:8px;align-items:center">
        <button class="btn small outline" style="width:auto;flex:none" onclick="pickUseMyLocation()">📍 استخدم موقعي الحالي</button>
        <span id="pick-coords" class="muted" style="font-size:12px">${p.lat != null ? p.lat.toFixed(5) + "، " + p.lng.toFixed(5) : "اضغط على الخريطة لتحديد المكان"}</span>
      </div>
    </div>`;
}

function pickSet(lat, lng, recenter) {
  S._pick = { lat, lng };
  if (S._pickMap) {
    if (!S._pickMarker) {
      S._pickMarker = L.marker([lat, lng], { draggable: true }).addTo(S._pickMap);
      S._pickMarker.on("dragend", () => { const ll = S._pickMarker.getLatLng(); pickSet(ll.lat, ll.lng, false); fillAddressFromPin(ll.lat, ll.lng); });
    } else {
      S._pickMarker.setLatLng([lat, lng]);
    }
    if (recenter) S._pickMap.setView([lat, lng], 16);
  }
  const el = document.getElementById("pick-coords");
  if (el) el.textContent = lat.toFixed(5) + "، " + lng.toFixed(5);
}

function renderPicker() {
  const slot = document.getElementById("pick-slot");
  if (!slot || typeof L === "undefined") return;
  if (!S._pickMap) {
    const el = document.createElement("div");
    el.style.cssText = "height:100%;width:100%";
    S._pickEl = el;
    const map = L.map(el, { attributionControl: false }).setView([DAMASCUS.lat, DAMASCUS.lng], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
    map.on("click", (e) => { pickSet(e.latlng.lat, e.latlng.lng, false); fillAddressFromPin(e.latlng.lat, e.latlng.lng); });
    S._pickMap = map;
  }
  slot.appendChild(S._pickEl);
  S._pickMap.invalidateSize();
  const p = S._pick || {};
  if (p.lat != null) {
    pickSet(p.lat, p.lng, !S._pickCentered);
    S._pickCentered = true;
  } else if (S._pickMarker) {
    S._pickMap.removeLayer(S._pickMarker);
    S._pickMarker = null;
  }
}

function pickReset(lat, lng) {
  S._pick = lat != null ? { lat, lng } : {};
  S._pickCentered = false;
  if (S._pickMap && S._pickMarker) { S._pickMap.removeLayer(S._pickMarker); S._pickMarker = null; }
}

/**
 * The place the person pinned, in words: the address field fills itself in, replacing whatever was typed.
 */
let _revTimer = null;
function fillAddressFromPin(lat, lng) {
  if (S._pickOwner === "profile") { const sv = document.getElementById("my-loc-saved"); if (sv) sv.style.display = "none"; return; }
  clearTimeout(_revTimer);
  _revTimer = setTimeout(async () => {
    const { ok, data } = await api("GET", "/geo/reverse?lat=" + lat + "&lng=" + lng + "&lang=" + LANG);
    if (!ok || !data || !data.address) return;
    // placing the pin is an explicit choice: the address always becomes the pinned place's, whatever was typed before
    const el = qs("mr-address") || qs("mp-address") || qs("br-address");
    if (el) {
      el.value = data.address;
      S._autoAddr = data.address;
      const owner = qs("mr-address") ? "mr" : qs("mp-address") ? "mp" : "br";
      if (S._addressSuggestTimers) clearTimeout(S._addressSuggestTimers[owner]);
      if (S._addressSuggestSeq) S._addressSuggestSeq[owner] = (S._addressSuggestSeq[owner] || 0) + 1;
      if (S._addressSuggestions) S._addressSuggestions[owner] = [];
      const suggestBox = document.getElementById(`addr-suggest-${owner}`);
      if (suggestBox) suggestBox.innerHTML = "";
      if (S._merchReg && qs("mr-address")) S._merchReg.address = data.address;
      if (S._mprof && qs("mp-address")) S._mprof.address = data.address;
      if (S._br && S._br.form && qs("br-address")) S._br.form.address = data.address;
    }
    const city = qs("br-city");
    if (city && data.city) {
      city.value = data.city;
      S._autoCity = data.city;
      if (S._br && S._br.form) S._br.form.city = data.city;
    }
  }, 700);
}

/* Address autocomplete for merchant signup, profile and every shop branch. */
function addressSuggestionHtml(owner) {
  const rows = S._addressSuggestions && S._addressSuggestions[owner];
  if (!rows || !rows.length) return "";
  return `<div class="address-suggest">${rows.map((x, i) => `<button type="button" onclick="pickAddressSuggestion('${owner}',${i})"><strong>${esc(x.label)}</strong>${x.city ? `<small>${esc(x.city)}</small>` : ""}</button>`).join("")}<small class="address-suggest-credit">اقتراحات العناوين من © OpenStreetMap contributors</small></div>`;
}

function addressTyped(owner, value) {
  if (!S._addressSuggestions) S._addressSuggestions = {};
  if (!S._addressSuggestSeq) S._addressSuggestSeq = {};
  if (!S._addressSuggestTimers) S._addressSuggestTimers = {};
  const draft = owner === "mr" ? S._merchReg : owner === "mp" ? S._mprof : owner === "br" ? S._br?.form : null;
  if (draft) draft.address = value;
  clearTimeout(S._addressSuggestTimers[owner]);
  S._addressSuggestSeq[owner] = (S._addressSuggestSeq[owner] || 0) + 1;
  S._addressSuggestions[owner] = [];
  const box = document.getElementById(`addr-suggest-${owner}`);
  if (box) box.innerHTML = "";
  const query = value.trim();
  if (query.length < 3) return;
  S._addressSuggestTimers[owner] = setTimeout(async () => {
    const seq = S._addressSuggestSeq[owner];
    const { ok, data } = await api("GET", "/geo/suggest?q=" + encodeURIComponent(query));
    if (S._addressSuggestSeq[owner] !== seq) return;
    S._addressSuggestions[owner] = ok && Array.isArray(data) ? data : [];
    const target = document.getElementById(`addr-suggest-${owner}`);
    if (target) target.innerHTML = addressSuggestionHtml(owner);
  }, 500);
}

function pickAddressSuggestion(owner, index) {
  const item = S._addressSuggestions?.[owner]?.[index];
  if (!item) return;
  const inputId = owner === "mr" ? "mr-address" : owner === "mp" ? "mp-address" : "br-address";
  const input = document.getElementById(inputId);
  const value = item.address || item.label;
  if (input) input.value = value;
  if (owner === "mr" && S._merchReg) S._merchReg.address = value;
  if (owner === "mp" && S._mprof) S._mprof.address = value;
  if (owner === "br" && S._br?.form) {
    S._br.form.address = value;
    if (item.city) {
      S._br.form.city = item.city;
      const cityInput = document.getElementById("br-city");
      if (cityInput) cityInput.value = item.city;
    }
  }
  S._addressSuggestions[owner] = [];
  S._addressSuggestSeq[owner] = (S._addressSuggestSeq[owner] || 0) + 1;
  S._autoAddr = value;
  const box = document.getElementById(`addr-suggest-${owner}`);
  if (box) box.innerHTML = "";
  pickSet(item.latitude, item.longitude, true);
}

function pickUseMyLocation() {
  if (!navigator.geolocation) return toast("المتصفح لا يدعم تحديد الموقع");
  if (geoBlocked()) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => { pickSet(pos.coords.latitude, pos.coords.longitude, true); fillAddressFromPin(pos.coords.latitude, pos.coords.longitude); },
    () => toast("لم نتمكن من تحديد موقعك — اضغط على الخريطة لتحدده بنفسك"),
    { enableHighAccuracy: true, timeout: 10000 },
  );
}

/* ---- merchant: edit the public listing ---- */

function screenMerchantProfile() {
  if (!S._mprof) { S._mprof = { loading: true }; loadMerchantProfile(); }
  const m = S._mprof;
  if (m.loading) return backRow() + spinner();
  return `
    ${backRow()}
    <h1 class="screen-title">بيانات المحل ومكانه</h1>
    <p class="screen-sub">هي التي تظهر للزبائن على الخريطة وفي صفحة محلك</p>
    <div class="section-title">${esc(t("mp.secName"))}</div>
    <div class="field"><label>اسم المحل</label><input id="mp-name" placeholder="مثال: مطعم الياسمين" value="${esc(m.name || "")}" /></div>
    <div class="section-title">${esc(t("mp.secProfession"))}</div>
    ${m.suggestion && m.suggestion.status === "PENDING" ? `<div class="info-banner">${esc(t("cat.sugPending", { name: m.suggestion.name }))}</div>` : ""}
    ${m.suggestion && m.suggestion.status === "REJECTED" ? `<div class="error-banner">${esc(t("cat.sugRejected", { name: m.suggestion.name }))}${m.suggestion.note ? " — " + esc(m.suggestion.note) : ""}</div>` : ""}
    ${categoryPickerHtml(m.categories || [], m.categoryId, "mprofCategory", "sendCategorySuggestion()")}
    <div class="section-title">${esc(t("mp.secContact"))}</div>
    <div class="field"><label>${esc(t("mp.address"))}</label><input id="mp-address" placeholder="${esc(t("mp.addressPh"))}" value="${esc(m.address || "")}" oninput="addressTyped('mp',this.value)" /><div id="addr-suggest-mp">${addressSuggestionHtml("mp")}</div></div>
    ${catIsOnline(m.categories || [], m.categoryId) ? `<div class="info-banner">${esc(t("cat.onlineNote"))}</div>` : pickerHtml()}
    <div class="row">
      <div class="field"><label>الهاتف</label><input id="mp-phone" placeholder="+963 9xx xxx xxx" value="${esc(m.phone || "")}" /></div>
      <div class="field"><label>واتساب (مع رمز الدولة)</label><input id="mp-whatsapp" placeholder="مثال: 963912345678" value="${esc(m.whatsapp || "")}" /></div>
    </div>
    <div class="section-title">${esc(t("mp.secSocial"))}</div>
    <p class="muted" style="margin:0 0 10px">${esc(t("mp.socialHint"))}</p>
    <div class="social-fields">
      ${SHOP_SOCIAL.map(([p, example]) => `<div class="field"><label for="mp-so-${p}">${esc(t("shopSocial." + p))}</label><input id="mp-so-${p}" dir="ltr" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="300" placeholder="${example}" value="${esc((m.social || {})[p] || "")}" /></div>`).join("")}
    </div>
    ${errorBanner()}
    <button class="btn" onclick="saveMerchantProfile()">حفظ</button>
    ${m.msg ? `<p class="muted" style="text-align:center;margin-top:8px">${esc(m.msg)}</p>` : ""}
  `;
}

async function loadMerchantProfile() {
  const [me, cats] = await Promise.all([api("GET", "/merchant/me"), api("GET", "/categories?lang=" + LANG)]);
  const d = me.ok ? me.data : {};
  S._mprof = { loading: false, suggestion: d.categorySuggestion || null, name: d.businessName, categoryId: d.categoryId, address: d.address, phone: d.phone, whatsapp: d.whatsapp, social: { ...(d.socialLinks || {}) }, categories: cats.ok ? cats.data : [], msg: "" };
  pickReset(d.latitude != null ? d.latitude : null, d.longitude != null ? d.longitude : null);
  render();
}

function snapshotMprof() {
  const m = S._mprof;
  [["name", "mp-name"], ["address", "mp-address"], ["phone", "mp-phone"], ["whatsapp", "mp-whatsapp"]].forEach(([k, id]) => { if (qs(id)) m[k] = qs(id).value; });
  SHOP_SOCIAL.forEach(([p]) => { if (qs("mp-so-" + p)) m.social = { ...m.social, [p]: qs("mp-so-" + p).value }; });
}
async function sendCategorySuggestion() {
  const name = (S._catSug || "").trim();
  if (name.length < 2) { toast(t("cat.sugNeed")); return; }
  const { ok, data } = await api("POST", "/merchant/category-suggestions", { name });
  if (ok) { S._catSug = ""; S._catSugOpen = false; S._mprof = null; toast(t("cat.sugSent")); }
  else toast(errMsg(data, t("photo.failed")));
  render();
}

function mprofCategory(id) { snapshotMprof(); S._mprof.categoryId = id; render(); }

async function saveMerchantProfile() {
  snapshotMprof();
  const m = S._mprof;
  const body = { businessName: (m.name || "").trim(), ...(m.categoryId ? { categoryId: m.categoryId } : {}), address: (m.address || "").trim() || null, phone: (m.phone || "").trim() || null, whatsapp: (m.whatsapp || "").replace(/\D/g, "") || null, socialLinks: Object.fromEntries(SHOP_SOCIAL.map(([p]) => [p, ((m.social || {})[p] || "").trim()])) };
  if (S._pick && S._pick.lat != null && !catIsOnline(m.categories || [], m.categoryId)) { body.latitude = S._pick.lat; body.longitude = S._pick.lng; }
  if (!catIsOnline(m.categories || [], m.categoryId) && body.latitude == null && !body.address) { S.error = t("addr.need"); return render(); }
  S.error = null;
  const { ok, data } = await api("PATCH", "/merchant/me", body);
  m.msg = ok ? "✅ تم حفظ بيانات المحل" : "";
  if (ok) m.social = { ...(data.socialLinks || {}) }; // a user name comes back as the whole link
  if (!ok) S.error = errMsg(data, "تعذّر الحفظ");
  S._onboarding = null;
  render();
}


/* ---- trainer and sports-club profile ---- */
function loadFitnessAccess() {
  S._fitnessAccessChecked = true;
  api("GET", "/merchant/me").then(({ ok, data }) => { S._fitnessAccess = !!(ok && data.isFitnessProvider); render(); });
}
function fitnessPaymentHtml(profile) {
  const rows = [["fitness.syriatelCash", profile?.syriatelCash], ["fitness.mtnCash", profile?.mtnCash], ["fitness.shamCash", profile?.shamCash]].filter(([, value]) => String(value || "").trim());
  if (!rows.length) return "";
  return '<h3>' + esc(t("fitness.paymentMethods")) + '</h3><small class="muted">' + esc(t("fitness.paymentDetailsPublic")) + '</small>' + (profile.paymentAccountName ? '<p><b>' + esc(t("fitness.paymentAccountName")) + ':</b> ' + esc(profile.paymentAccountName) + '</p>' : '') + rows.map(([key, value]) => '<div class="card" style="padding:10px;margin:6px 0"><b>' + esc(t(key)) + '</b><div dir="ltr" style="text-align:right">' + esc(value) + '</div></div>').join("");
}
function openFitnessProfile() { S._fitnessProfile = null; go("fitnessProfile"); }
async function loadFitnessProfile() {
  const [{ ok, data }, offers] = await Promise.all([api("GET", "/fitness-profile/me"), api("GET", "/fitness-profile/offers/me")]);
  S._fitnessOffers = offers.ok ? offers.data.items || [] : [];
  if (!offers.ok) { S._fitnessOfferMessage = errMsg(offers.data, t("fitness.offersLoadFailed")); S._fitnessOfferMessageKind = "error"; }
  else { S._fitnessOfferMessage = ""; S._fitnessOfferMessageKind = ""; }
  S._fitnessProfile = ok ? { ...data, loading: false, msg: t("fitness.loaded") } : { loading: false, error: errMsg(data, t("fitness.loadFailed")) };
  render();
}
function screenFitnessProfile() {
  const p = S._fitnessProfile;
  if (!p || p.loading !== false) { if (!p) { S._fitnessProfile = { loading: true }; loadFitnessProfile(); } return `${backRow()}${spinner()}`; }
  if (p.error) return `${backRow()}<p class="error-banner">${esc(p.error)}</p>`;
  const listText = (items) => (items || []).join("\n");
  return `${backRow()}<h1 class="screen-title">🏋️ ${esc(t("fitness.profile"))}</h1><p class="screen-sub">${esc(t("fitness.subtitle"))}</p>
    <div class="card" style="padding:16px"><div class="field"><label>${esc(t("fitness.displayName"))}</label><input id="fp-name" maxlength="80" value="${esc(p.displayName || "")}" /></div>
    <div class="field"><label>${esc(t("fitness.headline"))}</label><input id="fp-headline" maxlength="160" value="${esc(p.headline || "")}" /></div>
    <div class="field"><label>${esc(t("fitness.years"))}</label><input id="fp-years" type="number" min="0" max="70" value="${p.yearsExperience ?? ""}" /></div>
    <div class="field"><label>${esc(t("fitness.specialties"))}</label><textarea id="fp-specialties" rows="3" placeholder="${esc(t("fitness.listHelp"))}">${esc(listText(p.specialties))}</textarea></div>
    <div class="field"><label>${esc(t("fitness.achievements"))}</label><textarea id="fp-achievements" rows="4" placeholder="${esc(t("fitness.listHelp"))}">${esc(listText(p.achievements))}</textarea></div>
    <div class="field"><label>${esc(t("fitness.certifications"))}</label><textarea id="fp-certifications" rows="4" placeholder="${esc(t("fitness.listHelp"))}">${esc(listText(p.certifications))}</textarea><small class="muted">${esc(t("fitness.certificationNote"))}</small></div>
    <div class="field"><label>${esc(t("fitness.certificatePhotos"))}</label><input id="fp-certificate-photo" type="file" accept="image/jpeg,image/png,image/webp" onchange="uploadFitnessCertificate(this.files[0])"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${(p.certificationPhotoIds || []).map(id => `<div style="position:relative"><img src="/store/photos/${encodeURIComponent(id)}" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:8px"><button type="button" class="link-btn" onclick="removeFitnessCertificate('${esc(id)}')">✕</button></div>`).join("")}</div></div>
    ${p.syriaPayments === false ? "" : `<h3>${esc(t("fitness.paymentDetailsTitle"))}</h3><p class="muted">${esc(t("fitness.paymentDetailsHelp"))}</p>
    <div class="field"><label>${esc(t("fitness.paymentAccountName"))}</label><input id="fp-payment-name" maxlength="100" value="${esc(p.paymentAccountName || "")}" /></div>
    <div class="field"><label>${esc(t("fitness.syriatelCash"))}</label><input id="fp-payment-syriatel" maxlength="80" value="${esc(p.syriatelCash || "")}" /></div>
    <div class="field"><label>${esc(t("fitness.mtnCash"))}</label><input id="fp-payment-mtn" maxlength="80" value="${esc(p.mtnCash || "")}" /></div>
    <div class="field"><label>${esc(t("fitness.shamCash"))}</label><input id="fp-payment-sham" maxlength="80" value="${esc(p.shamCash || "")}" /></div>`}
    <button id="fitness-profile-save" class="btn" onclick="saveFitnessProfile(this)" ${S._fitnessProfileSaving ? "disabled" : ""}>${esc(S._fitnessProfileSaving ? t("fitness.savingNow") : t("fitness.save"))}</button><p id="fitness-profile-save-status" class="fitness-save-status ${p.msgKind === "error" ? "error-banner" : p.msgKind === "success" ? "success-banner" : "muted"}" role="status" aria-live="polite">${esc(p.msg || "")}</p></div>${renderFitnessOffers()}`;
}
async function saveFitnessProfile(button) {
  if (S._fitnessProfileSaving) return;
  const list = (id) => (document.getElementById(id)?.value || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const years = latinDigits(document.getElementById("fp-years")?.value || "").trim();
  const yearsNumber = years === "" ? null : Number(years);
  if (yearsNumber !== null && (!Number.isInteger(yearsNumber) || yearsNumber < 0 || yearsNumber > 70)) {
    S._fitnessProfile = { ...S._fitnessProfile, msg: t("fitness.invalidYears"), msgKind: "error" };
    render();
    return;
  }
  const body = { displayName: document.getElementById("fp-name")?.value.trim() || null, headline: document.getElementById("fp-headline")?.value.trim() || null, yearsExperience: yearsNumber, specialties: list("fp-specialties"), achievements: list("fp-achievements"), certifications: list("fp-certifications"), certificationPhotoIds: S._fitnessProfile.certificationPhotoIds || [], paymentAccountName: document.getElementById("fp-payment-name")?.value.trim() || null, syriatelCash: document.getElementById("fp-payment-syriatel")?.value.trim() || null, mtnCash: document.getElementById("fp-payment-mtn")?.value.trim() || null, shamCash: document.getElementById("fp-payment-sham")?.value.trim() || null };
  S._fitnessProfileSaving = true;
  S._fitnessProfile = { ...S._fitnessProfile, ...body, loading: false, msg: t("fitness.savingNow"), msgKind: "pending" };
  const status = document.getElementById("fitness-profile-save-status");
  const saveButton = button || document.getElementById("fitness-profile-save");
  if (saveButton) { saveButton.disabled = true; saveButton.textContent = t("fitness.savingNow"); }
  if (status) { status.className = "fitness-save-status muted"; status.textContent = t("fitness.savingNow"); }
  try {
    const result = await api("PUT", "/fitness-profile/me", body);
    if (!result.ok) {
      S._fitnessProfile = { ...S._fitnessProfile, ...body, loading: false, msg: errMsg(result.data, t("fitness.saveFailed")), msgKind: "error" };
      render();
      return;
    }
    const verify = await api("GET", "/fitness-profile/me");
    if (!verify.ok) {
      S._fitnessProfile = { ...result.data, ...body, loading: false, msg: t("fitness.saveAcceptedVerifyFailed"), msgKind: "error" };
      render();
      return;
    }
    S._fitnessProfile = { ...verify.data, loading: false, msg: t("fitness.savedVerified"), msgKind: "success" };
    render();
  } catch (_) {
    S._fitnessProfile = { ...S._fitnessProfile, ...body, loading: false, msg: t("fitness.saveFailed"), msgKind: "error" };
    render();
  } finally {
    S._fitnessProfileSaving = false;
    const activeButton = document.getElementById("fitness-profile-save");
    if (activeButton) { activeButton.disabled = false; activeButton.textContent = t("fitness.save"); }
  }
}

/* ---- merchant: the home of the shop — what is left to set up (always open) and the quick ways in ---- */

function tabMerchantHome() {
  if (S.role === "MERCHANT" && !S._fitnessAccessChecked) loadFitnessAccess();
  if (!S._onboarding) S._onboarding = { steps: null, at: 0 };
  const o = S._onboarding;
  if (!o.fetching && Date.now() - o.at > 15000) { o.fetching = true; loadOnboarding(); }
  const st = o.steps;
  const quick = [
    ["📦", "ms.q.product", "openProductWizard()"],
    ["🏷️", "ms.q.discount", "mfabGo('add')"],
    ["🕒", "ms.q.hours", "S._hours=null;go('merchantHours')"],
    ["📍", "ms.q.shop", "S._mprof=null;go('merchantProfile')"],
    ["📣", "ms.q.ads", "setMerchantTab('promo')"],
    ["🧾", "ms.q.orders", "setMerchantTab('orders')"],
  ];
  if (S._fitnessAccess) {
    quick.push(["🏋️", "fitness.profile", "openFitnessProfile()"]);
    quick.push(["📋", "fitness.plansTitle", "openFitnessPlans()"]);
  }
  const quickHtml = `<div class="section-title">${esc(t("ms.quick"))}</div><div class="quick-grid">${quick.map(([ico, key, act]) => `<button class="quick" onclick="${act}"><span class="q-ico">${ico}</span><span>${esc(t(key))}</span></button>`).join("")}</div>`;
  if (!st) return `<div class="setup-card">${spinner()}</div>${quickHtml}`;
  const rows = [
    [st.location, "location", "S._mprof=null;go('merchantProfile')"],
    [st.hours, "hours", "S._hours=null;go('merchantHours')"],
    [st.discount, "discount", "mfabGo('add')"],
    [st.product, "product", "openProductWizard()"],
    [st.approved, "approved", ""],
  ];
  const done = rows.filter((r) => r[0]).length;
  if (done === rows.length) return `<div class="setup-card all-done"><div class="setup-done"><span>🎉</span><div><b>${esc(t("ms.allDone"))}</b><small>${esc(t("ms.allDoneSub"))}</small></div></div></div>${quickHtml}`;
  const step = ([ok, key, act], i) => `
    <button class="setup-step ${ok ? "done" : ""}" ${ok || !act ? "disabled" : `onclick="${act}"`}>
      <span class="s-ico">${ok ? "✓" : i + 1}</span>
      <span class="s-txt"><b>${esc(t("ms.s." + key))}</b><small>${esc(t("ms.h." + key))}</small></span>
      ${ok || !act ? "" : `<span class="s-go prof-chev"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span>`}
    </button>`;
  return `
    <div class="setup-card">
      <div class="setup-head">
        <div class="setup-titles"><h2>${esc(t("ms.setupTitle"))}</h2><p>${esc(t("ms.setupSub"))}</p></div>
        <div class="setup-ring" style="--p:${done * 20}"><b>${done}</b><small>${esc(t("ms.ofN", { n: rows.length }))}</small></div>
      </div>
      ${st.approved ? "" : `<div class="setup-wait">⏳ ${esc(t("ms.waitAdmin"))}</div>`}
      <div class="setup-steps">${rows.map(step).join("")}</div>
    </div>${quickHtml}`;
}

/* ---- merchant: what's left before the shop shows up on the map ---- */

function merchantChecklistHtml() {
  if (S.merchantTab === "home") return ""; // the home tab shows the setup steps in full
  if (!S._onboarding) S._onboarding = { steps: null, at: 0 };
  const o = S._onboarding;
  if (!o.fetching && Date.now() - o.at > 15000) { o.fetching = true; loadOnboarding(); }
  if (!o.steps) return "";
  const done = Object.values(o.steps).filter(Boolean).length;
  if (done === 5 && o.steps.approved) return "";
  const item = (ok, label, action) => `<div class="check-item ${ok ? "ok" : ""}" ${ok ? "" : `onclick="${action}"`}><span>${ok ? "✅" : "⬜"}</span> ${label}</div>`;
  return `
    <div class="card checklist slim">
      <div class="title-line" onclick="S._checklistOpen=!S._checklistOpen;render()" style="cursor:pointer"><strong>${esc(t("ms.setupTitle"))}</strong><span class="badge ${o.steps.approved ? "success" : "warning"}">${done}/5 <span class="dd-chev-wrap${S._checklistOpen ? " up" : ""}"><svg class="dd-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></span></div>
      <div class="check-line"><i style="width:${done * 20}%"></i></div>
      ${!S._checklistOpen ? "" : `${o.steps.approved ? "" : `<p class="muted" style="margin:4px 0 8px">⏳ طلبك بانتظار موافقة الإدارة — لن يظهر محلك على الخريطة قبل ذلك.</p>`}
      ${item(o.steps.location, "حدّد موقع نشاطك على الخريطة", "S._mprof=null;go('merchantProfile')")}
      ${item(o.steps.hours, "حدّد ساعات العمل", "S._hours=null;go('merchantHours')")}
      ${item(o.steps.discount, "أضف حسمًا للأعضاء", "setMerchantTab('catalog')")}
      ${item(o.steps.product, "أضف أول منتج", "setMerchantTab('catalog')")}
      ${item(o.steps.approved, "موافقة الإدارة", "")}`}
    </div>`;
}

async function loadOnboarding() {
  const { ok, data } = await api("GET", "/merchant/me");
  const prev = S._onboarding && S._onboarding.steps;
  const steps = ok ? data.onboarding : prev;
  S._onboarding = { steps, at: Date.now(), fetching: false };
  if (JSON.stringify(steps) !== JSON.stringify(prev)) render();
}

/* ---- in-app route: the road, distance and time, drawn on the map ---- */

function fmtDuration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m >= 60) return t("dur.hm", { h: Math.floor(m / 60), m: m % 60 });
  return m === 1 ? t("dur.min1") : m === 2 ? t("dur.min2") : m <= 10 ? t("dur.min3to10", { n: m }) : t("dur.min", { n: m });
}
function fmtDistance(meters) {
  return meters < 1000 ? `${meters} ${t("unit.m")}` : `${(meters / 1000).toFixed(1)} ${t("unit.km")}`;
}

function locateUser() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    if (geoBlocked()) return reject(Object.assign(new Error("denied"), { code: 1 }));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}

/* ---- directions: choose car or walking, then "start trip" gives live turn-by-turn guidance ---- */

async function fetchRouteOption(from, dest, mode) {
  const q = new URLSearchParams({ fromLat: from.lat, fromLng: from.lng, toLat: dest.lat, toLng: dest.lng, mode });
  const { ok, data } = await api("GET", "/route?" + q.toString());
  return ok ? data : { error: errMsg(data, t("route.failed")) };
}

async function startRoute(merchantId, mode) {
  const d = discoverState();
  const lmPlace = (typeof LM !== "undefined" ? LM.items : []).find((x) => x.id === merchantId);
  const m = d.merchants.find((x) => x.id === merchantId) || (S._merchantDetail && S._merchantDetail.merchant) || (lmPlace && { businessName: lmPlace.name, latitude: lmPlace.latitude, longitude: lmPlace.longitude });
  if (!m || m.latitude == null) return;
  if (!d.userLoc) {
    try { d.userLoc = await locateUser(); S._centeredUser = true; }
    catch (e) { return toast(t("route.needLocation")); }
  }
  endNavigationQuietly();
  S._route = { merchantId, mode: mode || "driving", phase: "preview", name: m.businessName, dest: { lat: m.latitude, lng: m.longitude }, loading: true };
  d.selectedId = merchantId;
  S.stack = []; S.screen = "home"; S.params = {}; S.homeTab = "discover"; S._sheet = "peek";
  render();
  // both ways are asked at once so the person can compare the times before choosing
  const [driving, walking] = await Promise.all([fetchRouteOption(d.userLoc, S._route.dest, "driving"), fetchRouteOption(d.userLoc, S._route.dest, "walking")]);
  if (!S._route) return; // cancelled meanwhile
  S._route.loading = false;
  S._route.options = { driving, walking };
  const chosen = S._route.options[S._route.mode];
  if (chosen && !chosen.error) S._route.data = chosen; else S._route.error = (chosen && chosen.error) || t("route.failed");
  render();
}

function setRouteMode(mode) {
  const r = S._route;
  if (!r || r.mode === mode || r.phase === "navigating" || !r.options) return;
  r.mode = mode;
  const chosen = r.options[mode];
  r.data = chosen && !chosen.error ? chosen : null;
  r.error = chosen && chosen.error ? chosen.error : null;
  render();
}

function cancelRoute() { endNavigationQuietly(); S._route = null; render(); }

function routeOptionHtml(r, mode, icon, label) {
  const o = r.options && r.options[mode];
  const detail = !o ? "…" : o.error ? "—" : `<b>${fmtDuration(o.durationSeconds)}</b><small>${fmtDistance(o.distanceMeters)}</small>`;
  return `<button class="route-opt ${r.mode === mode ? "active" : ""}" onclick="setRouteMode('${mode}')"><span class="route-opt-ico">${icon}</span><span class="route-opt-text">${esc(label)}</span><span class="route-opt-val">${detail}</span></button>`;
}

function routeBarHtml() {
  const r = S._route;
  if (!r) return "";
  if (r.phase === "navigating") return navBannerHtml();
  const status = r.loading ? `<div class="muted" style="padding:6px 2px">${esc(t("route.calculating"))}</div>` : r.error ? `<div style="color:var(--danger);padding:6px 2px">${esc(r.error)}</div>` : "";
  return `
    <div class="route-bar">
      <div class="route-title"><span>${esc(t("route.to", { name: r.name }))}</span><button class="route-x" onclick="cancelRoute()">✕</button></div>
      <div class="route-opts">
        ${routeOptionHtml(r, "driving", "🚗", t("nav.drive"))}
        ${routeOptionHtml(r, "walking", "🚶", t("nav.walk"))}
      </div>
      ${status}
      <button class="btn route-start" ${r.data ? "" : "disabled"} onclick="startNavigation()">▶ ${esc(t("nav.start"))}</button>
      <a class="route-google" href="${directionsUrl(r.dest.lat, r.dest.lng)}" target="_blank" rel="noopener">${esc(t("route.google"))}</a>
    </div>`;
}

function syncRouteLayer() {
  const map = S._map;
  if (!map) return;
  const r = S._route;
  const key = r && r.data ? `${r.merchantId}|${r.mode}|${r.data.distanceMeters}|${r.data.geometry.length}` : "";
  if (key === S._routeDrawn) return;
  S._routeDrawn = key;
  if (S._routeLayer) { map.removeLayer(S._routeLayer); S._routeLayer = null; }
  if (!r || !r.data || !r.data.geometry.length) return;
  S._routeLayer = L.polyline(r.data.geometry, { color: r.mode === "walking" ? "#1e6fe0" : "#f48050", weight: 6, opacity: 0.9, dashArray: r.mode === "walking" ? "1 10" : null, lineCap: "round" }).addTo(map);
  if (!(S._nav && S._nav.follow)) moveMap(() => map.fitBounds(S._routeLayer.getBounds(), { padding: [50, 50], animate: false }));
}

/* -- the live trip -- */

const NAV_ARROWS = { left: "↰", right: "↱", "slight left": "↖", "slight right": "↗", "sharp left": "⬉", "sharp right": "⬈", straight: "↑", uturn: "↶" };

function navArrow(step) {
  if (!step) return "↑";
  if (step.type === "arrive") return "📍";
  if (step.type === "depart") return "🚩";
  if (step.type === "roundabout" || step.type === "rotary") return "⟳";
  return NAV_ARROWS[step.modifier] || "↑";
}

function navInstruction(step) {
  if (!step) return "";
  const onto = step.name ? " " + t("nav.on", { name: step.name }) : "";
  const stay = step.name ? " " + t("nav.stay", { name: step.name }) : "";
  const side = /left/.test(step.modifier) ? "left" : /right/.test(step.modifier) ? "right" : "";
  const ord = (n) => { const w = t("nav.ord." + n); return w === "nav.ord." + n ? String(n) : w; };
  switch (step.type) {
    case "arrive": return side ? t("nav.arrive." + side) : t("nav.arrive");
    case "depart": return t("nav.depart") + stay;
    case "roundabout": case "rotary": return step.exit ? t("nav.roundabout", { n: ord(step.exit) }) + onto : t("nav.roundaboutEnter");
    case "exit roundabout": case "exit rotary": return t("nav.roundaboutExit") + onto;
    case "merge": return t("nav.merge") + stay;
    case "on ramp": case "off ramp": return t("nav.ramp") + onto;
    case "fork": return (side ? t("nav.fork." + side) : t("nav.continue")) + onto;
    case "end of road": return (side ? t("nav.endofroad." + side) : t("nav.continue")) + onto;
    case "new name": case "continue": return (step.modifier && step.modifier !== "straight" ? t("nav.turn." + step.modifier) + onto : t("nav.continue") + stay);
    default: return t("nav.turn." + (step.modifier || "straight")) + (step.modifier === "straight" || !step.modifier ? stay : onto); // turn, and anything unknown
  }
}

/** A distance the way a person says it ("200 metres", "a kilometre and a half"), so the voice does not read "م". */
function spokenDistance(m) {
  if (m < 1000) return t("nav.say.m", { n: Math.max(50, Math.round(m / 50) * 50) });
  const km = Math.round(m / 500) / 2;
  const key = "nav.say.km." + km;
  const special = t(key);
  if (special !== key) return special;
  return Number.isInteger(km) ? t("nav.say.km", { n: km }) : t("nav.say.kmHalf", { n: Math.floor(km) });
}

function metersBetween(a, b) { return haversineKm(a.lat, a.lng, b.lat, b.lng) * 1000; }

/** Distance from a point to the drawn route (the nearest segment), in metres. */
function distanceToRoute(pos, geometry) {
  if (!geometry.length) return Infinity;
  const k = Math.cos((pos.lat * Math.PI) / 180);
  const px = pos.lng * k * 111320, py = pos.lat * 110540;
  let best = Infinity;
  for (let i = 0; i < geometry.length - 1; i++) {
    const ax = geometry[i][1] * k * 111320, ay = geometry[i][0] * 110540;
    const bx = geometry[i + 1][1] * k * 111320, by = geometry[i + 1][0] * 110540;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const u = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
    if (d < best) best = d;
  }
  return best;
}

function navVoiceOn() { try { return localStorage.getItem("dlk_nav_voice") !== "0"; } catch (e) { return true; } }

function navSpeak(text) {
  const n = S._nav;
  if (!n || !n.voice || !text || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG === "ar" ? "ar-SA" : LANG === "hi" ? "hi-IN" : LANG === "ur" ? "ur-PK" : "en-US";
    window.speechSynthesis.speak(u);
  } catch (e) {}
}

async function requestNavWakeLock() {
  try { if (navigator.wakeLock) S._navLock = await navigator.wakeLock.request("screen"); } catch (e) {}
}

function startNavigation() {
  const r = S._route;
  if (!r || !r.data || r.phase === "navigating") return;
  if (!navigator.geolocation) return toast(t("route.needLocation"));
  if (geoBlocked()) return;
  const steps = r.data.steps || [];
  r.phase = "navigating";
  S._nav = { idx: Math.min(1, Math.max(0, steps.length - 1)), pos: null, heading: null, acc: null, off: 0, lastReroute: 0, spoke: {}, voice: navVoiceOn(), follow: true, arrived: false, dist: null, remM: r.data.distanceMeters, remS: r.data.durationSeconds, rerouting: false };
  S._nav.watch = navigator.geolocation.watchPosition(onNavPosition, onNavError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  requestNavWakeLock();
  if (S._map) S._map.on("dragstart", navUserDragged);
  if (S._userLayer && S._map) S._map.removeLayer(S._userLayer); // the live marker replaces the "you are here" dot
  navSpeak(navInstruction(steps[0]));
  render();
}

function navUserDragged() {
  if (!S._nav) return;
  S._nav.follow = false;
  const b = document.getElementById("nav-recenter");
  if (b) b.style.display = "inline-flex";
}

function navRecenter() {
  const n = S._nav;
  if (!n) return;
  n.follow = true;
  const b = document.getElementById("nav-recenter");
  if (b) b.style.display = "none";
  if (n.pos && S._map) moveMap(() => S._map.setView([n.pos.lat, n.pos.lng], 17, { animate: true }));
}

function onNavError() {
  toast(t("nav.noGps"));
}

async function onNavPosition(p) {
  const n = S._nav, r = S._route;
  if (!n || !r || r.phase !== "navigating" || !r.data || n.arrived) return;
  const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
  n.pos = pos;
  n.acc = p.coords.accuracy;
  if (p.coords.heading != null && !isNaN(p.coords.heading)) n.heading = p.coords.heading;
  const walking = r.mode === "walking";
  const steps = r.data.steps || [];

  // off the road for a few readings in a row: ask for a new route from here
  const off = distanceToRoute(pos, r.data.geometry);
  const limit = Math.max(walking ? 45 : 70, (n.acc || 0) * 1.5);
  n.off = off > limit ? n.off + 1 : 0;
  if (n.off >= 3 && Date.now() - n.lastReroute > 15000) return navReroute(pos);

  // arrived? the shop itself can sit well off the road, so the end of the route counts too
  const endStep = steps[steps.length - 1];
  const toEnd = endStep ? metersBetween(pos, { lat: endStep.location[0], lng: endStep.location[1] }) : Infinity;
  if (Math.min(metersBetween(pos, r.dest), toEnd) < Math.max(walking ? 20 : 35, n.acc || 0)) {
    n.arrived = true;
    navSpeak(t("nav.arrive"));
    drawNavMarker();
    render();
    return;
  }

  // passed the manoeuvre we were heading to?
  let moved = false;
  while (n.idx < steps.length - 1 && metersBetween(pos, { lat: steps[n.idx].location[0], lng: steps[n.idx].location[1] }) < (walking ? 15 : 25)) { n.idx++; moved = true; }
  const next = steps[n.idx];
  n.dist = next ? metersBetween(pos, { lat: next.location[0], lng: next.location[1] }) : 0;

  // what is left
  let remM = n.dist, remS = 0;
  const speed = r.data.distanceMeters / Math.max(1, r.data.durationSeconds);
  for (let k = n.idx; k < steps.length; k++) { remM += steps[k].distanceMeters; remS += steps[k].durationSeconds; }
  n.remM = remM;
  n.remS = remS + n.dist / Math.max(0.5, speed);

  // voice: once when it is near, and once at the manoeuvre
  if (next) {
    const key = n.idx;
    const near = walking ? 40 : 180;
    if (n.dist < near && !n.spoke[key + "n"]) { n.spoke[key + "n"] = true; navSpeak(t("nav.say.in", { d: spokenDistance(n.dist) }) + " " + navInstruction(next)); }
    else if (moved && !n.spoke[key]) { n.spoke[key] = true; navSpeak(navInstruction(next)); }
  }

  drawNavMarker();
  if (moved) render(); else updateNavUi();
}

async function navReroute(pos) {
  const n = S._nav, r = S._route;
  if (!n || !r) return;
  n.lastReroute = Date.now();
  n.off = 0;
  n.rerouting = true;
  updateNavUi();
  const data = await fetchRouteOption(pos, r.dest, r.mode);
  if (!S._nav || !S._route) return;
  n.rerouting = false;
  if (data.error) return updateNavUi();
  r.data = data;
  r.options = { ...(r.options || {}), [r.mode]: data };
  n.idx = Math.min(1, Math.max(0, (data.steps || []).length - 1));
  n.spoke = {};
  navSpeak(t("nav.rerouted"));
  render();
}

function drawNavMarker() {
  const n = S._nav, map = S._map;
  if (!n || !map || !n.pos) return;
  const html = `<div class="nav-me"><div class="nav-me-dot"></div>${n.heading != null ? `<div class="nav-me-arrow" style="transform:rotate(${Math.round(n.heading)}deg)"></div>` : ""}</div>`;
  const icon = L.divIcon({ className: "nav-me-wrap", html, iconSize: [34, 34], iconAnchor: [17, 17] });
  if (!S._navMarker) S._navMarker = L.marker([n.pos.lat, n.pos.lng], { icon, interactive: false, zIndexOffset: 1000 }).addTo(map);
  else { S._navMarker.setLatLng([n.pos.lat, n.pos.lng]); S._navMarker.setIcon(icon); }
  if (n.follow) moveMap(() => map.setView([n.pos.lat, n.pos.lng], Math.max(map.getZoom(), 17), { animate: true }));
}

function navEtaText(n) {
  const eta = new Date(Date.now() + (n.remS || 0) * 1000).toLocaleTimeString(LANG === "ar" ? "ar" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  return t("nav.eta", { time: eta });
}

/** Updates the numbers on screen without redrawing the whole map screen on every GPS reading. */
function updateNavUi() {
  const n = S._nav, r = S._route;
  if (!n || !r || !r.data) return;
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const step = (r.data.steps || [])[n.idx];
  set("nav-dist", n.rerouting ? t("nav.rerouting") : n.dist == null ? t("nav.waitGps") : fmtDistance(Math.round(n.dist)));
  set("nav-instr", navInstruction(step));
  set("nav-arrow", navArrow(step));
  set("nav-eta", navEtaText(n));
  set("nav-rem", `${fmtDuration(n.remS)} · ${fmtDistance(Math.round(n.remM))}`);
}

function navBannerHtml() {
  const r = S._route, n = S._nav;
  if (!r || !n || !r.data) return "";
  if (n.arrived) {
    return `<div class="nav-banner arrived"><div class="nav-arrow">📍</div><div class="nav-text"><strong>${esc(t("nav.arrive"))}</strong><span>${esc(r.name)}</span></div><button class="chip active" onclick="finishNavigation()">${esc(t("nav.done"))}</button></div>`;
  }
  const step = (r.data.steps || [])[n.idx];
  return `<div class="nav-banner">
    <div class="nav-arrow" id="nav-arrow">${navArrow(step)}</div>
    <div class="nav-text"><strong id="nav-dist">${esc(n.rerouting ? t("nav.rerouting") : n.dist == null ? t("nav.waitGps") : fmtDistance(Math.round(n.dist)))}</strong><span id="nav-instr">${esc(navInstruction(step))}</span></div>
  </div>`;
}

function navBottomHtml() {
  const r = S._route, n = S._nav;
  if (!r || r.phase !== "navigating" || !n || n.arrived) return "";
  return `<div class="nav-bottom">
    <div class="nav-stats"><strong id="nav-eta">${esc(navEtaText(n))}</strong><span id="nav-rem">${esc(fmtDuration(n.remS))} · ${esc(fmtDistance(Math.round(n.remM)))}</span></div>
    <div class="nav-actions">
      <button class="chip" id="nav-recenter" style="display:${n.follow ? "none" : "inline-flex"}" onclick="navRecenter()">🎯</button>
      <button class="chip" onclick="toggleNavVoice()">${n.voice ? "🔊" : "🔇"}</button>
      <button class="chip nav-end" onclick="endNavigation()">${esc(t("nav.end"))}</button>
    </div>
  </div>`;
}

function toggleNavVoice() {
  const n = S._nav;
  if (!n) return;
  n.voice = !n.voice;
  try { localStorage.setItem("dlk_nav_voice", n.voice ? "1" : "0"); } catch (e) {}
  if (!n.voice && "speechSynthesis" in window) window.speechSynthesis.cancel();
  render();
}

/** Stops listening to the GPS and clears the live marker; the route itself stays unless the caller drops it. */
function endNavigationQuietly() {
  const n = S._nav;
  if (n && n.watch != null) navigator.geolocation.clearWatch(n.watch);
  if (S._map) S._map.off("dragstart", navUserDragged);
  if (S._navMarker && S._map) { S._map.removeLayer(S._navMarker); }
  S._navMarker = null;
  if (S._userLayer && S._map && !S._map.hasLayer(S._userLayer)) S._map.addLayer(S._userLayer);
  try { if (S._navLock) S._navLock.release(); } catch (e) {}
  S._navLock = null;
  if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  S._nav = null;
  if (S._route && S._route.phase === "navigating") S._route.phase = "preview";
}

function endNavigation() { endNavigationQuietly(); render(); }
function finishNavigation() { endNavigationQuietly(); S._route = null; render(); }

/* ---- account: email verification nudge (only when mail can actually be delivered) ---- */

async function loadAccountInfo() {
  if (!S.token) return;
  const { ok, data } = await api("GET", "/auth/me");
  S.account = ok ? { email: data.user.email, emailVerified: data.user.emailVerified, emailDeliveryEnabled: data.emailDeliveryEnabled } : {};
  render();
}

function verifyBannerHtml() {
  const a = S.account;
  if (!a || a.emailVerified || !a.emailDeliveryEnabled) return "";
  return `<div class="card" style="text-align:right;width:100%"><strong>${esc(t("verify.title"))}</strong>
    <p class="muted" style="margin:4px 0 8px">${esc(t("verify.sub"))}</p>
    <button class="btn small outline" style="width:auto" onclick="resendVerification()">${esc(t("verify.resend"))}</button></div><div style="height:12px"></div>`;
}

async function resendVerification() {
  const { ok } = await api("POST", "/auth/resend-verification", { email: S.account.email });
  toast(ok ? t("verify.sent") : t("verify.failed"));
}

/* ================= ACCOUNT PROFILE: photo + description ================= */

// A round profile photo, or the first letter of the name when there is none.
function avatarHtml(url, name, cls) {
  const extra = cls ? " " + cls : "";
  return url
    ? `<img class="avatar${extra}" src="${esc(url)}" alt="" data-i="${esc((name || "?").slice(0, 1))}" onerror="avatarFail(this)">`
    : `<div class="avatar${extra}">${esc((name || "?").slice(0, 1))}</div>`;
}

function avatarFail(img) {
  const d = document.createElement("div");
  d.className = img.className;
  d.textContent = img.dataset.i || "?";
  img.replaceWith(d);
}

async function loadProfile() {
  const { ok, data } = await api("GET", "/profile/me");
  S._profile = ok ? data : { failed: true };
  render();
}

/* ================= ACCOUNT SETTINGS: email, password, phone, place, addresses ================= */

function screenAccount() {
  if (!S._acct) { S._acct = { loading: true, addr: null }; loadAccount(); }
  const a = S._acct;
  if (a.loading) return backRow() + `<h1 class="screen-title">إعدادات الحساب</h1>${spinner()}`;
  const p = a.profile;
  const unitName = (u) => geoName(u);
  const opt = (value, label, chosen) => `<option value="${esc(value)}" ${String(chosen || "") === String(value) ? "selected" : ""}>${esc(label)}</option>`;
  const note = a.msg ? `<div class="card" style="border-color:var(--primary)">${esc(a.msg)}</div>` : "";
  const err = a.err ? `<div class="error-banner">${esc(a.err)}</div>` : "";
  const f = a.addr;
  const LABELS = { HOME: "البيت", WORK: "العمل", OTHER: "غير ذلك" };
  return `
    ${backRow()}
    <h1 class="screen-title">إعدادات الحساب</h1>
    ${note}${err}
    ${lookAndLanguageHtml()}
    ${refEnterCardHtml()}

    <div class="card">
      <div class="section-title" style="margin-top:0">البريد الإلكتروني</div>
      <p dir="ltr" style="margin:4px 0;text-align:right"><strong>${esc(p.email)}</strong></p>
      <p class="muted email-state${p.emailVerified ? " ok" : ""}">${p.emailVerified ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/></svg>مؤكَّد` : "غير مؤكَّد"}</p>
      ${a.emailDelivery ? `
        <div class="divider"></div>
        <div class="field"><label>البريد الإلكتروني الجديد</label><input id="ac-newemail" placeholder="name@example.com" type="email" inputmode="email" dir="ltr" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" /></div>
        <div class="field"><label>كلمة السر للتأكيد</label><input id="ac-email-pw" placeholder="••••••••" type="password" autocomplete="new-password" readonly onfocus="this.removeAttribute('readonly')" /></div>
        <p class="muted">سنرسل رابط تأكيد إلى البريد الإلكتروني الجديد، وتنبيهًا إلى القديم. بعد التأكيد تسجّل الدخول من جديد بالبريد الإلكتروني الجديد.</p>
        <button class="btn small" onclick="acctChangeEmail()">تغيير البريد الإلكتروني</button>` : `<p class="muted">تغيير البريد الإلكتروني غير متوفر حاليًا (خدمة البريد غير مفعّلة بعد).</p>`}
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0">كلمة السر</div>
      <div class="field"><label>كلمة السر الحالية</label><input id="ac-pw-old" placeholder="••••••••" type="password" autocomplete="current-password" /></div>
      <div class="field"><label>كلمة السر الجديدة (8 أحرف على الأقل)</label><input id="ac-pw-new" placeholder="8 أحرف على الأقل" type="password" autocomplete="new-password" /></div>
      <div class="field"><label>أعد كتابة الجديدة</label><input id="ac-pw-new2" placeholder="••••••••" type="password" autocomplete="new-password" /></div>
      <button class="btn small" onclick="acctChangePassword()">تغيير كلمة السر</button>
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0">رقم الهاتف</div>
      <div class="field"><input id="ac-phone" inputmode="tel" dir="ltr" placeholder="+963 9xx xxx xxx" value="${esc(p.phone || "")}" /></div>
      <button class="btn small" onclick="acctSavePhone()">حفظ</button>
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0">بلدي ومدينتي</div>
      <p class="muted">يؤثر على الأسعار والضريبة في الفواتير.</p>
      <div class="field"><label>البلد</label>
        <select id="ac-country" onchange="acctPickProfileCountry(this.value)">${opt("", "— اختر —", p.countryCode)}${a.countries.map((c) => opt(c.isoCode2, unitName(c), p.countryCode)).join("")}</select></div>
      ${(a.regions || []).length ? `<div class="field"><label>المحافظة</label>
        <select id="ac-region" onchange="acctPickProfileRegion(this.value)">${opt("", "— اختر —", a.regionId)}${a.regions.map((c) => opt(c.id, unitName(c), a.regionId)).join("")}</select></div>` : ""}
      <div class="field"><label>المدينة</label>
        <select id="ac-city">${opt("", "— اختر —", p.cityId)}${a.cities.map((c) => opt(c.id, unitName(c), p.cityId)).join("")}</select></div>
      <button class="btn small outline" style="margin-bottom:10px" onclick="cityGateReopen()">🔎 ${esc(t("city.search"))}</button>
      <div class="field"><label>الرقم الضريبي (اختياري)</label><input id="ac-vat" placeholder="مثال: DE123456789" dir="ltr" value="${esc(p.vatNumber || "")}" /></div>
      <button class="btn small" onclick="acctSaveLocation()">حفظ</button>
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0">عناويني</div>
      ${a.addresses.length ? a.addresses.map((ad) => `
        <div style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="title-line"><strong>${esc(LABELS[ad.label] || "عنوان")}</strong>${ad.isDefault ? `<span class="badge success">الأساسي</span>` : ""}</div>
          <p class="muted">${esc([ad.street, ad.buildingNumber, ad.area && unitName(ad.area), ad.city && unitName(ad.city), ad.region && unitName(ad.region), unitName(ad.country)].filter(Boolean).join("، "))}</p>
          <div class="row">
            ${ad.isDefault ? "" : `<button class="btn small outline" onclick="acctDefaultAddress('${ad.id}')">اجعله الأساسي</button>`}
            <button class="btn small outline" onclick="acctDeleteAddress('${ad.id}')">حذف</button>
          </div>
        </div>`).join("") : `<p class="muted">لا توجد لديك عناوين محفوظة</p>`}
      ${f ? `
        <div class="divider"></div>
        <div class="field"><label>النوع</label>
          <select id="ad-label">${["HOME", "WORK", "OTHER"].map((k) => opt(k, LABELS[k], f.label)).join("")}</select></div>
        <div class="field"><label>البلد</label>
          <select id="ad-country" onchange="acctAddrPick('country', this.value)">${opt("", "— اختر —", f.countryId)}${a.allCountries.map((c) => opt(c.id, unitName(c), f.countryId)).join("")}</select></div>
        ${f.regions.length ? `<div class="field"><label>المحافظة / المنطقة</label>
          <select id="ad-region" onchange="acctAddrPick('region', this.value)">${opt("", "— اختر —", f.regionId)}${f.regions.map((u) => opt(u.id, unitName(u), f.regionId)).join("")}</select></div>` : ""}
        ${f.cities.length ? `<div class="field"><label>المدينة</label>
          <select id="ad-city" onchange="acctAddrPick('city', this.value)">${opt("", "— اختر —", f.cityId)}${f.cities.map((u) => opt(u.id, unitName(u), f.cityId)).join("")}</select></div>` : ""}
        ${f.areas.length ? `<div class="field"><label>الحي</label>
          <select id="ad-area" onchange="acctAddrPick('area', this.value)">${opt("", "— اختر —", f.areaId)}${f.areas.map((u) => opt(u.id, unitName(u), f.areaId)).join("")}</select></div>` : ""}
        <div class="field"><label>الشارع</label><input id="ad-street" placeholder="مثال: شارع الثورة" value="${esc(f.street)}" /></div>
        <div class="row">
          <div class="field"><label>رقم البناء</label><input id="ad-building" placeholder="مثال: 12" value="${esc(f.buildingNumber)}" /></div>
          <div class="field"><label>الرمز البريدي</label><input id="ad-postal" placeholder="مثال: 10115" dir="ltr" value="${esc(f.postalCode)}" /></div>
        </div>
        <label class="switch-row"><input id="ad-default" type="checkbox" ${f.isDefault ? "checked" : ""} /><span>اجعله عنواني الأساسي</span></label>
        <div class="row">
          <button class="btn small" onclick="acctSaveAddress()">حفظ العنوان</button>
          <button class="btn small outline" onclick="S._acct.addr=null;render()">إلغاء</button>
        </div>` : `<div style="height:8px"></div><button class="btn small" onclick="acctNewAddress()">➕ إضافة عنوان</button>`}
    </div>
  `;
}

async function loadAccount() {
  const [me, addresses, countries, auth] = await Promise.all([api("GET", "/profile/me"), api("GET", "/addresses"), api("GET", "/geo/countries"), api("GET", "/auth/me")]);
  if (!me.ok) { S._acct = null; return render(); }
  const list = countries.ok ? countries.data : [];
  S._acct = { loading: false, emailDelivery: auth.ok && !!auth.data.emailDeliveryEnabled, profile: me.data, addresses: addresses.ok ? addresses.data : [], countries: list, allCountries: list, cities: [], addr: null };
  await acctLoadCities(me.data.countryCode);
  render();
}

/** The governorates of the country, and the cities of the chosen governorate (the saved city's governorate is found from its parent). */
async function acctLoadCities(isoCode) {
  const a = S._acct;
  const country = a.countries.find((c) => c.isoCode2 === isoCode);
  a.regions = [];
  a.cities = [];
  if (!country) return;
  const regions = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "REGION" }));
  if (regions.ok && regions.data.length) {
    a.regions = regions.data;
    if (a.profile && a.profile.cityId && !a.regionId) {
      const city = await api("GET", "/geo/units/" + a.profile.cityId);
      if (city.ok && city.data.parentId) a.regionId = city.data.parentId;
    }
    if (a.regionId) {
      const cities = await api("GET", "/geo/units?" + new URLSearchParams({ parentId: a.regionId, level: "CITY" }));
      if (cities.ok) a.cities = cities.data;
    }
    return;
  }
  const cities = await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "CITY" }));
  if (cities.ok) a.cities = cities.data;
}

function acctDone(message, error) {
  S._acct.msg = message || null;
  S._acct.err = error || null;
  render();
  window.scrollTo(0, 0);
}

async function acctChangePassword() {
  const current = qs("ac-pw-old").value, next = qs("ac-pw-new").value, again = qs("ac-pw-new2").value;
  if (!current || !next) return acctDone(null, "اكتب كلمة السر الحالية والجديدة");
  if (next.length < 8) return acctDone(null, "يجب أن تكون كلمة السر الجديدة 8 أحرف على الأقل");
  if (next !== again) return acctDone(null, "كلمتا السر الجديدتان غير متطابقتين");
  // a wrong current password answers 401 like an expired session, so call fetch directly and keep the visitor signed in
  const res = await fetch(API_BASE + "/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept-Language": LANG, Authorization: "Bearer " + S.token },
    body: JSON.stringify({ currentPassword: current, newPassword: next }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return acctDone(null, res.status === 401 ? "كلمة السر الحالية غير صحيحة" : errMsg(data, "تعذّر تغيير كلمة السر"));
  if (data.token) S.token = data.token, localStorage.setItem("dlk_token", data.token); // this device stays signed in
  S._acct = null;
  S._acct = { loading: true, addr: null, msg: "تم تغيير كلمة السر ✅" };
  loadAccount().then(() => { S._acct.msg = "تم تغيير كلمة السر ✅"; render(); });
  render();
}

async function acctChangeEmail() {
  const newEmail = qs("ac-newemail").value.trim();
  const password = qs("ac-email-pw").value;
  if (!newEmail || !password) return acctDone(null, "اكتب البريد الإلكتروني الجديد وكلمة السر");
  const { ok, data } = await api("POST", "/auth/change-email", { newEmail, password });
  if (!ok) return acctDone(null, errMsg(data, "تعذّر طلب تغيير البريد الإلكتروني"));
  acctDone(data.message || "أرسلنا رابط التأكيد إلى البريد الجديد");
}

async function acctSavePhone() {
  const { ok, data } = await api("PATCH", "/profile/me", { phone: qs("ac-phone").value.trim() });
  if (!ok) return acctDone(null, errMsg(data, "تعذّر حفظ الرقم"));
  S._acct.profile = data;
  acctDone("تم حفظ الرقم ✅");
}

async function acctPickProfileCountry(isoCode) {
  S._acct.profile.countryCode = isoCode || null;
  S._acct.profile.cityId = null;
  S._acct.regionId = null;
  await acctLoadCities(isoCode);
  render();
}

async function acctPickProfileRegion(regionId) {
  const a = S._acct;
  a.regionId = regionId || null;
  a.profile.cityId = null;
  a.cities = [];
  if (regionId) {
    const { ok, data } = await api("GET", "/geo/units?" + new URLSearchParams({ parentId: regionId, level: "CITY" }));
    if (ok) a.cities = data;
  }
  render();
}

async function acctSaveLocation() {
  const countryCode = qs("ac-country").value || null;
  const cityId = qs("ac-city").value || null;
  const vatNumber = qs("ac-vat").value.trim() || null;
  const { ok, data } = await api("PATCH", "/profile/me", { countryCode, cityId, vatNumber });
  if (!ok) return acctDone(null, errMsg(data, "تعذّر الحفظ"));
  S._acct.profile = data;
  S._store = null; // another country: another shops list and another money
  S._resp = null; // the auto-responder channels depend on the country
  loadMarket();
  acctDone("تم الحفظ ✅");
}

/* ---- addresses ---- */

function acctNewAddress() {
  const a = S._acct;
  a.addr = { label: "HOME", countryId: "", regionId: "", cityId: "", areaId: "", regions: [], cities: [], areas: [], street: "", buildingNumber: "", postalCode: "", isDefault: a.addresses.length === 0 };
  render();
}

/** One step down the place pickers: choosing a country loads its governorates, a governorate its cities, a city its areas. */
async function acctAddrPick(level, id) {
  const f = S._acct.addr;
  f.street = qs("ad-street") ? qs("ad-street").value : f.street;
  f.buildingNumber = qs("ad-building") ? qs("ad-building").value : f.buildingNumber;
  f.postalCode = qs("ad-postal") ? qs("ad-postal").value : f.postalCode;
  f.isDefault = qs("ad-default") ? qs("ad-default").checked : f.isDefault;
  f.label = qs("ad-label") ? qs("ad-label").value : f.label;
  const units = async (params) => { const { ok, data } = await api("GET", "/geo/units?" + new URLSearchParams(params)); return ok ? data : []; };
  if (level === "country") {
    Object.assign(f, { countryId: id, regionId: "", cityId: "", areaId: "", regions: id ? await units({ countryId: id, level: "REGION" }) : [], cities: [], areas: [] });
  } else if (level === "region") {
    Object.assign(f, { regionId: id, cityId: "", areaId: "", cities: id ? await units({ parentId: id }) : [], areas: [] });
  } else if (level === "city") {
    Object.assign(f, { cityId: id, areaId: "", areas: id ? await units({ parentId: id }) : [] });
  } else {
    f.areaId = id;
  }
  render();
}

async function acctSaveAddress() {
  const f = S._acct.addr;
  const body = {
    countryId: f.countryId,
    label: qs("ad-label").value,
    street: qs("ad-street").value.trim() || undefined,
    buildingNumber: qs("ad-building").value.trim() || undefined,
    postalCode: qs("ad-postal").value.trim() || undefined,
    isDefault: qs("ad-default").checked,
  };
  if (!body.countryId) return acctDone(null, "اختر البلد");
  if (f.regionId) body.regionId = f.regionId;
  if (f.cityId) body.cityId = f.cityId;
  if (f.areaId) body.areaId = f.areaId;
  const { ok, data } = await api("POST", "/addresses", body);
  if (!ok) return acctDone(null, errMsg(data, "تعذّر حفظ العنوان"));
  const list = await api("GET", "/addresses");
  S._acct.addresses = list.ok ? list.data : S._acct.addresses;
  S._acct.addr = null;
  acctDone("تم حفظ العنوان ✅");
}

async function acctDefaultAddress(id) {
  const { ok, data } = await api("PATCH", "/addresses/" + id, { isDefault: true });
  if (!ok) return acctDone(null, errMsg(data, "تعذّر التنفيذ"));
  const list = await api("GET", "/addresses");
  if (list.ok) S._acct.addresses = list.data;
  acctDone("تم ✅");
}

async function acctDeleteAddress(id) {
  if (!confirm("حذف هذا العنوان؟")) return;
  const { ok, data } = await api("DELETE", "/addresses/" + id);
  if (!ok) return acctDone(null, errMsg(data, "تعذّر الحذف"));
  S._acct.addresses = S._acct.addresses.filter((a) => a.id !== id);
  acctDone("تم الحذف ✅");
}

function screenProfileEdit() {
  if (S._profile == null) { S._profile = {}; loadProfile(); }
  if (S._profile.failed) return backRow() + `<div class="error-banner">تعذّر تحميل ملفك الشخصي — جرّب لاحقًا</div>`;
  if (!S._profile.id) return backRow() + spinner();
  const p = S._profile;
  return `
    ${backRow()}
    <h1 class="screen-title">ملفي الشخصي</h1>
    <div style="text-align:center;margin:8px 0 16px">
      <div style="display:flex;justify-content:center">${avatarHtml(p.avatarUrl, p.fullName, "huge")}</div>
      <div class="row" style="justify-content:center;gap:8px;margin-top:12px">
        <label class="btn small outline" style="width:auto;cursor:pointer">📷 ${p.avatarUrl ? "تغيير الصورة" : "إضافة صورة"}<input type="file" accept="image/*" hidden onchange="uploadAvatar(this.files[0])" /></label>
        ${p.avatarUrl ? `<button class="btn small outline" style="width:auto" onclick="removeAvatar()">حذف الصورة</button>` : ""}
      </div>
    </div>
    <div class="field"><label>الاسم</label><input id="pf-name" placeholder="مثال: أحمد محمد" value="${esc(p.fullName || "")}" /></div>
    <div class="field"><label>نبذة عنك أو عن محلك (تظهر للزبائن وعلى الفواتير)</label><textarea id="pf-bio" placeholder="نبذة قصيرة عنك، مثال: أحب اكتشاف المحلات الجديدة" rows="4" maxlength="500">${esc(p.bio || "")}</textarea></div>
    ${errorBanner()}
    <button class="btn" onclick="saveProfile()">حفظ</button>
    ${p.msg ? `<p class="muted" style="text-align:center;margin-top:8px">${esc(p.msg)}</p>` : ""}
  `;
}

function snapshotProfile() {
  const p = S._profile;
  if (qs("pf-name")) p.fullName = qs("pf-name").value;
  if (qs("pf-bio")) p.bio = qs("pf-bio").value;
}

async function saveProfile() {
  snapshotProfile();
  const p = S._profile;
  S.error = null;
  const { ok, data } = await api("PATCH", "/profile/me", { fullName: (p.fullName || "").trim(), bio: (p.bio || "").trim() || null });
  if (ok) S._profile = { ...data, msg: "✅ تم حفظ ملفك الشخصي" };
  else { S.error = errMsg(data, "تعذّر الحفظ"); }
  render();
}

// The photo is cropped to a centred square and shrunk to 512px before it is uploaded.
// (Read as a data: URL — the page's CSP allows data: images but not blob: ones.)
function squareJpeg(file, size) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode"));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.86);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadAvatar(file) {
  if (!file) return;
  snapshotProfile();
  S.error = null;
  try {
    const blob = await squareJpeg(file, 512);
    const res = await fetch(API_BASE + "/profile/avatar", {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", Authorization: "Bearer " + S.token },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) S._profile = { ...S._profile, ...data, msg: "✅ تم حفظ الصورة" };
    else S.error = errMsg(data, "تعذّر رفع الصورة");
  } catch (e) {
    S.error = "تعذّرت قراءة الصورة — جرّب صورة أخرى";
  }
  render();
}

async function removeAvatar() {
  snapshotProfile();
  const { ok, data } = await api("DELETE", "/profile/avatar");
  if (ok) S._profile = { ...S._profile, ...data, msg: "" };
  render();
}

/* ================= PRINTABLE DOCUMENTS (invoice, receipt, ...) → PDF ================= */

// The server builds the document (with the issuing account's name + photo). It is shown through the
// browser's own print engine, which shapes Arabic correctly; choose "Save as PDF" to get the file.
async function exportDocument(path) {
  // The document opens in its own window (opened in the click's own turn, so it is not blocked): it carries a visible
  // "print / save as PDF" button and tries the print dialog by itself. When no window can be opened, the page prints it.
  const win = window.open("", "_blank");
  if (win) win.document.write(`<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:32px;text-align:center">${esc(t("doc.loading"))}</body>`);
  let res;
  try { res = await fetch(API_BASE + path, { headers: { Authorization: "Bearer " + S.token, "Accept-Language": LANG } }); } catch (e) { if (win) win.close(); return toast("تعذّر الاتصال بالخادم"); }
  if (!res.ok) { if (win) win.close(); return toast("تعذّر تجهيز المستند"); }
  const html = await res.text();
  if (win) {
    const bar = `<div class="no-print" style="position:sticky;top:0;z-index:5;padding:10px;background:#222;text-align:center"><button onclick="window.print()" style="padding:10px 22px;border:0;border-radius:8px;background:#f48050;color:#fff;font:700 15px sans-serif;cursor:pointer">🖨️ ${esc(t("doc.print"))}</button></div><style>@media print{.no-print{display:none!important}}</style>`;
    win.document.open();
    win.document.write(html.replace(/<body([^>]*)>/i, (m) => m + bar));
    win.document.close();
    win.document.title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "DALILACOM";
    setTimeout(() => { try { win.focus(); win.print(); } catch (e) {} }, 700);
    return;
  }
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const root = document.getElementById("print-root");
  root.innerHTML = "";
  const style = document.createElement("style");
  style.textContent = parsed.querySelector("style").textContent;
  root.appendChild(style);
  root.appendChild(document.importNode(parsed.querySelector(".doc"), true));
  const previousTitle = document.title;
  document.title = parsed.title; // becomes the default file name of the saved PDF
  await Promise.all([...root.querySelectorAll("img")].map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
  const cleanup = () => { root.innerHTML = ""; document.title = previousTitle; window.removeEventListener("afterprint", cleanup); };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

/* ================= SECTIONS BROWSER, CATEGORY PICKER, LANGUAGE ================= */

// id -> { node, parent } for a category tree (sections > professions > specialties).
function indexTree(tree) {
  const map = new Map();
  const walk = (nodes, parent) => nodes.forEach((n) => { map.set(n.id, { node: n, parent }); walk(n.children || [], n); });
  walk(tree || [], null);
  return map;
}
function catIndex() { return indexTree(discoverState().categories); }

// The category's name in the current language (the places API returns the base Arabic name).
function catName(category) {
  if (!category) return "";
  const hit = catIndex().get(category.id);
  return hit ? hit.node.name : category.name;
}

function openBrowse() { discoverState().browse = { trail: [] }; render(); }
function closeBrowse() { discoverState().browse = null; render(); }
function browseInto(id) { discoverState().browse.trail.push(id); render(); }
function browseBack() {
  const b = discoverState().browse;
  if (b.trail.length) { b.trail.pop(); render(); } else closeBrowse();
}
function selectCategory(id) {
  const d = discoverState();
  d.categoryId = id; d.browse = null; d.query = ""; d.suggest = null; d.showSuggest = false;
  searchMerchants();
}

function browseHtml(d) {
  if (!d.browse) return "";
  const index = catIndex();
  const currentId = d.browse.trail[d.browse.trail.length - 1];
  const current = currentId ? index.get(currentId) : null;
  const nodes = current ? current.node.children || [] : d.categories;
  const crumbs = d.browse.trail.map((id) => index.get(id) && index.get(id).node.name).filter(Boolean);
  const tile = (n) => {
    const hasKids = (n.children || []).length > 0;
    return `<button class="browse-tile ${n.merchantCount ? "" : "empty"}" onclick="${hasKids ? `browseInto('${n.id}')` : `selectCategory('${n.id}')`}">
      <span class="bt-ico">${esc(n.icon || "📍")}</span>
      <span class="bt-name">${esc(n.name)}</span>
      <span class="bt-count">${n.merchantCount ? esc(t("browse.count", { n: n.merchantCount })) : esc(t("browse.soon"))}${hasKids ? " ›" : ""}</span>
    </button>`;
  };
  return `
    <div class="browse">
      <div class="browse-head">
        <button class="browse-back" onclick="browseBack()">${esc(t("browse.back"))}</button>
        <div class="browse-title">${esc(crumbs.length ? crumbs.join(" › ") : t("browse.title"))}</div>
        <button class="browse-x" title="${esc(t("browse.close"))}" onclick="closeBrowse()">✕</button>
      </div>
      <div class="browse-body">
        ${current ? `<button class="browse-all" onclick="selectCategory('${current.node.id}')">${esc(current.node.icon || "")} ${esc(t("browse.all", { name: current.node.name }))} <span class="muted">· ${esc(t("browse.count", { n: current.node.merchantCount }))}</span></button>` : ""}
        <div class="browse-grid">${nodes.map(tile).join("")}</div>
      </div>
    </div>`;
}

// The quick filter row: a button for the full browser, the chosen category (removable), then the sections.
function categoryChipsHtml(d) {
  const index = catIndex();
  const picked = d.categoryId ? index.get(d.categoryId) : null;
  const pickedChip = picked
    ? `<button class="chip active" onclick="onDiscoverReset()">${esc(picked.node.icon || "")} ${esc(picked.node.name)} ✕</button>`
    : "";
  const sections = d.categories
    .filter((c) => !picked || c.id !== picked.node.id)
    .map((c) => `<button class="chip ${d.categoryId === c.id ? "active" : ""}" onclick="onDiscoverCategory('${c.id}')">${esc(c.icon || "")} ${esc(c.name)}</button>`)
    .join("");
  return `<button class="chip" onclick="openBrowse()">${esc(t("filter.sections"))}</button>${pickedChip}${sections}`;
}

// Section > profession > specialty as cascading selects, for the merchant forms. `pick(id)` receives the
// most specific choice made so far ('' when cleared).
/** Is the chosen profession one that works online (the shop then needs no place on the map)? */
function catIsOnline(tree, id) {
  const e = id ? indexTree(tree).get(id) : null;
  return !!(e && e.node.online);
}

let _catTimer = null;
/** Types a few letters of the profession: the closest professions appear at once, with where each one sits. */
function catSearch(q, pick) {
  clearTimeout(_catTimer);
  const box = document.getElementById("cat-hits");
  if (!box) return;
  if (q.trim().length < 2) { box.innerHTML = ""; return; }
  _catTimer = setTimeout(async () => {
    const { ok, data } = await api("GET", "/categories/search?q=" + encodeURIComponent(q.trim()) + "&lang=" + LANG);
    const el = document.getElementById("cat-hits");
    if (!el) return;
    el.innerHTML = ok && data.length
      ? data.map((h) => `<button type="button" class="cat-hit" onclick="catPickHit('${pick}','${h.id}')"><span>${esc((h.icon ? h.icon + " " : "") + h.name)}</span><small>${esc(h.path)}</small></button>`).join("")
      : `<p class="muted" style="margin:6px 0">${esc(t("cat.noHit"))}</p>`;
  }, 250);
}
function catPickHit(pick, id) { window[pick](id); }

/* ---- the category a product is filed under (not the shop's profession): search first, then browse, or add one ---- */

function pcatEnsure() {
  const c = S._pcat;
  if (c && c.lang === LANG && (c.tree.length || c.loading)) return;
  S._pcat = { lang: LANG, tree: [], loading: true, path: [], q: "", adding: false, addName: "", error: null };
  api("GET", "/product-categories?lang=" + LANG).then((r) => { S._pcat.tree = r.ok ? r.data : []; S._pcat.loading = false; render(); });
}

function pcatPath(id) {
  const index = indexTree(S._pcat.tree);
  const names = [];
  for (let cur = index.get(id); cur; cur = cur.parent ? index.get(cur.parent.id) : null) names.unshift(cur.node.name);
  return names.join(" › ");
}

let _pcatTimer = null;
function pcatSearch(q, pick) {
  clearTimeout(_pcatTimer);
  const box = document.getElementById("pc-hits");
  if (!box) return;
  if (q.trim().length < 2) { box.innerHTML = ""; return; }
  _pcatTimer = setTimeout(async () => {
    const { ok, data } = await api("GET", "/product-categories/search?q=" + encodeURIComponent(q.trim()) + "&lang=" + LANG);
    const el = document.getElementById("pc-hits");
    if (!el) return;
    el.innerHTML = ok && data.length
      ? data.map((h) => `<button type="button" class="cat-hit" onclick="pcatPick('${pick}','${h.id}')"><span>${esc((h.icon ? h.icon + " " : "") + h.name)}</span><small>${esc(h.path)}</small></button>`).join("")
      : `<p class="muted" style="margin:6px 0">${esc(t("pc.noHit"))}</p>`;
  }, 250);
}

/** Choosing a category also opens it, so its sub-categories can narrow it down. */
function pcatPick(pick, id) {
  const index = indexTree(S._pcat.tree);
  const path = [];
  for (let cur = index.get(id); cur; cur = cur.parent ? index.get(cur.parent.id) : null) path.unshift(cur.node.id);
  S._pcat.path = path;
  S._pcat.error = null;
  window[pick](id);
}

function pcatDrill(pick, id) { if (id) pcatPick(pick, id); else { S._pcat.path = []; render(); } }

function pcatPickerHtml(selectedId, pick) {
  pcatEnsure();
  const c = S._pcat;
  if (c.loading) return spinner();
  const index = indexTree(c.tree);
  const here = c.path.length ? index.get(c.path[c.path.length - 1]) : null;
  const level = here ? here.node.children || [] : c.tree;
  const crumbs = [`<button type="button" class="link-btn" onclick="pcatDrill('${pick}',null)">${esc(t("pc.all"))}</button>`, ...c.path.map((id) => `<button type="button" class="link-btn" onclick="pcatDrill('${pick}','${id}')">${esc(index.get(id).node.name)}</button>`)].join(" › ");
  return `
    <div class="field cat-search"><label>${esc(t("pc.search"))}</label>
      <input id="pc-q" type="search" autocomplete="off" placeholder="${esc(t("pc.searchPh"))}" oninput="pcatSearch(this.value,'${pick}')" />
      <div id="pc-hits" class="cat-hits"></div></div>
    ${selectedId && index.get(selectedId) ? `<div class="info-banner">✓ ${esc(pcatPath(selectedId))}</div>` : ""}
    <div class="muted" style="font-size:12px;margin:4px 0">${esc(t("pc.browse"))}</div>
    <div class="muted" style="font-size:13px;margin-bottom:6px">${crumbs}</div>
    <div class="chip-row" style="flex-wrap:wrap">${level.map((n) => `<button type="button" class="chip ${selectedId === n.id ? "active" : ""}" onclick="pcatPick('${pick}','${n.id}')">${esc((n.icon ? n.icon + " " : "") + n.name)}</button>`).join("")}</div>
    <div class="cat-suggest">
      <button type="button" class="link-btn" onclick="S._pcat.adding=!S._pcat.adding;render()">+ ${esc(t("pc.add"))}</button>
      ${c.adding ? `
        <p class="muted" style="margin:6px 0">${esc(here ? t("pc.addUnder", { name: here.node.name }) : t("pc.addNeed"))}</p>
        ${here ? `<input id="pc-add" value="${esc(c.addName)}" maxlength="40" placeholder="${esc(t("pc.addPh"))}" oninput="S._pcat.addName=this.value" />
        <button type="button" class="btn small" style="margin-top:6px" onclick="pcatAdd('${pick}')">${esc(t("pc.addSend"))}</button>` : ""}
        ${c.error ? `<div class="error-banner">${esc(c.error)}</div>` : ""}` : ""}
    </div>`;
}

async function pcatAdd(pick) {
  const c = S._pcat;
  const parentId = c.path[c.path.length - 1];
  const name = (c.addName || "").trim();
  if (name.length < 2) { c.error = t("pc.addShort"); return render(); }
  const { ok, data } = await api("POST", "/product-categories", { name, parentId });
  if (!ok) { c.error = errMsg(data, t("pc.addFailed")); return render(); }
  c.addName = ""; c.adding = false; c.error = null;
  const r = await api("GET", "/product-categories?lang=" + LANG);
  if (r.ok) c.tree = r.data;
  toast(t("pc.added"));
  pcatPick(pick, data.id);
}

/** "I could not find my profession": the shop writes it, picks the closest one below, and the admin decides. */
function catSuggestHtml(onSend) {
  return `
    <div class="cat-suggest">
      <button type="button" class="link-btn" onclick="S._catSugOpen=!S._catSugOpen;render()">${esc(t("cat.notFound"))}</button>
      ${S._catSugOpen ? `
        <input id="cat-sug" value="${esc(S._catSug || "")}" maxlength="60" placeholder="${esc(t("cat.sugPh"))}" oninput="S._catSug=this.value" />
        <p class="muted" style="margin:6px 0">${esc(t("cat.sugNote"))}</p>
        ${onSend ? `<button type="button" class="btn small" onclick="${onSend}">${esc(t("cat.sugSend"))}</button>` : ""}` : ""}
    </div>`;
}

function categoryPickerHtml(tree, selectedId, pick, onSend) {
  const index = indexTree(tree);
  const chain = [];
  for (let e = selectedId ? index.get(selectedId) : null; e; e = e.parent ? index.get(e.parent.id) : null) chain.unshift(e.node);
  const labels = ["picker.section", "picker.profession", "picker.specialty"];
  let options = tree || [];
  let parentId = "";
  let html = "";
  for (let depth = 0; depth < 3 && options.length; depth++) {
    const chosen = chain[depth];
    html += `<div class="field"><label>${esc(t(labels[depth]))}</label>
      <select class="cat-select" onchange="${pick}(this.value || '${parentId}')">
        <option value="">${esc(t("picker.choose"))}</option>
        ${options.map((n) => `<option value="${n.id}" ${chosen && chosen.id === n.id ? "selected" : ""}>${esc((n.icon ? n.icon + " " : "") + n.name)}</option>`).join("")}
      </select></div>`;
    if (!chosen) break;
    parentId = chosen.id;
    options = chosen.children || [];
  }
  const search = `<div class="field cat-search"><label>${esc(t("cat.search"))}</label>
    <input id="cat-q" type="search" autocomplete="off" placeholder="${esc(t("cat.searchPh"))}" oninput="catSearch(this.value,'${pick}')" />
    <div id="cat-hits" class="cat-hits"></div></div>`;
  return search + `<div class="muted" style="font-size:12px;margin:-4px 0 6px">${esc(t("cat.orBrowse"))}</div>` + html + catSuggestHtml(onSend);
}

// the menu is open for the page it was opened on only, so it never stays behind when the visitor moves on
const langMenuKey = () => S.screen + ":" + S.homeTab;
function toggleLangMenu() { S._langMenu = S._langMenu === langMenuKey() ? false : langMenuKey(); render(); }
function langMenuHtml(extra) {
  if (S._langMenu !== langMenuKey()) return "";
  return `<div class="lang-menu${extra || ""}">${Object.keys(LANGS).map((code) => `<button class="${code === LANG ? "active" : ""}" onclick="setLang('${code}')">${esc(langName(code))} <small>${esc(code.toUpperCase())}</small></button>`).join("")}</div>`;
}

function setLang(code) {
  if (!LANGS[code]) return;
  LANG = code;
  try { localStorage.setItem("dlk_lang", code); } catch (e) {}
  applyLang();
  S._langMenu = false;
  saveAccountLanguage();
  if (S._discover) {
    S._discover.suggest = null;
    loadCategories().then(() => render()); // names come back in the new language
  }
  render();
}

/* ================= PRICING PAGE ================= */

/** What a plan costs, in US dollars. */
function planPriceText(plan) {
  return plan.priceCredits === null ? t("pricing.notPriced") : plan.priceCredits === 0 ? t("pricing.free") : usd(plan.priceCredits);
}

function planCardHtml(plan, credit, action) {
  return `<div class="card plan-card">
    <div class="title-line"><strong>${esc(plan.name)}</strong><span class="price">${plan.discountPercent > 0 && plan.originalPriceCredits ? `<s class="muted" style="font-weight:400;margin-inline-end:6px">${esc(usd(plan.originalPriceCredits))}</s>` : ""}${esc(planPriceText(plan, credit))}</span></div>
    ${plan.discountPercent > 0 ? `<div style="margin:4px 0"><span class="badge success">${esc(t("pricing.discountOff", { n: plan.discountPercent }))}</span>${plan.discountEndsAt ? ` <span class="muted">${esc(t("pricing.offerUntil", { date: String(plan.discountEndsAt).slice(0, 10) }))}</span>` : ""}</div>` : ""}
    ${plan.description ? `<p class="muted" style="margin:2px 0 6px">${esc(plan.description)}</p>` : ""}
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin:6px 0">
      <span class="badge neutral">${esc(planPeriodLabel(plan.durationDays))}</span>
      ${plan.trialDays > 0 ? `<span class="badge success">${esc(t("pricing.trial", { n: plan.trialDays }))}</span>` : ""}
      ${plan.priceFrom === "country" ? `<span class="badge info">${esc(t("pricing.yourCountry"))}</span>` : ""}
      ${plan.monthlyBroadcastLimit ? `<span class="badge neutral">${esc(t("pricing.broadcasts", { n: plan.monthlyBroadcastLimit }))}</span>` : ""}
      ${plan.monthlyPostLimit ? `<span class="badge neutral">${esc(t("pricing.posts", { n: plan.monthlyPostLimit }))}</span>` : ""}
    </div>
    ${plan.features.length ? `<ul class="plan-features">${plan.features.map((f) => `<li class="${f.included ? "" : "off"}">${f.included ? "\u2714" : "\u2718"} ${esc(f.text)}</li>`).join("")}</ul>` : ""}
    ${action ? `<button class="btn small" ${S.busy ? "disabled" : ""} onclick="${action.fn}('${plan.id}')">${esc(action.label)}</button>` : ""}
  </div>`;
}

/**
 * A service's own welcome: what it is, the free period and the price after it, then the plans. "Continue" starts the
 * free period (the server grants it once per account); when it ends the person renews from the same plans.
 */
function serviceIntroHtml(plans, credit, kind, fn) {
  if (!plans.length) return `<div class="empty-state">${esc(t("pricing.empty"))}</div>`;
  const lead = plans.find((p) => p.trialDays > 0) || plans[0];
  const price = planPriceText(lead, credit);
  const line = lead.trialDays > 0
    ? t("intro.trial", { n: lead.trialDays, price, every: planEvery(lead.durationDays) })
    : t("intro.noTrial", { price, every: planEvery(lead.durationDays) });
  return `
    <div class="card intro-card">
      <h2>${esc(t(`intro.${kind}.title`))}</h2>
      <p>${esc(t(`intro.${kind}.body`))}</p>
      <p><strong>${esc(line)}</strong></p>
      ${lead.trialDays > 0 ? `<p class="muted">${esc(t("intro.afterContinue"))}</p>` : ""}
    </div>
    ${plans.map((plan) => planCardHtml(plan, credit, plan.priceCredits === null ? null : { fn, label: t(plan.trialDays > 0 ? "intro.continue" : "pricing.subscribe") })).join("")}`;
}

/** The card's own renewal page: only the membership plans, nothing else. */
function openRenew() {
  S._pricing = null;
  go("pricing");
}

function screenPricing() {
  if (!S._pricing) { S._pricing = { loading: true }; loadPricing(); }
  const p = S._pricing;
  const header = `${backRow()}<h1 class="screen-title">${esc(t("pricing.renewTitle"))}</h1><p class="screen-sub">${esc(t("pricing.renewSub"))}</p>`;
  if (p.loading) return header + spinner();
  const group = ((p.catalog && p.catalog.services) || []).find((g) => g.service === "MEMBERSHIP");
  if (!group || !group.plans.length) return header + `<div class="empty-state">${esc(t("pricing.empty"))}</div>`;
  const credit = p.catalog.creditName;
  return header + group.plans.map((plan) => planCardHtml(plan, credit, plan.source === "catalog" && plan.priceCredits !== null ? { fn: "subscribeFromPricing", label: t("pricing.renew") } : null)).join("") + errorBanner();
}

/** A plan name written for two languages ("عربي | English") shows only the one for the app's language, never both in one line. */
function planNameInLang(name) {
  if (!name || !String(name).includes("|")) return name;
  const parts = String(name).split("|").map((x) => x.trim());
  return LANG === "ar" ? parts[0] : parts[parts.length - 1];
}

function screenAllPlans() {
  if (!S._allPlans) { S._allPlans = { loading: true }; loadAllPlans(); }
  const state = S._allPlans;
  const head = `${backRow()}<h1 class="screen-title">${esc(t("plans.title"))}</h1><p class="screen-sub">${esc(t("plans.subtitle"))}</p>`;
  if (state.loading) return head + spinner();
  if (!state.catalog) return head + `<div class="empty-state">${esc(t("plans.failed"))}</div>`;
  const groups = (state.catalog.services || []).map(group => `<section class="card"><h2 class="section-title">${esc(t(`service.${group.service}`))}</h2>${group.plans.map(p => `<article class="card" style="margin:10px 0"><h3>${esc(p.name)}</h3><p class="muted">${esc(p.description || "")}</p><strong>${p.cashAmountCents === 0 ? esc(t("plans.free")) : p.priceCredits != null ? esc(usd(p.priceCredits)) : esc(fmt(p.cashAmountCents, p.currency))}</strong><p class="muted">${p.durationDays} ${esc(t("plans.days"))}${p.trialDays ? ` · ${p.trialDays} ${esc(t("plans.trialDays"))}` : ""}</p><ul>${(p.features || []).map(f => `<li>${esc(f.text)}</li>`).join("")}</ul>${p.trialDays ? `<button class="btn" onclick="startServicePlan('${esc(p.id)}','${esc(p.service)}','${esc(p.source)}',${p.cashAmountCents === 0},${p.trialDays})">${esc(t("plans.startTrial"))}</button>` : p.cashAmountCents === 0 ? `<button class="btn" onclick="startServicePlan('${esc(p.id)}','${esc(p.service)}','${esc(p.source)}',true,0)">${esc(t("plans.subscribe"))}</button>` : `<button class="btn" onclick="openPlanPay('${esc(p.id)}')">${esc(t("plans.subscribe"))}</button>`}</article>`).join("")}</section>`).join("");
  const active = (state.subscriptions || []).map(subscriptionRowHtml).join("");
  return head + (active ? `<section class="card"><h2 class="section-title">${esc(t("plans.mySubscriptions"))}</h2>${active}</section>` : "") + groups + errorBanner();
}

/** One line of "my subscriptions": what it is, when it renews or ends, and the stop button only if it renews. */
function subscriptionRowHtml(sub) {
  const date = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString(LANG) : "";
  let when = "";
  if (date && sub.renews) when = t("plans.renewsOn", { date });
  else if (date && sub.cancelAtPeriodEnd) when = t("plans.renewalStopped", { date });
  else if (date && sub.status === "ACTIVE") when = t("plans.endsOn", { date });
  return `<div class="title-line sub-row"><span><b>${esc(planNameInLang(sub.plan?.name) || t("plans.title"))}</b><div class="muted">${esc(t("plans.status." + sub.status))}</div>${when ? `<div class="muted">${esc(when)}</div>` : ""}</span>${sub.renews ? `<button class="btn small outline" onclick="cancelPlatformSubscription('${esc(sub.id)}')">${esc(t("plans.cancel"))}</button>` : ""}</div>`;
}

async function loadAllPlans() {
  const [catalog, mine] = await Promise.all([api("GET", "/plans/catalog"), S.token ? api("GET", "/billing/mine") : Promise.resolve({ ok: true, data: [] })]);
  S._allPlans = { loading: false, catalog: catalog.ok ? catalog.data : null, subscriptions: mine.ok ? mine.data : [] };
  render();
}

async function cancelPlatformSubscription(id) {
  if (!window.confirm(t("plans.cancelConfirm"))) return;
  const { ok, data } = await api("POST", `/billing/${encodeURIComponent(id)}/cancel`, {});
  if (!ok) { S.error = errMsg(data, t("plans.failed")); return render(); }
  toast(t("plans.cancelled")); S._allPlans = null; loadAllPlans();
}

async function startServicePlan(planId, service, source, isFree, trialDays, provider = null) {
  if (!S.token) return go("login");
  if (source === "settings") {
    const { ok, data } = await api("POST", "/responder/activate", {});
    if (!ok) { S.error = errMsg(data, t("plans.failed")); return render(); }
    toast(t("plans.started")); S._allPlans = null; return render();
  }
  if (trialDays > 0 && service !== "MEMBERSHIP") {
    const { ok, data } = await api("POST", "/billing/trial", { planId });
    if (!ok) { S.error = errMsg(data, t("plans.failed")); return render(); }
    toast(t("plans.started")); S._allPlans = null; S._hr = null; loadAllPlans(); return;
  }
  if (service === "MEMBERSHIP" && (isFree || trialDays > 0)) {
    if (!isFree) return openPlanPay(planId);
    const { ok, data } = await api("POST", "/membership/subscribe", { planId });
    if (ok) { toast(t("plans.started")); S._card = null; S._cardLoaded = null; S._allPlans = null; return render(); }
    S.error = errMsg(data, t("plans.failed")); return render();
  }
  if (isFree) {
    const { ok, data } = await api("POST", "/billing/activate-free", { planId });
    if (ok) { toast(t("plans.started")); S._allPlans = null; S._hr = null; return render(); }
    S.error = errMsg(data, t("plans.failed")); return render();
  }
  if (!provider) return openPlanPay(planId); // a paid plan: the payment page lists every way to pay that is switched on
  const { ok, data } = await api("POST", "/billing/checkout", { planId, provider });
  if (!ok) { S.error = errMsg(data, t("plans.paymentSetup")); return render(); }
  location.assign(data.checkoutUrl);
}

/* ---------- the payment page of one plan: card, PayPal or a bank transfer to the owner's account ---------- */
function openPlanPay(planId) {
  if (!S.token) return go("login");
  S._pay = { loading: true, planId };
  go("planPay", { planId });
  loadPlanPay(planId);
}
async function loadPlanPay(planId) {
  const { ok, data } = await api("GET", "/billing/pay-options?planId=" + encodeURIComponent(planId));
  if (!S._pay || S._pay.planId !== planId) return;
  S._pay = { ...S._pay, loading: false, options: ok ? data : null, failed: ok ? null : errMsg(data, t("pay.failed")) };
  render();
}
function screenPlanPay() {
  const planId = (S.params && S.params.planId) || (S._pay && S._pay.planId);
  if (!S._pay || S._pay.planId !== planId) { S._pay = { loading: true, planId }; loadPlanPay(planId); }
  const st = S._pay;
  const head = `${backRow()}<h1 class="screen-title">${esc(st.bank ? t("bank.title") : t("pay.title"))}</h1>`;
  if (st.loading) return head + spinner();
  if (!st.options) return head + `<div class="empty-state">${esc(st.failed || t("pay.failed"))}</div>`;
  const o = st.options;
  const summary = `<section class="card pay-summary"><h2 class="section-title">${esc(planNameInLang(o.plan.name))}</h2><div class="title-line"><span class="muted">${esc(t("pay.amount"))}</span><b dir="ltr">${esc(fmt(o.amountCents, o.currency))}</b></div><div class="muted">${o.plan.durationDays} ${esc(t("pay.days"))}</div></section>`;
  if (st.bank) return head + summary + bankPayHtml(st.bank) + errorBanner();
  const method = (id, title, hint, fn) => `<button class="pay-method" ${S.busy ? "disabled" : ""} onclick="${fn}"><span class="pay-method-text"><b>${esc(title)}</b><span class="muted">${esc(hint)}</span></span><span class="pay-method-go" aria-hidden="true">‹</span></button>`;
  const w = o.wallet;
  const enough = !!w && w.balance >= w.price;
  const list = [
    w ? method("wallet", t("pay.wallet"), t(enough ? "pay.walletHint" : "pay.walletShort", { price: usd(w.price), balance: usd(w.balance) }), enough ? `payPlanWallet()` : `topUpFor(${w.price - w.balance})`) : "",
    o.methods.card ? method("card", t("pay.card"), t("pay.cardHint"), `payPlanOnline('STRIPE')`) : "",
    o.methods.paypal ? method("paypal", t("pay.paypal"), t("pay.paypalHint"), `payPlanOnline('PAYPAL')`) : "",
    o.methods.bank ? method("bank", t("pay.bank"), t("pay.bankHint"), `payPlanBank()`) : "",
  ].join("");
  return head + summary + (list ? `<section class="pay-choose"><h2 class="pay-choose-t">${esc(t("pay.choose"))}</h2><div class="pay-methods">${list}</div><p class="muted">${esc(t("pay.renewNote"))}</p></section>` : `<div class="empty-state">${esc(t("pay.none"))}</div>`) + errorBanner();
}
async function payPlanOnline(provider) {
  if (S.busy || !S._pay) return;
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/billing/checkout", { planId: S._pay.planId, provider });
  S.busy = false;
  if (!ok) { S.error = errMsg(data, t("plans.paymentSetup")); return render(); }
  location.assign(data.checkoutUrl);
}
async function isPaidPlan(planId) {
  const { ok, data } = await api("GET", "/billing/pay-options?planId=" + encodeURIComponent(planId));
  return ok && data.amountCents > 0;
}
async function payPlanWallet() {
  if (S.busy || !S._pay?.options?.wallet) return;
  if (!window.confirm(t("pay.walletConfirm", { price: usd(S._pay.options.wallet.price), plan: planNameInLang(S._pay.options.plan.name) }))) return;
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/billing/wallet", { planId: S._pay.planId });
  S.busy = false;
  if (!ok) { S.error = errMsg(data, t("pay.failed")); return render(); }
  S._card = null; S._cardLoaded = null; S._allPlans = null; S._pricing = null; S._resp = null; S._sp = null; S._hr = null; S._wallet = null; S._pay = null;
  toast(t("pay.done"));
  back();
}
/** To the wallet with the missing amount already written. */
function topUpFor(credits) {
  S._topupCredits = credits; S._wallet = null; S.error = null;
  go("wallet");
}
/** Something else (an ad, an AI package...) cost more than the balance: pay the difference now and the purchase is finished on return. */
function offerShortfallPay(path, body, details) {
  const short = details && details.needed > details.balance ? details.needed - details.balance : 0;
  if (!window.confirm(t("pay.shortConfirm"))) return;
  try { localStorage.setItem("dlc_pending_buy", JSON.stringify({ path, body, at: Date.now() })); } catch (e) { /* storage blocked: they buy again after the top-up */ }
  topUpFor(short);
}
async function finishPendingBuy() {
  let pending = null;
  try { pending = JSON.parse(localStorage.getItem("dlc_pending_buy") || "null"); localStorage.removeItem("dlc_pending_buy"); } catch (e) { return; }
  if (!pending || !S.token || Date.now() - pending.at > 30 * 60 * 1000) return;
  const { ok, data } = await api("POST", pending.path, pending.body);
  toast(ok ? t("pay.pendingDone") : errMsg(data, t("pay.failed")));
}
async function payTopupOnline(provider) {
  const amount = parseFloat(latinDigits(qs("tp-online-amount").value || ""));
  const o = S._wallet.methods.online;
  if (!(amount >= o.minUsd && amount <= o.maxUsd)) { toast(t("wallet.amountRange", { min: o.minUsd, max: o.maxUsd })); return; }
  const { ok, data } = await api("POST", "/wallet/topups/online", { provider, usd: Math.round(amount * 100) / 100 });
  if (!ok) { toast(errMsg(data, t("pay.failed"))); return; }
  location.assign(data.checkoutUrl);
}
function onlineTopupHtml(m) {
  const o = m.online;
  if (!o || (!o.card && !o.paypal)) return "";
  const want = S._topupCredits > 0 && m.creditsPerUsd > 0 ? Math.max(o.minUsd, Math.ceil((S._topupCredits / m.creditsPerUsd) * 100) / 100) : "";
  return `<div class="card">
    <div class="field"><label for="tp-online-amount">${esc(t("wallet.amountUsd"))}</label><input id="tp-online-amount" type="number" inputmode="decimal" min="${o.minUsd}" max="${o.maxUsd}" value="${want}" /></div>
    <div class="pay-methods">
    ${o.card ? `<button class="btn" onclick="payTopupOnline('STRIPE')">${esc(t("wallet.byCard"))}</button>` : ""}
    ${o.paypal ? `<button class="btn outline" onclick="payTopupOnline('PAYPAL')">${esc(t("wallet.byPaypal"))}</button>` : ""}
    </div>
    <p class="muted">${esc(t("wallet.onlineHint"))}</p>
  </div>`;
}
async function payPlanBank() {
  if (S.busy || !S._pay) return;
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/billing/bank/start", { planId: S._pay.planId });
  S.busy = false;
  if (!ok) { S.error = errMsg(data, t("pay.failed")); return render(); }
  S._pay.bank = data;
  render();
}
function bankPayHtml(b) {
  const acc = b.bank, p = b.payment;
  const row = (label, value, copy) => value ? `<div class="bank-row"><span class="muted">${esc(label)}</span><span class="bank-val" dir="auto">${esc(value)}</span>${copy ? `<button class="btn small outline" onclick="copyText('${esc(value).replace(/'/g, "&#39;")}')">${esc(t("bank.copy"))}</button>` : ""}</div>` : "";
  const waiting = p.status === "SUBMITTED";
  return `<section class="card bank-pay">
    <h2 class="section-title">${esc(t("bank.step1"))}</h2>
    ${row(t("bank.accountName"), acc.accountName, true)}${row(t("bank.bankName"), acc.bankName, false)}${row(t("bank.iban"), acc.iban, true)}${row(t("bank.swift"), acc.swift, true)}${row(t("pay.amount"), fmt(p.amountCents, p.currency), false)}
    <div class="bank-code"><span class="muted">${esc(t("bank.code"))}</span><b dir="ltr">${esc(p.code)}</b><button class="btn small outline" onclick="copyText('${esc(p.code)}')">${esc(t("bank.copy"))}</button></div>
    <p class="muted">${esc(t("bank.codeHint"))}</p>
    ${acc.currency && acc.currency !== p.currency ? `<p class="muted">${esc(t("bank.currencyNote", { c: acc.currency }))}</p>` : ""}
    ${acc.instructions ? `<p class="muted">${esc(acc.instructions)}</p>` : ""}
  </section>
  <section class="card bank-pay">
    <h2 class="section-title">${esc(t("bank.step2"))}</h2>
    ${waiting ? `<p class="bank-waiting">${esc(t("bank.waiting"))}</p>` : ""}
    <div class="field"><label for="bank-number">${esc(t("bank.transferNumber"))}</label><input id="bank-number" dir="ltr" maxlength="80" autocomplete="off" value="${esc(p.transferNumber || "")}"></div>
    <div class="field"><label for="bank-payer">${esc(t("bank.payerName"))}</label><input id="bank-payer" maxlength="120" value="${esc(p.payerName || "")}"></div>
    <div class="field"><label for="bank-receipt">${esc(t("bank.receipt"))}</label><input id="bank-receipt" type="file" accept="image/jpeg,image/png,image/webp"></div>
    ${p.hasReceipt ? `<p class="muted">${esc(t("bank.receiptAdded"))}</p>` : ""}
    <button class="btn" ${S.busy ? "disabled" : ""} onclick="sendBankTransfer()">${esc(waiting ? t("bank.update") : t("bank.send"))}</button>
  </section>`;
}
function copyText(value) {
  try { navigator.clipboard.writeText(value).then(() => toast(t("bank.copied")), () => {}); } catch { /* old browsers: the value stays visible to copy by hand */ }
}
async function sendBankTransfer() {
  const st = S._pay;
  if (S.busy || !st || !st.bank) return;
  const transferNumber = (document.getElementById("bank-number")?.value || "").trim();
  const payerName = (document.getElementById("bank-payer")?.value || "").trim();
  const file = document.getElementById("bank-receipt")?.files?.[0];
  if (transferNumber.length < 3) { S.error = t("bank.needNumber"); return render(); }
  S.busy = true; S.error = null; render();
  const id = st.bank.payment.id;
  if (file) {
    const res = await fetch(API_BASE + "/billing/bank/" + encodeURIComponent(id) + "/receipt", { method: "POST", headers: { Authorization: "Bearer " + S.token, "Content-Type": file.type, "Accept-Language": LANG }, body: file }).catch(() => null);
    if (!res || !res.ok) { S.busy = false; S.error = errMsg(res ? await res.json().catch(() => ({})) : {}, t("pay.failed")); return render(); }
    st.bank.payment.hasReceipt = true;
  }
  const { ok, data } = await api("POST", "/billing/bank/" + encodeURIComponent(id) + "/submit", { transferNumber, ...(payerName ? { payerName } : {}) });
  S.busy = false;
  if (!ok) { S.error = errMsg(data, t("pay.failed")); return render(); }
  st.bank.payment = { ...data, hasReceipt: data.hasReceipt || st.bank.payment.hasReceipt };
  toast(t("bank.sent"));
  render();
}

async function loadPricing() {
  const { ok, data } = await api("GET", "/plans/catalog");
  S._pricing = { loading: false, catalog: ok ? data : null };
  render();
}

async function subscribeFromPricing(planId) {
  if (!S.token) return go("login");
  if (await isPaidPlan(planId)) return openPlanPay(planId);
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/membership/subscribe", { planId });
  S.busy = false;
  if (ok) {
    toast(t("pricing.subscribed"));
    S._card = { loading: true }; S._cardLoaded = null; S._pricing = null;
    reset("home"); setHomeTab("card");
  } else {
    S.error = errMsg(data, t("pricing.failed"));
    render();
  }
}

/* ================= MERCHANT MODE SHELL ================= */

const MERCHANT_TABS = [
  { id: "home", label: "الرئيسية", icon: "home" }, // confirming a discount is the camera / "give a discount" button, not a tab
  { id: "orders", label: "طلبات واردة", icon: "orders" },
  { id: "catalog", labelKey: "merchant.manageTab", icon: "box" },
  { id: "promo", label: "إعلاناتي", icon: "bell" },
];

/** Merchant mode opens only once the admin has approved the shop: until then the shop owner sees where the request stands. */
function screenMerchantModeShell() {
  if (!S._mstat) { S._mstat = { loading: true }; loadMerchantStatus(); }
  const m = S._mstat;
  if (m.loading) return `<button class="back-btn" onclick="back()">‹ ${esc(t("shop.backToAccount"))}</button>${spinner()}`;
  if (m.noShop) {
    // an account made a business account (for example by the admin) but no shop was ever registered: the form is the way forward
    return `
      <button class="back-btn" onclick="back()">‹ ${esc(t("shop.backToAccount"))}</button>
      <div class="guest-prompt">
        <div class="guest-ico">🏪</div>
        <h1 class="screen-title" style="margin:0">${esc(t("shop.noneTitle"))}</h1>
        <p class="screen-sub">${esc(t("shop.noneSub"))}</p>
        <button class="btn" onclick="S._mstat=null;go('merchantRegister')">${esc(t("shop.noneButton"))}</button>
      </div>`;
  }
  if (m.approvalStatus !== "APPROVED") {
    const refused = m.approvalStatus === "REJECTED";
    return `
      <button class="back-btn" onclick="back()">‹ ${esc(t("shop.backToAccount"))}</button>
      <div class="guest-prompt">
        <div class="guest-ico">${refused ? "⛔" : "⏳"}</div>
        <h1 class="screen-title" style="margin:0">${esc(t(refused ? "shop.refusedTitle" : "shop.pendingTitle"))}</h1>
        <p class="screen-sub">${esc(t(refused ? "shop.refusedSub" : "shop.pendingSub"))}</p>
        ${refused && m.rejectionReason ? `<div class="error-banner">${esc(m.rejectionReason)}</div>` : ""}
        <button class="btn" onclick="S._mstat=null;render()">${esc(t("shop.refresh"))}</button>
        <div style="height:10px"></div>
        <button class="btn outline" onclick="back()">${esc(t("shop.backToAccount"))}</button>
      </div>`;
  }
  const body = { home: tabMerchantHome, redeem: tabRedeem, orders: tabMerchantOrders, catalog: tabCatalog, promo: tabPromo }[S.merchantTab]();
  return `
    <button class="back-btn" onclick="back()">‹ رجوع لحساب الزبون</button>
    ${merchantChecklistHtml()}
    <div>${body}</div>
    <button class="scan-fab" onclick="openScanner()" aria-label="${esc(t("scan.title"))}" title="${esc(t("scan.title"))}">📷</button>
    <div class="tabbar">
      ${MERCHANT_TABS.map((tab) => `
        <button class="${S.merchantTab === tab.id ? "active" : ""}" onclick="setMerchantTab('${tab.id}')">
          ${ICON[tab.icon]}<span>${esc(tab.labelKey ? t(tab.labelKey) : tab.label)}</span>
        </button>`).join("")}
    </div>
  `;
}

async function loadMerchantStatus() {
  const { ok, status, data } = await api("GET", "/merchant/me");
  S._mstat = { loading: false, approvalStatus: ok ? data.approvalStatus : "PENDING", rejectionReason: ok ? data.rejectionReason : null, noShop: !ok && status === 404 };
  render();
}

/* ---- the shop's store: it opens when a plan is chosen ---- */

async function openStorePlans() {
  S._sp = { loading: true, data: null, busy: false, error: null };
  go("storePlans");
  const { ok, data } = await api("GET", "/merchant/store-plans");
  S._sp.loading = false;
  S._sp.data = ok ? data : null;
  if (!ok) S._sp.error = errMsg(data, t("sp.failed"));
  render();
}

function screenStorePlans() {
  if (!S._sp) { openStorePlans(); return spinner(); }
  const sp = S._sp;
  const head = `${backRow()}<h1 class="screen-title">🛍️ ${esc(t("sp.title"))}</h1>`;
  if (sp.loading) return head + spinner();
  const d = sp.data;
  if (!d) return head + `<div class="error-banner">${esc(sp.error || t("sp.failed"))}</div>`;
  const price = (p) => planPriceText(p);
  const day = (iso) => new Date(iso).toLocaleDateString(LANG, { day: "numeric", month: "short", year: "numeric" });
  const open = `<button class="btn" onclick="S.merchantTab='catalog';S._catalog=null;go('merchantMode')">${esc(t("sp.open"))}</button>`;
  const current = d.current && d.active
    ? `<div class="card"><strong>${esc(t("sp.current", { name: d.current.name }))}</strong>${d.current.endsAt ? `<p class="muted" style="margin:4px 0 0">${esc(t("sp.until", { date: day(d.current.endsAt) }))} · ${countdownHtml(d.current.endsAt)}</p>` : ""}<div style="height:10px"></div>${open}</div>`
    : "";
  const intro = d.freeTier ? `<div class="card"><strong>${esc(t("sp.free"))}</strong><p class="muted">${esc(t("sp.freeCount", { n: d.freeTier.freeListingsPerMonth }))} · ${esc(t(d.freeTier.allowNewProducts ? "sp.freeBoth" : "sp.freeUsed"))}</p>${open}</div><div class="section-title">${esc(t("sp.change"))}</div>` : !d.required ? `<div class="card"><p>${esc(t("sp.noPlansYet"))}</p>${open}</div>` : !d.active ? `<p class="screen-sub">${esc(t("sp.choose"))}</p>` : `<div class="section-title">${esc(t("sp.change"))}</div>`;
  const plans = d.plans.map((p) => `
    <div class="card plan-card">
      <div class="title-line"><strong>${esc(p.name)}</strong><span class="price">${esc(price(p))}</span></div>
      ${p.description ? `<p class="muted" style="margin:2px 0 6px">${esc(p.description)}</p>` : ""}
      <span class="badge neutral">${esc(planPeriodLabel(p.durationDays))}</span>
      ${p.features.length ? `<ul class="plan-features">${p.features.map((f) => `<li class="${f.included ? "" : "off"}">${f.included ? "\u2714" : "\u2718"} ${esc(f.text)}</li>`).join("")}</ul>` : ""}
      ${p.priceCredits === null ? "" : `<button class="btn small" ${sp.busy ? "disabled" : ""} onclick="chooseStorePlan('${p.id}')">${esc(t(d.active && d.current && d.current.id === p.id ? "sp.renew" : "sp.choose.btn"))}</button>`}
    </div>`).join("");
  return `${head}${current}${intro}${plans}${sp.error ? `<div class="error-banner">${esc(sp.error)}</div>` : ""}`;
}

async function chooseStorePlan(planId) {
  if (await isPaidPlan(planId)) return openPlanPay(planId);
  const sp = S._sp;
  const first = !sp.data.active;
  sp.busy = true; sp.error = null; render();
  const { ok, data } = await api("POST", "/merchant/store-plans/subscribe", { planId });
  sp.busy = false;
  if (!ok) { sp.error = errMsg(data, t("sp.failed")); return render(); }
  sp.data = data;
  S._onboarding = null;
  toast(t("sp.chosen"));
  if (first) { S.merchantTab = "catalog"; S._catalog = null; S._mstat = null; go("merchantMode"); }
  else render();
}

/* ---- branches: other places of the same shop, maybe in another city ---- */

async function openBranches() {
  S._br = { loading: true, list: [], form: null, busy: false, error: null };
  go("merchantBranches");
  const { ok, data } = await api("GET", "/merchant/branches");
  S._br.loading = false;
  S._br.list = ok ? data : [];
  render();
}

function branchForm(b) {
  if (S._addressSuggestions) S._addressSuggestions.br = [];
  if (S._addressSuggestSeq) S._addressSuggestSeq.br = (S._addressSuggestSeq.br || 0) + 1;
  S._br.form = { id: b ? b.id : null, name: b ? b.name : "", city: b ? b.city || "" : "", address: b ? b.address || "" : "", phone: b ? b.phone || "" : "" };
  S._br.error = null;
  pickReset(b ? b.latitude : null, b ? b.longitude : null);
  render();
}

function screenBranches() {
  if (!S._br) { openBranches(); return spinner(); }
  const f = S._br;
  if (f.loading) return `${backRow()}<h1 class="screen-title">${esc(t("br.title"))}</h1>${spinner()}`;
  if (f.form) {
    const x = f.form;
    return `
      ${backRow()}
      <h1 class="screen-title">${esc(x.id ? t("br.edit") : t("br.add"))}</h1>
      <div class="field"><label>${esc(t("br.name"))}</label><input value="${esc(x.name)}" maxlength="60" placeholder="${esc(t("br.namePh"))}" oninput="S._br.form.name=this.value"></div>
      <div class="field"><label>${esc(t("br.city"))}</label><input id="br-city" placeholder="مثال: دمشق" value="${esc(x.city)}" maxlength="60" oninput="S._br.form.city=this.value"></div>
      <div class="field"><label>${esc(t("br.address"))}</label><input id="br-address" placeholder="${esc(t("mp.addressPh"))}" value="${esc(x.address)}" maxlength="200" oninput="addressTyped('br',this.value)"><div id="addr-suggest-br">${addressSuggestionHtml("br")}</div></div>
      ${pickerHtml(t("br.pickLabel"))}
      <div class="field"><label>${esc(t("br.phone"))}</label><input type="tel" value="${esc(x.phone)}" maxlength="30" placeholder="+963 9xx xxx xxx" oninput="S._br.form.phone=this.value"></div>
      ${f.error ? `<div class="error-banner">${esc(f.error)}</div>` : ""}
      <button class="btn" ${f.busy ? "disabled" : ""} onclick="saveBranch()">${esc(f.busy ? t("br.saving") : t("br.save"))}</button>
      <button class="link-btn" style="display:block;margin:8px auto" onclick="S._br.form=null;render()">${esc(t("br.cancel"))}</button>`;
  }
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t("br.title"))}</h1>
    <p class="screen-sub">${esc(t("br.sub"))}</p>
    ${f.list.length ? f.list.map((b) => `
      <div class="card">
        <div class="title-line"><strong>🏬 ${esc(b.name)}</strong>
          <span><button class="link-btn" onclick="branchForm(S._br.list.find((z) => z.id === '${b.id}'))">${esc(t("br.edit"))}</button>
          <button class="link-btn" onclick="deleteBranch('${b.id}')">${esc(t("br.delete"))}</button></span></div>
        <p class="muted" style="margin:4px 0 0">${esc([b.city, b.address].filter(Boolean).join(" · "))}${b.phone ? " · " + esc(b.phone) : ""}</p>
      </div>`).join("") : `<p class="empty">${esc(t("br.none"))}</p>`}
    <button class="btn" onclick="branchForm(null)">+ ${esc(t("br.add"))}</button>`;
}

async function saveBranch() {
  const f = S._br;
  const x = f.form;
  if (x.name.trim().length < 2) { f.error = t("br.needName"); return render(); }
  if (!S._pick || S._pick.lat == null) { f.error = t("br.needPin"); return render(); }
  const body = { name: x.name.trim(), city: x.city.trim() || null, address: x.address.trim() || null, phone: x.phone.trim() || null, latitude: S._pick.lat, longitude: S._pick.lng };
  f.busy = true; f.error = null; render();
  const { ok, data } = x.id ? await api("PATCH", "/merchant/branches/" + x.id, body) : await api("POST", "/merchant/branches", body);
  f.busy = false;
  if (!ok) { f.error = errMsg(data, t("br.failed")); return render(); }
  f.form = null;
  toast(t("br.saved"));
  const list = await api("GET", "/merchant/branches");
  f.list = list.ok ? list.data : f.list;
  render();
}

async function deleteBranch(id) {
  if (!confirm(t("br.confirmDel"))) return;
  const { ok, data } = await api("DELETE", "/merchant/branches/" + id);
  if (!ok) return toast(errMsg(data, t("br.failed")));
  S._br.list = S._br.list.filter((b) => b.id !== id);
  render();
}

/* ---- shipping methods: how the shop sends orders, and what it costs ---- */

async function openShipping() {
  S._ship = { loading: true, rows: [], error: null, busy: false };
  go("shippingMethods");
  const { ok, data } = await api("GET", "/merchant/shipping-methods");
  S._ship.loading = false;
  S._ship.rows = ok && data.length ? data.map((m) => ({ kind: m.kind || "DELIVERY", name: m.name, cost: String(m.costCents / 100) })) : [{ kind: "DELIVERY", name: "", cost: "" }];
  render();
}

/** A shop must list at least one shipping method before it can add a product; if it has none, send it to add them. */
async function shipGuard() {
  const { ok, data } = await api("GET", "/merchant/shipping-methods");
  if (ok && data.length) return true;
  toast(t("ship.need"));
  openShipping();
  return false;
}

function screenShipping() {
  if (!S._ship) { openShipping(); return spinner(); }
  const f = S._ship;
  if (f.loading) return `${backRow()}<h1 class="screen-title">${esc(t("ship.title"))}</h1>${spinner()}`;
  const cur = S.currency === "USD" ? "$" : S.currency === "EUR" ? "€" : S.currency || "";
  const presets = ["ship.pickup", "ship.local", "ship.country", "ship.courier"];
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t("ship.title"))}</h1>
    <p class="screen-sub">${esc(t("ship.sub"))}</p>
    <div class="chips-row">${presets.map((k) => `<button class="chip" onclick="shipAddPreset('${k}')">+ ${esc(t(k))}</button>`).join("")}</div>
    ${f.rows.map((r, i) => `
      <div class="ship-row">
        <select onchange="S._ship.rows[${i}].kind=this.value">${["DELIVERY", "PICKUP", "COURIER"].map((k) => `<option value="${k}" ${r.kind === k ? "selected" : ""}>${esc(t("ship.kind." + k))}</option>`).join("")}</select>
        <input value="${esc(r.name)}" oninput="S._ship.rows[${i}].name=this.value" placeholder="${esc(t("ship.namePh"))}">
        <input type="number" inputmode="decimal" min="0" step="0.01" value="${esc(r.cost)}" oninput="S._ship.rows[${i}].cost=this.value" placeholder="${esc(t("ship.costPh", { cur }))}">
        <button class="link-btn" onclick="S._ship.rows.splice(${i},1);render()" aria-label="x">✕</button>
      </div>`).join("")}
    ${f.rows.length < 8 ? `<button class="link-btn" onclick="S._ship.rows.push({kind:'DELIVERY',name:'',cost:''});render()">+ ${esc(t("ship.add"))}</button>` : ""}
    <p class="muted">${esc(t("ship.freeNote"))}</p>
    ${f.error ? `<div class="error-banner">${esc(f.error)}</div>` : ""}
    <button class="btn" ${f.busy ? "disabled" : ""} onclick="saveShipping()">${esc(f.busy ? t("ship.saving") : t("ship.save"))}</button>`;
}

function shipAddPreset(k) {
  const f = S._ship;
  const name = t(k);
  if (f.rows.length === 1 && !f.rows[0].name && !f.rows[0].cost) f.rows = [];
  if (!f.rows.some((r) => r.name === name) && f.rows.length < 8) f.rows.push({ kind: { "ship.pickup": "PICKUP", "ship.courier": "COURIER" }[k] || "DELIVERY", name, cost: k === "ship.pickup" ? "0" : "" });
  render();
}

async function saveShipping() {
  const f = S._ship;
  const rows = f.rows.filter((r) => r.name.trim() || String(r.cost).trim());
  const methods = rows.map((r) => ({ kind: r.kind || "DELIVERY", name: r.name.trim(), costCents: Math.round(Number(String(latinDigits(r.cost) || "0").replace(",", ".")) * 100) }));
  if (!methods.length || methods.some((m) => m.name.length < 2 || !(m.costCents >= 0))) { f.error = t("ship.invalid"); return render(); }
  f.busy = true; f.error = null; render();
  const { ok, data } = await api("PUT", "/merchant/shipping-methods", { methods });
  f.busy = false;
  if (!ok) { f.error = errMsg(data, t("ship.failed")); return render(); }
  back();
  toast(t("ship.saved"));
}

/* ---- Announcements tab: a notice to people around the shop, reviewed by the platform before it goes out ---- */

const PROMO_STATUS = { PENDING_REVIEW: "بانتظار مراجعة دليلكم", SENT: "تم النشر", REJECTED: "مرفوض" };
const PROMO_ERRORS = {
  SHOP_HAS_NO_LOCATION: "حدّد موقع محلك أولًا من «بيانات المحل ومكانه»",
  RADIUS_TOO_LARGE: "المسافة أكبر من المسموح لمتجرك",
  BROADCAST_LIMIT: "وصلت إلى حد إعلانات باقتك هذا الشهر",
  MERCHANT_NOT_APPROVED: "يجب أن تتم الموافقة على محلك أولًا",
  AUDIENCE_TOO_LARGE: "الجمهور كبير جدًا — صغّر المسافة",
  INSUFFICIENT_BALANCE: "رصيد محفظتك لا يكفي لهذا الإعلان — اشحن المحفظة أولًا",
};

function promoError(data, fallback) {
  const code = data && data.error && data.error.code;
  return PROMO_ERRORS[code] || errMsg(data, fallback);
}

function tabPromo() {
  if (!S._promo) { S._promo = { loading: true, audience: "radius", regionId: "", regions: [], cityId: "", radius: "5", title: "", body: "", productId: "", discountId: "" }; loadPromo(); }
  const p = S._promo;
  if (p.loading) return `<h1 class="screen-title">إعلاناتي</h1>${spinner()}`;
  const option = (value, label, chosen) => `<option value="${esc(value)}" ${chosen === value ? "selected" : ""}>${esc(label)}</option>`;
  return `
    <h1 class="screen-title">إعلاناتي</h1>
    <p class="screen-sub">أرسل إشعارًا لمن حول محلك — يراجعه فريق دليلكم قبل أن يصل لأحد</p>
    <div class="card">
      <div class="field"><label>لمن تريد الإرسال؟</label>
        <select id="pr-audience" onchange="promoRead(); render()">${option("radius", "حول محلي", p.audience)}${option("city", "مدينة", p.audience)}${option("followers", "متابعيّ", p.audience)}</select></div>
      ${p.audience === "city"
        ? `<div class="field"><label>${esc(t("promo.region"))}</label><select id="pr-region" onchange="promoRegion(this.value)">${option("", "— " + t("promo.pickRegion") + " —", p.regionId)}${(p.regions || []).map((c) => option(c.id, geoName(c), p.regionId)).join("")}</select></div>
          ${p.regionId ? `<div class="field"><label>${esc(t("promo.city"))}</label><select id="pr-city">${option("", "— " + t("promo.pickCity") + " —", p.cityId)}${(p.cities || []).map((c) => option(c.id, geoName(c), p.cityId)).join("")}</select></div>` : ""}`
        : p.audience === "followers" ? "" : `<div class="field"><label>المسافة حول محلك (كم)</label><input id="pr-radius" placeholder="مثال: 5" inputmode="decimal" value="${esc(p.radius)}" /></div>`}
      <div class="field"><label>العنوان</label><input id="pr-title" placeholder="مثال: حسم 20% على كل المنتجات" maxlength="100" value="${esc(p.title)}" /></div>
      <div class="field"><label>النص</label><textarea id="pr-body" placeholder="مثال: العرض لمدة 3 أيام فقط، زورونا!" maxlength="500" rows="3">${esc(p.body)}</textarea></div>
      <div class="field"><label>إرفاق منتج (اختياري)</label>
        <select id="pr-product">${option("", "— بدون —", p.productId)}${(p.products || []).map((x) => option(x.id, x.name, p.productId)).join("")}</select></div>
      <div class="field"><label>إرفاق عرض (اختياري)</label>
        <select id="pr-discount">${option("", "— بدون —", p.discountId)}${(p.discounts || []).map((x) => option(x.id, `${x.title} — ${x.percent}%`, p.discountId)).join("")}</select></div>
      ${p.info ? `<p class="muted">${esc(p.info)}</p>` : ""}
      ${p.error ? `<div class="error-banner">${esc(p.error)}</div>` : ""}
      <div class="row">
        <button class="btn outline" onclick="promoPreview()">كم شخص سيصل؟</button>
        <button class="btn" onclick="promoSend()">أرسل للمراجعة</button>
      </div>
    </div>
    <div class="card">
      <div class="section-title" style="margin-top:0">إعلاناتك السابقة</div>
      ${(p.history || []).length ? p.history.map((b) => `
        <div style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="title-line"><strong>${esc(b.title)}</strong>
            <span class="badge ${b.status === "SENT" ? "success" : "neutral"}">${esc(PROMO_STATUS[b.status] || b.status)}</span></div>
          <p class="muted">${esc(b.body)}</p>
          ${b.status === "SENT" ? `<p class="muted">وصل إلى ${b.delivered} شخص</p>` : ""}
          ${b.creditsCharged > 0 ? `<p class="muted">${b.status === "REJECTED" ? "أُعيد لمحفظتك" : "دفعت"} ${esc(usd(b.creditsCharged))}</p>` : ""}
          ${b.status === "REJECTED" && b.reviewNote ? `<p class="muted">السبب: ${esc(b.reviewNote)}</p>` : ""}
        </div>`).join("") : `<p class="muted">لا إعلانات بعد</p>`}
    </div>
  `;
}

async function loadPromo() {
  const [history, me, products, countries] = await Promise.all([api("GET", "/broadcasts"), api("GET", "/merchant/me"), api("GET", "/products/mine"), api("GET", "/geo/countries")]);
  // the governorates first, like the sign-up page; the cities come once a governorate is chosen
  const country = countries.ok && countries.data.length ? countries.data[0] : null;
  const regions = country ? await api("GET", "/geo/units?" + new URLSearchParams({ countryId: country.id, level: "REGION" })) : { ok: false };
  Object.assign(S._promo, {
    loading: false,
    regions: regions.ok ? regions.data : [],
    cities: [],
    history: history.ok ? history.data : [],
    discounts: me.ok ? (me.data.discounts || []).filter((d) => d.isActive !== false) : [],
    products: products.ok ? products.data.filter((x) => x.isActive !== false) : [],
  });
  render();
}

/** A governorate was chosen: its cities are loaded (and the old city choice is dropped). */
async function promoRegion(regionId) {
  promoRead(true);
  const p = S._promo;
  p.regionId = regionId;
  p.cityId = "";
  p.cities = [];
  render();
  if (!regionId) return;
  const { ok, data } = await api("GET", "/geo/units?" + new URLSearchParams({ parentId: regionId, level: "CITY" }));
  if (S._promo === p && p.regionId === regionId) { p.cities = ok ? data : []; render(); }
}

/** Reads the form into the state so a re-render never loses what was typed; returns who it is for, or null when something is missing. */
function promoRead(quiet) {
  const p = S._promo;
  p.audience = qs("pr-audience").value;
  if (qs("pr-radius")) p.radius = qs("pr-radius").value;
  if (qs("pr-city")) p.cityId = qs("pr-city").value;
  p.title = qs("pr-title").value;
  p.body = qs("pr-body").value;
  p.productId = qs("pr-product").value;
  p.discountId = qs("pr-discount").value;
  p.error = null;
  if (quiet) return null; // only saving what was typed: no checks, no message
  if (p.audience === "followers") return { followers: true };
  if (p.audience === "city") {
    if (!p.cityId) { p.error = "اختر المدينة"; return null; }
    return { geoUnitId: p.cityId };
  }
  const radiusKm = parseFloat(latinDigits(p.radius));
  if (!radiusKm || radiusKm <= 0) { p.error = "اكتب المسافة بالكيلومتر"; return null; }
  return { radiusKm };
}

async function promoPreview() {
  const target = promoRead();
  const p = S._promo;
  if (target) {
    const { ok, data } = await api("POST", "/broadcasts/preview", target);
    if (ok) {
      const cost = data.price > 0 ? `تكلفة هذا الإعلان ${usd(data.price)} من رصيدك (رصيدك ${usd(data.balance)})` : "";
      p.info = `سيصل لنحو ${data.count} شخص — المتبقّي لك هذا الشهر: ${data.remainingThisMonth} من ${data.limit}` + (cost ? " — " + cost : "");
    }
    else { p.info = null; p.error = promoError(data, "تعذّر الحساب"); }
  }
  render();
}

async function promoSend() {
  const target = promoRead();
  const p = S._promo;
  if (target && (!p.title.trim() || !p.body.trim())) p.error = "اكتب العنوان والنص";
  if (target && !p.error) {
    // beyond the plan's included announcements each one is paid from the wallet: say so before it is taken
    const quote = await api("POST", "/broadcasts/preview", target);
    if (quote.ok && quote.data.price > 0 && !confirm(`سيُخصم ${usd(quote.data.price)} من رصيد محفظتك لهذا الإعلان. متابعة؟`)) { render(); return; }
    const body = { ...target, title: p.title.trim(), body: p.body.trim() };
    if (p.productId) body.productId = p.productId;
    if (p.discountId) body.discountId = p.discountId;
    const { ok, data } = await api("POST", "/broadcasts", body);
    if (ok) {
      p.info = data.status === "REJECTED" ? `رُفض الإعلان: ${(data.reasons || []).join(" — ")}` : "وصل الإعلان لفريق دليلكم للمراجعة، وسيُنشر فور الموافقة";
      if (data.status !== "REJECTED") { p.title = ""; p.body = ""; p.productId = ""; p.discountId = ""; }
      const history = await api("GET", "/broadcasts");
      if (history.ok) p.history = history.data;
    } else {
      p.info = null;
      p.error = promoError(data, "تعذّر الإرسال");
    }
  }
  render();
}

/* ---------------- the shop's discount system ---------------- */

const DISC_PERCENTS = [5, 10, 15, 20, 25, 30, 40, 50];

/** What a discount covers, in a sentence (works for the shop's own list and for the public cards). */
function discScopeText(d) {
  if (d.scope === "SECTION" && d.section) return t("disc.onSection", { name: LANG === "ar" ? d.section.name : d.section.nameEn });
  if (d.scope === "PRODUCTS" && d.productNames && d.productNames.length) return t("disc.onProducts", { names: d.productNames.slice(0, 3).join("، ") + (d.productNames.length > 3 ? "…" : "") });
  return t("disc.onAll");
}

/** A live countdown to a date: it ticks every second wherever it is on the page. */
function countdownText(endIso) {
  const ms = new Date(endIso).getTime() - Date.now();
  if (!(ms > 0)) return t("cd.ended");
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const hh = String(Math.floor((total % 86400) / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return (d ? d + " " + t("cd.day") + " " : "") + hh + ":" + mm + ":" + ss;
}
function countdownHtml(endIso) {
  return endIso ? `<span class="cd" data-end="${esc(endIso)}">${esc(countdownText(endIso))}</span>` : "";
}
setInterval(() => document.querySelectorAll(".cd[data-end]").forEach((el) => { el.textContent = countdownText(el.dataset.end); }), 1000);

/** A discount as a customer sees it: the percent, what it covers, until when, how many times. */
function customerDiscountCard(d, merchantId) {
  const bits = [discScopeText(d)];
  if (d.endDate) bits.push(t("disc.until", { date: new Date(d.endDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) }));
  if (d.perCustomerLimit) bits.push(t("disc.perCustomer", { n: d.perCustomerLimit }));
  if (d.myTimesLeft != null) bits.push(t("disc.timesLeft", { n: d.myTimesLeft }));
  if (d.maxCustomers && d.peopleLeft != null) bits.push(t("disc.placesLeft", { n: d.peopleLeft, max: d.maxCustomers }));
  const bar = d.maxCustomers && d.peopleLeft != null ? `<div class="disc-left" title="${esc(t("disc.placesLeft", { n: d.peopleLeft, max: d.maxCustomers }))}"><i style="width:${Math.max(0, Math.min(100, (d.peopleLeft / d.maxCustomers) * 100))}%"></i></div>` : "";
  const clock = d.endDate ? `<div class="disc-cd">⏳ ${esc(t("cd.endsIn"))} ${countdownHtml(d.endDate)}</div>` : "";
  const open = merchantId && d.id ? ` onclick="go('offerDetail',{merchantId:'${merchantId}',offerId:'${d.id}'})"` : "";
  return `<div class="disc-card${open ? " clickable" : ""}"${open}><b>−${d.percent}%</b><div><strong>${esc(d.title)}</strong>${d.description ? `<p>${esc(d.description)}</p>` : ""}<small>${esc(bits.join(" · "))}</small>${clock}${bar}${open ? `<span class="deal-card-link">${esc(t("dealsPage.viewOffer"))}</span>` : ""}</div></div>`;
}

const DISC_STATE = { PENDING: "disc.st.PENDING", REJECTED: "disc.st.REJECTED", PAUSED: "disc.st.PAUSED", SCHEDULED: "disc.st.SCHEDULED", LIVE: "disc.st.LIVE", ENDED: "disc.st.ENDED" };

function screenDiscounts() {
  if (!S._disc) { S._disc = { loading: true }; loadDiscounts(); }
  const d = S._disc;
  if (d.loading) return `${backRow()}<h1 class="screen-title">${esc(t("disc.title"))}</h1>${spinner()}`;
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(t("disc.title"))}</h1>
    <p class="screen-sub">${esc(t("disc.sub"))}</p>
    <button class="btn" onclick="openDiscountForm(null)">➕ ${esc(t("disc.new"))}</button>
    <div style="height:12px"></div>
    ${errorBanner()}
    ${d.list.length === 0 ? `<div class="empty-state">${esc(t("disc.none"))}</div>` : d.list.map((x) => `
      <div class="card disc-item">
        <div class="title-line"><strong>🏷️ ${esc(x.title)} — ${x.percent}%</strong><span class="badge ${x.state === "LIVE" ? "success" : x.state === "PENDING" || x.state === "SCHEDULED" ? "warning" : "neutral"}">${esc(t(DISC_STATE[x.state]))}</span></div>
        <p class="muted">${esc(discScopeText(x))}</p>
        <p class="muted">${x.startDate ? esc(t("disc.from", { date: new Date(x.startDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) })) + " " : ""}${x.endDate ? esc(t("disc.until", { date: new Date(x.endDate).toLocaleDateString(LANG, { day: "numeric", month: "short" }) })) : esc(t("disc.noEnd"))}</p>
        <p class="muted">${x.perCustomerLimit ? esc(t("disc.perCustomer", { n: x.perCustomerLimit })) : esc(t("disc.perCustomerAny"))} · ${x.maxCustomers ? esc(t("disc.maxPeople", { n: x.maxCustomers })) : esc(t("disc.maxPeopleAny"))}</p>
        ${x.description ? `<p>${esc(x.description)}</p>` : ""}
        ${x.rejectionReason ? `<div class="error-banner">${esc(t("disc.refusedBecause"))} ${esc(x.rejectionReason)}</div>` : ""}
        ${x.status === "APPROVED" ? `<p class="muted">📊 ${esc(t("disc.stats", { uses: x.uses, people: x.customers }))}</p>` : ""}
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px">
          ${x.status === "APPROVED" && x.state !== "ENDED" ? `<button class="btn small outline" style="width:auto" onclick="discToggle('${x.id}',${x.isActive ? "false" : "true"})">${esc(x.isActive ? t("disc.pause") : t("disc.resume"))}</button>` : ""}
          ${x.state === "LIVE" ? `<button class="btn small outline" style="width:auto" onclick="discEndNow('${x.id}')">${esc(t("disc.endNow"))}</button>` : ""}
          <button class="btn small outline" style="width:auto" onclick="openDiscountForm('${x.id}')">${esc(t("disc.edit"))}</button>
          <button class="btn small danger" style="width:auto" onclick="discDelete('${x.id}')">${esc(t("disc.delete"))}</button>
        </div>
      </div>`).join("")}`;
}

async function loadDiscounts() {
  const [list, mine, sections] = await Promise.all([api("GET", "/merchant/discounts"), api("GET", "/products/mine"), api("GET", "/store/sections?all=1")]);
  S._disc = { loading: false, list: list.ok ? list.data : [], products: mine.ok ? mine.data.filter((p) => p.isActive) : [], sections: sections.ok ? sections.data : [] };
  render();
}

async function discToggle(id, active) {
  const { ok, data } = await api("PATCH", "/merchant/discounts/" + id, { isActive: active });
  if (!ok) S.error = errMsg(data, t("disc.failed"));
  loadDiscounts();
}

async function discEndNow(id) {
  if (!confirm(t("disc.endConfirm"))) return;
  const { ok, data } = await api("PATCH", "/merchant/discounts/" + id, { endNow: true });
  if (!ok) S.error = errMsg(data, t("disc.failed"));
  loadDiscounts();
}

async function discDelete(id) {
  if (!confirm(t("disc.deleteConfirm"))) return;
  const { ok, data } = await api("DELETE", "/merchant/discounts/" + id);
  if (!ok) S.error = errMsg(data, t("disc.failed"));
  loadDiscounts();
}

function openDiscountForm(id) {
  const x = id && S._disc ? S._disc.list.find((d) => d.id === id) : null;
  const day = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");
  S._df = x
    ? { id: x.id, title: x.title, percent: x.percent, scope: x.scope, section: x.scopeSection || "", productIds: x.productIds || [], start: day(x.startDate), endPreset: x.endDate ? "custom" : "none", end: day(x.endDate), maxCustomers: x.maxCustomers || "", perCustomer: x.perCustomerLimit || "", description: x.description || "" }
    : { id: null, title: "", percent: 10, scope: "ALL", section: "", productIds: [], start: "", endPreset: "none", end: "", maxCustomers: "", perCustomer: "", description: "" };
  S._df.busy = false; S._df.error = null;
  go("discountForm");
}

function screenDiscountForm() {
  if (!S._df) return screenDiscounts();
  const f = S._df;
  const sections = (S._disc && S._disc.sections) || [];
  const products = (S._disc && S._disc.products) || [];
  const chip = (label, on, fn) => `<button class="chip ${on ? "active" : ""}" onclick="${fn}">${esc(label)}</button>`;
  return `
    ${backRow()}
    <h1 class="screen-title">${esc(f.id ? t("disc.editTitle") : t("disc.new"))}</h1>
    ${f.id ? `<div class="info-banner">${esc(t("disc.editNote"))}</div>` : ""}

    <div class="field"><label>${esc(t("disc.name"))}</label><input value="${esc(f.title)}" oninput="S._df.title=this.value" placeholder="${esc(t("disc.namePh"))}"></div>

    <div class="field"><label>${esc(t("disc.percent"))}</label>
      <div class="chips-row">${DISC_PERCENTS.map((p) => chip(p + "%", f.percent === p, `S._df.percent=${p};render()`)).join("")}</div>
      <input type="number" inputmode="numeric" min="1" max="100" value="${esc(f.percent)}" placeholder="مثال: 15" oninput="S._df.percent=Number(this.value)||0" style="margin-top:8px"></div>

    <div class="field"><label>${esc(t("disc.scope"))}</label>
      <div class="chips-row">
        ${chip(t("disc.scopeAll"), f.scope === "ALL", "S._df.scope='ALL';render()")}
        ${chip(t("disc.scopeSection"), f.scope === "SECTION", "S._df.scope='SECTION';render()")}
        ${chip(t("disc.scopeProducts"), f.scope === "PRODUCTS", "S._df.scope='PRODUCTS';render()")}
      </div>
      ${f.scope === "SECTION" ? `<input value="${esc(f.section)}" maxlength="60" oninput="S._df.section=this.value" placeholder="${esc(t("disc.sectionPh"))}" style="margin-top:8px">` : ""}
      ${f.scope === "PRODUCTS" ? `<div class="disc-products">${products.length ? products.map((p) => `<label><input type="checkbox" ${f.productIds.includes(p.id) ? "checked" : ""} onchange="discToggleProduct('${p.id}',this.checked)"> ${esc(p.name)}</label>`).join("") : `<p class="muted">${esc(t("disc.noProducts"))}</p>`}</div>` : ""}
    </div>

    <div class="field"><label>${esc(t("disc.period"))}</label>
      <div class="row">
        <div class="field"><label class="muted">${esc(t("disc.startsOn"))}</label><input type="date" value="${esc(f.start)}" onchange="S._df.start=this.value"></div>
      </div>
      <label class="muted">${esc(t("disc.endsOn"))}</label>
      <div class="chips-row">
        ${[["none", t("disc.noEnd")], ["7", t("disc.week")], ["14", t("disc.twoWeeks")], ["30", t("disc.month")], ["90", t("disc.threeMonths")], ["custom", t("disc.customDate")]].map(([k, l]) => chip(l, f.endPreset === k, `discEndPreset('${k}')`)).join("")}
      </div>
      <input type="date" value="${esc(f.end)}" onchange="S._df.end=this.value;S._df.endPreset='custom';render()" style="margin-top:8px">
      ${f.end ? `<p class="muted" style="margin:6px 0 0">${esc(t("disc.endsAt", { date: f.end }))}</p>` : ""}
    </div>

    <div class="field"><label>${esc(t("disc.limits"))}</label>
      <label class="muted">${esc(t("disc.perCustomerLabel"))}</label>
      <div class="chips-row">${[["", t("disc.noLimit")], [1, "1"], [2, "2"], [3, "3"], [5, "5"], [10, "10"]].map(([v, l]) => chip(l, String(f.perCustomer) === String(v), `S._df.perCustomer='${v}';render()`)).join("")}</div>
      <input type="number" inputmode="numeric" min="1" max="1000" value="${esc(f.perCustomer)}" placeholder="${esc(t("disc.orType"))}" oninput="S._df.perCustomer=this.value" style="margin-top:6px">
      <label class="muted" style="margin-top:8px;display:block">${esc(t("disc.maxPeopleLabel"))}</label>
      <div class="chips-row">${[["", t("disc.noLimit")], [10, "10"], [25, "25"], [50, "50"], [100, "100"], [500, "500"]].map(([v, l]) => chip(l, String(f.maxCustomers) === String(v), `S._df.maxCustomers='${v}';render()`)).join("")}</div>
      <input type="number" inputmode="numeric" min="1" max="1000000" value="${esc(f.maxCustomers)}" placeholder="${esc(t("disc.orType"))}" oninput="S._df.maxCustomers=this.value" style="margin-top:6px">
    </div>

    <div class="field"><label>${esc(t("disc.notes"))}</label>
      <textarea rows="3" maxlength="500" oninput="S._df.description=this.value" placeholder="${esc(t("disc.notesPh"))}">${esc(f.description)}</textarea></div>

    ${f.error ? `<div class="error-banner">${esc(f.error)}</div>` : ""}
    <p class="muted">${esc(t("disc.reviewNote"))}</p>
    <button class="btn" ${f.busy ? "disabled" : ""} onclick="saveDiscount()">${esc(f.busy ? t("disc.sending") : t("disc.send"))}</button>`;
}

function discToggleProduct(id, on) {
  const f = S._df;
  f.productIds = on ? [...new Set([...f.productIds, id])] : f.productIds.filter((x) => x !== id);
}

function discEndPreset(k) {
  const f = S._df;
  f.endPreset = k;
  if (k === "none") f.end = "";
  else if (k !== "custom") {
    const from = f.start ? new Date(f.start) : new Date();
    from.setDate(from.getDate() + Number(k));
    f.end = from.toISOString().slice(0, 10);
  }
  render();
}

async function saveDiscount() {
  const f = S._df;
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  const body = {
    title: f.title.trim(), percent: Number(f.percent), description: f.description.trim() || null, scope: f.scope,
    scopeSection: f.scope === "SECTION" ? (f.section || "").trim() || null : null, productIds: f.scope === "PRODUCTS" ? f.productIds : [],
    startDate: f.start ? new Date(f.start + "T00:00:00").toISOString() : null,
    endDate: f.end ? new Date(f.end + "T23:59:59").toISOString() : null,
    maxCustomers: num(f.maxCustomers), perCustomerLimit: num(f.perCustomer),
  };
  if (body.title.length < 2) { f.error = t("disc.needName"); return render(); }
  if (!(body.percent >= 1 && body.percent <= 100)) { f.error = t("disc.needPercent"); return render(); }
  if (f.scope === "SECTION" && !body.scopeSection) { f.error = t("disc.needSection"); return render(); }
  f.busy = true; f.error = null; render();
  const res = f.id ? await api("PATCH", "/merchant/discounts/" + f.id, body) : await api("POST", "/merchant/discounts", body);
  f.busy = false;
  if (!res.ok) { f.error = errMsg(res.data, t("disc.failed")); return render(); }
  S._disc = null; S._catalog = null;
  back();
  toast(t("disc.sent"));
}

/* ---- Redeem tab ---- */

function tabRedeem() {
  if (!S._redeem) S._redeem = { phase: "input", memberNumber: "", code: "" };
  const r = S._redeem;
  if (r.phase === "input") {
    return `
      <h1 class="screen-title">تأكيد حسم</h1>
      <p class="screen-sub">أدخل بيانات عضوية الزبون</p>
      <div class="field"><label>${esc(t("rd.full"))}</label><input id="rd-full" dir="ltr" inputmode="numeric" autocomplete="off" placeholder="0000 0000 0000 0000" value="${esc(r.full || "")}" /><p class="muted" style="margin:4px 0 0">${esc(t("rd.fullHint"))}</p></div>
      ${errorBanner()}
      <button class="btn" ${S.busy ? "disabled" : ""} onclick="verifyRedeem()">تحقق</button>
      <button class="btn outline" style="margin-top:10px" onclick="openDiscountHistory('shop')">🧾 ${esc(t("dh.titleShop"))}</button>
    `;
  }
  if (r.phase === "verified") {
    return `
      <h1 class="screen-title">تأكيد حسم</h1>
      <p><strong>العضو:</strong> ${esc(r.memberName)}</p>
      ${(r.discounts || []).length ? `
        <div class="section-title">${esc(t("disc.pickAtTill"))}</div>
        <div class="disc-pick">${r.discounts.map((d) => `
          <button class="${r.discountId === d.id ? "on" : ""}" ${d.eligible ? "" : "disabled"} onclick="S._redeem.discountId='${d.id}';S._redeem.discountPercent=${d.percent};render()">
            <b>${d.percent}%</b><span>${esc(d.title)}</span>
            <small>${esc(discScopeText(d))}${d.eligible ? (d.remainingForMember !== null ? " · " + esc(t("disc.leftForMember", { n: d.remainingForMember })) : "") : " · " + esc(t("disc.used"))}</small>
          </button>`).join("")}</div>
        ${r.discounts.every((d) => !d.eligible) ? `<div class="error-banner">${esc(t("disc.allUsed"))}</div>` : ""}` : `<p style="color:var(--primary)"><strong>نسبة الحسم:</strong> ${r.discountPercent}%</p>`}
      <div class="field"><label>قيمة الفاتورة</label><input id="rd-bill" type="number" placeholder="0.00" value="${esc(r.billText || "")}" /></div>
      ${errorBanner()}
      <button class="btn" ${S.busy ? "disabled" : ""} onclick="confirmRedeem()">تأكيد الحسم</button>
      <button class="btn outline" onclick="resetRedeem()">إلغاء</button>
    `;
  }
  const rec = r.receipt;
  return `
    <h1 class="screen-title" style="color:var(--success)">تم تأكيد الحسم ✓</h1>
    <div class="card">
      <p class="muted">رقم العملية</p><p style="font-family:monospace;font-size:12px">${esc(rec.transactionRef)}</p>
      <div class="divider"></div>
      <div class="list-row"><span>قيمة الفاتورة</span><span class="price">${fmt(rec.billAmountCents)}</span></div>
      <div class="list-row"><span>نسبة الحسم</span><span>${rec.discountPercent}%</span></div>
      <div class="list-row"><span>قيمة الحسم</span><span class="price">${fmt(rec.discountAmountCents)}</span></div>
      <div class="divider"></div>
      <div class="list-row"><strong>المبلغ النهائي</strong><span class="price" style="color:var(--primary)">${fmt(rec.finalAmountCents)}</span></div>
    </div>
    <button class="btn outline" style="margin-bottom:10px" onclick="exportDocument('/invoices/discount/${esc(rec.transactionRef)}')">📄 تصدير الإيصال PDF</button>
    <button class="btn" onclick="resetRedeem()">عملية جديدة</button>
  `;
}

function resetRedeem() {
  S._redeem = { phase: "input", memberNumber: "", code: "" };
  render();
}

async function verifyRedeem() {
  const full = qs("rd-full").value.trim();
  S._redeem.full = full;
  const parsed = parseFullCode(full);
  if (!parsed) { S.error = t("rd.fullBad"); return render(); }
  const { memberNumber, code } = parsed;
  S._redeem.memberNumber = memberNumber;
  S._redeem.code = code;
  S.busy = true; S.error = null; render();
  const { ok, data } = await api("POST", "/qr/verify", { memberNumber, code });
  S.busy = false;
  if (ok) {
    const all = data.discounts || [];
    const first = all.find((d) => d.eligible);
    S._redeem = { phase: "verified", memberNumber, code, memberName: data.member.fullName, discountPercent: first ? first.percent : data.discount ? data.discount.percent : 0, discounts: all, discountId: first ? first.id : null };
  } else {
    S.error = errMsg(data, "الكود غير صالح أو منتهي");
  }
  render();
}

async function confirmRedeem() {
  const billText = qs("rd-bill").value;
  S._redeem.billText = billText;
  const billAmountCents = Math.round(parseFloat(latinDigits(billText)) * 100);
  if (!billAmountCents || billAmountCents <= 0) { S.error = "أدخل قيمة فاتورة صحيحة"; return render(); }
  S.busy = true; S.error = null; render();
  const r = S._redeem;
  const { ok, data } = await api("POST", "/qr/redeem", { memberNumber: r.memberNumber, code: r.code, billAmountCents, ...(r.discountId ? { discountId: r.discountId } : {}) });
  S.busy = false;
  if (ok) { r.phase = "done"; r.receipt = data; }
  else S.error = errMsg(data, "تعذّر تأكيد الحسم");
  render();
}

/* ---- the camera that reads a member's card code (from anywhere in the shop's side of the app) ---- */

let scanState = null;

async function openScanner() {
  closeScanner();
  const box = document.createElement("div");
  box.id = "scan-modal";
  box.innerHTML = `
    <div class="scan-back" onclick="closeScanner()"></div>
    <div class="scan-card">
      <video id="scan-video" playsinline muted></video>
      <div class="scan-frame"></div>
      <p id="scan-msg">${esc(t("scan.hint"))}</p>
      <button class="btn outline" onclick="closeScanner()">${esc(t("rv.cancel"))}</button>
    </div>`;
  document.body.appendChild(box);
  const msg = document.getElementById("scan-msg");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
    const video = document.getElementById("scan-video");
    video.srcObject = stream;
    await video.play();
    scanState = { stream, stop: false, since: Date.now() };
    let detector = null;
    if ("BarcodeDetector" in window) { try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch (e) {} }
    if (!detector && !window.jsQR) await new Promise((res) => { const sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js"; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
    const canvas = document.createElement("canvas");
    const loop = async () => {
      if (!scanState || scanState.stop) return;
      let text = null;
      try {
        if (detector) { const found = await detector.detect(video); if (found.length) text = found[0].rawValue; }
        else if (window.jsQR && video.videoWidth) {
          // two tries each round: the whole picture, then a smaller copy (a phone screen shown to a laptop camera often reads better smaller)
          const vw = video.videoWidth, vh = video.videoHeight;
          for (const maxW of [vw, 640]) {
            const k = Math.min(1, maxW / vw);
            canvas.width = Math.round(vw * k); canvas.height = Math.round(vh * k);
            const g = canvas.getContext("2d", { willReadFrequently: true });
            g.drawImage(video, 0, 0, canvas.width, canvas.height);
            const hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" }); // a card shown in dark mode is light on dark
            if (hit) { text = hit.data; break; }
            if (vw <= 640) break;
          }
        }
      } catch (e) {}
      if (text && /^[^:]+:\d{6}$/.test(text.trim())) { closeScanner(); return onScanned(text.trim()); }
      if (Date.now() - scanState.since > 8000) { const m = document.getElementById("scan-msg"); if (m) m.textContent = t("scan.tip"); }
      requestAnimationFrame(() => setTimeout(loop, 90));
    };
    loop();
  } catch (e) {
    msg.textContent = t("scan.denied");
  }
}

function closeScanner() {
  if (scanState) { scanState.stop = true; try { scanState.stream.getTracks().forEach((tr) => tr.stop()); } catch (e) {} scanState = null; }
  const box = document.getElementById("scan-modal");
  if (box) box.remove();
}

/** The code of the card ("DLK-...:123456") was read: go to the till screen and check it at once. */
function onScanned(text) {
  const [memberNumber, code] = text.split(":");
  S.merchantTab = "redeem";
  S._redeem = { phase: "input", memberNumber, code };
  render();
  S.busy = false;
  api("POST", "/qr/verify", { memberNumber, code }).then(({ ok, data }) => {
    if (ok) {
      const all = data.discounts || [];
      const first = all.find((d) => d.eligible);
      S._redeem = { phase: "verified", memberNumber, code, memberName: data.member.fullName, discountPercent: first ? first.percent : data.discount ? data.discount.percent : 0, discounts: all, discountId: first ? first.id : null };
    } else S.error = errMsg(data, "الكود غير صالح أو منتهي");
    render();
  });
}

/* ---- Merchant Orders tab ---- */

function tabMerchantOrders() {
  if (!S._mOrders) { S._mOrders = { loading: true }; loadMerchantOrders(); }
  const o = S._mOrders;
  if (o.loading) return `<h1 class="screen-title">طلبات واردة</h1>${spinner()}`;
  const list = o.list || [];
  return `
    <h1 class="screen-title">طلبات واردة</h1>
    ${list.length === 0 ? `<div class="empty-state">لا توجد طلبات بعد</div>` : list.map((ord) => {
      let next = (ORDER_TRANSITIONS[ord.status] || []).filter((s) => s !== "CANCELLED");
      if (ord.shippingKind === "PICKUP" && ord.status === "PREPARING") next = ["DELIVERED"]; // handed over at the shop
      const canCancel = (ORDER_TRANSITIONS[ord.status] || []).includes("CANCELLED");
      return `
      <div class="card">
        <div class="title-line"><strong>${esc(ord.orderNumber)}</strong>${orderBadge(ord.status)}</div>
        <p class="muted">${esc(ord.user ? ord.user.fullName : "")}${ord.customerRating && ord.customerRating.ratingCount ? ` · <span class="star">★ ${ord.customerRating.rating.toFixed(1)}</span> (${ord.customerRating.ratingCount})` : ""}</p>
        <p class="price">${fmt(ord.totalCents)}</p>
        ${orderDeliveryHtml(ord)}
        ${payLineHtml(ord.payment)}
        ${confirmTransferButton(ord)}
        ${confirmCashButton(ord, true)}
        ${ord.status === "DELIVERED" && ord.user ? `<button class="btn small outline" style="width:auto;margin-top:6px" onclick="openReview('customer','${ord.user.id}','${esc(ord.user.fullName).replace(/'/g, "&#39;")}',0,'')">⭐ ${esc(ord.ratedCustomer ? t("rv.edit") : t("rv.rateCustomer"))}</button>` : ""}
        ${(next.length || canCancel) ? `<div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px">
          ${next.map((s) => `<button class="btn small" style="width:auto" onclick="advanceMerchantOrder('${ord.id}','${s}')">${esc(ORDER_ACTION_LABEL[s] || s)}</button>`).join("")}
          ${canCancel ? `<button class="btn small outline" style="width:auto" onclick="cancelMerchantOrder('${ord.id}')">إلغاء</button>` : ""}
        </div>` : ""}
      </div>`;
    }).join("")}
    ${errorBanner()}
  `;
}

async function loadMerchantOrders() {
  const { ok, data } = await api("GET", "/orders/merchant");
  S._mOrders = { loading: false, list: ok ? data : [] };
  render();
}

async function advanceMerchantOrder(id, status) {
  const body = { status };
  const ord = ((S._mOrders && S._mOrders.list) || []).find((o) => o.id === id);
  if (status === "SHIPPED" && ord && ord.shippingKind === "COURIER") {
    const company = prompt(t("ord.askCourier"));
    if (!company || company.trim().length < 2) return;
    const tracking = prompt(t("ord.askTracking"));
    if (!tracking || tracking.trim().length < 2) return;
    body.courierCompany = company.trim(); body.trackingNumber = tracking.trim();
  }
  await api("PATCH", `/orders/${id}/status`, body);
  S._mOrders = null;
  render();
  loadMerchantOrders();
}

async function cancelMerchantOrder(id) {
  const reason = prompt("سبب الإلغاء؟");
  if (!reason || reason.trim().length < 3) return;
  const { ok, data } = await api("PATCH", `/orders/${id}/status`, { status: "CANCELLED", cancelReason: reason.trim() });
  if (!ok) { S.error = errMsg(data, "تعذّر إلغاء الطلب"); render(); }
  S._mOrders = null;
  render();
  loadMerchantOrders();
}

/* ---- Catalog tab ---- */

function tabCatalog() {
  if (!S._catalog) { S._catalog = { loading: true }; loadCatalog(); }
  const c = S._catalog;
  if (c.loading) return `<main class="merchant-manage"><h1 class="screen-title">${esc(t("merchant.manageTitle"))}</h1>${spinner()}</main>`;
  const products = c.products || [];
  const imageOf = (p) => p.imageUrl || p.images?.[0] || "";
  return `
    <main class="merchant-manage">
      <section class="manage-hero"><h1>${esc(t("merchant.manageTitle"))}</h1><p>${esc(t("merchant.manageIntro"))}</p></section>
      ${c.storeClosed ? `<section class="manage-closed"><div><b>${esc(t("sp.closedTitle"))}</b><p>${esc(t("sp.closedSub"))}</p></div><button class="btn" onclick="openStorePlans()">🛍️ ${esc(t("sp.choose.btn"))}</button></section>` : `
        <section class="manage-actions">
          <button class="manage-action primary" onclick="openProductWizard()"><span>📷</span><b>${esc(t("merchant.addPhoto"))}</b><small>${esc(t("wiz.startSub"))}</small></button>
          <button class="manage-action" onclick="go('productEdit',{productId:null})"><span>✍️</span><b>${esc(t("merchant.addManual"))}</b><small>${esc(t("wiz.manual"))}</small></button>
        </section>`}
      <section class="manage-products">
        <div class="manage-section-head"><div><h2>📦 ${esc(t("merchant.products", { n: products.length }))}</h2><p>${esc(t("merchant.productsHint"))}</p></div><span class="manage-count">${products.filter((p) => p.isActive).length} ${esc(t("merchant.activeCount"))}</span></div>
        ${products.length ? `<div class="manage-product-list">${products.map((p) => {
          const photo = imageOf(p);
          return `<button class="manage-product-row" onclick="go('productEdit',{productId:'${p.id}'})"><span class="manage-product-thumb">${photo ? `<img src="${esc(photo)}" alt="${esc(p.name)}" loading="lazy">` : "🛍️"}</span><span class="manage-product-info"><b>${esc(p.name)}</b><small>${esc(ownPriceText(p))} · ${esc(String(p.stock))} ${esc(t("merchant.stock"))}</small><span class="manage-product-state"><i class="badge ${p.isActive ? "success" : "neutral"}">${p.isActive ? esc(t("merchant.active")) : esc(t("merchant.inactive"))}</i>${p.moderation === "PENDING" ? `<i class="manage-review pending">⏳ ${esc(t("rev.pending"))}</i>` : ""}${p.moderation === "REJECTED" ? `<i class="manage-review rejected">⚠️ ${esc(t("rev.rejected", { why: p.moderationNote || "" }))}</i>` : ""}</span></span><span class="manage-edit">✏️</span></button>`;
        }).join("")}</div>` : `<div class="manage-empty"><span>🛍️</span><b>${esc(t("merchant.emptyTitle"))}</b><p>${esc(t("merchant.emptySub"))}</p></div>`}
      </section>
      <section class="manage-tools"><h2>${esc(t("merchant.tools"))}</h2>
        <div class="manage-tool-grid">
          <button onclick="openShipping()"><span>🚚</span><b>${esc(t("merchant.shipping"))}</b></button>
          <button onclick="openAiPlans()"><span>✨</span><b>${esc(t("merchant.ai"))}</b></button>
          <button onclick="S._disc=null;go('discounts')"><span>🏷️</span><b>${esc(t("merchant.discounts"))}</b></button>
          <button onclick="openBranches()"><span>🏬</span><b>${esc(t("merchant.branches"))}</b></button>
        </div>
      </section>
      <details class="manage-details"><summary>⚙️ ${esc(t("merchant.more"))}</summary>
        <div class="manage-tool-grid">
          <button onclick="S._mprof=null;go('merchantProfile')"><span>📍</span><b>${esc(t("merchant.details"))}</b></button>
          <button onclick="S._hours=null;go('merchantHours')"><span>🕒</span><b>${esc(t("merchant.hours"))}</b></button>
          <button onclick="go('merchantMode');setMerchantTab('promo')"><span>📢</span><b>${esc(t("ads.myBanners"))}</b></button>
        </div>
        <details class="manage-subdetails"><summary>💰 ${esc(t("merchant.pricing"))}</summary>${pricingCardHtml(c)}</details>
      </details>
      <details id="manage-marketing-team" class="manage-details" ${S._openMarketingTeam ? "open" : ""}><summary>🤝 ${esc(t("merchant.marketers"))}</summary>
        ${(c.affiliates || []).length ? c.affiliates.map((af) => `<div class="manage-affiliate"><div><b>${esc(af.user.fullName)}</b><small>${esc(af.user.email)} · ${af.commissionType === "PERCENT" ? af.commissionValue + "%" : fmt(af.commissionValue)} ${esc(t("merchant.perSale"))}</small><small>${esc(t("merchant.referred"))}: ${af.referredCount} · ${esc(t("merchant.totalCommission"))}: ${fmt(af.totalCommissionCents)}</small></div><span class="badge ${af.isActive ? "success" : "neutral"}">${af.isActive ? esc(t("merchant.active")) : esc(t("merchant.inactive"))}</span><button class="btn small outline" onclick="toggleCatalogAffiliate('${af.id}',${!af.isActive})">${af.isActive ? esc(t("merchant.disable")) : esc(t("merchant.enable"))}</button></div>`).join("") : `<p class="muted">${esc(t("merchant.noMarketers"))}</p>`}
        <div class="divider"></div><div class="field"><label>${esc(t("merchant.marketerEmail"))}</label><input id="aff-email" placeholder="marketer@example.com" value="${esc(c.affEmail || "")}" /></div>
        <div class="row"><div class="field"><label>${esc(t("merchant.commissionType"))}</label><select id="aff-type"><option value="PERCENT" ${c.affType === "FIXED" ? "" : "selected"}>${esc(t("merchant.percent"))}</option><option value="FIXED" ${c.affType === "FIXED" ? "selected" : ""}>${esc(t("merchant.fixed"))}</option></select></div><div class="field"><label>${esc(t("merchant.value"))}</label><input id="aff-value" placeholder="10" value="${esc(c.affValue || "")}" /></div></div>
        <button class="btn small" onclick="addCatalogAffiliate()">${esc(t("merchant.addMarketer"))}</button>
      </details>
      ${errorBanner()}
    </main>`;
}

async function loadCatalog() {
  const [meRes, prodRes, affRes] = await Promise.all([
    api("GET", "/merchant/me"),
    api("GET", "/products/mine"),
    api("GET", "/affiliates"),
  ]);
  S._catalog = {
    loading: false,
    storeClosed: !!(meRes.ok && meRes.data.storePlan && meRes.data.storePlan.required && !meRes.data.storePlan.active),
    discounts: meRes.ok ? meRes.data.discounts : [],
    usdRateSyp: meRes.ok ? meRes.data.usdRateSyp : null,
    priceCurrency: meRes.ok && meRes.data.priceCurrency ? meRes.data.priceCurrency : S.currency,
    showBothCurrencies: meRes.ok ? !!meRes.data.showBothCurrencies : false,
    products: prodRes.ok ? prodRes.data : [],
    affiliates: affRes.ok ? affRes.data : [],
  };
  render();
}

/** Syria only: the shop's pricing, set once for all its products: the money it writes prices in, its dollar rate, and whether shoppers see both. */
function pricingCardHtml(c) {
  if (!hasTwoMoneys()) return "";
  const cur = c.priceCurrency || S.currency;
  return `<div class="card">
    <strong>${esc(t("price.rateTitle"))}</strong>
    <p class="muted" style="margin:4px 0 10px">${esc(t("price.rateSub"))}</p>
    <div class="field"><label>${esc(t("price.currency"))}</label>
      <select id="pr-currency"><option value="SYP" ${cur === "SYP" ? "selected" : ""}>${esc(t("price.syp"))}</option><option value="USD" ${cur === "USD" ? "selected" : ""}>${esc(t("price.usd"))}</option></select></div>
    <div class="field"><label>${esc(t("price.rateLabel"))}</label>
      <div class="row" style="gap:8px;align-items:center"><input id="pr-rate" type="number" inputmode="numeric" min="1" step="1" dir="ltr" placeholder="15000" value="${esc(c.usdRateSyp || "")}" /><span>${esc(t("price.rateUnit"))}</span></div></div>
    <label class="check-row"><input type="checkbox" id="pr-both" ${c.showBothCurrencies ? "checked" : ""} /> <span>${esc(t("price.showBoth"))}</span></label>
    <button class="btn small" style="width:auto" onclick="savePricing()">${esc(t("price.save"))}</button>
  </div>`;
}

async function savePricing() {
  const raw = latinDigits(qs("pr-rate").value.trim());
  const rate = raw ? parseInt(raw, 10) : null;
  if (raw && !(rate >= 1)) return toast(t("price.failed"));
  const { ok, data } = await api("PUT", "/merchant/pricing", { priceCurrency: qs("pr-currency").value, usdRateSyp: rate, showBothCurrencies: qs("pr-both").checked });
  if (!ok) return toast(errMsg(data, t("price.failed")));
  toast(t("price.saved"));
  S._catalog = null; S._shopPricing = undefined;
  render();
}

async function addCatalogAffiliate() {
  const userEmail = qs("aff-email").value.trim();
  const commissionType = qs("aff-type").value;
  const commissionValue = parseInt(latinDigits(qs("aff-value").value), 10);
  S._catalog.affEmail = userEmail;
  S._catalog.affType = commissionType;
  S._catalog.affValue = qs("aff-value").value;
  if (!userEmail || !commissionValue || commissionValue <= 0 || (commissionType === "PERCENT" && commissionValue > 100)) {
    S.error = "أدخل بريد المسوّق وقيمة عمولة صحيحة (نسبة حتى 100)";
    return render();
  }
  const { ok, data } = await api("POST", "/affiliates", { userEmail, commissionType, commissionValue });
  if (!ok) { S.error = errMsg(data, "تعذّرت إضافة المسوّق"); return render(); }
  S._catalog.affEmail = "";
  S._catalog.affValue = "";
  S._catalog = null;
  render();
  loadCatalog();
}

async function toggleCatalogAffiliate(id, nextActive) {
  await api("PATCH", "/affiliates/" + id, { isActive: nextActive });
  S._catalog = null;
  render();
  loadCatalog();
}

async function addCatalogDiscount() {
  const title = qs("cat-disc-title").value.trim();
  const percentText = qs("cat-disc-percent").value;
  S._catalog.discTitle = title;
  S._catalog.discPercent = percentText;
  const percent = parseInt(latinDigits(percentText), 10);
  if (!title || !percent || percent < 1 || percent > 100) { S.error = "أدخل عنوان الحسم ونسبة بين 1 و100"; return render(); }
  const { ok, data } = await api("POST", "/merchant/discounts", { title, percent });
  if (!ok) { S.error = errMsg(data, "تعذّرت إضافة الحسم"); return render(); }
  S._catalog = null;
  render();
  loadCatalog();
}

/* ================= PRODUCT EDIT ================= */

function screenProductEdit() {
  const productId = S.params.productId;
  if (!S._prodEdit || S._prodEdit.productId !== productId) {
    S._pcat = null; S._prodEdit = { productId, loading: true, isNew: !productId, categories: [], name: "", description: "", price: "", stock: "", sku: "", memberDiscountEnabled: false, memberPrice: "", isActive: true, selectedCat: null, images: [] };
    initProductEdit(productId);
  }
  const p = S._prodEdit;
  if (p.loading) return backRow() + spinner();
  return `
    ${backRow()}
    <h1 class="screen-title">${p.isNew ? "منتج جديد" : "تعديل المنتج"}</h1>
    <div class="field"><label>اسم المنتج</label><input id="pe-name" placeholder="مثال: قميص قطن أبيض" value="${esc(p.name)}" /></div>
    <div class="field"><label>الوصف (اختياري)</label><input id="pe-desc" placeholder="وصف قصير للمنتج، مثال: قميص قطن 100% مريح" value="${esc(p.description)}" /></div>
    <div class="row">
      ${p.isNew ? `<div class="field"><label>${esc(t("auc.sell"))}</label>
        <div class="wiz-seg"><button class="${!p.auction ? "on" : ""}" onclick="snapshotProdEditDraft();S._prodEdit.auction=0;render()">${esc(t("auc.fixed"))}</button><button class="${p.auction ? "on" : ""}" onclick="snapshotProdEditDraft();S._prodEdit.auction=S._prodEdit.auction||72;render()">🔨 ${esc(t("auc.auction"))}</button></div>
        ${p.auction ? `<p class="muted" style="margin:6px 0">${esc(t("auc.sellHelp"))}</p><label>${esc(t("auc.duration"))}</label><div class="wiz-seg">${[24, 72, 168].map((h) => `<button class="${p.auction === h ? "on" : ""}" onclick="snapshotProdEditDraft();S._prodEdit.auction=${h};render()">${esc(t("auc.d" + h))}</button>`).join("")}</div>` : ""}</div>` : ""}
      <div class="field"><label>${p.auction ? esc(t("auc.startPrice")) : tr("السعر")}${hasTwoMoneys() ? ` (${esc(shopMoneyCode())})` : ""}</label><input id="pe-price" placeholder="مثال: 25.00" value="${esc(p.price)}" /></div>
      ${p.auction ? "" : `<div class="field"><label>المخزون</label><input id="pe-stock" inputmode="numeric" value="${esc(p.stock)}" placeholder="${esc(t("pe.stockPh"))}" /></div>`}
    </div>
    <div class="field"><label>SKU (اختياري)</label><input id="pe-sku" placeholder="مثال: SH-001" value="${esc(p.sku)}" /></div>
    <div class="section-title">${esc(t("pe.photos"))}</div>
    <div class="pe-photos">
      ${(p.images || []).map((u, i) => `
        <div class="pe-photo">
          <img src="${esc(u)}" alt="" loading="lazy">
          ${i === 0 ? `<span class="pe-main">${esc(t("wiz.mainPhoto"))}</span>` : `<button class="pe-btn" onclick="peMainPhoto(${i})">★</button>`}
          <button class="pe-x" onclick="peRemovePhoto(${i})" aria-label="x">✕</button>
        </div>`).join("")}
      ${(p.images || []).length < 6 ? `<label class="wiz-add"><input type="file" accept="image/*" multiple onchange="peAddPhotos(this)" hidden><b>📷</b><span>${esc(t(p.uploading ? "wiz.uploading" : "pe.addPhoto"))}</span></label>` : ""}
    </div>
    <div class="info-banner">${esc(t("photo.rules"))}</div>
    <div class="section-title">${esc(t("pc.title"))}</div>
    ${pcatPickerHtml(p.productCategoryId, "selectProdCategory")}
    ${p.isNew && p.auction ? "" : `<div class="switch-row">
      <span>حسم أعضاء دليلكم</span>
      <label class="switch"><input type="checkbox" id="pe-member-toggle" ${p.memberDiscountEnabled ? "checked" : ""} onchange="toggleMemberDiscount(this.checked)" /><span class="track"></span></label>
    </div>`}
    ${p.memberDiscountEnabled && !(p.isNew && p.auction) ? `<div class="field"><label>سعر العضو</label><input id="pe-member-price" placeholder="مثال: 20.00" value="${esc(p.memberPrice)}" /></div>` : ""}
    ${!p.isNew ? `
      <div class="switch-row">
        <span>المنتج نشط</span>
        <label class="switch"><input type="checkbox" id="pe-active-toggle" ${p.isActive ? "checked" : ""} onchange="toggleProdActive(this.checked)" /><span class="track"></span></label>
      </div>` : ""}
    ${errorBanner()}
    <button class="btn" ${S.busy ? "disabled" : ""} onclick="saveProduct()">حفظ</button>
  `;
}

async function initProductEdit(productId) {
  const catsRes = await api("GET", "/categories?lang=" + LANG);
  const categories = catsRes.ok ? catsRes.data : [];
  if (!productId) {
    S._prodEdit = { ...S._prodEdit, loading: false, categories };
    return render();
  }
  const prodRes = await api("GET", "/products/" + productId);
  if (!prodRes.ok) { S._prodEdit = { ...S._prodEdit, loading: false, categories, notFound: true }; return render(); }
  const prod = prodRes.data;
  S._prodEdit = {
    productId, isNew: false, loading: false, categories,
    name: prod.name, description: prod.description || "", price: ((prod.enteredPriceCents != null ? prod.enteredPriceCents : prod.priceCents) / 100).toString(),
    stock: String(prod.stock), sku: "", memberDiscountEnabled: prod.memberDiscountEnabled,
    memberPrice: (prod.enteredPriceCents != null ? prod.enteredMemberPriceCents : prod.memberPriceCents) != null ? ((prod.enteredPriceCents != null ? prod.enteredMemberPriceCents : prod.memberPriceCents) / 100).toString() : "",
    isActive: prod.isActive, selectedCat: prod.categoryId || null, productCategoryId: prod.productCategoryId || null,
    images: Array.isArray(prod.images) && prod.images.length ? prod.images : prod.imageUrl ? [prod.imageUrl] : [],
  };
  render();
}

function snapshotProdEditDraft() {
  const p = S._prodEdit;
  p.name = qs("pe-name") ? qs("pe-name").value : p.name;
  p.description = qs("pe-desc") ? qs("pe-desc").value : p.description;
  p.price = qs("pe-price") ? qs("pe-price").value : p.price;
  p.stock = qs("pe-stock") ? qs("pe-stock").value : p.stock;
  p.sku = qs("pe-sku") ? qs("pe-sku").value : p.sku;
  if (qs("pe-member-price")) p.memberPrice = qs("pe-member-price").value;
}

/** The photos of a product being edited: add, remove, make one the main (first) one, or improve it for Google. */
async function peAddPhotos(input) {
  const p = S._prodEdit;
  snapshotProdEditDraft();
  const files = Array.from(input.files || []).slice(0, 6 - (p.images || []).length);
  input.value = "";
  if (!files.length) return;
  p.uploading = true; S.error = null; render();
  for (const file of files) {
    try {
      const blob = await downscaleImage(file, 1280, 0.82);
      const { ok, data } = await postImage("/products/photos", blob);
      if (ok) p.images.push(data.url);
      else S.error = errMsg(data, t("photo.failed"));
    } catch (e) { S.error = t("photo.failed"); }
  }
  p.uploading = false;
  render();
}
function peRemovePhoto(i) { snapshotProdEditDraft(); S._prodEdit.images.splice(i, 1); render(); }
function peMainPhoto(i) { snapshotProdEditDraft(); const im = S._prodEdit.images; im.unshift(im.splice(i, 1)[0]); render(); }
function selectProdCategory(id) {
  snapshotProdEditDraft();
  S._prodEdit.productCategoryId = id;
  render();
}
function toggleMemberDiscount(checked) {
  snapshotProdEditDraft();
  S._prodEdit.memberDiscountEnabled = checked;
  render();
}
function toggleProdActive(checked) {
  S._prodEdit.isActive = checked;
}

async function saveProduct() {
  const p = S._prodEdit;
  snapshotProdEditDraft();
  const name = p.name.trim();
  const description = p.description.trim();
  const priceCents = Math.round(parseFloat(latinDigits(p.price)) * 100);
  const stock = p.isNew && p.auction ? 1 : parseInt(latinDigits(p.stock), 10);
  const sku = p.sku.trim();
  if (!name || !priceCents || priceCents <= 0 || isNaN(stock) || stock < 0) { S.error = "تأكد من اسم المنتج والسعر والمخزون"; return render(); }
  if (p.isNew && !(await shipGuard())) return;
  let memberPriceCents = null;
  const isAuction = p.isNew && p.auction;
  if (p.memberDiscountEnabled && !isAuction) {
    memberPriceCents = Math.round(parseFloat(latinDigits(p.memberPrice)) * 100);
    if (!memberPriceCents || memberPriceCents <= 0 || memberPriceCents >= priceCents) { S.error = "يجب أن يكون سعر العضو أقل من السعر الأصلي"; return render(); }
  }
  const payload = {
    name, description: description || undefined, priceCents, productCategoryId: p.productCategoryId || undefined,
    stock, sku: sku || undefined, memberDiscountEnabled: isAuction ? false : p.memberDiscountEnabled, memberPriceCents: memberPriceCents || undefined, ...(isAuction ? { auctionHours: p.auction } : {}),
    images: (p.images || []).filter((u) => /^\/store\/photos\/[0-9a-f-]{36}$/.test(u)),
  };
  S.busy = true; S.error = null; render();
  let res;
  if (p.isNew) res = await api("POST", "/products", payload);
  else res = await api("PATCH", "/products/" + p.productId, { ...payload, isActive: p.isActive });
  S.busy = false;
  if (res.ok) {
    S._catalog = null;
    back();
    if (res.data.moderation === "PENDING") toast(t("rev.pending"));
    else if (res.data.moderation === "REJECTED") toast(t("rev.rejected", { why: res.data.moderationNote || "" }));
  } else { S.error = errMsg(res.data, "تعذّر حفظ المنتج"); render(); }
}


/* ================= WALLET ================= */

function screenWallet() {
  if (!S._wallet) { S._wallet = { loading: true }; loadWallet(); }
  const w = S._wallet;
  if (w.loading) return backRow() + spinner();
  const m = w.methods;
  const locals = m.localWallets || [];
  return `
    ${backRow()}
    <h1 class="screen-title">محفظتي</h1>
    <div class="member-card" style="margin-bottom:14px">
      <div class="label">رصيدك</div>
      <div class="member-number" style="font-size:30px">${esc(usd(w.balance))}</div>
    </div>
    <div class="section-title">شحن الرصيد</div>
    ${onlineTopupHtml(m)}
    ${m.usdtTrc20Address || locals.length ? `<div class="section-title">${esc(t("wallet.transferTitle"))}</div>` : ""}
    <div class="card" ${m.usdtTrc20Address || locals.length ? "" : "hidden"}>
      <div class="field"><label>طريقة الدفع</label>
        <select id="tp-method" onchange="onTopupMethod()">
          ${m.usdtTrc20Address ? `<option value="USDT_TRC20">USDT (شبكة TRC20) — تحقق تلقائي</option>` : ""}
          ${locals.map((l) => `<option value="${esc(l.key)}">${esc(l.label)}${l.auto ? " — تحقق تلقائي" : ""}</option>`).join("")}
        </select>
      </div>
      <div id="tp-hint" class="muted" style="margin-bottom:10px;line-height:1.7"></div>
      <div class="field"><label id="tp-ref-label">رقم العملية</label><input id="tp-ref" placeholder="مثال: رقم العملية من تطبيق الدفع" /></div>
      <div class="field" id="tp-amount-row"><label>المبلغ الذي دفعته</label><input id="tp-amount" placeholder="مثال: 50" type="number" oninput="onTopupAmount()" /><div id="tp-conv" class="muted" style="margin-top:6px;line-height:1.7"></div></div>
      ${errorBanner()}
      ${S._walletMsg ? `<div class="success-banner">${esc(S._walletMsg)}</div>` : ""}
      <button class="btn" ${w.submitting ? "disabled" : ""} onclick="submitTopup()">تأكيد الشحن</button>
    </div>
    <div class="section-title">الحركات</div>
    ${(w.topups || []).map((t) => `
      <div class="card"><div class="title-line"><strong>${esc(t.method)}</strong>
        <span class="badge ${t.status === "APPROVED" ? "success" : t.status === "REJECTED" ? "danger" : "warning"}">${t.status === "APPROVED" ? "مقبول" : t.status === "REJECTED" ? "مرفوض" : "بانتظار التأكيد"}</span></div>
        <p class="muted" style="overflow-wrap:anywhere">${esc(t.reference)}${t.amountCredits ? " — +" + esc(usd(t.amountCredits)) : ""}</p></div>`).join("")}
    ${(w.transactions || []).map((t) => `
      <div class="list-row" style="padding:5px 0"><span class="muted">${esc(t.type)} ${esc(t.ref || "")}</span>
      <span class="price" style="color:${t.amount >= 0 ? "var(--success)" : "var(--danger)"}">${t.amount > 0 ? "+" : t.amount < 0 ? "-" : ""}${esc(usd(Math.abs(t.amount)))}</span></div>`).join("")}
  `;
}

async function loadWallet() {
  const [w, m, t] = await Promise.all([api("GET", "/wallet"), api("GET", "/wallet/methods"), api("GET", "/wallet/topups")]);
  S._wallet = { loading: false, balance: w.ok ? w.data.balance : 0, transactions: w.ok ? w.data.transactions : [], methods: m.ok ? m.data : { creditName: "", creditsPerUsd: 0, localWallets: [] }, topups: t.ok ? t.data : [] };
  render();
  onTopupMethod();
}

function onTopupMethod() {
  const sel = qs("tp-method");
  if (!sel) return;
  const m = S._wallet.methods;
  const usdt = sel.value === "USDT_TRC20";
  qs("tp-amount-row").style.display = usdt ? "none" : "block";
  qs("tp-ref-label").textContent = tr(usdt ? "رقم التحويل (txid — 64 خانة)" : "رقم العملية");
  if (usdt) {
    qs("tp-hint").innerHTML = `حوّل USDT عبر شبكة <b>TRC20</b> إلى هذا العنوان، ثم الصق الـ txid — نتحقق من الشبكة تلقائيًا ويُضاف الرصيد فورًا:<br><b style="direction:ltr;display:block;overflow-wrap:anywhere;user-select:all">${esc(m.usdtTrc20Address)}</b>`;
    trDom(qs("tp-hint"));
  } else {
    const l = (m.localWallets || []).find((x) => x.key === sel.value);
    onTopupAmount();
    qs("tp-hint").innerHTML = l ? `حوّل إلى حساب <b style="user-select:all">${esc(l.accountNumber)}</b>${l.instructions ? " — " + esc(l.instructions) : ""}<br>بعد التحويل أدخل رقم العملية والمبلغ، وتؤكّد الإدارة ويُضاف رصيدك.` : "";
    trDom(qs("tp-hint"));
  }
}

/** Under the amount: the currency this account is paid in and, when the team set its rate, about how many dollars it makes. */
function onTopupAmount() {
  const box = qs("tp-conv"), sel = qs("tp-method");
  if (!box || !sel || !S._wallet || !S._wallet.methods) return;
  const l = (S._wallet.methods.localWallets || []).find((x) => x.key === sel.value);
  if (!l) { box.textContent = ""; return; }
  const code = (l.currency || "USD").toUpperCase();
  let name = code;
  try { name = new Intl.DisplayNames([LANG], { type: "currency" }).of(code) || code; } catch (e) { /* old browser: the code */ }
  const amount = parseFloat(latinDigits(qs("tp-amount").value || ""));
  const lines = [t("wallet.paidIn", { cur: name })];
  if (amount > 0 && code !== "USD") lines.push(l.usdRate > 0 ? t("wallet.willGet", { n: (Math.floor((amount / l.usdRate) * 100 + 1e-6) / 100).toFixed(2).replace(/\.00$/, "") }) : t("wallet.byTeam"));
  box.innerHTML = lines.map((x) => esc(x)).join("<br>");
}

function restoreTopupDraft(d) {
  render();
  if (!S._wallet || S._wallet.loading) return;
  qs("tp-method").value = d.method;
  qs("tp-ref").value = d.reference;
  qs("tp-amount").value = d.amount;
  onTopupMethod();
}

async function submitTopup() {
  const method = qs("tp-method").value;
  const reference = qs("tp-ref").value.trim();
  const amountText = qs("tp-amount").value;
  const draft = { method, reference, amount: amountText };
  const amount = parseFloat(latinDigits(amountText));
  if (!reference) { S.error = "أدخل رقم العملية"; return restoreTopupDraft(draft); }
  const body = { method, reference };
  if (method !== "USDT_TRC20") {
    if (!amount) { S.error = "أدخل المبلغ الذي دفعته"; return restoreTopupDraft(draft); }
    body.amountClaimed = amount;
  }
  S.error = null; S._walletMsg = null;
  const { ok, data } = await api("POST", "/wallet/topups", body);
  if (ok) {
    S._walletMsg = data.status === "APPROVED" ? `تم! أُضيف ${usd(data.amountCredits)} إلى رصيدك` : "أُرسل الطلب — بانتظار تأكيد الإدارة";
    S._wallet = null;
    return render();
  }
  S.error = errMsg(data, "تعذّر الشحن");
  restoreTopupDraft(draft);
}

/* ================= AUTO-RESPONDER ================= */

function screenResponder() {
  if (SOON.responder) return `${backRow()}<div class="center-pad"><h1 class="screen-title">🤖 ${esc(t("tab.responder"))}</h1><p class="muted" style="text-align:center">${esc(t("soon.responder"))}</p></div>`;
  const tab = siteTab("responder");
  // the home page is always there (and is all a guest sees); the tools are the other tabs
  if (tab === "prices") return backRow() + siteShell("responder", "prices", sitePricesHtml("responder"));
  if (tab === "home" || !S.token) return backRow() + siteShell("responder", "home", siteLanding("responder"));
  if (!S._resp) { S._resp = { loading: true, tab }; loadResponder(); }
  const r = S._resp;
  r.tab = tab;
  if (r.loading) return backRow() + siteShell("responder", tab, skeleton("list", 4));
  return backRow() + siteShell("responder", tab, { overview: respOverview, channels: respChannels, rules: respRules, chats: respChats, inbox: respInbox, schedule: respSchedule }[tab]());
}

async function loadResponder() {
  const [st, ch, cn, ru, ib, sx, plans, templates] = await Promise.all([
    api("GET", "/responder/status"), api("GET", "/responder/channels"), api("GET", "/responder/connections"),
    api("GET", "/responder/rules"), api("GET", "/responder/inbox"), api("GET", "/responder/stats"), api("GET", "/responder/plans"),
    api("GET", "/responder/templates"),
  ]);
  const tab = (S._resp && S._resp.tab) || "overview";
  const keep = S._resp || {};
  S._resp = { loading: false, tab, notice: keep.notice, needsTopUp: keep.needsTopUp, ruleDraft: keep.ruleDraft, posts: keep.posts, selectedPosts: keep.selectedPosts, postsError: keep.postsError, status: st.ok ? st.data : null, channels: ch.ok ? ch.data : [], connections: cn.ok ? cn.data : [], rules: ru.ok ? ru.data : [], inbox: ib.ok ? ib.data : [], stats: sx.ok ? sx.data : null, plans: plans.ok ? plans.data : [], templates: templates.ok ? templates.data : [], templateGroup: keep.templateGroup };
  // the rule being edited stays open, otherwise saving it would add a second rule
  if (S._resp.rules.some((x) => x.id === keep.editingRuleId)) S._resp.editingRuleId = keep.editingRuleId;
  render();
}

function setRespTab(tab) { setSiteTab("responder", tab); }

/* ---- Post scheduling (Facebook + Instagram, owner 2027-01-02) ---- */
async function loadScheduledPosts() {
  const { ok, data } = await api("GET", "/scheduled-posts");
  S._sched = { loading: false, list: ok ? (data.posts || []) : [] };
  render();
}
function respSchedule() {
  if (!S._sched) { S._sched = { loading: true, list: [] }; loadScheduledPosts(); }
  const conns = (S._resp.connections || []).filter((c) => ["FACEBOOK", "INSTAGRAM"].includes(c.driver || c.channel?.driver));
  const statusAr = { SCHEDULED: "مجدول", PUBLISHING: "يُنشر الآن", PUBLISHED: "منشور", FAILED: "فشل", CANCELLED: "ملغي" };
  const rows = (S._sched.list || []).map((x) => `<div class="card">
    <b>${esc(statusAr[x.status] || x.status)}</b> · ${esc(x.platform === "INSTAGRAM" ? "إنستغرام" : "فيسبوك")} · ${esc(new Date(x.scheduledAt).toLocaleString())}
    <p>${esc(x.caption || "")}</p>
    ${x.permalink ? `<a href="${esc(x.permalink)}" target="_blank" rel="noopener">رابط المنشور</a>` : ""}
    ${x.error ? `<p class="muted">${esc(x.error)}</p>` : ""}
    ${x.status === "SCHEDULED" ? `<button onclick="schedPublishNow('${x.id}')">انشر الآن</button> <button onclick="schedCancel('${x.id}')">إلغاء</button>` : ""}
  </div>`).join("");
  return `<div class="card"><h3>جدولة منشور</h3>
    <label>الحساب<select id="sched-conn">${conns.map((c) => `<option value="${c.id}">${esc(c.accountName || c.externalAccountId || c.id)}</option>`).join("")}</select></label>
    <label>النوع<select id="sched-type"><option value="VIDEO">فيديو</option><option value="IMAGE">صورة</option><option value="TEXT">نص (فيسبوك)</option></select></label>
    <label>رابط الفيديو/الصورة<input id="sched-media" type="url" placeholder="https://..."></label>
    <label>الكابشن<textarea id="sched-caption" rows="3"></textarea></label>
    <label>الوقت<input id="sched-at" type="datetime-local"></label>
    <button class="primary" onclick="schedCreate()">جدوِل</button>
    <p class="muted">النشر التلقائي يعمل بعد اعتماد ميتا لصلاحيات النشر؛ قبلها تظهر رسالة ميتا هنا بصدق.</p></div>
    ${S._sched.loading ? skeleton("list", 2) : rows || `<div class="empty-state">لا منشورات مجدولة بعد</div>`}`;
}
async function schedCreate() {
  const at = document.getElementById("sched-at").value;
  const body = { connectionId: document.getElementById("sched-conn").value,
    mediaType: document.getElementById("sched-type").value,
    mediaUrl: document.getElementById("sched-media").value || undefined,
    caption: document.getElementById("sched-caption").value || undefined,
    scheduledAt: at ? new Date(at).toISOString() : new Date().toISOString() };
  const { ok, data } = await api("POST", "/scheduled-posts", body);
  toast(ok ? "تمت الجدولة" : (data?.error?.message || "تعذّرت الجدولة"));
  if (ok) { S._sched = null; render(); }
}
async function schedCancel(id) { await api("DELETE", "/scheduled-posts/" + id); S._sched = null; render(); }
async function schedPublishNow(id) { const { data } = await api("POST", "/scheduled-posts/" + id + "/publish-now", {}); toast(data?.post?.status === "PUBLISHED" ? "تم النشر" : (data?.post?.error || "لم يُنشر")); S._sched = null; render(); }

function respStatusBadge(st) {
  const map = { TRIAL: ["info", "تجربة مجانية"], ACTIVE: ["success", "فعّالة"], FREE: ["success", t("resp.statusFree")], EXPIRED: ["danger", "منتهية"], OFF: ["neutral", "غير مفعّلة"] };
  const [cls, label] = map[st] || ["neutral", st];
  return `<span class="badge ${cls}">${label}</span>`;
}

function respOverview() {
  const st = S._resp.status;
  if (!st) return `<div class="error-banner">تعذّر تحميل الحالة</div>`;
  const daysLeft = (d) => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 86400000));
  const endInfo = st.status === "TRIAL" ? `تنتهي التجربة بعد ${daysLeft(st.trialEndsAt)} يوم` : st.status === "ACTIVE" && st.periodEnd ? `الاشتراك ساري لحد ${String(st.periodEnd).slice(0, 10)}` : st.status === "ACTIVE" && !st.onFreePlan ? t("resp.permanent") : "";
  const plans = S._resp.plans || [];
  const activePlanIds = new Set((st.activePlans || []).map((plan) => plan.id));
  const planCards = plans.length ? plans.map((plan) => {
    const active = activePlanIds.has(plan.id);
    const action = !active && plan.priceCredits !== null
      ? { fn: "respChoosePlan", label: plan.trialAvailable ? t("responder.planTrial") : t("pricing.subscribe") }
      : null;
    return `<div>${active ? `<span class="badge success">${esc(t("responder.planCurrent"))}</span>` : `<span class="badge ${plan.includesAi ? "info" : "neutral"}">${esc(plan.includesAi ? t("responder.aiIncluded") : t("responder.fixedIncluded"))}</span>`}
      ${planCardHtml({ ...plan, trialDays: plan.trialAvailable ? plan.trialDays : 0 }, st.creditName, action)}
      ${!active && plan.cardPayment ? `<button class="btn small outline" ${S.busy ? "disabled" : ""} onclick="openPlanPay('${plan.id}')">${esc(t("plans.payCard"))}</button>` : ""}
      ${plan.offers?.map((offer) => `<p class="muted">${esc(offer.text)} · ${esc(t("responder.offerBonusDays", { n: offer.bonusDays }))}</p><button class="btn small outline" ${S.busy ? "disabled" : ""} onclick="respChoosePlan('${plan.id}', '${offer.id}')">${esc(t("responder.buyOffer"))}</button>`).join("") || ""}
      ${!active && plan.priceCredits === null ? `<p class="muted">${esc(t("pricing.notPriced"))}</p>` : ""}</div>`;
  }).join("") : `<div class="empty-state">${esc(t("pricing.empty"))}</div>`;
  const sx = S._resp.stats;
  const stats = sx && st.running ? `<p class="muted" style="margin:4px 0 0">${esc(t("responder.last30", { sent: sx.sent, review: sx.needsReview, failed: sx.failed }))}</p>
    <p class="muted">${esc(t("responder.unmatched", { n: sx.unmatchedCount || 0 }))}</p>
    ${(sx.topRules || []).length ? `<p class="muted">${esc(t("responder.topRules"))}: ${sx.topRules.map((x) => `${esc(x.name)} (${x.count})`).join(" · ")}</p>` : ""}
    ${respReportDetails(sx)}
    ${(sx.unmatchedSamples || []).length ? `<details><summary>${esc(t("responder.unmatchedSamples"))}</summary>${sx.unmatchedSamples.map((x) => `<p class="muted">${esc(x.message)}</p>`).join("")}</details>` : ""}` : "";
  return `
    ${respPlanBanner(st)}
    <div class="card">
      <div class="title-line"><strong>حالة الخدمة</strong>${respStatusBadge(st.onFreePlan ? "FREE" : st.status)}</div>
      ${stats}
      <p class="muted" style="margin-top:6px">${esc(endInfo)}</p>
      ${st.running || st.enabled === false ? `<label class="resp-switch"><input type="checkbox" ${st.enabled === false ? "" : "checked"} onchange="respSetPower(this.checked)" /> <span>${esc(t("resp.power.title"))}</span></label>
      <p class="muted">${esc(t(st.enabled === false ? "resp.power.off" : "resp.power.help"))}</p>` : ""}
      ${st.status === "EXPIRED" && !st.onFreePlan ? `<div class="error-banner">انتهت المدة — الردود الآلية متوقفة. ادفع لتستمر الخدمة.</div>` : ""}
      <p class="muted">رصيدك: <b>${esc(usd(st.balance))}</b> · ردود AI في هذه الفترة: ${st.aiRepliesUsed}/${st.aiReplyLimit}</p>
      ${errorBanner()}
      ${S._resp.notice ? `<p class="badge success">${esc(S._resp.notice)}</p>` : ""}
      <div style="height:8px"></div>
      <button class="btn secondary" onclick="go('wallet')">💰 اشحن رصيدك</button>
      ${S._resp.needsTopUp ? `<button class="btn" onclick="go('wallet')">${esc(t("responder.topUp"))}</button>` : ""}
    </div>
    <div class="section-title">${esc(t("responder.plansTitle"))}</div>
    ${st.running || st.enabled === false ? "" : `<div class="card intro-card"><h2>${esc(t("intro.responder.title"))}</h2><p>${esc(t("intro.responder.body"))}</p><p>${esc(t("responder.choosePlanHint"))}</p></div>`}
    ${planCards}
    <div class="card">
      <div class="section-title" style="margin-top:0">عن نشاطك (يساعد الذكاء الاصطناعي على الرد بشكل صحيح)</div>
      <div class="field"><label>وصف النشاط</label><input id="rp-desc" placeholder="مثال: مطعم مأكولات شرقية، دوام من 10 صباحًا حتى 11 مساءً" value="${esc(st.businessDescription || "")}" /></div>
      <div class="field"><label>نبرة الرد (رسمي، ودود...)</label><input id="rp-tone" placeholder="مثال: ودّي ومحترم" value="${esc(st.tone || "")}" /></div>
      <div class="field"><label>إذا لم تنطبق أي قاعدة</label>
        <select id="rp-fb" onchange="S._resp.status.fallbackMode = this.value; render()">
          <option value="OFF" ${st.fallbackMode === "OFF" ? "selected" : ""}>لا أردّ (أتجاهل الرسالة)</option>
          <option value="AI" ${st.fallbackMode === "AI" ? "selected" : ""}>يجيب الذكاء الاصطناعي من معلومات نشاطي</option>
          <option value="TEMPLATE" ${st.fallbackMode === "TEMPLATE" ? "selected" : ""}>نص ثابت</option>
        </select></div>
      ${st.fallbackMode === "TEMPLATE" ? `<div class="field"><label>نص الرد الاحتياطي ({name} = اسم الزبون)</label><textarea id="rp-fbtext" placeholder="مثال: شكرًا لتواصلك! سنردّ عليك في أقرب وقت." rows="3">${esc(st.fallbackReply || "")}</textarea></div>` : ""}
      <div class="field"><label>إخفاء التعليقات التي تحتوي هذه الكلمات (افصل بينها بفاصلة)</label><textarea id="rp-hide" rows="2" placeholder="مثال: شتيمة، رابط إعلاني">${esc((st.hideWords || []).join("، "))}</textarea>
        <p class="muted">يعمل على تعليقات فيسبوك وإنستغرام. التعليق المخفي لا يُردّ عليه.</p></div>
      <button class="btn small" onclick="respSaveProfile()">حفظ</button>
    </div>
    ${st.hasShop ? respStoreCard(st) : ""}
    ${respKnowledgeCard()}
    ${respMediaCard(st)}
    ${respTeamCard(st)}
    ${respIntegrationsCard()}
    ${respLinksCard(st)}
    ${respAutoCard(st)}`;
}

/** The AI looking at pictures and listening to voice notes: offered to an account with an AI plan (a switch already on stays, so it can be turned off). */
function respMediaCard(st) {
  if (!st.canUnderstandMedia && !st.mediaUnderstanding) return "";
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">الصور والرسائل الصوتية</div>
      <label class="resp-switch"><input type="checkbox" ${st.mediaUnderstanding ? "checked" : ""} onchange="respSetMedia(this.checked)" /> <span>اسمح للذكاء الاصطناعي بقراءة الصور والاستماع إلى الرسائل الصوتية</span></label>
      <p class="muted">عندما يرسل زبون صورة أو رسالة صوتية على الخاص، يصف الذكاء الاصطناعي الصورة أو يكتب الرسالة نصًا، ثم يرد عليها. يُرسَل الملف إلى مزوّد الذكاء الاصطناعي لحظة القراءة ولا نحفظه، ونحفظ النص الناتج فقط ويظهر لك في المحادثة. يُحسب رد ذكي واحد من حصتك. إن تعذّرت القراءة تبقى الرسالة بانتظارك.</p>
    </div>`;
}

/** The account's own on/off switch for all automatic answers (channels and rules stay as they are). */
async function respSetPower(on) {
  const { ok, data } = await api("PATCH", "/responder/profile", { enabled: on });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  const fresh = await api("GET", "/responder/status");
  if (fresh.ok) S._resp.status = fresh.data; else S._resp.status.enabled = data.enabled;
  toast("تم الحفظ ✅");
  render();
}

async function respSetMedia(on) {
  const { ok, data } = await api("PATCH", "/responder/profile", { mediaUnderstanding: on });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  S._resp.status.mediaUnderstanding = data.mediaUnderstanding;
  toast("تم الحفظ ✅");
}

/** An account on the free plan sees what it has and what a paid plan would add; an account on a trial sees when it ends. */
function respPlanBanner(st) {
  if (!st.onFreePlan) return "";
  const l = st.planLimits || {};
  const no = (v) => v === 0 || v === false;
  const has = (label, ok) => `<span class="chip ${ok ? "" : "warn"}"><span>${esc(label)}</span></span>`;
  return `
    <div class="card">
      <div class="title-line"><strong>أنت على الباقة المجانية المحدودة</strong><span class="badge neutral">مجانية</span></div>
      <p class="muted">${[[t("resp.free.replies"), l.repliesPerMonth], [t("resp.free.rules"), l.rules], [t("resp.free.posts"), l.posts]].filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `<span>${k}</span>: <bdi>${v}</bdi>`).join(" · ")}${st.privateReplyLimit != null ? ` · ${esc(t("resp.freeUsed", { n: st.privateRepliesUsed || 0, m: st.privateReplyLimit }))}` : ""}</p>
      <div class="chips">${has(t("resp.welcomeReply"), l.welcome !== false)}${has("الذكاء الاصطناعي", false)}${has("رسائل جماعية", !no(l.broadcasts))}${has("نافذة محادثة للموقع", !no(l.widget))}${has("فريق الردود", !no(l.team))}${has("محادثات متعددة الخطوات", !no(l.flows))}${has("ربط البرامج الخارجية", !no(l.integrations))}${has("متابعة الزبائن", !no(l.followUps))}</div>
      <p class="muted">تظهر سطر «دليلكم» تحت الردود. اختر باقة مدفوعة لتفتح الذكاء الاصطناعي وباقي الميزات.</p>
    </div>`;
}

/* ---- the owner's own programs (a Google Sheet, Zapier, Make, their server) that hear about what happens ---- */

const INTEG_EVENTS = [["contact.created", "عميل جديد"], ["flow.completed", "طلب مكتمل من محادثة متعددة الخطوات"], ["needs_person", "رسالة تحتاج شخصًا"]];

async function loadRespIntegrations() {
  const [list, script] = await Promise.all([api("GET", "/responder/integrations"), api("GET", "/responder/integrations/sheets-script")]);
  const keep = S._resp.integ || {};
  S._resp.integ = { loading: false, list: list.ok ? list.data : [], script: script.ok ? script.data.script : "", secret: keep.secret || null, busy: false };
  render();
}

function respIntegrationsCard() {
  const r = S._resp;
  if (S._actAs) return "";
  if (!r.integ) { r.integ = { loading: true }; loadRespIntegrations(); }
  const g = r.integ;
  if (g.loading) return "";
  const label = (e) => (INTEG_EVENTS.find(([k]) => k === e) || [e, e])[1];
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">ربط برامجك</div>
      <p class="muted">يرسل المجيب إلى رابط تحدده (جدول غوغل، أو برنامج وسيط، أو خادمك) رسالة عند كل حدث تختاره، موقّعة بسر خاص بالربط. تحتوي الرسالة على ما تراه أنت في محادثاتك فقط. أنت المسؤول عن حماية بيانات الزبائن عند وصولها إلى برنامجك.</p>
      ${g.secret ? `<div class="badge success">سر التوقيع (يظهر الآن فقط، احفظه)</div><p><bdi><code style="user-select:all">${esc(g.secret)}</code></bdi></p>` : ""}
      ${g.list.map((x) => `
        <div class="item"><div class="item-main">
          <div class="item-title"><bdi>${esc(x.name)}</bdi>${x.isActive ? "" : ` <span class="badge neutral">متوقف</span>`}</div>
          <div class="item-sub"><bdi dir="ltr">${esc(x.url)}</bdi></div>
          <div class="chips">${x.events.map((e) => `<span class="chip">${esc(label(e))}</span>`).join("")}${x.lastStatus ? `<span class="chip"><span>آخر إرسال</span> <bdi>${esc(x.lastStatus)}</bdi></span>` : ""}</div>
          <button class="btn small outline" style="width:auto" ${g.busy ? "disabled" : ""} onclick="respIntegTest('${x.id}')">إرسال تجربة</button>
          <button class="btn small outline" style="width:auto" onclick="respIntegToggle('${x.id}', ${x.isActive ? "false" : "true"})">${x.isActive ? "إيقاف" : "تفعيل"}</button>
          <button class="btn small outline" style="width:auto" onclick="respIntegDelete('${x.id}')">حذف</button>
        </div></div>`).join("")}
      <div class="field"><label>اسم الربط</label><input id="ig-name" maxlength="60" /></div>
      <div class="field"><label>رابط الاستقبال (يبدأ بـ https)</label><input id="ig-url" type="url" dir="ltr" placeholder="https://" /></div>
      <div class="field"><label>الأحداث التي تُرسل</label>
        ${INTEG_EVENTS.map(([k, text]) => `<label class="resp-switch"><input type="checkbox" class="ig-event" value="${k}" checked /> <span>${esc(text)}</span></label>`).join("")}</div>
      <button class="btn small" style="width:auto" ${g.busy ? "disabled" : ""} onclick="respIntegAdd()">أضف ربطًا</button>
      <details style="margin-top:12px"><summary><strong>كيف أربط جدول غوغل؟</strong></summary>
        <p class="muted">1. في جدول غوغل افتح قائمة الامتدادات، ثم النصوص البرمجية.</p>
        <p class="muted">2. امسح ما فيها والصق النص التالي.</p>
        <textarea readonly rows="8" dir="ltr" onclick="this.select()">${esc(g.script)}</textarea>
        <p class="muted">3. اختر نشر، ثم نشر كتطبيق ويب، واجعل الوصول لأي شخص.</p>
        <p class="muted">4. انسخ رابط التطبيق والصقه هنا في خانة رابط الاستقبال. سيضيف كل حدث سطرًا جديدًا إلى الجدول.</p></details>
    </div>`;
}

async function respIntegAdd() {
  const g = S._resp.integ;
  const name = qs("ig-name").value.trim(), url = qs("ig-url").value.trim();
  const events = [...document.querySelectorAll(".ig-event:checked")].map((el) => el.value);
  if (!name || !url || !events.length) return toast("اكتب اسمًا ورابطًا واختر حدثًا واحدًا على الأقل");
  g.busy = true; render();
  const { ok, data } = await api("POST", "/responder/integrations", { name, url, events });
  g.busy = false;
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  S.error = null;
  g.secret = data.secret;
  toast("تم الحفظ ✅");
  loadRespIntegrations();
}

async function respIntegTest(id) {
  const g = S._resp.integ;
  g.busy = true; render();
  const { ok, data } = await api("POST", `/responder/integrations/${id}/test`);
  g.busy = false;
  toast(ok && data.ok ? "وصلت الرسالة التجريبية ✅" : "لم تصل الرسالة التجريبية");
  loadRespIntegrations();
}

async function respIntegToggle(id, on) {
  const { ok, data } = await api("PATCH", "/responder/integrations/" + id, { isActive: on });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  loadRespIntegrations();
}

async function respIntegDelete(id) {
  if (!confirm("هل تريد حذف هذا الربط؟")) return;
  const { ok, data } = await api("DELETE", "/responder/integrations/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); return render(); }
  loadRespIntegrations();
}

/* ---- the team: staff who answer the customers (server: /business-staff with the role SUPPORT) ---- */

async function loadRespTeamList() {
  const { ok, data } = await api("GET", "/business-staff");
  S._resp.teamList = { loading: false, list: ok && Array.isArray(data) ? data.filter((m) => m.role === "SUPPORT") : [], code: (S._resp.teamList && S._resp.teamList.code) || null };
  render();
}

function respTeamCard(st) {
  const r = S._resp;
  if (S._actAs) return "";
  if (!r.teamList) { r.teamList = { loading: true, list: [], code: null }; loadRespTeamList(); }
  const tl = r.teamList;
  if (tl.loading) return "";
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">فريق الردود</div>
      <p class="muted">يرد موظفوك على زبائنك من حساباتهم، ويرون المحادثات فقط: لا يرون القواعد ولا الإعدادات ولا الباقات ولا تنزيل قائمة الزبائن. يدخل الموظف رمز الدعوة في الصفحة الرئيسية للمحاسبة، فيظهر له مكان العمل.</p>
      ${tl.code ? `<div class="badge success">رمز الدعوة (صالح لمرة واحدة ولمدة 7 أيام)</div><p><bdi><code style="font-size:15px;user-select:all">${esc(tl.code)}</code></bdi></p>` : ""}
      ${tl.list.map((m) => `<div class="item"><div class="item-main">
        <div class="item-title"><bdi>${esc(m.name)}</bdi></div>
        <div class="item-sub">${m.inviteState === "LINKED" ? "<span>مرتبط</span>" : "<span>بانتظار قبول الدعوة</span>"}</div>
        ${m.inviteState === "LINKED" ? "" : `<button class="btn small outline" style="width:auto" onclick="respTeamInvite('${m.id}')">رمز دعوة جديد</button>`}
        <button class="btn small outline" style="width:auto" onclick="respTeamRemove('${m.id}')">إزالة</button>
      </div></div>`).join("")}
      <div class="field"><label>اسم الموظف</label><input id="tm-name" maxlength="80" /></div>
      <button class="btn small" style="width:auto" onclick="respTeamAdd()">أضف موظف ردود</button>
      <label class="resp-switch" style="margin-top:10px"><input type="checkbox" ${st.autoAssign ? "checked" : ""} onchange="respTeamAuto(this.checked)" /> <span>أسند المحادثة التي تحتاج ردًا إلى الموظف الأقل انشغالًا تلقائيًا</span></label>
    </div>`;
}

async function respTeamAdd() {
  const name = qs("tm-name").value.trim();
  if (name.length < 2) return toast("اكتب اسم الموظف");
  const { ok, data } = await api("POST", "/business-staff", { name, role: "SUPPORT" });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  await respTeamInvite(data.id);
}
async function respTeamInvite(id) {
  const { ok, data } = await api("POST", `/business-staff/${id}/invite`);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  S._resp.teamList = { loading: true, list: [], code: data.code };
  S._resp.team = null; // the chat filters know the new staff member
  loadRespTeamList();
}
async function respTeamRemove(id) {
  if (!confirm("هل تريد إزالة هذا الموظف؟")) return;
  const { ok, data } = await api("DELETE", "/business-staff/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); toast(S.error); return render(); }
  S._resp.teamList = { loading: true, list: [], code: null };
  S._resp.team = null;
  loadRespTeamList();
}
async function respTeamAuto(on) {
  const { ok, data } = await api("PATCH", "/responder/profile", { autoAssign: on });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  S._resp.status.autoAssign = data.autoAssign;
  toast("تم الحفظ ✅");
}

/* ---- what the owner taught the AI: typed notes, a text file, the text of a page of their site ---- */

async function loadRespKnowledge() {
  const { ok, data } = await api("GET", "/responder/knowledge");
  S._resp.knowledge = { loading: false, list: ok ? data : [], busy: false };
  render();
}

function respKnowledgeCard() {
  const r = S._resp;
  if (!r.knowledge) { r.knowledge = { loading: true }; loadRespKnowledge(); }
  const k = r.knowledge;
  if (k.loading) return "";
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">ما تعلّمه للذكاء الاصطناعي</div>
      <p class="muted">يستخدم الذكاء الاصطناعي هذه المعلومات فقط عند كتابة الرد، فيختار منها ما يناسب سؤال الزبون. أضف ملاحظات (سياسة الإرجاع، التوصيل، الأسئلة المتكررة) أو رابط صفحة من موقعك. لا يقرأ منها الرد الثابت شيئًا.</p>
      ${k.list.map((x) => `
        <div class="item"><div class="item-main">
          <div class="item-title"><bdi>${esc(x.title)}</bdi></div>
          <div class="item-sub">${x.kind === "URL" ? `<bdi dir="ltr">${esc(x.url || "")}</bdi> · <span>آخر قراءة</span> <bdi>${esc(respWhen(x.fetchedAt))}</bdi>` : `<bdi>${esc(x.preview)}</bdi>`}</div>
          ${x.kind === "URL" ? `<button class="btn small outline" style="width:auto" ${k.busy ? "disabled" : ""} onclick="respKnowledgeRefresh('${x.id}')">تحديث</button>` : ""}
          <button class="btn small outline" style="width:auto" onclick="respKnowledgeDelete('${x.id}')">حذف</button>
        </div></div>`).join("")}
      <div class="field"><label>عنوان الملاحظة</label><input id="kn-title" maxlength="80" /></div>
      <div class="field"><label>النص (حتى 20000 حرف)</label><textarea id="kn-text" rows="4" maxlength="20000"></textarea>
        <p class="muted">نقبل الملفات النصية العادية فقط. انسخ نص أي ملف آخر والصقه هنا.</p>
        <input id="kn-file" type="file" accept=".txt,.md,.csv,text/plain" onchange="respKnowledgeFile(this)" /></div>
      <button class="btn small" style="width:auto" ${k.busy ? "disabled" : ""} onclick="respKnowledgeAddText()">حفظ الملاحظة</button>
      <div class="field" style="margin-top:12px"><label>أو أضف رابط صفحة من موقعك</label><input id="kn-url" type="url" dir="ltr" placeholder="https://" /></div>
      <button class="btn small outline" style="width:auto" ${k.busy ? "disabled" : ""} onclick="respKnowledgeAddUrl()">قراءة الصفحة</button>
    </div>`;
}

/** Puts the text of a chosen file into the box (read here, nothing is uploaded as a file). */
function respKnowledgeFile(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > 200000) { input.value = ""; return toast("الملف كبير. الحد 20000 حرف"); }
  const reader = new FileReader();
  reader.onload = () => {
    qs("kn-text").value = String(reader.result || "").slice(0, 20000);
    if (!qs("kn-title").value.trim()) qs("kn-title").value = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
  };
  reader.readAsText(file);
}

async function respKnowledgeSend(body, okText) {
  const k = S._resp.knowledge;
  k.busy = true; render();
  const { ok, data } = await api("POST", "/responder/knowledge", body);
  if (!ok) { k.busy = false; S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  S.error = null;
  toast(okText);
  loadRespKnowledge();
}

function respKnowledgeAddText() {
  const title = qs("kn-title").value.trim(), text = qs("kn-text").value.trim();
  if (!title || !text) return toast("اكتب عنوانًا ونصًا");
  respKnowledgeSend({ title, text }, "تم الحفظ ✅");
}

function respKnowledgeAddUrl() {
  const url = qs("kn-url").value.trim();
  if (!url) return toast("اكتب رابط الصفحة");
  respKnowledgeSend({ url }, "تمت قراءة الصفحة ✅");
}

async function respKnowledgeRefresh(id) {
  const k = S._resp.knowledge;
  k.busy = true; render();
  const { ok, data } = await api("POST", `/responder/knowledge/${id}/refresh`);
  if (!ok) { k.busy = false; S.error = errMsg(data, "تعذّر فتح هذا الرابط"); toast(S.error); return render(); }
  toast("تمت قراءة الصفحة ✅");
  loadRespKnowledge();
}

async function respKnowledgeDelete(id) {
  if (!confirm("هل تريد حذف هذا المصدر؟")) return;
  const { ok, data } = await api("DELETE", "/responder/knowledge/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); return render(); }
  loadRespKnowledge();
}

/** Only for an account with a shop: the AI reads its public shop page when the owner turns this on. */
function respStoreCard(st) {
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">متجرك في دليلكم</div>
      <label class="resp-switch"><input type="checkbox" ${st.storeFacts ? "checked" : ""} onchange="respSetStoreFacts(this.checked)" /> <span>اسمح للذكاء الاصطناعي بالإجابة من متجري</span></label>
      <p class="muted">يقرأ ما يراه الزبون في صفحة متجرك: المنتجات وأسعارها، والعنوان والهاتف وأوقات الدوام، والخصومات الجارية. لا يقرأ التكلفة ولا أعداد المخزون. يعمل مع الباقات التي تتضمن الذكاء الاصطناعي.</p>
    </div>`;
}

/** Only what the account can take right now is offered: orders for a shop with products, booking for a doctor or a trainer who opened it. A switch already on stays, so it can be turned off. */
function respLinksCard(st) {
  const orders = st.canLinkOrders || st.orderLinks;
  const booking = st.canLinkBooking || st.bookingLinks;
  if (!orders && !booking) return "";
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">الطلب والحجز من المحادثة</div>
      ${orders ? `<label class="resp-switch"><input type="checkbox" ${st.orderLinks ? "checked" : ""} onchange="respSetLinks('orderLinks', this.checked)" /> <span>أرسل رابط الطلب لمن يريد الشراء</span></label>` : ""}
      ${booking ? `<label class="resp-switch"><input type="checkbox" ${st.bookingLinks ? "checked" : ""} onchange="respSetLinks('bookingLinks', this.checked)" /> <span>أرسل رابط الحجز لمن يريد موعدًا</span></label>` : ""}
      <p class="muted">عندما يكتب زبون في رسالة مباشرة أنه يريد الطلب أو الحجز، يرسل المجيب رابط صفحتك في دليلكم، ويُكمل الزبون من هناك بحسابه. لا يأخذ المجيب طلبًا ولا دفعًا داخل المحادثة. إذا طابقت الرسالة قاعدة من قواعدك، يصل ردها أولًا ثم الرابط.</p>
    </div>`;
}

async function respSetLinks(key, on) {
  const { ok, data } = await api("PATCH", "/responder/profile", { [key]: on });
  if (!ok) { toast(errMsg(data, "تعذّر الحفظ")); return render(); }
  S._resp.status[key] = data[key];
  toast("تم الحفظ ✅");
}

async function respSetStoreFacts(on) {
  const { ok, data } = await api("PATCH", "/responder/profile", { storeFacts: on });
  if (!ok) { toast(errMsg(data, "تعذّر الحفظ")); return render(); } // the box goes back to what is saved
  S._resp.status.storeFacts = data.storeFacts; // no reload: what is being typed in the other cards stays
  toast("تم الحفظ ✅");
}

async function respChoosePlan(id, offerId) {
  const plan = (S._resp?.plans || []).find((item) => item.id === id);
  if (!plan || plan.priceCredits === null || S.busy) return;
  S.error = null;
  S.busy = true;
  render();
  const useTrial = plan.trialAvailable && !offerId;
  if (!useTrial && !offerId && (await isPaidPlan(id))) { S.busy = false; openPlanPay(id); return "pay"; }
  const endpoint = useTrial ? `/responder/plans/${id}/trial` : `/responder/plans/${id}/purchase`;
  const { ok, data } = await api("POST", endpoint, offerId ? { offerId } : {});
  S.busy = false;
  if (!ok) {
    const short = !!(data?.needed || data?.error?.details?.needed);
    // not enough in the wallet: the plan's payment page, with PayPal, card or a bank transfer, instead of a dead end
    if (short && !offerId) { S._resp.needsTopUp = false; openPlanPay(id); return "pay"; }
    S.error = errMsg(data, t("pricing.failed"));
    S._resp.needsTopUp = short;
    return render();
  }
  S._resp.notice = useTrial ? t("responder.trialStarted") : t("pricing.subscribed");
  S._resp.loading = true;
  render();
  await loadResponder();
}


async function respActivate() {
  S.error = null;
  const { ok, data } = await api("POST", "/responder/activate");
  if (!ok) S.error = errMsg(data, "تعذّر التفعيل") + (data.needed ? ` (المطلوب ${usd(data.needed)}، رصيدك ${usd(data.balance)})` : "");
  S._resp = { loading: true, tab: "overview" }; render(); loadResponder();
}
async function respRenew() {
  S.error = null;
  const { ok, data } = await api("POST", "/responder/renew");
  if (!ok) S.error = errMsg(data, "تعذّر التجديد") + (data.needed ? ` (المطلوب ${usd(data.needed)}، رصيدك ${usd(data.balance)})` : "");
  S._resp = { loading: true, tab: "overview" }; render(); loadResponder();
}
async function respSaveProfile() {
  const body = { businessDescription: qs("rp-desc").value.trim(), tone: qs("rp-tone").value.trim(), fallbackMode: qs("rp-fb").value };
  if (qs("rp-fbtext")) body.fallbackReply = qs("rp-fbtext").value.trim();
  if (qs("rp-hide")) body.hideWords = qs("rp-hide").value.split(/[,،\n]/).map((w) => w.trim()).filter(Boolean);
  const { ok, data } = await api("PATCH", "/responder/profile", body);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  S.error = null;
  loadResponder();
}

/* ---- conversations: one customer's whole thread, taking it over, and what is known about them (the customer list) ---- */

const respWhen = (d) => (d ? new Date(d).toLocaleString(LANG, { dateStyle: "short", timeStyle: "short" }) : "");
const respWho = (c) => c.name || c.authorName;

/** The wider report of the last 30 days: messages per day and per account, the customer list, the links and broadcasts sent. */
function respReportDetails(sx) {
  if (!sx || !Array.isArray(sx.perDay)) return "";
  const top = Math.max(1, ...sx.perDay.map((d) => d.count));
  const row = (label, n) => `<div class="resp-stat"><span>${esc(label)}</span> <bdi>${n}</bdi></div>`;
  const bars = sx.perDay.map((d) => `<i title="${esc(d.date)}: ${d.count}" style="display:inline-block;width:3%;margin-right:.3%;background:var(--primary,#f26a21);opacity:${d.count ? 1 : 0.18};height:${Math.max(3, Math.round((d.count / top) * 44))}px"></i>`).join("");
  return `<details><summary>التقرير الموسّع</summary>
    <div dir="ltr" style="display:flex;align-items:flex-end;height:48px;margin:8px 0">${bars}</div>
    ${row("الرسائل الواردة", sx.total)}
    ${row("زبائن في القائمة", sx.customers.total)}
    ${row("زبائن جدد", sx.customers.added)}
    ${row("طلبوا إيقاف الرسائل الجماعية", sx.customers.optedOut)}
    ${row("ردود كتبتها بنفسك", sx.ownerReplies)}
    ${row("روابط الطلب المرسلة", sx.links.orders)}
    ${row("روابط الحجز المرسلة", sx.links.booking)}
    ${row("رسائل جماعية أُرسلت", sx.broadcasts.count)}
    ${row("ردود الذكاء الاصطناعي", sx.aiReplies)}
    ${(sx.byAccount || []).length ? `<p class="muted" style="margin-bottom:2px">الرسائل حسب الحساب</p>${sx.byAccount.map((a) => `<div class="resp-stat"><bdi>${esc(a.name)}</bdi> <bdi>${a.count}</bdi></div>`).join("")}` : ""}
  </details>`;
}

function respChatUnread(on) { S._resp.chats.unreadOnly = !!on; render(); }

function respChats() {
  const r = S._resp;
  if (!r.chats) { r.chats = { loading: true, q: "", tag: "", assigned: "", unreadOnly: false }; loadRespChats(); }
  if (!r.team) { r.team = { staff: [], me: null, isOwner: true, loading: true }; loadRespTeam(); }
  const c = r.chats;
  if (c.open) return respChatThread();
  if (c.loading) return skeleton("list", 4);
  return `
    ${errorBanner()}
    <div class="card">
      <p class="muted" style="margin-top:0">كل من راسلك على الخاص يظهر هنا. افتح المحادثة لتقرأها كاملة وترد بنفسك أو توقف المجيب فيها.</p>
      <div class="field"><input id="rc-q" placeholder="ابحث بالاسم أو الرقم أو البريد" value="${esc(c.q)}" onchange="respChatSearch(this.value)" /></div>
      ${c.tags.length ? `<div class="chips-row">${c.tags.map((tag) => `<button class="chip ${c.tag === tag ? "active" : ""}" onclick="respChatTag(${esc(JSON.stringify(tag))})"><bdi>${esc(tag)}</bdi></button>`).join("")}</div>` : ""}
      <div class="chips-row">
        <button class="chip ${!c.unreadOnly ? "active" : ""}" onclick="respChatUnread(false)">${esc(t("filter.all"))}</button>
        <button class="chip ${c.unreadOnly ? "active" : ""}" onclick="respChatUnread(true)">${esc(t("filter.unread"))}</button>
      </div>
      <div style="height:8px"></div>
      <button class="btn small outline" style="width:auto" onclick="loadRespChats()">تحديث القائمة</button>
      ${S._actAs ? "" : `<button class="btn small outline" style="width:auto" onclick="respExportCustomers()">تنزيل قائمة الزبائن</button>`}
      ${respAssignFilter(r)}
    </div>
    ${respBroadcastCard(c)}
    ${(c.unreadOnly ? c.list.filter((x) => x.waiting > 0) : c.list).length === 0 ? uiEmpty("👥", c.unreadOnly ? t("filter.unreadNone") : "لا توجد محادثات بعد") : (c.unreadOnly ? c.list.filter((x) => x.waiting > 0) : c.list).map((x) => `
      <div class="item clickable" onclick="respChatOpen('${x.id}')">${uiAvatar(respWho(x))}<div class="item-main">
        <div class="item-title"><bdi>${esc(respWho(x))}</bdi></div>
        <div class="item-sub">${esc(x.channel)} · <bdi>${esc(respWhen(x.lastMessageAt))}</bdi></div>
        <p style="margin:6px 0 0"><bdi>${esc(x.preview)}</bdi></p>
        <div class="chips">${x.assignedName ? `<span class="chip"><span>مسندة إلى</span> <bdi>${esc(x.assignedName)}</bdi></span>` : ""}${x.waiting ? `<span class="chip warn">بانتظار ردك</span>` : ""}${x.paused ? `<span class="chip">المجيب متوقف هنا</span>` : ""}${x.phone ? `<span class="chip"><bdi>${esc(x.phone)}</bdi></span>` : ""}${x.tags.map((tag) => `<span class="chip"><bdi>${esc(tag)}</bdi></span>`).join("")}</div>
      </div></div>`).join("")}`;
}

/** One message to many customers: those who wrote on a direct conversation and did not ask to stop (those with the chosen tag, when one is chosen). */
function respBroadcastCard(c) {
  const bc = c.bc;
  if (!bc) return "";
  const done = c.bcResult;
  return `
    <div class="card">
      <details>
        <summary><strong>رسالة إلى عدة زبائن</strong></summary>
        <p class="muted">تصل الرسالة إلى من راسلك ولم يطلب التوقف. على فيسبوك وإنستغرام لا تصل إلا إلى من راسلك خلال آخر 24 ساعة، ولا يشمل الإرسال واتساب. تُضاف في آخرها طريقة التوقف عن الاستقبال.</p>
        ${c.tag ? `<p class="muted"><span>تُرسل لأصحاب الوسم</span>: <bdi>${esc(c.tag)}</bdi></p>` : ""}
        <div class="field"><textarea id="rc-bc" rows="3" maxlength="1000" placeholder="اكتب الرسالة..."></textarea></div>
        <p class="muted"><span>عدد من ستصلهم الرسالة</span>: <bdi>${bc.recipients}</bdi></p>
        <button class="btn small" style="width:auto" ${c.bcSending || !bc.recipients ? "disabled" : ""} onclick="respBroadcastSend()">إرسال للجميع</button>
        ${done ? `<div class="chips"><span class="chip"><span>أُرسلت</span> <bdi>${done.sent}</bdi></span><span class="chip"><span>تعذّر الإرسال</span> <bdi>${done.failed}</bdi></span><span class="chip"><span>لم تصل إليهم</span> <bdi>${done.skipped}</bdi></span></div>` : ""}
      </details>
    </div>`;
}

async function respBroadcastSend() {
  const c = S._resp.chats;
  const box = document.getElementById("rc-bc");
  const text = ((box && box.value) || "").trim();
  if (!text) return toast("اكتب نص الرسالة");
  if (!confirm("هل تريد إرسال هذه الرسالة الآن إلى جميع الزبائن المحددين؟ لا يمكن التراجع عنها.")) return;
  c.bcSending = true; render();
  const { ok, data } = await api("POST", "/responder/broadcasts", { text, ...(c.tag ? { tag: c.tag } : {}) });
  c.bcSending = false;
  if (!ok) { toast(errMsg(data, "تعذّر الإرسال")); return render(); }
  c.bcResult = data;
  toast("تم الإرسال ✅");
  loadRespChats();
}

function respChatThread() {
  const c = S._resp.chats, x = c.open;
  const bubble = (mine, text, label) => `<div class="resp-bubble ${mine ? "mine" : ""}">${label ? `<small>${esc(label)}</small>` : ""}<bdi>${esc(text)}</bdi></div>`;
  const thread = x.messages.map((m) => `
    ${m.message ? bubble(false, m.message) : ""}
    ${(m.greetings || []).map((g) => bubble(true, g, "رسالة تلقائية")).join("")}
    ${m.reply ? (m.status === "FAILED" ? bubble(true, m.reply, "لم يُرسل") : bubble(true, m.reply, m.byOwner ? (m.staffName || "أنت") : "المجيب")) : ""}
    <div class="resp-when"><bdi>${esc(respWhen(m.createdAt))}</bdi></div>`).join("");
  return `
    ${errorBanner()}
    <button class="link-btn" onclick="respChatClose()">→ العودة إلى المحادثات</button>
    <div class="card">
      <div class="title-line"><strong><bdi>${esc(respWho(x))}</bdi></strong><span class="badge ${x.paused ? "warning" : "success"}">${x.paused ? "المجيب متوقف هنا" : "المجيب يرد هنا"}</span></div>
      <p class="muted">${esc(x.channel)}</p>
      ${x.paused && x.pausedUntil ? `<p class="muted">يعود المجيب تلقائيًا في <bdi>${esc(respWhen(x.pausedUntil))}</bdi></p>` : ""}
      <button class="btn small ${x.paused ? "" : "outline"}" style="width:auto" onclick="respChatPause('${x.id}', ${x.paused ? 0 : "null"})">${x.paused ? "شغّل المجيب لهذا الزبون" : "أوقف المجيب لهذا الزبون"}</button>
      <button class="btn small outline" style="width:auto" onclick="respChatOpen('${x.id}')">تحديث المحادثة</button>
      ${respAssignControl(x)}
    </div>
    <div class="card resp-thread">${thread || `<p class="muted">لا توجد رسائل</p>`}</div>
    <div class="card">
      ${x.canReply ? `
        <div class="field"><textarea id="rc-reply" rows="2" maxlength="2000" placeholder="اكتب ردك..."></textarea></div>
        <button class="btn small" ${c.sending ? "disabled" : ""} onclick="respChatSend('${x.id}')">إرسال</button>`
      : `<p class="muted">مرّ أكثر من 24 ساعة على آخر رسالة من هذا الزبون، ولا تسمح المنصة بالإرسال قبل أن يكتب من جديد</p>`}
    </div>
    <div class="card">
      <div class="section-title" style="margin-top:0">معلومات الزبون</div>
      <div class="field"><label>الاسم</label><input id="rc-name" maxlength="80" placeholder="${esc(x.authorName)}" value="${esc(x.name || "")}" /></div>
      <div class="field"><label>رقم الهاتف</label><input id="rc-phone" type="tel" dir="ltr" maxlength="20" value="${esc(x.phone || "")}" /></div>
      <div class="field"><label>البريد الإلكتروني</label><input id="rc-email" type="email" dir="ltr" maxlength="120" value="${esc(x.email || "")}" /></div>
      <div class="field"><label>الوسوم (افصل بينها بفاصلة)</label><input id="rc-tags" value="${esc(x.tags.join("، "))}" /></div>
      <div class="field"><label>ملاحظة</label><textarea id="rc-note" rows="2" maxlength="1000">${esc(x.note)}</textarea></div>
      <button class="btn small" style="width:auto" onclick="respChatSave('${x.id}')">حفظ</button>
      <button class="btn small outline" style="width:auto" onclick="respChatDelete('${x.id}')">حذف الزبون ومحادثته</button>
    </div>`;
}

async function loadRespChats() {
  const c = S._resp && S._resp.chats;
  if (!c) return;
  const query = new URLSearchParams();
  if (c.q) query.set("q", c.q);
  if (c.tag) query.set("tag", c.tag);
  if (c.assigned) query.set("assigned", c.assigned);
  const { ok, data } = await api("GET", "/responder/conversations?" + query);
  c.loading = false;
  c.list = ok ? data.conversations : [];
  c.tags = ok ? data.tags : [];
  // a staff member does not send broadcasts: that stays with the owner
  const bc = S._actAs ? { ok: false } : await api("GET", "/responder/broadcasts" + (c.tag ? "?tag=" + encodeURIComponent(c.tag) : ""));
  c.bc = bc.ok ? bc.data : null;
  if (!ok) S.error = errMsg(data, "تعذّر تحميل المحادثات");
  render();
}

async function loadRespTeam() {
  const { ok, data } = await api("GET", "/responder/team");
  S._resp.team = ok ? { ...data, loading: false } : { staff: [], me: null, isOwner: true, loading: false };
  render();
}

/** Who is answering which conversations: shown only when the business has staff who can take them. */
function respAssignFilter(r) {
  const team = r.team;
  if (!team || team.loading || !(team.staff || []).length) return "";
  const c = r.chats;
  const chip = (value, label) => `<button class="chip ${c.assigned === value ? "active" : ""}" onclick="respChatAssigned(${esc(JSON.stringify(value))})"><bdi>${esc(label)}</bdi></button>`;
  return `<div class="chips-row" style="margin-top:8px">${chip("", "الكل")}${chip("none", "غير مسندة")}${team.me ? chip(team.me, "محادثاتي") : team.staff.map((m) => chip(m.id, m.name)).join("")}</div>`;
}
function respChatAssigned(value) { const c = S._resp.chats; c.assigned = c.assigned === value ? "" : value; loadRespChats(); }

/** In one conversation: the owner picks who answers it; a staff member takes it or lets it go. */
function respAssignControl(x) {
  const team = S._resp.team;
  if (!team || team.loading || !(team.staff || []).length) return "";
  if (!team.isOwner) {
    const mine = x.assignedStaffId === team.me;
    return `<p class="muted" style="margin-bottom:4px">${x.assignedName ? `<span>مسندة إلى</span> <bdi>${esc(x.assignedName)}</bdi>` : `<span>غير مسندة</span>`}</p>
      ${mine ? `<button class="btn small outline" style="width:auto" onclick="respChatAssign('${x.id}', null)">أعد المحادثة</button>`
        : !x.assignedStaffId ? `<button class="btn small" style="width:auto" onclick="respChatAssign('${x.id}', '${team.me}')">خذ هذه المحادثة</button>` : ""}`;
  }
  return `<div class="field" style="margin-top:8px"><label>المسؤول عن المحادثة</label>
    <select onchange="respChatAssign('${x.id}', this.value || null)"><option value="">لا أحد</option>${team.staff.map((m) => `<option value="${m.id}" ${x.assignedStaffId === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></div>`;
}
async function respChatAssign(id, staffId) {
  const { ok, data } = await api("POST", `/responder/conversations/${id}/assign`, { staffId });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return render(); }
  toast("تم الحفظ ✅");
  respChatOpen(id);
}

function respChatSearch(q) { S._resp.chats.q = q.trim(); loadRespChats(); }
function respChatTag(tag) { const c = S._resp.chats; c.tag = c.tag === tag ? "" : tag; loadRespChats(); }
function respChatClose() { S._resp.chats.open = null; S.error = null; render(); loadRespChats(); }

async function respChatOpen(id) {
  const { ok, data } = await api("GET", "/responder/conversations/" + id);
  S.error = ok ? null : errMsg(data, "تعذّر تحميل المحادثات");
  if (ok && S._resp && S._resp.chats) S._resp.chats.open = data;
  render();
  const box = document.querySelector(".resp-thread");
  if (box) box.scrollTop = box.scrollHeight;
}

async function respChatSend(id) {
  const reply = qs("rc-reply").value.trim();
  const c = S._resp.chats;
  if (!reply || c.sending) return;
  c.sending = true;
  const { ok, data } = await api("POST", `/responder/conversations/${id}/send`, { reply });
  c.sending = false;
  if (!ok) { S.error = errMsg(data, "تعذّر الإرسال"); render(); const box = qs("rc-reply"); if (box) box.value = reply; return; }
  respChatOpen(id);
}

async function respChatPause(id, hours) {
  const { ok, data } = await api("POST", `/responder/conversations/${id}/pause`, { hours });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  respChatOpen(id);
}

async function respChatSave(id) {
  const body = {
    name: qs("rc-name").value.trim(), phone: qs("rc-phone").value.trim(), email: qs("rc-email").value.trim(), note: qs("rc-note").value.trim(),
    tags: qs("rc-tags").value.split(/[,،\n]/).map((w) => w.trim()).filter(Boolean),
  };
  const { ok, data } = await api("PATCH", "/responder/conversations/" + id, body);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); const typed = { ...body }; render(); Object.entries({ name: "rc-name", phone: "rc-phone", email: "rc-email", note: "rc-note" }).forEach(([k, el]) => { if (qs(el)) qs(el).value = typed[k]; }); if (qs("rc-tags")) qs("rc-tags").value = typed.tags.join("، "); return; }
  toast("تم الحفظ ✅");
  respChatOpen(id);
}

async function respChatDelete(id) {
  if (!confirm("سيُحذف هذا الزبون وكل رسائل محادثته من دليلكم. لا يمكن التراجع. هل تريد المتابعة؟")) return;
  const { ok, data } = await api("DELETE", "/responder/conversations/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); return render(); }
  S._resp.chats.open = null;
  loadResponder();
}

async function respExportCustomers() {
  let res;
  try { res = await fetch(API_BASE + "/responder/conversations/export.csv", { headers: { Authorization: "Bearer " + S.token, "Accept-Language": LANG } }); } catch (e) { return toast("تعذّر تنزيل الملف"); }
  if (!res.ok) return toast("تعذّر تنزيل الملف");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = "dalilacom-customers.csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---- automatic messages: stepping back for the owner, welcome, away, and asking for a number ---- */

function respAutoCard(st) {
  const hours = st.workingHours || { days: [0, 1, 2, 3, 4, 5, 6], from: "09:00", to: "18:00" };
  const zone = st.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  // 4 January 2026 was a Sunday: the day names come from the browser in the page's language.
  const dayName = (d) => new Date(Date.UTC(2026, 0, 4 + d, 12)).toLocaleDateString(LANG, { weekday: "long", timeZone: "UTC" });
  const pauses = [[0, "لا توقفه تلقائيًا"], [1, "ساعة واحدة"], [6, "6 ساعات"], [12, "12 ساعة"], [24, "يوم كامل"], [72, "3 أيام"]];
  if (!pauses.some(([n]) => n === st.pauseHours)) pauses.push([st.pauseHours, String(st.pauseHours)]);
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">الرسائل التلقائية والتسليم لك</div>
      <div class="field"><label>عندما ترد بنفسك على زبون، يتوقف المجيب في محادثته مدة</label>
        <select id="ra-pause">${pauses.map(([n, label]) => `<option value="${n}" ${n === st.pauseHours ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
      <div class="field"><label>رسالة الترحيب ({name} = اسم الزبون)</label><textarea id="ra-welcome" rows="2" maxlength="900" placeholder="مثال: أهلًا بك! كيف نستطيع مساعدتك؟">${esc(st.welcomeMessage || "")}</textarea>
        <p class="muted">تُرسل لمن يراسلك أول مرة، أو بعد شهر من آخر رسالة. اتركها فارغة لإلغائها.</p></div>
      <div class="field"><label>رسالة خارج الدوام</label><textarea id="ra-away" rows="2" maxlength="900" placeholder="مثال: نحن خارج الدوام الآن، وسنرد عليك عند العودة.">${esc(st.awayMessage || "")}</textarea>
        <p class="muted">تُرسل مرة كل 12 ساعة للزبون الذي يكتب خارج الدوام، وتبقى القواعد تعمل.</p></div>
      <div class="field"><label>أيام الدوام</label><div class="chips-row ra-days">${[0, 1, 2, 3, 4, 5, 6].map((d) => `<label class="chip"><input type="checkbox" class="ra-day" value="${d}" ${hours.days.includes(d) ? "checked" : ""} /> ${esc(dayName(d))}</label>`).join("")}</div></div>
      <div class="field"><label>من الساعة</label><input id="ra-from" type="time" value="${esc(hours.from)}" /></div>
      <div class="field"><label>إلى الساعة</label><input id="ra-to" type="time" value="${esc(hours.to)}" /></div>
      <div class="field"><label>المنطقة الزمنية لأوقات الدوام</label><input id="ra-zone" dir="ltr" value="${esc(zone)}" /></div>
      <div class="field"><label>رد على من يذكرك في قصته على إنستغرام ({name} = اسم الزبون)</label><textarea id="ra-story" rows="2" maxlength="900" placeholder="مثال: شكرًا لك {name} على الإشارة إلينا!">${esc(st.storyMentionReply || "")}</textarea>
        <p class="muted">يُرسل مرة لكل إشارة، ولا يحتاج إلى ردك. اتركه فارغًا لإلغائه. ويظهر في المحادثة ما يكتبه من يرد على قصتك بعلامة ↩️.</p></div>
      <div class="field"><label>سؤال لجمع رقم الزبون</label><textarea id="ra-ask" rows="2" maxlength="900" placeholder="مثال: ما رقم هاتفك لنتواصل معك؟">${esc(st.contactQuestion || "")}</textarea>
        <p class="muted">يُرسل مرة واحدة بعد أول رد، إذا كان رقم الزبون غير معروف. ويُحفظ الرقم في قائمة الزبائن.</p></div>
      <label class="resp-switch"><input id="ra-fu-on" type="checkbox" ${st.followUpEnabled ? "checked" : ""} /> <span>أرسل متابعة لمن لا يرد على الرد</span></label>
      <div class="field"><label>ساعات الانتظار قبل المتابعة (من 1 إلى 23)</label><input id="ra-fu-hours" type="number" min="1" max="23" value="${Number(st.followUpHours || 3)}" /></div>
      <div class="field"><label>نص المتابعة ({name} = اسم الزبون)</label><textarea id="ra-fu-text" rows="2" maxlength="900" placeholder="مثال: هل ما زلت مهتمًا؟ يسعدنا مساعدتك.">${esc(st.followUpMessage || "")}</textarea>
        <p class="muted">تُرسل مرة واحدة فقط لمن لم يكتب بعد ردّك، وفي ساعات الدوام، وضمن 24 ساعة من آخر رسالة له على فيسبوك وإنستغرام. اتركه فارغًا لسؤال جاهز بلغة الزبون.</p></div>
      <button class="btn small" onclick="respSaveAuto()">حفظ</button>
    </div>`;
}

async function respSaveAuto() {
  const body = {
    pauseHours: Number(qs("ra-pause").value),
    welcomeMessage: qs("ra-welcome").value.trim(),
    awayMessage: qs("ra-away").value.trim(),
    contactQuestion: qs("ra-ask").value.trim(),
    storyMentionReply: qs("ra-story").value.trim(),
    followUpEnabled: qs("ra-fu-on").checked,
    followUpHours: Math.min(23, Math.max(1, Number(qs("ra-fu-hours").value) || 3)),
    followUpMessage: qs("ra-fu-text").value.trim(),
    workingHours: { days: [...document.querySelectorAll(".ra-day:checked")].map((el) => Number(el.value)), from: qs("ra-from").value || "09:00", to: qs("ra-to").value || "18:00" },
    timezone: qs("ra-zone").value.trim() || "UTC",
  };
  const { ok, data } = await api("PATCH", "/responder/profile", body);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); toast(S.error); return; }
  S.error = null;
  toast("تم الحفظ ✅");
  loadResponder();
}

function respChannels() {
  const r = S._resp;
  return `
    ${errorBanner()}
    ${r.notice ? `<div class="card">${esc(r.notice)}</div>` : ""}
    <div class="section-title" style="margin-top:0">القنوات المتاحة</div>
    ${[...r.channels].sort((a, b) => Number(b.driver === "FACEBOOK") - Number(a.driver === "FACEBOOK")).map((c) => `
      <div class="card">
        <div class="title-line"><strong>${esc(c.name)}</strong>${c.connectable ? "" : `<span class="badge neutral">قريبًا</span>`}</div>
        ${(c.driver === "FACEBOOK" || c.driver === "INSTAGRAM") && c.connectable ? `
          <button class="btn" onclick="respMetaLink()">${c.driver === "INSTAGRAM" ? "ربط إنستغرام عبر فيسبوك (الأسهل)" : "ربط بحساب فيسبوك (الأسهل)"}</button>
          <p class="muted">${c.driver === "INSTAGRAM" ? "تسجّل الدخول بفيسبوك وتختار الصفحة المرتبطة بحسابك على إنستغرام، دون حاجة إلى أي أرقام أو رموز." : "تسجّل الدخول بفيسبوك وتختار صفحتك، دون حاجة إلى أي أرقام أو رموز."}</p>
          <div class="muted" style="margin:8px 0">أو يدويًا:</div>` : ""}
        ${c.driver === "YOUTUBE" ? `
          <p class="muted">يرد المجيب على التعليقات الجديدة تحت فيديوهاتك خلال دقائق من نشرها. الردود علنية، لأن يوتيوب لا يتيح الرسائل الخاصة.</p>
          <button class="btn" onclick="respYoutubeLink()">ربط يوتيوب</button>
          <p class="muted">تسجّل الدخول بحساب غوغل الذي يدير قناتك، ثم توافق على الرد التلقائي باسمها.</p>`
        : c.connectable ? `
          ${c.fields.map((f) => `<div class="field"><label>${esc(f.label)}</label><input id="cf-${c.id}-${f.key}" ${f.secret ? 'type="password"' : ""} autocomplete="off" /></div>`).join("")}
          <button class="btn small" onclick="respConnect('${c.id}', ${JSON.stringify(c.fields.map((f) => f.key)).replace(/"/g, "&quot;")})">ربط</button>`
        : `<p class="muted">${esc(t(c.driver === "FACEBOOK" || c.driver === "INSTAGRAM" ? "سيتوفر ربط فيسبوك وإنستغرام بعد أن توافق Meta على التطبيق — يمكنك استخدام تيليغرام في الوقت الحالي" : "الربط بحسابات ميتا يحتاج إلى موافقتهم — غير متاح بعد."))}</p>`}
      </div>`).join("")}
    <div class="section-title">اتصالاتي</div>
    ${r.connections.length === 0 ? `<div class="empty-state">لا توجد قنوات مربوطة</div>` : r.connections.map((c) => `
      <div class="card">
        <div class="title-line"><strong>${esc(c.channel)}</strong><span class="badge ${c.isActive ? "success" : "neutral"}">${c.isActive ? "فعّالة" : "موقوفة"}</span></div>
        ${c.accountName ? `<p style="margin:2px 0;font-weight:600">${esc(c.accountName)}</p>` : ""}
        ${c.externalAccountId ? `<p class="muted">${c.accountName ? "ID: " : "@"}${esc(c.externalAccountId)}</p>` : ""}
        ${c.hookUrl ? `<div class="field"><label>رابط استقبال الرسائل (الصقه في المنصة)</label><input readonly value="${esc(c.hookUrl)}" onclick="this.select()" /></div>` : ""}
        ${c.embedCode ? `<div class="field"><label>الصق هذا السطر في صفحات موقعك لتظهر نافذة المحادثة للزائرين</label><textarea readonly rows="3" dir="ltr" onclick="this.select()">${esc(c.embedCode)}</textarea>
          <p class="muted">تعمل النافذة على موقعك فقط. تُحفظ رسائلها 30 يومًا، وتبقى المحادثة في قائمة محادثاتك. اذكر في سياسة خصوصية موقعك أنك تحتفظ بمحادثات النافذة.</p></div>` : ""}
        <div class="row" style="gap:6px">
          <button class="btn small outline" style="width:auto" onclick="respToggleConn('${c.id}', ${!c.isActive})">${c.isActive ? "إيقاف" : "تشغيل"}</button>
          <button class="btn small danger" style="width:auto" onclick="respDeleteConn('${c.id}')">حذف</button>
        </div>
      </div>`).join("")}`;
}

/** Starts "Continue with Facebook" from the browser: no phone app can take the link over here, and the dialog comes back to /app/. */
async function respMetaLink() {
  S.error = null;
  const { ok, data } = await api("GET", "/responder/meta/oauth/start?platform=web");
  if (!ok) { S.error = errMsg(data, "تعذّر بدء الربط"); return render(); }
  location.href = data.url;
}

/** Starts "Sign in with Google" for a YouTube channel; our own page asks for consent before anything is connected, then comes back to /app/. */
async function respYoutubeLink() {
  S.error = null;
  const { ok, data } = await api("GET", "/responder/youtube/oauth/start?platform=web");
  if (!ok) { S.error = errMsg(data, "تعذّر بدء الربط"); return render(); }
  location.href = data.url;
}

async function respConnect(channelId, keys) {
  const credentials = {};
  keys.forEach((k) => { const v = qs(`cf-${channelId}-${k}`).value.trim(); if (v) credentials[k] = v; });
  S.error = null;
  const { ok, data } = await api("POST", "/responder/connections", { channelId, credentials });
  if (!ok) { S.error = errMsg(data, "تعذّر الربط"); return render(); }
  loadResponder();
}
async function respDeleteConn(id) {
  if (!confirm("هل تريد حذف هذه القناة؟ ستُحذف محادثاتها المسجّلة ويتوقف الرد عليها.")) return;
  const { ok, data } = await api("DELETE", "/responder/connections/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); return render(); }
  loadResponder();
}
async function respToggleConn(id, isActive) {
  await api("PATCH", "/responder/connections/" + id, { isActive });
  loadResponder();
}

/* ---- multi-step conversations: questions asked one after the other, the answers kept together ---- */

const FLOW_KINDS = [["TEXT", "نص حر"], ["NAME", "الاسم"], ["PHONE", "رقم الهاتف"], ["EMAIL", "البريد الإلكتروني"], ["CHOICE", "اختيار من قائمة"]];

async function loadRespFlows() {
  const [fl, done] = await Promise.all([api("GET", "/responder/flows"), api("GET", "/responder/flow-requests")]);
  const keep = (S._resp.flows && S._resp.flows.draft) || null;
  S._resp.flows = { loading: false, list: fl.ok ? fl.data : [], done: done.ok ? done.data : [], draft: keep };
  render();
}

function respFlowsCard() {
  const f = S._resp.flows;
  if (!f || f.loading) return "";
  if (f.draft) return respFlowForm(f.draft);
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">المحادثات متعددة الخطوات</div>
      <p class="muted">أسئلة متتابعة يطرحها المجيب على الزبون، وتُحفظ إجاباته معًا وتصلك عند اكتمالها. مثال: طلب منتج أو حجز. يكتب الزبون «إلغاء» للخروج منها.</p>
      ${f.list.map((x) => `
        <div class="item"><div class="item-main">
          <div class="item-title"><bdi>${esc(x.name)}</bdi>${x.isActive ? "" : ` <span class="badge neutral">متوقفة</span>`}</div>
          <div class="item-sub"><bdi>${x.keywords.map(esc).join("، ")}</bdi></div>
          ${(x.steps || []).map((st) => `<p class="muted" style="margin:2px 0">• <bdi>${esc(st.question)}</bdi></p>`).join("")}
          <button class="btn small outline" style="width:auto" onclick="respFlowEdit('${x.id}')">تعديل</button>
          <button class="btn small outline" style="width:auto" onclick="respFlowToggle('${x.id}', ${x.isActive ? "false" : "true"})">${x.isActive ? "إيقاف" : "تفعيل"}</button>
          <button class="btn small outline" style="width:auto" onclick="respFlowDelete('${x.id}')">حذف</button>
        </div></div>`).join("")}
      <button class="btn small" style="width:auto" onclick="respFlowNew()">محادثة جديدة</button>
      ${f.done.length ? `<details style="margin-top:10px"><summary><strong>الطلبات المكتملة</strong></summary>
        ${f.done.map((x) => `<div class="item"><div class="item-main">
          <div class="item-title"><bdi>${esc(x.authorName)}</bdi> · <bdi>${esc(x.flow)}</bdi></div>
          <div class="item-sub"><bdi>${esc(respWhen(x.finishedAt))}</bdi></div>
          ${(x.answers || []).map((a) => `<p class="muted" style="margin:2px 0"><bdi>${esc(a.question)}</bdi>: <bdi>${esc(a.answer)}</bdi></p>`).join("")}
        </div></div>`).join("")}</details>` : ""}
    </div>`;
}

function respFlowForm(d) {
  return `
    <div class="card">
      <div class="section-title" style="margin-top:0">المحادثات متعددة الخطوات</div>
      <div class="field"><label>اسم المحادثة</label><input id="fl-name" maxlength="80" value="${esc(d.name)}" /></div>
      <div class="field"><label>الكلمات التي تبدؤها (افصل بينها بفاصلة)</label><input id="fl-keys" value="${esc(d.keys)}" /></div>
      <div class="section-title">الخطوات</div>
      ${d.steps.map((st, i) => `
        <div class="card" style="margin-top:8px">
          <div class="field"><label>السؤال</label><input id="fl-q-${i}" maxlength="500" value="${esc(st.question)}" /></div>
          <div class="field"><label>نوع الإجابة</label><select id="fl-k-${i}" onchange="respFlowSync(); render()">${FLOW_KINDS.map(([k, label]) => `<option value="${k}" ${st.kind === k ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
          ${st.kind === "CHOICE" ? `<div class="field"><label>الخيارات (افصل بينها بفاصلة)</label><input id="fl-o-${i}" value="${esc(st.options)}" /></div>` : ""}
          ${d.steps.length > 1 ? `<button class="btn small outline" style="width:auto" onclick="respFlowRemoveStep(${i})">حذف الخطوة</button>` : ""}
        </div>`).join("")}
      ${d.steps.length < 8 ? `<button class="btn small outline" style="width:auto;margin-top:8px" onclick="respFlowAddStep()">إضافة خطوة</button>` : ""}
      <div class="field"><label>الرسالة عند الانتهاء (اختياري)</label><textarea id="fl-done" rows="2" maxlength="900">${esc(d.done)}</textarea></div>
      <button class="btn small" style="width:auto" onclick="respFlowSave()">حفظ المحادثة</button>
      <button class="btn small outline" style="width:auto" onclick="respFlowCancel()">إلغاء</button>
    </div>`;
}

/** Copies what is typed into the draft, so adding or removing a step does not lose it. */
function respFlowSync() {
  const d = S._resp.flows && S._resp.flows.draft;
  if (!d) return;
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
  d.name = val("fl-name") ?? d.name; d.keys = val("fl-keys") ?? d.keys; d.done = val("fl-done") ?? d.done;
  d.steps.forEach((st, i) => { st.question = val("fl-q-" + i) ?? st.question; st.kind = val("fl-k-" + i) ?? st.kind; st.options = val("fl-o-" + i) ?? st.options; });
}
const respFlowBlank = () => ({ name: "", keys: "", done: "", steps: [{ question: "", kind: "TEXT", options: "" }] });
function respFlowNew() { S._resp.flows.draft = respFlowBlank(); render(); }
function respFlowCancel() { S._resp.flows.draft = null; S.error = null; render(); }
function respFlowAddStep() { respFlowSync(); S._resp.flows.draft.steps.push({ question: "", kind: "TEXT", options: "" }); render(); }
function respFlowRemoveStep(i) { respFlowSync(); S._resp.flows.draft.steps.splice(i, 1); render(); }
function respFlowEdit(id) {
  const x = S._resp.flows.list.find((f) => f.id === id);
  if (!x) return;
  S._resp.flows.draft = { id: x.id, name: x.name, keys: x.keywords.join("، "), done: x.doneMessage || "", steps: (x.steps || []).map((st) => ({ question: st.question, kind: st.kind, options: (st.options || []).join("، ") })) };
  render();
}

async function respFlowSave() {
  respFlowSync();
  const d = S._resp.flows.draft;
  const split = (text) => (text || "").split(/[,،]/).map((v) => v.trim()).filter(Boolean);
  const steps = d.steps.map((st) => ({ question: st.question.trim(), kind: st.kind, options: st.kind === "CHOICE" ? split(st.options) : [] }));
  const keywords = split(d.keys);
  if (!d.name.trim() || !keywords.length || steps.some((st) => !st.question)) { S.error = "اكتب اسم المحادثة وكلمة تبدؤها وسؤالًا لكل خطوة"; return render(); }
  const body = { name: d.name.trim(), keywords, steps, doneMessage: d.done.trim() };
  const { ok, data } = await api(d.id ? "PATCH" : "POST", d.id ? "/responder/flows/" + d.id : "/responder/flows", body);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  S.error = null;
  toast("تم الحفظ ✅");
  S._resp.flows.draft = null;
  loadRespFlows();
}

async function respFlowToggle(id, on) {
  const { ok, data } = await api("PATCH", "/responder/flows/" + id, { isActive: on });
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  loadRespFlows();
}

async function respFlowDelete(id) {
  if (!confirm("هل تريد حذف هذه المحادثة؟")) return;
  const { ok, data } = await api("DELETE", "/responder/flows/" + id);
  if (!ok) { S.error = errMsg(data, "تعذّر الحذف"); return render(); }
  loadRespFlows();
}

function respRules() {
  const r = S._resp;
  const d = r.ruleDraft || {};
  if (!r.flows) { r.flows = { loading: true }; loadRespFlows(); }
  const socialConns = (r.connections || []).filter((c) => c.supportsPosts);
  const posts = r.posts || [];
  const picked = r.selectedPosts || [];
  const unseen = posts.length ? picked.filter((id) => !posts.some((p) => p.id === id)).length : 0; // chosen earlier, not among the loaded ones
  return `
    ${errorBanner()}
    ${respFlowsCard()}
    ${r.rules.map((x) => `
      <div class="card">
        <div class="title-line"><strong>${esc(x.name)}</strong><span class="badge neutral">${esc(t("responder.priority", { n: Number(x.priority || 0) }))}</span><span class="badge ${x.mode === "AI" ? "info" : "neutral"}">${x.mode === "AI" ? "ذكاء اصطناعي" : "رد ثابت"}</span></div>
        <p class="muted">كلمات: ${x.keywords.map(esc).join("، ")}${x.postIds && x.postIds.length ? ` · 📌 محصورة بـ ${x.postIds.length} منشور` : ""}</p>
        ${x.replyTemplate ? `<p class="muted">الرد: ${esc(x.replyTemplate)}</p>` : ""}
        ${(x.replyVariants || []).length ? `<p class="muted"><span>صيغ بديلة</span>: ${x.replyVariants.map(esc).join(" | ")}</p>` : ""}
        ${x.appliesTo === "COMMENT" ? `<p class="muted">للتعليقات فقط</p>` : x.appliesTo === "MESSAGE" ? `<p class="muted">للرسائل فقط</p>` : ""}
        ${x.privateReply ? `<p class="muted">رسالة خاصة لصاحب التعليق: ${esc(x.privateReply)}</p>` : ""}
        ${x.postIds && x.postIds.length ? `<p class="muted">${esc(t(x.generalReplyEnabled === false ? "resp.general.off" : "resp.general.on"))}</p>` : ""}
        ${(x.buttons || []).length ? `<p class="muted">الأزرار: ${x.buttons.map(esc).join(" · ")}</p>` : ""}
        <div class="row" style="margin-top:8px;gap:6px">
          <button class="btn small outline" style="width:auto" onclick="respRuleToggle('${x.id}', ${!x.isActive})">${x.isActive ? "إيقاف" : "تشغيل"}</button>
          <button class="btn small outline" style="width:auto" onclick="respRuleEdit('${x.id}')">تعديل</button>
          <button class="btn small danger" style="width:auto" onclick="respRuleDelete('${x.id}')">حذف</button>
        </div>
      </div>`).join("")}
    ${respTemplatesCard()}
    <div class="card">
      <div class="section-title" style="margin-top:0">${r.editingRuleId ? "تعديل القاعدة" : "قاعدة جديدة"}</div>
      <div class="field"><label>اسم القاعدة</label><input id="ru-name" placeholder="مثال: سؤال عن السعر" value="${esc(d.name || "")}" /></div>
      <div class="field"><label>كلمات مفتاحية (مفصولة بفاصلة)</label><input id="ru-keys" placeholder="سعر، كم، price" value="${esc(d.keys || "")}" /></div>
      <div class="field"><label>${esc(t("responder.priorityHelp"))}</label><input id="ru-priority" type="number" min="-1000" max="1000" step="1" value="${esc(d.priority ?? 0)}" /></div>
      <div class="field"><label>نوع الرد</label>
        <select id="ru-mode"><option value="FIXED" ${d.mode !== "AI" ? "selected" : ""}>رد ثابت</option><option value="AI" ${d.mode === "AI" ? "selected" : ""}>ذكاء اصطناعي</option></select></div>
      <div class="field"><label>نص الرد (استخدم {name} لاسم الزبون)</label><input id="ru-reply" placeholder="مثال: أهلًا {name}، سعر المنتج 25" value="${esc(d.reply || "")}" /></div>
      <div class="field"><label>صيغ بديلة للرد (اختياري: صيغة في كل سطر، حتى 5). يختار المجيب إحداها في كل مرة، فلا يتكرر التعليق بنفس النص</label><textarea id="ru-variants" rows="3" placeholder="مثال: أهلًا {name}، سعر المنتج 25">${esc(d.variants || "")}</textarea></div>
      <div class="field"><label>تعمل القاعدة على</label>
        <select id="ru-applies"><option value="ALL" ${!d.applies || d.applies === "ALL" ? "selected" : ""}>التعليقات والرسائل</option><option value="COMMENT" ${d.applies === "COMMENT" ? "selected" : ""}>التعليقات فقط</option><option value="MESSAGE" ${d.applies === "MESSAGE" ? "selected" : ""}>الرسائل فقط</option></select></div>
      <div class="field"><label>رسالة خاصة لصاحب التعليق (فيسبوك وإنستغرام، اختياري)</label><textarea id="ru-private" rows="2" maxlength="1000" placeholder="مثال: أهلًا {name}، رأينا تعليقك">${esc(d.privateReply || "")}</textarea></div>
      <div class="field">
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="ru-general-on" style="width:auto" ${d.generalOn === false ? "" : "checked"} /> ${esc(t("resp.general.title"))}</label>
        <p class="muted">${esc(t("resp.general.help"))}</p>
        <label>${esc(t("resp.general.public"))}</label><textarea id="ru-general-public" rows="2" maxlength="1000">${esc(d.generalPublic ?? t("resp.general.publicDefault"))}</textarea>
        <label>${esc(t("resp.general.private"))}</label><textarea id="ru-general-private" rows="2" maxlength="1000">${esc(d.generalPrivate ?? t("resp.general.privateDefault"))}</textarea>
      </div>
      <div class="field"><label>أزرار رد سريع تحت الرسالة (اختياري: 3 على الأكثر، افصل بينها بفاصلة)</label><input id="ru-buttons" placeholder="مثال: الأسعار، التوصيل" value="${esc(d.buttons || "")}" />
        <p class="muted">لا يزيد نص الزر على 20 حرفًا.</p></div>
      <div class="field"><label>تعليمات للذكاء الاصطناعي (اختياري)</label><input id="ru-ai" placeholder="مثال: أجب عن المواعيد والأسعار باختصار" value="${esc(d.ai || "")}" /></div>
      <div class="field"><label>القناة</label>
        <select id="ru-channel"><option value="">كل القنوات</option>${r.channels.filter((c) => c.connectable).map((c) => `<option value="${c.id}" ${d.channel === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      ${socialConns.length ? `
      <div class="field"><label>منشورات أو فيديوهات محددة (فيسبوك وإنستغرام ويوتيوب) — اتركها فارغة لتنطبق على كل شيء</label>
        <select id="ru-conn">${socialConns.map((c) => `<option value="${c.id}" ${d.conn === c.id ? "selected" : ""}>${esc(c.channel)}${c.accountName || c.externalAccountId ? " — " + esc(c.accountName || c.externalAccountId) : ""}</option>`).join("")}</select>
        <button class="btn small outline" style="width:auto;margin-top:6px" onclick="respLoadPosts()">تحميل منشوراتي</button>
        ${r.postsError ? `<p class="muted" style="color:var(--danger)">${esc(r.postsError)}</p>` : ""}
        ${posts.map((p) => `
          <label class="card" style="display:flex;gap:10px;align-items:flex-start;margin-top:8px;padding:10px;font-size:13px;cursor:pointer;${picked.includes(p.id) ? "outline:2px solid var(--primary,#f48050)" : ""}">
            <input type="checkbox" style="width:auto;margin-top:4px" ${picked.includes(p.id) ? "checked" : ""} onchange="respTogglePost('${esc(p.id)}')" />
            ${/^https:\/\//.test(p.image || "") ? `<img src="${esc(p.image)}" alt="" loading="lazy" style="width:84px;height:84px;object-fit:cover;border-radius:8px;flex:none" />` : ""}
            <span style="flex:1;min-width:0">
              <span style="display:block;white-space:pre-wrap;word-break:break-word">${esc(p.text || "")}</span>
              <span class="muted" style="display:block;margin-top:4px">${esc(String(p.createdAt || "").slice(0, 16).replace("T", " "))}</span>
              ${/^https:\/\//.test(p.url || "") ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">فتح المنشور</a>` : ""}
            </span>
          </label>`).join("")}
        ${picked.length ? `<p class="muted">📌 ${picked.length} منشور محدد — تردّ القاعدة على التعليقات عليها فقط.</p>${unseen ? `<p class="muted">${unseen} منها غير ظاهرة في القائمة أعلاه.</p>` : ""}<button class="btn small outline" style="width:auto;margin-top:6px" onclick="respClearPosts()">إلغاء تحديد الكل</button>` : ""}
      </div>` : ""}
      <p class="muted" style="margin-bottom:8px">الشكاوى لا يُردّ عليها آليًا أبدًا — تنتظر ردّك في صندوق الوارد.</p>
      <button class="btn" onclick="respAddRule()">${r.editingRuleId ? "حفظ التعديل" : "إضافة القاعدة"}</button>
      ${r.editingRuleId ? `<button class="btn outline" style="margin-top:6px" onclick="respRuleEditCancel()">إلغاء</button>` : ""}
    </div>`;
}

async function respAddRule() {
  const keywords = qs("ru-keys").value.split(/[,،]/).map((k) => k.trim()).filter(Boolean);
  const buttons = qs("ru-buttons").value.split(/[,،]/).map((b) => b.trim()).filter(Boolean);
  const body = { name: qs("ru-name").value.trim(), keywords, priority: Number(qs("ru-priority").value || 0), mode: qs("ru-mode").value, replyTemplate: qs("ru-reply").value.trim(), replyVariants: qs("ru-variants").value.split(/\n/).map((v) => v.trim()).filter(Boolean).slice(0, 5), aiInstructions: qs("ru-ai").value.trim(), channelId: qs("ru-channel").value || null, postIds: S._resp.selectedPosts || [], appliesTo: qs("ru-applies").value, privateReply: qs("ru-private").value.trim(), generalReplyEnabled: qs("ru-general-on").checked, generalReplyPublic: qs("ru-general-public").value.trim(), generalReplyPrivate: qs("ru-general-private").value.trim(), buttons };
  if (buttons.length > 3 || buttons.some((b) => b.length > 20)) { snapshotRuleDraft(); S.error = "الأزرار ثلاثة على الأكثر، ولا يزيد نص الزر على 20 حرفًا"; return render(); }
  if (!body.name || keywords.length === 0) { S.error = "اكتب اسم القاعدة وكلمة مفتاحية واحدة على الأقل"; return render(); }
  S.error = null;
  const editing = S._resp.editingRuleId;
  const { ok, data } = editing ? await api("PATCH", "/responder/rules/" + editing, body) : await api("POST", "/responder/rules", body);
  if (!ok) { S.error = errMsg(data, "تعذّر الحفظ"); return render(); }
  S._resp.ruleDraft = null; S._resp.posts = []; S._resp.selectedPosts = []; S._resp.editingRuleId = null;
  loadResponder();
}

/** Loads a saved rule into the form so it can be changed (the same form that creates one). */
function respRuleEdit(id) {
  const x = (S._resp.rules || []).find((r) => r.id === id);
  if (!x) return;
  S._resp.editingRuleId = id;
  S._resp.ruleDraft = { name: x.name, keys: (x.keywords || []).join("، "), priority: x.priority || 0, mode: x.mode, reply: x.replyTemplate || "", variants: (x.replyVariants || []).join("\n"), ai: x.aiInstructions || "", applies: x.appliesTo || "ALL", privateReply: x.privateReply || "", generalOn: x.generalReplyEnabled !== false, generalPublic: x.generalReplyPublic ?? "", generalPrivate: x.generalReplyPrivate ?? "", buttons: (x.buttons || []).join("، "), channel: x.channelId || "" };
  S._resp.selectedPosts = x.postIds || [];
  S._resp.posts = [];
  S.error = null;
  render();
  const f = qs("ru-name"); if (f) f.scrollIntoView({ behavior: "smooth", block: "center" });
}
function respRuleEditCancel() {
  S._resp.editingRuleId = null; S._resp.ruleDraft = null; S._resp.selectedPosts = []; S._resp.posts = [];
  render();
}

// The rule form is rebuilt on every render, so its fields are snapshotted into state first.
function snapshotRuleDraft() {
  const d = {};
  [["name", "ru-name"], ["keys", "ru-keys"], ["priority", "ru-priority"], ["mode", "ru-mode"], ["reply", "ru-reply"], ["variants", "ru-variants"], ["ai", "ru-ai"], ["conn", "ru-conn"], ["channel", "ru-channel"], ["applies", "ru-applies"], ["privateReply", "ru-private"], ["generalPublic", "ru-general-public"], ["generalPrivate", "ru-general-private"], ["buttons", "ru-buttons"]].forEach(([k, id]) => { const el = qs(id); if (el) d[k] = el.value; });
  const generalOn = qs("ru-general-on"); if (generalOn) d.generalOn = generalOn.checked;
  S._resp.ruleDraft = d;
}
// Whatever is typed in the rule form is kept as it is typed, so a redraw of the page (the responder reloads in the background) cannot wipe it.
document.addEventListener("input", (e) => { if (e.target && /^ru-/.test(e.target.id || "") && S._resp) snapshotRuleDraft(); });
document.addEventListener("change", (e) => { if (e.target && /^ru-/.test(e.target.id || "") && S._resp) snapshotRuleDraft(); });
async function respLoadPosts() {
  snapshotRuleDraft();
  const connId = qs("ru-conn") && qs("ru-conn").value;
  if (!connId) return;
  S._resp.postsError = null; S._resp.posts = []; // what is already chosen stays chosen
  const { ok, data } = await api("GET", "/responder/connections/" + connId + "/posts");
  if (ok) S._resp.posts = data; else S._resp.postsError = errMsg(data, "تعذّر جلب المنشورات");
  render();
}
function respTogglePost(id) {
  const cur = S._resp.selectedPosts || [];
  S._resp.selectedPosts = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  snapshotRuleDraft();
  render();
}
function respClearPosts() {
  S._resp.selectedPosts = [];
  snapshotRuleDraft();
  render();
}
async function respRuleToggle(id, isActive) { await api("PATCH", "/responder/rules/" + id, { isActive }); loadResponder(); }
async function respRuleDelete(id) { await api("DELETE", "/responder/rules/" + id); loadResponder(); }

/** Ready-made rules by kind of business: choosing one only fills the form, the owner reads it and saves. */
function respTemplatesCard() {
  const groups = S._resp.templates || [];
  if (!groups.length || S._resp.editingRuleId) return "";
  const group = groups.find((g) => g.key === S._resp.templateGroup) || null;
  return `<div class="card">
    <div class="section-title" style="margin-top:0">قوالب جاهزة</div>
    <div class="field"><label>اختر نوع نشاطك</label>
      <select onchange="S._resp.templateGroup = this.value; render()"><option value="">اختر</option>${groups.map((g) => `<option value="${esc(g.key)}" ${group && group.key === g.key ? "selected" : ""}>${esc(g.title)}</option>`).join("")}</select></div>
    ${group ? group.rules.map((x, i) => `<div class="title-line" style="margin-top:6px"><span>${esc(x.name)}</span><button class="btn small outline" style="width:auto" onclick="respUseTemplate('${esc(group.key)}', ${i})">استخدام</button></div>`).join("") : ""}
  </div>`;
}
function respUseTemplate(key, index) {
  const x = (S._resp.templates || []).find((g) => g.key === key)?.rules[index];
  if (!x) return;
  S._resp.ruleDraft = { name: x.name, keys: x.keywords.join("، "), priority: 0, mode: "FIXED", reply: x.reply, ai: "", applies: "ALL", privateReply: x.privateReply || "", generalOn: true, buttons: "" };
  S._resp.selectedPosts = [];
  S.error = null;
  render();
  const f = qs("ru-name"); if (f) f.scrollIntoView({ behavior: "smooth", block: "center" });
}

function respInbox() {
  const r = S._resp;
  const label = { SENT: ["success", "تم الرد"], NEEDS_REVIEW: ["warning", "بانتظار ردك"], FAILED: ["danger", "فشل الإرسال"], SKIPPED: ["neutral", "تجاهلناها"] };
  const reason = { complaint: "شكوى", youtube_daily_limit: "بلغت القناة حد الردود اليومي على يوتيوب", paused: "المجيب متوقف في هذه المحادثة", handled_by_owner: "رددت عليها بنفسك", ai_unavailable: "الذكاء الاصطناعي غير متاح", ai_requires_plan: "تحتاج إلى خطة فيها ذكاء اصطناعي", ai_quota_exhausted: "انتهت حصة الذكاء الاصطناعي", empty_template: "نص الرد فارغ", no_matching_rule: "لا توجد قاعدة مطابقة", subscription_inactive: "الاشتراك منتهي", basic_plan_required: "لا توجد خطة فعّالة", responder_disabled: "المجيب متوقف من الإعدادات", comment_hidden: "تعليق مخفي", hide_failed: "تعذّر إخفاء التعليق", unsupported_content: "صورة أو صوت أو مرفق", plan_connection_limit: "حساب خارج حد الباقة", plan_replies_limit: t("resp.reason.quota"), private_reply_failed: "تعذّر إرسال الرسالة الخاصة", general_reply: t("resp.reason.general"), general_reply_public: t("resp.reason.generalPublic"), general_reply_once: t("resp.reason.generalOnce"), general_reply_ignored: t("resp.reason.generalIgnored"), order_link: "أُرسل رابط الطلب", booking_link: "أُرسل رابط الحجز", story_mention: "ذكرك في قصته", message_deleted: "حذف الزبون رسالته", flow: "محادثة متعددة الخطوات", flow_done: "اكتملت محادثة متعددة الخطوات", follow_up: "متابعة", broadcast: "رسالة جماعية", opted_out: "طلب إيقاف الرسائل الجماعية" };
  return `
    ${errorBanner()}
    ${r.inbox.length === 0 ? uiEmpty("💬", "لم تصل رسائل بعد") : r.inbox.map((i) => {
      const [cls, text] = label[i.status];
      const tone = { success: "ok", warning: "warn", danger: "bad", neutral: "" }[cls] || "";
      return `<div class="item">${uiAvatar(i.authorName)}<div class="item-main">
        <div class="item-title">${esc(i.authorName)}</div>
        <div class="item-sub">${esc(i.channel)} · <bdi>${String(i.createdAt).slice(0, 16).replace("T", " ")}</bdi></div>
        <p style="margin:6px 0 0">${esc(i.message)}</p>
        ${i.reply ? `<p style="color:var(--primary);margin:6px 0 0">↩ ${esc(i.reply)}</p>` : ""}
        ${i.privateReply ? `<p class="muted" style="margin:6px 0 0">🔒 ${esc(i.privateReply)}</p>` : ""}
        <div class="chips"><span class="chip ${tone}">${text}</span>${i.reason ? `<span class="chip">${esc(reason[i.reason] || i.reason)}</span>` : ""}</div>
        ${i.status === "NEEDS_REVIEW" || i.status === "FAILED" ? `
          <div class="field" style="margin-top:8px"><input id="ib-${i.id}" placeholder="اكتب ردك..." /></div>
          <button class="btn small" onclick="respSendInbox('${i.id}')">إرسال</button>` : ""}
      </div></div>`;
    }).join("")}`;
}

async function respSendInbox(id) {
  const reply = qs("ib-" + id).value.trim();
  if (!reply) return;
  const { ok, data } = await api("POST", `/responder/inbox/${id}/send`, { reply });
  if (!ok) { S.error = errMsg(data, "تعذّر الإرسال"); return render(); }
  S.error = null;
  loadResponder();
}


/* ---- the device's position (owner, 2026-12-12): asked on every visit while it is not allowed, and right away when a location
   button is tapped. A browser that already refused does not ask again by itself, so our message explains how to allow it. ---- */

let GEO_STATE = "prompt";
function geoWatchPermission() {
  if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve(GEO_STATE);
  return navigator.permissions.query({ name: "geolocation" }).then((st) => {
    GEO_STATE = st.state;
    st.onchange = () => {
      GEO_STATE = st.state;
      if (GEO_STATE !== "denied" && S._locBlocked) { S._locBlocked = false; render(); }
    };
    return GEO_STATE;
  }).catch(() => GEO_STATE);
}
/** True when the browser refuses the position without asking: our message then shows how to allow it. */
function geoBlocked() {
  if (GEO_STATE !== "denied") return false;
  S._locBlocked = true;
  render();
  return true;
}
async function bootLocationPermission() {
  // Never prompt or show the blocked dialog on boot: location is asked only on an explicit
  // near-me tap. If permission was already granted, refresh the position silently.
  if (!navigator.geolocation) return;
  const state = await geoWatchPermission();
  if (state === "granted") requestDiscoverLocation();
}
function locBlockedHtml() {
  if (!S._locBlocked) return "";
  return `<div class="deals-intro">
    <div class="deals-box city-gate" role="dialog" aria-modal="true" aria-labelledby="loc-blocked-title">
      <div class="city-ico">${CITY_PIN_SVG}</div>
      <h3 id="loc-blocked-title">${esc(t("locAsk.title"))}</h3>
      <p class="city-sub">${esc(t("locAsk.webBody"))}</p>
      <div class="city-actions"><button class="btn" onclick="S._locBlocked=false;render()">${esc(t("locAsk.ok"))}</button></div>
    </div>
  </div>`;
}

/* ---- the person's city: asked once (the first time the app is used, or the first sign-in); without it area announcements cannot reach them ---- */

function localCity() {
  try { return JSON.parse(localStorage.getItem("dlk_city") || "null"); } catch (e) { return null; }
}
function cityRemember(c) {
  try { localStorage.setItem("dlk_city", JSON.stringify(c)); } catch (e) {}
}

/** A signed-in person's city is kept on the account (a choice made as a visitor is copied there); a visitor's stays on this device. */
function armCityGate(after) {
  if (after) S._afterCity = after;
  if (localCity()) { const f = S._afterCity; S._afterCity = null; if (f) f(); return; }
  S._cityArmed = true;
  ensureCity();
}

async function ensureCity() {
  if (!S._cityArmed && !localCity()) return; // landing first: never block the story
  if (S._cityEnsuring) return;
  S._cityEnsuring = true;
  try {
    const mine = localCity();
    if (mine) S._cityGateRequired = false;
    if (S.token) {
      const { ok, data } = await api("GET", "/profile/me");
      if (ok && data.cityId) { if (!mine || mine.id !== data.cityId) cityRemember({ id: data.cityId, countryCode: data.countryCode }); S._cityGateRequired = false; S._cityGate = null; render(); const f = S._afterCity; S._afterCity = null; if (f) f(); return; }
      if (mine) { await api("PATCH", "/profile/me", { countryCode: mine.countryCode, cityId: mine.id }); return; }
    } else if (mine) return;
    S._cityGateRequired = true;
    render();
    await cityGateOpen();
  } finally { S._cityEnsuring = false; }
}

async function cityGateOpen() {
  try { localStorage.removeItem("dlk_city_skipped"); } catch (e) {} // the old Later skip no longer bypasses the mandatory city choice
  // the country and town are guessed from the connection (the person confirms or changes them); the full list of countries is always there
  const [det, countries, market] = await Promise.all([api("GET", "/geo/detect"), api("GET", "/geo/countries"), api("GET", "/geo/market")]);
  const list = countries.ok ? countries.data : [];
  if (!list.length) return;
  const guess = det.ok ? det.data : {};
  const code = "SY"; // Syria is the default country; a detected guess only confirms a Syrian city
  const country = list.find((c) => c.isoCode2 === code) || list.find((c) => c.isoCode2 === "SY") || list[0]; // Syria first when nothing is detected: never a wrong-continent default
  const city = guess.city && guess.city.country === country.isoCode2 ? guess.city : null;
  S._cityGate = { countries: list.slice().sort((a, b) => geoName(a).localeCompare(geoName(b), LANG)), country, detected: city, mode: city ? "confirm" : "search", query: city ? "" : t("city.suggest"), results: [], searched: false, searching: false, busy: false, error: null }; // Aleppo suggested, never forced
  render(); // no automatic GPS prompt: the person asks for it with the use-my-location button
  if (!city) cityGateType(t("city.suggest"));
}

/** The device's own position is the default guess: asked automatically, and it replaces the connection's guess unless the person already started choosing. */
function cityGateAutoGps(g) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { ok, data } = await api("GET", "/geo/detect?" + new URLSearchParams({ lat: pos.coords.latitude, lng: pos.coords.longitude }));
    if (S._cityGate !== g || !ok || !data.city || g.query || g.busy) return;
    g.country = g.countries.find((c) => c.isoCode2 === data.city.country) || g.country;
    g.detected = data.city; g.mode = "confirm";
    render();
  }, () => {}, { timeout: 15000, maximumAge: 600000 });
}

const CITY_PIN_SVG = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg>`;
function cityGateHtml() {
  const g = S._cityGate;
  if (!g) return S._cityGateRequired ? `<div class="deals-intro"><div class="deals-box city-gate"><div class="city-ico">${CITY_PIN_SVG}</div><h3>${esc(t("city.title"))}</h3><p class="city-sub">${esc(t("city.searching"))}</p></div></div>` : "";
  let body;
  if (g.mode === "confirm" && g.detected) {
    body = `<div class="city-guess-card">
        <span class="city-guess-pin">${CITY_PIN_SVG}</span>
        <span class="city-guess-text"><small>${esc(t("city.here"))}</small><b>${esc(g.detected.name)}</b><em>${esc(geoName(g.country))}</em></span>
      </div>
      <div class="city-actions">
        <button class="btn" ${g.busy ? "disabled" : ""} onclick="cityGatePick('${g.detected.token}')">${esc(t("city.yes"))}</button>
        <button class="btn secondary" onclick="S._cityGate.mode='search';render()">${esc(t("city.change"))}</button>
        <button class="btn secondary" ${g.busy ? "disabled" : ""} onclick="cityGateGps()">${esc(t("city.useGps"))}</button>
      </div>`;
  } else {
    body = `<label class="city-label" for="city-country">${esc(t("city.country"))}</label>
      <div class="city-select"><select id="city-country" onchange="cityGateCountry(this.value)">${g.countries.map((c) => `<option value="${c.isoCode2}" ${c.isoCode2 === g.country.isoCode2 ? "selected" : ""}>${esc(geoName(c))}</option>`).join("")}</select>${LANG_DD_CHEVRON}</div>
      <input id="city-q" class="city-q" autocomplete="off" placeholder="${esc(t("city.search"))}" value="${esc(g.query)}" oninput="cityGateType(this.value)" />
      <div class="city-results">${g.searching ? `<p class="muted">${esc(t("city.searching"))}</p>` : g.results.length ? g.results.map((r) => `<button class="city-result" ${g.busy ? "disabled" : ""} onclick="cityGatePick('${r.token}')"><span class="city-result-pin">${CITY_PIN_SVG}</span><span><b>${esc(r.name)}</b>${r.detail ? `<em>${esc(r.detail)}</em>` : ""}</span></button>`).join("") : g.searched ? `<p class="muted">${esc(t("city.none"))}</p>` : ""}</div>
      <div class="city-actions"><button class="btn secondary" onclick="cityGateGps()">${esc(t("city.useGps"))}</button></div>`;
  }
  return `<div class="deals-intro">
    <div class="deals-box city-gate">
      <div class="city-ico">${CITY_PIN_SVG}</div>
      <h3>${esc(t("city.title"))}</h3>
      <p class="city-sub">${esc(t("city.sub"))}</p>
      ${S.token ? "" : langChipsHtml()}
      ${body}
      ${g.error ? `<div class="error-banner" style="margin-top:8px">${esc(g.error)}</div>` : ""}
      ${S._cityGateRequired ? "" : `<button class="link-btn city-later" onclick="S._cityGate=null;render()">${esc(t("city.later"))}</button>`}
    </div>
  </div>`;
}

function cityGateCountry(iso) {
  const g = S._cityGate;
  g.country = g.countries.find((c) => c.isoCode2 === iso) || g.country;
  g.query = ""; g.results = []; g.searched = false; g.error = null;
  render();
  const q = qs("city-q"); if (q) q.focus();
}

let _cityTimer = null;
function cityGateType(value) {
  const g = S._cityGate;
  g.query = value;
  clearTimeout(_cityTimer);
  if (value.trim().length < 2) { g.results = []; g.searched = false; g.searching = false; return cityGateRefreshList(); }
  _cityTimer = setTimeout(async () => {
    const mine = value, iso = g.country.isoCode2;
    g.searching = true; cityGateRefreshList();
    const { ok, data } = await api("GET", "/geo/places?" + new URLSearchParams({ country: iso, q: value.trim() }));
    if (g.query !== mine || g.country.isoCode2 !== iso) return; // the person kept typing: this answer is old
    g.searching = false; g.searched = true; g.results = ok && Array.isArray(data) ? data : [];
    cityGateRefreshList();
  }, 400);
}

/** Only the result list is redrawn while typing, so the keyboard and the cursor stay where they are. */
function cityGateRefreshList() {
  const box = document.querySelector(".city-results");
  if (!box) return render();
  const tmp = document.createElement("div");
  tmp.innerHTML = cityGateHtml();
  const fresh = tmp.querySelector(".city-results");
  if (fresh) box.innerHTML = fresh.innerHTML;
}

function cityGateGps() {
  const g = S._cityGate;
  if (!navigator.geolocation) { g.error = t("city.gpsFailed"); return render(); }
  if (geoBlocked()) return;
  g.error = null; g.searching = true; cityGateRefreshList();
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { ok, data } = await api("GET", "/geo/detect?" + new URLSearchParams({ lat: pos.coords.latitude, lng: pos.coords.longitude }));
    g.searching = false;
    if (!ok || !data.city) { g.error = t("city.gpsFailed"); return render(); }
    cityGatePick(data.city.token); // location chosen: infer the city, save it, open the content on it
  }, () => { g.searching = false; g.error = t("city.gpsFailed"); render(); }, { timeout: 10000, maximumAge: 600000 });
}

async function cityGatePick(token) {
  const g = S._cityGate;
  if (!g || g.busy) return;
  g.busy = true; g.error = null; render();
  const made = await api("POST", "/geo/city", { token });
  if (!made.ok) { g.busy = false; g.error = errMsg(made.data, t("city.failed")); return render(); }
  const { country, city } = made.data;
  if (S.token) {
    const { ok, data } = await api("PATCH", "/profile/me", { countryCode: country.isoCode2, cityId: city.id });
    if (!ok) { g.busy = false; g.error = errMsg(data, t("city.failed")); return render(); }
  }
  cityRemember({ id: city.id, name: geoName(city), countryCode: country.isoCode2 });
  S._cityGate = null;
  S._cityGateRequired = false;
  const afterCity = S._afterCity; S._afterCity = null;
  S._store = null; // another city: another shops list
  S._resp = null; // the auto-responder channels depend on the country
  loadMarket(); // the country decides the money and the shops
  render();
  if (afterCity) afterCity();
}

/** From the account screen: the same question again, to move to another city or country. */
async function cityGateReopen() {
  await cityGateOpen();
}

/* ---- the place the person sets for nearby offers: a map under the switch and a "set" button ---- */

function myLocationHtml() {
  if (S._pickOwner !== "profile") {
    // the pin starts where the person set it last time
    S._pickOwner = "profile";
    pickReset(null, null);
    S._myLoc = { saved: null, busy: false };
    api("GET", "/profile/location").then(({ ok, data }) => {
      if (ok && data.location && S._pickOwner === "profile") { pickReset(data.location.latitude, data.location.longitude); S._myLoc.saved = data.location; }
      render();
    });
  }
  const m = S._myLoc || {};
  const p = S._pick || {};
  const same = m.saved && p.lat != null && Math.abs(m.saved.latitude - p.lat) < 0.006 && Math.abs(m.saved.longitude - p.lng) < 0.006;
  return `<div class="card my-loc" style="width:100%;text-align:start">
    <div class="section-title" style="margin:0 0 4px">${esc(t("loc.title"))}</div>
    <p class="muted" style="margin:0 0 8px">${esc(t("loc.hint"))}</p>
    ${pickerHtml(t("loc.mapLabel"))}
    <button class="btn" ${m.busy ? "disabled" : ""} onclick="saveMyLocation()">📍 ${esc(t("loc.set"))}</button>
    <p id="my-loc-saved" class="loc-saved" style="${same ? "" : "display:none"}">✓ ${esc(t("loc.saved"))}</p>
  </div>`;
}

async function saveMyLocation() {
  if (!S._pick || S._pick.lat == null) return toast(t("loc.needPin"));
  const m = S._myLoc = S._myLoc || {};
  m.busy = true; render();
  const { ok } = await api("PUT", "/profile/location", { latitude: S._pick.lat, longitude: S._pick.lng, consent: true });
  m.busy = false;
  if (ok) m.saved = { latitude: S._pick.lat, longitude: S._pick.lng };
  toast(ok ? t("loc.done") : t("loc.failed"));
  render();
}

/* ---------------- boot ---------------- */

function qs(id) { return document.getElementById(id); }

function wireUpAfterRender() {
  if (S.screen === "home" && S.homeTab === "card" && S._card && S._card.memberNumber) {
    renderQrOnly();
  }
  if (S.screen === "home" && (S.homeTab === "discover" || S.homeTab === "deals") && S._discover) {
    renderDiscoverMap();
  }
  if (S.screen === "merchantRegister" || S.screen === "merchantProfile" || S.screen === "merchantBranches" || (S.screen === "home" && S.homeTab === "profile" && shareLocationOn())) renderPicker();
  if (S.screen === "merchantMode" && S._openMarketingTeam) {
    const team = document.getElementById("manage-marketing-team");
    if (team) { S._openMarketingTeam = false; requestAnimationFrame(() => team.scrollIntoView({ behavior: "smooth", block: "center" })); }
  }
  if (S.screen === "store" && S._store && S._store.slides && S._store.slides.length > 1) { if (!S._sliderTimer) storeSliderRestart(); }
  else if (S._sliderTimer) { clearInterval(S._sliderTimer); S._sliderTimer = null; }
}

// A merchant's affiliate shares a link like "...?product=ID&ref=CODE" — opening it tracks the
// referral (if signed in) and drops the visitor straight onto that product.
async function bootReferralCapture() {
  const params = new URLSearchParams(location.search);
  const productId = params.get("product");
  const code = params.get("ref");
  if (!productId || !code || !S.token) return false;
  await api("POST", "/affiliates/click", { productId, code });
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  S.stack = [];
  S.screen = "home";
  S.params = {};
  go("productDetail", { productId });
  return true;
}

// The links the auto-responder sends a customer: "...?book=SHOP" opens the booking times, "...?product=ID&shop=SHOP" the
// product (or the shop's page when the product cannot be shown any more). Both open for visitors; an account is asked for
// only at the last step. A link carrying "ref" is a marketer's and is handled by bootReferralCapture.
async function bootResponderOrderLink() {
  const q = new URLSearchParams(location.search);
  const book = q.get("book");
  const productId = q.get("ref") ? null : q.get("product");
  if (!book && !productId) return false;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  S.stack = [];
  S.screen = "home";
  S.homeTab = "discover";
  S.params = {};
  if (book) { openDoctorAppointments(book); return true; }
  const shop = q.get("shop") || q.get("merchant");
  if (shop && !(await api("GET", "/store/products/" + encodeURIComponent(productId))).ok) go("merchantDetail", { merchantId: shop });
  else go("productDetail", { productId, merchantId: shop || undefined });
  return true;
}

// Shared links open their page directly — guests too (design phase 3):
// "?merchant=ID" the shop, "?merchant=ID&offer=ID" the offer, "?offer=ID" the offer (its shop is
// found on load). The loaded entry is first cleaned to the home page, then go() pushes the deep
// link, so the browser back button returns home instead of trapping the visitor on the link.
function bootMerchantLink() {
  const q = new URLSearchParams(location.search);
  const id = q.get("merchant");
  const offerId = q.get("offer");
  if (!id && !offerId) return false;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  S.stack = [];
  S.screen = "home";
  S.homeTab = "discover";
  S.params = {};
  if (offerId) go("offerDetail", { merchantId: id || undefined, offerId });
  else go("merchantDetail", { merchantId: id });
  return true;
}

/** Back from the Facebook dialog (started by respMetaLink): show the result on the channels tab. */
function bootMetaReturn() {
  const q = new URLSearchParams(location.search);
  if (q.get("meta") !== "1") return false;
  const youtube = q.get("channel") === "youtube";
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (!S.token) return false;
  S.stack = [];
  S.params = {};
  (S._site = S._site || {}).responder = "channels";
  S._resp = { loading: true, tab: "channels", notice: q.get("ok") === "1" ? (youtube ? "تم ربط قناة يوتيوب" : "تم ربط الصفحة ✅") : null };
  go("responder");
  if (q.get("ok") !== "1" && q.get("cancelled") !== "1") { // set after go(), which clears the last error
    S.error = tr(youtube ? "تعذّر ربط قناة يوتيوب" : "تعذّر ربط الصفحة. جرّب من جديد.") + (q.get("msg") ? " (" + q.get("msg") + ")" : "");
    render();
  }
  loadResponder(); // go() only loads when there is no state yet, and this state is already marked as loading
  return true;
}

function bootResponderPlansLink() {
  const q = new URLSearchParams(location.search);
  if (q.get("responder") !== "plans") return false;
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  S.stack = [];
  if (!S.token) {
    S._afterLogin = { screen: "responder", params: {} };
    go("login");
    return true;
  }
  S._resp = null;
  (S._site = S._site || {}).responder = "overview";
  go("responder");
  return true;
}

loadMarket();
captureJoin();
loadSocialLinks();
loadSiteSlides();
loadAppDownloadLink();

/** Smart landing: no subscription (or a guest) -> the map; an active subscription -> that service. Runs once at start, never on a language change. */
const LANDING_BY_SERVICE = { ACCOUNTING: "accounting", HR: "hr", RESPONDER_BASIC: "responder", RESPONDER_MERCHANT: "responder", RESPONDER_CUSTOMER: "responder", MERCHANT_ACCOUNT: "profile", MEMBERSHIP: "card" };
async function chooseLanding() {
  if (!S.token) return;
  const { ok, data } = await api("GET", "/billing/mine");
  if (!ok || !Array.isArray(data)) return;
  const now = Date.now();
  const active = data.filter((x) => x.status === "ACTIVE" && (!x.currentPeriodEnd || new Date(x.currentPeriodEnd).getTime() > now) && LANDING_BY_SERVICE[x.plan && x.plan.service]);
  if (!active.length) return;
  // the person already moved somewhere else while this loaded: leave them there
  if (S.screen !== "home" || S.homeTab !== "discover" || S.stack.length) return;
  const target = LANDING_BY_SERVICE[active[active.length - 1].plan.service]; // the server lists newest first: the last one is the FIRST section the person subscribed to
  if (target === "responder") { if (!SOON.responder) setHomeTab("responder"); return; }
  setHomeTab(target);
}

// Back from an online payment page ("...?billing=success"): say what happened, then carry on as usual.
function bootBillingNotice() {
  const q = new URLSearchParams(location.search);
  const state = q.get("billing");
  if (!state) return;
  q.delete("billing"); q.delete("token"); q.delete("PayerID");
  if (state === "topup") setTimeout(finishPendingBuy, 900);
  try { history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "")); } catch (e) {}
  const key = { topup: "wallet.toppedUp", success: "pay.done", pending: "pay.pendingReturn", cancel: "pay.cancelled" }[state] || "pay.failedReturn";
  setTimeout(() => toast(t(key)), 700);
}
// The screens also use functions from the scripts after this one (ui.js...), so nothing starts before they have all loaded.
const scriptsLoaded = new Promise((resolve) => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", resolve, { once: true }) : resolve());

Promise.all([bootSocialReturn(), scriptsLoaded]).then(([social]) => {
  // Owner decision 2026-12-21: «الرئيسية» hidden; the site opens by default on the
  // auto-responder, after the mandatory city gate when it is needed.
  armCityGate(() => { if (S.screen === "home" && S.homeTab === "discover" && !S.stack.length) setHomeTab("responder"); });
  setTimeout(bootLocationPermission, 900); // every visit: ask for the position while it is not allowed
  bootBillingNotice();
  if (social) return;
  if (bootMetaReturn()) return;
  if (bootResponderPlansLink()) return;
  bootReferralCapture().then(async (handled) => {
    if (!handled && !(await bootResponderOrderLink()) && !bootMerchantLink()) { render(); }
  });
});
async function requestFitnessOffer(offerId) {
  if (!S.token) { toast(t("appointment.loginRequired")); return go("login"); }
  if (S.role !== "CUSTOMER") return toast(t("fitness.requestJoin"));
  const {ok,data} = await api("POST", "/fitness-enrollments/offers/" + encodeURIComponent(offerId) + "/request", {});
  if (!ok) return toast(errMsg(data, t("fitness.savePlanFailed")));
  S._fitnessRequestedOfferIds = { ...(S._fitnessRequestedOfferIds || {}), [offerId]: "REQUESTED" };
  toast(t("fitness.requestSent")); render();
}
function openFitnessPlans() { S._fitnessPlans = null; S._fitnessPlanForm = null; S._fitnessPlanTraineeFilter = null; go("fitnessPlans"); loadFitnessPlans(); }
function loadFitnessPlans() {
  Promise.all([api("GET", "/fitness-plans/coach"), api("GET", "/fitness-plans/coach/trainees"), api("GET", "/fitness-enrollments/coach")]).then(([plans, trainees, enrollments]) => {
    S._fitnessPlans = plans.ok ? plans.data.items || [] : [];
    S._fitnessTrainees = trainees.ok ? trainees.data.items || [] : [];
    S._fitnessEnrollments = enrollments.ok ? enrollments.data.items || [] : [];
    render();
  });
}
function fitnessWeekHtml(schedule) {
  const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
  return days.filter(day => (schedule?.[day] || []).length).map(day => '<h4>' + esc(t("fitness.day." + day)) + '</h4><ul>' + schedule[day].map(item => '<li>' + esc(item) + '</li>').join("") + '</ul>').join("");
}
function screenFitnessPlans() {
  if (!S._fitnessPlans) return backRow() + spinner();
  const form = S._fitnessPlanForm || {};
  const trainees = S._fitnessTrainees || [];
  const enrollments = S._fitnessEnrollments || [];
  const filtered = S._fitnessPlanTraineeFilter ? S._fitnessPlans.filter(p => p.trainee?.id === S._fitnessPlanTraineeFilter) : S._fitnessPlans;
  const chips = '<div style="display:flex;gap:8px;overflow:auto;margin:8px 0"><button class="chip" onclick="S._fitnessPlanTraineeFilter=null;render()">' + esc(t("fitness.allTrainees")) + ' (' + trainees.length + ')</button>' + trainees.map(summary => '<button class="chip" style="white-space:nowrap" onclick="S._fitnessPlanTraineeFilter=\'' + esc(summary.trainee.id) + '\';render()">' + esc(summary.trainee.fullName) + ' · ' + esc(summary.planCount) + '</button>').join("") + '</div>';
  const planDates = p => [p.startsAt && t("fitness.planStarts", { date: new Date(p.startsAt).toLocaleDateString() }), p.endsAt && t("fitness.planEnds", { date: new Date(p.endsAt).toLocaleDateString() })].filter(Boolean).join(" · ");
  const plans = filtered.map(p => '<div class="card" style="padding:14px;margin:10px 0"><b>' + esc(p.title) + '</b><div class="muted">' + esc(p.trainee?.fullName || "") + ' · ' + esc(p.trainee?.email || "") + ' · ' + esc(p.kind === "WORKOUT" ? t("fitness.workout") : t("fitness.nutrition")) + '</div>' + (planDates(p) ? '<div class="muted">📅 ' + esc(planDates(p)) + '</div>' : '') + (fitnessWeekHtml(p.weeklySchedule) || '<p>' + (p.details || []).map(esc).join("<br>") + '</p>') + (p.notes ? '<p>' + esc(p.notes) + '</p>' : '') + '<button class="btn outline" onclick="editFitnessPlan(\'' + esc(p.id) + '\')">' + esc(t("fitness.editPlan")) + '</button> <button class="btn outline" onclick="printFitnessPlan(\'' + esc(p.id) + '\')">📄 ' + esc(t("fitness.exportPdf")) + '</button> <button class="link-btn" onclick="deleteFitnessPlan(\'' + esc(p.id) + '\')">' + esc(t("fitness.deletePlan")) + '</button><h4>' + esc(t("fitness.progress")) + '</h4>' + (p.progress || []).map(x => '<div class="muted">' + esc(x.weightKg == null ? "" : x.weightKg + " kg") + ' · ' + esc(x.note || "") + ' · ' + esc(new Date(x.completedAt).toLocaleDateString()) + '</div>').join("") + '</div>').join("");
  const statusText = status => t(({ REQUESTED: "fitness.statusRequested", ACCEPTED: "fitness.statusAccepted", REJECTED: "fitness.statusRejected", CANCELLED: "fitness.statusCancelled", COMPLETED: "fitness.statusCompleted" })[status] || "fitness.statusRequested");
  const requestsHtml = enrollments.map(e => '<div class="card" style="padding:12px;margin:8px 0"><b>' + esc(e.offer?.title || "") + '</b><div>' + esc(e.user?.fullName || "") + ' · ' + esc(e.user?.email || "") + '</div><div class="muted">' + esc(statusText(e.status)) + (e.endsAt ? ' · ' + esc(t("fitness.planEnds", { date: new Date(e.endsAt).toLocaleDateString() })) : '') + '</div>' + (e.status === "REQUESTED" ? '<button class="btn" onclick="updateFitnessEnrollment(\'' + esc(e.id) + '\',\'ACCEPTED\')">' + esc(t("fitness.acceptRequest")) + '</button> <button class="btn outline" onclick="updateFitnessEnrollment(\'' + esc(e.id) + '\',\'REJECTED\')">' + esc(t("fitness.rejectRequest")) + '</button>' : '') + (e.status === "ACCEPTED" ? '<button class="btn outline" onclick="updateFitnessEnrollment(\'' + esc(e.id) + '\',\'COMPLETED\')">' + esc(t("fitness.completeEnrollment")) + '</button>' : '') + '</div>').join("");
  return backRow() + '<h1 class="screen-title">🏋️ ' + esc(t("fitness.plansTitle")) + '</h1><p class="screen-sub">' + esc(t("fitness.plansHelp")) + '</p>' + (form.id ? '<p class="success-banner">' + esc(t("fitness.editPlan")) + ' · ' + esc(form.traineeName || "") + '</p>' : '') + '<div class="card" style="padding:16px">' + (form.id ? '<div class="field"><label>' + esc(t("fitness.traineeEmail")) + '</label><input type="email" value="' + esc(form.traineeEmail || "") + '" readonly></div>' : '<div class="field"><label>' + esc(t("fitness.traineeEmail")) + '</label><input id="fplan-email" type="email" value="' + esc(form.traineeEmail || "") + '"></div>') + '<div class="field"><label>' + esc(t("fitness.planType")) + '</label><select id="fplan-kind"><option value="WORKOUT" ' + ((form.kind || "WORKOUT") === "WORKOUT" ? "selected" : "") + '>' + esc(t("fitness.workout")) + '</option><option value="NUTRITION" ' + (form.kind === "NUTRITION" ? "selected" : "") + '>' + esc(t("fitness.nutrition")) + '</option></select></div><div class="field"><label>' + esc(t("fitness.planName")) + '</label><input id="fplan-title" maxlength="100" value="' + esc(form.title || "") + '"></div><div class="field"><label>' + esc(t("fitness.planItems")) + '</label><textarea id="fplan-details" rows="5" placeholder="' + esc(t("fitness.planItemsHelp")) + '">' + esc(form.details || "") + '</textarea></div><h3>' + esc(t("fitness.weeklySchedule")) + '</h3>' + ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].map(day => '<div class="field"><label>' + esc(t("fitness.day." + day)) + '</label><textarea id="fplan-day-' + day + '" rows="2" placeholder="' + esc(t("fitness.dayItemsHelp")) + '">' + esc((form.weeklySchedule || {})[day]?.join("\n") || "") + '</textarea></div>').join("") + '<div class="field"><label>' + esc(t("fitness.planNotes")) + '</label><textarea id="fplan-notes" rows="3">' + esc(form.notes || "") + '</textarea></div><div class="field"><label>' + esc(t("fitness.planStartDate")) + '</label><input id="fplan-start" type="date" value="' + esc(form.startsAt || "") + '"></div><div class="field"><label>' + esc(t("fitness.planEndDate")) + '</label><input id="fplan-end" type="date" value="' + esc(form.endsAt || "") + '"></div><button class="btn" onclick="saveFitnessPlan()">' + esc(form.id ? t("fitness.updatePlan") : t("fitness.savePlan")) + '</button>' + (form.id ? ' <button class="btn outline" onclick="cancelFitnessPlanEdit()">' + esc(t("fitness.cancelEditPlan")) + '</button>' : '') + '</div><h2>' + esc(t("fitness.traineesCount", { n: trainees.length })) + '</h2>' + chips + '<h2>' + esc(t("fitness.createdPlans")) + '</h2>' + (plans || '<p class="muted">' + esc(t("fitness.noPlans")) + '</p>') + '<h2>' + esc(t("fitness.coachRequestsTitle")) + '</h2>' + (requestsHtml || '<p class="muted">' + esc(t("fitness.noEnrollments")) + '</p>');
}
function editFitnessPlan(id) {
  const p = (S._fitnessPlans || []).find(x => x.id === id);
  if (!p) return;
  S._fitnessPlanForm = { id: p.id, traineeEmail: p.trainee?.email || "", traineeName: p.trainee?.fullName || "", kind: p.kind, title: p.title, details: (p.details || []).join("\n"), notes: p.notes || "", startsAt: p.startsAt?.slice(0, 10) || "", endsAt: p.endsAt?.slice(0, 10) || "", weeklySchedule: p.weeklySchedule || {} };
  render();
}
function cancelFitnessPlanEdit() { S._fitnessPlanForm = null; render(); }
async function saveFitnessPlan() {
  const form = S._fitnessPlanForm || {};
  const startDate = document.getElementById("fplan-start")?.value || "", endDate = document.getElementById("fplan-end")?.value || "";
  if (startDate && endDate && endDate < startDate) return toast(t("fitness.invalidPlanDates"));
  const body = { ...(form.id ? {} : { traineeEmail: document.getElementById("fplan-email")?.value.trim() }), kind: document.getElementById("fplan-kind")?.value, title: document.getElementById("fplan-title")?.value.trim(), details: (document.getElementById("fplan-details")?.value || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean), notes: document.getElementById("fplan-notes")?.value.trim() || null, startsAt: startDate ? new Date(startDate + "T12:00:00Z").toISOString() : null, endsAt: endDate ? new Date(endDate + "T12:00:00Z").toISOString() : null, weeklySchedule: Object.fromEntries(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].map(day => [day, (document.getElementById("fplan-day-" + day)?.value || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean)]).filter(([, items]) => items.length)) };
  const {ok,data} = await api(form.id ? "PATCH" : "POST", form.id ? "/fitness-plans/coach/" + encodeURIComponent(form.id) : "/fitness-plans/coach", body);
  if (!ok) { toast(errMsg(data, t("fitness.savePlanFailed"))); return; }
  S._fitnessPlanForm = null; loadFitnessPlans(); toast(form.id ? t("fitness.planUpdated") : t("fitness.planSaved"));
}
async function updateFitnessEnrollment(id, status) {
  const {ok,data} = await api("PATCH", "/fitness-enrollments/coach/" + encodeURIComponent(id), {status});
  if (!ok) return toast(errMsg(data, t("fitness.savePlanFailed")));
  toast(t("fitness.enrollmentUpdated")); loadFitnessPlans();
}
async function deleteFitnessPlan(id) {
  if (!confirm(t("fitness.deleteConfirm"))) return;
  const {ok} = await api("DELETE", "/fitness-plans/coach/" + encodeURIComponent(id));
  if (ok) loadFitnessPlans();
}
function printFitnessPlan(id) {
  const p = (S._fitnessPlans || []).find(x => x.id === id);
  if (!p) return;
  const lang = LANG || "ar", rtl = lang === "ar";
  const title = p.kind === "WORKOUT" ? (rtl ? "خطة التمرين" : "Workout plan") : (rtl ? "الخطة الغذائية" : "Nutrition plan");
  const name = p.coachName || (S._profile && S._profile.fullName) || t("fitness.profile");
  const items = p.weeklySchedule && Object.keys(p.weeklySchedule).length ? fitnessWeekHtml(p.weeklySchedule) : "<ol>" + (p.details || []).map(x => "<li>" + esc(x) + "</li>").join("") + "</ol>";
  const w = window.open("", "_blank");
  if (!w) { toast(t("fitness.popupBlocked")); return; }
  w.document.write('<!doctype html><html lang="' + lang + '" dir="' + (rtl ? "rtl" : "ltr") + '"><meta charset="utf-8"><title>' + esc(p.title) + '</title><style>body{font:17px Arial;max-width:760px;margin:32px auto;padding:20px;color:#222}header{display:flex;align-items:center;gap:16px;border-bottom:2px solid #b32332;padding-bottom:16px}header img{width:72px;height:72px;border-radius:50%;object-fit:cover}h1{color:#a21f2d}li{padding:8px 0;white-space:pre-wrap}.muted{color:#666}@media print{button{display:none}}</style><button onclick="window.print()">' + esc(t("fitness.exportPdf")) + '</button><header>' + ((S._profile && S._profile.avatarUrl) ? '<img src="' + esc(S._profile.avatarUrl) + '">' : "") + '<b>' + esc(name) + '</b></header><h1>' + esc(title) + ': ' + esc(p.title) + '</h1><h3>' + esc(p.trainee.fullName) + '</h3>' + items + '<h2>' + esc(t("fitness.planNotes")) + '</h2><p>' + esc(p.notes || "") + '</p><footer>Dalilacom</footer></html>');
  w.document.close();
}
function openMyFitnessPlans() {
  S._myFitnessPlans = null; S._myFitnessEnrollments = [];
  go("myFitnessPlans");
  Promise.all([api("GET", "/fitness-plans/mine"), api("GET", "/fitness-enrollments/mine")]).then(([plans, enrollments]) => {
    S._myFitnessPlans = plans.ok ? plans.data.items || [] : [];
    S._myFitnessEnrollments = enrollments.ok ? enrollments.data.items || [] : [];
    S._fitnessRequestedOfferIds = Object.fromEntries((S._myFitnessEnrollments || []).filter(e => ["REQUESTED", "ACCEPTED"].includes(e.status)).map(e => [e.offerId || e.offer?.id, e.status]));
    render();
  });
}
function screenMyFitnessPlans() {
  if (!S._myFitnessPlans) return backRow() + spinner();
  const items = S._myFitnessPlans.map(p => `<div class="card" style="padding:14px;margin:10px 0"><b>${esc(p.title)}</b><div class="muted">${esc(p.coach.fitnessProfile?.displayName || p.coach.businessName)} · ${esc(p.kind === "WORKOUT" ? t("fitness.workout") : t("fitness.nutrition"))}</div>${p.startsAt ? `<div class="muted">📅 ${esc(t("fitness.planStarts", { date: new Date(p.startsAt).toLocaleDateString() }))}</div>` : ""}${p.endsAt ? `<div class="muted">⏳ ${esc(t("fitness.planEnds", { date: new Date(p.endsAt).toLocaleDateString() }))}</div>` : ""}${fitnessWeekHtml(p.weeklySchedule) || `<ol>${(p.details || []).map(x => `<li>${esc(x)}</li>`).join("")}</ol>`}<p>${esc(p.notes || "")}</p><button class="btn outline" onclick="addFitnessProgress('${esc(p.id)}')">${esc(t("fitness.logProgress"))}</button><input id="fp-weight-${esc(p.id)}" type="number" step="0.1" placeholder="${esc(t("fitness.weightKg"))}"><input id="fp-note-${esc(p.id)}" placeholder="${esc(t("fitness.progressNote"))}"><h4>${esc(t("fitness.progress"))}</h4>${(p.progress || []).map(x => `<div class="muted">${esc(x.weightKg == null ? "" : x.weightKg + " kg")} · ${esc(x.note || "")} · ${esc(new Date(x.completedAt).toLocaleDateString())}</div>`).join("")}</div>`).join("");
  const statusKey = { REQUESTED: "fitness.statusRequested", ACCEPTED: "fitness.statusAccepted", REJECTED: "fitness.statusRejected", CANCELLED: "fitness.statusCancelled", COMPLETED: "fitness.statusCompleted" };
  const enrollments = (S._myFitnessEnrollments || []).map(e => `<div class="card" style="padding:12px;margin:8px 0"><b>${esc(e.offer?.title || "")}</b><div>${esc(e.merchant?.fitnessProfile?.displayName || e.merchant?.businessName || "")}</div><div class="muted">${esc(t(statusKey[e.status] || "fitness.statusRequested"))}${e.endsAt ? " · " + esc(t("fitness.planEnds", { date: new Date(e.endsAt).toLocaleDateString() })) : ""}</div>${e.status === "REQUESTED" ? `<button class="link-btn" onclick="cancelFitnessEnrollment('${esc(e.id)}')">${esc(t("fitness.cancelRequest"))}</button>` : ""}${e.status === "ACCEPTED" ? `<p class="muted">${esc(t("fitness.paymentArranged"))}</p>` : ""}</div>`).join("");
  return backRow() + `<h1 class="screen-title">🏋️ ${esc(t("fitness.myPlans"))}</h1>${items || `<p class="empty">${esc(t("fitness.noPlans"))}</p>`}<h2>${esc(t("fitness.enrollmentsTitle"))}</h2>${enrollments || `<p class="empty">${esc(t("fitness.noEnrollments"))}</p>`}`;
}
async function cancelFitnessEnrollment(id) {
  const {ok,data} = await api("POST", "/fitness-enrollments/mine/" + encodeURIComponent(id) + "/cancel", {});
  if (!ok) return toast(errMsg(data, t("fitness.savePlanFailed")));
  openMyFitnessPlans();
}
async function addFitnessProgress(id) {
  const weight = document.getElementById("fp-weight-" + id)?.value;
  const note = document.getElementById("fp-note-" + id)?.value.trim();
  const {ok,data} = await api("POST", "/fitness-plans/" + encodeURIComponent(id) + "/progress", {weightKg: weight ? Number(weight) : null, note: note || null});
  if (!ok) { toast(errMsg(data, t("fitness.progressFailed"))); return; }
  openMyFitnessPlans();
}
async function uploadFitnessCertificate(file) {
  if (!file) return;
  const headers = {"Content-Type": file.type};
  if (S.token) headers.Authorization = "Bearer " + S.token;
  const r = await fetch("/fitness-profile/photos", {method:"POST", headers, body:file});
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(errMsg(data, t("fitness.certificateUploadFailed"))); return; }
  const ids = S._fitnessProfile.certificationPhotoIds || [];
  if (ids.length >= 12) { toast(t("fitness.certificateLimit")); return; }
  S._fitnessProfile.certificationPhotoIds = [...ids, data.id];
  await saveFitnessProfile();
}
async function removeFitnessCertificate(id) {
  S._fitnessProfile.certificationPhotoIds = (S._fitnessProfile.certificationPhotoIds || []).filter(x => x !== id);
  await saveFitnessProfile();
}
function renderFitnessOffers() {
  const offers = S._fitnessOffers || [];
  const cards = offers.length ? offers.map(o => '<div class="card" style="padding:12px;margin:8px 0"><b>' + esc(o.title) + '</b><div>' + esc(o.durationMonths) + ' ' + esc(t("fitness.months")) + ' · ' + esc((o.priceCents / 100).toLocaleString()) + ' ' + esc(o.currency) + '</div>' + (o.description ? '<p>' + esc(o.description) + '</p>' : '') + '<button class="link-btn" onclick="deleteFitnessOffer(\'' + esc(o.id) + '\')">' + esc(t("fitness.deletePlan")) + '</button></div>').join("") : '<p class="muted">' + esc(t("fitness.noOffersYet")) + '</p>';
  const form = S._fitnessOfferForm || {};
  const message = S._fitnessOfferMessage || "";
  return '<h2>' + esc(t("fitness.monthlyOffers")) + '</h2><p class="muted">' + esc(t("fitness.offerHelp")) + '</p>' + cards + '<div class="card" style="padding:14px"><div class="field"><label>' + esc(t("fitness.offerName")) + '</label><input id="fo-title" maxlength="100" value="' + esc(form.title || "") + '"></div><div class="field"><label>' + esc(t("fitness.offerDescription")) + '</label><textarea id="fo-description" rows="2">' + esc(form.description || "") + '</textarea></div><div style="display:flex;gap:8px"><div class="field" style="flex:1"><label>' + esc(t("fitness.offerMonths")) + '</label><input id="fo-months" type="number" min="1" max="24" value="' + esc(form.months || "1") + '"></div><div class="field" style="flex:1"><label>' + esc(t("fitness.offerPrice")) + '</label><input id="fo-price" type="number" min="0" step="0.01" value="' + esc(form.price || "") + '"></div></div><div class="field"><label>' + esc(t("fitness.offerCurrency")) + '</label><select id="fo-currency"><option ' + (form.currency === "USD" || !form.currency ? "selected" : "") + '>USD</option><option ' + (form.currency === "SYP" ? "selected" : "") + '>SYP</option><option ' + (form.currency === "EUR" ? "selected" : "") + '>EUR</option><option ' + (form.currency === "TRY" ? "selected" : "") + '>TRY</option></select></div><button id="fitness-offer-save" class="btn" onclick="saveFitnessOffer(this)" ' + (S._fitnessOfferSaving ? "disabled" : "") + '>' + esc(S._fitnessOfferSaving ? t("fitness.savingNow") : t("fitness.saveOffer")) + '</button><p class="' + (S._fitnessOfferMessageKind === "error" ? "error-banner" : S._fitnessOfferMessageKind === "success" ? "success-banner" : "muted") + '" role="status" aria-live="polite">' + esc(message) + '</p></div>';
}
async function saveFitnessOffer(button) {
  if (S._fitnessOfferSaving) return;
  const rawTitle = document.getElementById("fo-title")?.value.trim() || "";
  const rawDescription = document.getElementById("fo-description")?.value.trim() || "";
  const rawMonths = latinDigits(document.getElementById("fo-months")?.value || "1").trim();
  const rawPrice = latinDigits(document.getElementById("fo-price")?.value || "0").trim();
  const months = Number(rawMonths), price = Number(rawPrice);
  const currency = document.getElementById("fo-currency")?.value || "USD";
  S._fitnessOfferForm = { title: rawTitle, description: rawDescription, months: rawMonths, price: rawPrice, currency };
  const invalid = !rawTitle || rawTitle.length < 2 || !Number.isInteger(months) || months < 1 || months > 24 || !Number.isFinite(price) || price < 0 || price > 1000000;
  if (invalid) {
    S._fitnessOfferMessage = t("fitness.offerInvalid"); S._fitnessOfferMessageKind = "error"; render(); return;
  }
  const body = {title:rawTitle, description:rawDescription || null, durationMonths:months, priceCents:Math.round(price*100), currency};
  S._fitnessOfferSaving = true; S._fitnessOfferMessage = t("fitness.savingNow"); S._fitnessOfferMessageKind = "pending";
  if (button) { button.disabled = true; button.textContent = t("fitness.savingNow"); }
  try {
    const result = await api("POST", "/fitness-profile/offers", body);
    if (!result.ok) {
      S._fitnessOfferMessage = errMsg(result.data, t("fitness.offerSaveFailed")); S._fitnessOfferMessageKind = "error"; render(); return;
    }
    S._fitnessOffers = [result.data, ...(S._fitnessOffers || []).filter(o => o.id !== result.data.id)];
    S._fitnessOfferForm = null; S._fitnessOfferMessage = t("fitness.offerSaved"); S._fitnessOfferMessageKind = "success"; render();
  } catch (_) {
    S._fitnessOfferMessage = t("fitness.offerSaveUnknown"); S._fitnessOfferMessageKind = "error"; render();
  } finally {
    S._fitnessOfferSaving = false;
    const activeButton = document.getElementById("fitness-offer-save");
    if (activeButton) { activeButton.disabled = false; activeButton.textContent = t("fitness.saveOffer"); }
  }
}
async function deleteFitnessOffer(id) {
  if (!confirm(t("fitness.deleteConfirm"))) return;
  const {ok} = await api("DELETE", "/fitness-profile/offers/" + encodeURIComponent(id));
  if (ok) { S._fitnessOffers = (S._fitnessOffers || []).filter(x => x.id !== id); render(); }
}
