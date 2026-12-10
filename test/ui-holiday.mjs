// Throwaway check of the free Holiday edit: renders sample videos frame by frame with the offline mix,
// takes stills of each opening and screenshots of the new card. Results go to ui-shots/.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, "..");
const OUT = path.join(ROOT, "ui-shots"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18000 + Math.floor(Math.random() * 900);
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uihol.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const rep = { runs: [] }; const log = (...a) => console.log("[hol]", ...a);
// sample listing photos (AI sample stills); fall back to the test dots if they can't be fetched
const URLS = ["https://v3b.fal.media/files/b/0ab5a53f/_Yap2pqjh89h8nAnf7GXA_edpEKTqn.jpg", "https://v3b.fal.media/files/b/0ab5a53f/0l0z9w8sWIYyTKq_wyA12_FygkpEoU.jpg",
  "https://v3b.fal.media/files/b/0ab5a53f/Ncy8OloS4ATkQlI7LGxg7_6O7rhKW9.jpg", "https://v3b.fal.media/files/b/0ab5a53f/D1x-dKMksPoCJ9lanIevi_eFnjbJ6H.jpg"];
const PH = fs.mkdtempSync(path.join(os.tmpdir(), "holph-")); const files = [];
for (const [i, u] of URLS.entries()) { try { const r = await fetch(u); if (!r.ok) throw new Error(r.status); const f = path.join(PH, `p${i + 1}.jpg`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); files.push(f); } catch (e) { log("photo fetch failed", u, String(e)); } }
if (files.length < 4) { files.length = 0; for (let i = 1; i <= 4; i++) files.push(path.join(DIR, "fixtures", `photo${i}.jpg`)); rep.fallbackPhotos = true; }

async function setup(page, o) {
  await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
  await page.evaluate(o => { const r = document.querySelector("#rightsOk"); if (r) r.checked = true; const S = __LR.S; S.o.autoRender = false; S.o.clips = 0; S.o.tpl = o.tpl || "walk"; S.o.fmt = o.fmt || "9:16";
    S.sampleDetails = false; Object.assign(S.d, { address: "45 Lakeshore Dr", city: "Lake Placid, NY", agent: "Thomas Upton", phone: "(404) 555-0100", brokerage: "Compass", status: "Just Listed" }); __LR.fillFields(); }, o);
  await page.setInputFiles("#autoFile", files);
  await page.waitForFunction(n => __LR.PENDING.length === n, files.length, { timeout: 20000 });
  await page.click("#go");
  await page.waitForFunction(n => __LR.S.photos.filter(p => !p.sample).length === n && !document.querySelector("#go").disabled, files.length, { timeout: 120000 });
  await page.waitForTimeout(1500);
}
async function pick(page, hol, greet = "hh") { await page.click(`#holSeg button[data-v="${hol}"]`); if (hol) await page.selectOption("#holGreet", greet); await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready); }
const wav = async page => page.evaluate(async () => { const b = await __LR.renderAudioOffline(), sr = b.sampleRate, n = b.length, ch = Math.min(2, b.numberOfChannels);
  const buf = new ArrayBuffer(44 + n * ch * 2), v = new DataView(buf); const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * ch * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * ch * 2, true);
  const d = [...Array(ch)].map((_, c) => b.getChannelData(c)); let o = 44, pk = 0; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const x = Math.max(-1, Math.min(1, d[c][i])); pk = Math.max(pk, Math.abs(x)); v.setInt16(o, x * 32767, true); o += 2; }
  let s = ""; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return { b64: btoa(s), sec: b.duration, peak: pk }; });
async function frames(page, dir, fps, t0, t1) { fs.mkdirSync(dir, { recursive: true }); let k = 0; const n = Math.round((t1 - t0) * fps);
  for (let i = 0; i < n; i += 6) { const shots = await page.evaluate(({ i, n, fps, t0 }) => { const out = []; for (let j = i; j < Math.min(n, i + 6); j++) { __LR.renderFrame(t0 + j / fps, .5 / fps); out.push(document.querySelector("#cv").toDataURL("image/jpeg", .9).split(",")[1]); } return out; }, { i, n, fps, t0 });
    for (const s of shots) fs.writeFileSync(path.join(dir, String(k++).padStart(5, "0") + ".jpg"), Buffer.from(s, "base64")); } return k; }
async function still(page, t, file) { const s = await page.evaluate(t => { __LR.renderFrame(t, 1 / 120); return document.querySelector("#cv").toDataURL("image/jpeg", .86).split(",")[1]; }, t); fs.writeFileSync(path.join(OUT, file), Buffer.from(s, "base64")); }

