// Throwaway: checks and screenshots of the high-ticket row on Reel Business Studio (Chrome headless over the DevTools protocol, no packages).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { INDUSTRIES, HIGH_TICKET } from "./lib/biz.js";
import { BIZ_EXAMPLES, bizExamplesPublic } from "./lib/biz-examples.js";

const OUT = path.resolve(process.env.UI_OUT || "shots-out"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18961, CDP = 9335, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 800) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 500) + ")" : ""}`); };
const HIGH = HIGH_TICKET, LOCAL = Object.keys(BIZ_EXAMPLES).filter(k => !HIGH.includes(k));
const bizPublic = { industries: Object.fromEntries(Object.entries(INDUSTRIES).map(([k, v]) => [k, v.name])), examples: bizExamplesPublic(), high: HIGH_TICKET };

const db = path.join(os.tmpdir(), `rbs-shots-${process.pid}.db`);
const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), "clips-"));
const srv = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: String(PORT), DB_PATH: db, CLIP_DIR: clipDir, META_PIXEL_ID: "off", GHL_WEBHOOK_URL: "", RESEND_API_KEY: "" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes(" on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); setTimeout(res, 8000); });

// ---------- every example file the row needs, straight from the site (all 4 shots, photo and clip) ----------
{
  await fetch(BASE + "/business"); // warms the cache
  const bad = [], sizes = [];
  for (const k of HIGH) for (let n = 0; n < 4; n++) for (const ext of ["jpg", "mp4"]) {
    let r, b; for (let t = 0; t < 6; t++) { r = await fetch(`${BASE}/api/biz/example/${k}/${n}.${ext}`); if (r.ok) { b = Buffer.from(await r.arrayBuffer()); break; } await sleep(3000); }
    const ct = r.headers.get("content-type") || "";
    if (!r.ok || !b || b.length < 15000 || !(ext === "jpg" ? /image\/jpeg/ : /video\/mp4/).test(ct)) bad.push(`${k}/${n}.${ext} ${r.status} ${ct} ${b ? b.length : 0}`);
    else sizes.push(`${k}/${n}.${ext}=${Math.round(b.length / 1024)}KB`);
  }
  check("Every high-ticket example photo and clip is served by the site (80 files)", !bad.length, bad.join(" | ") || sizes.slice(0, 6).join(" "));
}

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--hide-scrollbars", "--disable-features=Translate", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
if (!page) throw new Error("Chrome didn't start");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), handlers = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else handlers.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method}`)); }, 90000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });

