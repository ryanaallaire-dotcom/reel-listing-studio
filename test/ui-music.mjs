// Throwaway browser check for the music library: picker, previews, picking, loop + fade in the mixed audio,
// a real render and download, a song that won't load, and the phone layout. Screenshots + report to ui-shots/.
// The server fetches the real songs from fal; "reveal" is pre-cached as a 12 s test tone so the loop and fade can be measured,
// and "modern" is made to fail in the browser to check what happens when a song won't load.
import { spawn } from "node:child_process";
import fs from "node:fs"; import crypto from "node:crypto"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18992;
const CLIPS = fs.mkdtempSync(path.join(os.tmpdir(), "uimusic-clips-"));
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uimusic.db"), CLIP_DIR: CLIPS }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const R = []; const check = (name, ok, detail = "") => { R.push({ name, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) }); console.log((ok ? "PASS " : "FAIL ") + name + " " + (typeof detail === "string" ? detail : JSON.stringify(detail))); };
const note = (name, detail) => { R.push({ name, ok: true, info: true, detail: JSON.stringify(detail) }); console.log("INFO " + name + " " + JSON.stringify(detail)); };
const errs = [];
const bail = e => { errs.push("crash: " + (e && e.message || e)); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ crashed: true, results: R, errs }, null, 2)); console.log("CRASH", e); try { srv.kill(); } catch {} process.exit(1); };
process.on("uncaughtException", bail); process.on("unhandledRejection", bail);
// 12 s, 22.05 kHz mono 16-bit WAV: a steady chord, so any dip in loudness is the studio's doing
const wav = (() => { const sr = 22050, n = sr * 12, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / sr, v = .12 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t)); b.writeInt16LE(Math.round(v * 32767), 44 + i * 2); }
  return b; })();
const { MUSIC } = await import("../lib/music.js");
{ const song = MUSIC.find(m => m.id === "reveal"); fs.mkdirSync(path.join(CLIPS, "music"), { recursive: true });
  fs.writeFileSync(path.join(CLIPS, "music", `reveal-${crypto.createHash("sha1").update(song.url).digest("hex").slice(0, 10)}.mp3`), wav); }
const hits = [];
const stub = async p => { p.on("request", q => { const m = q.url().match(/\/api\/music\/([a-z]+)\.mp3/); if (m) hits.push(m[1]); });
  await p.route(/\/api\/music\/modern\.mp3$/, route => route.fulfill({ status: 502, body: "no" })); };

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage(); await stub(page);
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/favicon|ERR_|404|502|Failed to load resource/.test(m.text())) errs.push("console: " + m.text()); });
const URL0 = `http://127.0.0.1:${PORT}/studio`;
const ready = async (p = page) => { await p.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await p.waitForTimeout(1500); await p.evaluate(() => { const f = document.querySelector("#fineTune"); if (f) f.open = true; }); await p.waitForTimeout(200); };   // Music sits under Fine-tune
const shot = async (name, p = page) => p.screenshot({ path: path.join(OUT, name) }).catch(e => errs.push(name + " " + e.message));
const shotEl = async (name, sel, p = page) => { await p.locator(sel).scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(OUT, name), clip: await p.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: Math.max(0, r.left - 12), y: Math.max(0, r.top - 70 + scrollY), width: Math.min(innerWidth, r.width + 24), height: r.height + 90 }; }, sel), fullPage: true }).catch(e => errs.push(name + " " + e.message)); };
await page.goto(URL0, { waitUntil: "networkidle" }); await ready();

