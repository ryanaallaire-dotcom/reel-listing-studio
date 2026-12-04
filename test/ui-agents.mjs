// Browser check of the agents sales page (/agents): new package cards, staging + motion section, piece-by-piece pricing,
// the Full Launch caption, desktop and phone, plus a partner page whose partner changed their own package lines.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGES } from "../lib/packages.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-agents-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18970, CDP = 9344, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 800) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 400) + ")" : ""}`); };
const save = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, results }, null, 2));

const db = path.join(os.tmpdir(), `rls-ui-agents-${process.pid}.db`);
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
if (!page) throw new Error("Chrome didn't start");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), events = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else events.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method}`)); }, 60000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
const errors = [];
events.push(m => {
  if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 300));
});
// the partner page: same page, with a partner who wrote their own lines (served the way the server serves a partner link)
const ALAN = { name: "Alan Test", phone: "7155550100", email: "alan@test.invalid", code: "alantest", offer: null,
  packages: { reel: ["Up to 10 photos brought to life", "Vertical and widescreen", "1 revision", "24-hour delivery"],
    social: ["Up to 20 photos brought to life", "All 3 versions", "2 extra reels", "Add Testimonial video provided by you", "1 revision", "24-hour delivery"] } };
events.push(async m => {
  if (m.method !== "Fetch.requestPaused") return;
  try {
    const b = await cdp("Fetch.getResponseBody", { requestId: m.params.requestId });
    let html = b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body;
    html = html.replace("const REF=null;", "const REF=" + JSON.stringify(ALAN) + ";");
    await cdp("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(html).toString("base64") });
  } catch (e) { errors.push("intercept: " + e.message); cdp("Fetch.continueRequest", { requestId: m.params.requestId }).catch(() => {}); }
});
await cdp("Runtime.enable"); await cdp("Page.enable");
await cdp("Fetch.enable", { patterns: [{ urlPattern: "*agents?partner=1*", requestStage: "Response" }] });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const desktop = () => cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const phone = async () => { await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); };
const go = async url => { const done = new Promise(r => { const f = m => { if (m.method === "Page.loadEventFired") { events.splice(events.indexOf(f), 1); r(); } }; events.push(f); });
  await cdp("Page.navigate", { url }); await Promise.race([done, sleep(20000)]);
  await ev(`for(let y=0;y<document.body.scrollHeight;y+=600){ scrollTo(0,y); await new Promise(r=>setTimeout(r,60)); } scrollTo(0,0); await new Promise(r=>setTimeout(r,400)); return 1;`); };
const shot = async (name, sel) => {
  const r = await ev(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,300)); const b=e.getBoundingClientRect(); return {x:b.left+scrollX,y:b.top+scrollY,w:b.width,h:b.height};`);
  if (!r) { check(`Screenshot ${name}: element found`, false, sel); return; }
  const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 72, captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: Math.min(r.h, 3000), scale: 1 } });
  fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64"));
};
const cards = () => ev(`const o={}; document.querySelectorAll(".plan[data-pkg]").forEach(c=>{ o[c.dataset.pkg]=[...c.querySelectorAll("ul li")].map(li=>li.textContent.trim()); }); return o;`);
const std = Object.fromEntries(PACKAGES.rls.map(p => [p.id, p.items]));
const strip = s => s.replace(/<[^>]+>/g, "");

