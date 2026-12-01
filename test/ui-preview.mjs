// Throwaway: open the built preview page (preview/index.html) in headless Chrome on a computer and a phone, check it renders with no errors.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-out")); fs.mkdirSync(OUT, { recursive: true });
const URL_ = "file://" + path.resolve(DIR, "..", "preview", "index.html"), CDP = 9344;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 300) + ")" : ""}`); };
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900", "--allow-file-access-from-files", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
if (!page) throw new Error("Chrome didn't start");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), events = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else events.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method} in 60s`)); }, 60000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
const errors = [];
events.push(m => {
  if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 400));
});
await cdp("Runtime.enable"); await cdp("Page.enable");
const ev = async (body) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const shot = async (name) => { const r = await cdp("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64")); };
const run = async (label, w, h, mobile) => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await cdp("Page.navigate", { url: URL_ }); await sleep(1500);
  const r = await ev(`const box=document.querySelector("#toolsScripts"), groups=[...box.querySelectorAll(".tools-group")].map(g=>g.textContent), sel=box.querySelector('select[data-k="who"]');
    const imgs=[...document.images].map(i=>i.naturalWidth>0);
    return { groups, cards: box.querySelectorAll(".script").length, opts: sel?sel.options.length:0, imgs, fit: document.documentElement.scrollWidth<=innerWidth+1, sw: document.documentElement.scrollWidth, iw: innerWidth };`);
  check(`${label}: the preview shows every group, the playbook included`, r.groups.length >= 7 && r.groups.some(g => /^✅ Verified price-cut playbook/u.test(g)) && r.cards > 30, JSON.stringify({ g: r.groups.length, cards: r.cards }));
  check(`${label}: Who to find has all 8 choices`, r.opts === 8, r.opts);
  check(`${label}: all 4 screenshots load`, r.imgs.length === 4 && r.imgs.every(Boolean), JSON.stringify(r.imgs));
  check(`${label}: nothing runs off the side of the screen`, r.fit, JSON.stringify({ sw: r.sw, iw: r.iw }));
  await shot(`preview-${label}-1-top`);
  await ev(`const f=document.querySelector("#toolsScripts .str-form"), s=f.querySelector('[data-k="who"]'), l=f.querySelector('[data-k="loc"]'); s.value="verified"; s.dispatchEvent(new Event("change",{bubbles:true})); l.value="Naples, FL"; l.dispatchEvent(new Event("input",{bubbles:true}));`);
  await sleep(200);
  const p = await ev(`return document.querySelector("#toolsScripts .script pre").textContent;`);
  check(`${label}: the form fills in the verified prompt`, /^Find 25 active residential listings in Naples, FL/.test(p) && /don't rely on Zillow alone/.test(p), p.slice(0, 100));
  await ev(`document.querySelector("#jumpPlaybook").click();`); await sleep(1200);
  const at = await ev(`const g=[...document.querySelectorAll("#toolsScripts .tools-group")].find(x=>/^✅/u.test(x.textContent)); return Math.round(g.getBoundingClientRect().top);`);
  check(`${label}: Go to the playbook jumps to it`, Math.abs(at) < 40, at);
  await shot(`preview-${label}-2-playbook`);
};
let crashed = null;
try { await run("computer", 1280, 900, false); await run("phone", 390, 844, true); check("no page errors in the preview", errors.length === 0, errors.join(" | ")); }
catch (e) { crashed = e; check("the preview run finished", false, e.stack || e.message); }
fs.writeFileSync(path.join(OUT, "report-preview.json"), JSON.stringify({ results, errors }, null, 2));
try { ws.close(); } catch {} chrome.kill();
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || crashed ? 1 : 0);
