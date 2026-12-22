// Throwaway: Alan's flow. Original score on, AI motion shots, render; then reopen, change Fan, press Update my video.
// Checks the saved video still has sound after Update. Runs on Windows Chrome and macOS Safari (WebKit).
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium, webkit } from "playwright";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), ".."), OUT = path.join(ROOT, "ui-shots"), FIX = path.join(ROOT, "test", "fixtures");
fs.mkdirSync(OUT, { recursive: true });
const ENGINE = process.env.ENGINE || "chrome";
const PORT = 18981, FALP = 18982;
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + JSON.stringify(d)); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ engine: ENGINE, results: R }, null, 2)); };
const clip = fs.readFileSync(path.join(FIX, "clip-h264.mp4"));
const born = new Map(); let calls = 0;
const fal = http.createServer(async (req, res) => { let b = ""; for await (const c of req) b += c;
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") { calls++; const id = "r" + calls; born.set(id, Date.now()); return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` }); }
  if (req.url.startsWith("/st/")) { const id = req.url.slice(4); return send({ status: Date.now() - (born.get(id) || 0) > 12000 ? "COMPLETED" : "IN_PROGRESS" }); }   // ~12 s like a slow real clip
  if (req.url.startsWith("/res/")) return send({ video: { url: `http://127.0.0.1:${FALP}/v.mp4` } });
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4", "content-length": clip.length }); return res.end(clip); }
  send({}, 404); });
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uiupdaudio.db"), ADMIN_EMAILS: "owner@test.invalid", FAL_KEY: "fal-test:secret", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "500", ALLOW_LOCAL_FETCH: "1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 3000));
const notes = [];
// real user conditions: no autoplay override, so an AudioContext made without a click stays suspended
const browser = ENGINE === "webkit" ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
// like Safari / browsers with no audio encoder: the Studio records the video in real time with live sound
if (process.env.NO_AUDIO_ENCODER) await ctx.addInitScript(() => { window.AudioEncoder = undefined; });
await ctx.addInitScript(() => { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; window.__acs = [];
  const W = function (...a) { const c = new A(...a); window.__acs.push({ c, made: performance.now(), activation: navigator.userActivation ? navigator.userActivation.isActive : null, state0: c.state }); return c; };
  W.prototype = A.prototype; window.AudioContext = W; if (window.webkitAudioContext) window.webkitAudioContext = W; });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => notes.push("pageerror: " + e.message));
page.on("console", m => { if (/warn|error/.test(m.type())) notes.push(m.type() + ": " + m.text().slice(0, 300)); });
const URL0 = `http://127.0.0.1:${PORT}/studio`;
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 60000 }); await page.waitForTimeout(2000); await page.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true)); };
const card = (n = 1) => `#photos > :nth-child(${n})`;
const acInfo = () => page.evaluate(() => (window.__acs || []).map(x => ({ state: x.c.state, state0: x.state0, activation: x.activation, made: Math.round(x.made) })));
async function measure(label, statusSel) {
  const st = await page.evaluate(s => document.querySelector(s).textContent, statusSel);
  const m = await page.evaluate(async () => { const b = __LR.lastBlob; if (!b) return { blob: false };
    const buf = await b.arrayBuffer(); const head = new TextDecoder("latin1").decode(new Uint8Array(buf).slice(0, Math.min(buf.byteLength, 4000000)));
    const tracks = { mp4a: head.includes("mp4a"), opus: /Opus|opus/.test(head), avc1: head.includes("avc1"), webm: head.includes("webm") };
    let rms = null, dur = null, err = null;
    try { const ac = new OfflineAudioContext(2, 48000, 48000); const ab = await ac.decodeAudioData(buf.slice(0)); dur = ab.duration; let s = 0, n = 0; for (let ch = 0; ch < ab.numberOfChannels; ch++) { const d = ab.getChannelData(ch); for (let i = 0; i < d.length; i += 50) { s += d[i] * d[i]; n++; } } rms = Math.sqrt(s / n); }
    catch (e) { err = String(e); }
    return { blob: true, size: b.size, type: b.type, tracks, rms, dur, err, music: __LR.S.o.music, aiShots: __LR.S.photos.filter(p => p.aiClip).length, total: __LR.TOTAL }; });
  const ac = await acInfo();
  check(`${label}: saved video has sound`, m.blob && m.rms > 0.005, { st, ...m, ac });
  await page.screenshot({ path: path.join(OUT, `${label}.png`) });
  return m;
}
const done = sel => page.waitForFunction(s => !document.body.classList.contains("locked") && /Done|Updated|can't|empty|couldn't|without/i.test(document.querySelector(s).textContent), sel, { timeout: 50 * 60000, polling: 2000 });
try {
  await page.goto(URL0, { waitUntil: "networkidle" }); await ready();
  const env = await page.evaluate(async () => { const o = { ua: navigator.userAgent, AudioEncoder: !!window.AudioEncoder, VideoEncoder: !!window.VideoEncoder, MediaRecorder: !!window.MediaRecorder };
    try { o.aac = (await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })).supported; } catch (e) { o.aac = String(e).slice(0, 60); }
    try { o.opus = (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })).supported; } catch (e) { o.opus = String(e).slice(0, 60); } return o; });
  check("Browser", true, env);
  await page.evaluate(() => fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }));
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; });
  await page.setInputFiles("#file", [1, 2, 3].map(i => path.join(FIX, `photo${i}.jpg`)));
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 3, null, { timeout: 60000 });
  await page.click('#musicSeg button[data-v="score"]').catch(e => notes.push("score click " + e.message));
  await page.evaluate(() => { __LR.S.o.fmt = "16:9"; });
  const made = await page.evaluate(async () => { const L = __LR, P = L.S.photos.filter(p => !p.sample); L.S.photos = P; P[0].kind = "int"; P[0].live = ["fireplace"]; P[1].kind = "int"; P[1].live = ["ceiling_fan"]; L.build(); L.renderPhotos();
    return await L.makeClips(2, null, [P[0], P[1]]); });
  check("AI motion shots made", made && made.ok === 2, made);
  await page.evaluate(() => { __LR.build(); __LR.renderPhotos(); });
  await page.waitForTimeout(2000);
  // 1. Render video button, right after AI motion
  await page.click("#render"); await done("#expStatus");
  await measure("1-render-after-ai-motion", "#expStatus");
  // 2. Alan comes back later: reopen, change Fan on the first shot, press Update my video
  await page.waitForTimeout(3000);
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => p.aiClip).length >= 2, null, { timeout: 90000 });
  check("Reopened: music still Original score", await page.evaluate(() => __LR.S.o.music === "score"), await page.evaluate(() => __LR.S.o.music));
  await page.click(`${card(1)} .ph-moves button[data-m=ceiling_fan]`);
  await page.click("#updateBtn"); await done("#updateStatus");
  await measure("2-update-after-changing-fan", "#updateStatus");
  // 3. Update my video with nothing changed (no shot to re-make)
  await page.waitForTimeout(2000);
  await page.click("#updateBtn"); await done("#updateStatus");
  await measure("3-update-no-changes", "#updateStatus");
} catch (e) { check("run finished", false, String(e.stack || e)); }
check("Console notes", true, notes.slice(0, 30));
await browser.close(); srv.kill(); fal.close(); process.exit(0);
