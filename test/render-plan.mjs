// Throwaway: render private/partner-launch-plan.source.html to PDF in Chromium, plus a picture of each page and an overflow check.
import fs from "node:fs"; import path from "node:path";
import { chromium } from "playwright";
const ROOT = process.cwd(), OUT = path.join(ROOT, "plan-out"); fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 816, height: 1056 } });
fs.copyFileSync(path.join(ROOT, "private", "partner-launch-plan.source.html"), path.join(ROOT, "_plan.html"));
await p.goto("file://" + path.join(ROOT, "_plan.html"));
await p.evaluate(() => document.fonts.ready);
const fonts = await p.evaluate(() => [...document.fonts].map(f => f.family + " " + f.weight + " " + f.status));
const over = await p.evaluate(() => [...document.querySelectorAll(".page")].map((pg, i) => {
  const foot = pg.querySelector(".foot"), ft = foot ? foot.getBoundingClientRect().top : pg.getBoundingClientRect().bottom;
  let max = 0; for (const el of pg.children) { if (el === foot || el.classList.contains("meta")) continue; max = Math.max(max, el.getBoundingClientRect().bottom); }
  return { page: i + 1, contentBottom: Math.round(max), footTop: Math.round(ft), room: Math.round(ft - max) };
}));
const pages = await p.$$(".page");
for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: path.join(OUT, `page-${i + 1}.png`) });
await p.pdf({ path: path.join(OUT, "partner-launch-plan.pdf"), preferCSSPageSize: true, printBackground: true });
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ fonts, over }, null, 2));
console.log(JSON.stringify({ fonts, over }, null, 1));
await b.close();
