// Throwaway browser check for Alan's RLS notes: right panel scroll, photo count in step 1, last visit's photos,
// title page (logo, status, agent under the link), done text. Screenshots + report to ui-shots/.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18991;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uialan.db") }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const R = []; const check = (name, ok, detail = "") => { R.push({ name, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) }); console.log((ok ? "PASS " : "FAIL ") + name + " " + (typeof detail === "string" ? detail : JSON.stringify(detail))); };
const errs = [];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/favicon|ERR_|404|Failed to load resource/.test(m.text())) errs.push("console: " + m.text()); });
const URL0 = `http://127.0.0.1:${PORT}/studio`;
const ready = async () => { await page.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await page.waitForTimeout(1500); };
await page.goto(URL0, { waitUntil: "networkidle" }); await ready();
const fx = n => path.join(DIR, "fixtures", `photo${n}.jpg`);
const shot = async (name, opts = {}) => page.screenshot({ path: path.join(OUT, name), ...opts });

// 1. right panel scrolls on its own while the page is at the top
await page.evaluate(() => window.scrollTo(0, 0));
const st0 = await page.evaluate(() => { const a = document.querySelector(".stage"); return { sh: a.scrollHeight, ch: a.clientHeight, pos: getComputedStyle(a).position, ov: getComputedStyle(a).overflowY }; });
await page.mouse.move(1150, 500); await page.mouse.wheel(0, 900); await page.waitForTimeout(600);
const st1 = await page.evaluate(() => ({ top: document.querySelector(".stage").scrollTop, winY: window.scrollY, renderVisible: (() => { const r = document.querySelector("#render").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })() }));
check("Right panel: taller than the screen, so it has its own scroll", st0.sh > st0.ch && st0.ov === "auto", st0);
check("Right panel: the wheel scrolls it while the left side stays at the top", st1.top > 100 && st1.winY === 0, st1);
await shot("01-desktop-right-panel-scrolled.png");
await page.evaluate(() => { document.querySelector(".stage").scrollTop = 0; });

// 2. photo count sits in step 1, under the drop area
const cnt = await page.evaluate(() => { const row = document.querySelector("#countRow"), drop = document.querySelector("#autoDrop"), two = [...document.querySelectorAll("h3.wz")].find(h => /Choose your video/.test(h.textContent));
  return { afterDrop: !!(drop.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING), beforeStep2: !!(row.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING), gap: Math.round(row.getBoundingClientRect().top - drop.getBoundingClientRect().bottom), opts: [...document.querySelectorAll("#count option")].map(o => o.value) }; });
check("Photo count: in step 1 right under the photos, before step 2, up to 40", cnt.afterDrop && cnt.beforeStep2 && cnt.gap < 260 && cnt.opts.includes("40"), cnt);

// 3. build "Atlanta" from 3 photos with its link, so the session saves it
await page.evaluate(() => { document.querySelector("#rightsOk").checked = true; const S = __LR.S; S.o.autoRender = false; S.o.clips = 0;
  const u = document.querySelector("#url"); u.value = "https://www.zillow.com/homedetails/123-Peachtree-Atlanta/1"; u.dispatchEvent(new Event("input", { bubbles: true }));
  S.sampleDetails = false; S.d.address = "123 Peachtree St"; S.d.agent = "Alan Goldberg"; S.d.phone = "(404) 555-0100"; __LR.fillFields(); document.querySelector("[data-k=agent]").dispatchEvent(new Event("input", { bubbles: true })); });
await page.setInputFiles("#autoFile", [fx(1), fx(2), fx(3)]);
await page.waitForFunction(() => __LR.PENDING.length === 3, null, { timeout: 10000 });
await page.screenshot({ path: path.join(OUT, "02-step1-queued-with-count.png"), clip: await page.evaluate(() => { const r = document.querySelector("#autoDrop").getBoundingClientRect(), r2 = document.querySelector("#countRow").getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 20 + scrollY), width: 900, height: Math.min(900, r2.bottom - r.top + 60) }; }) }).catch(e => errs.push("shot02 " + e.message));
await page.click("#go");
await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length === 3 && !document.querySelector("#go").disabled, null, { timeout: 60000 });
await page.waitForTimeout(2500);   // session save
const firstIds = await page.evaluate(() => __LR.S.photos.map(p => p.origBlob ? p.origBlob.size : 0));

