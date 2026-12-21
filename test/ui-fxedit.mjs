// Throwaway browser check for Alan's "fireplace and fan don't work when I edit Thomas's video":
// an AI motion shot made in one visit must still show Fan / Fire / Water and re-make after a reload,
// a re-make that fails keeps the moving shot, and a signed-out re-make asks to sign in. Screenshots to ui-shots/.
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18993, FALP = 18994;
const R = []; const check = (name, ok, detail = "") => { R.push({ name, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) }); console.log((ok ? "PASS " : "FAIL ") + name + " " + (typeof detail === "string" ? detail : JSON.stringify(detail))); };
const save = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R }, null, 2));

// fake fal.ai: every clip is the same moving test video; /fail makes the next submit fail
const vid = path.join(os.tmpdir(), "fx-clip.mp4");
spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=960x640:rate=24", "-t", "5", "-c:v", "libvpx-vp9", "-b:v", "1M", "-pix_fmt", "yuv420p", vid]);
const calls = []; let failNext = 0;
const fal = http.createServer(async (req, res) => { let b = ""; for await (const c of req) b += c;
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") { const j = JSON.parse(b); calls.push({ live: j.prompt, neg: j.negative_prompt });
    if (failNext > 0) { failNext--; return send({ detail: "test failure" }, 500); }
    const id = "r" + calls.length; return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` }); }
  if (req.url.startsWith("/st/")) return send({ status: "COMPLETED" });
  if (req.url.startsWith("/res/")) return send({ video: { url: `http://127.0.0.1:${FALP}/v.mp4` } });
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(fs.readFileSync(vid)); }
  send({}, 404); });
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uifxedit.db"), ADMIN_EMAILS: "owner@test.invalid", FAL_KEY: "fal-test:secret", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "100", ALLOW_LOCAL_FETCH: "1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));

const errs = [];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/favicon|ERR_|404|Failed to load resource/.test(m.text())) errs.push("console: " + m.text()); });
const URL0 = `http://127.0.0.1:${PORT}/studio`;
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting") && !document.querySelector(`#pipe li[data-s="clips"]`).hidden, null, { timeout: 30000 }); await page.waitForTimeout(1500); await openAll(); };
const card = (n = 1) => `#photos > :nth-child(${n})`;
const openAll = () => page.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true));
const shot = async (sel, name) => { await openAll(); const el = await page.$(sel); if (!el) { errs.push("missing " + sel); return; } await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await el.screenshot({ path: path.join(OUT, name) }).catch(e => errs.push(name + " " + e.message)); };
const P0 = () => page.evaluate(() => { const p = __LR.S.photos.filter(x => !x.sample)[0]; return p && { id: p.id, video: !!p.isVideo, ai: !!p.aiClip, src: !!(p.srcPhoto && p.srcPhoto.origBlob), live: (p.srcPhoto || p).live || [] }; });
const vis = (n = 1) => page.evaluate(s => { const e = document.querySelector(s); return e ? { w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, sec: e.closest("section,details")?.tagName, open: e.closest("details")?.open } : null; }, card(n));
const chips = (n = 1) => page.evaluate(s => [...document.querySelectorAll(s + " .ph-moves button[data-m]")].map(b => ({ m: b.dataset.m, on: b.getAttribute("aria-pressed"), hidden: b.hidden })), card(n));
const actText = () => page.evaluate(() => ({ a: document.querySelector("#actText")?.textContent || "", b: document.querySelector("#actSub")?.textContent || "" }));
const unlocked = () => page.waitForFunction(() => !document.body.classList.contains("locked"), null, { timeout: 600000 });

