// Shared pieces for the full-length Studio test: stand-in AI services, the real server, a browser, and a walk through the page.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import crypto from "node:crypto";
import { spawn, execFileSync, execFile } from "node:child_process";
export const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "rlsfull-"));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
const FF = process.env.FFMPEG || "ffmpeg", CODEC = process.env.CLIP_CODEC || "libx264";
// Stand-in for the AI motion service: turns the photo it's sent into a 5 s, 24 fps clip, as the real one does, with a frame counter
export function falMock(port, { delay = 1500, stand = null, still = false } = {}) {
  const calls = [], files = new Map();
  const srv = http.createServer(async (req, res) => {
    const send = (o, st = 200) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST") { let b = ""; for await (const c of req) b += c; const j = JSON.parse(b), im = j.image_url || j.start_image_url, id = crypto.randomUUID();
      const h = crypto.createHash("sha1").update(im).digest("hex").slice(0, 10); calls.push({ at: Date.now(), model: req.url, h, prompt: j.prompt, neg: j.negative_prompt });
      const jpg = path.join(TMP, h + ".jpg"), out = path.join(TMP, h + ".mp4"); fs.writeFileSync(jpg, Buffer.from(im.split(",")[1], "base64"));
      const f = { ready: false, out, t: Date.now() }; files.set(id, f);
      const done = () => setTimeout(() => { f.ready = true; }, delay);
      if (stand) { f.out = stand; done(); } else if (fs.existsSync(out)) done(); else execFile(FF, ["-v", "error", "-y", "-loop", "1", "-framerate", "24", "-i", jpg, "-f", "lavfi", "-i", "color=red:s=90x90:r=24", "-t", "5.04", "-filter_complex", `[0:v]crop=trunc(iw/2)*2:trunc(ih/2)*2[a];[a][1:v]overlay=x='${still ? 0 : "mod(n*9,W-90)"}':y=H*0.8,format=yuv420p`, "-c:v", CODEC, ...(CODEC === "libx264" ? ["-preset", "ultrafast", "-g", "48", "-movflags", "+faststart"] : ["-deadline", "realtime", "-cpu-used", "8", "-b:v", "3M", "-g", "24"]), out], e => { if (e) console.error("clip", e.message.slice(-300)); done(); });
      return send({ request_id: id, status_url: `http://127.0.0.1:${port}/st/${id}`, response_url: `http://127.0.0.1:${port}/res/${id}` }); }
    const [, k, id] = req.url.split("/"); const f = files.get(id);
    if (k === "st" && f) return send({ status: f.ready ? "COMPLETED" : "IN_PROGRESS" });
    if (k === "res" && f) return send({ video: { url: `http://127.0.0.1:${port}/v/${id}` } });
    if (k === "v" && f) { res.writeHead(200, { "content-type": "video/mp4", "content-length": fs.statSync(f.out).size }); return fs.createReadStream(f.out).pipe(res); }
    res.writeHead(404); res.end();
  });
  return new Promise(r => srv.listen(port, "127.0.0.1", () => r({ calls, close: () => srv.close() })));
}
// Stand-in for the labels and the motion check. fail(n, prompt) -> true makes that call fail like a busy service does
export function aiMock(port, { fail = () => false, live = () => [], moving = true } = {}) {
  const calls = []; let n = 0;
  const srv = http.createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c; const j = JSON.parse(b), content = j.messages[0].content, imgs = content.filter(c => c.type === "image").length, text = content.find(c => c.type === "text").text;
    const kind = /directing a high-end/.test(text) ? "label" : /more photos from the same/.test(text) ? "label2" : /What should be moving/.test(text) ? "motion" : /final quality check/.test(text) ? "flaw" : "other";
    const k = ++n; calls.push({ k, kind, imgs, at: Date.now() });
    if (fail(calls.filter(c => c.kind === kind).length, kind)) { res.writeHead(529, { "content-type": "application/json" }); return res.end('{"error":{"message":"Overloaded"}}'); }
    await sleep(150);
    let o = {}; const base = calls.filter(c => c.kind.startsWith("label")).reduce((a, c) => a + c.imgs, 0) - imgs;
    if (kind.startsWith("label")) o = { labels: Array.from({ length: imgs }, (_, i) => `Room Number ${base + i + 1}`), kinds: Array.from({ length: imgs }, (_, i) => i % 6 === 0 ? "ext" : i % 6 === 5 ? "detail" : "int"), live: Array.from({ length: imgs }, (_, i) => live(base + i)), movers: Array(imgs).fill(""), order: Array.from({ length: imgs }, (_, i) => i + 1) };
    if (kind === "motion") o = { items: [{ thing: "ceiling fan", box: [0.05, 0.75, 0.95, 0.98], moving }] };
    if (kind === "flaw") o = { problems: [], shown: true };
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(o) }], stop_reason: "end_turn" }));
  });
  return new Promise(r => srv.listen(port, "127.0.0.1", () => r({ calls, close: () => srv.close() })));
}
export async function startSite(root, port, falPort, aiPort, env = {}) {
  const p = spawn(process.execPath, ["server.js"], { cwd: root, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, PORT: String(port), DB_PATH: path.join(TMP, `s${port}.db`), CLIP_DIR: path.join(TMP, "clips" + port), ADMIN_EMAILS: "owner@test.invalid", FAL_KEY: "k:s", FAL_QUEUE_BASE: `http://127.0.0.1:${falPort}`, ANTHROPIC_API_KEY: "x", ANTHROPIC_BASE: `http://127.0.0.1:${aiPort}`, CLIP_POLL_MS: "500", ALLOW_LOCAL_FETCH: "1", ...env } });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return p; } catch {} await sleep(250); }
  throw new Error("server didn't start");
}
export const ready = page => page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting") && !document.body.classList.contains("locked"), null, { timeout: 90000 });
export async function signIn(page) { await page.evaluate(async () => { const r = await fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123", terms: true }) }); if (!r.ok) await fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@test.invalid", password: "owner-pass-123" }) }); }); }
export const seg = (page, id, v) => page.locator(`#${id} button[data-v="${v}"]`).click();
export const state = page => page.evaluate(() => { const L = window.__LR, a = document.querySelector("#activity"); return { total: L.TOTAL, segs: L.SEGS.length, photos: L.S.photos.filter(p => !p.sample).length, ai: L.S.photos.filter(p => p.aiClip).length, depth: L.S.photos.filter(p => p.depth).length, glOK: L.glOK(), go: document.querySelector("#goStatus").textContent, exp: document.querySelector("#expStatus").textContent, upd: document.querySelector("#updateStatus").textContent, act: a && !a.hidden ? a.innerText.replace(/\s+/g, " ") : "", pipe: [...document.querySelectorAll("#pipe li")].map(l => `${l.dataset.s}:${l.className}:${l.querySelector("small").textContent}`).join(" "), rows: [...document.querySelectorAll("#heroRenders .res-item")].map(r => r.querySelector("b").textContent + " | " + r.querySelector(".small").textContent) }; });
export async function save(page, i, out) { const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.locator("#heroRenders .res-item").nth(i).locator("button", { hasText: /Save/ }).click()]); const f = path.join(out, d.suggestedFilename()); await d.saveAs(f); return f; }