async function sample(name, o) {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", e => errs.push(e.message)); page.on("console", m => { if (/warn|error/.test(m.type())) errs.push(m.type() + ": " + m.text().slice(0, 200)); });
  const r = { name, ...o };
  try {
    await setup(page, o); await pick(page, o.hol, o.greet);
    Object.assign(r, await page.evaluate(() => ({ total: +__LR.TOTAL.toFixed(3), hol: __LR.SEGS[0].hol, intro: __LR.SEGS[0].dur, segs: __LR.SEGS.map(s => s.type + ":" + s.start.toFixed(2) + "+" + s.dur.toFixed(2)), note: document.querySelector("#holNote").textContent, glOK: __LR.glOK(), font: document.fonts.check('40px "Great Vibes"') })));
    const T = r.total;
    for (const t of [.3, .7, 1.1, 1.5, 1.9, 2.3, 2.8, 3.6, 4.6]) await still(page, t, `${name}-t${t}.jpg`);
    await still(page, T - 1.2, `${name}-outro.jpg`); await still(page, (r.hol || 0) + 6.5, `${name}-mid.jpg`);
    if (o.video) {
      const a = await wav(page); const wf = path.join(os.tmpdir(), name + ".wav"); fs.writeFileSync(wf, Buffer.from(a.b64, "base64")); r.audioSec = +a.sec.toFixed(3); r.audioPeak = +a.peak.toFixed(3);
      const fdir = path.join(os.tmpdir(), name + "-f"); r.frames = await frames(page, fdir, 30, 0, T);
      const mp4 = path.join(OUT, name + ".mp4");
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "30", "-i", path.join(fdir, "%05d.jpg"), "-i", wf, "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-t", String(T), "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", mp4]);
      r.probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration,width,height", "-of", "json", mp4]).toString();
      fs.copyFileSync(wf, path.join(OUT, name + ".wav"));
    }
    if (o.ui) { await page.locator("#holBox").scrollIntoViewIfNeeded(); await page.locator("#holBox").screenshot({ path: path.join(OUT, `${name}-card.png`) });
      await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.locator("#holBox").scrollIntoViewIfNeeded(); await page.locator("#holBox").screenshot({ path: path.join(OUT, `${name}-card-phone.png`) });
      await page.setViewportSize({ width: 1440, height: 900 });
      // MLS: the holiday edit is left off
      await page.evaluate(() => { const b = document.querySelector(`#targetSeg button[data-v="mls"]`); if (b) b.click(); }); await page.waitForTimeout(600);
      r.mls = await page.evaluate(() => ({ brand: __LR.S.o.brand, target: __LR.S.o.target, hol: __LR.SEGS[0].hol, on: !__LR.mls() && !!__LR.S.o.hol, note: document.querySelector("#holNote").textContent }));
      await page.locator("#holBox").screenshot({ path: path.join(OUT, `${name}-card-mls.png`) });
      await page.evaluate(() => { const b = document.querySelector(`#targetSeg button[data-v="social"]`); if (b) b.click(); }); await page.waitForTimeout(400);
      await page.click('#holSeg button[data-v=""]'); await page.waitForTimeout(400);
      r.off = await page.evaluate(() => ({ hol: __LR.SEGS[0].hol, total: __LR.TOTAL, note: document.querySelector("#holNote").textContent, greetHidden: document.querySelector("#holGreetRow").hidden }));
      // saved choice comes back after a reload
      await page.click('#holSeg button[data-v="lights"]'); await page.waitForTimeout(600); await page.reload({ waitUntil: "networkidle" });
      await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
      r.reload = await page.evaluate(() => ({ hol: __LR.S.o.hol, pressed: document.querySelector('#holSeg button[aria-pressed="true"]')?.dataset.v }));
    }
  } catch (e) { r.err = String(e.stack || e); }
  r.errs = errs.slice(0, 15); rep.runs.push(r); log(JSON.stringify(r).slice(0, 2000)); await browser.close();
}
const only = process.env.ONLY;
const RUNS = [
  ["gift-walk", { hol: "gift", tpl: "walk", video: true, ui: true }],
  ["lights-luxe", { hol: "lights", tpl: "luxe", greet: "mc", video: true }],
  ["sleigh-bold", { hol: "sleigh", tpl: "bold", greet: "sg", video: true }],
  ["gift-stay-169", { hol: "gift", tpl: "stay", fmt: "16:9" }],
  ["sleigh-walk-169", { hol: "sleigh", tpl: "walk", fmt: "16:9" }],
  ["lights-walk-11", { hol: "lights", tpl: "walk", fmt: "1:1", greet: "ny" }],
  ["none-walk", { hol: "", tpl: "walk" }],
];
for (const [n, o] of RUNS) if (!only || only.split(",").includes(n)) await sample(n, o);
fs.writeFileSync(path.join(OUT, `holiday-${only||"all"}.json`), JSON.stringify(rep, null, 1));
srv.kill(); process.exit(0);