// 3b. Alan's case: a session saved by the old Studio (no listing recorded, or the new link recorded), new link already in the box
{
  await page.evaluate(async () => { const L = __LR, s = await L.IDB.get(L.SESS_KEY); delete s.src; s.url = "zillow.com/homedetails/999-thomas/9"; await L.IDB.set(L.SESS_KEY, s);
    const d = JSON.parse(localStorage.getItem(L.DRAFT_KEY)); d.d.url = "https://www.zillow.com/homedetails/999-Thomas/9"; localStorage.setItem(L.DRAFT_KEY, JSON.stringify(d)); });
  await page.reload({ waitUntil: "networkidle" }); await ready();
  await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length === 3, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { const u = document.querySelector("#url"); if (!u.value) { u.value = "https://www.zillow.com/homedetails/999-Thomas/9"; u.dispatchEvent(new Event("input", { bubbles: true })); } document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; __LR.S.o.clips = 0; });
  await page.click("#go"); await page.waitForTimeout(800);
  const a = await page.evaluate(() => ({ ask: !document.querySelector("#srcAsk").hidden, text: document.querySelector("#srcText").textContent, url: document.querySelector("#url").value, own: __LR.S.photos.filter(p => !p.sample).length }));
  check("Old-format session + new link: asks before reusing the old photos", a.ask && a.own === 3, a);
  await page.locator("#srcAsk").scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot("03b-old-session-asks.png");
  // put the test back on its original link for the steps below
  await page.evaluate(() => { const u = document.querySelector("#url"); u.value = "https://www.zillow.com/homedetails/123-Peachtree-Atlanta/1"; u.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.click("#srcKeep"); await page.waitForFunction(() => !document.querySelector("#go").disabled, null, { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(2500);
}
// 4. reload: last visit's photos come back with the notice
await page.reload({ waitUntil: "networkidle" }); await ready();
await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length === 3, null, { timeout: 30000 }).catch(() => {});
const rest = await page.evaluate(() => ({ n: __LR.S.photos.filter(p => !p.sample).length, note: !document.querySelector("#lastNote").hidden, text: document.querySelector("#lastText").textContent, src: __LR.S.srcUrl }));
check("Last visit: old photos restored and the notice says so", rest.n === 3 && rest.note && /3 photos/.test(rest.text) && /Peachtree/.test(rest.text) && /peachtree/.test(rest.src), rest);
await page.screenshot({ path: path.join(OUT, "03-last-visit-notice.png"), clip: await page.evaluate(() => { const r = document.querySelector("#lastNote").getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 80 + scrollY), width: 900, height: 260 }; }) }).catch(e => errs.push("shot03 " + e.message));

// 5. new listing link + Make my video: asks instead of reusing the old photos
await page.evaluate(() => { const u = document.querySelector("#url"); u.value = "https://www.zillow.com/homedetails/456-Lake-Thomas/2"; u.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#rightsOk").checked = true; __LR.S.o.autoRender = false; __LR.S.o.clips = 0; });
await page.click("#go"); await page.waitForTimeout(800);
const ask = await page.evaluate(() => ({ ask: !document.querySelector("#srcAsk").hidden, text: document.querySelector("#srcText").textContent, newBtn: document.querySelector("#srcNew").textContent, pipe: !document.querySelector("#pipe").hidden && !!document.querySelector("#pipe li.on, #pipe li.done") }));
check("New link with old photos loaded: asks which to use, builds nothing", ask.ask && !ask.pipe, ask);
await page.locator("#srcAsk").scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, "04-which-photos-question.png") }).catch(e => errs.push("shot04 " + e.message));

// 6. Start a new listing: old photos gone, agent kept, house details cleared
await page.evaluate(() => __LR.startNewListing(false)); await page.waitForTimeout(800);
const nl = await page.evaluate(() => ({ own: __LR.S.photos.filter(p => !p.sample).length, sample: __LR.S.photos.filter(p => p.sample).length, agent: __LR.S.d.agent, phone: __LR.S.d.phone, addr: __LR.S.d.address, url: document.querySelector("#url").value, note: !document.querySelector("#lastNote").hidden }));
check("Start a new listing: old photos cleared, agent kept, address cleared", nl.own === 0 && nl.sample > 0 && nl.agent === "Alan Goldberg" && nl.phone && !nl.addr && !nl.url && !nl.note, nl);
// new photos for Thomas build only Thomas's photos
await page.evaluate(() => { const u = document.querySelector("#url"); u.value = "https://www.zillow.com/homedetails/456-Lake-Thomas/2"; u.dispatchEvent(new Event("input", { bubbles: true })); });
await page.setInputFiles("#autoFile", [fx(5), fx(6), fx(7), fx(8)]);
await page.waitForFunction(() => __LR.PENDING.length === 4, null, { timeout: 10000 });
await page.click("#go");
await page.waitForFunction(() => __LR.S.photos.filter(p => !p.sample).length === 4 && !document.querySelector("#go").disabled, null, { timeout: 60000 }).catch(() => {});
const th = await page.evaluate(() => ({ n: __LR.S.photos.filter(p => !p.sample).length, sizes: __LR.S.photos.map(p => p.origBlob ? p.origBlob.size : 0), src: __LR.S.srcUrl }));
check("Thomas build: only the 4 new photos, none of the old 3", th.n === 4 && !th.sizes.some(s => firstIds.includes(s)), th);
// the same link again doesn't ask
await page.click("#go"); await page.waitForTimeout(800);
check("Same link again: no question", await page.evaluate(() => document.querySelector("#srcAsk").hidden));
await page.waitForFunction(() => !document.querySelector("#go").disabled, null, { timeout: 60000 }).catch(() => {});

