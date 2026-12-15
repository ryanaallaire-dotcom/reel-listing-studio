// Accounts, sessions and AI credits, stored in one SQLite file.
// On Render, attach a disk at /var/data and set DB_PATH=/var/data/reel.db so accounts survive redeploys.
import { createRequire } from "node:module";
// SQLite driver: better-sqlite3 when it installed, otherwise Node's built-in sqlite (Node 22.5+)
const require_ = createRequire(import.meta.url);
let Database = null;
try { Database = require_("better-sqlite3"); } catch (e) { console.warn("better-sqlite3 unavailable, using built-in sqlite:", e.message.split("\n")[0]); }
function builtin(file) {
  const { DatabaseSync } = require_("node:sqlite");
  const d = new DatabaseSync(file);
  return { exec: q => d.exec(q), pragma: q => d.exec(`PRAGMA ${q}`), prepare: q => d.prepare(q),
    transaction: fn => (...a) => { d.exec("BEGIN IMMEDIATE"); try { const r = fn(...a); d.exec("COMMIT"); return r; } catch (e) { try { d.exec("ROLLBACK"); } catch {} throw e; } } };
}
const openFile = file => Database ? new Database(file) : builtin(file);
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { httpError } from "./safe-fetch.js";
import { PACKAGES, cleanBrand, readPackages } from "./packages.js";
import { tidInfo } from "./tids.js";

