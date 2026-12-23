// Reel Listing Studio server: hosts the Studio page and adds "paste a listing link".
//   GET  /               the Studio
//   GET  /api/health     lets the Studio know link import is available
//   POST /api/import     { url } → ZIP of photos + listing.json (same format as the Chrome Grabber)
import { leadAlert, emailEnabled, sendPasswordLink, welcomeEmail, sendWelcome, vipAlert, orderAlert, videoReadyEmail } from "./lib/notify.js";
import { forwardLead } from "./lib/crm.js";
import { readLeadPhotos, saveLeadPhotos, leadPhotoPaths, leadPhotoFile, MAX_LEAD_PHOTOS } from "./lib/lead-photos.js";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importListing } from "./lib/import.js";
import { providerInfo } from "./lib/providers.js";
import { assertPublicUrl, plainFetch, fetchToFile } from "./lib/safe-fetch.js";
import os from "node:os";
import { INDUSTRIES } from "./lib/biz.js";
import { bizExampleUrl, bizExamplesPublic } from "./lib/biz-examples.js";
import { musicFile, warmMusic } from "./lib/music.js";
import { runAI, aiEnabled } from "./lib/ai.js";
import { chatReply } from "./lib/chat.js";
import { PACKAGES } from "./lib/packages.js";
import { startClip, clipStatus, clipVideo, clipsEnabled, clipModel, clipSource, premiumEnabled, clipReject, effectModel } from "./lib/clips.js";
import { EFFECTS, cleanEffects } from "./lib/effects.js";
import { startStaging, checkStaging, stageStatus, stageImage, stagingEnabled, stagingModel, stageSource, freeRetryOf, STYLES, ROOMS } from "./lib/staging.js";
import * as acct from "./lib/accounts.js";
import * as orders from "./lib/orders.js";
import { termsPage } from "./lib/agreement.js";
import { paypalEnabled, ensureSetup, clientConfig, confirmSubscription, cancelSubscription, createTopup, captureTopup, handleWebhook } from "./lib/paypal.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8787;
const ACCESS_KEY = process.env.ACCESS_KEY || "";            // optional: invite code required to create an account (private beta)
const SECURE = process.env.TRUST_PROXY === "1";
const PER_HOUR = +process.env.IMPORTS_PER_HOUR || 20;       // per visitor
const MAX_PARALLEL = +process.env.MAX_PARALLEL_IMPORTS || 3;
const CACHE_HOURS = +process.env.CACHE_HOURS || 24;
const AI_PER_HOUR = +process.env.AI_PER_HOUR || 60;            // per visitor
const CLIPS_PER_HOUR = +process.env.CLIPS_PER_HOUR || 60;
const ADDON_CREDITS = Math.max(1, Math.round(+process.env.ADDON_CREDITS || 2));   // an Add life shot (boat, dog, swimmers) runs on the dearer effects model
const REJECTS_PER_HOUR = +process.env.REJECTS_PER_HOUR || 8;   // add-on clips the quality check can hand back for a credit
const rejectHits = new Map(), clipCharges = new Map();      // clip id -> who paid for it (kept 30 min)
setInterval(() => { const t = Date.now() - 30 * 60e3; for (const [k, v] of clipCharges) if (v.at < t) clipCharges.delete(k); }, 60e3).unref();       // per visitor — each clip costs you money (a 40-photo video makes 40)
const MAX_CLIPS_PER_VIDEO = +process.env.MAX_CLIPS_PER_VIDEO || 6;
const STAGES_PER_HOUR = +process.env.STAGES_PER_HOUR || 40;     // per account — each staged room costs you money
const DEPTH_MODEL = path.join(DIR, "public", "models", "depth_q8.onnx");
const STATIC = { "/vendor/": path.join(DIR, "public", "vendor"), "/models/": path.join(DIR, "public", "models"), "/media/": path.join(DIR, "public", "media") };
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".onnx": "application/octet-stream", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

const STUDIO = path.join(DIR, "public", "index.html");
const SKELETON_HEAD = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style></head><body>`;
const AGENTS = path.join(DIR, "public", "agents.html");
const GUIDE = path.join(DIR, "private", "partner-launch-plan.pdf");
const START = path.join(DIR, "public", "start.html");   // the client's private order page: agreement, photos, review
const REF_DAYS = 90;
const cookieVal = (req, k) => { const m = new RegExp(`(?:^|;\\s*)${k}=([^;]+)`).exec(req.headers.cookie || ""); return m ? decodeURIComponent(m[1]) : ""; };
// first partner to refer someone keeps the credit for 90 days
function refCookie(req, res, code) {
  const p = acct.partnerByRef(code); if (!p) return null;
  const cur = acct.partnerByRef(cookieVal(req, "rls_ref"));
  if (cur) return cur;
  res.setHeader("set-cookie", `rls_ref=${p.code}; Max-Age=${REF_DAYS * 86400}; Path=/; SameSite=Lax${SECURE ? "; Secure" : ""}`);
  return p;
}
// Meta pixel on every page: one pixel for both brands, so audiences can be split by page and reused by any Page in the ad account.
// META_PIXEL_ID overrides the default; META_PIXEL_ID=off removes it.
const PIXEL_ID = process.env.META_PIXEL_ID === "off" ? "" : /^\d{6,20}$/.test(process.env.META_PIXEL_ID || "") ? process.env.META_PIXEL_ID : "368338623373140";
const PIXEL_TAG = PIXEL_ID ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${PIXEL_ID}');fbq('track','PageView');</script>` : "";
const withPixel = html => PIXEL_TAG ? html.replace("</head>", PIXEL_TAG + "</head>") : html;
const agentsPage = partner => withPixel(fs.readFileSync(AGENTS, "utf8").replace("/*__REF__*/null", JSON.stringify(partner ? { name: partner.name, phone: partner.phone, email: partner.email, code: partner.code, prices: partner.prices, offer: partner.offer, packages: (partner.packages && partner.packages.rls) || null } : null).replace(/</g, "\\u003c")));
// Reel Business Studio: its own sales page, and the same studio in business mode (window.RBS switches it)
const BUSINESS = path.join(DIR, "public", "business.html");
const BIZ_LOCK = path.join(DIR, "public", "business-lock.html");
const bizPublic = () => ({ industries: Object.fromEntries(Object.entries(INDUSTRIES).map(([k, v]) => [k, v.name])), examples: bizExamplesPublic() });
const safeJson = v => JSON.stringify(v).replace(/</g, "\\u003c");
const businessPage = partner => withPixel(fs.readFileSync(BUSINESS, "utf8")
  .replace("/*__REF__*/null", safeJson(partner ? { name: partner.name, phone: partner.phone, email: partner.email, code: partner.code, offer: partner.offer, packages: (partner.packages && partner.packages.rbs) || null } : null))
  .replace("/*__BIZ__*/null", safeJson(bizPublic())));
