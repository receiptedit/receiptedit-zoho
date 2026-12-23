/* Local copy of the totals math for the requests this widget sends (line discounts, line or document tax rate,
   lines without tax, no document discount). The live test checks it against https://receiptedit.com. */
"use strict";
const { roundMoney } = require("../crm-widget/app/js/money.js");

function stubTotals(body) {
  const cur = body.currency || "USD";
  const groups = new Map();
  let subtotal = 0;
  const lines = body.items.map((it) => {
    const amount = roundMoney((it.quantity ?? 1) * (it.unit_price ?? 0) - (it.discount || 0), cur);
    subtotal += amount;
    const rate = it.taxable === false ? 0 : it.tax_rate ?? body.tax_rate ?? 0;
    const label = it.tax_rate !== undefined ? "Tax" : body.tax_label || "Tax";
    if (rate > 0) {
      const key = `${label}|${rate}`;
      const g = groups.get(key) || { label, rate, taxable_amount: 0 };
      g.taxable_amount += amount;
      groups.set(key, g);
    }
    return { description: it.description, quantity: it.quantity ?? 1, unit_price: it.unit_price ?? 0, discount: it.discount || 0, amount, taxes: rate > 0 ? [{ label, rate }] : [] };
  });
  const taxes = [...groups.values()].map((g) => ({ label: g.label, rate: g.rate, amount: roundMoney((g.taxable_amount * g.rate) / 100, cur), taxable_amount: roundMoney(g.taxable_amount, cur) }));
  const tax = roundMoney(taxes.reduce((t, x) => t + x.amount, 0), cur);
  subtotal = roundMoney(subtotal, cur);
  const total = roundMoney(subtotal + tax, cur);
  return {
    document_type: body.document_type,
    currency: cur,
    totals: { document_type: body.document_type, currency: cur, subtotal, discount: 0, tax, taxes, prices_include_tax: false, shipping: 0, tip: 0, total, amount_paid: 0, balance_due: total },
    lines
  };
}

module.exports = { stubTotals };
