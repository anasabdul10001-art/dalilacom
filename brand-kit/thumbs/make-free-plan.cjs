// YouTube thumbnails that say "free plan" (the 3-free-months offer was withdrawn on 2026-12-04). Same design as make.cjs and work3/thumb-ru.html.
const fs = require("fs"), path = require("path");
const { launch, sleep } = require("../recorder/cdp.cjs");
const KIT = path.resolve(__dirname, "..").split(path.sep).join("/");
const REPO = path.resolve(__dirname, "../..").split(path.sep).join("/");
const base = fs.readFileSync(path.join(__dirname, "thumb-hr.html"), "utf8");
const swap = (s, a, b) => { if (!s.includes(a)) throw new Error("not found: " + a); return s.replace(a, b); };
const hr = swap(swap(base, "3 أشهر مجاناً", "باقة مجانية"), "font-size:200px;line-height:1.0;", "font-size:200px;line-height:1.07;");
let acc = swap(hr, "<h1>الموارد البشرية</h1>", "<h1>برنامج المحاسبة</h1>");
acc = swap(acc, "الحضور والإجازات والرواتب", "الفواتير والمخزون والتقارير");
acc = swap(acc, "src/hr-245.png", "src/acc-300.png");
let ru = fs.readFileSync(path.join(__dirname, "../editor/work3/thumb-ru.html"), "utf8");
ru = swap(ru, `${KIT}/logo/logo-en-horizontal-color.png`, `${REPO}/public/brand/logo-en-horizontal-color.png`);
ru = swap(ru, ">БЕСПЛАТНО<", ">ПОЛНЫЙ ОБЗОР<");
ru = swap(ru, ">на 3 месяца<", ">Бесплатный тариф<");
ru = swap(ru, 'src="ru-crop.png"', `src="file:///${KIT}/editor/work3/ru-crop.png"`);
ru = swap(ru, "font-size:190px", "font-size:142px").replace("top:385px", "top:400px").replace("font-size:100px;padding:20px 70px 30px", "font-size:76px;padding:18px 54px 28px").replace("left:1000px;top:690px;width:830px", "left:1010px;top:610px;width:850px");
(async () => {
  let n = 0;
  for (const [id, html] of [["accounting", acc], ["hr", hr], ["accounting-ru", ru]]) {
    const f = path.join(__dirname, `free-plan-${id}.html`); fs.writeFileSync(f, html, "utf8");
    const b = await launch({ port: 9491 + n++ });
    try {
      await b.send("Page.navigate", { url: "file:///" + f.split(path.sep).join("/") }); await sleep(2500);
      await b.ev("document.fonts.ready.then(()=>1)"); await sleep(400);
      const r = await b.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 } });
      fs.writeFileSync(path.join(__dirname, `../social/thumbnail-free-plan-${id}-1920x1080.png`), Buffer.from(r.data, "base64")); console.log("ok", id);
    } finally { await b.close(); }
  }
  process.exit(0);
})();
