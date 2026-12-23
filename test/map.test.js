"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const MAP = require("../crm-widget/app/js/crm-map.js");
const M = require("../crm-widget/app/js/money.js");
const F = require("./fixtures.js");
const { stubTotals } = require("./stub-totals.js");

const clock = "2026-12-23T10:00:00Z";
const quoteCtx = { entity: "Quotes", record: F.quoteV2, account: F.account, contact: F.contact, org: F.org };
const invoiceCtx = { entity: "Invoices", record: F.invoiceV4, account: F.account, contact: null, org: F.org };
const dealCtx = { entity: "Deals", record: F.deal, account: F.dealAccount, contact: F.contact, org: F.org };

test("PageLoad target from a button (array) and a related list (string)", () => {
  assert.deepEqual(MAP.pageLoadTarget({ Entity: "Quotes", EntityId: ["123"], ButtonPosition: "DetailView" }), { entity: "Quotes", id: "123" });
  assert.deepEqual(MAP.pageLoadTarget({ Entity: "Deals", EntityId: "456" }), { entity: "Deals", id: "456" });
  assert.deepEqual(MAP.pageLoadTarget(null), { entity: "", id: "" });
});

test("lines from the v2 shape and the v4 shape", () => {
  const v2 = MAP.recordLines(F.quoteV2);
  assert.equal(v2.length, 2);
  assert.deepEqual(v2[0], { description: "Design sprint", quantity: 2, unitPrice: 500, discount: 50, taxPct: 8.875, taxAmount: 84.31 });
  const v4 = MAP.recordLines(F.invoiceV4);
  assert.deepEqual(v4.map((l) => [l.description, l.quantity, l.unitPrice, l.taxPct]), [["Support hours", 3, 40, 0], ["On-site visit", 1, 80, 0]]);
  assert.deepEqual(MAP.recordTaxes(F.invoiceV4), [{ name: "VAT", pct: 7, value: 12.95 }]);
});

test("line tax percent is worked out from the tax amount when line_tax is missing", () => {
  const lines = MAP.recordLines({ Product_Details: [{ product: { name: "Chair" }, quantity: 4, list_price: 50, Discount: 0, Tax: 16 }] });
  assert.equal(lines[0].taxPct, 8);
});

test("quote with CRM line taxes: tax per line, record discount and adjustment after tax", () => {
  const out = MAP.buildRequest(quoteCtx, { taxMode: "crm", clock });
  const r = out.request;
  assert.equal(out.kind, "invoice");
  assert.equal(out.path, "/invoices");
  assert.equal(r.document_type, "quote");
  assert.equal(r.number, "QT-1042");
  assert.equal(r.valid_until, "2027-01-31");
  assert.equal(r.due_date, undefined);
  assert.equal(r.terms, "Valid for 30 days.");
  assert.deepEqual(r.items, [
    { description: "Design sprint", quantity: 2, unit_price: 500, discount: 50, tax_rate: 8.875 },
    { description: "Hosting setup", quantity: 1, unit_price: 120, tax_rate: 8.875 },
    { description: "Discount", quantity: 1, unit_price: -20, taxable: false },
    { description: "Adjustment", quantity: 1, unit_price: 5, taxable: false }
  ]);
  assert.equal(r.tax_rate, undefined);
  assert.deepEqual(r.seller, { name: "Northwind Studio", address: "120 Harbor Way\nSeattle, WA 98101\nUnited States", email: "billing@northwind.example", phone: "+1 206 555 0142", website: "northwind.example" });
  assert.deepEqual(r.buyer, { name: "Contoso Ltd", email: "accounts@contoso.example", address: "350 Fifth Avenue\nNew York, NY 10118\nUSA" });
  assert.equal(out.crmTotal, 1149.96);
  assert.equal(out.zip, "10118");
  assert.equal(stubTotals(MAP.totalsBody(r)).totals.total, 1149.96);
});

test("invoice with a record level tax: discount spread over lines, one tax rate", () => {
  const out = MAP.buildRequest(invoiceCtx, { taxMode: "crm", clock });
  const r = out.request;
  assert.equal(r.document_type, "invoice");
  assert.equal(r.number, "INV-2207");
  assert.equal(r.date, "2026-12-20");
  assert.equal(r.due_date, "2027-01-19");
  assert.equal(r.tax_rate, 7);
  assert.equal(r.tax_label, "VAT");
  assert.deepEqual(r.items.map((i) => i.discount), [9, 6]);
  assert.deepEqual(r.ship_to, { name: "Contoso Ltd", address: "1 Dock Road\nNewark, NJ 07114\nUSA" });
  assert.equal(stubTotals(MAP.totalsBody(r)).totals.total, 197.95);
});

test("ZIP mode replaces CRM taxes with one sales tax rate", () => {
  const out = MAP.buildRequest(quoteCtx, { taxMode: "zip", zipRate: "8.875", clock });
  const r = out.request;
  assert.equal(r.tax_rate, 8.875);
  assert.equal(r.tax_label, "Sales tax");
  assert.ok(r.items.every((i) => i.tax_rate === undefined));
  assert.equal(r.items.find((i) => i.description === "Discount"), undefined);
  const disc = r.items.filter((i) => i.taxable !== false).reduce((t, i) => t + (i.discount || 0), 0);
  assert.equal(M.roundMoney(disc), 70);
});