let errs = [], net = [];
handlers.push(async m => {
  if (m.method === "Runtime.exceptionThrown") errs.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errs.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 300));
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/favicon/.test(m.params.entry.url || "")) errs.push("log: " + m.params.entry.text.slice(0, 200) + " " + (m.params.entry.url || "").slice(0, 120));
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400) net.push(`${m.params.response.status} ${m.params.response.url.slice(0, 140)}`);
  if (m.method === "Network.loadingFailed" && !m.params.canceled && !/ERR_ABORTED/.test(m.params.errorText)) net.push(`failed ${m.params.errorText} ${m.params.type}`);
  if (m.method === "Fetch.requestPaused") {
    const u = new URL(m.params.request.url);
    try {
      // the business studio is locked to signed-in business accounts; here we serve the same page the server gives them
      if (u.pathname === "/__bizstudio") { const h = await (await fetch(BASE + "/studio")).text(); return await cdp("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(h.replace("<title>Reel Listing Studio</title>", "<title>Reel Business Studio</title>").replace("<body>", `<body><script>window.RBS=${JSON.stringify(bizPublic).replace(/</g, "\\u003c")};</script>`)).toString("base64") }); }
      if (u.pathname === "/__main") { const pub = { industries: Object.fromEntries(LOCAL.map(k => [k, INDUSTRIES[k].name])), examples: Object.fromEntries(Object.entries(bizExamplesPublic()).filter(([k]) => LOCAL.includes(k))) };
        const h = MAIN.replace("/*__REF__*/null", "null").replace("/*__BIZ__*/null", JSON.stringify(pub).replace(/</g, "\\u003c"));
        return await cdp("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(h).toString("base64") }); }
      await cdp("Fetch.continueRequest", { requestId: m.params.requestId });
    } catch (e) { console.log("fetch intercept", e.message); }
  }
});
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable"); await cdp("Log.enable");
await cdp("Network.setBlockedURLs", { urls: ["*facebook.net*", "*facebook.com*"] });
await cdp("Fetch.enable", { patterns: [{ urlPattern: `${BASE}/__*`, requestStage: "Request" }] });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(function(){ var o=window.matchMedia.bind(window);
  window.matchMedia=function(q){ if(navigator.maxTouchPoints===0) q=String(q).replace(/\\s*and\\s*\\(hover:\\s*hover\\)/g,"").replace(/\\s*and\\s*\\(pointer:\\s*fine\\)/g,""); return o(q); }; })();` });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await ev(`return !!(${expr});`); } catch {} if (v) return true; if (Date.now() - t0 > ms) return false; await sleep(200); } };
const VP = { laptop: { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false }, desktop: { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } };
async function view(kind) { await cdp("Emulation.setDeviceMetricsOverride", VP[kind]); await cdp("Emulation.setTouchEmulationEnabled", { enabled: kind === "phone" }); }
async function open(url) { errs = []; net = []; await cdp("Page.navigate", { url }); await sleep(400); await waitFor(`document.readyState==="complete"`, 30000); await ev(`await document.fonts.ready; return 1;`); await sleep(1200); }
const save = (name, data) => fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(data, "base64"));
async function screen(name) { save(name, (await cdp("Page.captureScreenshot", { format: "jpeg", quality: 78 })).data); }
async function shotEl(name, sel, kind, maxH = 2600, from = null) {
  const r = await ev(`var el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; el.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,1200));
    var b=el.getBoundingClientRect(), f=${from ? `document.querySelector(${JSON.stringify(from)}).getBoundingClientRect().top+scrollY` : "null"}; return {y:(f===null?b.top+scrollY:f), bottom:b.bottom+scrollY};`);
  if (!r) return false;
  const h = Math.min(r.bottom - r.y, maxH);
  // the page's fixed film-grain overlay only covers the viewport, so a capture taller than the screen shows a seam
  // where it stops; for the capture, stretch it over the whole page (same grain, no seam)
  await ev(`var s=document.createElement("style"); s.id="__ss"; s.textContent="html{position:relative} body::after{position:absolute!important;top:0!important;left:0!important;right:0!important;bottom:auto!important;height:"+document.documentElement.scrollHeight+"px!important}"; document.head.appendChild(s); await new Promise(r=>setTimeout(r,150)); return 1;`);
  const img = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 78, captureBeyondViewport: true, clip: { x: 0, y: r.y, width: VP[kind].width, height: Math.max(40, h), scale: 1 } });
  await ev(`var s=document.getElementById("__ss"); if(s) s.remove(); return 1;`);
  save(name, img.data); return true;
}

const AUDIT = `
function P(c){ var m=String(c).match(/^rgba?\\(([^)]+)\\)$/); if(!m) return null; var p=m[1].split(/[\\s,\\/]+/).filter(Boolean).map(parseFloat); return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}; }
function lin(v){ v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }
function L(c){ return 0.2126*lin(c.r)+0.7152*lin(c.g)+0.0722*lin(c.b); }
function over(t,b){ var a=t.a; return {r:t.r*a+b.r*(1-a), g:t.g*a+b.g*(1-a), b:t.b*a+b.b*(1-a), a:1}; }
var root=document.querySelector(SCOPE)||document.body;
var medias=Array.from(document.querySelectorAll("img,video,canvas,iframe")).filter(function(m){var b=m.getBoundingClientRect(), s=getComputedStyle(m); return b.width>20&&b.height>20&&s.visibility!=="hidden"&&+s.opacity>0.05;}).map(function(m){return {el:m,b:m.getBoundingClientRect()};});
var out=[], seen=new Set(), w=document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
while(w.nextNode()){
  var t=w.currentNode; if(!t.nodeValue.trim()) continue; var el=t.parentElement; if(!el||seen.has(el)) continue; seen.add(el);
  if(el.closest("script,style,noscript,select,option,[hidden],template,dialog:not([open]),title,button:disabled")) continue;
  var cs=getComputedStyle(el); if(cs.display==="none"||cs.visibility==="hidden") continue;
  var r=document.createRange(); r.selectNodeContents(t); var rb=r.getBoundingClientRect(); if(rb.width<1||rb.height<1) continue;
  var fg=P(cs.color); if(!fg) continue; var op=1; for(var e=el;e;e=e.parentElement) op*=+getComputedStyle(e).opacity; fg.a*=op; if(fg.a<0.05) continue;
  var layers=[], solid=null, se=document.body;
  for(var e=el;e;e=e.parentElement){ var s=getComputedStyle(e); var bc=P(s.backgroundColor); if(bc&&bc.a>0){ if(bc.a>=0.99){ solid=bc; se=e; break; } layers.push(bc); } }
  if(!solid) solid={r:12,g:10,b:16,a:1};
  var bg=solid; for(var i=layers.length-1;i>=0;i--) bg=over(layers[i],bg);
  var onMedia=medias.some(function(m){ return se.contains(m.el) && !m.el.contains(el) && m.b.left<rb.right-2 && m.b.right>rb.left+2 && m.b.top<rb.bottom-2 && m.b.bottom>rb.top+2; });
  var col=over(fg,bg), c=(Math.max(L(col),L(bg))+0.05)/(Math.min(L(col),L(bg))+0.05), fs=parseFloat(cs.fontSize), fw=+cs.fontWeight||400;
  out.push({txt:t.nodeValue.trim().replace(/\\s+/g," ").slice(0,70), sel:el.tagName.toLowerCase()+(typeof el.className==="string"&&el.className.trim()?"."+el.className.trim().split(/\\s+/).join("."):""), fs:fs, fw:fw, c:+c.toFixed(2), large:fs>=24||(fs>=18.66&&fw>=700), onMedia:onMedia, aria:!!el.closest('[aria-hidden="true"]')});
}
return out;`;
async function audit(label, scope = "body") {
  const rows = await ev(`var SCOPE=${JSON.stringify(scope)};` + AUDIT);
  const fail = rows.filter(r => !r.onMedia && r.c < (r.large ? 3 : 4.5)), small = rows.filter(r => !r.aria && r.fs < 12);
  console.log(`--- readability ${label}: ${rows.length} lines; ${fail.length} below minimum, ${small.length} under 12px`);
  [...fail, ...small].slice(0, 30).forEach(r => console.log(`   ${r.c}:1 ${r.fs}px/${r.fw} ${r.sel} "${r.txt}"`));
  return { rows, fail, small };
}

const NAMES = HIGH.map(k => INDUSTRIES[k].name);
const MAIN = fs.existsSync("main-business.html") ? fs.readFileSync("main-business.html", "utf8") : "";
for (const kind of ["desktop", "laptop", "phone"]) {
  await view(kind);
  await open(BASE + "/business");
  // where the row sits: first thing after the hero and its marquee, above everything else
  const order = await ev(`var s=Array.from(document.querySelectorAll("body > header, body > section, body > div, body > main > section, body > footer")).filter(e=>e.getBoundingClientRect().height>0);
    return s.slice(0,6).map(e=>(e.id||e.className||e.tagName).toString().slice(0,30));`);
  const ht = await ev(`var h=document.getElementById("high-ticket"), a=Array.from(document.querySelectorAll("section")).filter(s=>s.getBoundingClientRect().height>0&&!s.closest("dialog"));
    var ix=a.indexOf(h), hero=document.querySelector(".hero");
    return {shown:!!h&&!h.hidden&&h.getBoundingClientRect().height>200, ix:ix, before:a.slice(0,ix).map(s=>s.id||s.className), next:(a[ix+1]||{}).id||"", cards:Array.from(document.querySelectorAll("#htReel .card .lbl")).map(l=>l.textContent),
      lines:Array.from(document.querySelectorAll("#htReel .card p")).map(p=>p.textContent), tags:Array.from(document.querySelectorAll("#htReel .card .tag")).map(t=>t.textContent),
      nav:!!document.getElementById("navHt") && !document.getElementById("navHt").hidden, heroBelow: hero? Math.round(h.getBoundingClientRect().top - hero.getBoundingClientRect().bottom) : null };`);
  check(`${kind}: the high-ticket row shows as the first section after the hero`, ht.shown && ht.before.every(b => /hero|marq/i.test(b)) && ht.next === "client", JSON.stringify({ order, before: ht.before, next: ht.next, gap: ht.heroBelow }));
  check(`${kind}: the row has its 10 categories in order, each with a walk-through line`, JSON.stringify(ht.cards) === JSON.stringify(NAMES) && ht.lines.length === 10 && ht.lines.every((l, i) => l === BIZ_EXAMPLES[HIGH[i]].tour), JSON.stringify(ht.lines));
  check(`${kind}: every card is tagged From 4 photos`, ht.tags.length === 10 && ht.tags.every(t => /^from 4 photos$/i.test(t)), JSON.stringify(ht.tags));
  // page-level checks
  const m = await ev(`return { over: document.documentElement.scrollWidth - innerWidth,
    wide: Array.from(document.querySelectorAll("body *")).filter(e=>{ var b=e.getBoundingClientRect(); if(!(b.width>0 && b.right>innerWidth+1) || e.closest("[hidden],dialog") || getComputedStyle(e).position==="fixed") return false;
      for(var p=e.parentElement;p&&p!==document.body;p=p.parentElement){ var s=getComputedStyle(p); if(s.overflowX!=="visible" && p.getBoundingClientRect().right<=innerWidth+1) return false; } return true; }).map(e=>(e.closest(".marq")?"marq ":"")+e.tagName+"."+String(e.className).slice(0,40)+" "+Math.round(e.getBoundingClientRect().right)),
    brokenImg: Array.from(document.images).filter(i=>i.complete && i.naturalWidth===0 && i.getAttribute("src") && !i.closest("[hidden]")).map(i=>i.src),
    bands: Array.from(document.querySelectorAll("#htReel .thumb")).map(t=>{ var l=t.querySelector(".lbl"), tb=t.getBoundingClientRect(), lb=l.getBoundingClientRect(), cs=getComputedStyle(l), lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.1, pad=parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)+parseFloat(cs.borderTopWidth); return {name:l.textContent, lines:Math.round((l.scrollHeight-pad)/lh), oneLine:Math.round((l.scrollHeight-pad)/lh)<=2, inside:lb.left>=tb.left-1&&lb.right<=tb.right+1&&l.scrollWidth<=l.clientWidth+1, w:Math.round(tb.width), h:Math.round(tb.height)}; }),
    tagFits: Array.from(document.querySelectorAll("#htReel .thumb .tag")).every(g=>{ var b=g.getBoundingClientRect(), t=g.parentElement.getBoundingClientRect(); return b.right<=t.right+1 && b.height<30; }),
    galleryCards: Array.from(document.querySelectorAll("#gallery .card .lbl")).map(l=>l.textContent) };`);
  const wideNew = m.wide.filter(w => !w.startsWith("marq "));
  check(`${kind}: nothing new sticks out sideways (the tilted marquee band already does on today's page)`, !wideNew.length, JSON.stringify({ over: m.over, new: wideNew.slice(0, 8), marquee: m.wide.length - wideNew.length }));
  if (MAIN) { const cur = { over: m.over, wide: m.wide }; await open(BASE + "/__main"); const mm = await ev(`return {over: document.documentElement.scrollWidth - innerWidth, body: getComputedStyle(document.body).overflowX + "/" + getComputedStyle(document.documentElement).overflowX};`);
    console.log(`INFO  ${kind}: sideways overflow today on main ${JSON.stringify(mm)}, with the row ${JSON.stringify(cur)}`); await open(BASE + "/business"); }
  check(`${kind}: no broken pictures`, !m.brokenImg.length, m.brokenImg.join(" "));
  check(`${kind}: each high-ticket title fits its band in 2 lines or fewer, and the corner tag fits`, m.bands.length === 10 && m.bands.every(b => b.oneLine && b.inside) && m.tagFits, JSON.stringify({ tagFits: m.tagFits, bad: m.bands.filter(b => !(b.oneLine && b.inside)), w: m.bands[0] && m.bands[0].w }));
  check(`${kind}: the examples gallery below still has the ${LOCAL.length} local businesses and none of the high-ticket ones`, m.galleryCards.length === LOCAL.length && !m.galleryCards.some(n => NAMES.includes(n)), JSON.stringify(m.galleryCards));
  // clips: load as they come into view, through the whole strip
  await ev(`document.getElementById("high-ticket").scrollIntoView({block:"start"}); window.__ht=new Set(); document.querySelectorAll("#htReel video").forEach(function(v,i){ var f=function(){ if(v.readyState>=2&&v.currentTime>0.2) window.__ht.add(i); }; v.addEventListener("timeupdate",f); }); return 1;`);
  await sleep(3500);
  const firstVis = await ev(`var r=document.getElementById("htReel").getBoundingClientRect(); return Array.from(document.querySelectorAll("#htReel .thumb")).map(function(t,i){ var b=t.getBoundingClientRect(); return b.left>=r.left-1&&b.right<=r.right+1?i:-1; }).filter(i=>i>=0);`);
  await waitFor(`${JSON.stringify(firstVis)}.every(function(i){ return window.__ht.has(i); })`, 25000);
  const vis0 = await ev(`return {vis:${JSON.stringify(firstVis)}, playing:Array.from(window.__ht)};`);
  check(`${kind}: the clips on screen in the row load and play`, vis0.vis.length >= 1 && vis0.vis.every(i => vis0.playing.includes(i)), JSON.stringify(vis0));
  await sleep(800);
  await shotEl(`${kind}-01-top-with-row`, "#high-ticket", kind, kind === "phone" ? 3200 : 2400, "body");
  await shotEl(`${kind}-02-row`, "#high-ticket", kind, kind === "phone" ? 2600 : 1600);
  // arrows (desktop and laptop) or a swipe (phone)
  if (kind !== "phone") {
    const a0 = await ev(`var p=document.getElementById("htPrev"), n=document.getElementById("htNext"); return {prev:p.disabled, next:n.disabled, shown:getComputedStyle(n).display!=="none"};`);
    let steps = 0, lefts = [];
    for (; steps < 8; steps++) { if (await ev(`return document.getElementById("htNext").disabled;`)) break; await ev(`document.getElementById("htNext").click(); return 1;`); await sleep(1300); lefts.push(await ev(`return Math.round(document.getElementById("htReel").scrollLeft);`)); }
    const a1 = await ev(`var p=document.getElementById("htPrev"), n=document.getElementById("htNext"), r=document.getElementById("htReel"); return {prev:p.disabled, next:n.disabled, atEnd: r.scrollLeft >= r.scrollWidth-r.clientWidth-3};`);
    check(`${kind}: the arrows page through the row (back starts off, more stops at the end)`, a0.shown && a0.prev && !a0.next && steps >= 1 && a1.atEnd && a1.next && !a1.prev && lefts.every((x, i) => i === 0 || x > lefts[i - 1]), JSON.stringify({ a0, a1, lefts }));
    await sleep(2500);
    await shotEl(`${kind}-03-row-end`, "#high-ticket", kind, 1600);
    await ev(`document.getElementById("htPrev").click(); return 1;`); await sleep(1200);
  } else {
    const a = await ev(`var n=document.getElementById("htNext"); return getComputedStyle(n.parentElement).display==="none" || getComputedStyle(n).display==="none";`);
    check(`phone: arrows are hidden, the row swipes`, a);
    await ev(`document.getElementById("htReel").scrollIntoView({block:"center", behavior:"instant"}); return 1;`); await sleep(800);
    const diag = [];
    for (let i = 1; i < 10; i++) { await ev(`var c=document.querySelectorAll("#htReel .card")[${i}], r=document.getElementById("htReel"); r.scrollTo({left:r.scrollLeft+c.getBoundingClientRect().left-r.getBoundingClientRect().left-20, behavior:"instant"}); return 1;`);
      const ok = await waitFor(`window.__ht.has(${i})`, 12000);
      diag.push(await ev(`var c=document.querySelectorAll("#htReel .card")[${i}], v=c.querySelector("video"), r=document.getElementById("htReel"), b=c.querySelector(".thumb").getBoundingClientRect();
        return {i:${i}, ok:${ok}, sl:Math.round(r.scrollLeft), left:Math.round(b.left), top:Math.round(b.top), src:!!v.getAttribute("src"), rs:v.readyState, ns:v.networkState, paused:v.paused, t:+v.currentTime.toFixed(2), err:v.error&&v.error.code, playing:document.querySelectorAll("#htReel video:not([src=''])").length};`)); }
    console.log("INFO  phone swipe: " + JSON.stringify(diag));
    await sleep(2000);
    await shotEl(`phone-03-row-swiped`, "#high-ticket", kind, 1600);
    await ev(`document.getElementById("htReel").scrollLeft=0; return 1;`);
  }
  await waitFor(`window.__ht.size>=10`, 30000);
  const all = await ev(`return Array.from(window.__ht).sort(function(a,b){return a-b;});`);
  check(`${kind}: all 10 high-ticket clips loaded and played as the row scrolled`, all.length === 10, JSON.stringify(all));
  { const a = await audit(`${kind} high-ticket row`, "#high-ticket"); check(`${kind}: the row's text is readable (contrast minimum, nothing under 12px)`, !a.fail.length && !a.small.length, a.fail.concat(a.small).slice(0, 6).map(r => r.c + ":1 " + r.fs + "px " + r.txt).join(" | ")); }
  { const a = await audit(`${kind} whole page`); check(`${kind}: the rest of the page is still readable`, !a.fail.length, a.fail.slice(0, 6).map(r => r.c + ":1 " + r.txt).join(" | ")); }
  // the player: a high-ticket story plays its 4 shots and ends on the dealer's card
  await ev(`var t=document.querySelector("#htReel .thumb"); t.scrollIntoView({block:"center"}); return 1;`); await sleep(500);
  const p0 = await ev(`document.querySelector("#htReel .thumb").click(); await new Promise(r=>setTimeout(r,2500)); var v=document.querySelector("#plPhone video.on")||document.querySelector("#plPhone video");
    return {open:document.getElementById("player").open, title:document.getElementById("plName").textContent, src:v&&v.getAttribute("src"), t:v&&v.currentTime, cap:(document.querySelector("#plPhone .cap span")||{}).textContent};`);
  check(`${kind}: tapping the first card plays the exotic-car walk-through`, p0.open && p0.title === NAMES[0] && /\/api\/biz\/example\/exotic\/0\.mp4/.test(p0.src || "") && p0.t > 0.3, JSON.stringify(p0));
  await sleep(1500); await screen(`${kind}-04-player-shot1`);
  const caps = new Set(); const t0 = Date.now();
  while (Date.now() - t0 < 40000) { const s = await ev(`return {cap:(document.querySelector("#plPhone .cap span")||{}).textContent, end:document.querySelector("#plPhone .end").classList.contains("on")};`); if (s.cap) caps.add(s.cap); if (s.end) break; await sleep(400); }
  await sleep(900);
  const endc = await ev(`var e=document.querySelector("#plPhone .end"); return {on:e.classList.contains("on"), text:e.innerText.replace(/\\s+/g," ")};`);
  const b = BIZ_EXAMPLES.exotic.biz;
  check(`${kind}: the story runs all 4 captions and ends on the sample dealer's card`, endc.on && [...caps].length >= 3 && endc.text.toLowerCase().includes(b.agent.toLowerCase()) && endc.text.includes(b.phone), JSON.stringify({ caps: [...caps], endc }));
  await screen(`${kind}-05-player-endcard`);
  const go = await ev(`document.getElementById("plGo").click(); await new Promise(r=>setTimeout(r,1200)); return {open:document.getElementById("player").open, ind:document.getElementById("fInd").value, y:Math.round(document.getElementById("request").getBoundingClientRect().top)};`);
  check(`${kind}: the player's button picks Exotic & Luxury Cars on the form`, !go.open && go.ind === "exotic", JSON.stringify(go));
  // the form's industry list
  const sel = await ev(`var s=document.getElementById("fInd"); return {groups:Array.from(s.querySelectorAll("optgroup")).map(g=>({label:g.label, n:g.children.length, names:Array.from(g.children).map(o=>o.textContent)})), last:s.options[s.options.length-1].value};`);
  check(`${kind}: the form lists Local business and High-ticket sales, then Something else`, sel.groups.length === 2 && sel.groups[0].label === "Local business" && sel.groups[1].label === "High-ticket sales" && JSON.stringify(sel.groups[1].names) === JSON.stringify(NAMES) && sel.last === "other", JSON.stringify(sel));
  await shotEl(`${kind}-06-form`, "#request", kind, 1800);
  // the CTA under the row takes them to the form
  const cta = await ev(`var a=document.querySelector("#high-ticket .ht-cta a"); if(!a) return null; a.click(); await new Promise(r=>setTimeout(r,1500)); return {href:a.getAttribute("href"), top:Math.round(document.getElementById("request").getBoundingClientRect().top), text:a.textContent};`);
  check(`${kind}: the row's button goes to the request form`, cta && cta.href === "#request" && Math.abs(cta.top) < 200, JSON.stringify(cta));
  if (kind === "desktop") {
    const nv = await ev(`history.replaceState(null,"",location.pathname); scrollTo({top:0,behavior:"instant"}); await new Promise(r=>setTimeout(r,600)); var a=document.getElementById("navHt"); var vis=a.getBoundingClientRect().width>0; a.click(); await new Promise(r=>setTimeout(r,2500)); return {vis:vis, hash:location.hash, y:Math.round(scrollY), top:Math.round(document.getElementById("high-ticket").getBoundingClientRect().top)};`);
    check("desktop: High-ticket in the top menu jumps to the row", nv.vis && Math.abs(nv.top) < 200, JSON.stringify(nv));
  }
  check(`${kind}: no script errors on /business`, !errs.length, errs.join(" | "));
  check(`${kind}: nothing failed to load on /business`, !net.length, net.join(" | "));
}

