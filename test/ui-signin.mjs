// Throwaway browser check: a partner who signs in from the Sign in box on the Studio page (no reload) must see
// Agency tools > Your details > Your packages, on a computer and a phone. Saves screenshots and report.json to UI_OUT.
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

let crashed = null;
try {
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR`, "the Studio to load");
  // set up a partner with the owner account, then sign everyone out
  const mk = await ev(`const s=await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"owner@test.com",password:"correct-horse-1",terms:true})});
    const r=await fetch("/api/account/admin/partners",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tier:"agency",videos:25,partners:[{name:"Jordan Lee",email:"jordan.partner@test.com",phone:"(555) 010-0142"}]})}); const j=await r.json();
    const b=await fetch("/api/account/admin/biz",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"jordan.partner@test.com",on:true})});
    const link=(j.results&&j.results[0]&&j.results[0].link)||"", tok=link.split("setup=")[1]||"";
    const p=await fetch("/api/account/setup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:tok,password:"jordan-secret-99"})});
    await fetch("/api/account/logout",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
    const me=await (await fetch("/api/me")).json();
    return { owner:s.status, partner:r.status, biz:b.status, setup:p.status, signedOut:!me.user };`);
  check("set up a partner, then signed out", mk.owner < 300 && mk.partner === 200 && mk.biz === 200 && mk.setup === 200 && mk.signedOut, JSON.stringify(mk));

  for (const [label, w, h, mobile] of [["computer", 1280, 900, false], ["phone", 390, 844, true]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
    await waitFor(`document.readyState==="complete"&&window.__LR&&document.querySelector("#signBtn").textContent==="Sign in"`, `${label}: the Studio to load signed out`);
    await sleep(400);
    // sign in the way a partner does: the Sign in button, the email and password, the Sign in button in the box
    await ev(`document.querySelector("#signBtn").click();`);
    await waitFor(`document.querySelector("#authDlg").open`, `${label}: the Sign in box`);
    await ev(`document.querySelector("#authEmail").value="jordan.partner@test.com"; document.querySelector("#authPass").value="jordan-secret-99"; document.querySelector("#authGo").click();`);
    await waitFor(`!document.querySelector("#authDlg").open&&!document.querySelector("#toolsPill").hidden`, `${label}: signed in, with Agency tools`);
    await sleep(600);
    await shot(`${label}-1-signed-in`);
    await ev(`document.querySelector("#toolsPill").click();`);
    await waitFor(`document.querySelector("#toolsDlg").open`, `${label}: Agency tools to open`);
    await ev(`document.querySelector('#toolsSeg button[data-v="me"]').click();`);
    await waitFor(`!document.querySelector("#toolsMe").hidden`, `${label}: Your details to show`);
    await sleep(300);
    const p = await ev(`const b=document.querySelector("#pkBox"), vis=el=>!!el&&!el.hidden&&el.getClientRects().length>0;
      const cards=[...document.querySelectorAll("#pkEdit .pk-card")].map(c=>c.querySelector("b").textContent+":"+c.querySelectorAll("input").length);
      (vis(b)?b:document.querySelector("#tmDemo")).scrollIntoView({block:"start"});
      return { boxShown: vis(b), rbsTab: vis(document.querySelector('#pkSeg button[data-v="rbs"]')), cards };`);
    check(`${label}: right after signing in, Your details shows Your packages (both studios, 3 packages)`, p.boxShown && p.rbsTab && p.cards.length === 3, JSON.stringify(p));
    await sleep(300); await shot(`${label}-2-your-details`);
    if (!mobile) {
      const line = "Test line after signing in";
      await ev(`const i=document.querySelector('#pkEdit .pk-card[data-pkg="reel"] input'); i.value=${JSON.stringify(line)}; i.dispatchEvent(new Event("input",{bubbles:true})); document.querySelector("#pkSave").click();`);
      await waitFor(`/Saved/.test(document.querySelector("#pkStatus").textContent)`, `${label}: the save to finish`);
      check(`${label}: saving a changed line works`, true, await ev(`return document.querySelector("#pkStatus").textContent;`));
      await ev(`await fetch("/api/partner/packages",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({brand:"rls",reset:true})});`);
    }
    await ev(`document.querySelector("#toolsDlg").close(); await fetch("/api/account/logout",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});`);
  }
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) { crashed = e; check("the run finished", false, e.stack || e.message); }
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors }, null, 2));
try { ws.close(); } catch {} chrome.kill(); srv.kill(); try { fs.rmSync(db, { force: true }); } catch {}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || crashed ? 1 : 0);
