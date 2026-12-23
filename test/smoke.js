/*
 * Browser smoke test: loads crm-widget/app/widget.html in Playwright's bundled Chromium (headless, temporary profile),
 * with a stand-in Zoho CRM SDK and every ReceiptEdit API call answered locally (no network, no documents made).
 * node test/smoke.js           run the checks
 * node test/smoke.js --shots   also write listing screenshots to listing/
 * PLAYWRIGHT_PATH points at a playwright package (default: require("playwright")).
 */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const F = require("./fixtures.js");
const { stubTotals } = require("./stub-totals.js");
const { stubSource } = require("./zoho-stub.js");

const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const ROOT = path.join(__dirname, "..", "crm-widget");
const SHOTS = process.argv.includes("--shots");
const OUT = path.join(__dirname, "..", "listing");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json" };

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) passed += 1;
  else failures.push(name + (detail ? ": " + detail : ""));
  console.log((ok ? "ok   " : "FAIL ") + name + (ok || !detail ? "" : " (" + detail + ")"));
}

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === "/host.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(fs.readFileSync(path.join(__dirname, "shot-host.html")));
    }
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end("not found");
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const records = {
  ["Quotes:" + F.quoteV2.id]: F.quoteV2,
  ["Invoices:" + F.invoiceV4.id]: F.invoiceV4,
  ["Deals:" + F.deal.id]: F.deal,
  ["Accounts:" + F.account.id]: F.account,
  ["Accounts:" + F.dealAccount.id]: F.dealAccount,
  ["Contacts:" + F.contact.id]: F.contact
};

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function openWidget(browser, base, scenario, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1000, height: 900 }, deviceScaleFactor: opts.scale || 1 });
  const page = await context.newPage();
  const api = { documents: [], totals: 0, zips: [], external: [] };
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await context.route("https://live.zwidgets.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: stubSource(Object.assign({ org: F.org, records }, scenario)) }));
  await context.route("https://receiptedit.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Content-Disposition, X-RateLimit-Remaining-Month" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: Object.assign({ "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key", "Access-Control-Allow-Methods": "GET, POST" }, cors) });
    if (/\/totals$/.test(url.pathname)) {
      api.totals += 1;
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(stubTotals(JSON.parse(req.postData()))) });
    }
    const zip = /\/sales-tax\/zip\/(\d{5})$/.exec(url.pathname);
    if (zip) {
      api.zips.push(zip[1]);
      const body = zip[1] === "98101" ? F.zip98101 : Object.assign({}, F.zip98101, { zip: zip[1], state: "New York", state_code: "NY", rate_pct: 8.875, rates: [{ combined_rate_pct: 8.875, jurisdiction: "New York; New York City (New York County)" }] });
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    }
    if (/\/api\/v1\/(invoices|receipts)$/.test(url.pathname) && req.method() === "POST") {
      const body = JSON.parse(req.postData());
      const headers = req.headers();
      api.documents.push({ path: url.pathname, body, auth: headers.authorization, idem: headers["idempotency-key"] });
      if (headers.authorization !== "Bearer re_test_key_1234") {
        return route.fulfill({ status: 401, contentType: "application/json", headers: cors, body: JSON.stringify({ error: { code: "INVALID_API_KEY", message: "Invalid API key." } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: Object.assign({ "Content-Disposition": `attachment; filename="${body.number}.pdf"`, "X-RateLimit-Remaining-Month": "287" }, cors), body: PDF });
    }
    api.external.push(req.url());
    return route.fulfill({ status: 404, body: "" });
  });
  const url = opts.host ? `${base}/host.html?caption=${encodeURIComponent(opts.caption || "")}` : `${base}/app/widget.html`;
  await page.goto(url);
  const frame = opts.host ? page.frameLocator("iframe") : page;
  return { context, page, frame, api, errors };
}

async function calls(page, host) {
  if (!host) return page.evaluate(() => window.__zohoCalls);
  const f = page.frames().find((x) => x.url().includes("widget.html"));
  return f.evaluate(() => window.__zohoCalls);
}

