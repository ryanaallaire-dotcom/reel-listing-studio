// Throwaway browser check for Agency tools > Sell & close, on desktop and phone. Screenshots + report to ui-shots/.
import { spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { chromium } from "playwright";
const DIR = path.dirname(new URL(import.meta.url).pathname), ROOT = path.join(DIR, ".."), OUT = path.join(ROOT, "ui-shots");
fs.mkdirSync(OUT, { recursive: true });
const PORT = 18993;
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_PATH: path.join(os.tmpdir(), "uiclose.db"), CLIP_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "uiclose-")) }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 2500));
const R = []; const check = (name, ok, detail = "") => { const d = typeof detail === "string" ? detail : JSON.stringify(detail); R.push({ name, ok: !!ok, detail: d }); console.log((ok ? "PASS " : "FAIL ") + name + " " + d.slice(0, 400)); };
const errs = [];
const bail = e => { errs.push("crash: " + (e && e.message || e)); fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ crashed: true, results: R, errs }, null, 2)); console.log("CRASH", e); try { srv.kill(); } catch {} process.exit(1); };
process.on("uncaughtException", bail); process.on("unhandledRejection", bail);
const browser = await chromium.launch();
const URL0 = `http://127.0.0.1:${PORT}/studio`;
const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, permissions: ["clipboard-read", "clipboard-write"] });
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });
for (const [ctx, tag] of [[dctx, "desktop"], [pctx, "phone"]]) {
  const p = await ctx.newPage();
  p.on("pageerror", e => errs.push(`${tag} pageerror: ` + e.message));
  p.on("console", m => { if (m.type() === "error" && !/favicon|ERR_|404|401|Failed to load resource/.test(m.text())) errs.push(`${tag} console: ` + m.text()); });
  await p.goto(URL0, { waitUntil: "networkidle" });
  await p.waitForFunction(() => window.__LR && !document.body.classList.contains("booting"), null, { timeout: 30000 }); await p.waitForTimeout(1200);
  await p.evaluate(() => __LR.openTools()); await p.waitForTimeout(500);
  // fill in a name and phone under Your details, so the scripts carry them
  await p.locator('#toolsSeg button[data-v="me"]').click(); await p.waitForTimeout(200);
  await p.locator("#tmName").fill("Pat Partner"); await p.locator("#tmPhone").fill("5550102000"); await p.waitForTimeout(300);
  const tabs = await p.evaluate(() => [...document.querySelectorAll("#toolsSeg button")].map(b => b.textContent));
  check(`${tag}: Sell & close tab sits beside Launch Plan`, tabs.join("|").includes("Sell & close|Launch Plan"), tabs);
  await p.locator('#toolsSeg button[data-v="close"]').click(); await p.waitForTimeout(400);
  const st = await p.evaluate(() => { const box = document.querySelector("#toolsClose"), t = box.textContent;
    const panes = [...document.querySelectorAll("#toolsDlg .tools-pane")].filter(e => !e.hidden).map(e => e.id);
    const groups = [...box.querySelectorAll("#closeBody .tools-group")].map(g => g.textContent);
    const cards = [...box.querySelectorAll("#closeBody .script")].map(c => (c.querySelector(".h b")||{}).textContent||"(pricing)");
    const rows = [...box.querySelectorAll(".close-table tbody tr")].map(r => r.textContent.replace(/\s+/g, " ").slice(0, 40));
    return { panes, groups, n: cards.length, cards, rows, pat: /Pat/.test(t) && /\(555\) 010-2000/.test(t), ask: /Want us to start your Social Pack today\?/.test(t), p2: /\$797/.test(t), p1: /\$497/.test(t), p3: /\$1,297/.test(t), noClaims: !/75%|sold faster/.test(t), steps: box.querySelectorAll(".close-steps li").length }; });
  check(`${tag}: only the Sell & close pane shows`, st.panes.length === 1 && st.panes[0] === "toolsClose", st.panes);
  check(`${tag}: 6-step overview, then prep, the steps, pricing, objections, follow-up and rules`, st.steps === 6 && st.groups.length === 6 && /Before the call/.test(st.groups[0]) && /step by step/.test(st.groups[1]) && /Your prices/.test(st.groups[2]) && /Objections/.test(st.groups[3]) && /Follow-up/.test(st.groups[4]) && /Rules/.test(st.groups[5]), st.groups);
  check(`${tag}: 24 cards (1 prep, 7 steps, pricing, 9 objections, 5 follow-ups... ) and 3 price rows`, st.n === 25 && st.rows.length === 3, { n: st.n, rows: st.rows });
  check(`${tag}: partner's name and phone filled in, prices shown, the ask is there, no sales claims`, st.pat && st.ask && st.p1 && st.p2 && st.p3 && st.noClaims, st);
  // copy one card and the whole script
  const ask = p.locator("#toolsClose .script", { hasText: "Step 6. Ask, then stop talking" });
  await ask.locator("button").click(); await p.waitForTimeout(300);
  const c1 = await p.evaluate(() => navigator.clipboard.readText()).catch(e => "ERR " + e.message);
  const lbl = await ask.locator("button").textContent();
  check(`${tag}: Copy on a step copies its script`, /Want us to start your Social Pack today\?/.test(c1) && /Copied/.test(lbl), c1.slice(0, 80));
  const fu = p.locator("#toolsClose .script", { hasText: "Same day: email after the call" });
  await fu.locator("button").click(); await p.waitForTimeout(300);
  const c2 = await p.evaluate(() => navigator.clipboard.readText()).catch(e => "ERR " + e.message);
  check(`${tag}: Copy on the follow-up email includes its subject and signature`, /^Subject: Your \[address\] video, plan and pricing/.test(c2) && /Pat Partner\n\(555\) 010-2000/.test(c2), c2.slice(0, 120));
  await p.locator("#closeCopyAll").click(); await p.waitForTimeout(300);
  const c3 = await p.evaluate(() => navigator.clipboard.readText()).catch(e => "ERR " + e.message);
  check(`${tag}: Copy the whole call script copies all steps`, /Step 1\. Open/.test(c3) && /Step 6\. Ask/.test(c3) && /After the yes/.test(c3) && !/Day 3/.test(c3), c3.length);
  const rulesBtn = await p.locator("#toolsClose .script", { hasText: "Leads, credit and what never to say" }).locator("button").count();
  check(`${tag}: rule cards have no Copy button`, rulesBtn === 0, rulesBtn);
  // layout
  const lay = await p.evaluate(() => { const d = document.querySelector("#toolsDlg"), tb = document.querySelector("#toolsClose .close-table").getBoundingClientRect(), seg = document.querySelector("#toolsSeg").getBoundingClientRect(), dl = d.querySelector(".dlg-in").getBoundingClientRect();
    return { sideways: document.documentElement.scrollWidth > innerWidth + 1, tableFits: tb.right <= dl.right + 1 && tb.left >= dl.left - 1, segFits: seg.right <= dl.right + 1, dlgW: Math.round(dl.width), tbW: Math.round(tb.width) }; });
  check(`${tag}: nothing runs off the side; table and tabs fit`, !lay.sideways && lay.tableFits && lay.segFits, lay);
  // start here
  const sh = await p.evaluate(() => { const c = document.querySelector("#closeStart"), all = [...document.querySelectorAll("#toolsClose > .news-card, #toolsClose > #closeBody")].map(e => e.id || e.className), r = c.getBoundingClientRect(), dl = document.querySelector("#toolsDlg .dlg-in").getBoundingClientRect();
    return { order: all, title: c.querySelector("h3").textContent, picks: [...c.querySelectorAll(".pick li")].map(l => l.textContent.slice(0, 60)), steps: c.querySelectorAll(".step").length, plan: !!c.querySelector(".script pre") && /My 10 agents/.test(c.querySelector(".script pre").textContent), fits: r.right <= dl.right + 1 && r.left >= dl.left - 1 }; });
  check(`${tag}: Start here comes first: lead with the Social Pack at $797, what to hold back, 3 steps, a fill-in plan`, sh.order[0] === "closeStart" && sh.order[1] === "closeReplays" && /^Start here/.test(sh.title) && /Social Pack \(\$797\)/.test(sh.picks[0]) && /Hold for now/.test(sh.picks[3]) && sh.steps === 3 && sh.plan && sh.fits, sh);
  { const btn = p.locator("#closeStart .script button"); await btn.click(); await p.waitForTimeout(150); const c = await p.evaluate(() => navigator.clipboard.readText()); check(`${tag}: Copy on My plan copies the fill-in plan with their price`, /^My plan/.test(c) && /Social Pack, \$797/.test(c) && /My goal: 3 agents/.test(c), c.slice(0, 80)); }
  for (const [sel, nm] of [["#closeStart h3", "00b"], ["#closeStart .step", "00c"], ["#closeStart .script", "00d"]]) { await p.evaluate(q => document.querySelector(q).scrollIntoView({ block: "start" }), sel); await p.waitForTimeout(250); await p.screenshot({ path: path.join(OUT, `${nm}-${tag}-start-view.png`) }); }
  await p.locator("#closeStart").screenshot({ path: path.join(OUT, `00a-${tag}-start-here.png`) }).catch(e => errs.push("start shot " + e.message));
  // training replays
  const rp = await p.evaluate(() => { const c = document.querySelector("#closeReplays"), f = document.querySelector("#replayFrame1"), r = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), dl = document.querySelector("#toolsDlg .dlg-in").getBoundingClientRect(), links = [...c.querySelectorAll("a")].map(a => ({ h: a.href, t: a.target, rel: a.rel, txt: a.textContent.trim() }));
    return { shown: r.height > 0 && getComputedStyle(c).display !== "none", src: f.src, fw: Math.round(fr.width), fh: Math.round(fr.height), fits: fr.right <= dl.right + 1 && fr.left >= dl.left - 1, before: !!(c.compareDocumentPosition(document.querySelector("#closeBody")) & Node.DOCUMENT_POSITION_FOLLOWING), links }; });
  check(`${tag}: Training replays card shows above the scripts, with the Drive recording loaded in a 16:9 player that fits`, rp.shown && rp.before && rp.src === "https://drive.google.com/file/d/1GL6cE5MZAwTtpAbq81GcW8fTEEIpNUc0/preview" && rp.fits && Math.abs(rp.fw / rp.fh - 16 / 9) < 0.05, rp);
  check(`${tag}: 5 replay links, all direct, open in a new tab`, rp.links.length === 5 && rp.links.every(l => l.t === "_blank" && /noopener/.test(l.rel) && !/google\.com\/url/.test(l.h)) && rp.links.filter(l => /attendee\.gotowebinar\.com\/recording\/\d+$/.test(l.h)).length === 4, rp.links);
  await p.locator("#closeReplays").scrollIntoViewIfNeeded(); await p.waitForTimeout(4000);
  await p.locator("#closeReplays").screenshot({ path: path.join(OUT, `00-${tag}-replays.png`) }).catch(e => errs.push("replays shot " + e.message));
  await p.locator("#toolsClose").screenshot({ path: path.join(OUT, `01-${tag}-sell-and-close-full.png`) }).catch(e => errs.push("full shot " + e.message));
  await p.locator("#toolsClose .close-intro").scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(OUT, `02-${tag}-sell-and-close-top.png`) });
  await p.locator("#toolsClose .close-table").scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(OUT, `03-${tag}-pricing.png`) });
  // Launch Plan card opens it
  await p.locator('#toolsSeg button[data-v="plan"]').click(); await p.waitForTimeout(300);
  await p.locator("#newsCloseCard").screenshot({ path: path.join(OUT, `04-${tag}-launch-plan-card.png`) }).catch(e => errs.push("card shot " + e.message));
  await p.locator("#newsClose").click(); await p.waitForTimeout(700);
  const op = await p.evaluate(() => ({ close: !document.querySelector("#toolsClose").hidden, plan: !document.querySelector("#toolsPlan").hidden, pressed: document.querySelector('#toolsSeg button[data-v="close"]').getAttribute("aria-pressed") }));
  check(`${tag}: Launch Plan's button opens Sell & close`, op.close && !op.plan && op.pressed === "true", op);
  // other tabs still work
  await p.locator('#toolsSeg button[data-v="scripts"]').click(); await p.waitForTimeout(300);
  const sc = await p.evaluate(() => ({ scripts: !document.querySelector("#toolsScripts").hidden && document.querySelectorAll("#toolsScripts .script").length > 10, close: document.querySelector("#toolsClose").hidden, copy: document.querySelectorAll("#toolsScripts .script button").length }));
  check(`${tag}: Scripts tab still shows its scripts with Copy buttons`, sc.scripts && sc.close && sc.copy > 10, sc);
  await p.close();
}
check("No page errors", errs.length === 0, errs);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ passed: R.filter(r => r.ok).length, total: R.length, results: R, errs }, null, 2));
console.log(`${R.filter(r => r.ok).length}/${R.length} passed`);
await browser.close(); srv.kill();
process.exit(R.every(r => r.ok) ? 0 : 1);
