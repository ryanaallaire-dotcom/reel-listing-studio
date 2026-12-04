// Browser test: photos added in step 1 (Grabber ZIP, files) show in Fine-tune with room labels, and bigger videos (up to 40 photos).
// Chrome headless over the DevTools protocol, the real server, a fake AI video service and a fake Claude API.
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(DIR, "ui-photos-fixtures");
const PHOTOS = fs.readdirSync(path.join(FX, "photos")).sort().map(f => path.join(FX, "photos", f));
const OUT = path.resolve(process.env.UI_OUT || path.join(os.tmpdir(), "ui-out")); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18960, FALP = 18961, AIP = 18962, CDP = 9334, BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], timings = {};
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail).slice(0, 600) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + String(detail).slice(0, 400) + ")" : ""}`); };
const save = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, results, timings, falClips, aiCalls }, null, 2));

// ---------- fake AI video service: every clip is a 5 s moving test clip ----------
let falClips = 0; const CLIP = fs.readFileSync(path.join(FX, "clip.mp4"));
const fal = http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const send = (o, st = 200) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") { const id = "c" + (++falClips); return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` }); }
  let m;
  if ((m = req.url.match(/^\/st\/(c\d+)$/))) return send({ status: "COMPLETED" });
  if ((m = req.url.match(/^\/res\/(c\d+)$/))) return send({ video: { url: `http://127.0.0.1:${FALP}/v/${m[1]}.mp4` } });
  if (/^\/v\/c\d+\.mp4$/.test(req.url)) { res.writeHead(200, { "content-type": "video/mp4", "content-length": CLIP.length }); return res.end(CLIP); }
  res.writeHead(404); res.end();
});
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));

// ---------- fake Claude API: labels "AI Label 1..n", everything indoors, nothing that moves ----------
let aiCalls = 0;
const ai = http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c; aiCalls++;
  const j = JSON.parse(b), n = (j.messages?.[0]?.content || []).filter(c => c.type === "image").length;
  const base = aiCalls * 100, labels = Array.from({ length: n }, (_, i) => `AI Label ${base + i + 1}`);
  const text = n ? JSON.stringify({ labels, kinds: labels.map(() => "int"), live: labels.map(() => []), movers: labels.map(() => ""), order: labels.map((_, i) => i + 1) })
    : JSON.stringify({ caption: "Test caption" });
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn" }));
});
await new Promise(r => ai.listen(AIP, "127.0.0.1", r));

// ---------- the real server ----------
const db = path.join(os.tmpdir(), `rls-ui-photos-${process.pid}.db`);
const srv = spawn(process.execPath, ["server.js"], { cwd: path.join(DIR, ".."), env: { ...process.env, PORT: String(PORT), DB_PATH: db, ADMIN_EMAILS: "owner@test.com", FAL_KEY: "fal-test", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "50", ALLOW_LOCAL_FETCH: "1", ANTHROPIC_API_KEY: "sk-test", ANTHROPIC_BASE: `http://127.0.0.1:${AIP}` }, stdio: ["ignore", "pipe", "pipe"] });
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
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const tm = setTimeout(() => { waiting.delete(id); rej(new Error(`no answer to ${method} in 120s`)); }, 120000);
  waiting.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
