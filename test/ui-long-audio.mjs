// Throwaway: does the score mix and encode for a long video (Alan's was 3:11)? Mixes the audio the way the export does and measures it.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), ".."), OUT = path.join(ROOT, "ui-shots"), FIX = path.join(ROOT, "test", "fixtures");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18985;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uilong.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 3000));
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + JSON.stringify(d)); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results: R }, null, 2)); };
const notes = [];
const browser = await chromium.launch({ channel: process.env.CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("pageerror", e => notes.push("pageerror: " + e.message));
page.on("console", m => { if (/warn|error/.test(m.type())) notes.push(m.type() + ": " + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 60000 }); await page.waitForTimeout(2000);
const files = []; for (let k = 0; k < 4; k++) for (let i = 1; i <= 8; i++) { const f = path.join(os.tmpdir(), `p${k}_${i}.jpg`); fs.copyFileSync(path.join(FIX, `photo${i}.jpg`), f); files.push(f); }
await page.evaluate(() => { const r = document.querySelector("#rightsOk"); if (r) r.checked = true; __LR.S.o.autoRender = false; });
await page.setInputFiles("#file", files.slice(0, 30));
await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 30, null, { timeout: 120000 });
for (const tpl of ["walk", "luxe", "bold", "stay"]) for (const hol of [false, true]) {
  const m = await page.evaluate(async ([tpl, hol]) => { const L = __LR; L.S.photos = L.S.photos.filter(p => !p.sample); L.S.o.music = "score"; L.S.o.tpl = tpl; L.S.o.hol = hol; L.S.o.fmt = "16:9";
    for (const k of ["pace", "speed"]) if (L.S.o[k] !== undefined) L.S.o[k] = typeof L.S.o[k] === "number" ? L.S.o[k] : L.S.o[k];
    L.build(); const T = L.TOTAL; let buf, err = null, t0 = performance.now();
    try { buf = await L.renderAudioOffline(); } catch (e) { err = String(e); }
    const out = { tpl, hol, total: Math.round(T), mixMs: Math.round(performance.now() - t0), err };
    if (buf) { const d = buf.getChannelData(0), win = 48000 * 10, w = []; for (let s = 0; s < d.length; s += win) { let a = 0, n = 0; for (let i = s; i < Math.min(d.length, s + win); i += 40) { a += d[i] * d[i]; n++; } w.push(+Math.sqrt(a / n).toFixed(3)); } out.rms10s = w; out.silentWindows = w.filter((x, i) => x < 0.005 && i < w.length - 1).length; }
    return out; }, [tpl, hol]);
  check(`${m.tpl}${m.hol ? " + holiday" : ""}: ${m.total}s score mixes with sound all the way through`, !m.err && m.rms10s && m.silentWindows === 0, m);
}
check("Console notes", true, notes.slice(0, 20));
await browser.close(); srv.kill(); process.exit(0);