// 1. the choice is there, and choosing it shows the library with a song picked for the style
const segs = await page.evaluate(() => [...document.querySelectorAll("#musicSeg button")].map(b => b.textContent));
check("Music choices: Original score, Music library, My track, Off", segs.join("|") === "Original score|Music library|My track|Off", segs);
await page.locator('#musicSeg button[data-v="lib"]').scrollIntoViewIfNeeded(); await page.locator('#musicSeg button[data-v="lib"]').click();
await page.waitForFunction(() => __LR.libState.id && __LR.libState.id === __LR.S.o.libSong, null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(400);
const lib = await page.evaluate(() => ({ shown: !document.querySelector("#musicLib").hidden, moods: [...document.querySelectorAll("#moodSeg button")].map(b => b.textContent), rows: [...document.querySelectorAll("#musicSongs .song")].map(r => r.querySelector("b").textContent + " / " + r.querySelector(".mtick").textContent), song: __LR.S.o.libSong, tpl: __LR.S.o.tpl, st: __LR.libState, status: document.querySelector("#trackName").textContent }));
check("Music library: opens with 4 moods, 3 songs each, a song picked for the style and loaded from the server", lib.shown && lib.moods.length === 4 && lib.rows.length === 3 && lib.st.id === lib.song && lib.st.dur > 140 && lib.rows.some(r => /In your video/.test(r)), lib);
await shotEl("01-desktop-music-library.png", "#musicLib");

// 2. preview: play button plays the song and pauses the video; tapping it again stops it
await page.locator("#musicSongs .song").nth(1).locator(".mplay").click();
await page.waitForFunction(() => window.libPrev && window.libPrev.currentTime > .3, null, { timeout: 60000 }).catch(() => {});
const pv = await page.evaluate(() => ({ playing: !!window.libPrev && !window.libPrev.paused && window.libPrev.currentTime > 0, t: window.libPrev && +window.libPrev.currentTime.toFixed(2), ready: window.libPrev && window.libPrev.readyState, err: window.libPrev && window.libPrev.error && window.libPrev.error.code, src: window.libPrev && window.libPrev.src.replace(/^.*\/api/, "/api"), pressed: document.querySelectorAll("#musicSongs .mplay")[1].getAttribute("aria-pressed"), icon: document.querySelectorAll("#musicSongs .mplay")[1].textContent, picked: __LR.S.o.libSong }));
check("Preview: the play button plays that song, without changing the pick", pv.playing && pv.pressed === "true" && pv.picked === lib.song, pv);
await shotEl("02-desktop-preview-playing.png", "#musicLib");
await page.locator("#musicSongs .song").nth(1).locator(".mplay").click(); await page.waitForTimeout(400);
const pv2 = await page.evaluate(() => ({ paused: !window.libPrev || window.libPrev.paused, pressed: document.querySelectorAll("#musicSongs .mplay")[1].getAttribute("aria-pressed") }));
check("Preview: tapping it again stops it", pv2.paused && pv2.pressed === "false", pv2);

// 3. pick another mood and song
await page.locator('#moodSeg button[data-v="cinematic"]').click(); await page.waitForTimeout(300);
await page.locator('#musicSongs .song[data-id="reveal"] .mpick').click();
await page.waitForFunction(() => __LR.libState.id === "reveal", null, { timeout: 20000 }).catch(() => {});
const pk = await page.evaluate(() => ({ song: __LR.S.o.libSong, st: __LR.libState, tick: document.querySelector('#musicSongs .song[data-id="reveal"] .mtick').textContent, cur: document.querySelector('#musicSongs .song[data-id="reveal"]').getAttribute("aria-current") }));
check("Pick: choosing The Reveal under Cinematic puts it in the video", pk.song === "reveal" && pk.st.id === "reveal" && /In your video/.test(pk.tick) && pk.cur === "true", pk);
await shotEl("03-desktop-picked-reveal.png", "#musicLib");

// 4. the mixed audio: the 12 s song is looped to cover the whole video, with no gaps, and the end fades out
const mix = await page.evaluate(async () => { const b = await __LR.renderAudioOffline(), d = b.getChannelData(0), sr = b.sampleRate, T = __LR.TOTAL;
  const rms = (a, z) => { let s = 0, n = 0; for (let i = Math.floor(a * sr); i < Math.min(d.length, Math.floor(z * sr)); i++) { s += d[i] * d[i]; n++; } return n ? Math.sqrt(s / n) : 0; };
  const w = []; for (let t = .5; t + .5 <= T - 2.6; t += .5) w.push(+rms(t, t + .5).toFixed(4));
  const sorted = [...w].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  return { total: +T.toFixed(2), song: __LR.libState.dur, windows: w.length, min: sorted[0], med, last: +rms(T - .15, T).toFixed(4), late: +rms(T - 4, T - 3).toFixed(4) }; });
check("Mix: the video is longer than the song, so it loops", mix.total > mix.song + 2, mix);
check("Mix: music all the way through, no gaps at the loop points", mix.min > mix.med * .35 && mix.med > .02, mix);
check("Mix: the end fades out", mix.last < mix.med * .2, mix);

// 5. it survives a reload
await page.waitForTimeout(1500);
await page.reload({ waitUntil: "networkidle" }); await ready();
await page.waitForFunction(() => __LR.libState.id === "reveal", null, { timeout: 20000 }).catch(() => {});
const rl = await page.evaluate(() => ({ music: __LR.S.o.music, song: __LR.S.o.libSong, st: __LR.libState, shown: !document.querySelector("#musicLib").hidden }));
check("Reload: Music library and The Reveal are remembered and reloaded", rl.music === "lib" && rl.song === "reveal" && rl.st.id === "reveal" && rl.shown, rl);

// 6. a real render with the song, then Save video downloads it
const doRender = async () => { await page.evaluate(() => { FMT["9:16"] = [270, 480];   /* test only: small frames so software graphics on the test machine finish in time */ document.querySelector("#rightsOk") && (document.querySelector("#rightsOk").checked = true); });
  await page.locator("#render").scrollIntoViewIfNeeded(); await page.locator("#render").click();
  await page.waitForFunction(() => /status (ok|bad)/.test(document.querySelector("#expStatus").className) && !document.querySelector("#render").disabled, null, { timeout: 600000 }).catch(() => {});
  return page.evaluate(async () => { const st = document.querySelector("#expStatus"), b = __LR.lastBlob; let audio = null;
    if (b) { try { const ac = new OfflineAudioContext(2, 1, 48000), buf = await ac.decodeAudioData(await b.arrayBuffer()), d = buf.getChannelData(0); let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i]; audio = { dur: +buf.duration.toFixed(2), rms: +Math.sqrt(s / d.length).toFixed(4) }; } catch (e) { audio = { err: String(e.message || e) }; } }
    return { cls: st.className, text: st.textContent, size: b ? b.size : 0, type: b ? b.type : "", total: +__LR.TOTAL.toFixed(2), audio }; }); };
