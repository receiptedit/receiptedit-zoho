/* Makes the Marketplace banner tiles (740x340 and 310x142) from the ReceiptEdit icon with Playwright's bundled Chromium.
   node scripts/make-images.js   (PLAYWRIGHT_PATH points at a playwright package if it is not installed here) */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const OUT = path.join(__dirname, "..", "listing");
const icon = "data:image/png;base64," + fs.readFileSync(path.join(OUT, "icon-180.png")).toString("base64");

function html(w, h, big) {
  const s = w / 740;
  return `<!DOCTYPE html><html><head><style>
  html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
  body{background:linear-gradient(135deg,#1570ef 0%,#0b4fb3 100%);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#fff;display:flex;align-items:center;gap:${28 * s}px;padding:0 ${48 * s}px;box-sizing:border-box}
  img{width:${120 * s}px;height:${120 * s}px;border-radius:${24 * s}px;box-shadow:0 ${8 * s}px ${24 * s}px rgba(0,0,0,.25)}
  h1{font-size:${52 * s}px;margin:0 0 ${8 * s}px;font-weight:800;letter-spacing:-.01em}
  p{font-size:${22 * s}px;margin:0;opacity:.95;line-height:1.3}
  .tag{display:inline-block;margin-top:${14 * s}px;font-size:${16 * s}px;background:rgba(255,255,255,.18);border-radius:${20 * s}px;padding:${5 * s}px ${12 * s}px}
  </style></head><body><img src="${icon}" alt=""><div><h1>ReceiptEdit</h1><p>Invoices, quotes and receipts<br>from Zoho CRM records</p>${big ? '<span class="tag">US sales tax by ZIP code</span>' : ""}</div></body></html>`;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [w, h, name, big] of [[740, 340, "banner-740x340.png", true], [310, 142, "banner-310x142.png", false]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.setContent(html(w, h, big));
      await page.screenshot({ path: path.join(OUT, name) });
      await page.close();
      console.log("wrote listing/" + name);
    }
  } finally {
    await browser.close();
  }
})();
