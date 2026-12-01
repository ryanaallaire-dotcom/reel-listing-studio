// Virtual staging: furnishes a photo of an empty room through an image-editing model on fal.ai.
// The Studio sends the photo plus a style and a room type picked from fixed lists; the wording sent
// to the model is written here, so nobody can ask it to change walls, windows or anything permanent.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { plainFetch, httpError, fetchToFile } from "./safe-fetch.js";

const MODEL = process.env.STAGING_MODEL || "google/nano-banana-2.1/edit";
const QUEUE = process.env.FAL_QUEUE_BASE || "https://queue.fal.run";
const LOOKS = Math.min(4, Math.max(1, +process.env.STAGING_LOOKS || 2));      // looks per credit, the agent picks one
const RESOLUTION = ["1K", "2K", "4K"].includes(process.env.STAGING_RESOLUTION) ? process.env.STAGING_RESOLUTION : "2K";
export const stagingEnabled = () => !!process.env.FAL_KEY && process.env.STAGING !== "off";
export const stagingModel = () => MODEL;

export const STYLES = {
  modern: { name: "Modern", text: "clean modern style: simple low-profile furniture, neutral white, warm gray and black accents, light wood, simple art and a few green plants" },
  transitional: { name: "Transitional", text: "warm transitional style: comfortable classic shapes, cream and soft taupe fabrics, warm wood, a few brass accents and soft layered textures" },
  farmhouse: { name: "Farmhouse", text: "modern farmhouse style: natural and white-washed wood, crisp white and oatmeal fabrics, warm black metal accents, woven textures and simple greenery" },
  scandinavian: { name: "Scandinavian", text: "Scandinavian style: light oak, white and soft gray, cozy textiles, minimal decor and a few plants" },
  coastal: { name: "Coastal", text: "relaxed coastal style: white and sand-colored fabrics, light natural wood, rattan and linen textures, soft blue accents" },
  midcentury: { name: "Mid-century", text: "mid-century modern style: walnut wood, tapered legs, clean lines, warm mustard, olive and cream accents, simple graphic art" },
  luxury: { name: "Luxury", text: "upscale luxury style: tailored furniture in ivory and charcoal, marble and brushed brass accents, plush rugs, elegant lamps and curated decor" },
};
// what a stager would put in each kind of room
export const ROOMS = {
  auto: { name: "Let AI decide", room: "room", add: "furniture that suits how this room would most likely be used, chosen the way a professional home stager would" },
  living: { name: "Living room", room: "living room", add: "a sofa, accent chairs, a coffee table, side tables with lamps, a rug, art and a few plants" },
  family: { name: "Family room", room: "family room", add: "a comfortable sofa or sectional, a coffee table, a media console, a rug, lamps and a few plants" },
  bedroom: { name: "Bedroom", room: "bedroom", add: "a queen bed with neatly made bedding against a wall, nightstands with lamps, a rug, a bench or chair, art and a plant" },
  primary: { name: "Primary bedroom", room: "primary bedroom", add: "a king bed with neatly made bedding against a wall, nightstands with lamps, a large rug, a bench at the foot of the bed, a chair, art and a plant" },
  kids: { name: "Kid's room", room: "child's bedroom", add: "a twin bed with cheerful bedding, a nightstand with a lamp, a small desk or reading chair, a rug and simple playful decor" },
  nursery: { name: "Nursery", room: "nursery", add: "a crib, a glider chair, a dresser, a soft rug and gentle decor" },
  dining: { name: "Dining room", room: "dining room", add: "a dining table with chairs sized to the room, centered under any existing light fixture, a rug and a sideboard or art" },
  office: { name: "Home office", room: "home office", add: "a desk with an office chair, a bookshelf or credenza, a lamp, a rug and a plant" },
  basement: { name: "Basement", room: "finished basement", add: "a comfortable sectional, a coffee table, a media console, a rug, lamps and a few plants" },
  sunroom: { name: "Sunroom", room: "sunroom", add: "comfortable lounge chairs or a sofa, a coffee table, a rug and plenty of plants" },
};
const ASPECTS = ["21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16"];

export function stagingPrompt(style, room) {
  const s = STYLES[style] || STYLES.transitional, r = ROOMS[room] || ROOMS.auto;
  return `Virtually stage this real estate listing photo of an empty ${r.room}. Add ${r.add}, in a ${s.text}. Size everything realistically for the room and arrange it the way a professional home stager would: leave clear walkways, keep every door, closet door, window and fireplace unblocked, and keep anything placed in front of a window lower than the window sill.

This is an edit of the existing photo, not a new photo. Keep the camera position, angle, lens, zoom and framing exactly the same, so the result lines up with the original. Keep every permanent part of the home exactly as it is: walls and paint colors, floors, ceiling, windows and the view through them, doors and closet doors, trim, light fixtures, ceiling fans, switches, outlets, vents, fireplace and hearth, stairs and railings, support posts, cabinets, countertops and built-ins. If part of a kitchen or another room shows, leave it exactly as it is. Do not add, remove, move, resize or restyle any of them. Do not add windows, doors or walls. Do not change the lighting, the time of day or the view outside. Do not add people or pets, and do not add any text, letters, numbers, logos or watermarks: wall art shows pictures only (abstract art, landscapes, botanicals or photographs), never words or signs, and pillows, books and decor carry no writing. Only add movable furniture and decor, and set any TV on a stand or console, never mounted on the wall.

The result must be photorealistic and match the photo's light, shadows, perspective and lens, like a real staged home photographed for the MLS.`;
}

