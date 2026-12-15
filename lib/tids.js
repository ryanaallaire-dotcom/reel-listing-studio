// Tracking IDs (TIDs) on partner links: /<code>?tid=fb, /business/r/<code>?tid=muse.
// A partner sends traffic from different places with the same link and a different tid, and each lead is tagged
// with where it came from and who works the deal. One place to change the sources, who works them and the payout.
// Ryan, Dec 15 2026: "personal referral / want us to work the deal with them" - "FB ad / muse lead - we work deal for them 100%".
// Pay plan (Ryan, Nov 25): the partner earns 50% when our team sells, closes and fulfills, 80% when the partner does.
export const TIDS = [
  { key: "me", label: "Personal referral", works: "partner", pay: 80, hint: "People you know. You work the deal." },
  { key: "team", label: "Personal referral, our team works it", works: "team", pay: 50, hint: "People you know. Our team works the deal with you." },
  { key: "fb", label: "Facebook ad", works: "team", pay: 50, hint: "Leads from a Facebook ad. Our team works the deal for you, 100%." },
  { key: "muse", label: "Muse lead", works: "team", pay: 50, hint: "Leads from Muse. Our team works the deal for you, 100%." },
];
export const WORKS_LABEL = { partner: "You work this deal", team: "Our team works this deal" };
// a tid is short, lower case letters, numbers and dashes; anything else is dropped
export const cleanTid = t => String(t ?? "").toLowerCase().trim().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+|-+$/g, "").slice(0, 30);
// what a tid means: a standard source, or the partner's own tag (they work those, like a personal referral)
export function tidInfo(t) {
  const key = cleanTid(t);
  if (!key) return null;
  const std = TIDS.find(s => s.key === key);
  if (std) return { tid: key, label: std.label, works: std.works, pay: std.pay, own: false };
  return { tid: key, label: `Own tag: ${key}`, works: "partner", pay: 80, own: true };
}
// for the Studio: the picker's choices (no internal fields beyond what the partner sees)
export const tidsPublic = () => TIDS.map(({ key, label, works, pay, hint }) => ({ key, label, works, pay, hint }));
