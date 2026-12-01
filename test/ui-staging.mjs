// Browser test of the virtual staging screens (Chrome headless over the DevTools protocol, no packages).
// Runs the real server with a fake image service that returns known looks, then clicks through the Studio
// like an agent would and checks every step. Writes screenshots and report.json to UI_OUT.
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(DIR, "ui-fixtures"), PHOTOS = path.join(DIR, "fixtures");
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18950, FALP = 18951, CDP = 9333, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], problems = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 300) + ")" : ""}`); };

// ---------- fake image service: known looks per room ----------
const falCalls = []; let nreq = 0, livingCalls = 0; const jobs = {};
const fal = http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const send = (o, st = 200) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") {
    const j = JSON.parse(b), room = (String(j.prompt).match(/photo of an empty ([a-z ]+?)\./) || [])[1] || "?";
    let looks;
    if (room === "bedroom") looks = ["look-bed-good", "look-bed-bad"];
    else if (room === "living room") looks = livingCalls++ ? ["look-living-a", "look-living-b"] : ["look-bed-bad", "look-dining-a"];   // first try: both moved the room
    else if (room === "dining room") looks = ["look-dining-a", "look-dining-b"];
    else looks = ["look-dining-a", "look-dining-b"];      // anything else: looks that don't line up with the photo
    const id = "q" + (++nreq); jobs[id] = looks;
    falCalls.push({ url: req.url, room, aspect: j.aspect_ratio, num: j.num_images, res: j.resolution, fmt: j.output_format, img: String(j.image_urls?.[0]).slice(0, 23), imgLen: String(j.image_urls?.[0]).length, style: String(j.prompt).slice(0, 400), id });
    return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` });
  }
  let m;
  if ((m = req.url.match(/^\/st\/(q\d+)$/))) return send({ status: "COMPLETED" });
  if ((m = req.url.match(/^\/res\/(q\d+)$/))) return send({ images: jobs[m[1]].map(l => ({ url: `http://127.0.0.1:${FALP}/img/${l}.jpg` })) });
  if ((m = req.url.match(/^\/img\/([\w-]+)\.jpg$/))) { res.writeHead(200, { "content-type": "image/jpeg" }); return res.end(fs.readFileSync(path.join(FX, m[1] + ".jpg"))); }
  res.writeHead(404); res.end();
});
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));

