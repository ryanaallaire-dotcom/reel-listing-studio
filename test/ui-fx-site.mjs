// Throwaway browser check: the new hero and Effects section on desktop and phone.
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-fx-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18981, CDP = 9355, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = []; const check = (n, ok, d = "") => { results.push({ n, ok: !!ok, d: String(d).slice(0, 600) }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${String(d).slice(0, 300)}`); };
const save = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, results }, null, 2));
const db = path.join(os.tmpdir(), `rls-ui-fx-${process.pid}`, "reel.db"); fs.mkdirSync(path.dirname(db), { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db }, stdio: ["ignore", "pipe", "pipe"] });
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--window-size=1280,900", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), events = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else events.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const errors = [];
events.push(m => { if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await cdp("Runtime.enable"); await cdp("Page.enable");
await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: ["*connect.facebook.net*", "*fonts.googleapis.com*", "*fonts.gstatic.com*"] });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const go = async url => { const done = new Promise(r => { const f = m => { if (m.method === "Page.loadEventFired") { events.splice(events.indexOf(f), 1); r(); } }; events.push(f); }); await cdp("Page.navigate", { url }); await Promise.race([done, sleep(20000)]); await sleep(1500); };
const view = async name => { const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64")); };
const full = async (name, sel) => { const r = await ev(`const e=document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,2500)); const b=e.getBoundingClientRect(); return {x:b.left+scrollX,y:b.top+scrollY,w:b.width,h:b.height};`);
  const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 80, captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: Math.min(r.h, 4000), scale: 1 } }); fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64")); };
for (const mode of ["desktop", "phone"]) {
  if (mode === "desktop") await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  else { await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); }
  await go(BASE + "/");
  await sleep(2500);
  await view(`${mode}-1-top`);
  const hero = await ev(`const v=document.getElementById("filmed"); return {rs:v.readyState, t:v.currentTime, w:v.videoWidth, h:v.videoHeight, sw:document.documentElement.scrollWidth, iw:innerWidth, h1:document.querySelector("h1").textContent};`);
  check(`${mode}: hero reel loads and plays`, hero.rs >= 2 && hero.t > 0 && hero.w === 720, JSON.stringify(hero));
  check(`${mode}: nothing sticks out sideways`, hero.sw <= hero.iw, JSON.stringify(hero));
  const snd = await ev(`const b=document.getElementById("heroSnd"), v=document.getElementById("filmed"); b.click(); await new Promise(r=>setTimeout(r,300)); const a={muted:v.muted,label:b.textContent.trim()}; b.click(); await new Promise(r=>setTimeout(r,200)); a.after=v.muted; return a;`);
  check(`${mode}: hero sound button turns sound on and off`, snd.muted === false && snd.after === true && /Sound on/.test(snd.label), JSON.stringify(snd));
  await full(`${mode}-2-effects`, "#effects");
  await sleep(3000);
  const tiles = await ev(`await new Promise(r=>setTimeout(r,1500)); return [...document.querySelectorAll(".fx-clip video")].map(v=>({src:(v.getAttribute("src")||"").split("/").pop(), rs:v.readyState, w:v.videoWidth, paused:v.paused}));`);
  check(`${mode}: all six effect clips load`, tiles.length === 6 && tiles.every(t => t.src && t.rs >= 2 && t.w === 960), JSON.stringify(tiles));
  const ts = await ev(`const bs=[...document.querySelectorAll("[data-snd]")]; bs[0].scrollIntoView({block:"center"}); await new Promise(r=>setTimeout(r,600)); bs[0].click(); await new Promise(r=>setTimeout(r,300)); bs[1].click(); await new Promise(r=>setTimeout(r,300)); const vs=bs.map(b=>b.parentNode.querySelector("video").muted); return {count:bs.length, muted:vs, hero:document.getElementById("filmed").muted};`);
  check(`${mode}: tile sound plays one at a time`, ts.count === 6 && ts.muted.filter(m => !m).length === 1 && ts.muted[1] === false && ts.hero === true, JSON.stringify(ts));
  await ev(`document.querySelector(".vs").scrollIntoView({block:"center"}); await new Promise(r=>setTimeout(r,800)); return 1;`); await view(`${mode}-3-compare`);
}
check("No page errors", errors.length === 0, errors.join(" | "));
save(); ws.close(); chrome.kill(); srv.kill(); process.exit(0);
