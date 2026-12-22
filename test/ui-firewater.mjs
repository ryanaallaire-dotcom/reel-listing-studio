// Throwaway: Alan's two errors. A chosen fire must show up (an unlit fireplace is re-made and reported),
// and Water on a bathroom shot asks the video model for the faucet to run.
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18983, FALP = 18984;
const R = []; const check = (n, ok, d = "") => { R.push({ name: n, ok: !!ok, detail: typeof d === "string" ? d : JSON.stringify(d) }); console.log((ok ? "PASS " : "FAIL ") + n + " " + (typeof d === "string" ? d : JSON.stringify(d))); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R }, null, 2)); };
const vid = path.join(os.tmpdir(), "fw-clip.mp4");
spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=960x640:rate=24", "-t", "5", "-c:v", "libvpx-vp9", "-b:v", "1M", "-pix_fmt", "yuv420p", vid]);
const calls = [];
const fal = http.createServer(async (req, res) => { let b = ""; for await (const c of req) b += c;
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.method === "POST") { const j = JSON.parse(b); calls.push({ path: req.url, prompt: j.prompt, neg: j.negative_prompt }); const id = "r" + calls.length; return send({ request_id: id, status_url: `http://127.0.0.1:${FALP}/st/${id}`, response_url: `http://127.0.0.1:${FALP}/res/${id}` }); }
  if (req.url.startsWith("/st/")) return send({ status: "COMPLETED" });
  if (req.url.startsWith("/res/")) return send({ video: { url: `http://127.0.0.1:${FALP}/v.mp4` } });
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(fs.readFileSync(vid)); }
  send({}, 404); });
await new Promise(r => fal.listen(FALP, "127.0.0.1", r));
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uifw.db"), ADMIN_EMAILS: "owner@test.invalid", FAL_KEY: "fal-test:secret", FAL_QUEUE_BASE: `http://127.0.0.1:${FALP}`, CLIP_POLL_MS: "100", ALLOW_LOCAL_FETCH: "1" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const errs = [];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("dialog", d => d.accept().catch(() => {}));
page.on("pageerror", e => errs.push("pageerror: " + e.message));
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting") && !document.querySelector(`#pipe li[data-s="clips"]`).hidden, null, { timeout: 30000 }); await page.waitForTimeout(1500); await page.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true)); };
// the AI that looks at the finished clip: answers set per case, prompts kept
const setAI = reply => page.evaluate(rp => { window.__aiAsked = []; __LR.setSample({ json: async (q) => { window.__aiAsked.push(q); return rp; } }); }, reply);
const run = (i, live, extra = {}) => page.evaluate(async ([i, live, extra]) => { const L = __LR, P = L.S.photos.filter(p => !p.sample && !p.isVideo || p.aiClip);
  const p = L.S.photos.filter(x => !x.sample)[i]; const base = p.aiClip && p.srcPhoto ? p.srcPhoto : p; Object.assign(base, { kind: "int", live, movers: "" }, extra);
  if (p !== base) L.S.photos[L.S.photos.indexOf(p)] = base; L.build(); L.renderPhotos();
  const r = await L.makeClips(1, null, [base]); const rep = L.clipReport(); return { r, rep: rep[rep.length - 1], asked: window.__aiAsked.length, q: (window.__aiAsked[0] || "").slice(0, 900) }; }, [i, live, extra]);
