// Throwaway: the render notice at the top of the Final film panel. PART picks one independent part so they can run side by side.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), PART = process.env.PART || "desktop", OUT = path.join(ROOT, "ui-shots", PART);
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18990, BEFORE = PART.startsWith("before"), PHONE = PART.includes("phone");
const R = []; const check = (n, ok, d = "") => { d = typeof d === "string" ? d : JSON.stringify(d); R.push({ name: n, ok: !!ok, detail: d }); console.log((ok ? "PASS " : "FAIL ") + n + " " + d); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R }, null, 2)); };
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uirender.db"), ADMIN_EMAILS: "owner@test.invalid", ALLOW_LOCAL_FETCH: "1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const errs = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: PHONE ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: PHONE ? 2 : 1, isMobile: PHONE, hasTouch: PHONE, acceptDownloads: true });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => errs.push("pageerror: " + e.message));
const url = `http://127.0.0.1:${PORT}/studio`;
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1500); };
const panel = page.locator(".export").first();
const shot = n => panel.screenshot({ path: path.join(OUT, n + ".png") });
const view = async n => { await panel.evaluate(e => e.scrollIntoView({ block: "start" })); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, n + ".png") }); };
const note = () => page.evaluate(() => { const b = document.querySelector("#filmNote"), p = b.closest(".export"), r = b.getBoundingClientRect(), pr = p.getBoundingClientRect(), seg = document.querySelector("#fmtSeg2").getBoundingClientRect(), t = document.querySelector("#filmText");
  const rows = [...document.querySelectorAll("#filmSaves .res-item")];
  return { cls: b.className, text: t.innerText.replace(/\s+/g, " ").trim(), aboveOptions: r.bottom <= seg.top, fits: r.right <= pr.right && b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth, border: getComputedStyle(b).borderTopColor, size: parseFloat(getComputedStyle(t.querySelector("p")).fontSize),
    icon: !!b.querySelector("svg").getBoundingClientRect().width, saves: document.querySelector("#filmSaves").hidden ? 0 : rows.length, names: rows.map(x => x.querySelector("b").textContent), status: document.querySelector("#expStatus").textContent, statusTop: document.querySelector("#expStatus").getBoundingClientRect().top <= seg.top }; });
const addPhotos = async () => {
  await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; });
  await page.setInputFiles("#file", [1, 2].map(i => path.join(DIR, "fixtures", `photo${i}.jpg`)));
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2, null, { timeout: 60000 });
  await page.waitForFunction(() => !document.body.classList.contains("locked"), null, { timeout: 60000 });
  await page.evaluate(() => { __LR.S.photos = __LR.S.photos.filter(p => !p.sample); __LR.S.o.fmt = "16:9"; __LR.S.o.music = "off"; __LR.build(); __LR.renderPhotos(); });
  await page.waitForTimeout(800); };
