// Throwaway browser check of Agency tools > Text, email & Messenger scripts (Chrome headless over the DevTools protocol, no packages).
// Runs the real server, signs in as the owner, opens Agency tools on a computer and on a phone, checks William Donahue's verified playbook
// (its three searches and its group of cards), and saves screenshots and report.json to UI_OUT.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18960, CDP = 9343, BASE = `http://127.0.0.1:${PORT}`;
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

const open = async (label, w, h, mobile) => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR&&!document.querySelector("#toolsPill").hidden`, `${label}: the Studio to load signed in, with Agency tools`);
  await sleep(600);
  const wide = await ev(`const W=document.documentElement.clientWidth, out=[]; for(const el of document.querySelectorAll("body *")){ const r=el.getBoundingClientRect(); if(r.width&&r.right>W+1&&getComputedStyle(el).position!=="fixed") out.push((el.id?"#"+el.id:el.tagName.toLowerCase()+"."+[...el.classList].join("."))+" right="+Math.round(r.right)); } return { iw: innerWidth, cw: W, sw: document.documentElement.scrollWidth, out: out.slice(0,12) };`);
  check(`${label}: the Studio page itself, before Agency tools opens (width report)`, true, JSON.stringify(wide));
  await ev(`document.querySelector("#toolsPill").click();`);
  await waitFor(`document.querySelector("#toolsDlg").open`, `${label}: Agency tools to open`);
  await ev(`document.querySelector('#toolsSeg button[data-v="scripts"]').click(); document.querySelector("#toolsDlg").scrollTop=0;`);
  await waitFor(`!document.querySelector("#toolsScripts").hidden && document.querySelector("#toolsScripts .tools-group")`, `${label}: the scripts to show`);
  await sleep(300);
};

const run = async (label, w, h, mobile) => {
  await open(label, w, h, mobile);
  const top = await ev(`const box=document.querySelector("#toolsScripts"), groups=[...box.querySelectorAll(".tools-group")].map(g=>g.textContent), titles=[...box.querySelectorAll(".script .h b")].map(b=>b.textContent);
    const first=box.querySelector(".script"), sel=first&&first.querySelector('select[data-k="who"]');
    return { groups, titles, firstTitle: first&&first.querySelector(".h b").textContent, opts: sel?[...sel.options].map(o=>o.value+"="+o.textContent):[], og: sel?[...sel.querySelectorAll("optgroup")].map(g=>g.label+":"+g.children.length):[] };`);
  check(`${label}: the lead finder is still the first group at the top of the scripts`, /^🔎 Find leads by location: agents, price-reduced listings/u.test(top.groups[0] || ""), top.groups.slice(0, 3).join(" | "));
  check(`${label}: its Step 1 card comes first, and it is still the only Step 1 on the page`, /^Step 1: fill in your details/.test(top.firstTitle || "") && top.titles.filter(t => /^Step 1/.test(t)).length === 1, top.titles.filter(t => /^Step 1/.test(t)).join(" | "));
  check(`${label}: Who to find keeps every choice and adds William's three verified searches in their own section`,
    top.opts.join("|") === "agents=Real estate agents|reduced=Price-reduced listings ($500K+)|hosts=Short-term & vacation rental hosts|managers=Property management companies|biz=Local business owners|verified=Price-reduced, fully verified|dom=Long days on market, verified|newlist=New listings, last 7 days"
    && top.og.join("|") === "William Donahue's verified playbook:3", top.opts.join("|") + " / " + top.og.join("|"));
  const pr = top.groups.findIndex(g => /Price-reduced listings \(\$500K\+/.test(g)), pb = top.groups.findIndex(g => /^✅ Verified price-cut playbook, from William Donahue \(ProsperousDad Consulting\)$/u.test(g)), ph = top.groups.findIndex(g => /Phone calls/.test(g));
  check(`${label}: the playbook is its own group, right after the price-reduced messages and before Phone calls`, pr > 0 && pb === pr + 1 && ph === pb + 1, top.groups.join(" | "));
  const cards = await ev(`const g=[...document.querySelectorAll("#toolsScripts .tools-group")].find(x=>/^✅/u.test(x.textContent)); const out=[]; let n=g.nextElementSibling;
    while(n&&n.classList.contains("script")){ out.push({ t:n.querySelector(".h b").textContent, s:(n.querySelector(".subj span")||{}).textContent||"", b:n.querySelector("pre").textContent, copy:!!n.querySelector("button") }); n=n.nextElementSibling; } return out;`);
  check(`${label}: the playbook shows its 16 cards, each with a Copy button and nothing left unfilled`, cards.length === 16 && cards.every(c => c.copy && c.b.length > 40 && !/undefined|\$\{|\[object/.test(c.b + c.s)), cards.map(c => c.t).join(" | "));
  const d1 = cards.find(c => c.t === "Day 1: first email") || {}, tx = cards.find(c => /^Texting lane/.test(c.t)) || {};
  check(`${label}: the Day 1 email has the no-video subject, the partner's details and the exact opt-out line`, d1.s === "[street address]: before another price cut" && /Owner Test\n|owner@test\.com/.test(d1.b) && /\n\nIf you'd rather not hear from me, reply "no thanks" and I won't email again\.$/.test(d1.b), (d1.b || "").slice(-200));
  check(`${label}: the texting-lane text ends with Reply STOP to opt out`, /\nReply STOP to opt out$/.test(tx.b || ""), (tx.b || "").slice(-120));
  const fit = await ev(`const d=document.querySelector("#toolsDlg"); return { page: document.documentElement.scrollWidth<=innerWidth+1, dlg: d.scrollWidth<=d.clientWidth+1, sw: d.scrollWidth, cw: d.clientWidth, iw: innerWidth };`);
  check(`${label}: nothing runs off the side of the screen`, fit.page && fit.dlg, JSON.stringify(fit));
  await shot(`${label}-1-top`);

  await ev(`const f=document.querySelector("#toolsScripts .str-form"), w=f.querySelector('[data-k="who"]'), l=f.querySelector('[data-k="loc"]');
    w.value="verified"; w.dispatchEvent(new Event("change",{bubbles:true})); l.value="Naples, FL"; l.dispatchEvent(new Event("input",{bubbles:true}));`);
  await sleep(200);
  await ev(`document.querySelector("#toolsScripts .str-form").scrollIntoView({block:"start"});`);
  await sleep(200);
  const p = await ev(`return document.querySelector("#toolsScripts .script pre").textContent;`);
  const selFit = await ev(`const s=document.querySelector('#toolsScripts .str-form [data-k="who"]'), r=s.getBoundingClientRect(); return { text: s.options[s.selectedIndex].textContent, w: Math.round(r.width), sw: s.scrollWidth, cw: s.clientWidth };`);
  check(`${label}: picking Price-reduced, fully verified and a city fills in William's verified prompt`, /^Find 25 active residential listings in Naples, FL that match ALL of these:\n/.test(p) && /don't rely on Zillow alone/.test(p) && /"verified, no email"/.test(p) && /Whether the listing already has a video or virtual tour/.test(p), p.slice(0, 160));
  check(`${label}: the chosen search shows in full in the Who to find box`, selFit.text === "Price-reduced, fully verified" && selFit.sw <= selFit.cw + 1, JSON.stringify(selFit));
  await shot(`${label}-2-verified-picked`);
  await ev(`const w=document.querySelector('#toolsScripts .str-form [data-k="who"]'); w.value="newlist"; w.dispatchEvent(new Event("change",{bubbles:true}));`);
  await sleep(150);
  const p2 = await ev(`return document.querySelector("#toolsScripts .script pre").textContent;`);
  check(`${label}: New listings, last 7 days gives the texting-lane search`, /^Find 25 residential listings in Naples, FL that went on the market in the last 7 days\./.test(p2) && /Skip brokerage, team and office phone lines/.test(p2), p2.slice(0, 120));

  await ev(`const g=[...document.querySelectorAll("#toolsScripts .tools-group")].find(x=>/^✅/u.test(x.textContent)); g.scrollIntoView({block:"start"});`);
  await sleep(300); await shot(`${label}-3-playbook`);
  await ev(`const c=[...document.querySelectorAll("#toolsScripts .script")].find(x=>/^Day 5 text/.test(x.querySelector(".h b").textContent)); c.scrollIntoView({block:"start"});`);
  await sleep(300); await shot(`${label}-4-day5-text`);
  await ev(`const c=[...document.querySelectorAll("#toolsScripts .script")].find(x=>/^Texting rules/.test(x.querySelector(".h b").textContent)); c.scrollIntoView({block:"start"});`);
  await sleep(300); await shot(`${label}-5-texting`);

  await ev(`const f=document.querySelector("#toolsScripts .str-form"), w=f.querySelector('[data-k="who"]'); w.value="agents"; w.dispatchEvent(new Event("change",{bubbles:true}));`);
  await ev(`document.querySelector("#toolsDlg").close();`);
};

let crashed = null;
try {
  await cdp("Page.navigate", { url: BASE + "/studio" }); await sleep(500);
  await waitFor(`document.readyState==="complete"&&window.__LR`, "the Studio to load");
  const st = await ev(`const r=await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"owner@test.com",password:"correct-horse-1",terms:true})}); return r.status;`);
  check("signed in as the owner", st === 200 || st === 201, st);
  await run("computer", 1280, 900, false);
  await run("phone", 390, 844, true);
  check("no page errors on either screen", errors.length === 0, errors.join(" | "));
} catch (e) { crashed = e; check("the run finished", false, e.stack || e.message); }
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors }, null, 2));
try { ws.close(); } catch {} chrome.kill(); srv.kill(); try { fs.rmSync(db, { force: true }); } catch {}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad || crashed ? 1 : 0);
