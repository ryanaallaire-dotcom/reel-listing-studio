// Throwaway browser check of Agency tools > My link & leads > Partner leads (order, wording, a partner's own leads first).
//   CHROME=google-chrome UI_OUT=/tmp/ui-pl node test/ui-partner-leads.mjs
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-pl-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18981, CDP = 9355, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = []; const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 1500) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${String(detail).slice(0, 600)}`); };
const db = path.join(os.tmpdir(), `rls-ui-pl-${process.pid}`, "reel.db"); fs.mkdirSync(path.dirname(db), { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db, ADMIN_EMAILS: "owner@test.invalid" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });
const mk = () => { const jar = {}; return async (p, body) => { const r = await fetch(BASE + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", cookie: jar.c || "" }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get("set-cookie"); if (sc) jar.c = sc.split(";")[0]; const j = await r.json().catch(() => ({})); j._cookie = jar.c; return j; }; };
const owner = mk(), gary = mk();
await owner("/api/account/signup", { email: "owner@test.invalid", password: "owner-pass-123", terms: true });
const made = await owner("/api/account/admin/partners", { tier: "agency", videos: 5, biz: true, partners: [{ name: "Gary Test", email: "gary@test.invalid", phone: "(704) 555-0100" }, { name: "Kim Test", email: "kim@test.invalid", phone: "(704) 555-0101" }] });
const tok = new URL(made.results[0].link).searchParams.get("setup");
const set = await gary("/api/account/setup", { token: tok, password: "gary-pass-12345" });
check("Setup: partner signed in", !!set._cookie, JSON.stringify(set).slice(0, 200));
const L = (partner, name, day, stage, extra = {}) => ({ partner, name, type: "agent", business: "Test Realty", city: "Dallas, TX", email: name.toLowerCase().replace(/[^a-z]/g, "") + "@test.invalid", phone: "", listing: "", first_contact: `2026-12-${day}`, stage, note: "", ...extra });
const leads = [
  L("gary", "Dana Divas", "18", "contact", { private: true, note: "New partner campaign lead. Offer: free Reel Listing Studio listing demo." }),
  L("gary", "Eve Divas", "19", "contact", { private: true, note: "New partner campaign lead. Offer: free Reel Listing Studio listing demo." }),
  L("gary", "Fay Divas", "20", "contact", { private: true, note: "New partner campaign lead. Offer: free Reel Listing Studio listing demo." }),
  L("kim", "Nat Demo", "21", "responded", { note: "Free listing video demo made Dec 21. Potential $1,200 deal." }),
  L("gary", "Ana Demo", "22", "responded", { private: true, note: "Free listing video demo made Dec 22. Potential $1,200 deal." }),
  L("kim", "Doug Coop", "10", "responded", { coop: true, note: "Holiday demo video and one sheet made. Potential $1,200 deal." }),
  ...Array.from({ length: 6 }, (_, i) => L("kim", `Coop Lead${"ABCDEF"[i]}`, "21", "contact", { coop: true })),
  ...Array.from({ length: 30 }, (_, i) => L("kim", `Shared Lead${String.fromCharCode(65 + (i % 26))}${i}`, i < 15 ? "22" : "21", "contact")) ];
const load = await owner("/api/account/admin/prospects", { partners: [{ key: "gary", name: "Gary", emails: ["gary@test.invalid"] }, { key: "kim", name: "Kim", emails: ["kim@test.invalid"] }], leads });
check("Setup: leads file loaded", !!load.counts, JSON.stringify(load).slice(0, 300));

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--window-size=1280,900", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), events = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else events.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const errors = []; events.push(m => { if (m.method === "Runtime.exceptionThrown") errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300)); });
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable");
await cdp("Network.setBlockedURLs", { urls: ["*connect.facebook.net*", "*fonts.googleapis.com*", "*fonts.gstatic.com*", "*drive.google.com*"] });
const [cn, cv] = set._cookie.split("="); await cdp("Network.setCookie", { name: cn, value: cv, url: BASE });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const go = async url => { const done = new Promise(r => { const f = m => { if (m.method === "Page.loadEventFired") { events.splice(events.indexOf(f), 1); r(); } }; events.push(f); }); await cdp("Page.navigate", { url }); await Promise.race([done, sleep(20000)]); await sleep(800); };
const shotAt = async (name, text) => { await ev(`const e=[...document.querySelectorAll("#toolsLink .tools-group")].find(x=>x.textContent.startsWith(${JSON.stringify(text)})); if(e) e.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,500)); return 1;`);
  const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64")); };
for (const [label, w, h, mobile] of [["desktop", 1280, 900, false], ["phone", 390, 844, true]]) {
  try {
    errors.length = 0;
    await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await go(BASE + "/studio");
    await ev(`for(let k=0;k<50&&document.getElementById("toolsPill").hidden;k++) await new Promise(r=>setTimeout(r,100)); document.getElementById("toolsPill").click(); for(let k=0;k<80&&!document.querySelector("#myContact .lead");k++) await new Promise(r=>setTimeout(r,100)); return 1;`);
    const st = await ev(`const pane=document.getElementById("toolsLink"); const groups=[...pane.querySelectorAll(".tools-group")].map(g=>g.textContent.replace(/\\s*\\(\\d+\\)\\s*$/,"").trim());
      const names=id=>[...document.querySelectorAll("#"+id+" .lead b")].map(b=>b.textContent); const tags=id=>[...document.querySelectorAll("#"+id+" .lead .x")].map(x=>x.textContent);
      return { groups, text: pane.innerText, contact: names("myContact").slice(0,6), resp: names("myResponded"), coop: names("myCoop").slice(0,3), tagsC: tags("myContact").slice(0,4), sw: document.documentElement.scrollWidth, iw: innerWidth };`);
    const pl = st.groups.slice(st.groups.indexOf("Partner leads"));
    check(`${label}: order is In process, Responded / demo made, Leads in contact, Co-op leads, Closed by you`, JSON.stringify(pl) === JSON.stringify(["Partner leads", "In process", "Responded / demo made", "Leads in contact", "Co-op leads", "Closed by you"]), JSON.stringify(pl));
    check(`${label}: Co-op has the MUSE note`, /NOTE: Some of this lead flow came in from our MUSE outreach\./.test(st.text), "");
    check(`${label}: no shared-lead wording`, !/every partner|other partner|any partner|only you see|yours alone|a partner is working/i.test(st.text), (st.text.match(/.{0,60}(every partner|other partner|any partner|only you see|yours alone|a partner is working).{0,60}/i) || [""])[0]);
    check(`${label}: the partner's own leads come first in Leads in contact, marked Your lead`, JSON.stringify(st.contact.slice(0, 3)) === JSON.stringify(["Fay Divas", "Eve Divas", "Dana Divas"]) && /^Your lead/.test(st.tagsC[0]), JSON.stringify([st.contact, st.tagsC]));
    check(`${label}: own demo first in Responded`, st.resp[0] === "Ana Demo", JSON.stringify(st.resp));
    check(`${label}: no sideways scroll, no script errors`, st.sw <= st.iw && !errors.length, `${st.sw}/${st.iw} ${errors.join(" | ")}`);
    await shotAt(`${label}-1-partner-leads`, "Partner leads"); await shotAt(`${label}-2-leads-in-contact`, "Leads in contact"); await shotAt(`${label}-3-coop`, "Co-op leads");
  } catch (e) { check(`${label}: ran`, false, e.stack); }
}
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, results }, null, 2));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`);
chrome.kill(); srv.kill(); ws.close(); process.exit(0);