// ---------- partner link: same row ----------
{
  await view("desktop");
  await open(BASE + "/business/r/nobody");
  const n = await ev(`return document.querySelectorAll("#htReel .card").length;`);
  check("A partner's /business/r/ link shows the same row", n === 10, n);
}

// ---------- the business studio's industry picker, and loading a high-ticket example in it ----------
for (const kind of ["desktop", "phone"]) {
  await view(kind);
  await open(BASE + "/__bizstudio");
  await waitFor(`document.body.classList.contains("rbs") && document.querySelectorAll("#rbsInd option").length>5`, 20000);
  const s = await ev(`var s=document.getElementById("rbsInd"); return {rbs:document.body.classList.contains("rbs"), groups:Array.from(s.querySelectorAll("optgroup")).map(g=>({label:g.label, names:Array.from(g.children).map(o=>o.textContent)})), n:s.options.length};`);
  check(`Studio ${kind}: the industry picker has Local business and High-ticket sales`, s.rbs && s.groups.length === 2 && s.groups[1].label === "High-ticket sales" && JSON.stringify(s.groups[1].names) === JSON.stringify(NAMES) && s.groups[0].names.length === LOCAL.length, JSON.stringify(s));
  if (kind === "desktop") {
    const st = await ev(`var s=document.getElementById("rbsInd"); s.value="exotic"; s.dispatchEvent(new Event("change")); document.getElementById("rbsExample").scrollIntoView({block:"center"}); document.getElementById("rbsExample").click(); return 1;`);
    const ok = await waitFor(`/status ok/.test(document.getElementById("goStatus").className) || /status bad/.test(document.getElementById("goStatus").className)`, 120000);
    const r = await ev(`return {cls:document.getElementById("goStatus").className, text:document.getElementById("goStatus").textContent, ind:document.getElementById("rbsInd").value};`);
    check("Studio desktop: Load the example builds the exotic-car walk-through in the studio", ok && /ok/.test(r.cls) && r.ind === "exotic", JSON.stringify(r));
    await sleep(2500); await screen("studio-desktop-01-exotic-loaded");
    await ev(`document.getElementById("rbsInd").scrollIntoView({block:"center"}); return 1;`); await sleep(500); await screen("studio-desktop-02-picker");
  } else { await ev(`document.getElementById("rbsInd").scrollIntoView({block:"center"}); return 1;`); await sleep(500); await screen("studio-phone-02-picker"); }
  check(`Studio ${kind}: no script errors`, !errs.length, errs.join(" | "));
}