// ---------- the real server ----------
const db = path.join(os.tmpdir(), `rls-ui-${process.pid}.db`);
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db, ADMIN_EMAILS: "owner@test.com", FAL_KEY: "fal-test", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "50", ALLOW_LOCAL_FETCH: "1" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stderr.on("data", d => process.stderr.write("[server] " + d));
await new Promise((res, rej) => { srv.stdout.on("data", d => { if (String(d).includes("Reel Listing Studio on")) res(); }); srv.on("exit", c => rej(new Error("server exited " + c))); });
const jar = {};
const api = async (p, body, as = "owner") => { const r = await fetch(BASE + p, { method: body ? "POST" : "GET", headers: { ...(body ? { "content-type": "application/json" } : {}), ...(jar[as] ? { cookie: jar[as] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get("set-cookie"); if (sc) jar[as] = sc.split(";")[0]; return r; };
await api("/api/account/signup", { email: "owner@test.com", password: "correct-horse-1", terms: true });

// ---------- Chrome ----------
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "chr-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--disable-features=Translate", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let page; for (let k = 0; k < 100 && !page; k++) { await sleep(200); try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find(t => t.type === "page"); } catch {} }
if (!page) throw new Error("Chrome didn't start");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const waiting = new Map(), events = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } else events.forEach(f => f(m)); };
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method} in 60s`)); }, 60000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
const step = s => console.log("STEP " + s);
const errors = [], netFails = [];
events.push(m => {
  if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 400));
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400) netFails.push(`${m.params.response.status} ${m.params.response.url.slice(0, 120)}`);
  if (m.method === "Network.loadingFailed" && !m.params.canceled) netFails.push(`failed ${m.params.errorText} ${m.params.type}`);
  if (m.method === "Page.javascriptDialogOpening") { console.log("page dialog:", m.params.type, m.params.message.slice(0, 200)); errors.push("unexpected page dialog: " + m.params.type + " " + m.params.message.slice(0, 120)); cdp("Page.handleJavaScriptDialog", { accept: true }).catch(() => {}); }
});
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable"); await cdp("DOM.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = async (body) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expr, label, ms = 30000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await ev(`return !!(${expr});`); } catch {} if (v) return true;
  if (Date.now() - t0 > ms) { check("waited for " + label, false, "timed out"); throw new Error("timed out: " + label); } await sleep(150); } };
const shot = async (name) => { const r = await cdp("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64")); };
const go = async (url) => { await cdp("Page.navigate", { url }); await sleep(500); await waitFor(`document.readyState==="complete"&&window.__LR&&window.__LR.vs`, "the Studio to load"); await sleep(800); };
const credits = () => ev(`return (await (await fetch("/api/me",{cache:"no-store"})).json()).user.credits;`);
const setFiles = async (sel, files) => { const { root } = await cdp("DOM.getDocument", { depth: 0 }); const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: sel }); await cdp("DOM.setFileInputFiles", { nodeId, files }); };
const dlgState = () => ev(`const L=window.__LR.vs.STG.looks; return {open:document.querySelector("#stageDlg").open, looks:[...document.querySelectorAll("#vsLooks button")].map(b=>({flag:b.classList.contains("flag"),pressed:b.getAttribute("aria-pressed"),label:b.getAttribute("aria-label")})), use:document.querySelector("#vsUse").hidden?null:document.querySelector("#vsUse").textContent, go:document.querySelector("#vsGo").textContent, empty:!document.querySelector("#vsEmpty").hidden, status:document.querySelector("#vsStatus").textContent, statusClass:document.querySelector("#vsStatus").className, room:document.querySelector("#vsRoom").value, style:(document.querySelector("#vsStyles [aria-checked=true]")||{}).dataset?.k, wait:!document.querySelector("#vsWait").hidden, before:!!document.querySelector("#vsBefore").getAttribute("src"), after:!document.querySelector("#vsAfter").hidden};`);
const tiles = () => ev(`return [...document.querySelectorAll("#pendingThumbs .pt")].map(t=>({staged:!!t.querySelector(".sb"), btn:(t.querySelector(".stg")||{}).textContent||null}));`);
const waitLooks = async (n, label) => { await waitFor(`document.querySelectorAll("#vsLooks button").length>=${n}&&document.querySelector("#vsWait").hidden`, label, 30000); await sleep(200); };

try {
  // sign up as an agent in the browser, then give the account 5 AI credits as the owner
  await go(BASE + "/studio");
  const su = await ev(`return (await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"agent@test.com",password:"correct-horse-1",terms:true})})).status;`);
  const gr = await api("/api/account/admin", { email: "agent@test.com", credits: 5 });
  check("Setup: an agent account with 5 AI credits", su === 200 && gr.status === 200, `${su} ${gr.status}`);
  await go(BASE + "/studio");
  check("Studio: staging shows up when the server has it", await ev(`return !!(await (await fetch("/api/health")).json()).staging;`));
  await shot("00-studio");

  // queue three empty rooms and two ordinary photos
  await ev(`const c=document.querySelector("#rightsOk"); if(c&&!c.checked) c.click(); return true;`);
  await setFiles("#autoFile", ["bed-empty.jpg", "dining-empty.jpg", "living-empty.jpg"].map(f => path.join(FX, f)).concat(["photo1.jpg", "photo2.jpg"].map(f => path.join(PHOTOS, f))));
  await waitFor(`document.querySelectorAll("#pendingThumbs .pt").length===5`, "five queued photos");
  let t = await tiles();
  check("Queued photos: every photo has a Stage button, with the hint", t.every(x => x.btn === "Stage") && await ev(`return /Tap Stage on a photo/.test(document.querySelector("#pendingThumbs").textContent);`), JSON.stringify(t));
  await ev(`window.__LR.vs.setPoll(120); return true;`);
  await ev(`document.querySelector("#pendingNote").scrollIntoView({block:"center"}); return true;`); await sleep(300); await shot("01-queued");

  step('1) bedroom');
  // 1) bedroom: one good look, one that moved the room
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[0].querySelector(".stg").click(); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open&&document.querySelector("#vsBefore").getAttribute("src")`, "the staging window with the photo");
  let d = await dlgState();
  check("Window: opens on the photo, guesses Bedroom from the file name, nothing staged yet", d.open && d.room === "bedroom" && d.before && !d.after && d.looks.length === 0 && /Stage this room · 1 AI credit/.test(d.go) && !d.empty, JSON.stringify(d));
  await ev(`document.querySelector('#vsStyles [data-k="coastal"]').click(); return true;`);
  await shot("02-window-before");
  await ev(`document.querySelector("#vsGo").click(); return true;`);
  await waitLooks(2, "the bedroom looks");
  d = await dlgState();
  const fb = falCalls.filter(c => c.room === "bedroom");
  check("Bedroom: 1 request for 2 looks at 2K in the photo's shape, coastal style", fb.length === 1 && fb[0].num === 2 && fb[0].res === "2K" && fb[0].aspect === "3:2" && fb[0].fmt === "jpeg" && fb[0].img === "data:image/jpeg;base64," && /coastal/.test(fb[0].style), JSON.stringify(fb));
  check("Bedroom: the good look is shown first, the one that moved the room is flagged", d.looks.length === 2 && !d.looks[0].flag && d.looks[1].flag && d.looks[0].pressed === "true" && d.use === "Use this look" && /1 look ready/.test(d.status), JSON.stringify(d));
  check("Bedroom: 1 credit used", await credits() === 4);
  await ev(`document.querySelector("#vsSlide").value=70; document.querySelector("#vsSlide").dispatchEvent(new Event("input")); return true;`);
  await shot("03-window-looks");
  await ev(`document.querySelectorAll("#vsLooks button")[1].click(); return true;`); await sleep(200);
  d = await dlgState();
  check("Bedroom: picking the flagged look warns and says Use it anyway", d.use === "Use it anyway" && /^This look may have changed the room/.test(d.status) && /warn/.test(d.statusClass), JSON.stringify(d));
  await shot("04-window-flagged");
  await ev(`document.querySelectorAll("#vsLooks button")[0].click(); return true;`); await sleep(150);
  d = await dlgState();
  check("Bedroom: going back to the good look clears the warning", d.use === "Use this look" && /^1 look ready/.test(d.status) && /ok/.test(d.statusClass), JSON.stringify(d));
  await ev(`document.querySelector("#vsUse").click(); return true;`); await sleep(400);
  t = await tiles();
  check("Bedroom: Use closes the window and the tile shows STAGED with Change", !(await dlgState()).open && t[0].staged && t[0].btn === "Change", JSON.stringify(t));

  step('phone-sized');
  // phone-sized window (agents stage from their phones)
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[0].querySelector(".stg").click(); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open`, "the window on a phone"); await sleep(500);
  d = await dlgState();
  check("Bedroom: reopening shows the look in use and offers Keep it empty", d.looks.length === 2 && /in use/.test(d.looks[0].label) && d.use === null && d.empty && /Try another look/.test(d.go), JSON.stringify(d));
  const fit = await ev(`const r=document.querySelector("#stageDlg").getBoundingClientRect(); return {w:r.width, right:r.right, vw:innerWidth, sw:document.querySelector("#stageDlg").scrollWidth, cw:document.querySelector("#stageDlg").clientWidth};`);
  check("Phone: the window fits the screen with no sideways scroll", fit.right <= fit.vw + 1 && fit.sw <= fit.cw + 1, JSON.stringify(fit));
  await shot("05-phone-window");
  await ev(`document.querySelector("#stageDlg").close(); return true;`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);

  step('2) living room');
  // 2) living room: both looks moved the room, so one free second try
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[2].querySelector(".stg").click(); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open&&document.querySelector("#vsBefore").getAttribute("src")`, "the living room window");
  d = await dlgState();
  check("Living room: room guessed, last style remembered (Coastal)", d.room === "living" && d.style === "coastal", JSON.stringify(d));
  await ev(`document.querySelector('#vsStyles [data-k="modern"]').click(); document.querySelector("#vsGo").click(); return true;`);
  await waitLooks(4, "the living room looks (with the free retry)");
  d = await dlgState();
  check("Living room: both first looks flagged, a free second try made 2 good ones, the first good one is shown", falCalls.filter(c => c.room === "living room").length === 2 && d.looks.length === 4 && d.looks[0].flag && d.looks[1].flag && !d.looks[2].flag && !d.looks[3].flag && d.looks[2].pressed === "true" && /2 looks ready/.test(d.status), JSON.stringify(d));
  check("Living room: the free try didn't use a credit (1 for the room)", await credits() === 3);
  await shot("06-window-living");
  await ev(`document.querySelector("#vsUse").click(); return true;`); await sleep(300);

  step('3) dining room');
  // 3) dining room: use, keep it empty, use again from the kept looks (no new credit)
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[1].querySelector(".stg").click(); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open&&document.querySelector("#vsBefore").getAttribute("src")`, "the dining window");
  await ev(`document.querySelector("#vsGo").click(); return true;`);
  await waitLooks(2, "the dining looks");
  await ev(`document.querySelector("#vsUse").click(); return true;`); await sleep(300);
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[1].querySelector(".stg").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "dining reopen");
  await ev(`document.querySelector("#vsEmpty").click(); return true;`); await sleep(300);
  t = await tiles();
  check("Dining: Keep it empty takes the staging off the tile, and its looks are kept (Pick look)", !t[1].staged && t[1].btn === "Pick look", JSON.stringify(t));
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[1].querySelector(".stg").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "dining reopen 2"); await sleep(200);
  d = await dlgState();
  check("Dining: reopening shows the 2 kept looks, ready to use again", d.looks.length === 2 && d.use === "Use this look", JSON.stringify(d));
  await ev(`document.querySelector("#vsUse").click(); return true;`); await sleep(300);
  check("Dining: 1 credit for the room, none for using a kept look again", await credits() === 2);
  t = await tiles();
  check("Queued photos: 3 staged, 2 not", t.filter(x => x.staged).length === 3 && !t[3].staged && !t[4].staged, JSON.stringify(t));
  await ev(`document.querySelector("#pendingNote").scrollIntoView({block:"center"}); return true;`); await sleep(300); await shot("07-queued-staged");
  const ov = await ev(`const hit=(a,b)=>a&&b&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom; const out=[];
    for(const t of document.querySelectorAll("#pendingThumbs .pt")){ const r=s=>{ const e=t.querySelector(s); return e?e.getBoundingClientRect():null; }, tile=t.getBoundingClientRect(), sb=r(".sb");
      if(!sb) continue; out.push({inside:sb.left>=tile.left&&sb.right<=tile.right&&sb.top>=tile.top&&sb.bottom<=tile.bottom, stg:hit(sb,r(".stg")), n:hit(sb,r(".n")), x:hit(sb,r(".x"))}); }
    return out;`);
  check("Queued photos: the STAGED badge is inside the tile and clear of the number, × and Change button", ov.length === 3 && ov.every(o => o.inside && !o.stg && !o.n && !o.x), JSON.stringify(ov));

  step('photos without a video');
  const fal0 = falCalls.length;
  // ===== staged rooms as photos, before any video is made =====
  // a download catcher: grabs the file a button would save, reads it, and counts the "Virtually Staged" labels drawn for it
  const grab = (clickJs, ext) => ev(`
    let cap=null, labels=0; const oc=HTMLAnchorElement.prototype.click, of=CanvasRenderingContext2D.prototype.fillText;
    HTMLAnchorElement.prototype.click=function(){ if(/\\.${ext}$/.test(this.download)){ cap={href:this.href,name:this.download}; return; } return oc.call(this); };
    CanvasRenderingContext2D.prototype.fillText=function(t,...a){ if(String(t)==="Virtually Staged") labels++; return of.call(this,t,...a); };
    ${clickJs}; for(let k=0;k<300&&!cap;k++) await new Promise(r=>setTimeout(r,100));
    HTMLAnchorElement.prototype.click=oc; CanvasRenderingContext2D.prototype.fillText=of;
    if(!cap) return null; const blob=await (await fetch(cap.href)).blob();
    const b64=await new Promise(r=>{ const fr=new FileReader(); fr.onload=()=>r(fr.result.split(",")[1]); fr.readAsDataURL(blob); });
    let names=[], dims=[];
    if("${ext}"==="zip"){ const z=await JSZip.loadAsync(blob); names=Object.keys(z.files); for(const n of names.filter(n=>n.endsWith(".jpg"))){ const bm=await createImageBitmap(await z.file(n).async("blob")); dims.push([bm.width,bm.height]); } }
    else { const bm=await createImageBitmap(blob); dims.push([bm.width,bm.height]); }
    return {name:cap.name, type:blob.type, size:blob.size, names, dims, labels, b64};`);
  const pend = await ev(`const b=document.querySelector("#pendStage"); return {hidden:b.hidden, text:document.querySelector("#pendStageText").textContent, btn:document.querySelector("#pendStageZip").textContent, hint:[...document.querySelectorAll("#pendingThumbs .pthint")].map(e=>e.textContent).join(" | ")};`);
  check("Photos: under the queued photos, a Download staged photos button says 3 rooms are staged, no video needed", !pend.hidden && /^3 rooms staged/.test(pend.text) && /no video needed/.test(pend.text) && pend.btn === "Download staged photos", JSON.stringify(pend));
  check("Photos: the tip under the photos says looks can be used in the video or downloaded as photos", /download them as photos/.test(pend.hint), pend.hint);
  const qz = await grab(`document.querySelector("#pendStageZip").click()`, "zip");
  if (qz) fs.writeFileSync(path.join(OUT, "queued-photos.zip"), Buffer.from(qz.b64, "base64"));
  const qjpg = qz ? qz.names.filter(n => n.endsWith(".jpg")) : [];
  check("Photos: before any video, the ZIP has 3 rooms, each original right before its labeled staged photo, plus the disclosure", qz && qjpg.length === 6 && qjpg.every((n, i) => i % 2 ? /-2-virtually-staged\.jpg$/.test(n) && n.slice(0, 3) === qjpg[i - 1].slice(0, 3) : /-1-original\.jpg$/.test(n)) && qz.names.includes("MLS-disclosure.txt") && qz.labels === 3, qz && JSON.stringify({names: qz.names, labels: qz.labels}));
  check("Photos: the staged photos are full size (at least 1000 px wide) and match their originals", qz && qz.dims.length === 6 && qz.dims.every(d => d[0] >= 1000) && [0, 2, 4].every(i => qz.dims[i][0] === qz.dims[i + 1][0] && qz.dims[i][1] === qz.dims[i + 1][1]), qz && JSON.stringify(qz.dims));
  check("Photos: files are named by room (bedroom, living room, dining room)", qz && /bedroom/.test(qjpg.join()) && /living-room/.test(qjpg.join()) && /dining/.test(qjpg.join()), qjpg.join(","));
  const qst = await ev(`return document.querySelector("#pendStageZipStatus").textContent;`);
  check("Photos: the Studio says it downloaded 3 rooms and spent nothing", /Downloaded 3 staged rooms/.test(qst) && await credits() === 2 && falCalls.length === fal0, qst + " credits=" + await credits() + " fal=" + falCalls.length);
  await ev(`document.querySelector("#pendStage").scrollIntoView({block:"center"}); return true;`); await sleep(300); await shot("07b-queued-download");

  // one photo straight from the staging window
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[2].querySelector(".stg").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "the living room window again"); await sleep(300);
  let dl = await ev(`const b=document.querySelector("#vsDl"); return {hidden:b.hidden, text:b.textContent};`);
  check("Window: a staged look offers Download photo", !dl.hidden && dl.text === "Download photo", JSON.stringify(dl));
  const one = await grab(`document.querySelector("#vsDl").click()`, "jpg");
  if (one) fs.writeFileSync(path.join(OUT, "15-download-photo.jpg"), Buffer.from(one.b64, "base64"));
  const dlAfter = await ev(`return {status:document.querySelector("#vsStatus").textContent, btn:document.querySelector("#vsDl").textContent, busy:document.querySelector("#vsDl").getAttribute("aria-busy"), open:document.querySelector("#stageDlg").open};`);
  check("Window: Download photo saves one labeled JPEG named for the room, at full size", one && /living-room-virtually-staged\.jpg$/.test(one.name) && one.type === "image/jpeg" && one.labels === 1 && one.dims[0][0] >= 1000, one && JSON.stringify({name: one.name, type: one.type, labels: one.labels, dims: one.dims}));
  check("Window: it says the photo downloaded, stays open and the button is ready again", /Photo downloaded/.test(dlAfter.status) && dlAfter.btn === "Download photo" && dlAfter.busy === "false" && dlAfter.open, JSON.stringify(dlAfter));
  await shot("14-window-download");
  await ev(`document.querySelectorAll("#vsLooks button")[0].click(); return true;`); await sleep(200);
  dl = await ev(`const b=document.querySelector("#vsDl"); return {hidden:b.hidden, text:b.textContent};`);
  check("Window: a flagged look says Download it anyway", !dl.hidden && dl.text === "Download it anyway", JSON.stringify(dl));
  await ev(`document.querySelectorAll("#vsLooks button")[2].click(); document.querySelector("#stageDlg").close(); return true;`); await sleep(200);
  check("Window: downloading changed nothing in the queue, the credits or the AI calls", (await tiles()).filter(x => x.staged).length === 3 && await credits() === 2 && falCalls.length === fal0);

  // on a phone
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400);
  await ev(`document.documentElement.style.scrollBehavior="auto"; document.querySelector("#pendStage").scrollIntoView({block:"center",behavior:"instant"}); return true;`); await sleep(400);
  const pw = await ev(`const b=document.querySelector("#pendStageZip").getBoundingClientRect(); return {over:document.documentElement.scrollWidth>innerWidth+1, w:Math.round(b.width), right:Math.round(b.right)};`);
  check("Phone: the Download staged photos row fits the screen", !pw.over && pw.right <= 390, JSON.stringify(pw));
  await shot("07c-phone-queued-download");
  await ev(`document.querySelectorAll("#pendingThumbs .pt")[0].querySelector(".stg").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "the bedroom window on a phone"); await sleep(400);
  await ev(`document.querySelector("#vsDl").scrollIntoView({block:"center",behavior:"instant"}); return true;`); await sleep(300); await shot("14b-phone-window-download");
  await ev(`document.querySelector("#stageDlg").close(); return true;`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);

  step('build the video');
  // build the video (no AI motion, no render: this checks the shots and frames)
  await ev(`const S=window.__LR.S; S.o.clips=0; S.o.autoRender=false; document.querySelector("#go").click(); return true;`);
  await waitFor(`/Shots are ready|Done!/.test(document.querySelector("#goStatus").textContent)`, "the shots to be built", 60000);
  const built = await ev(`const S=window.__LR.S; return S.photos.map(p=>({staged:window.__LR.vs.vsIs(p), w:p.staged?p.staged.width:0, cap:p.caption, kind:p.kind, style:p.vs&&p.vs.style, room:p.vs&&p.vs.room}));`);
  check("Video: built from all 5 photos, the 3 rooms use their staged looks", built.length === 5 && built.filter(b => b.staged).length === 3, JSON.stringify(built));
  const cards = await ev(`return [...document.querySelectorAll("#photos .ph")].map(e=>({badge:!!e.querySelector(".ph-badge.st"), btn:(e.querySelector(".ph-stage")||{}).textContent||null}));`);
  check("Shots: staged rooms show the STAGED badge and Staged · compare or change; other rooms offer staging, exteriors don't", cards.every((c, i) => built[i].staged ? c.badge && c.btn === "Staged · compare or change" : !c.badge && c.btn === (built[i].kind === "ext" ? null : "Stage this room (AI)")) && cards.some(c => c.btn === "Stage this room (AI)"), JSON.stringify(cards) + " " + JSON.stringify(built.map(b => b.kind)));
  const box = await ev(`const b=document.querySelector("#stageBox"); return {hidden:b.hidden, text:document.querySelector("#stageBoxText").textContent, zip:!document.querySelector("#stageZip").disabled};`);
  check("Results: the MLS box says 3 rooms are staged and offers the ZIP", !box.hidden && /^3 rooms are virtually staged/.test(box.text) && box.zip, JSON.stringify(box));
  await ev(`document.querySelector("#photos").scrollIntoView({block:"start"}); return true;`); await sleep(300); await shot("08-shots");

  step('the label on every');
  // the label on every staged frame (also in MLS mode), never on the others
  const frames = await ev(`
    const L=window.__LR, segs=L.SEGS, seen=[]; const orig=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(t,...a){ if(this.canvas&&this.canvas.id==="cv") seen.push(String(t)); return orig.call(this,t,...a); };
    const out=[]; const shoot=(s,f)=>{ seen.length=0; L.renderFrame(s.start+s.dur*f); return seen.includes("VIRTUALLY STAGED"); };
    for(const s of segs){ if(!s.img||!(s.type==="photo"||s.type==="intro")) continue; out.push({type:s.type, staged:L.vs.vsIs(s.img), label:shoot(s,.5)}); }
    const st=segs.find(s=>s.img&&L.vs.vsIs(s.img)&&s.type==="photo"), pl=segs.find(s=>s.img&&!L.vs.vsIs(s.img)&&s.type==="photo");
    L.renderFrame(st.start+st.dur*.5); const a=document.querySelector("#cv").toDataURL("image/jpeg",.88);
    L.renderFrame(pl.start+pl.dur*.5); const b=document.querySelector("#cv").toDataURL("image/jpeg",.88);
    const brand=L.S.o.brand; L.S.o.brand="mls"; L.build(); const sm=L.SEGS.find(s=>s.img&&L.vs.vsIs(s.img)&&s.type==="photo"); seen.length=0; L.renderFrame(sm.start+sm.dur*.5);
    const mlsLabel=seen.includes("VIRTUALLY STAGED"), c=document.querySelector("#cv").toDataURL("image/jpeg",.88); L.S.o.brand=brand; L.build(); L.renderFrame(0);
    CanvasRenderingContext2D.prototype.fillText=orig; return {out, a, b, c, mlsLabel, gl:L.glOK()};`);
  for (const [k, n] of [["a", "09-frame-staged"], ["b", "10-frame-plain"], ["c", "11-frame-staged-mls"]]) fs.writeFileSync(path.join(OUT, n + ".jpg"), Buffer.from(frames[k].split(",")[1], "base64"));
  check("Video: every staged shot carries VIRTUALLY STAGED, no other shot does", frames.out.length >= 5 && frames.out.every(f => f.label === f.staged), JSON.stringify(frames.out) + " gl=" + frames.gl);
  check("Video: the label stays in the MLS (unbranded) version", frames.mlsLabel);

  step('the MLS ZIP');
  // the MLS ZIP: original first, then the labeled staged photo, then the disclosure
  const zip = await ev(`
    let cap=null; const oc=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){ if(/\\.zip$/.test(this.download)){ cap={href:this.href,name:this.download}; return; } return oc.call(this); };
    document.querySelector("#stageZip").click(); for(let k=0;k<200&&!cap;k++) await new Promise(r=>setTimeout(r,100)); HTMLAnchorElement.prototype.click=oc;
    if(!cap) return null; const blob=await (await fetch(cap.href)).blob(); const z=await JSZip.loadAsync(blob); const names=Object.keys(z.files);
    const b64=await new Promise(r=>{ const fr=new FileReader(); fr.onload=()=>r(fr.result.split(",")[1]); fr.readAsDataURL(blob); });
    return {name:cap.name, names, text:await z.file("MLS-disclosure.txt").async("string"), b64, status:document.querySelector("#stageZipStatus").textContent};`);
  if (zip) fs.writeFileSync(path.join(OUT, "mls-photos.zip"), Buffer.from(zip.b64, "base64"));
  const pairs = zip ? zip.names.filter(n => n.endsWith(".jpg")) : [];
  check("ZIP: 3 rooms, each original right before its staged photo, plus the disclosure", zip && pairs.length === 6 && pairs.every((n, i) => i % 2 ? /-2-virtually-staged\.jpg$/.test(n) && n.slice(0, 3) === pairs[i - 1].slice(0, 3) : /-1-original\.jpg$/.test(n)) && zip.names.includes("MLS-disclosure.txt"), zip && JSON.stringify(zip.names) + " " + zip.name);
  check("ZIP: the disclosure text names each room and the listing-remarks line", zip && /Some photos have been virtually staged/.test(zip.text) && (zip.text.match(/Original:/g) || []).length === 3 && /Coastal style/.test(zip.text) && /Modern style/.test(zip.text), zip && zip.text.slice(0, 200));
  check("ZIP: the Studio says it downloaded 3 rooms", zip && /Downloaded 3 staged rooms/.test(zip.status), zip && zip.status);

  step('a built shot: keep');
  // a built shot: keep it empty, then put the look back, without spending
  const li = built.findIndex(b => b.room === "living");
  await ev(`document.querySelectorAll("#photos .ph")[${li}].querySelector(".ph-stage").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "a shot's staging window"); await sleep(300);
  d = await dlgState();
  check("Shot: reopening a staged shot shows its looks and Keep it empty", d.looks.length === 4 && d.empty, JSON.stringify(d));
  await ev(`document.querySelector("#vsEmpty").click(); return true;`);
  await waitFor(`!document.querySelector("#stageDlg").open&&/^2 rooms/.test(document.querySelector("#stageBoxText").textContent)`, "the shot to go back to empty");
  let after = await ev(`return {staged:window.__LR.S.photos.filter(p=>window.__LR.vs.vsIs(p)).length, box:document.querySelector("#stageBoxText").textContent};`);
  check("Shot: Keep it empty turns the shot back to the empty room", after.staged === 2 && /^2 rooms/.test(after.box), JSON.stringify(after));
  await ev(`document.querySelectorAll("#photos .ph")[${li}].querySelector(".ph-stage").click(); return true;`); await waitFor(`document.querySelector("#stageDlg").open`, "reopen shot"); await sleep(200);
  await ev(`const b=[...document.querySelectorAll("#vsLooks button")]; b[3].click(); return true;`); await sleep(150);
  await ev(`document.querySelector("#vsUse").click(); return true;`);
  await waitFor(`!document.querySelector("#stageDlg").open&&/^3 rooms/.test(document.querySelector("#stageBoxText").textContent)`, "the shot to be staged again");
  after = await ev(`return {staged:window.__LR.S.photos.filter(p=>window.__LR.vs.vsIs(p)).length, box:document.querySelector("#stageBoxText").textContent};`);
  check("Shot: picking another kept look stages it again, no credit used", after.staged === 3 && await credits() === 2, JSON.stringify(after));

  step('a built shot that');
  // a built shot that isn't an empty room: looks that don't line up are flagged, one free retry, then Use it anyway is offered
  const pi = built.findIndex(b => !b.staged && b.kind !== "ext");
  await ev(`document.querySelectorAll("#photos .ph")[${pi}].querySelector(".ph-stage").click(); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open&&document.querySelector("#vsBefore").getAttribute("src")`, "an ordinary shot's window");
  await ev(`document.querySelector("#vsGo").click(); return true;`);
  await waitLooks(4, "looks for the ordinary shot");
  d = await dlgState();
  check("Shot: when every look moves the room, all are flagged and the warning stays", d.looks.length === 4 && d.looks.every(l => l.flag) && d.use === "Use it anyway" && /^These looks may have changed the room/.test(d.status), JSON.stringify(d));
  check("Shot: that cost 1 credit (the second try was free)", await credits() === 1);
  await shot("12-window-all-flagged");
  await ev(`document.querySelector("#stageDlg").close(); return true;`);
  const still = await ev(`return window.__LR.vs.vsIs(window.__LR.S.photos[${pi}]);`);
  check("Shot: closing without Use leaves the photo as it was", still === false);

  step('full-size photos');
  // full-size listing photos: the framing check on real looks, and the upload stays under the server's cap
  const HD = path.join(OUT, "hd"), hdNames = fs.existsSync(HD) ? fs.readdirSync(HD).filter(f => f.endsWith(".jpg")).sort() : [];
  check("Full-size: the test photos downloaded", hdNames.length === 24, hdNames.join(","));
  await ev(`const i=document.createElement("input"); i.type="file"; i.multiple=true; i.id="hdIn"; i.hidden=true; document.body.append(i); return true;`);
  await setFiles("#hdIn", hdNames.map(f => path.join(HD, f)));
  const hd = await ev(`const V=window.__LR.vs, F={}; for(const f of document.querySelector("#hdIn").files) F[f.name.replace(".jpg","")]=f;
    const canv=async n=>{ const b=await createImageBitmap(F[n]), k=Math.min(1,3000/Math.max(b.width,b.height)), c=document.createElement("canvas"); c.width=Math.round(b.width*k); c.height=Math.round(b.height*k); const g=c.getContext("2d"); g.imageSmoothingQuality="high"; g.drawImage(b,0,0,c.width,c.height); return c; }, out={pairs:[],sizes:{}};
    for(const room of ["living","bedroom","dining","basement"]){
      const e=await canv(room+"-empty"), crop=V.vsCrop(e); out.sizes[room]={w:e.width,h:e.height,crop:crop.canvas.width+"x"+crop.canvas.height,aspect:crop.aspect,len:V.vsJpeg(crop.canvas).length};
      for(const n of Object.keys(F).filter(k=>k.startsWith(room+"-")&&k!==room+"-empty").concat(room==="bedroom"?["caught-bedroom"]:[])){
        const c=await canv(n), r=V.vsFraming(crop.canvas,c); out.pairs.push({n,ok:r.ok,ncc:+(r.ncc||0).toFixed(3),rec:+(r.rec||0).toFixed(3),line:r.line,w:c.width,h:c.height}); } }
    // worst case: a photo that is pure noise, the hardest kind to compress
    const z=Object.assign(document.createElement("canvas"),{width:3000,height:2000}), g=z.getContext("2d"), im=g.createImageData(3000,2000); for(let k=0;k<im.data.length;k++) im.data[k]=(k%4===3)?255:(Math.random()*256)|0; g.putImageData(im,0,0);
    const zc=V.vsCrop(z); out.noise={len:V.vsJpeg(zc.canvas).length, at90:zc.canvas.toDataURL("image/jpeg",.9).length};
    return out;`);
  console.log("full-size:", JSON.stringify(hd));
  // three real looks changed the room: one redrew the bedroom, one closed the dining room's hallway opening,
  // one moved the basement's right wall in and added a curved ceiling; the other 17 kept the room
  const BAD = ["caught-bedroom", "dining-v3-1", "basement-v3-1"];
  const bad = hd.pairs.filter(p => BAD.includes(p.n)), good = hd.pairs.filter(p => !BAD.includes(p.n));
  for (const p of hd.pairs) console.log(`  ${p.ok ? "pass" : "FLAG"} ${p.n} ncc=${p.ncc} rec=${p.rec} line=${p.line}`);
  check("Full-size: every good look passes the framing check", good.length === 17 && good.every(p => p.ok), JSON.stringify(good.filter(p => !p.ok)));
  check("Full-size: the three looks that changed the room are flagged", bad.length === 3 && bad.every(p => !p.ok), JSON.stringify(bad));
  check("Full-size: each photo is sent at 2048 px in its own shape, under the cap", Object.values(hd.sizes).every(z => z.crop === "2048x1365" && z.aspect === "3:2" && z.len < 5.2e6), JSON.stringify(hd.sizes));
  check("Full-size: even a photo of pure noise is saved small enough to send", hd.noise.len <= 5.2e6, JSON.stringify(hd.noise));
  // stage a full-size photo for real (uses the last credit)
  const before = falCalls.length;
  await ev(`await window.__LR.vs.vsOpen({file:[...document.querySelector("#hdIn").files].find(f=>f.name==="basement-empty.jpg")}); return true;`);
  await waitFor(`document.querySelector("#stageDlg").open&&document.querySelector("#vsBefore").getAttribute("src")`, "the full-size photo's window");
  d = await dlgState();
  await ev(`document.querySelector("#vsGo").click(); return true;`);
  await waitLooks(2, "looks for the full-size photo");
  const big = falCalls.slice(before);
  const d2 = await dlgState();
  check("Full-size: a real-size basement photo is accepted and staged (room guessed: basement)", d.room === "basement" && big.length >= 1 && big[0].room === "finished basement" && big[0].img === "data:image/jpeg;base64," && big[0].imgLen > 200000 && big[0].imgLen < 5.2e6 && d2.looks.length >= 2 && !/bad/.test(d2.statusClass), JSON.stringify({ room: d.room, calls: big.map(c => ({ room: c.room, len: c.imgLen })), status: d2.status }));
  await ev(`document.querySelector("#stageDlg").close(); return true;`);

  step('out of credits');
  // out of credits: the plans window opens instead of a request
  await api("/api/account/admin", { email: "agent@test.com", credits: -100 });     // takes the rest away
  await sleep(2500);     // the Studio saves the session a moment after each change
  step("reload");
  await go(BASE + "/studio");
  step("restore");
  await waitFor(`/Restored your last session/.test(document.querySelector("#goStatus").textContent)`, "the session to restore", 60000);
  const rs = await ev(`const L=window.__LR; return {n:L.S.photos.length, staged:L.S.photos.filter(p=>L.vs.vsIs(p)).length, list:L.vs.vsList().map(p=>({style:p.vs.style, room:p.vs.room, before:p.vs.before instanceof Blob})), box:document.querySelector("#stageBoxText").textContent, hidden:document.querySelector("#stageBox").hidden};`);
  check("Restore: after a reload the 3 staged rooms come back with their originals", rs.n === 5 && rs.staged === 3 && rs.list.every(x => x.before) && /^3 rooms/.test(rs.box) && !rs.hidden, JSON.stringify(rs));
  const fr2 = await ev(`const L=window.__LR, seen=[], orig=CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText=function(t,...a){ seen.push(String(t)); return orig.call(this,t,...a); };
    const s=L.SEGS.find(s=>s.img&&L.vs.vsIs(s.img)&&s.type==="photo"); L.renderFrame(s.start+s.dur*.5); CanvasRenderingContext2D.prototype.fillText=orig; return seen.includes("VIRTUALLY STAGED");`);
  check("Restore: restored staged shots still carry the label", fr2);
  const ui = await ev(`const i=[...document.querySelectorAll("#photos .ph")].findIndex(e=>e.querySelector(".ph-stage")&&!e.querySelector(".ph-badge.st")); document.querySelectorAll("#photos .ph")[i].querySelector(".ph-stage").click(); await new Promise(r=>setTimeout(r,600)); document.querySelector("#vsGo").click(); await new Promise(r=>setTimeout(r,800)); return {plans:document.querySelector("#plansDlg").open, n:${falCalls.length}};`);
  check("No credits: pressing Stage opens the buy-more window and sends nothing", ui.plans && falCalls.length === ui.n && await credits() === 0, JSON.stringify(ui));
  await shot("13-no-credits");

  // ===== the offer page: staging is in the packages, the FAQ and the chat, and nothing breaks =====
  step("offer page");
  const offerShot = async (name, sel, block = "start") => { await ev(`document.documentElement.style.scrollBehavior="auto"; document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:${JSON.stringify(block)},behavior:"instant"}); return true;`); await sleep(900); await shot(name); };
  for (const [w, h, mob, tag] of [[1280, 900, false, "desk"], [390, 844, true, "phone"]]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mob ? 2 : 1, mobile: mob });
    await cdp("Page.navigate", { url: BASE + "/agents" }); await sleep(500);
    await waitFor(`document.readyState==="complete"&&document.querySelector("#pricing .plans")`, "the offer page to load", 30000); await sleep(1200);
    await ev(`document.querySelectorAll(".reveal,[data-reveal]").forEach(e=>e.classList.add("in","on","shown")); return true;`);
    const o = await ev(`const t=s=>[...document.querySelectorAll(s)].map(e=>e.textContent.replace(/\\s+/g," ").trim());
      return { gets:t("ul.spec li"), social:t('[data-pkg="social"] li'), launch:t('[data-pkg="launch"] li'), reel:t('[data-pkg="reel"] li'), addons:t(".addons")[0], faq:t(".faq summary"), fake:t(".faq details")[0], rows:t(".tbl tbody th"),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1, footer:t("footer p").find(x=>/Motion is created/.test(x))||"", hero:t(".hero .lede")[0]||"" };`);
    if (tag === "desk") {
      check("Offer: What you get lists virtual staging and the staged MLS photos (10 items, even grid)", o.gets.length === 10 && o.gets.some(x => /^Virtual staging/.test(x)) && o.gets.some(x => /^Staged photos for the MLS/.test(x)), JSON.stringify(o.gets.slice(-3)));
      check("Offer: Social Pack has 3 staged rooms, Full Launch 5, Listing Reel none", o.social.includes("Up to 3 empty rooms virtually staged") && o.launch.includes("Up to 5 empty rooms virtually staged") && !o.reel.some(x => /stag/i.test(x)), JSON.stringify([o.social, o.launch]));
      check("Offer: staging is an add-on, has its own FAQ and a comparison row", /virtual staging for empty rooms/.test(o.addons) && o.faq.includes("Can you stage empty rooms?") && o.rows.includes("Empty rooms"), o.addons);
      check("Offer: the old 'no virtual furniture' and 'Nothing added' claims are gone and the footer says staging is labeled", !/Nothing added/.test(o.hero) && /never changes/.test(o.hero) && !/no virtual furniture/i.test(o.fake) && /Virtually staged/.test(o.fake) && /always labeled/.test(o.footer), o.fake.slice(0, 200));
    }
    check(`Offer (${tag}): nothing runs off the side of the page`, !o.overflowX);
    await offerShot(`20-offer-${tag}-gets`, "ul.spec", mob ? "start" : "center");
    if (mob) { await ev(`window.scrollBy(0, 560); return true;`); await sleep(500); await shot(`20-offer-${tag}-gets-2`); }
    await offerShot(`21-offer-${tag}-social`, '[data-pkg="social"]', mob ? "start" : "start");
    if (!mob) { await ev(`window.scrollBy(0, 300); return true;`); await sleep(500); await shot(`21-offer-${tag}-plans-low`); }
    if (mob) await offerShot(`22-offer-${tag}-launch`, '[data-pkg="launch"]', "start");
    await offerShot(`23-offer-${tag}-table`, ".tbl", "start");
    await ev(`const d=[...document.querySelectorAll(".faq details")]; d[0].open=true; d.find(x=>/stage empty/.test(x.textContent)).open=true; return true;`);
    await offerShot(`24-offer-${tag}-faq`, ".faq", "start");
  }
  // the chat's offline answers (used when the assistant is busy)
  const chat = await ev(`const s=[...document.scripts].map(x=>x.textContent).find(x=>/var FAQ=\\[/.test(x)); const m=s.match(/var FAQ=\\[([\\s\\S]*?)\\n  \\];/); const FAQ=eval("["+m[1]+"]");
    const local=q=>{ for(const f of FAQ){ if(f[0].test(q)&&(!f[1]||f[1].test(q))) return f[2]; } return ""; };
    return { stage: local("Can you stage empty rooms?"), insta: local("Can I post it on Instagram?"), fake: local("Is it misleading to buyers?"), chip: [...document.querySelectorAll("#qaChips button")].map(b=>b.textContent) };`);
  check("Offer chat: staging questions get the staging answer, Instagram doesn't, and 'misleading' mentions the label", /^We furnish empty rooms/.test(chat.stage) && /post anywhere/.test(chat.insta) && /Virtually staged/.test(chat.fake), JSON.stringify(chat).slice(0, 300));
} catch (e) {
  check("the walk-through finished", false, e.stack || e.message);
  try { await shot("99-where-it-stopped"); } catch {}
} finally {
  const ignore = /connect\.facebook\.net|facebook\.com\/tr|favicon/;
  const real = errors.filter(e => !ignore.test(e));
  check("No JavaScript errors in the page", real.length === 0, real.join(" | "));
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors, netFails, falCalls }, null, 2));
  console.log("network notes:", netFails.slice(0, 30).join(" | "));
  const failed = results.filter(r => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  try { ws.close(); } catch {} chrome.kill(); srv.kill(); fal.close();
  process.exit(failed ? 1 : 0);
}