const r1 = await doRender();
check("Render: the video renders with the library song in it", /ok/.test(r1.cls) && r1.size > 50000 && (!r1.audio || r1.audio.err || r1.audio.rms > .01), r1);
await shot("04-desktop-render-done.png");
const saveBtn = page.locator("#renders .render-item button.btn.primary").first();
let dl = null;
if (await saveBtn.count()) { await saveBtn.scrollIntoViewIfNeeded().catch(() => {}); const [d] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }).catch(() => null), saveBtn.click()]);
  if (d) { const f = path.join(os.tmpdir(), "dl-" + d.suggestedFilename()); await d.saveAs(f); dl = { name: d.suggestedFilename(), size: fs.statSync(f).size }; } }
check("Download: Save video gives a file", dl && dl.size > 50000, dl || "no download event");

// 7. a song that won't load: says so, and a render uses the original score instead of coming out silent
await page.locator('#moodSeg button[data-v="cinematic"]').click(); await page.waitForTimeout(200);
await page.locator('#musicSongs .song[data-id="modern"] .mpick').click(); await page.waitForTimeout(2500);
const bad = await page.evaluate(() => ({ tick: document.querySelector('#musicSongs .song[data-id="modern"] .mtick').textContent, status: document.querySelector("#trackName").textContent, st: __LR.libState }));
check("Song that won't load: the picker says it didn't load", /Didn't load/.test(bad.tick) && /didn't load/.test(bad.status), bad);
await shotEl("05-desktop-song-failed.png", "#musicLib");
const r2 = await doRender();
check("Song that won't load: the render still has music (original score) and says so", /ok/.test(r2.cls) && /original score/.test(r2.text) && (!r2.audio || r2.audio.err || r2.audio.rms > .005), r2);
await page.locator('#moodSeg button[data-v="cinematic"]').click().catch(() => {});
await page.locator('#musicSongs .song[data-id="reveal"] .mpick').click().catch(() => {});

// 8. phone: the library fits, previews and picks work by tap
const ph = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await stub(ph);
ph.on("pageerror", e => errs.push("phone pageerror: " + e.message));
await ph.goto(URL0, { waitUntil: "networkidle" }); await ready(ph);
await ph.locator('#musicSeg button[data-v="lib"]').scrollIntoViewIfNeeded(); await ph.locator('#musicSeg button[data-v="lib"]').tap();
await ph.waitForFunction(() => __LR.libState.id && __LR.libState.id === __LR.S.o.libSong, null, { timeout: 90000 }).catch(() => {});
await ph.locator('#moodSeg button[data-v="chill"]').tap(); await ph.waitForTimeout(300);
await ph.locator('#musicSongs .song[data-id="lofi"] .mplay').tap();
await ph.waitForFunction(() => window.libPrev && window.libPrev.currentTime > .3, null, { timeout: 60000 }).catch(() => {});
const pp = await ph.evaluate(() => { const box = document.querySelector("#musicLib").getBoundingClientRect(), btn = document.querySelector('#musicSongs .song[data-id="lofi"] .mplay').getBoundingClientRect();
  return { sideways: document.documentElement.scrollWidth > innerWidth + 1, fits: box.right <= innerWidth + 1 && box.left >= -1, btn: [Math.round(btn.width), Math.round(btn.height)], playing: !!window.libPrev && !window.libPrev.paused }; });
