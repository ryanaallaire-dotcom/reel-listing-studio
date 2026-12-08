// Browser check of the "Claim FREE demo" forms: both sales pages, desktop and phone, the main pages and a partner's link.
// Runs the real server with a fake CRM webhook, fills the forms in Chrome (link, photos, both), and checks what arrives.
//   CHROME=google-chrome UI_OUT=/tmp/ui-demo node test/ui-demo.mjs
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url)), FIX = path.join(DIR, "fixtures");
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-demo-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18971, CDP = 9345, CRMP = 18972, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 800) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 400) + ")" : ""}`); };
const save = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, results }, null, 2));

// test photos: the fixture listing photos, a big phone-size photo (should arrive shrunk to 1600 px), and a file Chrome can't open
const big = path.join(os.tmpdir(), "demo-big.jpg");
spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=4032x3024", "-frames:v", "1", "-q:v", "3", big]);
const haveBig = fs.existsSync(big);
const junk = path.join(os.tmpdir(), "IMG_0001.heic"); fs.writeFileSync(junk, Buffer.from("not really a photo"));
const P = n => path.join(FIX, `photo${n}.jpg`);

// fake CRM webhook
const crm = [];
const hook = http.createServer(async (req, res) => { let b = ""; for await (const c of req) b += c; try { crm.push(JSON.parse(b)); } catch {} res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); });
await new Promise(r => hook.listen(CRMP, "127.0.0.1", r));

const db = path.join(os.tmpdir(), `rls-ui-demo-${process.pid}`, "reel.db"); fs.mkdirSync(path.dirname(db), { recursive: true });
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db, ADMIN_EMAILS: "owner@test.invalid", GHL_WEBHOOK_URL: `http://127.0.0.1:${CRMP}/hook`, ALLOW_LOCAL_FETCH: "1" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });

// a partner, made the way the owner makes one, so their link gives real credit
const jar = {};
const call = async (p, body) => { const r = await fetch(BASE + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", cookie: jar.c || "" }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get("set-cookie"); if (sc) jar.c = sc.split(";")[0]; return r.json().catch(() => ({})); };
await call("/api/account/signup", { email: "owner@test.invalid", password: "owner-pass-123", terms: true });
await call("/api/account/admin/partners", { tier: "agency", videos: 5, biz: true, partners: [{ name: "Gary Test", email: "gary@test.invalid", phone: "(704) 555-0100" }] });
const code = ((await call("/api/account/admin/partners")).partners || []).find(p => p.email === "gary@test.invalid")?.ref_code;
check("Setup: a test partner exists with a link", !!code, code);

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
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("DOM.enable");
// keep the Meta pixel script from loading (no network to Facebook from the check)
await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: ["*connect.facebook.net*", "*fonts.googleapis.com*", "*fonts.gstatic.com*"] });
const ev = async body => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const desktop = () => cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const phone = async () => { await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); };
const go = async url => { const done = new Promise(r => { const f = m => { if (m.method === "Page.loadEventFired") { events.splice(events.indexOf(f), 1); r(); } }; events.push(f); });
  await cdp("Page.navigate", { url }); await Promise.race([done, sleep(20000)]); await sleep(500); };
const shot = async (name, sel) => {
  const r = await ev(`const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:"start"}); await new Promise(r=>setTimeout(r,400)); const b=e.getBoundingClientRect(); return {x:b.left+scrollX,y:b.top+scrollY,w:b.width,h:b.height};`);
  if (!r) { check(`Screenshot ${name}: element found`, false, sel); return; }
  const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 78, captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: Math.min(r.h, 3000), scale: 1 } });
  fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64"));
};
const viewShot = async name => { const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 78 }); fs.writeFileSync(path.join(OUT, name + ".jpg"), Buffer.from(s.data, "base64")); };
const setFiles = async files => { const { root } = await cdp("DOM.getDocument", { depth: 1 }); const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: "#phFile" });
  await cdp("DOM.setFileInputFiles", { nodeId, files }); };
