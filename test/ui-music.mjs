// Throwaway check: does the default "Original score" reach the preview and the saved video?
// Runs against whatever public/index.html is checked out; LABEL names it in the report.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), LABEL = process.env.LABEL || "new";
const OUT = path.join(ROOT, "ui-shots"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18000 + Math.floor(Math.random() * 900);
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uimusic-" + LABEL + ".db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const rep = { label: LABEL, runs: [] };
const log = (...a) => console.log(`[${LABEL}]`, ...a);
const fx = n => path.join(DIR, "fixtures", `photo${n}.jpg`);

async function setup(page, { agent = true, tpl = null } = {}) {
  await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
  await page.evaluate(({ agent, tpl }) => { const r = document.querySelector("#rightsOk"); if (r) r.checked = true; const S = __LR.S; S.o.autoRender = false; S.o.clips = 0; if (tpl) S.o.tpl = tpl;
    S.sampleDetails = false; S.d.address = "45 Lakeshore Dr"; if (agent) { S.d.agent = "Thomas Upton"; S.d.phone = "(404) 555-0100"; } __LR.fillFields(); }, { agent, tpl });
  await page.setInputFiles("#autoFile", [fx(1), fx(2), fx(3), fx(4), fx(5)]);
  await page.waitForFunction(() => __LR.PENDING.length === 5, null, { timeout: 10000 });
  await page.click("#go");
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length === 5 && !document.querySelector("#go").disabled, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
}
// level per second of the offline mix (what the WebCodecs export uses)
const offlineLevels = page => page.evaluate(async () => { const b = await __LR.renderAudioOffline(), d = b.getChannelData(0), sr = b.sampleRate, out = [];
  for (let s = 0; s + sr <= d.length; s += sr) { let q = 0; for (let i = s; i < s + sr; i++) q += d[i] * d[i]; out.push(+(10 * Math.log10(q / sr + 1e-12)).toFixed(1)); } return out; });
// what's actually inside the saved file
const fileAudio = page => page.evaluate(async () => {
  const v = document.querySelector("#renders video"); if (!v) return { err: "no video" };
  const buf = await (await fetch(v.src)).arrayBuffer(), u8 = new Uint8Array(buf), txt = new TextDecoder("latin1").decode(u8);
  const info = { bytes: buf.byteLength, hasSoun: txt.includes("soun"), hasMp4a: txt.includes("mp4a"), hasOpus: /Opus|A_OPUS/.test(txt), status: document.querySelector("#expStatus").textContent };
  try { const ac = new OfflineAudioContext(2, 48000, 48000), ab = await ac.decodeAudioData(buf.slice(0)), d = ab.getChannelData(0); let q = 0, pk = 0; for (const x of d) { q += x * x; pk = Math.max(pk, Math.abs(x)); }
    info.decodedSec = +ab.duration.toFixed(2); info.rmsDb = +(10 * Math.log10(q / d.length + 1e-12)).toFixed(1); info.peak = +pk.toFixed(3); } catch (e) { info.decodeErr = String(e.message || e); }
  return info; });

async function run(name, launchArgs, initScript, how, opts = {}) {
  const browser = await chromium.launch({ args: launchArgs });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  if (initScript) await ctx.addInitScript(initScript);
  const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", e => errs.push(e.message)); page.on("console", m => { if (/warn|error/.test(m.type())) errs.push(m.type() + ": " + m.text().slice(0, 200)); });
  const r = { name };
  try {
    await setup(page, opts);
    r.state = await page.evaluate(() => ({ music: __LR.S.o.music, sfx: __LR.S.o.sfx, tpl: __LR.S.o.tpl, total: +__LR.TOTAL.toFixed(2), firstSeg: +(__LR.SEGS[1]?.start || 0).toFixed(2), hasAudioEncoder: !!window.AudioEncoder,
      seg: document.querySelector("#musicSeg button.on,#musicSeg button[aria-pressed=true],#musicSeg .on")?.textContent || null }));
    if (opts.levels) r.levels = await offlineLevels(page);
    if (how) {
      if (how === "click") await page.click("#render"); else await page.evaluate(() => document.querySelector("#render").click());
      await page.waitForFunction(() => !document.querySelector("#render").disabled && /Done|can't|empty|without/.test(document.querySelector("#expStatus").textContent), null, { timeout: 240000 });
      r.file = await fileAudio(page);
    }
  } catch (e) { r.err = String(e.message || e); }
  r.errs = errs.slice(0, 12); rep.runs.push(r); log(JSON.stringify(r));
  await browser.close();
}
const AUTO = ["--autoplay-policy=no-user-gesture-required"];
await run("levels walk+agent", AUTO, null, null, { levels: true });
await run("levels walk no agent", AUTO, null, null, { levels: true, agent: false });
for (const t of ["luxe", "bold", "stay"]) await run("levels " + t + "+agent", AUTO, null, null, { levels: true, tpl: t });
await run("export: computer Chrome, clicked", AUTO, null, "click");
await run("export: no audio encoder (Safari-like), clicked", [], "delete window.AudioEncoder;", "click");
await run("export: no audio encoder (Safari-like), auto (no tap)", [], "delete window.AudioEncoder;", "auto");
fs.writeFileSync(path.join(OUT, `music-${LABEL}.json`), JSON.stringify(rep, null, 1));
srv.kill(); process.exit(0);
