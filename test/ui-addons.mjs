// Throwaway: Add life (boat, canoe, kayak, swimmers, dog...) in the Studio.
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18985, FALP = 18986;
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: typeof d === "string" ? d : JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + (typeof d === "string" ? d : JSON.stringify(d))); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R }, null, 2)); };
const vid = path.join(os.tmpdir(), "ad-clip.mp4");
spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=960x640:rate=24", "-t", "5", "-c:v", "libvpx-vp9", "-b:v", "1M", "-pix_fmt", "yuv420p", vid]);
const calls = [];
const fal = http.createServer(async (req, res) => { let b = ""; for await (const c of req) b += c;
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") { const j = JSON.parse(b); calls.push({ path: req.url, prompt: j.prompt, neg: j.negative_prompt }); const id = "r" + calls.length; return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` }); }
  if (req.url.startsWith("/st/")) return send({ status: "COMPLETED" });
  if (req.url.startsWith("/res/")) return send({ video: { url: `http://127.0.0.1:${FALP}/v.mp4` } });
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(fs.readFileSync(vid)); }
  send({}, 404); });
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uiad.db"), ADMIN_EMAILS: "owner@test.invalid", FAL_KEY: "fal-test:secret", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "100", ALLOW_LOCAL_FETCH: "1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const errs = [];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => errs.push("pageerror: " + e.message));
const rejects = []; page.on("request", r => { if (/\/reject$/.test(r.url())) rejects.push(r.url()); });
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting") && !document.querySelector(`#pipe li[data-s="clips"]`).hidden, null, { timeout: 30000 }); await page.waitForTimeout(1500); await page.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true)); };
// the AI that checks the finished clip: replies in order (the last one repeats), prompts kept
const setAI = replies => page.evaluate(rp => { window.__aiAsked = []; let i = 0; __LR.setSample({ json: async (q) => { window.__aiAsked.push(q); return /final quality check/.test(q) ? rp[Math.min(i++, rp.length - 1)] : { items: [] }; } }); }, replies);
const OK = { problems: [], shown: true }, BAD = { problems: [{ type: "cutoff", where: "paddler cut in half" }], shown: true };
const card = n => `#photos > :nth-child(${n})`;
const runShot = n => page.evaluate(async n => { const p = __LR.S.photos[n]; const base = p.aiClip && p.srcPhoto ? p.srcPhoto : p; if (p !== base) __LR.S.photos[n] = base;
  const r = await __LR.makeClips(1, null, [base]); const rep = __LR.clipReport(); const now = __LR.S.photos[n];
  return { r, rep: rep[rep.length - 1], fxAdded: now.fxAdded || "", isClip: !!now.aiClip, asked: window.__aiAsked.filter(q => /final quality check/.test(q)).length, q: (window.__aiAsked.find(q => /final quality check/.test(q)) || "").slice(0, 400) }; }, n);
