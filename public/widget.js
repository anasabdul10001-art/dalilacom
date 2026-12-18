/* DALILACOM chat window for a business's own website.
   Paste on the website:  <script src="https://dalilacom.com/widget.js" data-key="KEY" async></script>
   It talks only to /widget-api of the server this file came from, and only from the website the business named. */
(function () {
  "use strict";
  var script = document.currentScript || document.querySelector("script[data-key][src*='widget.js']");
  if (!script || window.__dlkWidget) return;
  var key = script.getAttribute("data-key");
  if (!key) return;
  window.__dlkWidget = true;
  var base = new URL(script.src, location.href).origin + "/widget-api/" + encodeURIComponent(key);

  var TEXT = {
    ar: { title: "تحدث معنا", placeholder: "اكتب رسالتك...", send: "إرسال", open: "فتح المحادثة", close: "إغلاق", wait: "وصلت رسالتك، وسنرد عليك قريبًا.", fail: "تعذّر الاتصال. حاول مرة أخرى.", note: "تُحفظ هذه المحادثة لدى صاحب الموقع." },
    en: { title: "Chat with us", placeholder: "Write your message...", send: "Send", open: "Open the chat", close: "Close", wait: "Your message arrived. We will answer soon.", fail: "Could not connect. Please try again.", note: "This conversation is kept by the owner of this website." },
    de: { title: "Schreiben Sie uns", placeholder: "Ihre Nachricht...", send: "Senden", open: "Chat öffnen", close: "Schließen", wait: "Ihre Nachricht ist angekommen. Wir antworten bald.", fail: "Keine Verbindung. Bitte versuchen Sie es erneut.", note: "Dieses Gespräch wird vom Betreiber dieser Website gespeichert." },
    ru: { title: "Напишите нам", placeholder: "Введите сообщение...", send: "Отправить", open: "Открыть чат", close: "Закрыть", wait: "Ваше сообщение получено. Мы скоро ответим.", fail: "Нет соединения. Попробуйте ещё раз.", note: "Эта переписка хранится у владельца сайта." },
    uk: { title: "Напишіть нам", placeholder: "Введіть повідомлення...", send: "Надіслати", open: "Відкрити чат", close: "Закрити", wait: "Ваше повідомлення отримано. Ми скоро відповімо.", fail: "Немає з'єднання. Спробуйте ще раз.", note: "Це листування зберігається у власника сайту." },
    tr: { title: "Bize yazın", placeholder: "Mesajınızı yazın...", send: "Gönder", open: "Sohbeti aç", close: "Kapat", wait: "Mesajınız ulaştı. Yakında yanıt vereceğiz.", fail: "Bağlantı kurulamadı. Lütfen tekrar deneyin.", note: "Bu sohbet, bu web sitesinin sahibi tarafından saklanır." },
    hi: { title: "हमसे बात करें", placeholder: "अपना संदेश लिखें...", send: "भेजें", open: "चैट खोलें", close: "बंद करें", wait: "आपका संदेश मिल गया। हम जल्द जवाब देंगे।", fail: "कनेक्ट नहीं हो सका। कृपया फिर कोशिश करें।", note: "यह बातचीत इस वेबसाइट के मालिक के पास सेव रहती है।" },
    ur: { title: "ہم سے بات کریں", placeholder: "اپنا پیغام لکھیں...", send: "بھیجیں", open: "چیٹ کھولیں", close: "بند کریں", wait: "آپ کا پیغام مل گیا۔ ہم جلد جواب دیں گے۔", fail: "رابطہ نہیں ہو سکا۔ دوبارہ کوشش کریں۔", note: "یہ گفتگو اس ویب سائٹ کے مالک کے پاس محفوظ رہتی ہے۔" },
    es: { title: "Chatea con nosotros", placeholder: "Escribe tu mensaje...", send: "Enviar", open: "Abrir el chat", close: "Cerrar", wait: "Recibimos tu mensaje. Te responderemos pronto.", fail: "No se pudo conectar. Inténtalo de nuevo.", note: "El dueño de este sitio web guarda esta conversación." },
    fr: { title: "Discutez avec nous", placeholder: "Écrivez votre message...", send: "Envoyer", open: "Ouvrir la discussion", close: "Fermer", wait: "Nous avons reçu votre message. Nous vous répondrons bientôt.", fail: "Connexion impossible. Réessayez.", note: "Le propriétaire de ce site conserve cette conversation." },
  };
  var lang = String(document.documentElement.lang || navigator.language || "en").slice(0, 2).toLowerCase();
  var T = TEXT[lang] || TEXT.en;
  var rtl = lang === "ar" || lang === "ur";

  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage may be blocked */ } } };
  var visitor = store.get("dlk_wc_v_" + key);
  if (!visitor) {
    var bytes = new Uint8Array(18);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    visitor = Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    store.set("dlk_wc_v_" + key, visitor);
  }

  var lastId = "0", seen = {}, open = false, unread = false, hadHistory = !!store.get("dlk_wc_h_" + key), config = null, pollTimer = null, waitNote = null;

  function api(path, options) {
    return fetch(base + path, options).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); });
  }

  /* ---- the window, inside a shadow root so the website's styles do not touch it ---- */
  var host = document.createElement("div");
  host.style.cssText = "position:fixed;bottom:16px;" + (rtl ? "left" : "right") + ":16px;z-index:2147483000;";
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<style>' +
    ':host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.bubble{width:56px;height:56px;border-radius:50%;border:0;background:#f26a21;color:#fff;font-size:26px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);position:relative}' +
    '.dot{position:absolute;top:2px;right:2px;width:14px;height:14px;border-radius:50%;background:#d32f2f;border:2px solid #fff;display:none}' +
    '.panel{display:none;flex-direction:column;width:340px;max-width:calc(100vw - 24px);height:480px;max-height:calc(100vh - 100px);background:#fff;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.28);overflow:hidden;margin-bottom:12px}' +
    '.head{background:#f26a21;color:#fff;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;font-weight:700}' +
    '.head button{background:none;border:0;color:#fff;font-size:20px;cursor:pointer}' +
    '.list{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:6px;background:#faf7f4}' +
    '.m{max-width:80%;padding:8px 12px;border-radius:14px;line-height:1.4;font-size:14px;white-space:pre-wrap;word-break:break-word}' +
    '.v{align-self:flex-end;background:#f26a21;color:#fff}.b{align-self:flex-start;background:#fff;color:#222;border:1px solid #e6dfd8}' +
    '.n{align-self:center;color:#777;font-size:12px;text-align:center}' +
    '.q{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}.q button{border:1px solid #f26a21;background:#fff;color:#f26a21;border-radius:14px;padding:5px 10px;cursor:pointer;font-size:13px}' +
    '.foot{border-top:1px solid #eee;padding:8px;display:flex;gap:6px;background:#fff}' +
    '.foot input{flex:1;border:1px solid #ddd;border-radius:10px;padding:9px 10px;font-size:14px;min-width:0}' +
    '.foot button{border:0;background:#f26a21;color:#fff;border-radius:10px;padding:0 14px;font-size:14px;cursor:pointer}' +
    '.fine{font-size:11px;color:#888;text-align:center;padding:0 8px 6px;background:#fff}' +
    '</style>' +
    '<div class="panel" part="panel"><div class="head"><span class="title"></span><button class="x" type="button"></button></div><div class="list" aria-live="polite"></div>' +
    '<form class="foot"><input class="in" maxlength="1000" autocomplete="off" /><button type="submit"></button></form><div class="fine"></div></div>' +
    '<button class="bubble" type="button">💬<span class="dot"></span></button>';
  var $ = function (sel) { return root.querySelector(sel); };
  var panel = $(".panel"), bubble = $(".bubble"), dot = $(".dot"), list = $(".list"), input = $(".in"), form = $(".foot");
  $(".x").textContent = "×";
  $(".x").setAttribute("aria-label", T.close);
  bubble.setAttribute("aria-label", T.open);
  input.placeholder = T.placeholder;
  form.querySelector("button").textContent = T.send;
  $(".fine").textContent = T.note;
  panel.setAttribute("dir", rtl ? "rtl" : "ltr");
  $(".title").textContent = T.title;

  function line(cls, text) { var d = document.createElement("div"); d.className = "m " + cls; d.textContent = text; list.appendChild(d); return d; }
  function scrollDown() { list.scrollTop = list.scrollHeight; }
  function clearQuick() { var old = list.querySelectorAll(".q"); for (var i = 0; i < old.length; i++) old[i].remove(); }

  function render(messages) {
    var fresh = false;
    messages.forEach(function (m) {
      if (seen[m.id]) return;
      seen[m.id] = true;
      if (BigInt(m.id) > BigInt(lastId)) lastId = m.id;
      clearQuick();
      line(m.from === "visitor" ? "v" : "b", m.text);
      if (m.from === "business") {
        fresh = true;
        if (waitNote) { waitNote.remove(); waitNote = null; }
        if (m.buttons && m.buttons.length) {
          var q = document.createElement("div");
          q.className = "q";
          m.buttons.forEach(function (label) { var b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = function () { send(label); }; q.appendChild(b); });
          list.appendChild(q);
        }
      }
    });
    if (messages.length) { hadHistory = true; store.set("dlk_wc_h_" + key, "1"); scrollDown(); }
    if (fresh && !open) { unread = true; dot.style.display = "block"; }
  }

  function poll() {
    clearTimeout(pollTimer);
    api("/messages?visitor=" + encodeURIComponent(visitor) + "&after=" + encodeURIComponent(lastId))
      .then(function (r) { render(r.messages || []); })
      .catch(function () { /* the next round tries again */ })
      .then(function () {
        // quick while the window is open; slow while it is closed (and only for someone who already talked)
        if (open) pollTimer = setTimeout(poll, 3000);
        else if (hadHistory) pollTimer = setTimeout(poll, 30000);
      });
  }

  function send(text) {
    text = String(text || "").trim();
    if (!text) return;
    input.value = "";
    api("/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor: visitor, text: text }) })
      .then(function () {
        poll();
        // an answer may take a moment (a person, or the AI): say the message arrived
        if (!waitNote) { waitNote = line("n", T.wait); scrollDown(); }
      })
      .catch(function () { line("n", T.fail); scrollDown(); });
  }

  function setOpen(on) {
    open = on;
    panel.style.display = on ? "flex" : "none";
    bubble.style.display = on ? "none" : "block";
    if (on) {
      unread = false; dot.style.display = "none";
      if (config && config.greeting && !hadHistory && !list.querySelector(".m")) { line("b g", config.greeting); }
      poll();
      setTimeout(function () { input.focus(); scrollDown(); }, 50);
    } else if (hadHistory) poll();
  }

  bubble.onclick = function () { setOpen(true); };
  $(".x").onclick = function () { setOpen(false); };
  form.onsubmit = function (e) { e.preventDefault(); send(input.value); };

  // nothing is shown unless the server accepts this website
  api("/config").then(function (c) {
    config = c;
    if (c.title) $(".title").textContent = c.title;
    document.body.appendChild(host);
    if (hadHistory) poll();
  }).catch(function () { /* not allowed on this website, or the chat is off: no window */ });
})();