// the photo fal downloads when STAGING_IMAGE_MODE=url (default: sent inside the request)
const sources = new Map();
export function stageSource(token) { const e = sources.get(token); if (!e || e.exp < Date.now()) throw httpError(404, "Not found."); return e; }

const jobs = new Map();       // id -> { status, error, files, owner, createdAt, retried, free }
const JOB_TTL = 3600e3;
const DIR = path.join(process.env.CLIP_DIR || path.join(os.tmpdir(), "rls-clips"), "staging");
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
const dropJob = (k, j) => { for (const f of j.files || []) fs.rm(f.file, { force: true }, () => {}); jobs.delete(k); };
setInterval(() => { const now = Date.now();
  for (const [k, j] of jobs) if (now - j.createdAt > JOB_TTL || (j.servedAt && now - j.servedAt > 15 * 60e3)) dropJob(k, j);
  for (const [k, e] of sources) if (e.exp < now) sources.delete(k);
}, 60e3).unref();

const falKey = () => String(process.env.FAL_KEY || "").trim().replace(/^["']|["']$/g, "").replace(/^Key\s+/i, "").trim();
const falHeaders = () => ({ authorization: `Key ${falKey()}`, "content-type": "application/json" });
const okFalUrl = u => { try { const x = new URL(u); return x.protocol === "https:" || (process.env.ALLOW_LOCAL_FETCH === "1" && x.protocol === "http:"); } catch { return false; } };
const falWhy = j => { const d = j && (j.detail ?? j.error ?? j.message); if (!d) return "";
  const t = Array.isArray(d) ? d.map(x => x.msg || x.message || JSON.stringify(x)).join("; ") : typeof d === "string" ? d : JSON.stringify(d);
  return t.replace(/\s+/g, " ").slice(0, 160); };

// A free second try is allowed once per paid job, when the Studio's check finds every look changed the room.
// It returns the paid job, or null when no free try is due.
export function freeRetryOf(id, owner) {
  const j = jobs.get(String(id || ""));
  if (!j || j.owner !== owner || j.free || j.retried || j.status !== "done") return null;
  return j;
}

// checked before anything is charged or counted
export function checkStaging({ image, style, room } = {}) {
  if (!stagingEnabled()) throw httpError(404, "Virtual staging isn't set up on this server.");
  if (!Object.hasOwn(STYLES, String(style))) throw httpError(400, "Pick a staging style.");
  if (!Object.hasOwn(ROOMS, String(room))) throw httpError(400, "Pick the kind of room.");
  const m = String(image || "").match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw httpError(400, "Send the photo as a JPG, PNG or WebP.");
  if (m[2].length > 5_500_000) throw httpError(413, "That photo is too large to stage. It should be under 4 MB.");
  return m;
}

export function startStaging({ image, style, room, aspect }, owner, { onFail, publicBase, retryOf } = {}) {
  const m = checkStaging({ image, style, room });
  let imageUrl = image;
  if (process.env.STAGING_IMAGE_MODE === "url" && publicBase && /^https:\/\//.test(publicBase)) {
    const token = crypto.randomBytes(24).toString("hex");
    sources.set(token, { buf: Buffer.from(m[2], "base64"), type: `image/${m[1]}`, exp: Date.now() + 30 * 60e3 });
    imageUrl = `${publicBase.replace(/\/$/, "")}/api/stage-src/${token}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
  }
  const id = crypto.randomUUID();
  const job = { status: "queued", createdAt: Date.now(), owner, files: [], free: !!retryOf };
  if (retryOf) retryOf.retried = true;
  jobs.set(id, job);
  const payload = { prompt: stagingPrompt(style, room), image_urls: [imageUrl], num_images: LOOKS, resolution: RESOLUTION, output_format: "jpeg",
    aspect_ratio: ASPECTS.includes(aspect) ? aspect : "auto", seed: crypto.randomInt(1, 2 ** 31 - 1) };
  run(job, payload).catch(e => {
    job.status = "failed"; try { onFail && onFail(id); } catch {}
    if (retryOf) retryOf.retried = false;     // a free try that broke on our side can be tried again
    job.error = e.message === "OUT_OF_FAL_BALANCE" ? "Virtual staging is paused for a moment on our side. Your credit was not used; please try again later."
      : e.status ? e.message : "The staging service had a problem. Your credit was not used; please try again.";
    if (!e.status) console.error("staging failed", e);
  });
  return id;
}

async function run(job, payload) {
  const sub = await plainFetch(`${QUEUE}/${MODEL}`, { method: "POST", headers: falHeaders(), timeout: 60000, body: JSON.stringify(payload) });
  payload.image_urls = null;   // the photo is no longer needed in memory
  let s = {}; try { s = JSON.parse(sub.buf.toString("utf8") || "{}"); } catch {}
  if (sub.status === 402 || /balance|exhausted|billing/i.test((s.detail && JSON.stringify(s.detail)) || "")) { console.error("fal out of balance (staging)", sub.status, sub.buf.toString("utf8").slice(0, 300)); throw httpError(502, "OUT_OF_FAL_BALANCE"); }
  if (sub.status === 401 || sub.status === 403) { console.error("fal rejected key (staging)", sub.status, sub.buf.toString("utf8").slice(0, 300)); throw httpError(502, "The staging service couldn't start right now. Your credit was not used; please try again later."); }
  if (sub.status >= 400 || !s.request_id) { console.error("fal staging submit", sub.status, sub.buf.toString("utf8").slice(0, 500));
    throw httpError(502, `The staging service couldn't take that photo${falWhy(s) ? ` (${falWhy(s)})` : ""}. Your credit was not used.`); }
  const statusUrl = s.status_url || `${QUEUE}/${MODEL}/requests/${s.request_id}/status`;
  const resultUrl = s.response_url || `${QUEUE}/${MODEL}/requests/${s.request_id}`;
  job.status = "working";
  const deadline = Date.now() + 6 * 60e3;
  for (;;) {
    if (Date.now() > deadline) throw httpError(504, "Staging took too long. Your credit was not used; please try again.");
    await new Promise(r => setTimeout(r, +process.env.CLIP_POLL_MS || 3000));
    const st = await plainFetch(statusUrl, { headers: falHeaders(), timeout: 30000 });
    let sj = {}; try { sj = JSON.parse(st.buf.toString("utf8") || "{}"); } catch {}
    if (sj.status === "COMPLETED") { if (sj.error) { console.error("fal staging finished with error", JSON.stringify(sj).slice(0, 500)); throw httpError(502, `The staging service couldn't stage that photo (${falWhy(sj)}). Your credit was not used.`); } break; }
    if (sj.status && !["IN_QUEUE", "IN_PROGRESS"].includes(sj.status)) throw httpError(502, "The staging service couldn't finish that photo. Your credit was not used.");
  }
  let res = await plainFetch(resultUrl, { headers: falHeaders(), timeout: 60000 });
  let rj = {}; try { rj = JSON.parse(res.buf.toString("utf8") || "{}"); } catch {}
  if ((res.status === 404 || res.status === 405) && resultUrl !== `${QUEUE}/${MODEL}/requests/${s.request_id}`) {
    res = await plainFetch(`${QUEUE}/${MODEL}/requests/${s.request_id}`, { headers: falHeaders(), timeout: 60000 });
    try { rj = JSON.parse(res.buf.toString("utf8") || "{}"); } catch { rj = {}; }
  }
  const urls = (Array.isArray(rj?.images) ? rj.images : Array.isArray(rj?.data?.images) ? rj.data.images : []).map(x => x && x.url).filter(u => u && okFalUrl(u)).slice(0, LOOKS);
  if (res.status >= 400 || !urls.length) {
    console.error("fal staging result", res.status, res.buf.toString("utf8").slice(0, 500));
    throw httpError(502, falWhy(rj) ? `The staging service didn't return a photo: ${falWhy(rj)}. Your credit was not used.` : "The staging service didn't return a photo. Your credit was not used.");
  }
  for (const url of urls) {
    const file = path.join(DIR, `${crypto.randomUUID()}.jpg`);
    const got = await fetchToFile(url, file, { timeout: 120000, maxBytes: 30e6 }).catch(() => ({ status: 599, size: 0 }));
    if (got.status >= 400 || got.size < 5000 || !isJpeg(file)) { fs.rm(file, { force: true }, () => {}); continue; }
    job.files.push({ file, size: got.size });
  }
  if (!job.files.length) throw httpError(502, "Couldn't download the staged photo. Your credit was not used; please try again.");
  job.status = "done";
}
function isJpeg(file) { try { const fd = fs.openSync(file, "r"), b = Buffer.alloc(3); fs.readSync(fd, b, 0, 3, 0); fs.closeSync(fd); return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; } catch { return false; } }

export function stageStatus(id, owner) {
  const j = jobs.get(id);
  if (!j || j.owner !== owner) throw httpError(404, "That staging job has expired. Stage the room again.");
  return { status: j.status, error: j.error || null, looks: j.status === "done" ? j.files.length : 0, free: j.free };
}
export function stageImage(id, n, owner) {
  const j = jobs.get(id), f = j && j.files[n];
  if (!j || j.owner !== owner || j.status !== "done" || !f) throw httpError(404, "That staged photo isn't ready.");
  if (!fs.existsSync(f.file)) throw httpError(404, "That staged photo has expired. Stage the room again.");
  j.servedAt = j.servedAt || Date.now();
  return f;
}
