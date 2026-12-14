// Throwaway browser check of the partner package editor (Agency tools > Your details > Your packages) on the live code.
// Runs the real server, signs in as the owner and then as a new partner, opens Your details on a computer and a phone,
// edits and saves a check-mark line, and checks the partner's sales page shows it. Saves screenshots and report.json to UI_OUT.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18961, CDP = 9345, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 300) + ")" : ""}`); };

const db = path.join(os.tmpdir(), `rls-ui-${process.pid}.db`);
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db, ADMIN_EMAILS: "owner@test.com" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-features=Translate", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
  if (m.method === "Page.javascriptDialogOpening") { errors.push("unexpected page dialog: " + m.params.type + " " + m.params.message.slice(0, 120)); cdp("Page.handleJavaScriptDialog", { accept: false }).catch(() => {}); }
});
await cdp("Runtime.enable"); await cdp("Page.enable");
const ev = async (body) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expr, label, ms = 30000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await ev(`return !!(${expr});`); } catch {} if (v) return true;
  if (Date.now() - t0 > ms) { check("waited for " + label, false, "timed out"); throw new Error("timed out: " + label); } await sleep(150); } };
const shot = async (name) => { const r = await cdp("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64")); };

const openDetails = async (label, w, h, mobile) => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR&&!document.querySelector("#toolsPill").hidden`, `${label}: the Studio to load signed in, with Agency tools`);
  await sleep(500);
  await ev(`document.querySelector("#toolsPill").click();`);
  await waitFor(`document.querySelector("#toolsDlg").open`, `${label}: Agency tools to open`);
  await ev(`document.querySelector('#toolsSeg button[data-v="me"]').click();`);
  await waitFor(`!document.querySelector("#toolsMe").hidden`, `${label}: Your details to show`);
  await sleep(300);
  return ev(`const b=document.querySelector("#pkBox"), vis=el=>!!el&&!el.hidden&&el.getClientRects().length>0;
    const tabs=[...document.querySelectorAll("#toolsSeg button")].map(x=>x.textContent);
    const cards=[...document.querySelectorAll("#pkEdit .pk-card")].map(c=>({ name:c.querySelector("b").textContent, lines:[...c.querySelectorAll("input")].map(i=>i.value) }));
    const me=(window.__LR&&0)||null;
    return { tabs, boxShown: vis(b), rbsTab: vis(document.querySelector('#pkSeg button[data-v="rbs"]')), cards, prices: vis(document.querySelector("#tmP1")) };`);
};
const showBox = async () => { await ev(`const b=document.querySelector("#pkBox"); (b.hidden?document.querySelector("#tmP1"):b).scrollIntoView({block:"start"});`); await sleep(300); };

let crashed = null;
try {
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR`, "the Studio to load");
  const st = await ev(`const r=await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"owner@test.com",password:"correct-horse-1",terms:true})}); return r.status;`);
  check("signed in as the owner", st === 200 || st === 201, st);

  // 1. the owner's own account (not a partner)
  const o = await openDetails("owner-computer", 1280, 900, false);
  check("owner: Your details opens, with the price boxes", o.prices, JSON.stringify(o.tabs));
  check("owner: the package editor shows on the owner's account (report only)", true, JSON.stringify({ boxShown: o.boxShown, cards: o.cards.length }));
  await showBox(); await shot("owner-computer-your-details");
  await ev(`document.querySelector("#toolsDlg").close();`);

  // 2. a new partner, with Reel Business Studio turned on
  const mk = await ev(`const r=await fetch("/api/account/admin/partners",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tier:"agency",videos:25,partners:[{name:"Jordan Lee",email:"jordan.partner@test.com",phone:"(555) 010-0142"}]})}); const j=await r.json();
    const b=await fetch("/api/account/admin/biz",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"jordan.partner@test.com",on:true})});
    return { s:r.status, link:(j.results&&j.results[0]&&j.results[0].link)||"", biz:b.status };`);
  const tok = (mk.link.split("setup=")[1] || "");
  check("owner creates a partner with Reel Business Studio on", mk.s === 200 && tok.length > 20 && mk.biz === 200, JSON.stringify(mk).slice(0, 200));
  const su = await ev(`const r=await fetch("/api/account/setup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:${JSON.stringify(tok)},password:"jordan-secret-99"})}); const me=await (await fetch("/api/me")).json(); return { s:r.status, partner:!!(me.user&&me.user.partner), ref:me.user&&me.user.refCode, biz:me.user&&me.user.biz };`);
  check("signed in as the partner", su.s === 200 && su.partner && su.biz, JSON.stringify(su));

  for (const [label, w, h, mobile] of [["partner-computer", 1280, 900, false], ["partner-phone", 390, 844, true]]) {
    const p = await openDetails(label, w, h, mobile);
    check(`${label}: Your packages shows under the prices, with a tab for each studio`, p.boxShown && p.rbsTab && p.cards.length === 3 && p.cards.every(c => c.lines.length >= 3), JSON.stringify({ boxShown: p.boxShown, rbs: p.rbsTab, cards: p.cards.map(c => c.name + ":" + c.lines.length) }));
    const fit = await ev(`const d=document.querySelector("#toolsDlg"); return { page: document.documentElement.scrollWidth<=innerWidth+1, dlg: d.scrollWidth<=d.clientWidth+1, sw: d.scrollWidth, cw: d.clientWidth };`);
    check(`${label}: nothing runs off the side of the dialog`, fit.dlg, JSON.stringify(fit));
    await showBox(); await shot(`${label}-1-rls-packages`);
    await ev(`document.querySelector('#pkSeg button[data-v="rbs"]').click();`); await sleep(250);
    const rb = await ev(`return [...document.querySelectorAll("#pkEdit .pk-card")].map(c=>c.querySelector("b").textContent+":"+c.querySelectorAll("input").length);`);
    check(`${label}: the Reel Business Studio tab shows its 4 packages`, rb.length === 4, rb.join(" | "));
    await showBox(); await shot(`${label}-2-rbs-packages`);
    await ev(`document.querySelector('#pkSeg button[data-v="rls"]').click();`); await sleep(250);
    if (!mobile) {
      const line = "Test line from the package check";
      await ev(`const i=document.querySelector('#pkEdit .pk-card[data-pkg="reel"] input'); i.value=${JSON.stringify(line)}; i.dispatchEvent(new Event("input",{bubbles:true})); document.querySelector("#pkSave").click();`);
      await waitFor(`/Saved/.test(document.querySelector("#pkStatus").textContent)`, `${label}: the save to finish`);
      const said = await ev(`return document.querySelector("#pkStatus").textContent;`);
      check(`${label}: changing a check-mark line and saving works`, /Saved/.test(said), said);
      await showBox(); await shot(`${label}-3-saved`);
      await ev(`document.querySelector("#toolsDlg").close();`);
      await cdp("Page.navigate", { url: BASE + "/" + su.ref }); await sleep(1500);
      await waitFor(`document.readyState==="complete"&&document.querySelector('.plan[data-pkg="reel"]')`, "the partner's sales page");
      const on = await ev(`const c=document.querySelector('.plan[data-pkg="reel"]'); c.scrollIntoView({block:"start"}); return c.textContent;`);
      check(`${label}: the partner's sales page shows the saved line`, on.includes(line), on.slice(0, 200));
      await sleep(300); await shot(`${label}-4-sales-page`);
      await ev(`await fetch("/api/partner/packages",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({brand:"rls",reset:true})});`);
    } else await ev(`document.querySelector("#toolsDlg").close();`);
  }
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) { crashed = e; check("the run finished", false, e.stack || e.message); }
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors }, null, 2));
try { ws.close(); } catch {} chrome.kill(); srv.kill(); try { fs.rmSync(db, { force: true }); } catch {}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || crashed ? 1 : 0);