const step = s => console.log("STEP " + s);
const errors = [];
events.push(m => {
  if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 400));
  if (m.method === "Page.javascriptDialogOpening") { errors.push("unexpected page dialog: " + m.params.type + " " + m.params.message.slice(0, 120)); cdp("Page.handleJavaScriptDialog", { accept: true }).catch(() => {}); }
});
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("DOM.enable");
const desktop = () => cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const phone = async () => { await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); };
await desktop();
const ev = async (body) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{ ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (expr, label, ms = 30000) => { const t0 = Date.now(); for (;;) { let v = false; try { v = await ev(`return !!(${expr});`); } catch {} if (v) return true;
  if (Date.now() - t0 > ms) { check("waited for " + label, false, "timed out"); throw new Error("timed out: " + label); } await sleep(250); } };
const shot = async (name, full = false) => { const r = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: full }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64")); };
const go = async (url) => { await cdp("Page.navigate", { url }); await sleep(600); await waitFor(`document.readyState==="complete"&&window.__LR&&window.__LR.S`, "the Studio to load"); await sleep(1200); };
const credits = () => ev(`return (await (await fetch("/api/me",{cache:"no-store"})).json()).user.credits;`);
const setFiles = async (sel, files) => { const { root } = await cdp("DOM.getDocument", { depth: 0 }); const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: sel }); await cdp("DOM.setFileInputFiles", { nodeId, files }); };
const noSideways = () => ev(`return {sw:document.documentElement.scrollWidth, iw:window.innerWidth};`);
const scrollTo = (sel, block = "start") => ev(`const e=document.querySelector(${JSON.stringify(sel)}); if(e) e.scrollIntoView({block:${JSON.stringify(block)}}); return !!e;`);
const queued = () => ev(`return [...document.querySelectorAll("#photos .ph.queued")].map(c=>({n:c.querySelector(".ph-badge").textContent, label:c.querySelector("input").value, img:!!c.querySelector("img")}));`);
const pendingNames = () => ev(`return window.__LR.PENDING.map(f=>f.name);`);
const typeLabel = (i, text) => ev(`const inp=document.querySelectorAll("#photos .ph.queued input")[${i}]; inp.focus(); inp.value=${JSON.stringify(text)}; inp.dispatchEvent(new Event("input",{bubbles:true})); return true;`);
const pressCtl = (i, a) => ev(`document.querySelectorAll("#photos .ph.queued")[${i}].querySelector('[data-a="${a}"]').click(); return true;`);
const setCount = n => ev(`const s=document.querySelector("#count"); s.value="${n}"; s.dispatchEvent(new Event("change",{bubbles:true})); return s.value;`);
const waitBuilt = async (label, ms) => { const t0 = Date.now(); await waitFor(`document.querySelector("#go").disabled`, label + " to start", 20000);
  await waitFor(`!document.querySelector("#go").disabled`, label + " to finish", ms); timings[label] = Math.round((Date.now() - t0) / 1000); };
const built = () => ev(`const S=window.__LR.S; return {n:S.photos.length, sample:S.photos.filter(p=>p.sample).length, clips:S.photos.filter(p=>p.aiClip).length, caps:S.photos.map(p=>p.caption), userCap:S.photos.filter(p=>p.userCap).map(p=>p.caption), left:S.left.length,
  total:Math.round(window.__LR.TOTAL*10)/10, status:document.querySelector("#goStatus").textContent, statusClass:document.querySelector("#goStatus").className,
  render:(document.querySelector("#heroRenders")||{}).textContent||"", renders:[...document.querySelectorAll("#renders .small, #heroRenders .small")].map(x=>x.textContent).join(" | "),
  lenNote:document.querySelector("#lenNote").hidden?"":document.querySelector("#lenNote").textContent, pipe:[...document.querySelectorAll("#pipe li")].map(l=>l.dataset.s+":"+l.className+":"+l.querySelector("small").textContent).join(" ; ")};`);