for (const view of ["desktop", "phone"]) {
  errors.length = 0;
  await (view === "desktop" ? desktop() : phone());
  await go(BASE + "/agents");
  const c = await cards();
  check(`${view}: package cards show the new lines`, Object.keys(std).every(k => JSON.stringify(c[k]) === JSON.stringify(std[k].map(strip))), JSON.stringify(c));
  const info = await ev(`const q=s=>document.querySelector(s);
    return { sw: document.documentElement.scrollWidth, iw: innerWidth,
      stagingImgs: [...document.querySelectorAll("#staging img")].map(i=>i.complete&&i.naturalWidth>0),
      moves: [...document.querySelectorAll("#staging .moves li")].map(l=>l.textContent.trim()),
      styles: [...document.querySelectorAll("#staging .styles li")].length,
      stageIncl: q("#stageIncl").textContent,
      rows: document.querySelectorAll("#piecesTbl tbody tr").length,
      usShown: getComputedStyle(q("#piecesTbl td.us")).display!=="none",
      quote: q("[data-quote]").textContent, ownNote: q("#piecesOwn").hidden,
      caption: q(".plan[data-pkg=launch] figcaption").textContent.trim(),
      faq: q("#faqChanges").textContent,
      tblOverflow: (()=>{ const t=q(".tbl-fit"); return t.scrollWidth - t.clientWidth; })(),
      wide: [...document.querySelectorAll("#staging *, .pieces *, #pricing *")].filter(e=>{ const b=e.getBoundingClientRect(); return b.width>0 && (b.right>innerWidth+1 || b.left< -1); }).map(e=>e.tagName+"."+e.className).slice(0,6) };`);
  check(`${view}: no sideways scroll on the page`, info.sw <= info.iw, `${info.sw} vs ${info.iw}`);
  check(`${view}: staging example photos load`, info.stagingImgs.length === 2 && info.stagingImgs.every(Boolean), JSON.stringify(info.stagingImgs));
  check(`${view}: motion list and 7 staging styles show`, info.moves.length === 6 && info.styles === 7, info.moves.join(" | "));
  check(`${view}: staging says what each package includes`, /Up to 3 rooms in the Social Pack and up to 5 in the Full Launch/.test(info.stageIncl), info.stageIncl);
  check(`${view}: piece-by-piece table has 6 rows and the Social Pack column`, info.rows === 6 && info.usShown && info.ownNote, `${info.rows} ${info.usShown} ${info.ownNote}`);
  check(`${view}: price cell points to the RLS agent`, info.quote === "One price, quoted by your RLS agent", info.quote);
  check(`${view}: price table fits without scrolling sideways`, info.tblOverflow <= 1, info.tblOverflow);
  check(`${view}: nothing in the new sections sticks out past the screen`, !info.wide.length, info.wide.join(", "));
  check(`${view}: Full Launch video caption is the new line`, info.caption === "Get more leads using Reel Listing Studio", info.caption);
  check(`${view}: FAQ says unlimited revisions`, /unlimited revisions/.test(info.faq), info.faq);
  check(`${view}: no page errors`, !errors.length, errors.join(" | "));
  await shot(`${view}-1-staging`, "#staging");
  await shot(`${view}-2-pieces`, ".pieces");
  await shot(`${view}-3-pricing`, "#pricing");
}

// partner page with their own lines
errors.length = 0;
await desktop();
await go(BASE + "/agents?partner=1");
const pc = await cards();
const pinfo = await ev(`const q=s=>document.querySelector(s); return { quote: q("[data-quote]").textContent, ownNote: q("#piecesOwn").hidden, usShown: getComputedStyle(q("#piecesTbl td.us")).display!=="none", stageIncl: q("#stageIncl").textContent, ask: q("[data-ask]").textContent, sw: document.documentElement.scrollWidth, iw: innerWidth };`);
check("partner: their own lines show on their cards, ours on the card they didn't change", JSON.stringify(pc.social) === JSON.stringify(ALAN.packages.social) && JSON.stringify(pc.launch) === JSON.stringify(std.launch.map(strip)), JSON.stringify(pc));
check("partner: price table hides the Social Pack column and points to their card", !pinfo.usShown && pinfo.ownNote === false, JSON.stringify(pinfo));
check("partner: staging line points to their pricing", /Pricing section below/.test(pinfo.stageIncl), pinfo.stageIncl);
check("partner: price spots name the partner", /Alan/.test(pinfo.ask) && /Alan/.test(pinfo.quote), `${pinfo.ask} / ${pinfo.quote}`);
check("partner: no sideways scroll, no page errors", pinfo.sw <= pinfo.iw && !errors.length, errors.join(" | "));
await shot("partner-2-pieces", ".pieces");
await shot("partner-3-pricing", "#pricing");
await phone();
await go(BASE + "/agents?partner=1");
await shot("partner-phone-2-pieces", ".pieces");

save();
console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
chrome.kill(); srv.kill(); ws.close();
process.exit(0);
