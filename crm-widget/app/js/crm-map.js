/*
 * Turns a Zoho CRM record (Deal, Quote, Sales Order or Invoice) into a ReceiptEdit API request.
 * Pure functions, no network. Browser: window.ReceiptEditCrmMap. Node: require().
 * Reads both CRM API shapes: v2 (Product_Details, product, list_price, line_tax, $line_tax)
 * and v4+ (Quoted_Items, Invoiced_Items, Ordered_Items, Product_Name, List_Price, Line_Tax).
 */
(function (root, factory) {
  var money = typeof module === "object" && module.exports ? require("./money.js") : root.ReceiptEditMoney;
  var api = factory(money);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ReceiptEditCrmMap = api;
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  var MODULES = {
    Deals: { label: "Deal", docType: "invoice", prefix: "INV", numberFields: [] },
    Quotes: { label: "Quote", docType: "quote", prefix: "QT", numberFields: ["Quote_Number", "Quote_No"] },
    Sales_Orders: { label: "Sales Order", docType: "invoice", prefix: "SO", numberFields: ["SO_Number", "Sales_Order_Number"] },
    Invoices: { label: "Invoice", docType: "invoice", prefix: "INV", numberFields: ["Invoice_Number", "Invoice_No"] }
  };

  var DOC_TYPES = ["invoice", "quote", "estimate", "proforma", "receipt"];
  var ITEM_KEYS = ["Product_Details", "Quoted_Items", "Invoiced_Items", "Ordered_Items", "Purchase_Items"];
  var US_NAMES = /^(us|usa|u\.?s\.?a?\.?|united states( of america)?|america)$/i;

  function first(obj, keys) {
    if (!obj) return undefined;
    for (var i = 0; i < keys.length; i += 1) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  /** Name of a lookup field ({name, id}) or a plain string. */
  function lookupName(v) {
    if (!v) return "";
    if (typeof v === "string") return v;
    if (typeof v === "object") return String(v.name || v.Product_Name || v.Full_Name || "");
    return "";
  }

  function lookupId(v) {
    return v && typeof v === "object" && v.id ? String(v.id) : "";
  }

  function moduleInfo(entity) {
    return MODULES[entity] || { label: "Record", docType: "invoice", prefix: "INV", numberFields: [] };
  }

  function today(clock) {
    var d = clock ? new Date(clock) : new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function isoDate(v) {
    var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || ""));
    return m ? m[1] : "";
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  /** Product lines of a record, normalised: {description, quantity, unitPrice, discount, taxPct, taxAmount}. */
  function recordLines(record) {
    var raw = null;
    for (var i = 0; i < ITEM_KEYS.length; i += 1) {
      if (Array.isArray(record && record[ITEM_KEYS[i]]) && record[ITEM_KEYS[i]].length) {
        raw = record[ITEM_KEYS[i]];
        break;
      }
    }
    if (!raw) return [];
    return raw.map(function (line) {
      var description = lookupName(first(line, ["product", "Product_Name"])) || String(first(line, ["product_description", "Description"]) || "Item");
      var quantity = M.num(first(line, ["quantity", "Quantity"]), 1);
      if (!(quantity > 0)) quantity = 1;
      var unit = M.num(first(line, ["list_price", "List_Price", "unit_price", "Unit_Price"]), NaN);
      if (!isFinite(unit)) {
        var total = M.num(first(line, ["total", "Total", "Amount"]), 0);
        unit = total / quantity;
      }
      var gross = quantity * unit;
      var discount = Math.max(0, M.num(first(line, ["Discount", "discount"]), 0));
      if (discount > Math.abs(gross)) discount = Math.abs(gross);
      var taxes = first(line, ["line_tax", "Line_Tax"]);
      var taxPct = 0;
      if (Array.isArray(taxes) && taxes.length) {
        taxes.forEach(function (t) { taxPct += M.num(t && (t.percentage != null ? t.percentage : t.Percentage), 0); });
      }
      var taxAmount = M.num(first(line, ["Tax", "tax"]), 0);
      var base = gross - discount;
      if (!(taxPct > 0) && taxAmount > 0 && base > 0) taxPct = (taxAmount / base) * 100;
      return {
        description: M.clip(description, 200) || "Item",
        quantity: quantity,
        unitPrice: unit,
        discount: discount,
        taxPct: taxPct > 0 ? round4(taxPct) : 0,
        taxAmount: taxAmount
      };
    });
  }

  /** Taxes set on the whole record (not on lines): [{name, pct, value}]. */
  function recordTaxes(record) {
    var list = first(record, ["$line_tax", "Line_Tax"]);
    if (!Array.isArray(list)) return [];
    return list.map(function (t) {
      return {
        name: String((t && (t.name || t.Name)) || "Tax"),
        pct: M.num(t && (t.percentage != null ? t.percentage : t.Percentage), 0),
        value: M.num(t && (t.value != null ? t.value : t.Value), 0)
      };
    }).filter(function (t) { return t.pct > 0 || t.value > 0; });
  }

  function addressLines(obj, prefix) {
    if (!obj) return [];
    var street = obj[prefix + "_Street"];
    var city = obj[prefix + "_City"];
    var state = obj[prefix + "_State"];
    var code = obj[prefix + "_Code"] || obj[prefix + "_Zip"];
    var country = obj[prefix + "_Country"];
    var cityLine = [city, [state, code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    return [street, cityLine, country].filter(function (s) { return s && String(s).trim(); });
  }

  function usZip(code, country) {
    var m = /^\s*(\d{5})(?:-?\d{4})?\s*$/.exec(String(code || ""));
    if (!m) return null;
    var c = String(country || "").trim();
    if (c && !US_NAMES.test(c)) return null;
    return m[1];
  }

  /** The first US ZIP code found on the record, its account or its contact. */
  function findZip(ctx) {
    var r = ctx.record || {};
    var a = ctx.account || {};
    var c = ctx.contact || {};
    var tries = [
      [r.Billing_Code, r.Billing_Country], [r.Shipping_Code, r.Shipping_Country],
      [a.Billing_Code, a.Billing_Country], [a.Shipping_Code, a.Shipping_Country],
      [c.Mailing_Zip, c.Mailing_Country]
    ];
    for (var i = 0; i < tries.length; i += 1) {
      var z = usZip(tries[i][0], tries[i][1]);
      if (z) return z;
    }
    return null;
  }

  /** Buyer details for the document. */
  function buyerFrom(ctx) {
    var r = ctx.record || {};
    var a = ctx.account || null;
    var c = ctx.contact || null;
    var name = lookupName(r.Account_Name) || lookupName(r.Contact_Name) || (c && (c.Full_Name || [c.First_Name, c.Last_Name].filter(Boolean).join(" "))) || "";
    var lines = addressLines(r, "Billing");
    if (!lines.length && a) lines = addressLines(a, "Billing");
    if (!lines.length && c) lines = addressLines(c, "Mailing");
    var buyer = {};
    if (name) buyer.name = M.clip(name, 100);
    var email = (c && c.Email) || r.Email || "";
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) buyer.email = M.clip(email, 254);
    var address = M.clipLines(lines);
    if (address) buyer.address = address;
    var shipLines = addressLines(r, "Shipping");
    var shipTo = M.clipLines(shipLines);
    return { buyer: buyer, shipTo: shipTo && shipTo !== address ? { name: buyer.name, address: shipTo } : null };
  }

  /** Seller from the CRM organization (ZOHO.CRM.CONFIG.getOrgInfo). */
  function sellerFromOrg(org) {
    var o = org || {};
    var seller = { name: M.clip(o.company_name || o.alias || "", 100) };
    var cityLine = [o.city, [o.state, o.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    var address = M.clipLines([o.street, cityLine, o.country]);
    if (address) seller.address = address;
    if (o.primary_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.primary_email)) seller.email = M.clip(o.primary_email, 254);
    if (o.phone) seller.phone = M.clip(o.phone, 40);
    if (o.website) seller.website = M.clip(o.website, 200);
    return seller;
  }

  /** Spreads a discount over the lines by their amounts, cent exact. */
  function spreadDiscount(items, discount, currency) {
    var d = M.roundMoney(discount, currency);
    if (!(d > 0)) return items;
    var nets = items.map(function (it) { return Math.max(0, it.quantity * it.unit_price - (it.discount || 0)); });
    var sum = nets.reduce(function (t, n) { return t + n; }, 0);
    if (!(sum > 0)) return items;
    if (d > sum) d = M.roundMoney(sum, currency);
    var given = 0;
    var biggest = 0;
    var out = items.map(function (it, i) {
      if (nets[i] > nets[biggest]) biggest = i;
      var share = M.roundMoney((d * nets[i]) / sum, currency);
      given += share;
      var copy = Object.assign({}, it);
      copy.discount = M.roundMoney((it.discount || 0) + share, currency);
      return copy;
    });
    var rest = M.roundMoney(d - given, currency);
    if (rest !== 0) out[biggest].discount = M.roundMoney(out[biggest].discount + rest, currency);
    return out;
  }

  /**
   * Builds the request.
   * @param ctx  { entity, record, account, contact, org }
   * @param opts { docType, layout, taxMode ("crm"|"zip"|"none"), zipRate, seller, includeTerms, paymentMethod, notes, clock }
   */
  function buildRequest(ctx, opts) {
    opts = opts || {};
    var record = ctx.record || {};
    var info = moduleInfo(ctx.entity);
    var warnings = [];
    var docType = DOC_TYPES.indexOf(opts.docType) >= 0 ? opts.docType : info.docType;
    var kind = docType === "receipt" ? "receipt" : "invoice";
    var currency = M.currencyCode(record.Currency || (ctx.org && ctx.org.iso_code), "USD");

    var lines = recordLines(record);
    var source = "lines";
    if (!lines.length) {
      source = "amount";
      var amount = M.num(first(record, ["Amount", "Grand_Total", "Sub_Total"]), NaN);
      if (!isFinite(amount)) {
        warnings.push("This record has no products and no amount, so the document shows 0.");
        amount = 0;
      }
      lines = [{ description: M.clip(record.Deal_Name || record.Subject || info.label, 200), quantity: 1, unitPrice: amount, discount: 0, taxPct: 0, taxAmount: 0 }];
    }
    if (lines.length > 100) {
      warnings.push("This record has " + lines.length + " lines; ReceiptEdit prints up to 100.");
      lines = lines.slice(0, 100);
    }

    var lineTax = lines.some(function (l) { return l.taxPct > 0; });
    var recTaxes = recordTaxes(record);
    var hasCrmTax = lineTax || recTaxes.length > 0;
    var taxMode = opts.taxMode === "zip" || opts.taxMode === "none" ? opts.taxMode : (opts.taxMode === "crm" && hasCrmTax ? "crm" : "none");
    var recDiscount = Math.max(0, M.num(record.Discount, 0));
    var adjustment = M.num(record.Adjustment, 0);

    var items = lines.map(function (l) {
      var it = { description: l.description, quantity: l.quantity, unit_price: M.roundMoney(l.unitPrice, currency) };
      if (l.discount > 0) it.discount = M.roundMoney(l.discount, currency);
      if (taxMode === "crm" && lineTax && l.taxPct > 0) it.tax_rate = l.taxPct;
      return it;
    });
    var extra = [];
    var request = {};

    if (taxMode === "crm" && lineTax) {
      // Zoho CRM takes the record discount and record taxes after the line taxes, so they are lines without tax here.
      if (recDiscount > 0) extra.push({ description: "Discount", quantity: 1, unit_price: -M.roundMoney(recDiscount, currency), taxable: false });
      recTaxes.forEach(function (t) {
        if (t.value > 0) extra.push({ description: M.clip(t.name + (t.pct ? " (" + t.pct + "%)" : ""), 200), quantity: 1, unit_price: M.roundMoney(t.value, currency), taxable: false });
      });
    } else {
      items = spreadDiscount(items, recDiscount, currency);
      if (taxMode === "crm") {
        var pct = recTaxes.reduce(function (t, x) { return t + x.pct; }, 0);
        request.tax_rate = round4(pct);
        request.tax_label = M.clip(recTaxes.map(function (x) { return x.name; }).join(" + ") || "Tax", 30);
      } else if (taxMode === "zip") {
        var rate = M.num(opts.zipRate, NaN);
        if (rate > 0 && rate <= 100) {
          request.tax_rate = round4(rate);
          request.tax_label = M.clip(opts.taxLabel || "Sales tax", 30);
        } else {
          warnings.push("No sales tax rate yet. Look up the ZIP code or type a rate.");
          request.taxes = [];
        }
      } else {
        request.taxes = [];
      }
    }
    if (adjustment !== 0) extra.push({ description: "Adjustment", quantity: 1, unit_price: M.roundMoney(adjustment, currency), taxable: false });

    var seller = opts.seller && opts.seller.name ? opts.seller : sellerFromOrg(ctx.org);
    if (!seller.name) warnings.push("Add your business name under Your business.");
    var parties = buyerFrom(ctx);

    var base = {
      document_type: docType,
      format: "pdf",
      language: "en",
      currency: currency,
      seller: cleanParty(seller),
      items: items.concat(extra)
    };
    if (kind === "invoice") base.layout = opts.layout === "modern" ? "modern" : "classic";
    else base.layout = opts.layout === "simple" ? "simple" : "thermal";
    if (Object.keys(parties.buyer).length) base.buyer = parties.buyer;

    var number = first(record, info.numberFields);
    base.number = M.clip(number || (docType === "receipt" ? "R" : info.prefix) + "-" + String(record.id || "1").slice(-6), 40);
    base.date = isoDate(first(record, ["Invoice_Date", "Quote_Date"])) || today(opts.clock);
    if (kind === "invoice") {
      var due = isoDate(record.Due_Date);
      if (due && docType !== "quote" && docType !== "estimate") base.due_date = due;
      var valid = isoDate(record.Valid_Till);
      if (valid && (docType === "quote" || docType === "estimate")) base.valid_until = valid;
      if (parties.shipTo) base.ship_to = cleanParty(parties.shipTo);
      if (opts.includeTerms !== false && record.Terms_and_Conditions) base.terms = M.clip(record.Terms_and_Conditions, 1000);
    } else if (opts.paymentMethod) {
      base.payment_method = M.clip(opts.paymentMethod, 60);
    }
    if (opts.notes) base.notes = M.clip(opts.notes, 1000);

    Object.keys(request).forEach(function (k) { base[k] = request[k]; });

    var crmTotal = M.num(first(record, ["Grand_Total"]), NaN);
    if (!isFinite(crmTotal) && source === "amount") crmTotal = M.num(record.Amount, NaN);
    return {
      kind: kind,
      path: kind === "invoice" ? "/invoices" : "/receipts",
      request: base,
      source: source,
      hasCrmTax: hasCrmTax,
      taxMode: taxMode,
      crmTotal: isFinite(crmTotal) ? crmTotal : null,
      zip: findZip(ctx),
      warnings: warnings
    };
  }

  function cleanParty(p) {
    var out = {};
    Object.keys(p || {}).forEach(function (k) {
      var v = p[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") out[k] = typeof v === "string" ? v.trim() : v;
    });
    return out;
  }

  var TOTALS_FIELDS = ["document_type", "currency", "items", "tax_rate", "tax_label", "taxes", "prices_include_tax", "discount", "discount_percent", "shipping", "tip", "amount_paid"];

  /** Body for the free /totals endpoints: only what the math needs, no names, addresses or notes. */
  function totalsBody(request) {
    var body = {};
    TOTALS_FIELDS.forEach(function (k) { if (request[k] !== undefined) body[k] = request[k]; });
    return body;
  }

  /** PageLoad data gives EntityId as a string (related list) or an array (button). */
  function pageLoadTarget(data) {
    var d = data || {};
    var id = Array.isArray(d.EntityId) ? d.EntityId[0] : d.EntityId;
    return { entity: String(d.Entity || ""), id: id == null ? "" : String(id) };
  }

  return {
    MODULES: MODULES,
    DOC_TYPES: DOC_TYPES,
    moduleInfo: moduleInfo,
    recordLines: recordLines,
    recordTaxes: recordTaxes,
    findZip: findZip,
    usZip: usZip,
    buyerFrom: buyerFrom,
    sellerFromOrg: sellerFromOrg,
    spreadDiscount: spreadDiscount,
    buildRequest: buildRequest,
    totalsBody: totalsBody,
    pageLoadTarget: pageLoadTarget,
    lookupId: lookupId
  };
});
