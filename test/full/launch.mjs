import * as pw from "playwright";
export async function launch({ phone } = {}) {
  const b = process.env.BROWSER || "chrome";
  if (b === "webkit" || b === "firefox") { const browser = await pw[b].launch({ headless: true, ...(b === "firefox" ? { firefoxUserPrefs: { "media.autoplay.default": 0 } } : {}) }); return { browser, ctxOpts: b === "firefox" ? { isMobile: undefined } : {}, info: { b, v: browser.version() } }; }
  const args = ["--autoplay-policy=no-user-gesture-required", "--ignore-gpu-blocklist", ...(process.platform === "linux" ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [])]; const browser = await pw.chromium.launch({ channel: b, headless: process.env.HEADED !== "1", args, ...(process.env.HEADED === "1" ? { ignoreDefaultArgs: ["--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"] } : {}) });
  return { browser, ctxOpts: {}, info: { b, v: browser.version() } };
}