try {
  await page.goto(`http://127.0.0.1:${PORT}/studio`, { waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }));
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; });
  await page.setInputFiles("#file", [1, 2, 3].map(i => path.join(DIR, "fixtures", `photo${i}.jpg`)));
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 3, null, { timeout: 30000 });
  await page.evaluate(() => { __LR.S.photos = __LR.S.photos.filter(p => !p.sample); __LR.build(); __LR.renderPhotos(); });
  // 1. Fire chosen, the clip comes back with no fire at all (the AI finds nothing to check): it used to pass as fine
  await setAI({ items: [] }); let n = calls.length;
  const a = await run(0, ["fireplace"], { caption: "Great Room", userMoves: true });
  check("Fire chosen but missing from the clip: made again automatically", calls.length - n === 2, { calls: calls.length - n, a });
  check("Fire chosen but missing: the report says the fire didn't show up", a.rep && a.rep.status === "low" && /fire you chose didn't show up/.test(await page.evaluate(() => { __LR.renderReport(); return document.querySelector("#shotReport")?.textContent || ""; })), a.rep);
  check("The clip check asks about every fireplace, lit or not", /EVERY fireplace \(lit or not\)/.test(a.q) && /real flames in the fireplace/.test(a.q), a.q.slice(0, 300));
  await page.screenshot({ path: path.join(OUT, "01-fire-missing.png") });
  // 2. Fire chosen, the AI sees the fireplace but no flames
  await setAI({ items: [{ thing: "fireplace", box: [0.3, 0.4, 0.6, 0.8], moving: false }] }); n = calls.length;
  const b = await run(1, ["fireplace"], { caption: "Family Room", userMoves: true });
  check("Unlit fireplace in the clip: made again and reported", calls.length - n === 2 && b.rep && b.rep.status === "low", { calls: calls.length - n, rep: b.rep });
  // 3. Fire chosen and burning: kept, no extra credit
  await setAI({ items: [{ thing: "fireplace fire", box: [0.2, 0.2, 0.8, 0.8], moving: true }] }); n = calls.length;
  const c = await run(1, ["fireplace"], { caption: "Family Room", userMoves: true });
  check("Burning fire in the clip: kept on the first try", calls.length - n === 1 && c.rep && c.rep.status === "ok", { calls: calls.length - n, rep: c.rep });
  // 4. Water on a bathroom shot, pressed on the card: the faucet runs
  await page.evaluate(() => { const p = __LR.S.photos.filter(x => !x.sample)[2]; Object.assign(p, { kind: "int", caption: "Primary Bath", live: [], movers: "" }); __LR.renderPhotos(); });
  await page.click(`#photos > :nth-child(3) .ph-moves button[data-m=water]`);
  const w = await page.evaluate(() => { const p = __LR.S.photos.filter(x => !x.sample)[2]; return { live: p.live, user: p.userMoves, on: document.querySelector(`#photos > :nth-child(3) .ph-moves button[data-m=water]`).getAttribute("aria-pressed") }; });
  check("Water pressed on a bathroom shot: the shot asks for the faucet, chip shows on", w.live.includes("faucet") && w.user && w.on === "true", w);
  await page.screenshot({ path: path.join(OUT, "04-water-chip.png") });
  await setAI({ items: [{ thing: "bathroom faucet", box: [0.4, 0.3, 0.6, 0.6], moving: true }] }); n = calls.length;
  const d = await page.evaluate(async () => { const p = __LR.S.photos.filter(x => !x.sample)[2]; const r = await __LR.makeClips(1, null, [p]); const rep = __LR.clipReport(); return { r, rep: rep[rep.length - 1], q: (window.__aiAsked[0] || "").slice(0, 900) }; });
  const last = calls[calls.length - 1] || {};
  check("Water on: the video model is asked for water running from the faucet, counters dry", /water runs from the faucet/i.test(last.prompt || "") && /stay completely dry/.test(last.prompt || "") && !/running water|faucet turning on/.test(last.neg || "") && /puddles/.test(last.neg || ""), (last.prompt || "").slice(0, 220));
  check("Water on: the clip check looks for water running from the faucet", /water running from the faucet/.test(d.q) && d.rep && d.rep.status === "ok" && calls.length - n === 1, { rep: d.rep, calls: calls.length - n });
  // 5. A faucet the labeler spotted on its own (Water not pressed): no running water, as before
  await page.setInputFiles("#file", [path.join(DIR, "fixtures", "photo4.jpg")]);
  await page.waitForFunction(() => __LR.S.photos.some(p => !p.sample && !p.isVideo), null, { timeout: 30000 });
  n = calls.length; await setAI({ items: [] });
  await page.evaluate(async () => { const p = __LR.S.photos.filter(x => !x.sample && !x.isVideo)[0]; Object.assign(p, { kind: "int", caption: "Kitchen", live: ["faucet"], movers: "", userMoves: false }); await __LR.makeClips(1, null, [p]); });
  const k = calls[n] || {};
  check("Faucet spotted by the AI but Water not pressed: kitchens stay dry", !/faucet/i.test(k.prompt || "") && /No water runs or pours anywhere/.test(k.prompt || "") && /running water/.test(k.neg || ""), (k.prompt || "").slice(0, 200));
  // 6. survives a reload: Water stays on for the bathroom
  await page.waitForTimeout(3000); await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length >= 3, null, { timeout: 60000 });
  const w2 = await page.evaluate(() => [...document.querySelectorAll("#photos .ph-moves")].map(m => m.querySelector("button[data-m=water]").getAttribute("aria-pressed")));
  check("After a reload: Water still on for the bathroom shot only (the kitchen's spotted faucet stays off)", w2.filter(x => x === "true").length === 1, w2);
  await page.screenshot({ path: path.join(OUT, "06-after-reload.png"), fullPage: false });
} catch (e) { check("run finished", false, e.stack || String(e)); }
check("No page errors", errs.length === 0, errs.slice(0, 8));
await browser.close(); srv.kill(); fal.close();
process.exit(R.every(r => r.ok) ? 0 : 1);