// 7. title page: logo, Just Sold, address, link, headshot + agent centred under the link
await page.setInputFiles("#logoFile", path.join(DIR, "fixtures", "logo.png"));
await page.setInputFiles("#headFile", fx(4));
await page.waitForFunction(() => __LR.S.logo && __LR.S.head, null, { timeout: 10000 }).catch(() => {});
await page.evaluate(() => { const S = __LR.S; Object.assign(S.d, { status: "Just Sold", address: "456 Lake Shore Dr", city: "Alpharetta, GA", price: "$925,000", agent: "Thomas Upton", phone: "(678) 555-0142", brokerage: "Compass", web: "tinyurl.com/456-lake-shore" }); S.o.tpl = "walk"; S.o.brand = "branded"; S.o.brandEvery = true; __LR.fillFields(); });
const frames = async (fmt, tpl, tag) => {
  const info = await page.evaluate(([fmt, tpl]) => { const L = __LR, S = L.S; S.o.fmt = fmt; S.o.tpl = tpl; L.build(); const seg = L.SEGS[0], out = L.SEGS.at(-1); return { intro: seg.dur, outroAt: out.start, outro: out.dur, total: L.TOTAL }; }, [fmt, tpl]);
  for (const t of [0.55, 0.85, 1.3, Math.min(info.intro - 0.8, 3.2)]) {
    const url = await page.evaluate(t => { __LR.renderFrame(t, 1 / 120); return document.querySelector("#cv").toDataURL("image/jpeg", .85); }, t);
    fs.writeFileSync(path.join(OUT, `${tag}-title-${t.toFixed(2)}s.jpg`), Buffer.from(url.split(",")[1], "base64"));
  }
  const url = await page.evaluate(t => { __LR.renderFrame(t, 1 / 120); return document.querySelector("#cv").toDataURL("image/jpeg", .85); }, info.outroAt + info.outro * .7);
  fs.writeFileSync(path.join(OUT, `${tag}-endcard.jpg`), Buffer.from(url.split(",")[1], "base64"));
  const shotT = info.intro + 1.5; const u2 = await page.evaluate(t => { __LR.renderFrame(t, 1 / 120); return document.querySelector("#cv").toDataURL("image/jpeg", .85); }, shotT);
  fs.writeFileSync(path.join(OUT, `${tag}-shot2.jpg`), Buffer.from(u2.split(",")[1], "base64"));
  return info;
};
const iv = await frames("9:16", "walk", "05-walk-916");
check("Title page: longer opening when it carries the agent", iv.intro >= 4.5, iv);
await frames("16:9", "walk", "06-walk-169");
await frames("9:16", "luxe", "07-estate-916");
await frames("9:16", "bold", "08-momentum-916");
await frames("9:16", "stay", "09-getaway-916");
// MLS: no logo, no agent on the title
const mls = await page.evaluate(() => { const S = __LR.S; S.o.brand = "mls"; S.o.fmt = "16:9"; S.o.tpl = "walk"; __LR.build(); __LR.renderFrame(3, 1 / 120); return { agent: __LR.titleAgent(), url: document.querySelector("#cv").toDataURL("image/jpeg", .85) }; });
fs.writeFileSync(path.join(OUT, "10-mls-title.jpg"), Buffer.from(mls.url.split(",")[1], "base64"));
check("MLS title: no agent block", mls.agent === false);
await page.evaluate(() => { const S = __LR.S; S.o.brand = "branded"; S.o.fmt = "9:16"; __LR.build(); });