async function run() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    /* 1. Quote from a button: CRM line taxes, key saved through crm.set, PDF made and attached. */
    {
      const w = await openWidget(browser, base, { pageLoad: { Entity: "Quotes", EntityId: [F.quoteV2.id], ButtonPosition: "DetailView" }, vars: {} });
      const { page } = w;
      await page.waitForSelector("#main:not([hidden])");
      await page.waitForFunction(() => document.querySelector("#totals").textContent.includes("Total"));
      const c = await calls(page);
      check("quote: popup resized", c.some((x) => x.fn === "Resize" && x.width === "980"));
      check("quote: record, account and contact read", ["Quotes", "Accounts", "Contacts"].every((e) => c.some((x) => x.fn === "getRecord" && x.Entity === e)));
      check("quote: label", (await page.textContent("#record-label")) === "Quote: Website refresh");
      check("quote: document type quote", (await page.inputValue("#doc-type")) === "quote");
      check("quote: seller form and Paid by hidden at start", !(await page.isVisible("#seller-form")) && !(await page.isVisible("#payment-wrap")));
      check("quote: CRM taxes selected", await page.isChecked("#tax-crm"));
      check("quote: 4 lines (2 products, discount, adjustment)", (await page.locator("#lines-body tr").count()) === 4);
      const totals = await page.textContent("#totals");
      check("quote: total 1,149.96", totals.includes("$1,149.96"), totals);
      check("quote: matches CRM", (await page.textContent("#totals-note")).includes("Matches the total in Zoho CRM"));
      check("quote: seller from CRM company", (await page.textContent("#seller-view")).includes("Northwind Studio"));
      check("quote: buyer from account and contact", (await page.textContent("#buyer-view")).includes("accounts@contoso.example"));
      await page.waitForFunction(() => document.querySelector("#zip-info").textContent.includes("%"));
      check("quote: ZIP looked up as a suggestion only", (await page.textContent("#zip-info")).includes("Pick US sales tax") && w.api.zips[0] === "10118");
      await page.click("#make");
      check("quote: no key asks for one", (await page.getAttribute("#key-panel", "open")) !== null && (await page.textContent("#banner")).includes("API key"));
      check("quote: no document call without a key", w.api.documents.length === 0);
      await page.fill("#api-key", "re_test_key_1234");
      await page.click("#key-form button[type=submit]");
      await page.waitForFunction(() => document.querySelector("#key-status").textContent.includes("saved for this CRM account"));
      const c2 = await calls(page);
      check("quote: key saved with crm.set", c2.some((x) => x.fn === "invokeAPI" && x.name === "crm.set" && x.apiname === "receiptedit__api_key" && x.value === "re_test_key_1234"));
      await page.click("#make");
      await page.waitForSelector("#result:not([hidden])");
      const doc = w.api.documents[0];
      check("quote: PDF request", doc && doc.path === "/api/v1/invoices" && doc.body.document_type === "quote" && doc.body.output === "file" && doc.body.save_to_history === false);
      check("quote: bearer key and idempotency key", doc && doc.auth === "Bearer re_test_key_1234" && /^zohocrm-[0-9a-f]{40}$/.test(doc.idem || ""));
      const c3 = await calls(page);
      const att = c3.find((x) => x.fn === "attachFile");
      check("quote: PDF attached to the record", att && att.Entity === "Quotes" && att.RecordID === F.quoteV2.id && att.Name === "QT-1042.pdf" && att.size === PDF.length);
      check("quote: result note", (await page.textContent("#result-note")).includes("attached to this record") && (await page.textContent("#result-note")).includes("287 free documents"));
      check("quote: download link", (await page.getAttribute("#download", "download")) === "QT-1042.pdf" && (await page.getAttribute("#download", "href")).startsWith("blob:"));
      await page.click("#make");
      await page.waitForFunction(() => !document.querySelector("#make").disabled);
      await page.waitForSelector("#result:not([hidden])");
      check("quote: same request reuses the idempotency key", w.api.documents.length === 2 && w.api.documents[1].idem === doc.idem);
      await page.check("#tax-zip");
      await page.waitForFunction(() => document.querySelector("#totals").textContent.includes("Sales tax"));
      check("quote: switch to ZIP sales tax", (await page.textContent("#totals")).includes("Sales tax 8.875%"));
      check("quote: no console errors", w.errors.length === 0, w.errors.join(" | "));
      check("quote: no real network calls", w.api.external.length === 0, w.api.external.join(" "));
      await w.context.close();
    }

    /* 2. Deal from a related list: ZIP tax by default, receipt, attach refused. */
    {
      const w = await openWidget(browser, base, { pageLoad: { Entity: "Deals", EntityId: F.deal.id }, vars: { receiptedit__api_key: "re_test_key_1234" }, attachFail: true });
      const { page } = w;
      await page.waitForSelector("#main:not([hidden])");
      await page.waitForFunction(() => document.querySelector("#totals").textContent.includes("10.55"));
      const c = await calls(page);
      check("deal: no resize in a related list", !c.some((x) => x.fn === "Resize"));
      check("deal: ZIP from account, US tax selected", (await page.inputValue("#zip")) === "98101" && (await page.isChecked("#tax-zip")));
      check("deal: CRM taxes disabled", await page.isDisabled("#tax-crm"));
      check("deal: total with 10.55%", (await page.textContent("#totals")).includes("$1,381.88"));
      check("deal: key from the CRM variable", (await page.textContent("#key-status")).includes("saved for this CRM account"));
      await page.selectOption("#doc-type", "receipt");
      check("deal: receipt layouts", (await page.inputValue("#layout")) === "thermal" && (await page.isVisible("#payment-wrap")));
      check("deal: button text", (await page.textContent("#make")) === "Make receipt PDF");
      await page.fill("#payment-method", "Card");
      await page.click("#make");
      await page.waitForSelector("#result:not([hidden])");
      const doc = w.api.documents[0];
      check("deal: receipt request", doc && doc.path === "/api/v1/receipts" && doc.body.layout === "thermal" && doc.body.payment_method === "Card" && doc.body.tax_rate === 10.55);
      check("deal: attach failure explained", (await page.textContent("#result-note")).includes("could not be attached"));
      check("deal: no console errors", w.errors.length === 0, w.errors.join(" | "));
      await w.context.close();
    }

    /* 3. Invoice (v4 shape): record tax, no tax mode, own seller saved, crm.set refused falls back to the browser. */
    {
      const w = await openWidget(browser, base, { pageLoad: { Entity: "Invoices", EntityId: [F.invoiceV4.id], ButtonPosition: "DetailView" }, vars: {}, connectorFail: true });
      const { page } = w;
      await page.waitForSelector("#main:not([hidden])");
      await page.waitForFunction(() => document.querySelector("#totals").textContent.includes("Total"));
      check("invoice: VAT 7% total 197.95", (await page.textContent("#totals")).includes("VAT 7%") && (await page.textContent("#totals")).includes("$197.95"));
      await page.check("#tax-none");
      await page.waitForFunction(() => !document.querySelector("#totals").textContent.includes("VAT"));
      check("invoice: no tax total 185.00, no CRM comparison when tax is turned off", /Total\$185\.00/.test(await page.textContent("#totals")) && (await page.textContent("#totals-note")) === "");
      await page.click("#edit-seller");
      await page.fill("#seller-name", "Northwind Studio LLC");
      await page.fill("#seller-tax-id", "12-3456789");
      await page.click("#seller-form button[type=submit]");
      await page.waitForFunction(() => document.querySelector("#banner").textContent.includes("saved"));
      check("invoice: seller saved in the browser when crm.set fails", (await page.textContent("#banner")).includes("saved in this browser"));
      check("invoice: seller shown", (await page.textContent("#seller-view")).includes("Tax ID 12-3456789"));
      const stored = await page.evaluate(() => localStorage.getItem("receiptedit_settings"));
      check("invoice: settings stored", stored && stored.includes("Northwind Studio LLC"));
      await page.click("#key-panel summary");
      await page.fill("#api-key", "wrong-key");
      await page.click("#key-form button[type=submit]");
      await page.waitForFunction(() => document.querySelector("#key-status").textContent.includes("browser"));
      await page.click("#make");
      await page.waitForFunction(() => document.querySelector("#banner").textContent.includes("refused"));
      check("invoice: wrong key explained", (await page.textContent("#banner")).includes("ReceiptEdit refused the API key"));
      const doc = w.api.documents[0];
      check("invoice: request has seller tax id, due date, ship to", doc && doc.body.seller.tax_id === "12-3456789" && doc.body.due_date === "2027-01-19" && doc.body.ship_to && doc.body.number === "INV-2207");
      check("invoice: no console errors", w.errors.filter((e) => !/401/.test(e)).length === 0, w.errors.join(" | "));
      await w.context.close();
    }

    /* 4. A module the widget does not support. */
    {
      const w = await openWidget(browser, base, { pageLoad: { Entity: "Leads", EntityId: ["1"] }, vars: {} });
      await w.page.waitForFunction(() => document.querySelector("#loading").textContent.includes("Open ReceiptEdit from"));
      check("leads: clear message", true);
      await w.context.close();
    }

    if (SHOTS) await screenshots(browser, base);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

