// Throwaway: Holiday demo for 459 Deer Ridge Dr from the two checked motion clips. SHARD/SHARDS split the frames.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), ".."), OUT = path.join(ROOT, "ui-shots"); fs.mkdirSync(OUT, { recursive: true });
const SH = +process.env.SHARD, SHN = +process.env.SHARDS, FPS = 30;
const PORT = 18000 + Math.floor(Math.random() * 900);
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "th.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const URLS = ["https://v3b.fal.media/files/b/0ab5c530/ecezAorXo1byeXCX7X7Tw_MDjioZmPuQ5Rdy2vruDLnGPo.jpg", "https://v3b.fal.media/files/b/0ab5c53e/iTP7wfkjVGnwOTHzEgfkk_output.mp4", "https://v3b.fal.media/files/b/0ab5c53b/os8hI3fZJMsRlpPWPiAJd_output.mp4"];
const PH = fs.mkdtempSync(path.join(os.tmpdir(), "th-")), files = [];
for (const [i, u] of URLS.entries()) { const r = await fetch(u); if (!r.ok) throw new Error("fetch " + r.status); const f = path.join(PH, `m${i + 1}` + (u.endsWith(".jpg") ? ".jpg" : ".mp4")); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); files.push(f); }
const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = [];
page.on("pageerror", e => errs.push(e.message));
await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
await page.evaluate(() => { const r = document.querySelector("#rightsOk"); if (r) r.checked = true; const S = __LR.S; S.o.autoRender = false; S.o.clips = 0; S.o.tpl = "luxe"; S.o.fmt = "16:9"; S.o.target = "youtube"; S.o.brand = "branded";
  S.sampleDetails = false; Object.assign(S.d, { address: "459 Deer Ridge Drive", city: "Kitchener, ON", agent: "Thien Nguyen", brokerage: "TN Real Estate Group", phone: "", status: "", web: "", price: "2,250,000", headline: "", highlights: "", type: "sale" }); __LR.fillFields(); window.watermarkOn = () => false; });
await page.setInputFiles("#autoFile", files);
await page.waitForFunction(n => __LR.PENDING.length === n, files.length, { timeout: 30000 });
await page.click("#go");
await page.waitForFunction(n => __LR.S.photos.filter(p => !p.sample).length === n && !document.querySelector("#go").disabled, files.length, { timeout: 180000 });
await page.waitForTimeout(1500);
await page.click('#holSeg button[data-v="gift"]'); await page.waitForTimeout(500);
await page.evaluate(() => { __LR.S.o.fmt = "16:9"; __LR.S.o.tpl = "luxe"; window.watermarkOn = () => false; __LR.build(); return document.fonts.ready; });
const meta = await page.evaluate(() => ({ total: __LR.TOTAL, hol: __LR.SEGS[0].hol, segs: __LR.SEGS.map(s => s.type + ":" + s.start.toFixed(2) + "+" + s.dur.toFixed(2) + (s.img && s.img.isVideo ? "v" : "")), fmt: __LR.S.o.fmt, W: document.querySelector("#cv").width, H: document.querySelector("#cv").height, price: __LR.priceText(), d: JSON.stringify(__LR.S.d).slice(0, 400) }));
meta.errs = errs; console.log(JSON.stringify(meta));
const N = Math.round(meta.total * FPS), a = Math.floor(N * SH / SHN), b = Math.floor(N * (SH + 1) / SHN);
const FD = path.join(OUT, "f"); fs.mkdirSync(FD, { recursive: true });
for (let i = a; i < b; i++) { const s = await page.evaluate(async t => { await __LR.syncClipsExact(t); __LR.renderFrame(t, .5 / 30); return document.querySelector("#cv").toDataURL("image/jpeg", .9).split(",")[1]; }, i / FPS);
  fs.writeFileSync(path.join(FD, String(i).padStart(5, "0") + ".jpg"), Buffer.from(s, "base64")); }
if (SH === 0) { const w = await page.evaluate(async () => { const b = await __LR.renderAudioOffline(), sr = b.sampleRate, n = b.length, ch = 2, d = [b.getChannelData(0), b.getChannelData(Math.min(1, b.numberOfChannels - 1))];
  const buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 4, true);
  let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { v.setInt16(o, Math.max(-1, Math.min(1, d[c][i])) * 32767, true); o += 2; }
  let s = ""; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); });
  fs.writeFileSync(path.join(OUT, "audio.wav"), Buffer.from(w, "base64")); }
meta.errs = errs; meta.range = [a, b]; fs.writeFileSync(path.join(OUT, `meta-${SH}.json`), JSON.stringify(meta));
await browser.close(); srv.kill(); process.exit(0);