try {
  await page.goto(URL0, { waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }));
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; });
  await page.setInputFiles("#file", [1, 2].map(i => path.join(DIR, "fixtures", `photo${i}.jpg`)));
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 30000 });
  // 1. make an AI motion shot of a room with a fireplace (the way the Studio does after its labels)
  const made = await page.evaluate(async () => { const L = __LR, P = L.S.photos.filter(p => !p.sample); L.S.photos = P; P[0].kind = "int"; P[0].live = ["fireplace"]; P[0].caption = "Great Room"; L.build(); L.renderPhotos();
    const r = await L.makeClips(1, null, [P[0]]); return r; });
  const m1 = await P0(); console.log("card", JSON.stringify(await vis()));
  check("AI motion shot made for the fireplace room", made.ok === 1 && m1.video && m1.ai && m1.src && m1.live.includes("fireplace"), { made, m1 });
  await shot(card(1), "01-ai-shot-same-visit.png");
  // 2. come back later (Alan editing Thomas's video): the shot keeps Fan / Fire / Water and its photo
  await page.waitForTimeout(3000);
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  const m2 = await P0(), c2 = await chips();
  check("After a reload: the AI shot is still an AI shot with its photo behind it", m2.video && m2.ai && m2.src && m2.live.includes("fireplace"), m2);
  check("After a reload: Fan / Fire / Water show on it, Fire on", c2.some(c => c.m === "fireplace" && c.on === "true") && c2.some(c => c.m === "ceiling_fan"), c2);
  await shot(card(1), "02-ai-shot-after-reload.png");
  // 3. signed out: re-make asks to sign in, the moving shot stays
  await ctx.clearCookies(); await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  const before3 = await P0();
  await page.click(`${card(1)} .ph-moves button[data-m=ceiling_fan]`); await page.click(`${card(1)} .ph-moves button[data-m=remake]`); await page.waitForTimeout(800);
  const a3 = await page.evaluate(() => document.querySelector("#authDlg").open), m3 = await P0();
  check("Signed out: Re-make opens sign-in and keeps the moving shot", a3 && m3.ai && m3.id === before3.id && calls.length === 1, { a3, m3, calls: calls.length });
  await page.screenshot({ path: path.join(OUT, "03-signed-out-remake.png") });
  await page.keyboard.press("Escape");
  await page.evaluate(() => fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123" }) }));
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  // 4. a re-make that fails keeps the moving shot (it used to turn back into a still photo)
  const before4 = await P0(); failNext = 2;   // the first try and the automatic second try both fail
  const c4 = await chips(); if (!c4.some(c => c.m === "ceiling_fan" && c.on === "true")) await page.click(`${card(1)} .ph-moves button[data-m=ceiling_fan]`);
  await page.click(`${card(1)} .ph-moves button[data-m=remake]`);
  await page.waitForFunction(() => /couldn't be re-made/.test(document.querySelector("#actText")?.textContent || ""), null, { timeout: 120000 }).catch(() => {});
  await unlocked().catch(() => {});
  const m4 = await P0(), t4 = await actText();
  check("Re-make fails: the moving shot stays and the Studio says so", m4.ai && m4.video && m4.id === before4.id && /couldn't be re-made/.test(t4.a) && /stays in the video/.test(t4.b), { m4, t4, before4 });
  await page.screenshot({ path: path.join(OUT, "04-remake-failed.png") });
  // 5. a re-make that works: fan and fire both asked for, the new shot replaces the old one
  const n5 = calls.length;
  await page.click(`${card(1)} .ph-moves button[data-m=remake]`).catch(async () => { await page.click(`${card(1)} .ph-moves button[data-m=fireplace]`); await page.click(`${card(1)} .ph-moves button[data-m=fireplace]`); await page.click(`${card(1)} .ph-moves button[data-m=remake]`); });
  await page.waitForFunction(id => { const p = __LR.S.photos.filter(x => !x.sample)[0]; return p && p.aiClip && p.id !== id; }, before4.id, { timeout: 180000 }).catch(() => {});
  const m5 = await P0(), last = calls[calls.length - 1] || {}, t5 = await actText();
  check("Re-make works: the new clip asks for the fan and the fire", calls.length > n5 && /ceiling fan/i.test(last.live || "") && /flames/i.test(last.live || ""), { calls: calls.length, prompt: (last.live || "").slice(0, 300) });
  check("Re-make works: the new moving shot is in the video with Fan and Fire kept", m5.ai && m5.id !== before4.id && m5.live.includes("ceiling_fan") && m5.live.includes("fireplace"), { m5, t5 });
  await page.waitForTimeout(3000);
  await shot(card(1), "05-remade.png");
  // 5b. Alan's way: change Fan, then press Update my video (no Re-make press): the shot is made again with it
  await page.waitForFunction(() => !document.body.classList.contains("locked"), null, { timeout: 600000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  const before7 = await P0(), n7 = calls.length;
  await page.click(`${card(1)} .ph-moves button[data-m=ceiling_fan]`);   // fan off again
  const note7 = await page.evaluate(s => !document.querySelector(s + " .moves-note").hidden && !document.querySelector(s + " .ph-moves button[data-m=remake]").hidden, card(1));
  await shot(card(1), "05b-changed-note.png");
  await page.evaluate(() => __LR.build());
  await page.evaluate(() => { __LR.renderPhotos(); });
  const kept7 = await page.evaluate(s => !document.querySelector(s + " .moves-note").hidden, card(1));
  check("Changed Fan: the shot says Update re-makes it, and still says so after the cards redraw", note7 && kept7, { note7, kept7 });
  await page.click("#updateBtn");
  await page.waitForFunction(id => { const p = __LR.S.photos.filter(x => !x.sample)[0]; return p && p.aiClip && p.id !== id; }, before7.id, { timeout: 180000 }).catch(() => {});
  const m7 = await P0(), last7 = calls[calls.length - 1] || {};
  check("Update my video: the changed shot is made again with the new choice (fire, no fan)", calls.length > n7 && m7.ai && m7.id !== before7.id && /flames/i.test(last7.live || "") && !/ceiling fan blades/i.test(last7.live || "") && /ceiling fan/i.test(last7.neg || ""), { calls: calls.length, m7, prompt: (last7.live || "").slice(0, 200) });
  await page.waitForTimeout(3000);
  // 6. and that choice survives the next visit too
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  const m6 = await P0(), c6 = await chips();
  check("Next visit: Fire on, Fan off, nothing waiting to re-make", m6.ai && c6.some(c => c.m === "fireplace" && c.on === "true") && c6.some(c => c.m === "ceiling_fan" && c.on === "false") && c6.some(c => c.m === "remake" && c.hidden), { m6, c6 });
  await shot(card(1), "06-next-visit.png");
} catch (e) { check("run finished", false, e.stack || String(e)); }
check("No page errors", errs.length === 0, errs.slice(0, 8));
save(); await browser.close(); srv.kill(); fal.close();
process.exit(R.every(r => r.ok) ? 0 : 1);
