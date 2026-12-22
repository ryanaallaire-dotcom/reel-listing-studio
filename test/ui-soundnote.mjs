import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 18996;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uisn.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + JSON.stringify(d)); };
const errs = []; const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("pageerror", e => errs.push(e.message));
try {
  await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
  const a = await page.evaluate(() => ({ hidden: document.querySelector("#musicOffNote").hidden, music: __LR.S.o.music }));
  check("Default: music on, no warning", a.hidden && a.music !== "off", a);
  await page.evaluate(() => { document.querySelectorAll("details").forEach(d => d.open = true); document.querySelector('#musicSeg button[data-v="off"]').click(); });
  const b = await page.evaluate(() => ({ hidden: document.querySelector("#musicOffNote").hidden, music: __LR.S.o.music }));
  check("Music Off: the warning shows", !b.hidden && b.music === "off", b);
  const el = await page.$("#musicSeg"); await el.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, "music-off.png") });
  await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(2000);
  const c = await page.evaluate(() => ({ hidden: document.querySelector("#musicOffNote").hidden, music: __LR.S.o.music }));
  check("After a reload with Music Off saved: the warning still shows", !c.hidden && c.music === "off", c);
  await page.evaluate(() => document.querySelector('#musicSeg button[data-v="score"]').click());
  const d = await page.evaluate(() => document.querySelector("#musicOffNote").hidden);
  check("Back to Original score: warning gone", d, d);
} catch (e) { check("run finished", false, String(e)); }
check("No page errors", !errs.length, errs);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results: R }, null, 2));
await browser.close(); srv.kill(); process.exit(R.every(r => r.ok) ? 0 : 1);
