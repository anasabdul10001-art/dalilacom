/*
 * The safety net for the page's language.
 * Any text on screen written in another language than the reader's (a word nobody translated, a plan or a notice the admin
 * typed in Arabic only) is sent to the server, translated once by the AI, kept there for everybody and here in the browser,
 * and swapped in place. Names of shops and people stay as they are, and so does anything inside [translate="no"] or a field.
 * What people keep privately (a patient's file, the accounts, the employees, the customers' messages) never leaves for the AI.
 */
(function () {
  const ARABIC = /[؀-ۿ]/g;
  const LATIN = /[A-Za-zÀ-ɏ]/g;
  const SKIP = 'script,style,textarea,input,select,code,pre,[translate="no"],[contenteditable="true"],.leaflet-container,.avatar';
  const NAME_KEYS = /^(businessName|fullName|displayName|firstName|lastName|ownerName|customerName|merchantName|sellerName|storeName|shopName|userName|accountName|payerName|authorName|senderName|employeeName|contactName)$/;
  const names = new Set(); // names seen in the server's answers: never translated
  const PRIVATE = /^\/(doctor-care|appointments|fitness-plans|fitness-enrollments|hr|accounting|business-staff|invoices|orders|addresses|wallet|responder(?!\/(plans|channels)))(\/|\?|$)/;
  const privateTexts = new Set(); // everything written in those answers
  const isPrivate = (text) => { for (const own of privateTexts) if (text.includes(own)) return true; return false; };
  const lang = () => (typeof LANG === "string" ? LANG : "ar");
  let cache = {}, cacheLang = null, queue = new Set(), timer = null, busy = false;
  const tried = new Set(); // asked once in this visit and the server had nothing (yet): not asked again until the next visit

  function load() {
    if (cacheLang === lang()) return;
    cacheLang = lang();
    tried.clear();
    // kept for a day, so a correction made by the admin reaches everybody the next day
    try { const saved = JSON.parse(localStorage.getItem("dlk_tr_" + cacheLang) || "{}"); cache = saved.t && Date.now() - saved.t < 864e5 ? saved.m || {} : {}; } catch { cache = {}; }
  }
  function save() {
    try {
      const keys = Object.keys(cache);
      if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach((k) => delete cache[k]);
      const old = (() => { try { return JSON.parse(localStorage.getItem("dlk_tr_" + cacheLang) || "{}"); } catch { return {}; } })();
      localStorage.setItem("dlk_tr_" + cacheLang, JSON.stringify({ t: old.t && Date.now() - old.t < 864e5 ? old.t : Date.now(), m: cache }));
    } catch { /* storage full: the server keeps them anyway */ }
  }

  /** Same rule as the server: Arabic script on a non-Arabic page, or Latin words on the Arabic page. */
  function wrongLanguage(text) {
    if (text.length < 3 || text.length > 400 || names.has(text)) return false;
    const ar = (text.match(ARABIC) || []).length, latin = (text.match(LATIN) || []).length;
    if (ar + latin < 3) return false;
    if (lang() === "ar") return latin >= 4 && ar / (ar + latin) < 0.3 && /[a-z]{3}/i.test(text) && !/^[\w.+-]+@[\w.-]+$/.test(text) && !/^https?:/i.test(text);
    return ar / (ar + latin) >= 0.3;
  }

  function notePrivate(value, depth) {
    if (typeof value === "string") { for (const line of value.split("\n")) { const text = line.trim(); if (text.length >= 3 && /[؀-ۿA-Za-z]{2}/.test(text)) privateTexts.add(text); } return; }
    if (value && typeof value === "object" && depth < 8) for (const k in value) notePrivate(value[k], depth + 1);
  }

  /** Called with every answer from the server: remembers the names in it, and what is private. */
  window.autoTranslateNoteNames = function (data, depth, path) {
    if (path && PRIVATE.test(path)) notePrivate(data, 0);
    if (!data || typeof data !== "object" || (depth || 0) > 6) return;
    if (Array.isArray(data)) { for (let i = 0; i < data.length && i < 500; i++) window.autoTranslateNoteNames(data[i], (depth || 0) + 1); return; }
    for (const k in data) {
      const v = data[k];
      if (typeof v === "string") { if (NAME_KEYS.test(k) && v.trim()) names.add(v.trim()); }
      else if (v && typeof v === "object") window.autoTranslateNoteNames(v, (depth || 0) + 1);
    }
  };

  function sweep(root) {
    load();
    const w = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement;
      if (!p || p.closest(SKIP)) continue;
      const raw = n.nodeValue, text = raw.trim();
      if (!text || tried.has(text) || !wrongLanguage(text)) continue;
      const hit = cache[text];
      if (hit) n.nodeValue = raw.replace(text, hit);
      else if (isPrivate(text)) tried.add(text);
      else queue.add(text);
    }
    document.querySelectorAll("[placeholder]").forEach((el) => {
      const text = (el.getAttribute("placeholder") || "").trim();
      if (!text || tried.has(text) || !wrongLanguage(text) || el.closest('[translate="no"]')) return;
      if (cache[text]) el.setAttribute("placeholder", cache[text]); else queue.add(text);
    });
    if (queue.size && !busy) ask();
  }

  async function ask() {
    busy = true;
    const want = lang();
    const texts = [...queue].slice(0, 60);
    texts.forEach((t) => queue.delete(t));
    try {
      const res = await fetch("/i18n/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: want, texts }) });
      const data = res.ok ? await res.json() : null;
      if (data && data.translations && want === lang()) {
        let any = false;
        for (const [k, v] of Object.entries(data.translations)) if (v && v !== k) { cache[k] = v; any = true; }
        texts.forEach((t) => { if (!cache[t]) tried.add(t); });
        if (any) { save(); sweep(); }
      }
    } catch { texts.forEach((t) => tried.add(t)); /* offline: the page stays as it is */ }
    busy = false;
    if (queue.size) setTimeout(ask, 1500);
  }

  function later() { clearTimeout(timer); timer = setTimeout(() => sweep(), 250); }
  function start() {
    sweep();
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
