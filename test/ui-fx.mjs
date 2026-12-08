// Throwaway UI check: shot cards with the effects picker, the audio settings box, no page errors. Screenshots to ui-shots/.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18990;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uifx.db"), FAL_KEY: "fal-test", FAL_QUEUE_BASE: "http://127.0.0.1:1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const errs = [];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text()); });
await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__LR && __LR.IMPORT && __LR.IMPORT.clips, null, { timeout: 20000 }).catch(async e => { console.log("health", await page.evaluate(() => fetch("/api/health").then(r => r.text())), errs); throw e; });
const fx = [1, 2, 3, 4, 5].map(i => path.join(DIR, "fixtures", `photo${i}.jpg`));
await page.evaluate(() => { const c = document.querySelector("#rightsOk"); if (c) c.checked = true; });   // local test server, our own fixture photos
await page.setInputFiles("#file", fx);
await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 5, null, { timeout: 30000 });
await page.evaluate(() => { const { S, build, renderPhotos, refresh } = __LR; const P = S.photos.filter(p => !p.sample); S.photos = P;
  P[0].kind = "ext"; P[0].scene = ["lake", "boat"]; P[0].caption = "Lakefront Dock"; P[0].live = ["water", "trees", "sky"];
  P[1].kind = "int"; P[1].live = ["fireplace"]; P[1].caption = "Great Room";
  P[2].kind = "ext"; P[2].scene = []; P[2].caption = "Backyard"; P[2].live = ["trees"];
  build(); renderPhotos(); refresh(); document.querySelectorAll("details").forEach(d => d.open = true); });
await page.waitForTimeout(800);
const shot = async (sel, name) => { const el = await page.$(sel); if (!el) { errs.push("missing " + sel); return; } await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await el.screenshot({ path: path.join(OUT, name) }); };
await shot("#audioBox", "01-audio-settings.png");
await shot("#photos > :nth-child(1)", "02-shot-lake.png");
await shot("#photos > :nth-child(2)", "03-shot-indoor.png");
// add a dog to the backyard shot: the note about "Digitally enhanced" shows
await page.click("#photos > :nth-child(3) button[data-fx='dog']");
await page.waitForTimeout(400);
await shot("#photos > :nth-child(3)", "04-shot-dog-added.png");
const state = await page.evaluate(() => { const { S, fxOf, fxSend, ambFor } = __LR; return { eff3: S.photos[2].effects, auto1: fxOf(S.photos[0]), send3: fxSend(S.photos[2]), amb: S.photos.map(p => ambFor(p)), vol: [S.o.volMusic, S.o.volAmb, S.o.volSfx], mute: S.o.mute, clipSound: S.o.clipSound }; });
// MLS: the added dog is held back and its chip is disabled
await page.evaluate(() => { __LR.S.o.brand = "mls"; });
const mlsSend = await page.evaluate(() => __LR.fxSend(__LR.S.photos[2]));
await page.evaluate(() => { __LR.S.o.brand = "branded"; });
// volume + mute work and the preview plays without errors
await page.evaluate(() => { const v = document.querySelector("#volAmb"); v.value = 30; v.dispatchEvent(new Event("input", { bubbles: true })); v.dispatchEvent(new Event("change", { bubbles: true })); });
await page.click("#play").catch(e => errs.push("play: " + e.message));
await page.waitForTimeout(2500);
await page.click("#optMute").catch(e => errs.push("mute: " + e.message));
await page.waitForTimeout(500);
const after = await page.evaluate(() => ({ volAmb: __LR.S.o.volAmb, mute: __LR.S.o.mute, playing: __LR.playing }));
await page.screenshot({ path: path.join(OUT, "05-studio.png") });
// offline mix renders (score + beds) without throwing
const mix = await page.evaluate(async () => { try { __LR.S.o.mute = false; const b = await __LR.renderAudioOffline(); return b ? { ok: true, dur: b.duration } : { ok: false }; } catch (e) { return { ok: false, err: String(e) }; } });
const report = { state, mlsSend, after, mix, errs };
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close(); srv.kill();
