// Photos sent with a free demo request (the "Claim FREE demo" forms on both sales pages).
// They're saved next to the accounts database (the Render disk), one file per photo, under a long random name.
// The team, the referring partner and the CRM open them by that name: /lead-photo/<token>.<ext>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { getDb } from "./accounts.js";

export const MAX_LEAD_PHOTOS = { rls: 4, rbs: 6 };
const MAX_FILE = 10e6;           // the page shrinks photos to 1600 px first, so they're usually well under 1 MB
const MAX_TOTAL = 30e6;
const SNIFF = [[/^ffd8ff/, "jpg", "image/jpeg"], [/^89504e47/, "png", "image/png"], [/^52494646.{8}57454250/, "webp", "image/webp"]];
const httpError = (status, msg) => Object.assign(new Error(msg), { status });

let DIR = null;
function dir() {
  if (DIR) return DIR;
  const want = process.env.LEAD_PHOTO_DIR || path.join(path.dirname(process.env.DB_PATH || path.join(process.cwd(), "data", "reel.db")), "lead-photos");
  try { fs.mkdirSync(want, { recursive: true }); DIR = want; }
  catch (e) { DIR = path.join(os.tmpdir(), "rls-lead-photos"); fs.mkdirSync(DIR, { recursive: true }); console.error(`Demo photos can't be saved at ${want} (${e.message}); using ${DIR}, which is lost on redeploy.`); }
  return DIR;
}
function table() {
  getDb().exec("CREATE TABLE IF NOT EXISTS lead_files (id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL, token TEXT UNIQUE NOT NULL, file TEXT NOT NULL, type TEXT, size INTEGER, name TEXT, at INTEGER NOT NULL)");
  return getDb();
}

// check every photo before anything is saved, so a bad one never leaves a half-sent request
export function readLeadPhotos(list, brand) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw httpError(400, "The photos didn't come through. Try adding them again.");
  const max = MAX_LEAD_PHOTOS[brand] || MAX_LEAD_PHOTOS.rls;
  if (list.length > max) throw httpError(400, `Send up to ${max} photos.`);
  let total = 0;
  const seen = new Set();
  return list.map((p, i) => {
    const b64 = String((p && p.data) || "").replace(/^data:[^,]*,/, "");
    const buf = Buffer.from(b64, "base64");
    if (!buf.length) throw httpError(400, `Photo ${i + 1} didn't come through. Try adding it again.`);
    if (buf.length > MAX_FILE) throw httpError(413, `Photo ${i + 1} is too large. Try a smaller copy.`);
    const hex = buf.subarray(0, 12).toString("hex"), t = SNIFF.find(([re]) => re.test(hex));
    if (!t) throw httpError(415, "Send photos as JPG, PNG or WebP.");
    total += buf.length; if (total > MAX_TOTAL) throw httpError(413, "Those photos are too large together. Try fewer or smaller ones.");
    const hash = crypto.createHash("sha256").update(buf).digest("hex");
    if (seen.has(hash)) return null; seen.add(hash);              // the same photo twice
    const name = String((p && p.name) || "").replace(/[\u0000-\u001f\u007f\\/]+/g, "_").trim().slice(0, 120) || `photo-${i + 1}.${t[1]}`;
    return { buf, ext: t[1], type: t[2], name };
  }).filter(Boolean);
}

export function saveLeadPhotos(leadId, photos) {
  if (!photos.length) return [];
  const db = table(), d = dir();
  return photos.map(p => {
    const token = crypto.randomBytes(18).toString("base64url");
    const file = `${token}.${p.ext}`;
    fs.writeFileSync(path.join(d, file), p.buf);
    db.prepare("INSERT INTO lead_files(lead_id,token,file,type,size,name,at) VALUES(?,?,?,?,?,?,?)").run(leadId, token, file, p.type, p.buf.length, p.name, Date.now());
    return `/lead-photo/${file}`;
  });
}

// the photo addresses for a list of leads, keyed by lead id
export function leadPhotoPaths(ids) {
  const out = {}; if (!ids.length) return out;
  const rows = table().prepare(`SELECT lead_id,file FROM lead_files WHERE lead_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`).all(...ids);
  for (const r of rows) (out[r.lead_id] ||= []).push(`/lead-photo/${r.file}`);
  return out;
}

export function leadPhotoFile(name) {
  const m = /^([A-Za-z0-9_-]{24})\.(jpg|png|webp)$/.exec(String(name || "")); if (!m) return null;
  const r = table().prepare("SELECT file,type FROM lead_files WHERE token=?").get(m[1]);
  if (!r || r.file !== name) return null;
  const p = path.join(dir(), r.file);
  return fs.existsSync(p) ? { path: p, type: r.type } : null;
}