const free = () => page.waitForFunction(() => !document.querySelector("#render").disabled && !document.querySelector("#renderSet").disabled && !document.querySelector("#renderBoth").disabled && !document.body.classList.contains("locked"), null, { timeout: 1500000 });
const RED = "rgb(255, 84, 73)";
try {
  await page.goto(url, { waitUntil: "networkidle" }); await ready();
  if (BEFORE) { await addPhotos(); await shot("1-before-render"); await view("1-before-render-screen"); check("Before pictures taken", true); }
  else if (PART === "fail") {
    await addPhotos();
    await page.evaluate(() => { window.VideoEncoder = undefined; window.MediaRecorder = undefined; });
    await page.click("#render"); await page.waitForTimeout(1500); await free();
    const f = await note(); await shot("5-failed");
    check("A render that fails: red notice says it didn't finish, the reason sits right under it, above the options", /didn.t finish/.test(f.text) && f.cls.includes("warn") && /can't export video/.test(f.status) && f.statusTop && f.saves === 0, f);
  } else if (PART === "set") {
    await addPhotos(); await page.click("#renderSet"); await page.waitForTimeout(2500);
    let flick = 0; const t = setInterval(() => {}, 1e6);
    await page.evaluate(() => { window.__seen = []; new MutationObserver(() => { const b = document.querySelector("#filmNote"); window.__seen.push(b.dataset.st + "|" + document.querySelector("#filmText strong")?.textContent); }).observe(document.querySelector("#filmNote"), { attributes: true, attributeFilter: ["data-st"] }); });
    await free(); clearInterval(t); await page.waitForTimeout(500);
    const seen = await page.evaluate(() => window.__seen), d = await note(); await shot("4-set-done");
    check("Full set: the keep-open warning stays up between the videos, then all 3 save buttons show in the notice", seen.slice(0, -1).every(s => s.startsWith("busy")) && d.cls.includes("done") && d.saves === 3 && /Your videos are ready/.test(d.text) && d.aboveOptions && d.fits, { seen, d });
    check("The three are named so they can be told apart", new Set(d.names).size === 3 && d.names.some(n => /MLS/.test(n)), d.names);
  } else if (PART === "business") {
    const r = await page.evaluate(async () => { await fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }); return 1; });
    await page.goto(url.replace("/studio", "/business/studio"), { waitUntil: "networkidle" }); await ready();
    const isBiz = await page.evaluate(() => document.body.classList.contains("rbs"));
    const a = await note(); await addPhotos(); const b = await note(); await shot("2-business-red");
    check("Business studio: quiet line with no photos, red warning once photos are in", isBiz && a.cls.includes("idle") && b.cls.includes("warn") && b.border === RED && b.aboveOptions, { isBiz, a, b });
  } else {
    const i = await note(); await shot("0-no-photos");
    check("Before any photos: the quiet 'finished videos will show up here' line, not an alarm", i.cls.includes("idle") && /finished videos will show up here/.test(i.text), i);
    await addPhotos();
    const a = await note(); await shot("1-before-render"); await view("1-before-render-screen");
    check("Photos in, nothing rendered: red warning above the options, with an icon and the word Warning", a.cls.includes("warn") && a.border === RED && /^Warning: no video to download yet/.test(a.text) && a.aboveOptions && a.icon && a.fits && a.size >= 15, a);
    const one = await page.evaluate(() => [...document.querySelectorAll(".export")][0].innerText.match(/show up (right )?here|shows up right here/g));
    check("Only one notice says where the video shows up (the old one at the bottom is gone)", one.length === 1 && await page.locator(".renders-empty").count() === 0, one);
    await page.click("#render"); await page.waitForFunction(() => /Rendering frame|Recording/.test(document.querySelector("#expStatus").textContent), null, { timeout: 120000 }); await page.waitForTimeout(1500);
    const b = await note(); await shot("2-rendering"); await view("2-rendering-screen");
    check("While it renders: red 'keep this tab open and in front' with progress right under it, above the options", /^Warning: keep this tab open and in front/.test(b.text) && b.border === RED && b.aboveOptions && b.statusTop && b.fits && await page.locator("#bar").isVisible(), b);
    await free(); await page.waitForTimeout(800);
    const d = await note(); await shot("3-done"); await view("3-done-screen");
    check("When it's done: green notice with a Save video button in the same spot, above the options", d.cls.includes("done") && d.saves === 1 && /ready to save/.test(d.text) && d.aboveOptions && d.fits, d);
    const inView = await page.evaluate(() => { const r = [...document.querySelectorAll("#filmSaves button")].find(b => /Save/.test(b.textContent)).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    check("The Save video button is on screen with the panel's title, no scrolling", inView);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.locator("#filmSaves button", { hasText: "Save video" }).click()]);
    const f = await dl.path(); check("Save video downloads a real video file", fs.statSync(f).size > 50000, { name: dl.suggestedFilename(), size: fs.statSync(f).size });
    const both = await page.evaluate(() => ({ hero: document.querySelectorAll("#heroRenders .res-item").length, heroHidden: document.querySelector("#heroResults").hidden, players: document.querySelectorAll("#renders video").length }));
    check("The save list at the top of the page and the player below still work", both.hero === 1 && !both.heroHidden && both.players === 1, both);
    await page.waitForTimeout(2500); await page.reload({ waitUntil: "networkidle" }); await ready();
    await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 2 && !document.body.classList.contains("locked"), null, { timeout: 60000 }); await page.waitForTimeout(500);
    const back = await note(); check("After a refresh the photos come back but the video doesn't, and the red warning says so", back.cls.includes("warn") && /no video to download yet/.test(back.text) && back.saves === 0, back);
    await page.evaluate(() => __LR.startNewListing(false)); await page.waitForTimeout(800);
    const nl = await note(); check("Start a new listing: back to the quiet line", nl.cls.includes("idle") && nl.saves === 0 && !nl.status, nl);
  }
} catch (e) { check("run finished", false, e.stack || String(e)); await page.screenshot({ path: path.join(OUT, "error.png") }).catch(() => {}); }
check("No page errors", errs.length === 0, errs.slice(0, 8));
await browser.close(); srv.kill();
process.exit(R.every(r => r.ok) ? 0 : 1);
