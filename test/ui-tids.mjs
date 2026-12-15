// Throwaway browser check of Tracking links (TIDs) in Agency tools > My link & leads, on a computer and a phone,
// then a visitor request from a tid=fb link and the source line in the partner's and owner's lists.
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

const openLinkPane = async (label, w, h, mobile) => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR&&!document.querySelector("#toolsPill").hidden`, `${label}: the Studio to load signed in, with Agency tools`);
  await sleep(500);
  await ev(`document.querySelector("#toolsPill").click();`);
  await waitFor(`document.querySelector("#toolsDlg").open`, `${label}: Agency tools to open`);
  await ev(`document.querySelector('#toolsSeg button[data-v="link"]').click();`);
  await waitFor(`!document.querySelector("#toolsLink").hidden`, `${label}: My link & leads to show`);
  await sleep(400);
};
const tidState = () => ev(`const vis=el=>!!el&&!el.hidden&&el.getClientRects().length>0;
  return { shown: vis(document.querySelector("#tidBox")), opts:[...document.querySelectorAll("#tidSel option")].map(o=>o.value+"="+o.textContent),
    who: document.querySelector("#tidWho").textContent, link: document.querySelector("#tidLink").value, biz: document.querySelector("#tidBizLink").value, own: vis(document.querySelector("#tidOwnRow")) };`);
const pick = async v => { await ev(`const s=document.querySelector("#tidSel"); s.value=${JSON.stringify(v)}; s.dispatchEvent(new Event("change",{bubbles:true}));`); await sleep(150); return tidState(); };
const showTid = async () => { await ev(`document.querySelector("#tidHead").scrollIntoView({block:"start"});`); await sleep(300); };
const fits = async (label) => { const fit = await ev(`const d=document.querySelector("#toolsDlg"); return { dlg: d.scrollWidth<=d.clientWidth+1, sw: d.scrollWidth, cw: d.clientWidth };`);
  check(`${label}: nothing runs off the side of the dialog`, fit.dlg, JSON.stringify(fit)); };

let crashed = null;
try {
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR`, "the Studio to load");
  const st = await ev(`const r=await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"owner@test.com",password:"correct-horse-1",terms:true})}); return r.status;`);
  check("signed in as the owner", st === 200 || st === 201, st);
  const mk = await ev(`const r=await fetch("/api/account/admin/partners",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tier:"agency",videos:25,partners:[{name:"Jordan Lee",email:"jordan.partner@test.com",phone:"(555) 010-0142"}]})}); const j=await r.json();
    const b=await fetch("/api/account/admin/biz",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"jordan.partner@test.com",on:true})});
    return { s:r.status, link:(j.results&&j.results[0]&&j.results[0].link)||"", biz:b.status };`);
  const tok = (mk.link.split("setup=")[1] || "");
  check("owner creates a partner", mk.s === 200 && tok.length > 20, JSON.stringify(mk).slice(0, 200));
  const su = await ev(`const r=await fetch("/api/account/setup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:${JSON.stringify(tok)},password:"jordan-secret-99"})}); const me=await (await fetch("/api/me")).json(); return { s:r.status, partner:!!(me.user&&me.user.partner), ref:me.user&&me.user.refCode, tids:(me.tids||[]).map(t=>t.key) };`);
  check("signed in as the partner, with the tracking sources", su.s === 200 && su.partner && su.tids.join(",") === "me,team,fb,muse", JSON.stringify(su));

  for (const [label, w, h, mobile] of [["partner-computer", 1280, 900, false], ["partner-phone", 390, 844, true]]) {
    await openLinkPane(label, w, h, mobile);
    let s = await tidState();
    check(`${label}: Tracking links shows, with 4 sources and your own tag`, s.shown && s.opts.length === 5, s.opts.join(" | "));
    check(`${label}: first source is personal referral, you keep 80%`, /80%/.test(s.who) && s.link.endsWith(`/${su.ref}?tid=me`) && s.biz.endsWith(`/business/r/${su.ref}?tid=me`), s.who + " " + s.link);
    await fits(label); await showTid(); await shot(`${label}-1-personal`);
    s = await pick("fb");
    check(`${label}: Facebook ad: our team works it, 50%, link has tid=fb`, /team works the deal/i.test(s.who) && /50%/.test(s.who) && s.link.endsWith("?tid=fb") && s.biz.endsWith("?tid=fb"), s.who + " " + s.link);
    await showTid(); await shot(`${label}-2-facebook`);
    s = await pick("muse");
    check(`${label}: Muse lead: link has tid=muse`, s.link.endsWith("?tid=muse") && /50%/.test(s.who), s.who + " " + s.link);
    s = await pick("own");
    check(`${label}: own tag asks for a name first`, s.own && !/tid=/.test(s.link), s.who + " " + s.link);
    await ev(`const i=document.querySelector("#tidOwn"); i.value="Holiday Email!"; i.dispatchEvent(new Event("input",{bubbles:true}));`); await sleep(150);
    s = await tidState();
    check(`${label}: own tag cleans the name and builds the link`, s.link.endsWith("?tid=holiday-email") && /80%/.test(s.who), s.who + " " + s.link);
    await fits(label); await showTid(); await shot(`${label}-3-own-tag`);
    await ev(`document.querySelector("#toolsDlg").close();`);
  }

  // A visitor opens the partner's Facebook ad link and asks for a demo (fresh browser, no sign-in)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Network.enable"); await cdp("Network.clearBrowserCookies");
  await cdp("Page.navigate", { url: `${BASE}/${su.ref}?tid=fb` }); await sleep(1200);
  await waitFor(`document.readyState==="complete"&&document.querySelector("#reqForm")`, "the partner's agents page");
  const ref = await ev(`return { tid: (window.REF&&REF.tid)||(typeof REF!=="undefined"&&REF.tid)||"", cookie: document.cookie };`);
  check("visitor on the Facebook ad link: the page knows tid=fb", ref.tid === "fb", JSON.stringify(ref));
  await ev(`const set=(id,v)=>{ const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event("input",{bubbles:true})); };
    set("fName","Fay Visitor"); set("fPhone","(555) 010-0199"); set("fEmail","fay.visitor@test.com"); set("fListing","https://example.com/listing/123");
    document.querySelector("#reqForm").scrollIntoView({block:"start"}); document.querySelector('#reqForm button[type=submit]').click();`);
  await waitFor(`!document.getElementById("fDone").hidden || !document.getElementById("fErr").hidden`, "the request to send");
  const done = await ev(`return { done: !document.getElementById("fDone").hidden, err: document.getElementById("fErr").hidden ? "" : document.getElementById("fErr").textContent };`);
  check("visitor's demo request goes through", done.done, JSON.stringify(done));
  await sleep(300); await shot("visitor-phone-request-sent");

  // The partner signs back in and sees where the request came from
  const li = await ev(`const r=await fetch("/api/account/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"jordan.partner@test.com",password:"jordan-secret-99"})}); return r.status;`);
  check("partner signs back in", li === 200, li);
  for (const [label, w, h, mobile] of [["partner-computer", 1280, 900, false], ["partner-phone", 390, 844, true]]) {
    await openLinkPane(label, w, h, mobile);
    await waitFor(`/Fay Visitor/.test(document.querySelector("#myLeads").textContent)`, `${label}: the request to show in the list`);
    const row = await ev(`const r=[...document.querySelectorAll("#myLeads .lead")].find(x=>/Fay Visitor/.test(x.textContent)); r.scrollIntoView({block:"center"}); const t=r.querySelector(".tid-src"); return t?t.textContent:"(no source line)";`);
    check(`${label}: the request shows Source: Facebook ad and that our team works it`, /Facebook ad/.test(row) && /Our team works this deal/.test(row), row);
    await fits(label); await sleep(300); await shot(`${label}-4-lead-source`);
    await ev(`document.querySelector("#toolsDlg").close();`);
  }
  // The owner's list shows it too
  await ev(`await fetch("/api/account/logout",{method:"POST"}).catch(()=>{});`);
  await cdp("Network.clearBrowserCookies");
  const ol = await ev(`await fetch("/api/account/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"owner@test.com",password:"correct-horse-1"})}); const j=await (await fetch("/api/account/admin/leads")).json(); const l=(j.leads||[]).find(x=>x.name==="Fay Visitor"); return l?{tid:l.tid,source:l.source,works:l.works,partner:l.partner}:null;`);
  check("owner's lead list has the source and who works it", ol && ol.tid === "fb" && ol.works === "team" && ol.source === "Facebook ad", JSON.stringify(ol));
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) { crashed = e; check("the run finished", false, e.stack || e.message); }
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors }, null, 2));
try { ws.close(); } catch {} chrome.kill(); srv.kill(); try { fs.rmSync(db, { force: true }); } catch {}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || crashed ? 1 : 0);
