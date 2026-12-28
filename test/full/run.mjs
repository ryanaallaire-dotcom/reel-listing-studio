// Full-length listing through the Studio, the way a partner does it. PART picks the listing; each part is independent.
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { falMock, aiMock, startSite, ready, signIn, seg, state, save, sleep, TMP } from "./lib.mjs"; import { watch } from "./watch.mjs";
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), ROOT = process.env.SITE_ROOT || path.join(HERE, "..", ".."), PHOTOS = process.env.PHOTOS || path.join(HERE, "photos"), PART = process.env.PART || "social", OUT = path.join(process.env.OUT || path.join(ROOT, "ui-shots"), PART);
fs.mkdirSync(OUT, { recursive: true });
const P = { // count, target, style, music, extras
  social:  { n: 36, target: "social", style: "walk", music: "score" },
  youtube: { n: 36, target: "youtube", style: "luxe", music: "lib", song: "estate" },
  walklib: { n: 36, target: "youtube", style: "walk", music: "lib", song: "bright" },
  all:     { n: 40, target: "all", style: "bold", music: "track" },
  stay:    { n: 36, target: "social", style: "stay", music: "off", hol: "sleigh", aioff: true },
  phone:   { n: 36, target: "social", style: "walk", music: "score", phone: true },
  small:   { n: 8, target: "social", style: "walk", music: "score" },
}[PART]; if (process.env.N) P.n = +process.env.N; if (process.env.STYLE) P.style = process.env.STYLE;
const port = 19000 + (process.pid % 700) * 3, log = []; const t00 = Date.now(), T = () => ((Date.now() - t00) / 1000).toFixed(0) + "s";
const rep = { part: PART, os: process.platform, steps: [], videos: [], errors: [] }, put = () => fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(rep, null, 1));
const step = (name, d) => { rep.steps.push({ t: T(), name, d }); console.log(T(), name, d === undefined ? "" : JSON.stringify(d).slice(0, 900)); put(); };
const bad = (name, ok, d) => { rep.steps.push({ t: T(), name, ok: !!ok, d }); console.log(T(), ok ? "PASS" : "FAIL", name, ok ? "" : JSON.stringify(d ?? "").slice(0, 700)); put(); };
const fal = await falMock(port + 1, { delay: +process.env.CLIP_DELAY || 1500 }), ai = await aiMock(port + 2, { live: i => i % 7 === 2 ? ["ceiling_fan"] : i % 7 === 4 ? ["ceiling_fan", "fireplace"] : i % 7 === 5 ? ["fireplace"] : [] });
const srv = await startSite(ROOT, port, port + 1, port + 2);
const { launch } = await import(process.env.LAUNCH || "./launch.mjs"); const { browser, ctxOpts, info, prep } = await launch({ phone: P.phone });
const ctx = await browser.newContext({ viewport: P.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, ...(P.phone ? { deviceScaleFactor: 3, isMobile: true, hasTouch: true, screen: { width: 390, height: 844 } } : {}), acceptDownloads: true, ...ctxOpts });
const page = await ctx.newPage(); if (prep) await prep(page); page.setDefaultTimeout(60000);
page.on("pageerror", e => { rep.errors.push("pageerror " + e.message.slice(0, 300)); put(); }); page.on("console", m => { if (/error|warning/.test(m.type())) { const x = m.text().slice(0, 240); if (rep.errors.length < 60 && !/GPU stall|GL Driver/.test(x)) rep.errors.push(m.type() + " " + x); } });
page.on("dialog", d => { step("dialog", d.type() + " " + d.message()); d.accept().catch(() => {}); });
const shot = n => page.screenshot({ path: path.join(OUT, n + ".png") }).catch(() => {});
const LIMIT = (+process.env.LIMIT_MIN || 150) * 60e3;
// wait until nothing is being built or rendered, noting every message the person sees on the way
async function settle(label) { const seen = []; let last = "", t = Date.now(), prev = ""; const t0 = Date.now(); await sleep(1500);
  for (;;) { const s = await state(page).catch(() => null); if (s) { const k = (s.act + " || " + s.exp + " || " + s.go).replace(/\d+/g, "#"); if (k !== last) { last = k; seen.push([T(), s.act.slice(0, 160), s.exp.slice(0, 200)]); console.log("   ", T(), s.act.slice(0, 120), "|", s.exp.slice(0, 120)); t = Date.now(); }
      const idle = await page.evaluate(() => !document.body.classList.contains("locked") && !document.querySelector("#render").disabled && !document.querySelector("#go").disabled && !document.querySelector("#renderSet").disabled); if (idle) { await sleep(1200); if (await page.evaluate(() => !document.body.classList.contains("locked"))) break; } }
    if (Date.now() - t0 > LIMIT) { step(label + ": gave up waiting", s); await shot("stuck-" + label); throw new Error("stuck in " + label); } await sleep(1000); }
  const s = await state(page); step(label + " finished", { took: Math.round((Date.now() - t0) / 1000), ...s, seen }); return s; }
async function watchAll(label) { const n = await page.locator("#heroRenders .res-item").count(); const files = [];
  for (let i = 0; i < n; i++) { const f = await save(page, i, OUT); const keep = path.join(OUT, `${label}-${i + 1}.mp4`); fs.renameSync(f, keep); const name = path.basename(f); if (process.env.NO_FFPROBE) { rep.videos.push({ label, i, name, size: fs.statSync(keep).size }); continue; }
    const w = watch(keep, path.join(OUT, `${label}-${i + 1}.jpg`)); w.name = name; w.label = label; rep.videos.push(w); console.log(T(), "WATCHED", JSON.stringify({ ...w, db: undefined })); files.push(w); } put(); return files; }