// 1 credit = 1 AI motion shot (about $0.35 to us on fal.ai)
export const TIERS = {
  free:    { label: "Free",    price: "0",      credits: 0,   imports: 2,  watermark: true },
  starter: { label: "Starter", price: "29.00",  credits: 25,  imports: 60, watermark: false },
  pro:     { label: "Pro",     price: "79.00",  credits: 70,  imports: 200, watermark: false },
  agency:  { label: "Agency",  price: "199.00", credits: 200, imports: 600, watermark: false },
};
export const TOPUP = { price: "25.00", credits: 20 };
export const PAID = ["starter", "pro", "agency"];

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), "data", "reel.db");
export const dbPersistent = () => !!process.env.DB_PATH && dbFile === DB_PATH;
let db;
let dbFile = null;
export function openDb(file = DB_PATH) {
  // never let a storage problem take the whole site down: fall back to a local file, then to memory
  for (const f of [file, path.join(process.cwd(), "data", "reel.db"), ":memory:"]) {
    try { if (f !== ":memory:") fs.mkdirSync(path.dirname(f), { recursive: true }); db = openFile(f); dbFile = f; break; }
    catch (e) { console.error(`Couldn't open the accounts database at ${f}: ${e.message}`); }
  }
  if (dbFile !== file) console.error(`ACCOUNTS ARE NOT BEING SAVED PERMANENTLY (using ${dbFile}). On Render, attach a disk at ${path.dirname(file)}.`);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, created INTEGER NOT NULL,
      tier TEXT NOT NULL DEFAULT 'free', monthly INTEGER NOT NULL DEFAULT 0, extra INTEGER NOT NULL DEFAULT 0,
      sub_id TEXT, sub_status TEXT, period_end INTEGER, usage_month TEXT, imports_used INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, delta INTEGER NOT NULL,
      reason TEXT NOT NULL, ref TEXT, at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ledger_ref ON ledger(reason, ref) WHERE ref IS NOT NULL;
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS setup_tokens (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ref_aliases (code TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, created INTEGER NOT NULL, partner_id INTEGER, name TEXT, email TEXT, phone TEXT,
      listing TEXT, package TEXT, notes TEXT);`);
  // added later: partner details (older databases get the columns on start-up)
  for (const col of ["name TEXT", "phone TEXT", "partner INTEGER NOT NULL DEFAULT 0", "ref_code TEXT", "referred_by INTEGER", "ref_custom INTEGER NOT NULL DEFAULT 0", "prices TEXT", "offer TEXT", "coupon TEXT", "biz INTEGER NOT NULL DEFAULT 0", "packages TEXT", "contact_email TEXT"]) { try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch {} }
  // Reel Business Studio is locked to accounts with access. The first start after the lock went in gave it to every
  // partner who already had an account; partners added later get it only when the owner turns it on.
  if (!db.prepare("SELECT v FROM settings WHERE k='biz_seeded'").get()) {
    db.prepare("UPDATE users SET biz=1 WHERE partner=1").run();
    db.prepare("INSERT INTO settings(k,v) VALUES('biz_seeded',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(Date.now()));
  }
  for (const col of ["utm_source TEXT", "utm_campaign TEXT", "coupon TEXT", "offer TEXT", "brand TEXT", "demo INTEGER NOT NULL DEFAULT 0", "tid TEXT", "works TEXT"]) { try { db.exec(`ALTER TABLE leads ADD COLUMN ${col}`); } catch {} }
  try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_ref ON users(ref_code) WHERE ref_code IS NOT NULL"); } catch {}
  // partners' outreach leads (people our team or the partner already contacted), loaded by the owner from a file
  db.exec(`CREATE TABLE IF NOT EXISTS partner_prospects (id INTEGER PRIMARY KEY, owners TEXT NOT NULL, partner TEXT NOT NULL, name TEXT, type TEXT,
    business TEXT, city TEXT, email TEXT, phone TEXT, listing TEXT, first_contact TEXT, stage TEXT NOT NULL, note TEXT)`);
  try { db.exec("ALTER TABLE partner_prospects ADD COLUMN pkey TEXT"); } catch {}
  // co-op leads: ones the partner wants other partners to help close (shown in their own Co-op leads list)
  try { db.exec("ALTER TABLE partner_prospects ADD COLUMN coop INTEGER NOT NULL DEFAULT 0"); } catch {}
  // private leads: a partner keeps them to themselves (Ryan, Dec 10: some partners want some leads closed to others,
  // e.g. a partner's own partner who refers under their own account). Only that partner and the owner see them.
  try { db.exec("ALTER TABLE partner_prospects ADD COLUMN private INTEGER NOT NULL DEFAULT 0"); } catch {}
  // "In process" marks (a label only: any partner can still work the lead) and "Closed" (takes the lead out of every
  // partner's open lists). Kept apart from the leads, by lead key, so loading a new leads file keeps them.
  db.exec("CREATE TABLE IF NOT EXISTS prospect_marks (pkey TEXT NOT NULL, user_id INTEGER NOT NULL, name TEXT, at INTEGER NOT NULL, PRIMARY KEY (pkey, user_id))");
  db.exec("CREATE TABLE IF NOT EXISTS prospect_closed (pkey TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT, at INTEGER NOT NULL)");
  // every partner gets a random link ID (never their name); earlier name-based IDs are replaced unless the partner chose it
  for (const u of db.prepare("SELECT id,ref_code FROM users WHERE partner=1 AND ref_custom=0").all())
    if (!u.ref_code || !/^[a-z2-9]{6}$/.test(u.ref_code)) assignRefCode(db, u);
  return db;
}
export const getDb = () => db || openDb();
export const setting = (k, v) => v === undefined
  ? getDb().prepare("SELECT v FROM settings WHERE k=?").get(k)?.v
  : getDb().prepare("INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, v);

// ---------- passwords + sessions ----------
const scrypt = (pw, salt) => crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
const hashPw = pw => { const salt = crypto.randomBytes(16); return `s1$${salt.toString("hex")}$${scrypt(pw, salt).toString("hex")}`; };
const checkPw = (pw, stored) => { const [, s, h] = String(stored).split("$"); if (!s || !h) return false;
  const a = scrypt(pw, Buffer.from(s, "hex")), b = Buffer.from(h, "hex"); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const sha = t => crypto.createHash("sha256").update(t).digest("hex");
const SESSION_DAYS = 30;
const admins = () => String(process.env.ADMIN_EMAILS || "").toLowerCase().split(/[\s,]+/).filter(Boolean);
export const isAdmin = u => !!u && admins().includes(u.email);

const cleanEmail = e => String(e || "").trim().toLowerCase();
function checkCreds(email, password) {
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) throw httpError(400, "Enter a valid email address.");
  if (typeof password !== "string" || password.length < 8) throw httpError(400, "Use a password with at least 8 characters.");
  if (password.length > 200) throw httpError(400, "That password is too long.");
}
export function signup({ email, password, invite }) {
  email = cleanEmail(email); checkCreds(email, password);
  const code = process.env.ACCESS_KEY;
  if (code && !admins().includes(email)) {
    const a = Buffer.from(String(invite || "")), b = Buffer.from(code);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(403, "Sign-up is invite-only right now. Enter the invite code you were given.");
  }
  try {
    const r = getDb().prepare("INSERT INTO users(email,pass,created) VALUES(?,?,?)").run(email, hashPw(password), Date.now());
    return newSession(r.lastInsertRowid);
  } catch (e) { if (/UNIQUE/.test(e.message)) throw httpError(409, "There's already an account with that email. Sign in instead."); throw e; }
}
export function login({ email, password }) {
  email = cleanEmail(email);
  const u = getDb().prepare("SELECT * FROM users WHERE email=?").get(email);
  // same work whether or not the email exists, so accounts can't be discovered by timing
  const ok = u ? checkPw(String(password || ""), u.pass) : (checkPw("x", "s1$00$00"), false);
  if (!ok) throw httpError(401, "That email and password don't match.");
  return newSession(u.id);
}
function newSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  getDb().prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)").run(sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  getDb().prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
  return token;
}
export function logout(token) { if (token) getDb().prepare("DELETE FROM sessions WHERE token=?").run(sha(token)); }
export function changePassword(user, { current, password }) {
  if (!checkPw(String(current || ""), user.pass)) throw httpError(401, "Your current password isn't right.");
  checkCreds(user.email, password);
  getDb().prepare("UPDATE users SET pass=? WHERE id=?").run(hashPw(password), user.id);
}

export const cookieName = "rls";
export function sessionCookie(token, secure) {
  const parts = [`${cookieName}=${token || ""}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${token ? SESSION_DAYS * 86400 : 0}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
export function tokenFrom(req) {
  const m = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${cookieName}=([A-Za-z0-9_-]{20,})`));
  return m ? m[1] : null;
}
export function userFrom(req) {
  const t = tokenFrom(req); if (!t) return null;
  const u = getDb().prepare("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?").get(sha(t), Date.now());
  return u ? refresh(u) : null;
}
const month = () => new Date().toISOString().slice(0, 7);
// lazy housekeeping: end cancelled plans after their paid period, reset monthly import counts
function refresh(u) {
  const db = getDb();
  if (u.tier !== "free" && u.sub_status && u.sub_status !== "ACTIVE" && u.period_end && u.period_end <= Date.now()) {
    db.prepare("UPDATE users SET tier='free', monthly=0, sub_id=NULL WHERE id=?").run(u.id);
    db.prepare("INSERT INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(u.id, -u.monthly, "plan_ended", null, Date.now());
    u = { ...u, tier: "free", monthly: 0, sub_id: null };
  }
  if (u.usage_month !== month()) { db.prepare("UPDATE users SET usage_month=?, imports_used=0 WHERE id=?").run(month(), u.id); u = { ...u, usage_month: month(), imports_used: 0 }; }
  return u;
}
export const getUser = id => { const u = getDb().prepare("SELECT * FROM users WHERE id=?").get(id); return u ? refresh(u) : null; };
export const userBySub = subId => getDb().prepare("SELECT * FROM users WHERE sub_id=?").get(subId);

// partner's own package prices (Listing Reel, Social Pack, Full Launch); null = standard pricing
export const STANDARD_PRICES = [497, 797, 1297];
export function readPrices(v) { try { const a = JSON.parse(v || "null"); return Array.isArray(a) && a.length === 3 && a.every(n => Number.isFinite(n) && n > 0) ? a : null; } catch { return null; } }
// the email agents and clients see (sales pages, order pages, scripts). The sign-in email never changes here, because
// logins, the owner's partner list and the partner lead lists are tied to it.
export const contactEmail = u => (u && (u.contact_email || u.email)) || "";
export function setPartnerProfile(user, { name, phone, prices, email }) {
  if (!user.partner) throw httpError(403, "Only partners can set their own prices.");
  const nm = String(name ?? user.name ?? "").trim().slice(0, 80), ph = String(phone ?? user.phone ?? "").replace(/[^\d+()\-. ]/g, "").trim().slice(0, 30);
  let ce = user.contact_email || null;
  if (email !== undefined) {   // left out = keep it; empty = go back to the sign-in email
    const e = cleanEmail(email);
    if (e && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e)) throw httpError(400, "That email address doesn't look right.");
    ce = e && e !== user.email ? e.slice(0, 200) : null;
  }
  let pr = null;
  if (prices != null) {
    if (!Array.isArray(prices) || prices.length !== 3) throw httpError(400, "Send a price for each of the 3 packages.");
    pr = prices.map(p => Math.round(Number(String(p).replace(/[^\d.]/g, ""))));
    if (pr.some(n => !Number.isFinite(n) || n < 99 || n > 25000)) throw httpError(400, "Each price must be between $99 and $25,000.");
    if (pr.every((n, i) => n === STANDARD_PRICES[i])) pr = null;
  }
  getDb().prepare("UPDATE users SET name=?, phone=?, prices=?, contact_email=? WHERE id=?").run(nm || null, ph || null, pr ? JSON.stringify(pr) : null, ce, user.id);
  return { name: nm, phone: ph, prices: pr, contactEmail: ce || user.email };
}
// partner's own check-mark lines under each package, per brand (see lib/packages.js); null = our standard lines
export function setPartnerPackages(user, body) {
  if (!user.partner) throw httpError(403, "Only partners can change their packages.");
  const brand = String(body && body.brand || "");
  if (!PACKAGES[brand]) throw httpError(400, "Pick Reel Listing Studio or Reel Business Studio.");
  if (brand === "rbs" && !hasBiz(user)) throw httpError(403, "Reel Business Studio isn't turned on for your account yet.");
  const all = readPackages(getDb().prepare("SELECT packages FROM users WHERE id=?").get(user.id)?.packages) || {};
  const mine = body.reset === true ? null : cleanBrand(brand, body.packages);
  if (mine) all[brand] = mine; else delete all[brand];
  const keep = Object.keys(all).length ? all : null;
  getDb().prepare("UPDATE users SET packages=? WHERE id=?").run(keep ? JSON.stringify(keep) : null, user.id);
  return { packages: keep };
}
// partner offers: a coupon code (% or $ off) or "your first listing video free". One code per partner, unique site-wide.
export function readOffer(v) {
  try { const o = JSON.parse(v || "null"); if (!o || !["code", "free"].includes(o.type)) return null;
    if (o.ends && Date.parse(o.ends + "T23:59:59") < Date.now()) return null;     // expired offers simply stop showing
    return o; } catch { return null; }
}
export function offerLabel(o) {
  if (!o) return "";
  const end = o.ends ? ` (through ${new Date(o.ends + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : "";
  if (o.type === "free") return `First listing video free (${o.pkg || "Listing Reel"})${end}`;
  return `${o.pct ? o.pct + "% off" : "$" + o.amt + " off"} with code ${o.code}${end}`;
}
export function setPartnerOffer(user, body) {
  if (!user.partner) throw httpError(403, "Only partners can create offers.");
  const db = getDb(), type = String(body.type || "none");
  if (type === "none") { db.prepare("UPDATE users SET offer=NULL, coupon=NULL WHERE id=?").run(user.id); return { offer: null }; }
  const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  if (code.length < 3) throw httpError(400, "Pick a code with at least 3 letters or numbers, like KEN20.");
  const taken = db.prepare("SELECT id FROM users WHERE coupon=? AND id<>?").get(code, user.id);
  if (taken) throw httpError(409, "That code is already used by another partner. Try another.");
  let ends = String(body.ends || "").trim();
  if (ends && !/^\d{4}-\d{2}-\d{2}$/.test(ends)) throw httpError(400, "Use a valid end date.");
  if (ends && Date.parse(ends + "T23:59:59") < Date.now()) throw httpError(400, "That end date has already passed.");
  const o = { type, code, ends: ends || null };
  if (type === "code") {
    const pct = Math.round(Number(body.pct) || 0), amt = Math.round(Number(String(body.amt || "").replace(/[^\d.]/g, "")) || 0);
    if (pct) { if (pct < 5 || pct > 100) throw httpError(400, "A percent discount must be between 5% and 100%."); o.pct = pct; }
    else if (amt) { if (amt < 10 || amt > 25000) throw httpError(400, "A dollar discount must be between $10 and $25,000."); o.amt = amt; }
    else throw httpError(400, "Set a percent or a dollar amount off.");
  } else if (type === "free") {
    o.pkg = ["Listing Reel", "Social Pack", "Full Launch"].includes(body.pkg) ? body.pkg : "Listing Reel";
  } else throw httpError(400, "Unknown offer type.");
  db.prepare("UPDATE users SET offer=?, coupon=? WHERE id=?").run(JSON.stringify(o), code, user.id);
  return { offer: o };
}
// a code typed on the form: which partner's offer is it (if it's live)?
export function partnerByCoupon(code) {
  code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20); if (!code) return null;
  const u = getDb().prepare("SELECT id,name,email,contact_email,phone,ref_code,offer FROM users WHERE coupon=? AND partner=1").get(code);
  const o = u && readOffer(u.offer);
  return o && o.code === code ? { id: u.id, name: u.name || "", email: contactEmail(u), loginEmail: u.email, phone: u.phone || "", code: u.ref_code, offer: o } : null;
}
export function publicUser(u) {
  if (!u) return null;
  const t = TIERS[u.tier] || TIERS.free;
  return { id: u.id, email: u.email, contactEmail: u.partner ? contactEmail(u) : null, name: u.name || null, phone: u.phone || null, partner: !!u.partner, prices: u.partner ? readPrices(u.prices) : null, packages: u.partner ? readPackages(u.packages) : null, offer: u.partner ? readOffer(u.offer) : null, refCode: u.partner ? u.ref_code || null : null, tier: u.tier, tierLabel: u.partner ? "VIP Partner" : t.label, credits: u.monthly + u.extra, monthly: u.monthly, extra: u.extra,
    monthlyAllowance: t.credits, importsLeft: Math.max(0, t.imports - u.imports_used), watermark: t.watermark && !isAdmin(u),
    subStatus: u.sub_status || null, renews: u.sub_status === "ACTIVE" ? u.period_end : null, endsAt: u.sub_status && u.sub_status !== "ACTIVE" ? u.period_end : null,
    biz: hasBiz(u), admin: isAdmin(u) };
}
// may this account open Reel Business Studio? (the owner always can)
export const hasBiz = u => !!u && (!!u.biz || isAdmin(u));
// owner: turn Reel Business Studio access on or off for an account
export function adminSetBiz(email, on) {
  const u = findUserByEmail(email);
  if (!u) throw httpError(404, `No account uses ${String(email || "").trim().slice(0, 80) || "that email"}. Add them as a partner first.`);
  getDb().prepare("UPDATE users SET biz=? WHERE id=?").run(on ? 1 : 0, u.id);
  return publicUser(getUser(u.id));
}

// ---------- credits ----------
// Spend from the monthly allowance first, then from top-up credits (which never expire).
export function spend(userId, n, reason, ref) {
  const db = getDb();
  return db.transaction(() => {
    const u = db.prepare("SELECT * FROM users WHERE id=?").get(userId);
    if (isAdmin(u)) return { charged: 0 };
    if (u.monthly + u.extra < n) throw httpError(402, u.monthly + u.extra ? `You have ${u.monthly + u.extra} AI credit${u.monthly + u.extra === 1 ? "" : "s"} left. Want more? Have us make your video for you at reellistingstudio.com.` : "You're out of AI credits. Have us make your video for you at reellistingstudio.com.");
    const fromM = Math.min(u.monthly, n), fromE = n - fromM;
    db.prepare("UPDATE users SET monthly=monthly-?, extra=extra-? WHERE id=?").run(fromM, fromE, userId);
    db.prepare("INSERT INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(userId, -n, reason, ref ? `${ref}|m${fromM}e${fromE}` : null, Date.now());
    return { charged: n, fromM, fromE };
  })();
}
export function refund(userId, charge, reason, ref) {
  if (!charge || !charge.charged) return;
  const db = getDb();
  db.transaction(() => {
    const r = db.prepare("INSERT OR IGNORE INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(userId, charge.charged, reason, ref, Date.now());
    if (r.changes) db.prepare("UPDATE users SET monthly=monthly+?, extra=extra+? WHERE id=?").run(charge.fromM, charge.fromE, userId);
  })();
}
// Returns false if this payment reference was already applied (webhooks and retries can repeat).
export function applyOnce(userId, reason, ref, fn) {
  const db = getDb();
  return db.transaction(() => {
    const r = db.prepare("INSERT OR IGNORE INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(userId, 0, reason, ref, Date.now());
    if (!r.changes) return false;
    const delta = fn(db) || 0;
    db.prepare("UPDATE ledger SET delta=? WHERE reason=? AND ref=?").run(delta, reason, ref);
    return true;
  })();
}
export function setPlan(userId, tier, { subId, status, periodEnd, resetCredits }) {
  getDb().prepare(`UPDATE users SET tier=?, sub_id=?, sub_status=?, period_end=?${resetCredits ? ", monthly=?" : ""} WHERE id=?`)
    .run(...[tier, subId, status, periodEnd, ...(resetCredits ? [TIERS[tier].credits] : []), userId]);
}
export function setSubStatus(userId, status, periodEnd) {
  getDb().prepare("UPDATE users SET sub_status=?, period_end=COALESCE(?,period_end) WHERE id=?").run(status, periodEnd ?? null, userId);
}
export function countImport(u) {
  if (isAdmin(u)) return;
  const t = TIERS[u.tier] || TIERS.free;
  if (u.imports_used >= t.imports) throw httpError(402, u.tier === "free"
    ? `Free accounts include ${t.imports} link imports a month. Upload the photos yourself instead, or have us make your video for you at reellistingstudio.com.`
    : `You've used this month's ${t.imports} link imports. Upload the photos yourself instead.`);
  getDb().prepare("UPDATE users SET imports_used=imports_used+1 WHERE id=?").run(u.id);
}
export function uncountImport(u) { getDb().prepare("UPDATE users SET imports_used=MAX(0,imports_used-1) WHERE id=?").run(u.id); }
export function adminGrant(email, credits) {
  const u = getDb().prepare("SELECT * FROM users WHERE email=?").get(cleanEmail(email)); if (!u) throw httpError(404, "No account with that email.");
  const n = Math.max(-u.extra, Math.min(10000, Math.trunc(+credits || 0)));
  getDb().prepare("UPDATE users SET extra=extra+? WHERE id=?").run(n, u.id);
  getDb().prepare("INSERT INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(u.id, n, "admin_grant", null, Date.now());
  return publicUser(getUser(u.id));
}
export function adminList() {
  return getDb().prepare("SELECT id,email,name,phone,partner,tier,monthly,extra,sub_status,period_end,created,imports_used FROM users ORDER BY id DESC LIMIT 500").all();
}

// ---------- partner accounts (created by the owner) ----------
// Each AI video uses up to 10 AI shots plus automatic re-makes, so one "video" is budgeted as 12 credits.
export const CREDITS_PER_VIDEO = 12;
const SETUP_DAYS = 14;
const cleanPhone = p => String(p || "").replace(/[^\d+]/g, "").slice(0, 20);
// Creates the account (or upgrades an existing one), gives it the plan and videos, and returns a one-time link
// the partner opens to choose their own password. The owner never sees or sets the partner's password.
export function adminCreatePartner({ name, email, phone, tier = "agency", videos = 25, biz = false }) {
  email = cleanEmail(email);
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) throw httpError(400, `"${String(email).slice(0, 80)}" isn't a valid email address.`);
  if (!TIERS[tier] || tier === "free") throw httpError(400, "Pick a paid plan for partners.");
  const credits = Math.max(0, Math.min(5000, Math.trunc(+videos || 0))) * CREDITS_PER_VIDEO;
  const db = getDb();
  return db.transaction(() => {
    let u = db.prepare("SELECT * FROM users WHERE email=?").get(email), created = false;
    if (!u) {   // unusable random password until the partner sets their own
      const r = db.prepare("INSERT INTO users(email,pass,created) VALUES(?,?,?)").run(email, "setup$" + crypto.randomBytes(24).toString("hex"), Date.now());
      u = db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid); created = true;
    }
    // a complimentary plan: no PayPal subscription, never expires on its own
    db.prepare("UPDATE users SET name=COALESCE(?,name), phone=COALESCE(?,phone), partner=1, tier=?, sub_id=NULL, sub_status='COMP', period_end=NULL, extra=extra+? WHERE id=?")
      .run(String(name || "").trim().slice(0, 80) || null, cleanPhone(phone) || null, tier, credits, u.id);
    db.prepare("INSERT INTO ledger(user_id,delta,reason,ref,at) VALUES(?,?,?,?,?)").run(u.id, credits, "partner_grant", null, Date.now());
    if (biz === true) db.prepare("UPDATE users SET biz=1 WHERE id=?").run(u.id);   // never takes access away
    if (!u.ref_code) assignRefCode(db, db.prepare("SELECT id,name,email FROM users WHERE id=?").get(u.id));
    const token = crypto.randomBytes(24).toString("hex");
    db.prepare("DELETE FROM setup_tokens WHERE expires<=?").run(Date.now());
    db.prepare("INSERT INTO setup_tokens(token,user_id,expires) VALUES(?,?,?)").run(sha(token), u.id, Date.now() + SETUP_DAYS * 864e5);
    return { created, token, user: publicUser(getUser(u.id)), videos: credits / CREDITS_PER_VIDEO };
  })();
}
export function setupInfo(token) {
  const r = getDb().prepare("SELECT u.email,u.name FROM setup_tokens t JOIN users u ON u.id=t.user_id WHERE t.token=? AND t.expires>?").get(sha(String(token || "")), Date.now());
  if (!r) throw httpError(404, "This setup link has expired or was already used. Ask for a new one, or sign in.");
  return { email: r.email, name: r.name };
}
export function setupPassword({ token, password }) {
  const db = getDb(), t = db.prepare("SELECT * FROM setup_tokens WHERE token=? AND expires>?").get(sha(String(token || "")), Date.now());
  if (!t) throw httpError(404, "This setup link has expired or was already used. Ask for a new one, or sign in.");
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(t.user_id); checkCreds(u.email, password);
  db.prepare("UPDATE users SET pass=? WHERE id=?").run(hashPw(password), u.id);
  db.prepare("DELETE FROM setup_tokens WHERE user_id=?").run(u.id);
  return newSession(u.id);
}

// ---------- referral links + leads ----------
// Each partner gets a short code (e.g. "ken-george"); /r/ken-george tags the visitor for 90 days.
const ID_CHARS = "abcdefghjkmnpqrstuvwxyz23456789";   // no look-alike characters (0/o, 1/l/i)
function assignRefCode(db, u) {
  for (let i = 0; i < 100; i++) {
    const code = Array.from(crypto.randomBytes(6), b => ID_CHARS[b % ID_CHARS.length]).join("");
    if (RESERVED.has(code) || db.prepare("SELECT 1 FROM ref_aliases WHERE code=?").get(code)) continue;
    try { db.prepare("UPDATE users SET ref_code=? WHERE id=?").run(code, u.id); return code; } catch (e) { if (!/UNIQUE/.test(e.message)) throw e; }
  }
}
export const cleanRef = c => String(c || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
export function partnerByRef(code) {
  code = cleanRef(code); if (!code) return null;
  const db = getDb();
  let u = db.prepare("SELECT id,name,email,contact_email,phone,ref_code,prices,offer,packages FROM users WHERE ref_code=? AND partner=1").get(code);
  if (!u) { const a = db.prepare("SELECT user_id FROM ref_aliases WHERE code=?").get(code);   // an older link of theirs
    if (a) u = db.prepare("SELECT id,name,email,contact_email,phone,ref_code,prices,offer,packages FROM users WHERE id=? AND partner=1").get(a.user_id); }
  return u ? { id: u.id, name: u.name || "", email: contactEmail(u), loginEmail: u.email, phone: u.phone || "", code: u.ref_code, prices: readPrices(u.prices), offer: readOffer(u.offer), packages: readPackages(u.packages) } : null;
}
export function setReferredBy(userId, code) {
  const p = partnerByRef(code); if (!p || p.id === userId) return;
  getDb().prepare("UPDATE users SET referred_by=? WHERE id=? AND referred_by IS NULL").run(p.id, userId);
}
const clip = (x, n) => String(x ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);
// tid: the tracking ID on the partner link they came from (lib/tids.js); works: who works the deal ("partner" or "team")
export function addLead(body, code, tid) {
  const name = clip(body.name, 80), email = cleanEmail(body.email).slice(0, 200), phone = clip(body.phone, 30);
  if (!name) throw httpError(400, "Add your name so we know who to contact.");
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email) && phone.replace(/\D/g, "").length < 7) throw httpError(400, "Add an email or phone number so we can reach you.");
  if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) throw httpError(400, "That email address doesn't look right.");
  let p = partnerByRef(code);
  const typed = clip(body.coupon, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const cp = typed ? partnerByCoupon(typed) : null;
  if (!p && cp) p = cp;                                   // the code alone credits its partner
  const offer = cp && (!p || p.id === cp.id) ? offerLabel(cp.offer) : p && p.offer && body.claimFree && p.offer.type === "free" ? offerLabel(p.offer) : "";
  const coupon = typed ? (offer ? typed : typed + " (not a valid code)") : "";
  // brand: which sales page sent it; demo: a "Claim FREE demo" request (photos, if any, are saved by lead-photos.js)
  const brand = body.brand === "rbs" || (!body.brand && /^Business video/i.test(String(body.package || ""))) ? "rbs" : "rls", demo = body.demo === true ? 1 : 0;
  // a tracking ID only means something with a partner: no partner, no tid, and our team works it
  const ti = p ? tidInfo(tid) : null, works = !p ? "team" : ti ? ti.works : "partner";
  const r = getDb().prepare("INSERT INTO leads(created,partner_id,name,email,phone,listing,package,notes,utm_source,utm_campaign,coupon,offer,brand,demo,tid,works) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(Date.now(), p ? p.id : null, name, email, phone, clip(body.listing, 500), clip(body.package, 60), clip(body.notes, 1000), clip(body.utm_source, 80) || null, clip(body.utm_campaign, 80) || null, coupon || null, offer || null, brand, demo, ti ? ti.tid : null, works);
  return { id: Number(r.lastInsertRowid), partner: p ? { name: p.name, phone: p.phone, email: p.email, loginEmail: p.loginEmail } : null,
    lead: { name, email, phone, listing: clip(body.listing, 500), package: clip(body.package, 60), notes: clip(body.notes, 1000), utm_source: clip(body.utm_source, 80), utm_campaign: clip(body.utm_campaign, 80), coupon, offer, brand, demo: !!demo,
      tid: ti ? ti.tid : "", source: ti ? ti.label : p ? "Partner link (no tracking ID)" : "", works } };
}
// each lead's source in words, from its tracking ID; leads from before tracking IDs have no works value
const withSource = l => { const ti = tidInfo(l.tid); return { ...l, tid: l.tid || "", source: ti ? ti.label : "", works: l.works || "" }; };
export function partnerLeads(partnerId) {
  const db = getDb();
  return {
    leads: db.prepare("SELECT id,created,name,email,phone,listing,package,notes,coupon,offer,brand,demo,tid,works FROM leads WHERE partner_id=? ORDER BY id DESC LIMIT 500").all(partnerId).map(withSource),
    signups: db.prepare("SELECT email,created,tier FROM users WHERE referred_by=? ORDER BY id DESC LIMIT 500").all(partnerId),
  };
}
// owner view: every partner, and whether they've set a password / signed in (to answer "I can't see Agency tools")
export function partnerList() {
  return getDb().prepare("SELECT u.name,u.email,u.ref_code,u.ref_custom,u.biz,(u.pass LIKE 'setup$%') AS pending,(SELECT COUNT(*) FROM sessions s WHERE s.user_id=u.id AND s.expires>?) AS signed_in FROM users u WHERE u.partner=1 ORDER BY u.id").all(Date.now())
    .map(r => ({ ...r, biz: !!r.biz, pending: !!r.pending, signed_in: r.signed_in > 0 }));
}
export function allLeads() {
  const db = getDb();
  return {
    leads: db.prepare("SELECT l.id,l.created,l.name,l.email,l.phone,l.listing,l.package,l.notes,l.utm_source,l.utm_campaign,l.coupon,l.offer,l.brand,l.demo,l.tid,l.works,p.name AS partner,p.email AS partner_email FROM leads l LEFT JOIN users p ON p.id=l.partner_id ORDER BY l.id DESC LIMIT 1000").all().map(withSource),
    signups: db.prepare("SELECT u.email,u.created,u.tier,p.name AS partner FROM users u JOIN users p ON p.id=u.referred_by ORDER BY u.id DESC LIMIT 1000").all(),
  };
}

// Partners can pick their own link: /r/<code>. Old codes keep working (they become aliases).
const RESERVED = new Set(["admin", "api", "agents", "media", "vendor", "models", "r", "www", "help", "support", "login", "signup", "reel", "reellistingstudio", "official", "team", "studio", "privacy", "terms", "index", "partners", "partner", "start", "order", "orders", "clients", "business"]);
export function setRefCode(user, wanted) {
  const code = String(wanted || "").trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(code)) throw httpError(400, "Use 3 to 30 letters, numbers or dashes (no spaces), starting and ending with a letter or number.");
  if (RESERVED.has(code)) throw httpError(409, "That link is reserved. Try another.");
  const db = getDb(), u = db.prepare("SELECT * FROM users WHERE id=?").get(user.id);
  if (!u.partner) throw httpError(403, "Partner accounts only.");
  if (u.ref_code === code) return code;
  const taken = db.prepare("SELECT id FROM users WHERE ref_code=?").get(code) || db.prepare("SELECT user_id AS id FROM ref_aliases WHERE code=?").get(code);
  if (taken && taken.id !== u.id) throw httpError(409, "Someone already has that link. Try another.");
  db.transaction(() => {
    if (u.ref_code) db.prepare("INSERT OR IGNORE INTO ref_aliases(code,user_id) VALUES(?,?)").run(u.ref_code, u.id);
    db.prepare("DELETE FROM ref_aliases WHERE code=? AND user_id=?").run(code, u.id);
    db.prepare("UPDATE users SET ref_code=?, ref_custom=1 WHERE id=?").run(code, u.id);
  })();
  return code;
}
export const findUserByEmail = email => getDb().prepare("SELECT * FROM users WHERE email=?").get(cleanEmail(email));

// One-time link to choose a (new) password. Used for partner invites, "forgot password" emails and the owner reset.
export function createSetupLink(userId, hours = 1) {
  const db = getDb(), token = crypto.randomBytes(24).toString("hex");
  // earlier links stay valid until they expire (pressing "Forgot password" twice shouldn't break the first email);
  // all of them stop working once a password is set
  db.prepare("DELETE FROM setup_tokens WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO setup_tokens(token,user_id,expires) VALUES(?,?,?)").run(sha(token), userId, Date.now() + hours * 3600e3);
  return token;
}
export const adminEmails = () => admins();

// ---------- partners' outreach leads (Agency tools > My link & leads) ----------
// The owner loads one file listing every partner's leads; loading again replaces the whole set.
// Leads are shared with every partner until someone closes the sale (Ryan, Dec 10: partners sometimes drop the ball on
// follow-up), except private ones: a lead marked private (or every lead of a partner marked private) is seen only by
// that partner and the owner. Partners never see whose lead it is or who is working it; only the owner does.
export const PROSPECT_STAGES = ["contact", "responded", "declined"];
const pclip = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const okEmail = e => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
const STAGE_RANK = { contact: 0, responded: 1, declined: 2 };
const STAGE_ORDER = { responded: 0, contact: 1, declined: 2 };   // how a list shows them: answered first, said no last
export function importProspects(doc) {
  if (!doc || !Array.isArray(doc.partners) || !Array.isArray(doc.leads)) throw httpError(400, "That isn't a partner leads file (it needs partners and leads).");
  if (doc.leads.length > 5000) throw httpError(400, "That file has more than 5,000 leads. Split it up.");
  const owners = {};
  for (const p of doc.partners) {
    const key = pclip(p?.key, 40), emails = [...new Set((p?.emails || []).map(cleanEmail))];
    if (!key || !emails.length || !emails.every(okEmail)) throw httpError(400, `Partner "${key || "?"}" needs a name and at least one valid email.`);
    owners[key] = { name: pclip(p.name, 60) || key, emails, private: p.private === true };
  }
  const all = "|" + [...new Set(Object.values(owners).flatMap(x => x.emails))].join("|") + "|";
  const byKey = new Map();
  doc.leads.forEach((l, i) => {
    const o = owners[l?.partner]; if (!o) throw httpError(400, `Lead ${i + 1} names a partner that isn't in the file.`);
    const stage = PROSPECT_STAGES.includes(l.stage) ? l.stage : null; if (!stage) throw httpError(400, `Lead ${i + 1} has an unknown stage.`);
    const email = cleanEmail(l.email); if (email && !okEmail(email)) throw httpError(400, `Lead ${i + 1} has an email that doesn't look right.`);
    if (!pclip(l.name, 1) && !pclip(l.business, 1)) throw httpError(400, `Lead ${i + 1} needs a name or a business.`);
    // one person = one lead, even when two partners emailed them (the key never includes the partner)
    const pkey = (email || ["", pclip(l.name, 120), pclip(l.business, 160)].join("|")).toLowerCase();
    const r = { pkey, partner: o.name, name: pclip(l.name, 120), type: l.type === "agent" ? "agent" : "business", business: pclip(l.business, 160), city: pclip(l.city, 80),
      email, phone: pclip(l.phone, 80), listing: pclip(l.listing, 200), first_contact: /^\d{4}-\d{2}-\d{2}$/.test(l.first_contact || "") ? l.first_contact : "", stage, note: pclip(l.note, 300), coop: l.coop === true,
      private: l.private === true || o.private, emails: new Set(o.emails) };
    const prev = byKey.get(pkey); if (!prev) return void byKey.set(pkey, r);
    if (!prev.partner.split(", ").includes(r.partner)) prev.partner += ", " + r.partner;
    prev.coop ||= r.coop; prev.private ||= r.private; for (const e of r.emails) prev.emails.add(e);
    if (STAGE_RANK[r.stage] > STAGE_RANK[prev.stage]) prev.stage = r.stage;
    if (r.note && !prev.note.includes(r.note)) prev.note = pclip(prev.note + " " + r.note, 300);
    if (r.first_contact && (!prev.first_contact || r.first_contact < prev.first_contact)) prev.first_contact = r.first_contact;
    for (const k of ["name", "business", "city", "phone", "listing"]) if (!prev[k] && r[k]) prev[k] = r[k];
  });
  const db = getDb();
  db.transaction(() => {
    db.prepare("DELETE FROM partner_prospects").run();
    const ins = db.prepare("INSERT INTO partner_prospects(pkey,owners,partner,name,type,business,city,email,phone,listing,first_contact,stage,note,coop,private) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    // a private lead is seen only by the partners who brought it in (if any of them marked it private, it stays private)
    for (const r of byKey.values()) ins.run(r.pkey, r.private ? "|" + [...r.emails].join("|") + "|" : all, r.partner, r.name, r.type, r.business, r.city,
      r.email, r.phone, r.listing, r.first_contact, r.stage, r.note, r.coop && !r.private ? 1 : 0, r.private ? 1 : 0);
  })();
  return prospectCounts();
}
export function prospectCounts() {
  const out = {};
  for (const r of getDb().prepare("SELECT p.partner, p.stage, (x.pkey IS NOT NULL) closed, p.coop, p.private, COUNT(*) n FROM partner_prospects p LEFT JOIN prospect_closed x ON x.pkey=p.pkey GROUP BY 1,2,3,4,5").all()) {
    const p = out[r.partner] ||= { partner: r.partner, contact: 0, responded: 0, declined: 0, closed: 0, coop: 0, private: 0 };
    if (r.closed) p.closed += Number(r.n); else p[r.stage] += Number(r.n);
    if (r.coop) p.coop += Number(r.n);
    if (r.private) p.private += Number(r.n);
  }
  return Object.values(out).sort((a, b) => a.partner.localeCompare(b.partner));
}
const PCOLS = "p.id,p.name,p.type,p.business,p.city,p.email,p.phone,p.listing,p.first_contact,p.stage,p.note,p.coop,p.private";
// who may see a lead: every partner for a shared lead; for a private one, only its own partners (and the owner)
const SEES = "(p.private=0 OR ?=1 OR instr(p.owners, '|' || ? || '|')>0)";
// five lists for a partner: leads someone marked In process, co-op leads (partners want help closing them; answered ones
// first), leads that answered, leads in contact, and leads they closed.
// A lead another partner closed is gone from the lists. No partner's name ever goes out here.
export function partnerProspects(user) {
  const rows = getDb().prepare(`SELECT ${PCOLS}, EXISTS(SELECT 1 FROM prospect_marks m WHERE m.pkey=p.pkey) AS ip,
      EXISTS(SELECT 1 FROM prospect_marks m WHERE m.pkey=p.pkey AND m.user_id=?) AS ipm, x.user_id AS closed_uid, x.at AS closed_at
    FROM partner_prospects p LEFT JOIN prospect_closed x ON x.pkey=p.pkey WHERE (x.user_id IS NULL OR x.user_id=?) AND ${SEES}
    ORDER BY p.stage='declined', p.first_contact DESC, p.id`).all(user.id, user.id, isAdmin(user) ? 1 : 0, cleanEmail(user.email));
  const t = rows.map(({ ip, ipm, closed_uid, closed_at, coop, private: pv, ...r }) => ({ ...r, coop: !!coop, private: !!pv, in_process: !!ip, in_process_mine: !!ipm, closed: closed_uid != null, closed_at: closed_at ?? null }));
  const open = t.filter(r => !r.closed), waiting = open.filter(r => !r.in_process), rest = waiting.filter(r => !r.coop);
  return { in_process: open.filter(r => r.in_process), coop: waiting.filter(r => r.coop).sort((a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage]),
    responded: rest.filter(r => r.stage !== "contact"), contact: rest.filter(r => r.stage === "contact"), closed: t.filter(r => r.closed).sort((a, b) => b.closed_at - a.closed_at) };
}
const findProspect = (user, id) => {
  const p = getDb().prepare(`SELECT pkey, stage FROM partner_prospects p WHERE id=? AND ${SEES}`).get(Number(id), isAdmin(user) ? 1 : 0, cleanEmail(user.email));
  if (!p) throw httpError(404, "That lead isn't in the list any more.");
  return p;
};
// In process is a label only: any number of partners can mark a lead, and every partner can still work it.
// Each partner takes off only their own mark; the owner can clear them all.
export function markProspect(user, id, on) {
  const db = getDb(), p = findProspect(user, id);
  if (on) {
    if (p.stage === "declined") throw httpError(409, "This lead said no, so leave them be.");
    if (db.prepare("SELECT 1 FROM prospect_closed WHERE pkey=?").get(p.pkey)) throw httpError(409, "This lead is already closed.");
    db.prepare("INSERT OR IGNORE INTO prospect_marks(pkey,user_id,name,at) VALUES(?,?,?,?)").run(p.pkey, user.id, pclip(user.name || user.email, 60), Date.now());
  } else if (isAdmin(user) && !db.prepare("SELECT 1 FROM prospect_marks WHERE pkey=? AND user_id=?").get(p.pkey, user.id)) {
    db.prepare("DELETE FROM prospect_marks WHERE pkey=?").run(p.pkey);
  } else db.prepare("DELETE FROM prospect_marks WHERE pkey=? AND user_id=?").run(p.pkey, user.id);
  return partnerProspects(user);
}
// Closed: any partner (or the owner) marks a lead closed, and it leaves every partner's open lists.
// The partner who closed it sees it under Closed and can reopen it; so can the owner.
export function closeProspect(user, id, on) {
  const db = getDb(), p = findProspect(user, id), c = db.prepare("SELECT user_id FROM prospect_closed WHERE pkey=?").get(p.pkey);
  if (on) {
    if (c && c.user_id !== user.id) throw httpError(409, "Another partner already closed this lead.");
    if (!c) db.prepare("INSERT INTO prospect_closed(pkey,user_id,name,at) VALUES(?,?,?,?)").run(p.pkey, user.id, pclip(user.name || user.email, 60), Date.now());
  } else if (c) {
    if (c.user_id !== user.id && !isAdmin(user)) throw httpError(403, "Only the partner who closed this lead can reopen it.");
    db.prepare("DELETE FROM prospect_closed WHERE pkey=?").run(p.pkey);
  }
  return partnerProspects(user);
}
// owner view: everything, with whose lead it was, who has it In process and who closed it
export function allProspects() {
  return { counts: prospectCounts(), leads: getDb().prepare(`SELECT p.id,p.partner,${PCOLS.replace(/p\.id,/, "")},
      (SELECT group_concat(m.name, ', ') FROM prospect_marks m WHERE m.pkey=p.pkey) AS in_process_by, x.name AS closed_by, x.at AS closed_at
    FROM partner_prospects p LEFT JOIN prospect_closed x ON x.pkey=p.pkey ORDER BY p.partner, p.stage, p.first_contact DESC, p.id`).all() };
}