const settle = () => ev(`for(let k=0;k<100;k++){ if(!document.querySelector("#phThumbs .tb.busy")) break; await new Promise(r=>setTimeout(r,100)); } return 1;`);
const state = () => ev(`const q=s=>document.querySelector(s); return { thumbs: document.querySelectorAll("#phThumbs .tb img").length, add: !q("#phAdd").hidden, addText: q("#phAdd").textContent,
  note: q("#phNote").textContent, noteBad: q("#phNote").classList.contains("bad"), err: q("#fErr").hidden ? "" : q("#fErr").textContent, done: !q("#fDone").hidden, doneText: q("#doneText").textContent,
  btn: q("#reqForm button[type=submit]").textContent, sw: document.documentElement.scrollWidth, iw: innerWidth };`);
const fill = vals => ev(`const v=${JSON.stringify(vals)}; for(const [id,val] of Object.entries(v)){ const el=document.getElementById(id); el.value=val; el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true})); } return 1;`);
const submit = () => ev(`document.querySelector("#reqForm button[type=submit]").click(); return 1;`);
const waitDone = () => ev(`for(let k=0;k<150;k++){ if(!document.getElementById("fDone").hidden || !document.getElementById("fErr").hidden) break; await new Promise(r=>setTimeout(r,100)); } return 1;`);
const lastCrm = async email => { for (let k = 0; k < 40; k++) { const c = crm.filter(x => x.email === email).pop(); if (c) return c; await sleep(100); } return null; };
const jpegSize = buf => { for (let i = 2; i < buf.length - 9;) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + len; } return null; };
const photosOpen = async urls => { const out = []; for (const u of urls) { const r = await fetch(u); const b = Buffer.from(await r.arrayBuffer()); out.push({ status: r.status, type: r.headers.get("content-type"), size: jpegSize(b) }); } return out; };
const clearCookies = () => cdp("Network.clearBrowserCookies");

// ---------- Reel Listing Studio, desktop, main page ----------
try {
  errors.length = 0; await clearCookies(); await desktop(); await go(BASE + "/");
  await ev(`scrollTo(0,0); return 1;`); await sleep(400); await viewShot("sample-rls-desktop-top");
  const ctas = await ev(`return [...document.querySelectorAll('a[href="#request"].btn')].map(a=>a.textContent.trim());`);
  check("RLS desktop: the buttons say Claim FREE demo", ctas.length >= 4 && ctas.filter(t => /FREE demo/i.test(t)).length >= 4 && !ctas.some(t => /Get my listing video/.test(t)), JSON.stringify(ctas));
  await submit(); let s = await state();
  check("RLS desktop: empty form asks for name, mobile and email", /name, mobile number and email/.test(s.err), s.err);
  await fill({ fName: "Lia Desk", fPhone: "7155550111", fEmail: "lia@realty.test" }); await submit(); s = await state();
  check("RLS desktop: without a link or photos it asks for one", /MLS or listing link, or up to 4 photos/.test(s.err) && !s.done, s.err);
  await setFiles([junk]); await settle(); s = await state();
  check("RLS desktop: a photo Chrome can't open shows a clear note and isn't added", s.thumbs === 0 && s.noteBad && /isn't supported|didn't open/.test(s.note), s.note);
  await setFiles(haveBig ? [P(1), P(2), big] : [P(1), P(2), P(3)]); await settle(); s = await state();
  check("RLS desktop: 3 photos show as thumbnails with a count, and the earlier note goes away", s.thumbs === 3 && s.err === "" && /3 of 4 photos added/.test(s.note) && s.add && s.addText === "Add more", JSON.stringify(s));
  await setFiles([P(4), P(5)]); await settle(); s = await state();
  check("RLS desktop: past 4 it keeps the first that fit, says so, and hides Add", s.thumbs === 4 && /Up to 4 photos/.test(s.note) && !s.add, JSON.stringify(s));
  await ev(`document.querySelector("#phThumbs .tb button").click(); return 1;`); s = await state();
  check("RLS desktop: a photo can be removed, and Add comes back", s.thumbs === 3 && s.add, JSON.stringify(s));
  await setFiles([P(6)]); await settle();
  await fill({ fListing: "https://www.zillow.test/homedetails/12-Lake-St" }); await shot("rls-desktop-form-filled", "#request");
  await submit(); await waitDone(); s = await state();
  check("RLS desktop: link + 4 photos goes through and shows the thank-you", s.done && /Your free demo is in the works|text you when it/.test(await ev(`return document.getElementById("fDone").textContent;`)), JSON.stringify(s));
  await shot("rls-desktop-done", "#request");
  const c = await lastCrm("lia@realty.test"); const ph = c ? await photosOpen([1, 2, 3, 4].map(i => c["photo_" + i]).filter(Boolean)) : [];
  check("RLS desktop: the lead reaches the CRM as a free demo with the link and 4 photos that open", c?.demo === "yes" && c.brand === "Reel Listing Studio" && c.demo_link === "https://www.zillow.test/homedetails/12-Lake-St" && c.photo_count === 4 && ph.length === 4 && ph.every(p => p.status === 200 && p.type === "image/jpeg") && c.partner === "" && /free-demo/.test(c.tags), JSON.stringify(c).slice(0, 500));
  check("RLS desktop: a big phone photo arrives shrunk to 1600 px", !haveBig || ph.some(p => p.size && Math.max(p.size.w, p.size.h) === 1600), JSON.stringify(ph));
  check("RLS desktop: no script errors", !errors.length, errors.join(" | "));
} catch (e) { check("RLS desktop: ran", false, e.stack); }

