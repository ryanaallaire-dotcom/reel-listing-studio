// Throwaway check: the Banner choice shows in step 2 with Just Sold, stays in step with Fine-tune, and puts JUST SOLD on the title.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18995;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uibanner.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + JSON.stringify(d)); };
const errs = [];
const browser = await chromium.launch();
try {
  for (const [vw, vh, tag] of [[1440, 1000, "desktop"], [390, 844, "phone"]]) {
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    page.on("pageerror", e => errs.push(tag + " pageerror: " + e.message));
    await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
    const a = await page.evaluate(() => { const s = document.querySelector("#status2"), b = s.getBoundingClientRect(); return { opts: [...s.options].map(o => o.value), visible: b.width > 0 && b.height > 0 && !document.querySelector("#bannerQuick").hidden, val: s.value }; });
    check(`${tag}: Banner shows in step 2 with Just Sold`, a.visible && a.opts.includes("Just Sold"), a);
    await page.selectOption("#status2", "Just Sold"); await page.waitForTimeout(600);
    const b = await page.evaluate(() => ({ d: __LR.S.d.status, fine: document.querySelector("#status").value }));
    check(`${tag}: picking Just Sold sets the video's banner and the Fine-tune box`, b.d === "Just Sold" && b.fine === "Just Sold", b);
    await page.evaluate(() => { const s = document.querySelector("#status"); s.value = "Open House"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    const c = await page.evaluate(() => document.querySelector("#status2").value);
    check(`${tag}: changing it in Fine-tune updates step 2`, c === "Open House", c);
    await page.selectOption("#status2", "Just Sold"); await page.waitForTimeout(800);
    const el = await page.$("#bannerQuick"); await el.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, `${tag}-step2.png`) });
    await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(2000);
    const d = await page.evaluate(() => document.querySelector("#status2").value);
    check(`${tag}: Just Sold is remembered after a reload`, d === "Just Sold", d);
    const pv = await page.$(".monitor canvas, canvas"); if (pv) await pv.screenshot({ path: path.join(OUT, `${tag}-preview.png`) }).catch(() => {});
    await page.close();
  }
} catch (e) { check("run finished", false, String(e.stack || e)); }
check("No page errors", errs.length === 0, errs);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R }, null, 2));
await browser.close(); srv.kill(); process.exit(R.every(r => r.ok) ? 0 : 1);