try {
  await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }));
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; });
  await page.setInputFiles("#file", [1, 2, 3].map(i => path.join(DIR, "fixtures", `photo${i}.jpg`)));
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 3, null, { timeout: 30000 });
  await page.evaluate(() => { __LR.S.photos = __LR.S.photos.filter(p => !p.sample); const [a, b, c] = __LR.S.photos;
    Object.assign(a, { kind: "ext", caption: "Lake View", live: ["water"], movers: "" }); Object.assign(b, { kind: "ext", caption: "Backyard Pool", live: ["pool"], movers: "" }); Object.assign(c, { kind: "int", caption: "Great Room", live: [], movers: "" });
    __LR.build(); __LR.renderPhotos(); });
  // 1. the picker: outdoor shots get "+ Add life", rooms don't
  const opts = await page.evaluate(() => [...document.querySelectorAll("#photos .ph")].map(el => { const s = el.querySelector(".ph-add"); return s ? [...s.options].map(o => o.textContent) : null; }));
  check("Outdoor shots offer Add life with boat, sailboat, canoe, kayak, paddleboard, lake and pool swimmers, dog, people, birds; rooms don't", opts[0] && opts[0].length === 11 && opts[0].some(t => /Canoe/.test(t)) && opts[0].some(t => /Kayak/.test(t)) && opts[0].some(t => /Swimmers \(pool\)/.test(t)) && opts[0].some(t => /Dog/.test(t)) && opts[0].some(t => /\+ Boat$/.test(t)) && opts[1] && opts[2] === null, opts);
  await page.locator(card(1)).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, "01-picker.png") });
  await page.selectOption(`${card(1)} .ph-add`, "canoe");
  const st = await page.evaluate(() => { const p = __LR.S.photos[0], el = document.querySelector("#photos .ph"); return { addFx: p.addFx, dirty: p.movesDirty, note: el.querySelector(".add-note").hidden ? "" : el.querySelector(".add-note").textContent, remake: !el.querySelector(".remake").hidden }; });
  check("Picking Canoe: the shot is marked to re-make, with the 'Digitally enhanced, not in MLS videos' note", st.addFx === "canoe" && st.dirty && /Digitally enhanced/.test(st.note) && /MLS/.test(st.note) && /Uses 2 AI credits/.test(st.note) && st.remake, st);
  await page.locator(card(1)).screenshot({ path: path.join(OUT, "02-canoe-picked.png") });
  // 2. clean canoe clip: effects model, canoe prompt, kept on the first try, labeled
  await setAI([OK]); let n = calls.length; rejects.length = 0;
  const a = await runShot(0); const ca = calls[n] || {};
  check("Canoe clip: one try on the effects model with the canoe prompt, kept and marked enhanced", calls.length - n === 1 && /v3\/pro/.test(ca.path) && /red canoe/.test(ca.prompt || "") && a.isClip && a.fxAdded === "canoe" && a.rep?.status === "ok" && a.asked === 1 && rejects.length === 0, { calls: calls.length - n, path: ca.path, a });
  check("Canoe clip: the flaw check compares the photo with the clip and asks about the canoe", /added: "canoe"/.test(a.q) && /warp/.test(a.q), a.q.slice(0, 200));
  await page.evaluate(() => __LR.renderPhotos());
  const badge = await page.evaluate(() => !!document.querySelector("#photos .ph .ph-badge.fxadd"));
  check("The card shows an ENHANCED badge", badge);
  await page.locator(card(1)).screenshot({ path: path.join(OUT, "03-canoe-card.png") });
  // 3. the label in the video, and MLS swaps the shot back to its photo
  const seg = await page.evaluate(async () => { __LR.S.o.brand = "branded"; __LR.build(); const clip = __LR.S.photos[0]; const s = __LR.SEGS.find(x => x.img === clip); if (s) { __LR.renderFrame(s.start + Math.min(2, s.dur / 2), 1 / 120); } return { has: !!s, label: __LR.shotLabel(clip) }; });
  await page.locator("#cv").screenshot({ path: path.join(OUT, "04-label-in-video.png") });
  const mlsR = await page.evaluate(() => { __LR.S.o.brand = "mls"; __LR.build(); const clip = __LR.S.photos[0]; const r = { clipIn: __LR.SEGS.some(x => x.img === clip), photoIn: __LR.SEGS.some(x => x.img === clip.srcPhoto) }; __LR.S.o.brand = "branded"; __LR.build(); return r; });
  check("Social video: the canoe shot is in and labeled DIGITALLY ENHANCED", seg.has && seg.label === "DIGITALLY ENHANCED", seg);
  check("MLS video: the canoe shot goes back to its original photo", !mlsR.clipIn && mlsR.photoIn, mlsR);
  // 4. flaw on the first try: re-made once, the bad clip handed back for its credit
  await page.selectOption(`${card(2)} .ph-add`, "swimmers");
  await setAI([BAD, OK]); n = calls.length; rejects.length = 0;
  const b = await runShot(1); await page.waitForTimeout(500);
  check("Pool swimmers with a flaw on try 1: re-made, good second clip kept, first one handed back", calls.length - n === 2 && /rise up from under the water/.test(calls[n]?.prompt || "") && b.isClip && b.fxAdded === "swimmers" && b.rep?.remade && rejects.length === 1, { calls: calls.length - n, b, rejects: rejects.length });
  // 5. flawed twice: both handed back, shot stays as it was, report says why
  await setAI([BAD, BAD]); n = calls.length; rejects.length = 0;
  const c = await runShot(1); await page.waitForTimeout(500);
  const repTxt = await page.evaluate(() => { __LR.renderReport(); return document.querySelector("#shotReport")?.textContent || ""; });
  check("Flawed twice: both clips handed back for their credits, the shot isn't used, the report says why", calls.length - n === 2 && !c.isClip && rejects.length === 2 && c.rep?.status === "failed" && /credits for it were given back/.test(repTxt), { calls: calls.length - n, c: { isClip: c.isClip, rep: c.rep }, rejects: rejects.length, repTxt: repTxt.slice(0, 300) });
  await page.locator("#shotReport").screenshot({ path: path.join(OUT, "05-report.png") }).catch(() => {});
  // 6. a room never sends an add-on; MLS target never sends one
  const indoor = await page.evaluate(() => { const p = __LR.S.photos[2]; p.addFx = "dog"; return __LR.addFor(p); });
  await page.evaluate(() => { __LR.S.o.target = "mls"; __LR.S.o.brand = "mls"; });
  await setAI([OK]); n = calls.length;
  await runShot(1);
  const m = calls[n] || {};
  await page.evaluate(() => { __LR.S.o.target = "social"; __LR.S.o.brand = "branded"; __LR.build(); });
  check("A room never gets an add-on; with MLS picked, the swimmers shot is made without them", indoor === "" && /v2\.5-turbo/.test(m.path || "") && !/rise up from under the water/.test(m.prompt || ""), { indoor, path: m.path });
  // 7. after a reload the canoe choice and the enhanced clip come back
  await page.waitForTimeout(3000); await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 3, null, { timeout: 60000 });
  const back = await page.evaluate(() => { const p = __LR.S.photos[0]; return { fxAdded: p.fxAdded, srcAdd: p.srcPhoto && p.srcPhoto.addFx, sel: document.querySelector("#photos .ph .ph-add")?.value, badge: !!document.querySelector("#photos .ph .ph-badge.fxadd") }; });
  check("After a reload: the canoe shot is still enhanced and the picker still shows Canoe", back.fxAdded === "canoe" && back.srcAdd === "canoe" && back.sel === "canoe" && back.badge, back);
  await page.locator(card(1)).screenshot({ path: path.join(OUT, "06-after-reload.png") });
  // 8. phone layout of a card
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
  await page.locator(card(1)).scrollIntoViewIfNeeded(); await page.locator(card(1)).screenshot({ path: path.join(OUT, "07-phone-card.png") });
} catch (e) { check("run finished", false, e.stack || String(e)); }
check("No page errors", errs.length === 0, errs.slice(0, 8));
await browser.close(); srv.kill(); fal.close();
process.exit(R.every(r => r.ok) ? 0 : 1);