// ---------- Reel Listing Studio, phone, partner link, link only ----------
try {
  errors.length = 0; await clearCookies(); await phone(); await go(`${BASE}/r/${code}`);
  let s = await state();
  check("RLS partner phone: no sideways scroll", s.sw <= s.iw, `${s.sw} > ${s.iw}`);
  const rib = await ev(`return { who: document.getElementById("ribbonWho").textContent, sticky: document.getElementById("stickyBtn").textContent, pc: document.getElementById("pcName").textContent };`);
  check("RLS partner phone: the partner shows, and the sticky button says Claim FREE demo", /Gary Test/.test(rib.who) && /Claim FREE demo\. Referred by Gary/.test(rib.sticky) && rib.pc === "Gary Test", JSON.stringify(rib));
  await ev(`scrollTo(0,0); return 1;`); await sleep(400); await viewShot("sample-rls-phone-top");
  await shot("rls-phone-partner-form-empty", "#request");
  await fill({ fName: "Bo Phone", fPhone: "7155550122", fEmail: "bo@realty.test", fListing: "https://mls.test/listing/998877" });
  await submit(); await waitDone(); s = await state();
  check("RLS partner phone: link only goes through, thank-you names the partner", s.done && /Gary will text you when your demo is ready/.test(s.doneText), s.doneText);
  await shot("rls-phone-partner-done", "#request");
  const c = await lastCrm("bo@realty.test");
  check("RLS partner phone: the lead is credited to the partner", c?.partner === "Gary Test" && c.demo === "yes" && c.photo_count === 0 && c.listing === "https://mls.test/listing/998877", JSON.stringify(c).slice(0, 400));
  check("RLS partner phone: no script errors", !errors.length, errors.join(" | "));
} catch (e) { check("RLS partner phone: ran", false, e.stack); }

// ---------- Reel Listing Studio, phone, partner link, photos only ----------
try {
  errors.length = 0; await clearCookies(); await phone(); await go(`${BASE}/r/${code}`);
  await fill({ fName: "Cy Photos", fPhone: "7155550133", fEmail: "cy@realty.test" });
  await setFiles([P(1), P(2), P(3), P(4)]); await settle();
  await shot("rls-phone-partner-photos", "#request");
  let s = await state();
  check("RLS partner phone: 4 photos fit in one row of thumbnails, no sideways scroll", s.thumbs === 4 && s.sw <= s.iw, JSON.stringify(s));
  await submit(); await waitDone(); s = await state();
  const c = await lastCrm("cy@realty.test");
  check("RLS partner phone: photos only goes through, credited, 4 photos", s.done && c?.partner === "Gary Test" && c.photo_count === 4 && !c.demo_link, JSON.stringify(c).slice(0, 300));
  check("RLS partner phone (photos): no script errors", !errors.length, errors.join(" | "));
} catch (e) { check("RLS partner phone photos: ran", false, e.stack); }