// ---------- frames from every clip, to look over for warping (start, middle, end of each) ----------
{
  await view("desktop"); await open(BASE + "/business");
  for (const k of HIGH) {
    const data = await ev(`var cv=document.createElement("canvas"); cv.width=3*4*150; cv.height=4*0+267; var cx=cv.getContext("2d"); cx.fillStyle="#000"; cx.fillRect(0,0,cv.width,cv.height);
      for(var n=0;n<4;n++){ var v=document.createElement("video"); v.muted=true; v.preload="auto"; v.src="/api/biz/example/${k}/"+n+".mp4";
        await new Promise(function(r){ v.onloadeddata=r; v.onerror=r; setTimeout(r,20000); });
        var d=v.duration||5; var ts=[0.05, d/2, d-0.1];
        for(var j=0;j<3;j++){ v.currentTime=ts[j]; await new Promise(function(r){ v.onseeked=r; setTimeout(r,8000); }); cx.drawImage(v,(n*3+j)*150,0,150,267); } }
      return cv.toDataURL("image/jpeg",0.85).split(",")[1];`);
    save(`frames-${k}`, data);
  }
}

fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, failed: results.filter(r => !r.ok).length }, null, 1));
console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
try { ws.close(); chrome.kill(); srv.kill(); } catch {}
process.exit(0);