test("ZIP mode without a rate warns and sends no tax", () => {
  const out = MAP.buildRequest(dealCtx, { taxMode: "zip", zipRate: "", clock });
  assert.deepEqual(out.request.taxes, []);
  assert.match(out.warnings.join(" "), /No sales tax rate/);
});

test("no tax mode", () => {
  const out = MAP.buildRequest(quoteCtx, { taxMode: "none", clock });
  assert.deepEqual(out.request.taxes, []);
  assert.ok(out.request.items.every((i) => i.tax_rate === undefined));
});

test("crm mode on a record without taxes falls back to no tax", () => {
  const out = MAP.buildRequest(dealCtx, { taxMode: "crm", clock });
  assert.equal(out.hasCrmTax, false);
  assert.equal(out.taxMode, "none");
});

test("deal: one line from the amount, buyer from the account and contact, ZIP+4 found", () => {
  const out = MAP.buildRequest(dealCtx, { taxMode: "zip", zipRate: 10.55, clock });
  const r = out.request;
  assert.equal(out.source, "amount");
  assert.deepEqual(r.items, [{ description: "Brand workshop", quantity: 1, unit_price: 1250 }]);
  assert.equal(r.number, "INV-777777");
  assert.equal(r.date, "2026-12-23");
  assert.deepEqual(r.buyer, { name: "Contoso Ltd", email: "accounts@contoso.example", address: "400 Pine Street\nSeattle, WA 98101-2034\nUnited States" });
  assert.equal(out.zip, "98101");
  assert.equal(out.crmTotal, 1250);
  assert.equal(stubTotals(MAP.totalsBody(r)).totals.total, 1381.88);
});

test("receipt: receipts path, thermal layout, payment method, no due date or terms", () => {
  const out = MAP.buildRequest(invoiceCtx, { docType: "receipt", taxMode: "crm", paymentMethod: "Card", clock });
  assert.equal(out.kind, "receipt");
  assert.equal(out.path, "/receipts");
  assert.equal(out.request.layout, "thermal");
  assert.equal(out.request.payment_method, "Card");
  assert.equal(out.request.due_date, undefined);
  assert.equal(out.request.terms, undefined);
  assert.equal(out.request.ship_to, undefined);
});

test("own seller details win over the CRM company", () => {
  const out = MAP.buildRequest(quoteCtx, { taxMode: "crm", seller: { name: "Contoso Ltd Billing", tax_id: "", email: "" }, clock });
  assert.deepEqual(out.request.seller, { name: "Contoso Ltd Billing" });
});

test("ZIP codes: only US addresses, 5 digits or ZIP+4", () => {
  assert.equal(MAP.usZip("98101-2034", "United States"), "98101");
  assert.equal(MAP.usZip("981012034", ""), "98101");
  assert.equal(MAP.usZip("10115", "Germany"), null);
  assert.equal(MAP.usZip("SW1A 1AA", "UK"), null);
  assert.equal(MAP.findZip({ record: { Billing_Code: "10115", Billing_Country: "Germany" }, account: null, contact: { Mailing_Zip: "60601", Mailing_Country: "US" } }), "60601");
});

test("discount spread is cent exact", () => {
  const items = [{ quantity: 1, unit_price: 10 }, { quantity: 1, unit_price: 10 }, { quantity: 1, unit_price: 10 }];
  const out = MAP.spreadDiscount(items, 10, "USD");
  assert.equal(M.roundMoney(out.reduce((t, i) => t + i.discount, 0)), 10);
  assert.ok(out.every((i) => i.discount >= 3.33 && i.discount <= 3.34));
});

test("money helpers", () => {
  assert.equal(M.roundMoney(1.005, "USD"), 1.01);
  assert.equal(M.roundMoney(1234.5, "JPY"), 1235);
  assert.equal(M.currencyCode("eur"), "EUR");
  assert.equal(M.currencyCode("xx"), "USD");
  assert.equal(M.clip("a".repeat(10), 5), "aaaa.");
  assert.equal(M.num("1,250.50"), 1250.5);
});

test("other currency from the record, 100 line cap", () => {
  const many = { id: "9", Currency: "EUR", Product_Details: Array.from({ length: 105 }, (_, i) => ({ product: { name: "Item " + i }, quantity: 1, list_price: 1 })) };
  const out = MAP.buildRequest({ entity: "Invoices", record: many, org: F.org }, { taxMode: "none", clock });
  assert.equal(out.request.currency, "EUR");
  assert.equal(out.request.items.length, 100);
  assert.match(out.warnings.join(" "), /up to 100/);
});

test("totals body carries no names, addresses or notes", () => {
  const out = MAP.buildRequest(quoteCtx, { taxMode: "crm", notes: "Thanks", clock });
  const body = MAP.totalsBody(out.request);
  assert.deepEqual(Object.keys(body).sort(), ["currency", "document_type", "items"]);
  assert.equal(JSON.stringify(body).includes("Contoso"), false);
});