// 8. done text says which video was made
const dt = await page.evaluate(() => { const S = __LR.S, out = {}; for (const [t, f, b] of [["social", "9:16", "branded"], ["youtube", "16:9", "branded"], ["mls", "16:9", "mls"], ["all", "9:16", "branded"]]) { S.o.target = t; S.o.fmt = f; S.o.brand = b; out[t] = [__LR.doneText(), __LR.readyText()]; } S.o.target = "social"; S.o.fmt = "9:16"; S.o.brand = "branded"; return out; });
check("Done text: social says social only", /9:16/.test(dt.social[0]) && !/MLS|YouTube/.test(dt.social[0]) && !/MLS|YouTube/.test(dt.social[1]), dt);
check("Done text: all three says all three", /3 videos/.test(dt.all[1]), dt.all);

// 8b. logo and contact on every shot: off by default, old saved "on" moves to off once, a new tick is kept
{
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p2 = await ctx2.newPage();
  p2.on("pageerror", e => errs.push("p2 pageerror: " + e.message));
  await p2.goto(URL0, { waitUntil: "networkidle" }); await p2.waitForTimeout(2500);
  const fresh = await p2.evaluate(() => ({ o: __LR.S.o.brandEvery, box: document.querySelector("#brandEvery").checked }));
  check("Every-shot branding: off for a new visitor", fresh.o === false && fresh.box === false, fresh);
  await p2.evaluate(() => { const k = __LR.DRAFT_KEY, d = JSON.parse(localStorage.getItem(k) || "null") || { d: { ...__LR.S.d }, o: { ...__LR.S.o }, sample: true }; d.o.brandEvery = true; delete d.o.v11; localStorage.setItem(k, JSON.stringify(d)); });
  await p2.reload({ waitUntil: "networkidle" }); await p2.waitForTimeout(2500);
  const old = await p2.evaluate(() => ({ o: __LR.S.o.brandEvery, box: document.querySelector("#brandEvery").checked }));
  check("Every-shot branding: someone's old saved 'on' becomes off once", old.o === false && old.box === false, old);
  await p2.evaluate(() => { const b = document.querySelector("#brandEvery"); b.checked = true; b.dispatchEvent(new Event("change", { bubbles: true })); });
  await p2.reload({ waitUntil: "networkidle" }); await p2.waitForTimeout(2500);
  const kept = await p2.evaluate(() => ({ o: __LR.S.o.brandEvery, box: document.querySelector("#brandEvery").checked }));
  check("Every-shot branding: ticking the box after the change is kept", kept.o === true && kept.box === true, kept);
  await ctx2.close();
}
// photo frames with it off: nothing on the shot, branding still on the opening and the end card
for (const tpl of ["walk", "luxe"]) {
  const info = await page.evaluate(tpl => { const S = __LR.S; S.o.brandEvery = false; S.o.brand = "branded"; S.o.fmt = "9:16"; S.o.tpl = tpl; __LR.build(); const seg = __LR.SEGS[0], out = __LR.SEGS.at(-1); return { intro: seg.dur, outroAt: out.start, outro: out.dur }; }, tpl);
  for (const [t, nm] of [[info.intro + 1.5, "shot"], [info.intro - 1, "title"], [info.outroAt + info.outro * .7, "endcard"]]) {
    const u = await page.evaluate(t => { __LR.renderFrame(t, 1 / 120); return document.querySelector("#cv").toDataURL("image/jpeg", .85); }, t);
    fs.writeFileSync(path.join(OUT, `13-off-${tpl}-${nm}.jpg`), Buffer.from(u.split(",")[1], "base64"));
  }
}
// 9. phone layout: the panel is back in the page flow
const ph = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
ph.on("pageerror", e => errs.push("phone pageerror: " + e.message));
await ph.goto(URL0, { waitUntil: "networkidle" }); await ph.waitForTimeout(2500);
const pst = await ph.evaluate(() => { const a = document.querySelector(".stage"); return { pos: getComputedStyle(a).position, ov: getComputedStyle(a).overflowY, sideways: document.documentElement.scrollWidth > innerWidth + 1 }; });
check("Phone: right panel not sticky, no sideways scroll", pst.pos === "static" && !pst.sideways, pst);
await ph.screenshot({ path: path.join(OUT, "11-phone-top.png") });
await ph.evaluate(() => document.querySelector("#countRow").scrollIntoView({ block: "center" })); await ph.waitForTimeout(400);
await ph.screenshot({ path: path.join(OUT, "12-phone-step1-count.png") });

check("No page errors", errs.length === 0, errs);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R, errs }, null, 2));
console.log(`${R.filter(r => r.ok).length}/${R.length} passed`);
await browser.close(); srv.kill();
