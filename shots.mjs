// Throwaway: readability sweep (contrast and size of every line of text) plus the usual checks of the agent page (Chrome headless over the DevTools protocol, no packages).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OUT = path.resolve(process.env.UI_OUT || "shots-out"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18960, CDP = 9334, BASE = `http://127.0.0.1:${PORT}`;
const BEFORE = fs.existsSync("before-agents.html") ? fs.readFileSync("before-agents.html", "utf8") : "";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], log = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 600) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 400) + ")" : ""}`); };

const db = path.join(os.tmpdir(), `rls-shots-${process.pid}.db`);
const srv = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: String(PORT), DB_PATH: db, META_PIXEL_ID: "off", GHL_WEBHOOK_URL: "", RESEND_API_KEY: "" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes(" on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); setTimeout(res, 8000); });

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--hide-scrollbars", "--disable-features=Translate", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
if (!page) throw new Error("Chrome didn't start");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), handlers = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else handlers.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method}`)); }, 60000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });

// a partner visitor, for the partner view: the server fills REF in; here we fill it in on the way to the browser
const PARTNER = { name: "Gary Smith", phone: "7155550100", email: "gary@example.com", code: "gary", offer: { type: "code", code: "GARY20", pct: 20 }, packages: { reel: ["Next-day delivery", "Up to 12 photos brought to life", "All 3 versions"] } };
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
      if (u.pathname === "/__before") return await cdp("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(BEFORE).toString("base64") });
      if (u.pathname === "/__partner") { const h = await (await fetch(BASE + "/agents")).text(); return await cdp("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(h.replace("const REF=null;", "const REF=" + JSON.stringify(PARTNER) + ";")).toString("base64") }); }
      await cdp("Fetch.continueRequest", { requestId: m.params.requestId });
    } catch (e) { console.log("fetch intercept", e.message); }
  }
});
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable"); await cdp("Log.enable");
await cdp("Network.setBlockedURLs", { urls: ["*facebook.net*", "*facebook.com*"] });
await cdp("Fetch.enable", { patterns: [{ urlPattern: `${BASE}/__*`, requestStage: "Request" }] });
// Headless Chrome reports no mouse (hover: none), so on the desktop view only (no touch) we let the mouse-only query through, the way a real laptop answers it.
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(function(){ var o=window.matchMedia.bind(window); window.__realMouse=o("(hover: hover) and (pointer: fine)").matches;
  window.matchMedia=function(q){ if(navigator.maxTouchPoints===0) q=String(q).replace(/\\s*and\\s*\\(hover:\\s*hover\\)/g,"").replace(/\\s*and\\s*\\(pointer:\\s*fine\\)/g,""); return o(q); }; })();` });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await ev(`return !!(${expr});`); } catch {} if (v) return true; if (Date.now() - t0 > ms) return false; await sleep(150); } };
const VP = { laptop: { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false }, desktop: { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } };
async function view(kind) { await cdp("Emulation.setDeviceMetricsOverride", VP[kind]); await cdp("Emulation.setTouchEmulationEnabled", { enabled: kind === "phone" }); }
async function open(url) { errs = []; net = []; await cdp("Page.navigate", { url }); await sleep(400); await waitFor(`document.readyState==="complete"`, 30000); await ev(`await document.fonts.ready; return 1;`); await sleep(1200); }
async function shotSection(name, sel, kind, maxH) {
  const r = await ev(`var el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; el.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,900));
    var b=el.getBoundingClientRect(); return {y:b.top+scrollY, h:b.height};`);
  if (!r) return false;
  const y = sel === ".hero" ? 0 : r.y, h = Math.min((sel === ".hero" ? r.y + r.h : r.h), maxH);
  if (sel === ".hero") { await ev(`scrollTo(0,0); return 1;`); await sleep(700); }
  const img = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 72, captureBeyondViewport: true, clip: { x: 0, y, width: VP[kind].width, height: Math.max(40, h), scale: 1 } });
  fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(img.data, "base64")); return true;
}
const SECTIONS = [["01-hero", ".hero"], ["02-proof", ".proof"], ["03-agents", "#agents"], ["04-before-after", "#before-after"], ["05-compare", "#before-after + section"], ["06-how", "#how"], ["07-gets", "#how + section"],
  ["08-examples", "#examples"], ["09-founder", ".founder"], ["10-pricing", "#pricing"], ["11-promise", "#pricing + section"], ["12-faq", "#bonus"], ["13-bonus", "#bonus"], ["14-request", "#request"], ["15-footer", "footer"]];
SECTIONS[11] = ["12-faq", "section:has(details)"];

async function pageChecks(label, kind) {
  const m = await ev(`return { over: document.documentElement.scrollWidth - innerWidth, w: innerWidth,
    wide: Array.from(document.querySelectorAll("body *")).filter(e=>{ var b=e.getBoundingClientRect(); return b.width>0 && b.right>innerWidth+1 && !e.closest(".marq,.namereel,.reel,.tbl,.qa,[hidden]") && getComputedStyle(e).position!=="fixed"; }).slice(0,6).map(e=>e.tagName+"."+e.className+" "+Math.round(e.getBoundingClientRect().right)),
    brokenImg: Array.from(document.images).filter(i=>i.complete && i.naturalWidth===0 && i.getAttribute("src") && !i.closest("[hidden]") && i.id!=="still").map(i=>i.src),
    fonts: document.fonts.check("900 20px Archivo") && document.fonts.check("italic 20px 'Instrument Serif'") && document.fonts.check("700 12px 'JetBrains Mono'"),
    vfLines: Array.from(document.querySelectorAll(".vf-top span,.vf-bot span")).filter(x=>x.getBoundingClientRect().height>0).map(x=>Math.round(x.getBoundingClientRect().height)),
    reelStart: Array.from(document.querySelectorAll(".reel")).map(r=>Math.round(r.firstElementChild.getBoundingClientRect().left - r.getBoundingClientRect().left + r.scrollLeft)),
    h: document.documentElement.scrollHeight };`);
  check(`${label}: no sideways scroll`, m.over <= 0 && !m.wide.length, JSON.stringify({ over: m.over, wide: m.wide }));
  check(`${label}: no broken pictures`, !m.brokenImg.length, m.brokenImg.join(" "));
  check(`${label}: the three fonts loaded`, m.fonts);
  check(`${label}: each film strip starts at its first clip, nothing cut off on the left`, m.reelStart.length && Math.min(...m.reelStart) >= 0, JSON.stringify(m.reelStart));
  check(`${label}: the viewfinder labels stay on one line each`, m.vfLines.length && Math.max(...m.vfLines) < 22, JSON.stringify(m.vfLines));
  return m;
}

const AUDIT = `
function P(c){ var m=String(c).match(/^rgba?\\(([^)]+)\\)$/); if(!m) return null; var p=m[1].split(/[\\s,\\/]+/).filter(Boolean).map(parseFloat); return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}; }
function lin(v){ v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }
function L(c){ return 0.2126*lin(c.r)+0.7152*lin(c.g)+0.0722*lin(c.b); }
function over(t,b){ var a=t.a; return {r:t.r*a+b.r*(1-a), g:t.g*a+b.g*(1-a), b:t.b*a+b.b*(1-a), a:1}; }
var medias=Array.from(document.querySelectorAll("img,video,canvas,iframe")).filter(function(m){var b=m.getBoundingClientRect(), s=getComputedStyle(m); return b.width>20&&b.height>20&&s.visibility!=="hidden"&&+s.opacity>0.05;}).map(function(m){return {el:m,b:m.getBoundingClientRect()};});
var out=[], seen=new Set(), w=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
function add(el, text, rb, cs, fgStr){
  var fg=P(fgStr); if(!fg){ out.push({txt:text, err:"color "+fgStr}); return; }
  var op=1; for(var e=el;e;e=e.parentElement) op*=+getComputedStyle(e).opacity; fg.a*=op;
  var layers=[], img=false, solid=null, se=document.body;
  for(var e=el;e;e=e.parentElement){ var s=getComputedStyle(e); if(s.backgroundImage!=="none") img=true; var bc=P(s.backgroundColor); if(bc&&bc.a>0){ if(bc.a>=0.99){ solid=bc; se=e; break; } layers.push(bc); } }
  if(!solid) solid={r:12,g:10,b:16,a:1};
  var bg=solid; for(var i=layers.length-1;i>=0;i--) bg=over(layers[i],bg);
  var onMedia=medias.some(function(m){ return se.contains(m.el) && !m.el.contains(el) && m.b.left<rb.right-2 && m.b.right>rb.left+2 && m.b.top<rb.bottom-2 && m.b.bottom>rb.top+2; });
  var col=over(fg,bg), c=(Math.max(L(col),L(bg))+0.05)/(Math.min(L(col),L(bg))+0.05);
  var fs=parseFloat(cs.fontSize), fw=+cs.fontWeight||400;
  out.push({txt:text, sel:el.tagName.toLowerCase()+(typeof el.className==="string"&&el.className.trim()?"."+el.className.trim().split(/\\s+/).join("."):"")+(el.id?"#"+el.id:"")+" in "+(el.closest("section,header,footer,.ribbon,.qa,.sticky,dialog")||{}).id+"/"+((el.closest("section,header,footer,.ribbon,.qa,.sticky,dialog")||{}).className||""),
    alpha:+fg.a.toFixed(2), logo:!!el.closest('.wm'), fs:fs, fw:fw, c:+c.toFixed(2), large:fs>=24||(fs>=18.66&&fw>=700), img:img, onMedia:onMedia, aria:!!el.closest('[aria-hidden="true"]'), fg:fgStr, bg:"rgb("+Math.round(bg.r)+","+Math.round(bg.g)+","+Math.round(bg.b)+")"});
}
while(w.nextNode()){
  var t=w.currentNode; if(!t.nodeValue.trim()) continue; var el=t.parentElement; if(!el||seen.has(el)) continue; seen.add(el);
  if(el.closest("script,style,noscript,select,option,[hidden],template,dialog:not([open]),title")) continue;
  var cs=getComputedStyle(el); if(cs.display==="none"||cs.visibility==="hidden") continue;
  var r=document.createRange(); r.selectNodeContents(t); var rb=r.getBoundingClientRect(); if(rb.width<1||rb.height<1) continue;
  if(rb.right<0||rb.left>innerWidth+400) continue;
  add(el, t.nodeValue.trim().replace(/\\s+/g," ").slice(0,70), rb, cs, cs.color);
}
document.querySelectorAll("input[placeholder],textarea[placeholder]").forEach(function(i){ var rb=i.getBoundingClientRect(); if(rb.width<1||i.closest("[hidden]")||i.value) return; add(i, "placeholder: "+i.placeholder.slice(0,60), rb, getComputedStyle(i), getComputedStyle(i,"::placeholder").color); });
return out;`;
const audits = {};
async function audit(label) {
  const rows = (await ev(AUDIT)).filter(r => r.err || r.alpha >= 0.05); // text faded out mid-animation isn't on screen
  audits[label] = rows;
  const fail = rows.filter(r => !r.err && !r.onMedia && r.c < (r.large ? 3 : 4.5));
  const soft = rows.filter(r => !r.err && !r.onMedia && !r.large && r.c >= 4.5 && r.c < 7);
  const small = rows.filter(r => !r.err && !r.aria && !r.logo && r.fs < 12);
  const media = rows.filter(r => r.onMedia);
  const bad = rows.filter(r => r.err);
  console.log(`\n--- readability ${label}: ${rows.length} lines of text; ${fail.length} below the contrast minimum, ${soft.length} soft (4.5-7), ${small.length} under 12px, ${media.length} over a picture or video, ${bad.length} unreadable colors`);
  const fmt = r => `   ${r.c}:1 ${r.fs}px/${r.fw} ${r.fg} on ${r.bg}${r.img ? " (gradient/image bg)" : ""}${r.aria ? " [decorative]" : ""}  ${r.sel}  "${r.txt}"`;
  for (const [n, list] of [["BELOW MINIMUM", fail], ["SOFT", soft], ["UNDER 12PX", small], ["OVER MEDIA", media], ["BAD COLOR", bad]]) { if (list.length) console.log(`  ${n}:`); list.slice(0, 60).forEach(r => console.log(r.err ? `   ${r.err} "${r.txt}"` : fmt(r))); }
  return { fail, soft, small, media };
}
async function cardChecks(label) {
  const k = await ev(`return { bands: Array.from(document.querySelectorAll(".thumb")).filter(t=>t.querySelector(".lbl")).map(t=>{ var l=t.querySelector(".lbl"), tb=t.getBoundingClientRect(), lb=l.getBoundingClientRect(); return {name:l.textContent, share:+(lb.height/tb.height).toFixed(3), gap:Math.round(tb.bottom-lb.bottom), bg:getComputedStyle(l).backgroundColor, oneLine:lb.height<tb.height*0.2}; }),
    caps: Array.from(document.querySelectorAll(".card figcaption")).map(f=>({fs:parseFloat(getComputedStyle(f).fontSize), color:getComputedStyle(f).color, hi:f.querySelector("b") && getComputedStyle(f.querySelector("b")).color})) };`);
  check(`${label}: every clip title sits on a solid band covering the bottom 12% or more of the clip`, k.bands.length === 5 && k.bands.every(b => b.share >= 0.12 && Math.abs(b.gap) <= 1 && /^rgb\(/.test(b.bg) && b.oneLine), JSON.stringify(k.bands));
  check(`${label}: the sentences under the clips are 15px, near-white, with the lead words in light purple`, k.caps.length === 5 && k.caps.every(c => c.fs >= 15 && c.color === "rgb(244, 240, 249)" && c.hi === "rgb(199, 168, 255)"), JSON.stringify(k.caps));
}

for (const kind of ["desktop", "phone"]) {
  await view(kind);
  // ---------- the new page ----------
  await open(BASE + "/");
  const m = await pageChecks(`New page ${kind}`, kind);
  await cardChecks(`New page ${kind}`);
  { const a = await audit(`new ${kind}`); check(`New page ${kind}: no text below the contrast minimum, none under 12px`, !a.fail.length && !a.small.length, a.fail.concat(a.small).slice(0,8).map(r=>r.c+':1 '+r.fs+'px '+r.txt).join(' | ')); }
  log.push({ kind, height: m.h });
  { await open(BASE + "/agents"); const a = await audit(`agents ${kind}`); check(`/agents ${kind}: same page, no text below the contrast minimum`, !a.fail.length, a.fail.slice(0,8).map(r=>r.c+':1 '+r.txt).join(' | ')); await open(BASE + "/"); }
  for (const [n, sel] of SECTIONS) await shotSection(`new-${kind}-${n}`, sel, kind, kind === "phone" ? 3400 : 2200);
  // interactions
  await ev(`scrollTo(0,0); return 1;`); await sleep(400);
  const tog = await ev(`document.getElementById("tPhoto").click(); await new Promise(r=>setTimeout(r,300));
    var a={still:!document.getElementById("still").hidden, rec:document.getElementById("recLabel").textContent, cls:document.getElementById("vfui").classList.contains("still"), dot:!!document.querySelector(".rec i")};
    document.getElementById("tFilm").click(); await new Promise(r=>setTimeout(r,500));
    a.back=document.getElementById("filmed").hidden===false && document.getElementById("recLabel").textContent==="REC"; a.playing=!document.getElementById("filmed").paused; return a;`);
  check(`New page ${kind}: Photo/Filmed flip works and keeps the REC dot`, tog.still && tog.rec === "STILL" && tog.cls && tog.dot && tog.back, JSON.stringify(tog));
  check(`New page ${kind}: hero walkthrough plays`, tog.playing, JSON.stringify(tog));
  const lay = await ev(`scrollTo(0,0); await new Promise(r=>setTimeout(r,300)); var tops=Array.from(document.querySelectorAll(".stats > div")).map(d=>Math.round(d.getBoundingClientRect().top));
    var t=document.querySelector(".toggle").getBoundingClientRect(), q=document.getElementById("qaOpen").getBoundingClientRect();
    return {tops:tops, toggleBottom:Math.round(t.bottom), vh:innerHeight, overlapsQuestions: !(t.right<q.left||t.left>q.right||t.bottom<q.top||t.top>q.bottom), realMouse:window.__realMouse};`);
  if (kind === "desktop") {
    check("New page desktop: the three hero numbers sit on one line", new Set(lay.tops).size === 1, JSON.stringify(lay));
    check("New page desktop: the Photo/Filmed switch shows on the first screen, clear of the question button", lay.toggleBottom <= lay.vh && !lay.overlapsQuestions, JSON.stringify(lay));
  }
  if (kind === "desktop") {
    await ev(`document.querySelector("#before-after").scrollIntoView(); return 1;`);
    const live = await waitFor(`document.querySelectorAll("#before-after .thumb.live").length>=3`, 20000);
    check("New page desktop: before/after clips loop as previews on screen", live, await ev(`return document.querySelectorAll(".thumb.live").length + " live, " + document.querySelectorAll("video.pv").length + " previews"`));
    await sleep(1500); await shotSection(`new-${kind}-04b-before-after-playing`, "#before-after", kind, 2200);
  } else {
    check("New page phone: no preview loops load on a phone", await ev(`return document.querySelectorAll("video.pv").length===0;`));
  }
  await ev(`document.querySelector("#before-after .thumb").scrollIntoView({block:"center"}); return 1;`); await sleep(400);
  const pl = await ev(`document.querySelector("#before-after .thumb").click(); await new Promise(r=>setTimeout(r,2500)); var v=document.getElementById("plVid");
    return {open:document.getElementById("player").open, src:v.getAttribute("src"), t:v.currentTime, paused:v.paused, title:document.getElementById("plName").textContent, previewsPaused:Array.from(document.querySelectorAll("video.pv")).every(x=>x.paused)};`);
  check(`New page ${kind}: tapping a clip opens the player and plays it`, pl.open && /ad-before-after\.mp4/.test(pl.src) && pl.t > 0.3 && pl.title === "Single-family", JSON.stringify(pl));
  if (kind === "desktop") check("New page desktop: previews pause while the player is open", pl.previewsPaused);
  { const img = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(OUT, `new-${kind}-16-player.jpg`), Buffer.from(img.data, "base64")); }
  const cl = await ev(`document.getElementById("plClose").click(); await new Promise(r=>setTimeout(r,400)); return {open:document.getElementById("player").open, src:document.getElementById("plVid").getAttribute("src")};`);
  check(`New page ${kind}: closing the player stops the clip`, !cl.open && !cl.src, JSON.stringify(cl));
  const mini = await ev(`var b=document.querySelector(".mini [data-play]"); b.scrollIntoView({block:"center"}); b.click(); await new Promise(r=>setTimeout(r,1500)); var o={open:document.getElementById("player").open, src:document.getElementById("plVid").getAttribute("src")}; document.getElementById("player").close(); return o;`);
  check(`New page ${kind}: the Full Launch commercial plays in the player`, mini.open && /ad-commercial\.mp4\?v=5/.test(mini.src), JSON.stringify(mini));
  const pick = await ev(`document.querySelector('[data-pick="Social Pack"]').click(); await new Promise(r=>setTimeout(r,900)); return document.getElementById("fPkg").value;`);
  check(`New page ${kind}: Choose Social Pack picks it on the form`, pick === "Social Pack", pick);
  if (kind === "phone") {
    await ev(`document.querySelector("#examples").scrollIntoView(); return 1;`); await sleep(600);
    check("New page phone: the sticky button shows after the hero", await ev(`return document.getElementById("sticky").classList.contains("on") && getComputedStyle(document.getElementById("sticky")).display!=="none" && document.body.classList.contains("sticky-on");`));
    { const img = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(OUT, `new-phone-17-scrolled-with-sticky.jpg`), Buffer.from(img.data, "base64")); }
  }
  const qa = await ev(`document.getElementById("qaOpen").click(); await new Promise(r=>setTimeout(r,600)); return {open:!document.getElementById("qa").hidden, chips:document.querySelectorAll("#qaChips button").length, hi:document.querySelectorAll("#qaLog .qa-m").length};`);
  check(`New page ${kind}: the question box opens with its chips`, qa.open && qa.chips >= 5 && qa.hi === 1, JSON.stringify(qa));
  { const img = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(OUT, `new-${kind}-18-questions.jpg`), Buffer.from(img.data, "base64")); }
  await ev(`document.getElementById("qaClose").click(); return 1;`);
  const fe = await ev(`var f=document.getElementById("reqForm"); f.scrollIntoView(); f.querySelector("button[type=submit]").click(); await new Promise(r=>setTimeout(r,300)); return {err:!document.getElementById("fErr").hidden, inv:document.querySelectorAll('[aria-invalid="true"]').length};`);
  check(`New page ${kind}: an empty form says what's missing`, fe.err && fe.inv === 4, JSON.stringify(fe));
  await shotSection(`new-${kind}-19-form-error`, "#request", kind, 2600);
  if (kind === "desktop") {
    const sent = await ev(`var s=function(id,v){ var e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event("input",{bubbles:true})); };
      s("fName","Test Agent"); s("fPhone","7155550199"); s("fEmail","test.agent@example.com"); s("fListing","123 Test St, Hudson, WI"); s("fNotes","Screenshot test, please ignore");
      document.querySelector("#reqForm button[type=submit]").click(); for(var i=0;i<40 && document.getElementById("fDone").hidden;i++) await new Promise(r=>setTimeout(r,200));
      return {done:!document.getElementById("fDone").hidden, text:document.getElementById("doneText").textContent};`);
    check("New page desktop: a filled form sends and shows the thank-you", sent.done, JSON.stringify(sent));
    await shotSection(`new-desktop-20-form-sent`, "#request", kind, 2200);
  }
  check(`New page ${kind}: no script errors`, !errs.length, errs.join(" | "));
  check(`New page ${kind}: nothing failed to load`, !net.length, net.join(" | "));

  // ---------- the partner view ----------
  await open(BASE + "/__partner");
  const pv = await ev(`return { ribbon:!document.getElementById("ribbon").hidden && document.getElementById("ribbonWho").textContent, offer:!document.getElementById("offerBox").hidden && document.getElementById("offerHead").textContent,
    code:document.getElementById("fCode").value, reel:Array.from(document.querySelectorAll('[data-pkg="reel"] li')).map(l=>l.textContent), ask:document.querySelector("[data-ask]").textContent, pcard:!document.getElementById("pcard").hidden };`);
  check(`Partner view ${kind}: ribbon, offer, code, their package lines and their name on pricing`, pv.ribbon === "Referred by Gary Smith." && /20% off/.test(pv.offer) && pv.code === "GARY20" && pv.reel[0] === "Next-day delivery" && pv.ask === "Contact Gary for pricing" && pv.pcard, JSON.stringify(pv));
  await pageChecks(`Partner view ${kind}`, kind);
  { const a = await audit(`partner ${kind}`); check(`Partner view ${kind}: no text below the contrast minimum`, !a.fail.length, a.fail.slice(0,8).map(r=>r.c+':1 '+r.txt).join(' | ')); }
  await shotSection(`partner-${kind}-01-hero`, ".hero", kind, 1400);
  await shotSection(`partner-${kind}-10-pricing`, "#pricing", kind, kind === "phone" ? 4200 : 2200);
  await shotSection(`partner-${kind}-14-request`, "#request", kind, 2600);
  check(`Partner view ${kind}: no script errors`, !errs.length, errs.join(" | "));


  // ---------- Reel Business Studio, same sweep ----------
  await open(BASE + "/business");
  { const a = await audit(`rbs ${kind}`); check(`RBS ${kind}: no text below the contrast minimum, none under 12px`, !a.fail.length && !a.small.length, a.fail.concat(a.small).slice(0,8).map(r=>r.c+':1 '+r.fs+'px '+r.txt).join(' | '));
    const n = await ev(`var l=Array.from(document.querySelectorAll("body > header, body > section, body > main > section, body > footer, body > div > section")); l.forEach((e,i)=>e.setAttribute("data-shot-i", i)); return l.length;`);
    for (let i = 0; i < n; i++) await shotSection(`rbs-${kind}-${String(i + 1).padStart(2, "0")}`, `[data-shot-i="${i}"]`, kind, kind === "phone" ? 3400 : 2200); }
  // ---------- before: what's live now, and the business site it should match ----------
  if (BEFORE) { await open(BASE + "/__before"); await audit(`live now ${kind}`); for (const [n, sel] of [["04-before-after", "#before-after"], ["05-compare", "#before-after + section"], ["06-how", "#how"], ["08-examples", "#examples"], ["13-bonus", "#bonus"], ["15-footer", "footer"]]) await shotSection(`before-${kind}-${n}`, sel, kind, kind === "phone" ? 3400 : 2200); }
}

// ---------- a smaller laptop (1024 wide) ----------
await view("laptop"); await open(BASE + "/");
await pageChecks("New page laptop 1024", "laptop");
await cardChecks("New page laptop 1024");
{ const a = await audit("new laptop"); check("New page laptop 1024: no text below the contrast minimum", !a.fail.length, a.fail.slice(0,8).map(r=>r.c+":1 "+r.txt).join(" | ")); }
await shotSection("new-laptop-04-before-after", "#before-after", "laptop", 2200);
check("New page laptop 1024: the three hero numbers sit on one line", await ev(`return new Set(Array.from(document.querySelectorAll(".stats > div")).map(d=>Math.round(d.getBoundingClientRect().top))).size===1;`));
await shotSection("new-laptop-01-hero", ".hero", "laptop", 1400);
await shotSection("new-laptop-10-pricing", "#pricing", "laptop", 2200);
check("New page laptop 1024: no script errors", !errs.length, errs.join(" | "));

fs.writeFileSync(path.join(OUT, "readability.json"), JSON.stringify(audits));
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, log, failed: results.filter(r => !r.ok).length }, null, 1));
console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
try { ws.close(); chrome.kill(); srv.kill(); } catch {}
process.exit(0);