try {
  await page.goto(`http://127.0.0.1:${port}/studio`, { waitUntil: "load" }); await ready(page); await signIn(page); await page.reload({ waitUntil: "load" }); await ready(page); step("open", { ...info, ua: await page.evaluate(() => navigator.userAgent), gpu: await page.evaluate(() => { const g = document.createElement("canvas").getContext("webgl"); const e = g && g.getExtension("WEBGL_debug_renderer_info"); return g ? g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) : "none"; }) });
  // 1. upload
  await page.check("#rightsOk"); const files = fs.readdirSync(PHOTOS).filter(f => /\.jpe?g$/i.test(f)).sort().slice(0, Math.min(P.n + 2, 46)).map(f => path.join(PHOTOS, f));
  await page.setInputFiles("#autoFile", files); await page.waitForSelector("#pendingNote:not([hidden])"); await page.selectOption("#count", String(P.n)); await sleep(1500);
  step("uploaded", { files: files.length, note: await page.textContent("#pendingText"), count: await page.textContent("#countNote") }); await shot("1-uploaded");
  // labels typed before the build
  await page.click("#pendingLabels"); await sleep(600); const caps = page.locator("#photos .ph input[type=text]"); await caps.nth(1).fill("Grand Foyer"); await caps.nth(5).fill("Primary Suite & Bath"); await sleep(300);
  // details, logo, headshot
  const set = async (k, v) => { await page.locator(`section[aria-labelledby="h-listing"] [data-k="${k}"], section[aria-labelledby="h-agent"] [data-k="${k}"]`).first().fill(v); };
  for (const [k, v] of [["price", "$1,150,000"], ["address", "4210 Test Harbor Drive"], ["city", "Sampletown, GA"], ["beds", "5"], ["baths", "4.5"], ["sqft", "5,120"], ["headline", "Room for everyone, close to everything"], ["highlights", "Chef's kitchen\nTennis court\nTwo fireplaces\nGame room"], ["agent", "Casey Testperson"], ["brokerage", "Sample Realty Group"], ["phone", "(555) 555-0188"], ["web", "example.com/tour"]]) await set(k, v);
  await page.setInputFiles("#logoFile", path.join(HERE, "logo.png")); await page.setInputFiles("#headFile", path.join(HERE, "head.jpg")); await sleep(1200);
  await page.selectOption("#styleSel", P.style); await seg(page, "targetSeg", P.target); if (P.aioff) await seg(page, "clipSeg", "0"); if (P.hol) await seg(page, "holSeg", P.hol);
  // music
  if (P.music === "track") { await page.setInputFiles("#trackFile", path.join(HERE, "track.mp3")); await sleep(2500); } else await seg(page, "musicSeg", P.music);
  if (P.music === "lib") { await sleep(500); const mood = await page.evaluate(id => __LR.MUSIC_LIB.find(m => m[0] === id)[1], P.song); await seg(page, "moodSeg", mood); await page.locator(`#musicSongs .song[data-id="${P.song}"] .mpick`).click(); await page.waitForFunction(() => __LR.libState.id || __LR.libState.err, null, { timeout: 90000 }); step("song", await page.evaluate(() => __LR.libState)); }
  step("ready to make", await page.evaluate(() => ({ music: document.querySelector("#trackName").textContent, clip: document.querySelector("#clipNote").textContent, len: document.querySelector("#countNote").textContent, o: __LR.S.o }))); await shot("2-ready");
  // 2. make
  await page.click("#go"); await sleep(4000); await shot("3-making"); let s = await settle("make"); await shot("4-made"); await page.locator("#heroResults").screenshot({ path: path.join(OUT, "4-results.png") }).catch(() => {});
  bad("a video came out", s.rows.length === (P.target === "all" ? 3 : 1), s.rows); step("clips asked for", { fal: fal.calls.length, ai: ai.calls.length, report: await page.evaluate(() => __LR.clipReport().filter(r => r.status !== "ok")) });
  const a = await watchAll("first"); bad("sound in every video", P.music === "off" || a.every(x => x.db), a.map(x => x.a));
  // 3. fine-tune, then update
  if (!process.env.SHORT) {
    await page.evaluate(() => { document.querySelector("#fineTune").open = true; }); const c2 = page.locator("#photos .ph input[type=text]"); await c2.nth(2).fill("Renamed After Render"); await page.locator("#photos .ph").nth(4).locator('[data-a="x"]').click(); await page.locator("#photos .ph").nth(3).locator('[data-a="r"]').click(); await set("price", "$1,099,000"); await page.selectOption("#status2", "Just Sold"); await seg(page, "musicSeg", P.music === "off" ? "score" : P.music); await sleep(500);
    const calls = fal.calls.length; await page.click("#updateBtn"); s = await settle("update"); await shot("5-updated"); step("update cost", { newClips: fal.calls.length - calls }); await watchAll("second"); }
} catch (e) { bad("run finished", false, e.stack || String(e)); await shot("error"); }
step("page errors", rep.errors.length); put(); await browser.close(); srv.kill(); fal.close(); ai.close(); process.exit(rep.steps.some(x => x.ok === false) ? 1 : 0);