async function screenshots(browser, base) {
  const vp = { width: 1280, height: 800 };
  const key = { receiptedit__api_key: "re_test_key_1234" };
  async function shot(name, scenario, caption, act) {
    const w = await openWidget(browser, base, scenario, { host: true, caption, viewport: vp });
    const f = w.frame;
    await f.locator("#main:not([hidden])").waitFor();
    await f.locator("#totals dt").first().waitFor();
    if (act) await act(f, w);
    await w.page.waitForTimeout(400);
    await w.page.screenshot({ path: path.join(OUT, name) });
    await w.context.close();
    console.log("shot " + name);
  }
  await shot("screenshot-1-quote.png", { pageLoad: { Entity: "Quotes", EntityId: [F.quoteV2.id], ButtonPosition: "DetailView" }, vars: key },
    "Turn a Zoho CRM quote into a PDF in one click", async (f) => {
      await f.locator("#totals-note").filter({ hasText: "Matches" }).waitFor();
      await f.locator(".lines").evaluate((n) => n.scrollIntoView({ block: "start" }));
    });
  await shot("screenshot-2-sales-tax.png", { pageLoad: { Entity: "Deals", EntityId: [F.deal.id], ButtonPosition: "DetailView" }, vars: key },
    "US sales tax by ZIP code, filled in from the account", async (f) => {
      await f.locator("#totals").filter({ hasText: "10.55" }).waitFor();
      await f.locator("#tax-zip").scrollIntoViewIfNeeded();
    });
  await shot("screenshot-3-pdf-attached.png", { pageLoad: { Entity: "Invoices", EntityId: [F.invoiceV4.id], ButtonPosition: "DetailView" }, vars: key },
    "The PDF is attached to the record and ready to download", async (f) => {
      await f.locator("#make").click();
      await f.locator("#result:not([hidden])").waitFor();
      await f.locator("#result").scrollIntoViewIfNeeded();
    });
  await shot("screenshot-4-receipt.png", { pageLoad: { Entity: "Invoices", EntityId: [F.invoiceV4.id], ButtonPosition: "DetailView" }, vars: key },
    "Invoices, quotes, estimates, proformas and receipts", async (f) => {
      await f.locator("#doc-type").selectOption("receipt");
      await f.locator("#payment-method").fill("Card");
      await f.locator("#totals").filter({ hasText: "VAT" }).waitFor();
    });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
