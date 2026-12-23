/* Live checks against the free, no-key ReceiptEdit endpoints: 1 ZIP lookup and 3 totals calls, 2 s apart.
   Run with LIVE=1. No API key is used and no document is made. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const MAP = require("../crm-widget/app/js/crm-map.js");
const F = require("./fixtures.js");
const { stubTotals } = require("./stub-totals.js");

const API = process.env.RECEIPTEDIT_API || "https://receiptedit.com/api/v1";
const live = process.env.LIVE === "1";
const clock = "2026-12-23T10:00:00Z";
const pause = () => new Promise((r) => setTimeout(r, 2200));

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json", Origin: "https://receiptedit-zoho-test.example" } : { Origin: "https://receiptedit-zoho-test.example" },
    body: body ? JSON.stringify(body) : undefined
  });
  assert.equal(res.headers.get("access-control-allow-origin"), "*", "CORS must allow widget origins");
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  return data;
}

test("live: quote with CRM line taxes matches the Zoho CRM grand total", { skip: !live }, async () => {
  const out = MAP.buildRequest({ entity: "Quotes", record: F.quoteV2, account: F.account, contact: F.contact, org: F.org }, { taxMode: "crm", clock });
  const data = await call("POST", out.path + "/totals", MAP.totalsBody(out.request));
  assert.equal(data.totals.total, F.quoteV2.Grand_Total);
  assert.deepEqual(data.totals.total, stubTotals(MAP.totalsBody(out.request)).totals.total);
  assert.deepEqual(data.lines.map((l) => l.amount), stubTotals(MAP.totalsBody(out.request)).lines.map((l) => l.amount));
  await pause();
});

test("live: invoice with a record level tax matches the Zoho CRM grand total", { skip: !live }, async () => {
  const out = MAP.buildRequest({ entity: "Invoices", record: F.invoiceV4, account: F.account, org: F.org }, { taxMode: "crm", clock });
  const data = await call("POST", out.path + "/totals", MAP.totalsBody(out.request));
  assert.equal(data.totals.total, F.invoiceV4.Grand_Total);
  assert.equal(data.totals.tax, 12.95);
  assert.equal(data.totals.taxes[0].label, "VAT");
  await pause();
});

test("live: deal with US sales tax for its ZIP code", { skip: !live }, async () => {
  const ctx = { entity: "Deals", record: F.deal, account: F.dealAccount, contact: F.contact, org: F.org };
  const zip = MAP.buildRequest(ctx, { taxMode: "none", clock }).zip;
  assert.equal(zip, "98101");
  const rate = await call("GET", "/sales-tax/zip/" + zip);
  assert.equal(rate.state_code, "WA");
  assert.ok(rate.rate_pct > 6 && rate.rate_pct < 12, String(rate.rate_pct));
  await pause();
  const out = MAP.buildRequest(ctx, { taxMode: "zip", zipRate: rate.rate_pct, clock });
  const data = await call("POST", "/receipts/totals", MAP.totalsBody(Object.assign({}, out.request, { document_type: "receipt", layout: "thermal" })));
  const expected = stubTotals(MAP.totalsBody(out.request)).totals;
  assert.equal(data.totals.tax, expected.tax);
  assert.equal(data.totals.total, expected.total);
  console.log(`  98101: ${rate.rate_pct}% -> tax ${data.totals.tax}, total ${data.totals.total}`);
});