// the sign-in screen people see at /business/studio until their account has Reel Business Studio access
const bizLockPage = me => withPixel(fs.readFileSync(BIZ_LOCK, "utf8").replace("/*__ME__*/null", safeJson(me ? { email: me.email } : null)));
const bizStudioPage = () => withPixel(page()).replace("<title>Reel Listing Studio</title>", "<title>Reel Business Studio</title>").replace("<body>", `<body><script>window.RBS=${safeJson(bizPublic())};</script>`);
// example clips: fetched once from the AI service's storage, then served from this site so the studio can draw them
const BIZ_EX_DIR = path.join(process.env.CLIP_DIR || path.join(os.tmpdir(), "rls-clips"), "biz-examples");
const bizInflight = new Map();
function bizExampleFile(industry, n, ext) {
  const url = bizExampleUrl(industry, n, ext); if (!url) return null;
  // the file name carries a hash of the source address, so a replaced example is fetched fresh instead of served from the old copy
  const file = path.join(BIZ_EX_DIR, `${industry}-${n}-${crypto.createHash("sha1").update(url).digest("hex").slice(0, 10)}.${ext}`);
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (!bizInflight.has(file)) bizInflight.set(file, (async () => {
    fs.mkdirSync(BIZ_EX_DIR, { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.part`;
    const r = await fetchToFile(url, tmp, { timeout: 90000, maxBytes: 60e6 });
    if (r.status >= 400 || !r.size) { fs.rmSync(tmp, { force: true }); throw Object.assign(new Error("That example isn't available right now."), { status: 502 }); }
    fs.renameSync(tmp, file); return file;
  })().finally(() => bizInflight.delete(file)));
  return bizInflight.get(file);
}
let bizWarm = null;   // first visit to the business page fetches the rest in the background, a few at a time
function warmBizExamples() {
  if (bizWarm) return; const list = [];
  for (const k of Object.keys(INDUSTRIES)) for (let n = 0; n < 4; n++) list.push([k, n, "jpg"], [k, n, "mp4"]);
  list.sort((a, b) => a[1] - b[1]);   // every industry's first shot before anyone's second
  bizWarm = (async () => { const work = async () => { for (let it; (it = list.shift());) { try { await bizExampleFile(...it); } catch (e) { console.error("biz example", it.join("/"), e.message); } } }; await Promise.all([work(), work(), work()]); })();
}
function sendFileRange(req, res, file, type, cache) {
  const st = fs.statSync(file);
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (m && (m[1] || m[2])) {
    let a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    if (a >= st.size || a > b) { res.writeHead(416, { "content-range": `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { "content-type": type, "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${st.size}`, "accept-ranges": "bytes", "cache-control": cache });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { "content-type": type, "content-length": st.size, "accept-ranges": "bytes", "cache-control": cache });
  return fs.createReadStream(file).pipe(res);
}
const page = () => { const body = fs.readFileSync(STUDIO, "utf8"); return /^<!doctype/i.test(body) ? body : SKELETON_HEAD + body + "</body></html>"; };

// --- small in-memory helpers (fine for one server; use Redis if you run several) ---
const stageHits = new Map();
const hits = new Map(), aiHits = new Map(), clipHits = new Map(), authHits = new Map(); const shortHits = new Map(); const chatHits = new Map(), chatDay = { d: "", n: 0 };
const reloadHits = new Map(), emailHits = new Map(), leadHits = new Map(), orderHits = new Map(), photoLeadHits = new Map();
// a lead list with each lead's demo photos (addresses on this site)
const withPhotos = out => { const ph = leadPhotoPaths(out.leads.map(l => l.id)); out.leads = out.leads.map(l => ({ ...l, demo: !!l.demo, photos: ph[l.id] || [] })); return out; };
const AUTH_PER_IP = +process.env.AUTH_PER_IP || 300;   // a workshop room shares one Wi-Fi address
// check a limit without counting this request (used where only failures should count)
function under(key, map, limit) { const now = Date.now(), list = (map.get(key) || []).filter(t => now - t < 3600e3); map.set(key, list); return list.length < limit; }
// the owner and partners are trusted: their hourly caps are 10x higher so a live demo or a busy day never stalls
const trusted = u => !!(u && (acct.isAdmin(u) || u.partner));
function allow(ip, map = hits, limit = PER_HOUR) {
  const now = Date.now(), list = (map.get(ip) || []).filter(t => now - t < 3600e3);
  if (list.length >= limit) { map.set(ip, list); return false; }
  list.push(now); map.set(ip, list); return true;
}
const cache = new Map(); let cacheBytes = 0; const CACHE_MAX = +process.env.IMPORT_CACHE_MB * 1e6 || 120e6;   // kept small: the server has 512 MB
function cacheGet(k) { const e = cache.get(k); if (!e) return null; if (Date.now() - e.at > CACHE_HOURS * 3600e3) { cache.delete(k); cacheBytes -= e.zip.length; return null; } return e; }
function cacheSet(k, v) { cache.set(k, { ...v, at: Date.now() }); cacheBytes += v.zip.length;
  for (const [key, e] of cache) { if (cacheBytes <= CACHE_MAX) break; cache.delete(key); cacheBytes -= e.zip.length; } }
let running = 0;

const needUser = req => { const u = acct.userFrom(req); if (!u) throw Object.assign(new Error("Sign in (or create a free account) to use this."), { status: 401 }); return u; };
const meJson = u => acct.publicUser(u);
const json = (res, status, obj) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const reqMeta = req => ({ ip: clientIp(req), ua: String(req.headers["user-agent"] || "") });
const siteBase = req => (process.env.PUBLIC_URL || `${SECURE ? "https" : "http"}://${req.headers.host}`).replace(/\/$/, "");
const clientIp = req => (process.env.TRUST_PROXY === "1" && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
const cacheKey = u => { try { const x = new URL(u); x.hash = ""; ["utm_source", "utm_medium", "utm_campaign", "fbclid", "gclid"].forEach(p => x.searchParams.delete(p)); return x.href; } catch { return u; } };

async function readJson(req, limit = 10000) {
  let s = ""; for await (const c of req) { s += c; if (s.length > limit) throw Object.assign(new Error("Request too large."), { status: 413 }); }
  try { return JSON.parse(s || "{}"); } catch { throw Object.assign(new Error("Send JSON like {\"url\": \"https://...\"}."), { status: 400 }); }
}

export const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");                       // no one can embed the studio in their page
  res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.TRUST_PROXY === "1") res.setHeader("strict-transport-security", "max-age=31536000");
  try {
    // old onrender address -> the same page on the real domain (pages and media; API calls keep working)
    const canon = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
    if (canon && (req.method === "GET" || req.method === "HEAD") && /\.onrender\.com$/i.test(String(req.headers.host || "").split(":")[0]) && !u.pathname.startsWith("/api/")) {
      res.writeHead(301, { location: canon + u.pathname + u.search }); return res.end();
    }
    if ((req.method === "GET" || req.method === "HEAD") && (u.pathname === "/favicon.ico" || u.pathname === "/apple-touch-icon.png")) {
      const f = u.pathname === "/favicon.ico" ? "favicon.ico" : "apple-touch-icon.png";
      res.writeHead(200, { "content-type": f.endsWith(".ico") ? "image/x-icon" : "image/png", "cache-control": "public, max-age=86400" }); return res.end(fs.readFileSync(path.join(DIR, "public", "media", f)));
    }
    if (req.method === "GET" && (u.pathname === "/privacy" || u.pathname === "/privacy/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" }); return res.end(fs.readFileSync(path.join(DIR, "public", "privacy.html")));
    }
    if (req.method === "GET" && (u.pathname === "/terms" || u.pathname === "/terms/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" }); return res.end(termsPage());
    }
    // a client's private order page: the link their sales agent sent them. No search engines, and the address never leaks to other sites.
    if (req.method === "GET" && /^\/start\/[A-Za-z0-9_-]{24,64}\/?$/.test(u.pathname)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" });
      return res.end(fs.readFileSync(START));
    }
    const ofile = req.method === "GET" && /^\/api\/order\/([A-Za-z0-9_-]{24,64})\/file\/(\d+)$/.exec(u.pathname);
    if (ofile) {
      const f = orders.clientFile(ofile[1], ofile[2]); if (!fs.existsSync(f.path)) return json(res, 404, { error: "Not found." });
      return sendFileRange(req, res, f.path, f.type, "private, max-age=3600");
    }
    if (req.method === "GET" && /^\/api\/order\/[A-Za-z0-9_-]{24,64}$/.test(u.pathname)) {
      if (!allow(clientIp(req), orderHits, 1200)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes." });
      return json(res, 200, orders.clientView(u.pathname.slice(11), reqMeta(req)));
    }
    // Reel Business Studio: sales page (/business, /business/r/<partner>), studio (/business/studio), example clips
    if (req.method === "GET" && (u.pathname === "/business" || u.pathname === "/business/" || u.pathname.startsWith("/business/r/"))) {
      const code = u.pathname.startsWith("/business/r/") ? u.pathname.slice(12).replace(/\/$/, "") : u.searchParams.get("ref");
      const partner = (code && refCookie(req, res, code)) || acct.partnerByRef(cookieVal(req, "rls_ref"));
      warmBizExamples();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(businessPage(partner));
    }
    if (req.method === "GET" && (u.pathname === "/business/studio" || u.pathname === "/business/studio/")) {
      // locked: only accounts with Reel Business Studio access (and the owner) get the studio; everyone else gets the sign-in screen
      const me = acct.userFrom(req), ok = acct.hasBiz(me);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", vary: "cookie" });
      return res.end(ok ? bizStudioPage() : bizLockPage(me));
    }
    const bex = (req.method === "GET" || req.method === "HEAD") && /^\/api\/biz\/example\/([a-z]{2,20})\/([0-3])\.(mp4|jpg)$/.exec(u.pathname);
    if (bex) {
      if (!allow(clientIp(req), leadHits, 2000)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes." });
      const got = bizExampleFile(bex[1], +bex[2], bex[3]);
      if (!got) return json(res, 404, { error: "Not found." });
      let file; try { file = await got; } catch (e) { console.error("biz example", bex[1], bex[2], e.message); return json(res, 502, { error: "That example isn't available right now. Try again in a minute." }); }
      return sendFileRange(req, res, file, bex[3] === "mp4" ? "video/mp4" : "image/jpeg", "public, max-age=86400");
    }
    // Studio music library: each song fetched once from the AI service's storage, then served from this site
    const mus = (req.method === "GET" || req.method === "HEAD") && /^\/api\/music\/([a-z]{2,20})\.mp3$/.exec(u.pathname);
    if (mus) {
      if (!allow(clientIp(req), leadHits, 2000)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes." });
      const got = musicFile(mus[1]); if (!got) return json(res, 404, { error: "Not found." });
      warmMusic();
      let file; try { file = await got; } catch (e) { console.error("music", mus[1], e.message); return json(res, 502, { error: "That song isn't available right now. Try again in a minute." }); }
      return sendFileRange(req, res, file, "audio/mpeg", "public, max-age=86400");
    }
    // agent sales page, with partner referral links: /r/ken-george or /agents?ref=ken-george
    // short partner links at the top level too: /aimptr works the same as /r/aimptr
    const shortCode = req.method === "GET" && /^\/[a-z0-9][a-z0-9-]{1,28}[a-z0-9]\/?$/i.test(u.pathname) && acct.partnerByRef(u.pathname.replace(/\//g, "")) ? u.pathname.replace(/\//g, "") : null;
    if (req.method === "GET" && (u.pathname === "/agents" || u.pathname.startsWith("/r/") || shortCode)) {
      const code = shortCode || (u.pathname.startsWith("/r/") ? u.pathname.slice(3) : u.searchParams.get("ref"));
      const partner = (code && refCookie(req, res, code)) || acct.partnerByRef(cookieVal(req, "rls_ref"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(agentsPage(partner));
    }
    // short link for the video (TinyURL): viewers can't click a video, so the link has to be easy to read and type
    if (req.method === "POST" && u.pathname === "/api/shorten") {
      const user = needUser(req);
      if (!allow("s" + user.id, shortHits, 20)) return json(res, 429, { error: "That's a lot of short links this hour. Try again later." });
      const { url } = await readJson(req);
      let target; try { target = new URL(String(url || "").trim()); } catch { return json(res, 400, { error: "That listing link doesn't look right." }); }
      if (!/^https?:$/.test(target.protocol) || String(url).length > 2000) return json(res, 400, { error: "That listing link doesn't look right." });
      try {
        const r = await plainFetch(`${process.env.TINYURL_BASE || "https://tinyurl.com"}/api-create.php?url=${encodeURIComponent(target.href)}`, { timeout: 15000, maxBytes: 4096, headers: { "user-agent": "ReelListingStudio/1.0" } });
        const short = r.buf.toString("utf8").trim();
        if (r.status >= 400 || !/^https?:\/\/(www\.)?tinyurl\.com\/[\w-]+$/i.test(short)) { console.error("tinyurl", r.status, short.slice(0, 200)); return json(res, 502, { error: "TinyURL didn't make the link." }); }
        return json(res, 200, { short });
      } catch (e) { console.error("tinyurl", e.message); return json(res, 502, { error: "TinyURL couldn't be reached." }); }
    }
    if (req.method === "GET" && u.pathname === "/api/coupon") {
      if (!allow(clientIp(req), leadHits, 120)) return json(res, 429, { error: "Too many tries. Wait a few minutes." });
      const c = acct.partnerByCoupon(u.searchParams.get("code"));
      return json(res, 200, c ? { valid: true, label: acct.offerLabel(c.offer), partner: c.name.split(" ")[0] || "" } : { valid: false });
    }
    if (req.method === "POST" && u.pathname === "/api/leads") {
      if (!allow(clientIp(req), leadHits, 120)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes, or call us." });
      const body = await readJson(req, 16e6);   // a free demo request can carry a few photos
      if (body.website) return json(res, 200, { ok: true });   // bots fill the hidden field
      const brand = body.brand === "rbs" ? "rbs" : "rls", link = String(body.link || "").trim().slice(0, 500);
      const photos = readLeadPhotos(body.photos, brand);
      if (body.demo === true && !photos.length && !link)
        return json(res, 400, { error: brand === "rbs" ? "Add a link to a social media post, or a few photos, so we can make your demo." : `Add the MLS or listing link, or up to ${MAX_LEAD_PHOTOS.rls} photos of the listing, so we can make your demo.` });
      if (photos.length && !allow(clientIp(req), photoLeadHits, 30)) return json(res, 429, { error: "Too many photos sent from here. Try again in a few minutes, or call us." });
      const saved = acct.addLead(body, cookieVal(req, "rls_ref") || body.ref);
      const base = siteBase(req);
      saved.lead.photos = saveLeadPhotos(saved.id, photos).map(p => base + p);
      saved.lead.link = link;
      leadAlert(saved.lead, saved.partner);
      forwardLead(saved.lead, saved.partner);
      return json(res, 200, { ok: true, partner: saved.partner });
    }
    // a photo sent with a free demo request: only someone with its long random address can open it
    if ((req.method === "GET" || req.method === "HEAD") && u.pathname.startsWith("/lead-photo/")) {
      if (!allow(clientIp(req), orderHits, 1200)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes." });
      const f = leadPhotoFile(u.pathname.slice(12));
      if (!f) return json(res, 404, { error: "Not found." });
      const st = fs.statSync(f.path);
      res.writeHead(200, { "content-type": f.type, "content-length": st.size, "cache-control": "private, max-age=86400", "x-robots-tag": "noindex" });
      return req.method === "HEAD" ? res.end() : fs.createReadStream(f.path).pipe(res);
    }
    if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html") && u.searchParams.has("setup")) {
      res.writeHead(302, { location: "/studio" + u.search }); return res.end();   // older password links
    }
    if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html")) {
      const partner = acct.partnerByRef(cookieVal(req, "rls_ref"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(agentsPage(partner));
    }
    if (req.method === "GET" && (u.pathname === "/studio" || u.pathname === "/studio/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" }); return res.end(withPixel(page()));
    }
    if (req.method === "GET") {
      const pre = Object.keys(STATIC).find(p => u.pathname.startsWith(p));
      if (pre) {
        const name = path.basename(decodeURIComponent(u.pathname.slice(pre.length)));
        const file = path.join(STATIC[pre], name), type = TYPES[path.extname(name)];
        if (!type || !name || name.startsWith(".") || !fs.existsSync(file)) return json(res, 404, { error: "Not found." });
        const st = fs.statSync(file), cache = pre === "/media/" ? "public, max-age=3600" : "public, max-age=604800, immutable";
        if (pre === "/media/" && u.searchParams.has("download")) res.setHeader("content-disposition", `attachment; filename="${name}"`);
        // videos: phones and Safari need byte ranges to play and seek
        const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
        if (m && (m[1] || m[2])) {
          let a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
          if (a >= st.size || a > b) { res.writeHead(416, { "content-range": `bytes */${st.size}` }); return res.end(); }
          res.writeHead(206, { "content-type": type, "content-length": b - a + 1, "content-range": `bytes ${a}-${b}/${st.size}`, "accept-ranges": "bytes", "cache-control": cache });
          return fs.createReadStream(file, { start: a, end: b }).pipe(res);
        }
        res.writeHead(200, { "content-type": type, "content-length": st.size, "accept-ranges": "bytes", "cache-control": cache });
        return fs.createReadStream(file).pipe(res);
      }
    }
    // browsers can't send JSON to another site without permission, so requiring it blocks cross-site form tricks
    if (req.method === "POST" && u.pathname.startsWith("/api/") && u.pathname !== "/api/paypal/webhook" && !/^application\/json/i.test(req.headers["content-type"] || ""))
      return json(res, 415, { error: "Send JSON." });
    const oact = req.method === "POST" && /^\/api\/order\/([A-Za-z0-9_-]{24,64})\/(accept|file|remove|submit|review)$/.exec(u.pathname);
    if (oact) {
      if (!allow(clientIp(req), orderHits, 1200)) return json(res, 429, { error: "Too many requests from here. Try again in a few minutes." });
      const [, token, act] = oact, m = reqMeta(req);
      const body = await readJson(req, act === "file" ? 17e6 : 40000);
      if (act === "accept") return json(res, 200, orders.acceptAgreement(token, body, m));
      if (act === "file") return json(res, 200, orders.addFile(token, body, m));
      if (act === "remove") return json(res, 200, orders.removeFile(token, body.id, m));
      const view = act === "submit" ? orders.submit(token, body, m) : orders.review(token, body, m);
      if (act === "submit") orderAlert("submitted", orders.alertInfo(token));
      else orderAlert(body.approve === true ? "approved" : "changes", orders.alertInfo(token));
      return json(res, 200, view);
    }
    if (u.pathname.startsWith("/api/account/") || u.pathname.startsWith("/api/partner/") || u.pathname === "/api/me") {
      if (req.method === "GET" && u.pathname === "/api/me") {
        let paypal = null; try { paypal = await clientConfig(); } catch (e) { console.error("paypal setup", e.message); }
        const me = acct.userFrom(req);
        // partners never see the public self-serve prices; they get VIP Reload instead
        const vip = { price: process.env.VIP_RELOAD_PRICE || "", videos: +process.env.VIP_RELOAD_VIDEOS || 25 };
        // self-serve plan prices are only shown to the owner; everyone else sees done-for-you packages (or VIP Reload for partners)
        const pkgs = me && (me.partner || acct.isAdmin(me)) ? PACKAGES : undefined;   // our standard lines, the starting point for a partner's own
        return json(res, 200, me && acct.isAdmin(me) ? { user: meJson(me), tiers: acct.TIERS, topup: acct.TOPUP, paypal, vip, packageDefaults: pkgs, inviteRequired: !!ACCESS_KEY }
          : { user: meJson(me), vip, packageDefaults: pkgs, inviteRequired: !!ACCESS_KEY });
      }
      if (req.method === "POST" && (u.pathname === "/api/account/signup" || u.pathname === "/api/account/login")) {
        const body = await readJson(req);
        const ek = "e:" + String(body.email || "").trim().toLowerCase(), ipk = clientIp(req);
        if (!under(ipk, authHits, AUTH_PER_IP) || !under(ek, emailHits, 10))
          return json(res, 429, { error: "Too many wrong passwords. Wait a few minutes, or use Forgot password." });
        if (u.pathname.endsWith("signup") && body.terms !== true) return json(res, 400, { error: "Check the box to agree to the Terms, including only using photos you have the rights to." });
        let token;
        try { token = u.pathname.endsWith("signup") ? acct.signup(body) : acct.login(body); }
        catch (e) { allow(ipk, authHits, AUTH_PER_IP); allow(ek, emailHits, 10); throw e; }     // only failures count
        emailHits.delete(ek);
        if (u.pathname.endsWith("signup")) { const nu = acct.userFrom({ headers: { cookie: acct.sessionCookie(token, false).split(";")[0] } }); if (nu) { acct.setReferredBy(nu.id, cookieVal(req, "rls_ref")); orders.recordTerms(nu.id, reqMeta(req)); } }
        res.setHeader("set-cookie", acct.sessionCookie(token, SECURE));
        return json(res, 200, { user: meJson(acct.userFrom({ headers: { cookie: `${acct.cookieName}=${token}` } })) });
      }
      if (req.method === "POST" && u.pathname === "/api/account/logout") {
        acct.logout(acct.tokenFrom(req)); res.setHeader("set-cookie", acct.sessionCookie("", SECURE)); return json(res, 200, { ok: true });
      }
      if (req.method === "POST" && u.pathname === "/api/account/password") {
        const user = needUser(req); acct.changePassword(user, await readJson(req)); return json(res, 200, { ok: true });
      }
      if (req.method === "POST" && u.pathname === "/api/account/subscribe") {
        const user = needUser(req); const { subscriptionID } = await readJson(req); return json(res, 200, { user: meJson(await confirmSubscription(user, subscriptionID)) });
      }
      if (req.method === "POST" && u.pathname === "/api/account/cancel") {
        const user = needUser(req); return json(res, 200, { user: meJson(await cancelSubscription(user)) });
      }
      if (req.method === "POST" && u.pathname === "/api/account/topup") {
        const user = needUser(req); return json(res, 200, { id: await createTopup(user) });
      }
      if (req.method === "POST" && u.pathname === "/api/account/topup/capture") {
        const user = needUser(req); const { orderID } = await readJson(req); return json(res, 200, { user: meJson(await captureTopup(user, orderID)) });
      }
      if (u.pathname === "/api/partner/profile" && req.method === "POST") {
        const user = needUser(req);
        return json(res, 200, acct.setPartnerProfile(user, await readJson(req)));
      }
      if (u.pathname === "/api/partner/packages" && req.method === "POST") {   // the check-mark lines under each package on their sales pages
        const user = needUser(req);
        return json(res, 200, acct.setPartnerPackages(user, await readJson(req)));
      }
      if (u.pathname === "/api/partner/offer" && req.method === "POST") {
        const user = needUser(req);
        return json(res, 200, acct.setPartnerOffer(user, await readJson(req)));
      }
      if (u.pathname === "/api/partner/link" && req.method === "POST") {
        const user = needUser(req); const { code } = await readJson(req);
        return json(res, 200, { code: acct.setRefCode(user, code) });
      }
      if (u.pathname === "/api/account/admin/welcome" && req.method === "POST") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        const { email, subject, text, html } = await readJson(req);
        if (!emailEnabled()) return json(res, 503, { error: "Email isn't set up yet. Add RESEND_API_KEY in Render, or copy the email and send it yourself." });
        try { await sendWelcome(String(email || ""), { subject: String(subject || "").slice(0, 200), text: String(text || "").slice(0, 8000), html: String(html || "").slice(0, 20000) }, fs.readFileSync(GUIDE)); }
        catch (e) { return json(res, 502, { error: "The email didn't send: " + e.message }); }
        return json(res, 200, { ok: true });
      }
      if (u.pathname === "/api/partner/guide.pdf" && req.method === "GET") {
        const user = needUser(req); if (!user.partner && !acct.isAdmin(user)) return json(res, 403, { error: "Partner accounts only." });
        const pdf = fs.readFileSync(GUIDE);
        res.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length, "cache-control": "private, max-age=600",
          "content-disposition": `${u.searchParams.has("download") ? "attachment" : "inline"}; filename="Reel-Listing-Studio-Partner-Launch-Plan.pdf"` });
        return res.end(pdf);
      }
      if (u.pathname === "/api/partner/reload" && req.method === "POST") {
        const user = needUser(req); if (!user.partner) return json(res, 403, { error: "Partner accounts only." });
        if (!allow("u" + user.id, reloadHits, 5)) return json(res, 429, { error: "You've already sent a few requests this hour. We'll be in touch shortly." });
        const { videos, note } = await readJson(req);
        const n = [25, 50, 100].includes(+videos) ? +videos : 25;
        acct.addLead({ name: `VIP Reload: ${user.name || user.email}`, email: user.email, phone: user.phone || "", package: `VIP Reload, ${n} videos`,
          notes: `Partner reload request. Videos left: ${Math.floor((user.monthly + user.extra) / acct.CREDITS_PER_VIDEO)}. ${String(note || "").slice(0, 500)}` }, null);
        vipAlert({ name: user.name || user.email, email: user.email, phone: user.phone, videos: n, left: Math.floor((user.monthly + user.extra) / acct.CREDITS_PER_VIDEO), note: String(note || "").slice(0, 500) });
        return json(res, 200, { ok: true });
      }
      if (u.pathname === "/api/partner/leads" && req.method === "GET") {
        const user = needUser(req); if (!user.partner && !acct.isAdmin(user)) return json(res, 403, { error: "Partner accounts only." });
        return json(res, 200, withPhotos(acct.partnerLeads(user.id)));
      }
      // Agency tools > My link & leads: the people already contacted for this partner, and the ones who answered
      if (u.pathname === "/api/partner/prospects" && req.method === "GET") {
        const user = needUser(req); if (!user.partner && !acct.isAdmin(user)) return json(res, 403, { error: "Partner accounts only." });
        return json(res, 200, acct.partnerProspects(user));
      }
      const pmark = /^\/api\/partner\/prospects\/(\d+)\/in-process$/.exec(u.pathname);
      if (pmark && req.method === "POST") {
        const user = needUser(req); if (!user.partner && !acct.isAdmin(user)) return json(res, 403, { error: "Partner accounts only." });
        const { on } = await readJson(req); return json(res, 200, acct.markProspect(user, pmark[1], on !== false));
      }
      const pclose = /^\/api\/partner\/prospects\/(\d+)\/closed$/.exec(u.pathname);
      if (pclose && req.method === "POST") {
        const user = needUser(req); if (!user.partner && !acct.isAdmin(user)) return json(res, 403, { error: "Partner accounts only." });
        const { on } = await readJson(req); return json(res, 200, acct.closeProspect(user, pclose[1], on !== false));
      }
      // Agency tools > Clients: client orders from closed sale to delivery
      if (u.pathname === "/api/partner/orders") {
        const user = needUser(req);
        if (req.method === "GET") return json(res, 200, orders.listOrders(user));
        if (req.method === "POST") return json(res, 200, orders.createOrder(user, await readJson(req), reqMeta(req)));
      }
      const pord = /^\/api\/partner\/orders\/(\d+)(?:\/(photos\.zip|record|file\/(\d+)))?$/.exec(u.pathname);
      if (pord) {
        const user = needUser(req), [, id, sub, fid] = pord;
        if (req.method === "POST" && !sub) {
          const body = await readJson(req), o = orders.updateOrder(user, id, body, reqMeta(req));
          if (body.action === "delivered") videoReadyEmail(orders.alertInfo(o.token), `${siteBase(req)}/start/${o.token}`);
          return json(res, 200, o);
        }
        if (req.method === "GET" && sub === "photos.zip") { const z = orders.orderZip(user, id);
          res.writeHead(200, { "content-type": "application/zip", "content-length": z.zip.length, "cache-control": "no-store", "content-disposition": `attachment; filename="${z.name}"` }); return res.end(z.zip); }
        if (req.method === "GET" && sub === "record") { const page = orders.recordPage(user, id);
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" }); return res.end(page); }
        if (req.method === "GET" && fid) { const f = orders.staffFile(user, id, fid); if (!fs.existsSync(f.path)) return json(res, 404, { error: "Not found." });
          if (u.searchParams.has("download")) res.setHeader("content-disposition", `attachment; filename="${f.name.replace(/[^\w.-]+/g, "_")}"`);
          return sendFileRange(req, res, f.path, f.type, "private, max-age=3600"); }
      }
      if (u.pathname === "/api/account/admin/partner-link" && req.method === "POST") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        const { email, code } = await readJson(req); const p = acct.findUserByEmail(email);
        if (!p || !p.partner) return json(res, 404, { error: "No partner account with that email." });
        return json(res, 200, { code: acct.setRefCode(p, code) });
      }
      if (u.pathname === "/api/account/admin/leads" && req.method === "GET") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        return json(res, 200, withPhotos(acct.allLeads()));
      }
      if (u.pathname === "/api/account/admin/prospects") {   // owner loads (and replaces) every partner's outreach leads from one file
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        if (req.method === "GET") return json(res, 200, acct.allProspects());
        if (req.method === "POST") return json(res, 200, { counts: acct.importProspects(await readJson(req, 3_000_000)) });
      }
      if (u.pathname === "/api/account/admin/biz" && req.method === "POST") {   // owner turns Reel Business Studio on or off for an account
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        const { email, on } = await readJson(req); return json(res, 200, { user: acct.adminSetBiz(email, on !== false) });
      }
      if (u.pathname === "/api/account/admin/partners" && req.method === "GET") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        return json(res, 200, { partners: acct.partnerList() });
      }
      if (u.pathname === "/api/account/admin/partners" && req.method === "POST") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        const { partners, tier, videos, biz } = await readJson(req);
        if (!Array.isArray(partners) || !partners.length || partners.length > 50) return json(res, 400, { error: "Add between 1 and 50 partners." });
        const base = (process.env.PUBLIC_URL || `${SECURE ? "https" : "http"}://${req.headers.host}`).replace(/\/$/, "");
        const results = partners.map(p => { try { const r = acct.adminCreatePartner({ name: p?.name, email: p?.email, phone: p?.phone, tier: tier || "agency", videos: videos ?? 25, biz: biz === true });
            const link = `${base}/studio?setup=${r.token}`;
            return { ok: true, email: r.user.email, name: r.user.name, created: r.created, credits: r.user.credits, videos: r.videos, link,
              welcome: welcomeEmail({ name: r.user.name, setupLink: link, site: base, code: r.user.refCode, videos: Math.round(r.user.credits / acct.CREDITS_PER_VIDEO) }) }; }
          catch (e) { return { ok: false, email: String(p?.email || ""), error: e.message }; } });
        return json(res, 200, { results });
      }
      if (u.pathname === "/api/account/forgot" && req.method === "POST") {
        const { email } = await readJson(req);
        if (!allow(clientIp(req), authHits, AUTH_PER_IP) || !allow("f:" + String(email || "").trim().toLowerCase(), emailHits, 5)) return json(res, 429, { error: "Too many attempts. Wait a few minutes, then try again." });
        if (!emailEnabled()) return json(res, 503, { error: "Password reset by email isn't set up yet. Contact support@advancemarketinggroup.net and we'll reset it for you." });
        const user = acct.findUserByEmail(email);
        if (user) { const base = (process.env.PUBLIC_URL || `${SECURE ? "https" : "http"}://${req.headers.host}`).replace(/\/$/, "");
          sendPasswordLink(user.email, `${base}/studio?setup=${acct.createSetupLink(user.id, 1)}`).catch(e => console.error("reset email failed:", e.message)); }
        return json(res, 200, { ok: true });   // same answer whether or not the email has an account
      }
      if (u.pathname === "/api/account/setup") {
        if (req.method === "GET") { try { return json(res, 200, acct.setupInfo(u.searchParams.get("token"))); } catch (e) { return json(res, e.status || 400, { error: e.message }); } }
        if (req.method === "POST") { if (!allow(clientIp(req), authHits, AUTH_PER_IP)) return json(res, 429, { error: "Too many attempts. Wait a few minutes, then try again." });
          const body = await readJson(req);
          try { const token = acct.setupPassword(body); res.setHeader("set-cookie", acct.sessionCookie(token, SECURE)); return json(res, 200, { ok: true }); }
          catch (e) { return json(res, e.status || 400, { error: e.message }); } }
      }
      if (u.pathname === "/api/account/admin") {
        const user = needUser(req); if (!acct.isAdmin(user)) return json(res, 403, { error: "Admins only." });
        if (req.method === "GET") return json(res, 200, { users: acct.adminList() });
        const { email, credits } = await readJson(req); return json(res, 200, { user: acct.adminGrant(email, credits) });
      }
    }
    if (req.method === "POST" && u.pathname === "/api/paypal/webhook") {
      if (!paypalEnabled()) return json(res, 404, { error: "Not found." });
      const event = await readJson(req, 200000);
      try { return json(res, 200, { result: await handleWebhook(req.headers, event) }); }
      catch (e) { console.warn("paypal webhook", e.message); return json(res, e.status || 500, { error: "Rejected." }); }
    }
    if (req.method === "GET" && u.pathname === "/api/health") {
      return json(res, 200, { emailOn: emailEnabled(), publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, "") || null, ok: true, service: "reel-listing", import: true, provider: providerInfo() || "none", keyRequired: false, accounts: true, accountsSaved: acct.dbPersistent(), payments: paypalEnabled(), ai: aiEnabled(),
        clips: clipsEnabled(), premium: premiumEnabled(), clipModel: clipsEnabled() ? clipModel() : null, effects: clipsEnabled() ? { model: effectModel(), credits: ADDON_CREDITS, list: Object.fromEntries(Object.entries(EFFECTS).map(([k, v]) => [k, v.label])) } : null, maxClips: MAX_CLIPS_PER_VIDEO, depth: fs.existsSync(DEPTH_MODEL),
        staging: stagingEnabled() ? { styles: Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v.name])), rooms: Object.fromEntries(Object.entries(ROOMS).map(([k, v]) => [k, v.name])) } : null });
    }
    if ((req.method === "GET" || req.method === "HEAD") && u.pathname.startsWith("/api/clip-src/")) {      // the photo fal downloads; unguessable, expires in 30 min
      const tok = u.pathname.slice(14).replace(/\.(jpg|png|webp)$/, "");
      const e = /^[0-9a-f]{48}$/.test(tok) && clipSource(tok);
      if (!e) return json(res, 404, { error: "Not found." });
      res.writeHead(200, { "content-type": e.type, "content-length": e.buf.length, "cache-control": "private, max-age=1800" }); return res.end(e.buf);
    }
    if ((req.method === "GET" || req.method === "HEAD") && u.pathname.startsWith("/api/stage-src/")) {      // the photo fal downloads; unguessable, expires in 30 min
      const tok = u.pathname.slice(15).replace(/\.(jpg|png|webp)$/, "");
      const e = /^[0-9a-f]{48}$/.test(tok) && stageSource(tok);
      if (!e) return json(res, 404, { error: "Not found." });
      res.writeHead(200, { "content-type": e.type, "content-length": e.buf.length, "cache-control": "private, max-age=1800" }); return res.end(e.buf);
    }
    // Virtual staging: 1 AI credit per room (the agent gets a few looks to pick from), refunded if it fails
    if (u.pathname === "/api/stage" || u.pathname.startsWith("/api/stage/")) {
      const user = needUser(req), owner = "u" + user.id;
      if (req.method === "POST" && u.pathname === "/api/stage") {
        if (!stagingEnabled()) return json(res, 404, { error: "Virtual staging isn't set up on this server." });
        const body = (await readJson(req, 8e6)) || {};
        const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
        const publicBase = process.env.PUBLIC_URL || (process.env.TRUST_PROXY === "1" && /^[\w.-]+(:\d+)?$/.test(host) ? `${String(req.headers["x-forwarded-proto"] || "http").split(",")[0]}://${host}` : "");
        // one free second try when every look of a paid job changed the room's shape (the Studio checks each look)
        checkStaging(body);     // a wrong style, room or file is refused before anything is charged or counted
        const retryOf = body.retryOf ? freeRetryOf(body.retryOf, owner) : null;
        if (body.retryOf && !retryOf) return json(res, 409, { error: "That room has already had its free second try. Stage it again to try another look (1 AI credit)." });
        const charge = retryOf ? null : acct.spend(user.id, 1, "ai_stage", crypto.randomUUID());
        if (!acct.isAdmin(user) && !allow(owner, stageHits, user.partner ? STAGES_PER_HOUR * 4 : STAGES_PER_HOUR)) {
          if (charge) acct.refund(user.id, charge, "stage_refund", "limit-" + crypto.randomUUID());
          return json(res, 429, { error: `You've staged ${STAGES_PER_HOUR} rooms this hour. Wait a bit, then try again. Your credit was not used.` }); }
        let id;
        try { id = startStaging(body, owner, { publicBase, retryOf, onFail: charge ? jid => acct.refund(user.id, charge, "stage_refund", jid) : null }); }
        catch (e) { if (charge) acct.refund(user.id, charge, "stage_refund", "start-" + crypto.randomUUID()); throw e; }
        return json(res, 200, { id, free: !!retryOf, credits: acct.publicUser(acct.getUser(user.id)).credits });
      }
      const m = u.pathname.match(/^\/api\/stage\/([0-9a-f-]{36})(?:\/([0-3])\.jpg)?$/);
      if (req.method === "GET" && m) {
        if (m[2] !== undefined) { const f = stageImage(m[1], +m[2], owner); res.writeHead(200, { "content-type": "image/jpeg", "content-length": f.size, "cache-control": "private, no-store" }); return fs.createReadStream(f.file).pipe(res); }
        return json(res, 200, stageStatus(m[1], owner));
      }
      return json(res, 404, { error: "Not found." });
    }
    if (u.pathname.startsWith("/api/clips")) {
      const user = needUser(req), owner = "u" + user.id;
      if (req.method === "POST" && u.pathname === "/api/clips") {
        if (!clipsEnabled()) return json(res, 404, { error: "AI motion isn't set up on this server." });
        const body = await readJson(req, 6e6);
        const cost = cleanEffects(body.effects, { outdoor: body.kind === "ext" }).length ? ADDON_CREDITS : 1;
        const charge = acct.spend(user.id, cost, "ai_clip", crypto.randomUUID());     // 1 credit per clip (an add-on shot costs more), refunded if the clip fails
        if (!acct.isAdmin(user) && !allow(owner, clipHits, user.partner ? CLIPS_PER_HOUR * 4 : CLIPS_PER_HOUR)) { acct.refund(user.id, charge, "clip_refund", "limit-" + crypto.randomUUID()); return json(res, 429, { error: `You've made ${CLIPS_PER_HOUR} AI clips this hour. Wait a bit, then try again.` }); }
        let id;
        const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
        const publicBase = process.env.PUBLIC_URL || (process.env.TRUST_PROXY === "1" && /^[\w.-]+(:\d+)?$/.test(host) ? `${String(req.headers["x-forwarded-proto"] || "http").split(",")[0]}://${host}` : "");
        try { id = startClip(body, owner, { publicBase, admin: acct.isAdmin(user), onFail: jid => acct.refund(user.id, charge, "clip_refund", jid) }); }
        catch (e) { acct.refund(user.id, charge, "clip_refund", "start-" + crypto.randomUUID()); throw e; }
        clipCharges.set(id, { userId: user.id, charge, at: Date.now() });
        return json(res, 200, { id, credits: acct.publicUser(acct.getUser(user.id)).credits });
      }
      // the quality check threw out an add-on clip (warping, a cut-off dog) after its re-make: give that credit back
      const rj = u.pathname.match(/^\/api\/clips\/([0-9a-f-]{36})\/reject$/);
      if (req.method === "POST" && rj) {
        const c = clipCharges.get(rj[1]);
        if (!c || c.userId !== user.id) return json(res, 404, { error: "That AI clip has expired." });
        if (!acct.isAdmin(user) && !allow(owner, rejectHits, REJECTS_PER_HOUR)) return json(res, 429, { error: "Too many shots handed back this hour." });
        if (clipReject(rj[1], owner)) acct.refund(user.id, c.charge, "clip_refund", "reject-" + rj[1]);
        clipCharges.delete(rj[1]);
        return json(res, 200, { ok: true, credits: acct.publicUser(acct.getUser(user.id)).credits });
      }
      const m = u.pathname.match(/^\/api\/clips\/([0-9a-f-]{36})(\/video)?$/);
      if (req.method === "GET" && m) {
        if (m[2]) { const v = clipVideo(m[1], owner); res.writeHead(200, { "content-type": "video/mp4", "content-length": v.size, "cache-control": "no-store" }); return fs.createReadStream(v.file).pipe(res); }
        return json(res, 200, clipStatus(m[1], owner));
      }
    }
    if (req.method === "POST" && u.pathname === "/api/import") {
      const user = needUser(req);
      const { url, rights } = await readJson(req);
      if (!url || typeof url !== "string") return json(res, 400, { error: "Paste a listing link first." });
      if (rights !== true) return json(res, 400, { error: "Check the photo rights box first: only import listings you have the right to market." });
      assertPublicUrl(url);
      const key = cacheKey(url), hit = cacheGet(key);
      if (!hit) {
        if (!allow("u" + user.id, hits, trusted(user) ? PER_HOUR * 10 : PER_HOUR)) return json(res, 429, { error: `You've imported ${PER_HOUR} listings this hour. Wait a bit, then try again.` });
        // a busy room waits its turn for a few seconds instead of getting an error
        for (let waited = 0; running >= MAX_PARALLEL; waited += 500) {
          if (waited > 90e3) return json(res, 503, { error: "The importer is very busy right now. Try again in a minute." });
          await new Promise(r => setTimeout(r, 500));
        }
      }
      acct.countImport(user);
      orders.recordRights(user.id, "import", url, reqMeta(req));
      let out = hit;
      if (!out) { running++; try { out = await importListing(url); cacheSet(key, out); } catch (e) { acct.uncountImport(user); throw e; } finally { running--; } }
      res.writeHead(200, { "content-type": "application/zip", "content-length": out.zip.length, "x-photo-count": out.count, "x-import-via": out.via, "cache-control": "no-store",
        "content-disposition": "attachment; filename=listing.zip" });
      return res.end(out.zip);
    }
    // sales-page assistant: open to visitors, limited per IP and per day so it can't run up the bill
    if (req.method === "POST" && u.pathname === "/api/chat") {
      if (!allow(clientIp(req), chatHits, +process.env.CHAT_PER_HOUR || 40)) return json(res, 429, { error: "chat-limit" });
      const day = new Date().toISOString().slice(0, 10);
      if (chatDay.d !== day) { chatDay.d = day; chatDay.n = 0; }
      if (++chatDay.n > (+process.env.CHAT_PER_DAY || 3000)) return json(res, 429, { error: "chat-limit" });
      const body = await readJson(req, 40000);
      const last = Array.isArray(body.messages) ? String(body.messages[body.messages.length - 1]?.content || "").slice(0, 200) : "";
      console.log("sales chat:", JSON.stringify(last));
      const ref = body.ref ? acct.partnerByRef(String(body.ref)) : null;
      return json(res, 200, await chatReply({ messages: body.messages, partner: ref ? ref.name : "", prices: ref ? ref.prices : null, packages: ref && ref.packages ? ref.packages.rls : null, offer: ref && ref.offer ? acct.offerLabel(ref.offer) : "" }));
    }
    if (req.method === "POST" && u.pathname === "/api/ai") {
      const aiUser = needUser(req);
      if (!aiEnabled()) return json(res, 404, { error: "AI isn't set up on this server." });
      if (!allow("u" + aiUser.id, aiHits, trusted(aiUser) ? AI_PER_HOUR * 10 : AI_PER_HOUR)) return json(res, 429, { error: `You've used the AI ${AI_PER_HOUR} times this hour. Wait a bit, then try again.` });
      const body = await readJson(req, 25e6);
      return json(res, 200, await runAI(body));
    }
    json(res, 404, { error: "Not found." });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500 && !e.status) console.error(e);
    json(res, status, { error: e.status ? e.message : "Something failed on our side. Try again in a moment." });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  acct.openDb();
  if (!process.env.DB_PATH) console.warn("DB_PATH isn't set: accounts are stored inside the app and are lost on every redeploy. Attach a disk and set DB_PATH.");
  ensureSetup().then(s => s && console.log("PayPal ready:", JSON.stringify(s.plans))).catch(e => console.error("PayPal setup failed:", e.message));
  // Owner password reset: set OWNER_RESET=yes in Render, open the reset link printed in the logs, then remove OWNER_RESET.
  if (/^(1|yes|true)$/i.test(process.env.OWNER_RESET || "")) {
    const base = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
    for (const em of acct.adminEmails()) { const u = acct.findUserByEmail(em);
      if (u) console.log(`OWNER PASSWORD RESET for ${em} (valid 1 hour, works once): ${base || "https://<your-site>"}/studio?setup=${acct.createSetupLink(u.id, 1)}`);
      else console.log(`OWNER_RESET: no account yet for ${em}. Sign up with that email instead.`); }
    console.log("Remove OWNER_RESET from Render's Environment once you've reset your password.");
  }
  server.listen(PORT, () => console.log(`Reel Listing Studio on http://localhost:${PORT}  (page service: ${providerInfo() || "none — protected sites will ask for the Grabber"}; AI: ${aiEnabled() ? "on" : "off"}; AI motion: ${clipsEnabled() ? "on" : "off"}; 3D depth: ${fs.existsSync(DEPTH_MODEL) ? "on" : "off"})`));
}
