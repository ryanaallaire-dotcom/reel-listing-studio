// Lead alerts by email through Resend (resend.com). Off until RESEND_API_KEY is set in Render.
//   RESEND_API_KEY   the key from Resend (starts with re_)
//   LEAD_ALERT_FROM  sender on your verified domain, e.g. "Reel Listing Studio <leads@reellistingstudio.com>"
//   LEAD_ALERT_TO    who always gets every lead (comma-separated). Defaults to the owner emails (ADMIN_EMAILS).
const BASE = process.env.RESEND_BASE || "https://api.resend.com";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const list = s => String(s || "").split(/[\s,]+/).map(x => x.trim()).filter(x => /@/.test(x));
export const emailEnabled = () => !!process.env.RESEND_API_KEY;

async function send({ to, subject, html, text, replyTo, attachments }) {
  const r = await fetch(`${BASE}/emails`, {
    method: "POST",
    headers: { authorization: `Bearer ${String(process.env.RESEND_API_KEY).trim()}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.LEAD_ALERT_FROM || "Reel Listing Studio <onboarding@resend.dev>", to, subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}), ...(attachments ? { attachments } : {}) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

// a partner's alerts go to the email on their page and to their sign-in email (once if they're the same); never to an owner twice
const partnerTo = (p, owners) => [...new Set([p?.email, p?.loginEmail].filter(Boolean).map(e => String(e).toLowerCase()))].filter(e => !owners.some(o => o.toLowerCase() === e));
// One email to the owner(s), one to the partner who referred the agent (if any). Never blocks or breaks the form.
export function leadAlert(lead, partner) {
  if (!emailEnabled()) return;
  const rbs = lead.brand === "rbs", photos = Array.isArray(lead.photos) ? lead.photos : [];
  const what = lead.demo ? `free ${rbs ? "Reel Business Studio" : "listing video"} demo request` : rbs ? "business video request" : "listing video request";
  const rows = [["Name", lead.name], ["Phone", lead.phone], ["Email", lead.email], [rbs ? "Business / post" : "Listing", lead.listing], ["Photos sent", photos.length ? String(photos.length) : ""], ["Package", lead.package], ["Offer claimed", lead.offer], ["Coupon code", lead.offer ? "" : lead.coupon], ["Notes", lead.notes],
    ["Referred by", partner ? partner.name || partner.email : "Direct (no partner link)"], ["Source", partner ? lead.source : ""],
    ["Who works the deal", partner && lead.works ? (lead.works === "team" ? "Our team" : partner.name || "The partner") : ""], ["Ad campaign", [lead.utm_source, lead.utm_campaign].filter(Boolean).join(" / ")]].filter(r => r[1]);
  const pics = photos.length ? `<p style="margin:14px 0 6px"><b>Photos for the demo</b> (tap to open full size)</p><p>${photos.map((u, i) => `<a href="${esc(u)}"><img src="${esc(u)}" alt="Photo ${i + 1}" width="140" style="width:140px;height:auto;border-radius:6px;margin:0 6px 6px 0;vertical-align:top"></a>`).join("")}</p>` : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5"><h2 style="margin:0 0 12px">New ${esc(what)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>${pics}
<p style="color:#666">Reply to this email to answer them directly. Reach out within one business day, as the page promises.</p></div>`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n") + (photos.length ? `\n\nPhotos for the demo:\n${photos.join("\n")}` : "");
  const subject = `New ${what}: ${lead.name}${lead.package && !lead.demo ? ` (${lead.package})` : ""}`;
  const replyTo = lead.email || undefined;
  const owners = list(process.env.LEAD_ALERT_TO || process.env.ADMIN_EMAILS);
  const jobs = [];
  if (owners.length) jobs.push(send({ to: owners, subject, html, text, replyTo }));
  const pTo = partnerTo(partner, owners);
  if (pTo.length) jobs.push(send({ to: pTo, subject: lead.demo ? `Your referral just claimed a free demo: ${lead.name}` : `Your referral just requested a video: ${lead.name}`, html, text, replyTo }));
  Promise.allSettled(jobs).then(rs => rs.forEach(r => r.status === "rejected" && console.error("lead alert email failed:", r.reason?.message)));
}

export async function sendPasswordLink(to, link) {
  if (!emailEnabled()) return;
  await send({ to: [to], subject: "Reset your Reel Listing Studio password",
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5"><p>Someone asked to reset the password for this Reel Listing Studio account.</p><p><a href="${esc(link)}" style="display:inline-block;background:#C97A0E;color:#13161B;padding:12px 20px;border-radius:999px;font-weight:bold;text-decoration:none">Choose a new password</a></p><p style="color:#666">The link works once and expires in 1 hour. If you didn't ask for this, ignore this email.</p></div>`,
    text: `Reset your Reel Listing Studio password (link works once, expires in 1 hour):\n${link}\n\nIf you didn't ask for this, ignore this email.` });
}

// Partner welcome email: a personal note with their password link, sign-in address, personal link and the Launch Plan PDF.
export function welcomeEmail({ name, setupLink, site, code, videos }) {
  const first = String(name || "").trim().split(/\s+/)[0] || "there";
  const link = code ? `${site}/${code}` : `${site}/agents`;
  const subject = `Welcome to Reel Listing Studio, ${first}: your partner account is ready`;
  const text = `Hi ${first},

Welcome aboard. I'm really glad you're partnering with us on Reel Listing Studio. Here's everything you need to get going:

1) Set your password (this link works once and expires in 14 days):
${setupLink}

2) Sign in anytime at:
${site}/studio

3) Your personal link to share with agents:
${link}
Anyone who requests a video or signs up through it is credited to you for 90 days. You can change it to a custom link in Agency tools > My link & leads.

Your account includes ${videos} videos so you can make demos and sample videos for the agents you're talking to.

I've attached your Partner Launch Plan: a 14-day, step-by-step guide to setting up, making your first video, and sharing your link with the scripts and videos in Agency tools. You'll always find it in Agency tools > Launch Plan too.

Any questions at all, call or text me at (715) 222-6776.

Let's go win some listings,
Ryan Allaire
Reel Listing Studio`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#13161B;max-width:600px">${esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#C97A0E;font-weight:bold">$1</a>').replace(/\n/g, "<br>")}</div>`;
  return { subject, text, html };
}
export async function sendWelcome(to, mail, pdf) {
  if (!emailEnabled()) throw new Error("Email isn't set up yet.");
  await send({ to: [to], subject: mail.subject, text: mail.text, html: mail.html, replyTo: list(process.env.LEAD_ALERT_TO || process.env.ADMIN_EMAILS)[0],
    attachments: pdf ? [{ filename: "Reel-Listing-Studio-Partner-Launch-Plan.pdf", content: pdf.toString("base64") }] : undefined });
}

// A partner asked for a VIP Reload: tell the owner(s)
export function vipAlert({ name, email, phone, videos, left, note }) {
  if (!emailEnabled()) return;
  const owners = list(process.env.LEAD_ALERT_TO || process.env.ADMIN_EMAILS); if (!owners.length) return;
  const text = `${name} asked for a VIP Reload of ${videos} videos.\nVideos left: ${left}\nEmail: ${email}${phone ? `\nPhone: ${phone}` : ""}${note ? `\nNote: ${note}` : ""}\n\nSend their invoice, then add the videos in Owner tools > Add partners (Videos each = ${videos}).`;
  send({ to: owners, subject: `VIP Reload request: ${name} (${videos} videos)`, text, html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${esc(text).replace(/\n/g, "<br>")}</div>`, replyTo: email })
    .catch(e => console.error("VIP reload email failed:", e.message));
}

// Client orders: tell the owner(s), and the sales agent on their own orders, when a client sends photos,
// asks for changes or approves. Never blocks or breaks the client's page.
export function orderAlert(kind, o) {
  if (!emailEnabled() || !o) return;
  const what = { submitted: "sent their photos", changes: "asked for changes", approved: "approved their video" }[kind] || kind;
  const rows = [["Client", o.client], ["Business", o.business], ["Package", o.package], ["Photos", kind === "submitted" ? String(o.photos) : ""], ["Listing or source link", kind === "submitted" ? o.listing : ""],
    ["Changes asked for", kind === "changes" ? o.note : ""], ["Sales agent", o.partner ? o.partner.name || o.partner.email : "Direct (owner)"], ["Made by", o.maker === "partner" ? "The sales agent" : "Our team"]].filter(r => r[1]);
  const subject = `${o.brandName} order ${o.id}: ${o.client} ${what}`;
  const text = `${o.client} ${what}.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen Agency tools > Clients in the Studio to see the order${kind === "submitted" ? ", download the photos and start production" : ""}.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5"><h2 style="margin:0 0 12px">${esc(o.client)} ${esc(what)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>
<p style="color:#666">Open Agency tools &gt; Clients in the Studio to see the order.</p></div>`;
  const owners = list(process.env.LEAD_ALERT_TO || process.env.ADMIN_EMAILS), jobs = [];
  if (owners.length) jobs.push(send({ to: owners, subject, html, text, replyTo: o.clientEmail || undefined }));
  const pTo = partnerTo(o.partner, owners);
  if (pTo.length) jobs.push(send({ to: pTo, subject, html, text, replyTo: o.clientEmail || undefined }));
  Promise.allSettled(jobs).then(rs => rs.forEach(r => r.status === "rejected" && console.error("order alert email failed:", r.reason?.message)));
}
// the finished video is ready: one email to the client with their own order link (where they watch, approve or ask for changes)
export function videoReadyEmail(o, link) {
  if (!emailEnabled() || !o || !o.clientEmail) return;
  const first = String(o.client || "").split(/\s+/)[0] || "there", by = o.rep?.name ? `${o.rep.name}, ${o.brandName}` : o.brandName;
  const text = `Hi ${first},\n\nYour ${o.brandName} video is ready. Watch it here, then approve it or tell us what you'd like changed:\n${link}\n\nPlease review it before you post it: AI motion can add or change small details. You have 7 days to ask for changes.\n\n${by}`;
  send({ to: [o.clientEmail], subject: `Your ${o.brandName} video is ready`, text, replyTo: o.rep?.email || undefined,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;max-width:560px">${esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="font-weight:bold">$1</a>').replace(/\n/g, "<br>")}</div>` })
    .catch(e => console.error("video ready email failed:", e.message));
}