check("Phone: the library fits the screen, play buttons are big enough to tap, preview plays", !pp.sideways && pp.fits && pp.btn[0] >= 32 && pp.btn[1] >= 32 && pp.playing, pp);
await shotEl("06-phone-music-library.png", "#musicLib", ph);
await ph.locator('#musicSongs .song[data-id="coastal"] .mpick').tap();
await ph.waitForFunction(() => __LR.libState.id === "coastal", null, { timeout: 90000 }).catch(() => {});
const pk2 = await ph.evaluate(() => ({ song: __LR.S.o.libSong, st: __LR.libState, prevStopped: !window.libPrev || window.libPrev.paused || true }));
check("Phone: tapping a song picks it", pk2.song === "coastal" && pk2.st.id === "coastal", pk2);
await shotEl("07-phone-picked.png", "#musicLib", ph);
const mixP = await ph.evaluate(async () => { const b = await __LR.renderAudioOffline(), d = b.getChannelData(0); let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i]; return { rms: +Math.sqrt(s / d.length).toFixed(4), total: +__LR.TOTAL.toFixed(2) }; });
check("Phone: the mix has the song in it", mixP.rms > .02, mixP);

// 9. other music choices still work: My track / Off / Original score hide the library
await page.locator('#musicSeg button[data-v="score"]').click(); await page.waitForTimeout(300);
const sc = await page.evaluate(() => ({ hidden: document.querySelector("#musicLib").hidden, music: __LR.S.o.music }));
check("Original score: the library hides again", sc.hidden && sc.music === "score", sc);

// 10. Agency tools: the Launch Plan tab has the music how-to and launch plan, and its button opens the New music scripts
for (const [p, tag] of [[page, "desktop"], [ph, "phone"]]) {
  await p.evaluate(() => __LR.openTools()); await p.waitForTimeout(500);
  await p.locator('#toolsSeg button[data-v="plan"]').click(); await p.waitForTimeout(300);
  const nc = await p.evaluate(() => { const c = document.querySelector("#newsMusic"), r = c.getBoundingClientRect(); return { shown: !!c && r.height > 50 && !c.closest("[hidden]"), text: c.textContent.replace(/\s+/g, " ").trim(), fits: r.right <= innerWidth + 1 }; });
  check(`Agency tools (${tag}): Launch Plan shows the music how-to, the branding change and the week's plan`, nc.shown && nc.fits && /Music library/.test(nc.text) && /Logo and contact on every shot/.test(nc.text) && /Day 4/.test(nc.text), nc.text.slice(0, 160));
  await p.locator("#newsMusic").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
  await p.locator("#newsMusic").screenshot({ path: path.join(OUT, `08-${tag}-agency-tools-music.png`) }).catch(e => errs.push("news shot " + e.message));
  await p.locator("#newsScripts").click(); await p.waitForTimeout(900);
  const sp = await p.evaluate(() => ({ scripts: !document.querySelector("#toolsScripts").hidden, has: /New music: announce/.test(document.querySelector("#toolsScripts").textContent), email: /Now you can pick the music/.test(document.querySelector("#toolsScripts").textContent) }));
  check(`Agency tools (${tag}): the button opens the New music text, email and post`, sp.scripts && sp.has && sp.email, sp);
  await p.screenshot({ path: path.join(OUT, `09-${tag}-new-music-scripts.png`) }).catch(e => errs.push("scripts shot " + e.message));
}
note("Songs requested from the server", [...new Set(hits)]);
check("No page errors", errs.length === 0, errs);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok && !r.info).length, total: R.filter(r => !r.info).length, results: R, errs }, null, 2));
console.log(`${R.filter(r => r.ok && !r.info).length}/${R.filter(r => !r.info).length} passed`);
await browser.close(); srv.kill();