// ---------- Reel Business Studio, desktop, main page ----------
try {
  errors.length = 0; await clearCookies(); await desktop(); await go(BASE + "/business");
  await ev(`scrollTo(0,0); return 1;`); await sleep(400); await viewShot("sample-rbs-desktop-top");
  const ctas = await ev(`return [...document.querySelectorAll('a[href="#request"].btn')].filter(a=>!a.hasAttribute("data-pick")&&!a.hasAttribute("data-ask")).map(a=>a.textContent.trim());`);
  check("RBS desktop: the buttons say Claim FREE demo", ctas.length >= 3 && ctas.every(t => /FREE demo/i.test(t)), JSON.stringify(ctas));
  await fill({ fName: "Rosa Desk", fPhone: "7155550144", fEmail: "rosa@pizza.test", fBiz: "Rosa's Pizza" }); await submit();
  let s = await state();
  check("RBS desktop: without a post link or photos it asks for one", /social media post, or a few photos/.test(s.err) && !s.done, s.err);
  await ev(`document.getElementById("fInd").value="restaurant"; return 1;`);
  await fill({ fWeb: "https://www.instagram.test/p/Cx123/" });
  s = await state(); check("RBS desktop: typing the post link clears the note", s.err === "", s.err);
  await setFiles([P(7), P(8)]); await settle();
  await shot("rbs-desktop-form-filled", "#request");
  await submit(); await waitDone(); s = await state();
  check("RBS desktop: post link + 2 photos goes through", s.done, JSON.stringify(s));
  await shot("rbs-desktop-done", "#request");
  const c = await lastCrm("rosa@pizza.test"); const ph = c ? await photosOpen([c.photo_1, c.photo_2].filter(Boolean)) : [];
  check("RBS desktop: the CRM gets the business demo with post link, industry and 2 photos that open", c?.brand === "Reel Business Studio" && c.demo === "yes" && c.post_url === "https://www.instagram.test/p/Cx123/" && c.business_name === "Rosa's Pizza" && /industry-/.test(c.tags) && c.industry && c.photo_count === 2 && ph.every(p => p.status === 200), JSON.stringify(c).slice(0, 500));
  check("RBS desktop: no script errors", !errors.length, errors.join(" | "));
} catch (e) { check("RBS desktop: ran", false, e.stack); }

// ---------- Reel Business Studio, phone, partner link, 6 photos ----------
try {
  errors.length = 0; await clearCookies(); await phone(); await go(`${BASE}/business/r/${code}`);
  await ev(`scrollTo(0,0); return 1;`); await sleep(400); await viewShot("sample-rbs-phone-top");
  await ev(`scrollTo(0, document.querySelector(".hero").getBoundingClientRect().bottom + scrollY + 400); return 1;`); await sleep(700); await viewShot("sample-rbs-phone-sticky");
  let s = await state();
  check("RBS partner phone: no sideways scroll", s.sw <= s.iw, `${s.sw} > ${s.iw}`);
  await fill({ fName: "Sal Phone", fPhone: "7155550155", fEmail: "sal@salon.test" });
  await setFiles([P(1), P(2), P(3), P(4), P(5), P(6), P(7)]); await settle(); s = await state();
  check("RBS partner phone: up to 6 photos, the 7th is turned away with a note", s.thumbs === 6 && /Up to 6 photos/.test(s.note) && !s.add, JSON.stringify(s));
  await shot("rbs-phone-partner-photos", "#request");
  await submit(); await waitDone(); s = await state();
  const c = await lastCrm("sal@salon.test");
  check("RBS partner phone: photos only goes through, credited to the partner, 6 photos", s.done && /Gary will text you/.test(s.doneText) && c?.partner === "Gary Test" && c.photo_count === 6 && c.brand === "Reel Business Studio", JSON.stringify(c).slice(0, 300));
  await shot("rbs-phone-partner-done", "#request");
  const sticky = await ev(`return document.getElementById("stickyBtn").textContent;`);
  check("RBS partner phone: sticky button says Claim FREE demo with the partner", /Claim FREE demo\. Referred by Gary/.test(sticky), sticky);
  check("RBS partner phone: no script errors", !errors.length, errors.join(" | "));
} catch (e) { check("RBS partner phone: ran", false, e.stack); }

// ---------- the partner sees the requests (with photos) in Agency tools data ----------
try {
  const all = await call("/api/account/admin/leads");
  const cy = (all.leads || []).find(l => l.email === "cy@realty.test"), sal = (all.leads || []).find(l => l.email === "sal@salon.test");
  check("Leads list: demo requests show with photos and the partner", cy?.demo && cy.photos.length === 4 && cy.partner === "Gary Test" && sal?.photos.length === 6 && sal.brand === "rbs", JSON.stringify([cy, sal]).slice(0, 400));
} catch (e) { check("Leads list: ran", false, e.stack); }

save();
console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`);
chrome.kill(); srv.kill(); hook.close(); ws.close();
process.exit(0);
