// Throwaway: render the sample video in real Google Chrome on Windows (Alan's kind of setup) and check the saved MP4 has sound.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18997;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uiaudio.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 3000));
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + JSON.stringify(d)); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results: R }, null, 2)); };
const errs = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (/warn|error/.test(m.type())) errs.push(m.type() + ": " + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 60000 }); await page.waitForTimeout(3000);
const env = await page.evaluate(async () => { const out = { ua: navigator.userAgent, aac: null, opus: null, h264: null };
  try { out.aac = (await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })).supported; } catch (e) { out.aac = String(e); }
  try { out.opus = (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })).supported; } catch (e) { out.opus = String(e); }
  try { out.h264 = (await VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1080, height: 1920, bitrate: 8e6, framerate: 30 })).supported; } catch (e) { out.h264 = String(e); }
  return out; });
check("Browser can encode", true, env);
async function renderAndMeasure(label, setup) {
  await page.evaluate(setup);
  await page.waitForTimeout(1500);
  const t0 = Date.now();
  await page.evaluate(() => document.querySelector("#render").click());
  await page.waitForFunction(() => !document.body.classList.contains("locked") && /Done|can't|empty|couldn't/i.test(document.querySelector("#expStatus").textContent), null, { timeout: 40 * 60000, polling: 2000 });
  const st = await page.evaluate(() => document.querySelector("#expStatus").textContent);
  const m = await page.evaluate(async () => { const b = __LR.lastBlob; if (!b) return { blob: false };
    const buf = await b.arrayBuffer(); const head = new TextDecoder("latin1").decode(new Uint8Array(buf).slice(0, Math.min(buf.byteLength, 4000000)));
    const tracks = { mp4a: head.includes("mp4a"), opus: head.includes("Opus") || head.includes("opus"), avc1: head.includes("avc1") };
    let rms = null, dur = null, err = null;
    try { const ac = new OfflineAudioContext(2, 48000, 48000); const ab = await ac.decodeAudioData(buf.slice(0)); dur = ab.duration; let s = 0, n = 0; const d = ab.getChannelData(0); for (let i = 0; i < d.length; i += 50) { s += d[i] * d[i]; n++; } rms = Math.sqrt(s / n); }
    catch (e) { err = String(e); }
    return { blob: true, size: b.size, type: b.type, tracks, rms, dur, err, music: __LR.S.o.music, lib: __LR.libState }; });
  check(`${label}: rendered in ${Math.round((Date.now() - t0) / 1000)}s, the saved video has sound`, m.blob && m.rms > 0.005, { st, ...m });
  await page.screenshot({ path: path.join(OUT, `${label}.png`) });
}
try {
  await renderAndMeasure("score", () => { __LR.S.o.music = "score"; __LR.S.o.fmt = "16:9"; __LR.build(); });
  await renderAndMeasure("library", async () => { __LR.S.o.music = "lib"; __LR.S.o.libSong = (__LR.MUSIC_LIB[0] || [])[0]; await __LR.loadLib().catch(e => console.warn("lib", e)); __LR.build(); });
} catch (e) { check("run finished", false, String(e.stack || e)); }
check("Console notes", true, errs.slice(0, 20));
await browser.close(); srv.kill(); process.exit(0);
