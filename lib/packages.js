// The done-for-you packages on the two sales pages, and each partner's own version of their check-mark lines.
// A partner can add, remove, reword and reorder the lines under each package; the package names stay ours.
// Only changed packages are stored; everything else shows our standard lines.
import { httpError } from "./safe-fetch.js";

export const PACKAGES = {
  rls: [
    { id: "reel", name: "Listing Reel", items: ["Up to 10 photos brought to life", "All 3 versions: vertical, widescreen, MLS", "Ready-to-post caption", "Unlimited revisions (satisfaction guaranteed)", "24-hour delivery"] },
    { id: "social", name: "Social Pack", items: ["Up to 20 photos brought to life", "All 3 versions", "Up to 3 empty rooms virtually staged", "2 extra reels (for social media promotions)", "Just Listed and Open House cuts of your video", "3 ad copy variations (for social media ads)", "Unlimited revisions (satisfaction guaranteed)", "24-hour delivery"] },
    { id: "launch", name: "Full Launch", items: ["Everything in the Social Pack", "Up to 40 photos brought to life", "Ads built and launched for you with our AI ad engine (ad spend separate)", "Up to 5 empty rooms virtually staged", "5 extra reels (for social media promotions)", "Just Listed, Open House and Just Sold cuts of your video", "5 ad copy variations (for social media ads)", "Unlimited revisions (satisfaction guaranteed)", "Top of the queue"] },
  ],
  rbs: [
    { id: "intro", name: "Intro First Video", items: ["4 of your photos brought to life", "Vertical reel for Reels, TikTok and Shorts", "Widescreen version for YouTube and your website", "Captions, music and your logo on the end card"] },
    { id: "single", name: "Single Ad Reel", items: ["Up to 10 photos brought to life", "Vertical and widescreen versions", "Captions, music and your logo on the end card", "Ready-to-post caption"] },
    { id: "social", name: "Social Pack", items: ["Up to 20 photos brought to life", "Vertical and widescreen versions", "2 extra reels", "3 ad copy variations", "1 revision"] },
    { id: "launch", name: "Launch Pack", items: ["Everything in the Social Pack", "Your ad built and launched for you (ad spend separate)", "5 extra reels", "5 ad copy variations", "2 revisions"] },
  ],
};
export const BRAND_NAMES = { rls: "Reel Listing Studio", rbs: "Reel Business Studio" };
export const MAX_LINES = 12, MIN_LEN = 2, MAX_LEN = 90;

// one check-mark line: plain words on one line. No links or tags, nothing that could break the page or the card.
function cleanLine(raw, pkgName, n) {
  const s = String(raw ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const where = `${pkgName}, line ${n}`;
  if (s.length < MIN_LEN) throw httpError(400, `${where} is too short.`);
  if (s.length > MAX_LEN) throw httpError(400, `${where} is ${s.length} characters. Keep each line under ${MAX_LEN} so it fits the card.`);
  if (/[<>{}\[\]`\\]/.test(s)) throw httpError(400, `${where}: use plain words, without < > { } [ ] or backslashes.`);
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|us|biz|info|ly|me|app|site)\b/i.test(s)) throw httpError(400, `${where}: links can't go on a package. Put them in your messages instead.`);
  return s;
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// a partner's edit for one brand: { reel: ["line", ...], social: [...], ... }. Returns only the packages that differ from ours.
export function cleanBrand(brand, input) {
  const std = PACKAGES[brand]; if (!std) throw httpError(400, "Pick Reel Listing Studio or Reel Business Studio.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw httpError(400, "Send the lines for each package.");
  const out = {};
  for (const p of std) {
    const v = input[p.id]; if (v == null) continue;
    if (!Array.isArray(v)) throw httpError(400, `Send the ${p.name} lines as a list.`);
    if (v.length > 40) throw httpError(400, `${p.name} has too many lines. Keep it to ${MAX_LINES}.`);
    const lines = v.map((x, i) => cleanLine(x, p.name, i + 1)).filter(Boolean);
    if (!lines.length) throw httpError(400, `${p.name} needs at least one line. To use the standard lines, press Reset.`);
    if (lines.length > MAX_LINES) throw httpError(400, `${p.name} has ${lines.length} lines. Keep it to ${MAX_LINES} so the card stays readable.`);
    if (!same(lines, p.items)) out[p.id] = lines;
  }
  return Object.keys(out).length ? out : null;
}
// what's stored on the account, checked again on the way out (an old or hand-edited value never reaches a page as-is)
export function readPackages(v) {
  let o; try { o = JSON.parse(v || "null"); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  const out = {};
  for (const brand of Object.keys(PACKAGES)) {
    if (!o[brand]) continue;
    try { const b = cleanBrand(brand, o[brand]); if (b) out[brand] = b; } catch {}
  }
  return Object.keys(out).length ? out : null;
}
// the lines a buyer sees for one package: the partner's, or ours
export function linesFor(custom, brand, id) {
  const p = (PACKAGES[brand] || []).find(x => x.id === id); if (!p) return null;
  return (custom && custom[brand] && custom[brand][id]) || p.items;
}
// a typed package name on a client order ("social pack") -> the package it means for that brand, or null
export function findPackage(brand, name) {
  const n = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); if (!n) return null;
  return (PACKAGES[brand] || []).find(p => { const k = p.name.toLowerCase(); return n === k || n === p.id || n.startsWith(k + " "); }) || null;
}