try {
  // ---------- setup: an agent with 60 AI credits ----------
  await go(BASE + "/studio");
  const su = await ev(`return (await fetch("/api/account/signup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:"agent@test.com",password:"correct-horse-1",terms:true})})).status;`);
  const gr = await api("/api/account/admin", { email: "agent@test.com", credits: 60 });
  check("Setup: an agent account with 60 AI credits", su === 200 && gr.status === 200, `${su} ${gr.status}`);
  await go(BASE + "/studio");
  check("Setup: AI motion and AI labels are on for this server", await ev(`const h=await (await fetch("/api/health")).json(); return !!(h.clips&&h.ai);`), "");
  const opts = await ev(`return [...document.querySelectorAll("#count option")].map(o=>o.value+"="+o.textContent);`);
  check("Step 2: 'Photos in your video' offers 8 to 40 photos, 12 is the standard and selected", opts.length === 9 && opts.at(-1) === "40=Up to 40 photos" && await ev(`return document.querySelector("#count").value;`) === "12", opts.join(", "));
  check("Step 2: the 12-photo note says 1 credit per photo", /1 credit per photo, so up to 12 credits/.test(await ev(`return document.querySelector("#countNote").textContent;`)), await ev(`return document.querySelector("#countNote").textContent;`));
  await scrollTo("#countRow", "center"); await sleep(300); await shot("01-desktop-count-row");

  // ---------- Grabber-style photos: queued in step 1 ----------
  step("queue 40 photos");
  await ev(`const c=document.querySelector("#rightsOk"); if(c&&!c.checked) c.click(); return true;`);
  await setFiles("#autoFile", PHOTOS);
  await waitFor(`document.querySelectorAll("#pendingThumbs .pt").length===40`, "40 queued photos");
  await sleep(500);
  const pend = await ev(`return {btn:!document.querySelector("#pendingLabels").hidden, btnText:document.querySelector("#pendingLabels").textContent, warn:document.querySelector("#pendingThumbs").textContent};`);
  check("Step 1: an 'Edit room labels' button shows next to the queued photos", pend.btn && pend.btnText === "Edit room labels", JSON.stringify(pend));
  check("Step 1: over-the-limit warning points to the bigger sizes", /You have 40/.test(pend.warn) && /pick a bigger size/.test(pend.warn), pend.warn.slice(0, 300));
  let q = await queued();
  const ft = await ev(`return {note:document.querySelector("#queuedNote").hidden?"":document.querySelector("#queuedNote").textContent, hint:!document.querySelector("#shotsHint").hidden, samples:document.querySelectorAll("#photos .ph:not(.queued)").length, left:!document.querySelector("#leftWrap").hidden};`);
  check("Fine-tune Shots: shows the 40 queued photos (not the sample house), each with a room label box", q.length === 40 && q.every(c => c.img) && ft.samples === 0 && q[0].n === "01" && q[39].n === "40", JSON.stringify(ft) + " " + q.length);
  check("Fine-tune Shots: explains the photos are waiting and that labels are optional", /These are the 40 photos you added above/.test(ft.note) && /always included/.test(ft.note) && !ft.hint, ft.note);
  await scrollTo("#pendingNote", "center"); await sleep(300); await shot("02-desktop-step1-queued");
  step("open labels from step 1");
  await ev(`document.querySelector("#fineTune").open=false; document.querySelector("#pendingLabels").click(); return true;`); await sleep(900);
  const opened = await ev(`return {open:document.querySelector("#fineTune").open, focus:document.activeElement&&document.activeElement.matches("#photos .ph.queued input"), top:Math.round(document.querySelector("#h-photos").getBoundingClientRect().top)};`);
  check("'Edit room labels' opens Fine-tune at the Shots and puts the cursor in the first label", opened.open && opened.focus && opened.top > -50 && opened.top < 500, JSON.stringify(opened));
  await shot("03-desktop-finetune-queued");

  step("label, reorder, remove");
  await typeLabel(2, "Wine Cellar"); await typeLabel(34, "Rooftop Deck");
  check("Labels: the step-1 button counts typed labels", await ev(`return document.querySelector("#pendingLabels").textContent;`) === "Room labels (2)");
  const t3 = await ev(`return document.querySelectorAll("#pendingThumbs .pt")[2].title;`);
  check("Labels: the step-1 photo shows its label on hover", /^Wine Cellar/.test(t3), t3);
  await pressCtl(0, "r"); await sleep(200);
  let names = await pendingNames(); q = await queued();
  check("Reorder: → moves a photo later, in step 1 and in Fine-tune", names[0] === "room02.jpg" && names[1] === "room01.jpg" && q[2].label === "Wine Cellar", names.slice(0, 4).join(","));
  await pressCtl(39, "x"); await sleep(200);
  names = await pendingNames();
  check("Remove: ✕ removes the photo from step 1 and Fine-tune", names.length === 39 && !names.includes("room40.jpg") && (await queued()).length === 39 && await ev(`return document.querySelectorAll("#pendingThumbs .pt").length;`) === 39, names.length);
  // drag in Fine-tune: move card 5 onto card 1
  await ev(`const cards=document.querySelectorAll("#photos .ph.queued"), dt=new DataTransfer(); cards[4].dispatchEvent(new DragEvent("dragstart",{dataTransfer:dt,bubbles:true})); cards[0].dispatchEvent(new DragEvent("dragover",{dataTransfer:dt,bubbles:true,cancelable:true})); cards[0].dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true})); cards[4].dispatchEvent(new DragEvent("dragend",{dataTransfer:dt,bubbles:true})); return true;`);
  await sleep(200); names = await pendingNames();
  check("Reorder: dragging a card in Fine-tune moves it", names[0] === "room05.jpg", names.slice(0, 4).join(","));
  const sw1 = await noSideways(); check("Desktop: no sideways scrolling with 39 queued photos", sw1.sw <= sw1.iw, JSON.stringify(sw1));
  // the Fine-tune Add button adds to the same queue
  await setFiles("#file", [PHOTOS[39]]); await sleep(400);
  names = await pendingNames();
  check("Fine-tune 'Add photos': adds to the waiting photos, not to the sample video", names.length === 40 && names.includes("room40.jpg") && await ev(`return window.__LR.S.photos.every(p=>p.sample);`), names.length);
  await pressCtl(names.indexOf("room40.jpg"), "x"); await sleep(200);

  // ---------- build 1: standard 12 photos ----------
  step("build 12");
  const c0 = await credits();
  // the final render runs on the graphics card; this cloud machine has none, so the test stops at "shots ready"
  await ev(`window.__LR.S.o.autoRender=false; document.querySelector("#go").click(); return true;`);
  await waitBuilt("build-12", 20 * 60e3);
  let b = await built();
  const c1 = await credits();
  console.log(JSON.stringify(b).slice(0, 1500));
  check("Build 12: uses 12 of the 39 photos and leaves the rest out", b.n === 12 && b.sample === 0 && b.left === 27, `${b.n} ${b.left}`);
  check("Build 12: both typed labels are in the video and the AI didn't replace them", b.caps.includes("Wine Cellar") && b.caps.includes("Rooftop Deck") && b.userCap.length === 2, b.caps.join(" | ") + " || typed: " + b.userCap.join(", "));
  check("Build 12: the other shots got AI labels", b.caps.filter(c => /^AI Label/.test(c)).length === 10, b.caps.join(" | "));
  check("Build 12: 12 AI motion clips, 12 credits", b.clips === 12 && c0 - c1 === 12, `clips ${b.clips} credits ${c0}->${c1}`);
  check("Build 12: finished without a warning, shots ready to render", /Shots are ready/.test(b.status), b.status + " || " + b.pipe);
  check("Build 12: Fine-tune is back to the normal shot list, labels editable", await ev(`return !document.querySelector("#queuedNote").hidden?false:document.querySelectorAll("#photos .ph:not(.queued)").length===12;`));
  await scrollTo("#h-photos"); await sleep(300); await shot("04-desktop-built-12-shots");
  await ev(`document.querySelector("#heroResults")&&document.querySelector("#heroResults").scrollIntoView({block:"center"}); return true;`); await sleep(300); await shot("05-desktop-built-12-result");
  // a label typed after the build also survives Redo AI labels
  await ev(`const inp=[...document.querySelectorAll("#photos .ph:not(.queued) input")].find(x=>/^AI Label/.test(x.value)); inp.value="Front Porch"; inp.dispatchEvent(new Event("input",{bubbles:true})); return true;`);
  await ev(`await window.__LR.doLabel(); return true;`);
  b = await built();
  check("Redo AI labels: keeps every label the agent typed", b.caps.includes("Front Porch") && b.caps.includes("Wine Cellar") && b.caps.includes("Rooftop Deck"), b.caps.join(" | "));

  // ---------- build 2: 40 photos ----------
  step("build 40");
  await setCount(40); await sleep(200);
  const cn40 = await ev(`return document.querySelector("#countNote").textContent;`);
  check("Count 40: the note shows the credits and the length", /up to 40 credits/.test(cn40) && /about 3\.3 standard videos|about 3.3/.test(cn40) && /long/.test(cn40), cn40);
  await setFiles("#autoFile", PHOTOS);
  await waitFor(`document.querySelectorAll("#pendingThumbs .pt").length===40`, "40 queued photos again");
  const notes40 = await ev(`return {count:document.querySelector("#countNote").textContent, clip:document.querySelector("#clipNote").textContent, warn:document.querySelector("#pendingThumbs").textContent, labels:[...document.querySelectorAll("#photos .ph.queued input")].filter(i=>i.value).length};`);
  check("Count 40: AI motion note says all 40 shots, 40 credits and the longer wait", /all 40 shots/.test(notes40.clip) && /Uses 40 of your/.test(notes40.clip) && /8–15 minutes/.test(notes40.clip), notes40.clip);
  check("Count 40: no over-the-limit warning, and old labels don't carry over to new photos", !/You have 40/.test(notes40.warn) && notes40.labels === 0, JSON.stringify(notes40).slice(0, 300));
  await scrollTo("#countRow", "center"); await sleep(200); await shot("06-desktop-count-40");
  const c2 = await credits(); const tB = Date.now();
  await ev(`window.__LR.S.o.autoRender=false; document.querySelector("#go").click(); return true;`);
  await waitBuilt("build-40", 30 * 60e3);
  b = await built(); const c3 = await credits();
  console.log(JSON.stringify(b).slice(0, 2000));
  check("Build 40: all 40 photos in the video", b.n === 40 && b.left === 0, `${b.n} ${b.left}`);
  check("Build 40: 40 AI motion clips, 40 credits (1 per photo), none over the hourly limit", b.clips === 40 && c2 - c3 === 40, `clips ${b.clips} credits ${c2}->${c3} fal ${falClips}`);
  check("Build 40: the vertical video fits the 3-minute Reels/Shorts limit", b.total > 60 && b.total <= 178, b.total + "s " + b.lenNote);
  check("Build 40: finished without a warning, shots ready to render", /Shots are ready/.test(b.status), b.status + " || " + b.pipe);
  timings.len40 = b.total;
  const enc = await ev(`if(!window.VideoEncoder) return null; const r=await VideoEncoder.isConfigSupported({codec:"avc1.640033",width:1080,height:1920,bitrate:Math.max(5e6,Math.min(26e6,Math.round(1.2e9/window.__LR.TOTAL))),framerate:30}); return {ok:r.supported, mbps:Math.round(Math.max(5e6,Math.min(26e6,1.2e9/window.__LR.TOTAL))/1e5)/10};`);
  timings.enc40 = enc;
  check("Build 40: the long-video bitrate keeps the file about 150 MB", enc && enc.mbps * b.total / 8 < 200, JSON.stringify(enc) + " " + b.total + "s");
  await ev(`document.querySelector("#heroResults")&&document.querySelector("#heroResults").scrollIntoView({block:"center"}); return true;`); await sleep(300); await shot("07-desktop-built-40-result");
  await scrollTo("#h-photos"); await sleep(300); await shot("08-desktop-built-40-shots");

  // length fitting without rendering: relaxed pace would run long, so a vertical video steps to a quicker pace; 16:9 doesn't
  const walk40 = b.total;
  // a style with longer held shots (6 s each) would run past 3:00 as a Reel, so it steps to a quicker pace; 16:9 has no limit
  // with all 40 as AI clips the Reel already fits, so check the stepping with the still photos under the clips
  const fit = await ev(`const L=window.__LR, S=L.S, keep={pace:S.o.pace,dur:S.o.dur,fmt:S.o.fmt,tpl:S.o.tpl}, keepP=S.photos;
    S.photos=S.photos.map(p=>p.srcPhoto||p); S.o.fmt="9:16"; S.o.tpl="luxe"; S.o.pace="relaxed"; S.o.dur=6.0; L.build(); const v={total:L.TOTAL, note:document.querySelector("#lenNote").hidden?"":document.querySelector("#lenNote").textContent};
    S.o.fmt="16:9"; L.build(); const h={total:L.TOTAL, note:document.querySelector("#lenNote").hidden?"":document.querySelector("#lenNote").textContent};
    S.photos=keepP; Object.assign(S.o,keep); L.build(); return {v,h};`);
  check("Length: the 40-shot walkthrough at its natural pace is already under 3:00", walk40 > 120 && walk40 <= 178, walk40);
  check("Length: a relaxed-pace 40-shot Reel steps to a quicker pace to stay under 3:00, and says so", fit.v.total <= 178 && /uses the (standard|fast) pace to fit/.test(fit.v.note), JSON.stringify(fit.v));
  check("Length: the 16:9 version keeps the relaxed pace (no limit there)", fit.h.total > fit.v.total && !fit.h.note, JSON.stringify(fit.h));

  // ---------- phone ----------
  step("phone");
  await phone(); await go(BASE + "/studio");
  await ev(`const c=document.querySelector("#rightsOk"); if(c&&!c.checked) c.click(); return true;`);
  await setFiles("#autoFile", PHOTOS.slice(0, 15));
  await waitFor(`document.querySelectorAll("#pendingThumbs .pt").length===15`, "15 queued photos on the phone");
  await sleep(500);
  let swp = await noSideways(); check("Phone: no sideways scrolling with queued photos", swp.sw <= swp.iw, JSON.stringify(swp));
  await scrollTo("#pendingNote", "start"); await sleep(300); await shot("09-phone-step1-queued");
  await scrollTo("#countRow", "start"); await sleep(300); await shot("10-phone-count-row");
  const wasBusy = await ev(`return document.body.classList.contains("locked") ? (document.querySelector("#busy")||{}).textContent||"busy" : "";`);
  await waitFor(`!document.body.classList.contains("locked")`, "the Studio to finish what it was doing", 120000);   // a fresh page may still be restoring the last session
  await ev(`document.querySelector("#pendingLabels").click(); return true;`); await sleep(900);
  const pq = await ev(`const c=document.querySelectorAll("#photos .ph.queued"); const r=c[0].getBoundingClientRect(), i=c[0].querySelector("input").getBoundingClientRect(), a=document.activeElement; return {n:c.length, w:Math.round(r.width), inputW:Math.round(i.width), inputH:Math.round(i.height), focus:a&&a.matches("#photos .ph.queued input"), active:a?(a.tagName+"#"+a.id+"."+a.className).slice(0,80):"", open:document.querySelector("#fineTune").open};`);
  check("Phone: Fine-tune shows the 15 queued photos with a usable label box", pq.n === 15 && pq.inputW >= 100 && pq.inputH >= 28 && pq.focus, JSON.stringify(pq) + (wasBusy ? " (page was busy first: " + String(wasBusy).slice(0, 80) + ")" : ""));
  await typeLabel(0, "Great Room");
  swp = await noSideways(); check("Phone: still no sideways scrolling in Fine-tune", swp.sw <= swp.iw, JSON.stringify(swp));
  await shot("11-phone-finetune-queued");
  await ev(`window.scrollBy(0,600); return true;`); await sleep(300); await shot("12-phone-finetune-queued-more");
} catch (e) {
  check("test ran to the end", false, e.stack || e.message);
  try { await shot("zz-error"); } catch {}
}
check("No page errors", errors.length === 0, errors.slice(0, 8).join(" || "));
save();
console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed`, JSON.stringify(timings));
try { chrome.kill(); } catch {} try { srv.kill(); } catch {} fal.close(); ai.close();
process.exit(0);
