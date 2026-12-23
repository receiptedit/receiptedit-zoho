/* ReceiptEdit for Zoho CRM: widget logic. Uses the Zoho CRM JS SDK (window.ZOHO) and the public ReceiptEdit API. */
(function () {
  "use strict";

  var CONFIG = window.RECEIPTEDIT_CONFIG;
  var M = window.ReceiptEditMoney;
  var MAP = window.ReceiptEditCrmMap;
  var ZOHO = window.ZOHO;

  var LAYOUTS = {
    invoice: [["classic", "Classic"], ["modern", "Modern"]],
    receipt: [["thermal", "Thermal (till slip)"], ["simple", "Simple"]]
  };
  var ZIP_CACHE_MS = 24 * 60 * 60 * 1000;

  var state = {
    entity: "", id: "", ctx: null, apiKey: "", keySource: "", seller: null, sellerSaved: false,
    taxMode: "none", zipRate: "", zipInfo: null, mapped: null, totals: null, totalsSeq: 0, lastUrl: ""
  };

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "className") node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    [].concat(children == null ? [] : children).forEach(function (c) {
      node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return node;
  }

  function banner(text, kind) {
    var b = $("banner");
    b.textContent = text || "";
    b.className = "banner" + (kind ? " " + kind : "");
    b.hidden = !text;
  }

  /* ---------- ReceiptEdit API ---------- */

  function ApiError(message, code, status) {
    this.message = message;
    this.code = code;
    this.status = status;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function waitMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function apiCall(method, path, opts) {
    opts = opts || {};
    var headers = { Accept: opts.binary ? "application/pdf, application/json" : "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.key) headers.Authorization = "Bearer " + opts.key;
    if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
    var attempt = 0;
    function once() {
      attempt += 1;
      return fetch(CONFIG.api + path, { method: method, headers: headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
        .catch(function () { throw new ApiError("Could not reach receiptedit.com. Check your connection and try again.", "NETWORK", 0); })
        .then(function (res) {
          if (res.ok) return res;
          var retryAfter = Number(res.headers.get("retry-after"));
          if ((res.status === 429 || res.status === 503) && attempt < 2 && retryAfter >= 0 && retryAfter <= 10) {
            return waitMs((retryAfter || 1) * 1000).then(once);
          }
          return res.json().catch(function () { return {}; }).then(function (data) {
            var err = data && data.error;
            var message = (err && err.message) || data.message || "Request failed (" + res.status + ").";
            if (res.status === 401 || res.status === 403) message = "ReceiptEdit refused the API key. Check the key under ReceiptEdit API key.";
            if (typeof err === "string" && err === "zip_not_found") message = "No sales tax rate found for that ZIP code.";
            throw new ApiError(message, (err && err.code) || (typeof err === "string" ? err.toUpperCase() : "HTTP_" + res.status), res.status);
          });
        });
    }
    return once();
  }

  function apiJson(method, path, opts) {
    return apiCall(method, path, opts).then(function (res) { return res.json(); });
  }

  function sha256Hex(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.from(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    });
  }

  /* ---------- Zoho CRM ---------- */

  function firstRecord(resp) {
    if (resp && Array.isArray(resp.data) && resp.data.length) return resp.data[0];
    return null;
  }

  function getRecord(entity, id) {
    if (!id) return Promise.resolve(null);
    return ZOHO.CRM.API.getRecord({ Entity: entity, RecordID: id }).then(firstRecord).catch(function () { return null; });
  }

  function orgInfo() {
    return ZOHO.CRM.CONFIG.getOrgInfo().then(function (resp) {
      if (resp && Array.isArray(resp.org)) return resp.org[0] || {};
      return resp || {};
    }).catch(function () { return {}; });
  }

  function orgVariable(name) {
    return ZOHO.CRM.API.getOrgVariable(name).then(function (resp) {
      var v = resp && resp.Success && resp.Success.Content;
      return typeof v === "string" ? v : "";
    }).catch(function () { return ""; });
  }

  function setOrgVariable(name, value) {
    return ZOHO.CRM.CONNECTOR.invokeAPI("crm.set", { apiname: name, value: value }).then(function (resp) {
      var text = JSON.stringify(resp || {});
      if (/error|fail/i.test(text) && !/success/i.test(text)) throw new Error(text);
      return true;
    });
  }

  function localGet(key) {
    try { return window.localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }

  function localSet(key, value) {
    try {
      if (value) window.localStorage.setItem(key, value);
      else window.localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- loading ---------- */

  function onPageLoad(data) {
    var target = MAP.pageLoadTarget(data);
    state.entity = target.entity;
    state.id = target.id;
    if (data && data.ButtonPosition && ZOHO.CRM.UI && ZOHO.CRM.UI.Resize) {
      ZOHO.CRM.UI.Resize(CONFIG.popupSize).catch(function () {});
    }
    if (!MAP.MODULES[state.entity] || !state.id) {
      $("loading").textContent = "Open ReceiptEdit from a Deal, Quote, Sales Order or Invoice.";
      return;
    }
    load().catch(function (err) {
      $("loading").textContent = "Could not load this record: " + ((err && err.message) || "unknown error") + ".";
    });
  }

  function load() {
    return Promise.all([getRecord(state.entity, state.id), orgInfo(), orgVariable(CONFIG.keyVariable), orgVariable(CONFIG.settingsVariable)])
      .then(function (r) {
        var record = r[0];
        if (!record) throw new Error("the record was not found or you cannot see it");
        var org = r[1];
        state.apiKey = r[2] || localGet("receiptedit_api_key");
        state.keySource = r[2] ? "crm" : state.apiKey ? "browser" : "";
        var settings = {};
        try { settings = JSON.parse(r[3] || localGet("receiptedit_settings") || "{}") || {}; } catch (e) { settings = {}; }
        state.seller = settings.seller && settings.seller.name ? settings.seller : MAP.sellerFromOrg(org);
        state.sellerSaved = !!(settings.seller && settings.seller.name);
        var accountId = MAP.lookupId(record.Account_Name);
        var contactId = MAP.lookupId(record.Contact_Name);
        return Promise.all([getRecord("Accounts", accountId), getRecord("Contacts", contactId)]).then(function (rc) {
          state.ctx = { entity: state.entity, record: record, account: rc[0], contact: rc[1], org: org };
        });
      })
      .then(start);
  }

  function start() {
    var info = MAP.moduleInfo(state.entity);
    var record = state.ctx.record;
    var probe = MAP.buildRequest(state.ctx, { taxMode: "crm" });
    $("record-label").textContent = info.label + ": " + (record.Subject || record.Deal_Name || probe.request.number);
    $("doc-type").value = info.docType;
    $("zip").value = probe.zip || "";
    if (probe.hasCrmTax) {
      state.taxMode = "crm";
    } else if (state.entity === "Deals" && probe.zip && probe.request.currency === "USD") {
      state.taxMode = "zip";
    } else {
      state.taxMode = "none";
    }
    $("tax-crm").disabled = !probe.hasCrmTax;
    $("tax-crm-label").textContent = probe.hasCrmTax ? "Taxes from Zoho CRM" : "Taxes from Zoho CRM (none on this record)";
    document.querySelector('input[name="tax-mode"][value="' + state.taxMode + '"]').checked = true;
    fillLayouts();
    renderSeller();
    renderBuyer();
    renderKey();
    $("loading").hidden = true;
    $("main").hidden = false;
    if (probe.zip && probe.request.currency === "USD") lookupZip(probe.zip, state.taxMode !== "zip");
    refresh();
  }

  /* ---------- rendering ---------- */

  function fillLayouts() {
    var kind = $("doc-type").value === "receipt" ? "receipt" : "invoice";
    var select = $("layout");
    var current = select.value;
    select.replaceChildren();
    LAYOUTS[kind].forEach(function (l) { select.appendChild(el("option", { value: l[0] }, l[1])); });
    if (LAYOUTS[kind].some(function (l) { return l[0] === current; })) select.value = current;
    $("payment-wrap").hidden = kind !== "receipt";
    var names = { invoice: "invoice", quote: "quote", estimate: "estimate", proforma: "proforma invoice", receipt: "receipt" };
    $("make").textContent = "Make " + names[$("doc-type").value] + " PDF";
  }

  function partyLines(p) {
    var out = [];
    if (p.name) out.push(el("strong", {}, p.name));
    if (p.address) p.address.split("\n").forEach(function (l) { out.push(el("span", {}, l)); });
    if (p.email) out.push(el("span", {}, p.email));
    if (p.phone) out.push(el("span", {}, p.phone));
    if (p.tax_id) out.push(el("span", {}, "Tax ID " + p.tax_id));
    return out;
  }

  function renderSeller() {
    var view = $("seller-view");
    var lines = partyLines(state.seller || {});
    view.replaceChildren.apply(view, lines.length ? lines : [el("span", { className: "muted" }, "Add your business name.")]);
    var s = state.seller || {};
    $("seller-name").value = s.name || "";
    $("seller-address").value = s.address || "";
    $("seller-email").value = s.email || "";
    $("seller-phone").value = s.phone || "";
    $("seller-tax-id").value = s.tax_id || "";
  }

  function renderBuyer() {
    var b = MAP.buyerFrom(state.ctx).buyer;
    var view = $("buyer-view");
    var lines = partyLines(b);
    view.replaceChildren.apply(view, lines.length ? lines : [el("span", { className: "muted" }, "No account or contact on this record.")]);
  }

  function renderKey() {
    var status = state.apiKey ? (state.keySource === "crm" ? "saved for this CRM account" : "saved in this browser") : "not added yet";
    $("key-status").textContent = "(" + status + ")";
    $("key-remove").hidden = !state.apiKey;
    $("api-key").value = "";
    $("api-key").placeholder = state.apiKey ? "Key ending in " + state.apiKey.slice(-4) : "Paste your API key";
  }

  function currentOptions() {
    return {
      docType: $("doc-type").value,
      layout: $("layout").value,
      taxMode: state.taxMode,
      zipRate: $("zip-rate").value,
      seller: state.seller,
      notes: $("notes").value,
      paymentMethod: $("payment-method").value
    };
  }

  function renderLines(mapped, totals) {
    var body = $("lines-body");
    body.replaceChildren();
    var cur = mapped.request.currency;
    mapped.request.items.forEach(function (it, i) {
      var amount = totals && totals.lines && totals.lines[i] ? totals.lines[i].amount : it.quantity * it.unit_price - (it.discount || 0);
      var tax = it.tax_rate ? it.tax_rate + "%" : it.taxable === false ? "none" : mapped.request.tax_rate ? mapped.request.tax_rate + "%" : "";
      body.appendChild(el("tr", {}, [
        el("td", {}, it.description),
        el("td", { className: "num" }, String(it.quantity)),
        el("td", { className: "num" }, M.formatMoney(it.unit_price, cur)),
        el("td", { className: "num" }, it.discount ? M.formatMoney(it.discount, cur) : ""),
        el("td", { className: "num" }, tax),
        el("td", { className: "num" }, M.formatMoney(amount, cur))
      ]));
    });
  }

  function renderTotals(mapped, data) {
    var dl = $("totals");
    dl.replaceChildren();
    var note = $("totals-note");
    note.textContent = "";
    if (!data) return;
    var t = data.totals || {};
    var cur = t.currency || mapped.request.currency;
    function row(label, value, strong) {
      dl.appendChild(el("dt", strong ? { className: "strong" } : {}, label));
      dl.appendChild(el("dd", strong ? { className: "strong" } : {}, M.formatMoney(value, cur)));
    }
    row("Subtotal", t.subtotal);
    if (t.discount) row("Discount", -t.discount);
    (t.taxes || []).forEach(function (x) { row(x.label + " " + x.rate + "%", x.amount); });
    if (t.shipping) row("Shipping", t.shipping);
    row("Total", t.total, true);
    var compare = mapped.crmTotal !== null && (mapped.taxMode === "crm" || (mapped.taxMode === "none" && !mapped.hasCrmTax));
    if (compare && Math.abs(M.roundMoney(mapped.crmTotal, cur) - M.roundMoney(t.total, cur)) >= 0.005) {
      note.textContent = "Zoho CRM shows a total of " + M.formatMoney(mapped.crmTotal, cur) + ". The difference comes from rounding or from the order of discount and tax. Check the lines before you send the PDF.";
    } else if (compare) {
      note.textContent = "Matches the total in Zoho CRM.";
    }
  }

  /* ---------- totals (free, no key) ---------- */

  var totalsTimer = null;
  function refresh() {
    clearTimeout(totalsTimer);
    totalsTimer = setTimeout(checkTotals, 300);
  }

  function checkTotals() {
    var mapped = MAP.buildRequest(state.ctx, currentOptions());
    state.mapped = mapped;
    renderLines(mapped, null);
    banner(mapped.warnings.join(" "), mapped.warnings.length ? "warn" : "");
    var seq = ++state.totalsSeq;
    apiJson("POST", mapped.path + "/totals", { body: MAP.totalsBody(mapped.request) })
      .then(function (data) {
        if (seq !== state.totalsSeq) return;
        state.totals = data;
        renderLines(mapped, data);
        renderTotals(mapped, data);
      })
      .catch(function (err) {
        if (seq !== state.totalsSeq) return;
        renderTotals(mapped, null);
        banner(err.message, "error");
      });
  }

  /* ---------- sales tax by ZIP (free, no key) ---------- */

  function cachedZip(zip) {
    try {
      var raw = JSON.parse(localGet("receiptedit_zip_" + zip) || "null");
      if (raw && Date.now() - raw.at < ZIP_CACHE_MS) return raw.data;
    } catch (e) { /* ignore */ }
    return null;
  }

  function lookupZip(zip, suggestOnly) {
    var clean = MAP.usZip(zip, "");
    if (!clean) {
      $("zip-info").textContent = "Type a 5-digit US ZIP code.";
      return Promise.resolve();
    }
    $("zip-info").textContent = "Looking up " + clean + "...";
    var cached = cachedZip(clean);
    var p = cached ? Promise.resolve(cached) : apiJson("GET", "/sales-tax/zip/" + clean).then(function (data) {
      localSet("receiptedit_zip_" + clean, JSON.stringify({ at: Date.now(), data: data }));
      return data;
    });
    return p.then(function (data) {
      state.zipInfo = data;
      var where = data.rates && data.rates[0] && data.rates[0].jurisdiction ? data.rates[0].jurisdiction : data.state;
      $("zip-rate").value = String(data.rate_pct);
      $("zip-info").textContent = data.rate_pct + "% in " + where + (data.mixed ? " (this ZIP spans more than one rate)" : "") + ". Estimate, rates as of " + data.rates_as_of + ".";
      if (suggestOnly && state.taxMode !== "zip") $("zip-info").textContent += " Pick US sales tax to use it.";
      if (state.taxMode === "zip") refresh();
    }).catch(function (err) {
      $("zip-info").textContent = err.message;
    });
  }

  /* ---------- settings ---------- */

  function saveSettings(seller) {
    var json = JSON.stringify({ seller: seller || null });
    return setOrgVariable(CONFIG.settingsVariable, json).then(function () { return "crm"; }).catch(function () {
      localSet("receiptedit_settings", json);
      return "browser";
    });
  }

  function saveKey(key) {
    return setOrgVariable(CONFIG.keyVariable, key).then(function () {
      localSet("receiptedit_api_key", "");
      return "crm";
    }).catch(function () {
      localSet("receiptedit_api_key", key);
      return "browser";
    });
  }

  /* ---------- making the PDF ---------- */

  function makePdf() {
    if (!state.apiKey) {
      $("key-panel").open = true;
      $("api-key").focus();
      banner("Add your free ReceiptEdit API key first. Previews and totals work without it.", "warn");
      return Promise.resolve();
    }
    var mapped = MAP.buildRequest(state.ctx, currentOptions());
    if (!mapped.request.seller.name) {
      banner("Add your business name under From first.", "error");
      return Promise.resolve();
    }
    var body = Object.assign({}, mapped.request, { output: "file", save_to_history: $("history").checked });
    var button = $("make");
    button.disabled = true;
    $("make-status").textContent = "Making the PDF...";
    $("result").hidden = true;
    banner("");
    var orgId = (state.ctx.org && (state.ctx.org.zgid || state.ctx.org.id)) || "";
    return sha256Hex([orgId, state.entity, state.id, JSON.stringify(body)].join("|"))
      .then(function (hash) {
        return apiCall("POST", mapped.path, { body: body, key: state.apiKey, idempotencyKey: "zohocrm-" + hash.slice(0, 40), binary: true });
      })
      .then(function (res) {
        var disposition = res.headers.get("content-disposition") || "";
        var m = /filename="([^"]+)"/.exec(disposition);
        var fileName = (m ? m[1] : mapped.request.number + ".pdf").replace(/[\\/:*?"<>|]+/g, "-");
        var remaining = res.headers.get("x-ratelimit-remaining-month");
        return res.blob().then(function (blob) { return { blob: blob, fileName: fileName, remaining: remaining }; });
      })
      .then(function (out) {
        if (state.lastUrl) URL.revokeObjectURL(state.lastUrl);
        state.lastUrl = URL.createObjectURL(out.blob);
        var link = $("download");
        link.href = state.lastUrl;
        link.setAttribute("download", out.fileName);
        link.textContent = "Download " + out.fileName;
        var parts = ["PDF ready: " + out.fileName + "."];
        if (out.remaining !== null && out.remaining !== "") parts.push(out.remaining + " free documents left this month.");
        var attach = $("attach").checked
          ? ZOHO.CRM.API.attachFile({ Entity: state.entity, RecordID: state.id, File: { Name: out.fileName, Content: out.blob } })
            .then(function () { parts.splice(1, 0, "It is attached to this record."); })
            .catch(function () { parts.splice(1, 0, "It could not be attached to this record (check that you can edit it), but you can download it."); })
          : Promise.resolve();
        return attach.then(function () {
          $("result-note").textContent = parts.join(" ");
          $("result").hidden = false;
        });
      })
      .catch(function (err) {
        banner(err.message || "Something went wrong.", "error");
      })
      .then(function () {
        button.disabled = false;
        $("make-status").textContent = "";
      });
  }

  /* ---------- events ---------- */

  function bind() {
    $("doc-type").addEventListener("change", function () { fillLayouts(); refresh(); });
    $("layout").addEventListener("change", refresh);
    $("notes").addEventListener("input", refresh);
    $("payment-method").addEventListener("input", refresh);
    Array.prototype.forEach.call(document.querySelectorAll('input[name="tax-mode"]'), function (r) {
      r.addEventListener("change", function () {
        state.taxMode = r.value;
        if (r.value === "zip" && !$("zip-rate").value && $("zip").value) lookupZip($("zip").value, false);
        refresh();
      });
    });
    $("zip-lookup").addEventListener("click", function () {
      state.taxMode = "zip";
      $("tax-zip").checked = true;
      lookupZip($("zip").value, false);
    });
    $("zip").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); $("zip-lookup").click(); }
    });
    $("zip-rate").addEventListener("input", function () {
      state.taxMode = "zip";
      $("tax-zip").checked = true;
      refresh();
    });
    $("edit-seller").addEventListener("click", function () {
      $("seller-form").hidden = !$("seller-form").hidden;
    });
    $("seller-form").addEventListener("submit", function (e) {
      e.preventDefault();
      state.seller = {
        name: M.clip($("seller-name").value, 100),
        address: M.clipLines($("seller-address").value.split(/\r?\n/)),
        email: M.clip($("seller-email").value, 254),
        phone: M.clip($("seller-phone").value, 40),
        tax_id: M.clip($("seller-tax-id").value, 60)
      };
      saveSettings(state.seller).then(function (where) {
        banner(where === "crm" ? "Business details saved for this CRM account." : "Business details saved in this browser.", "ok");
      });
      $("seller-form").hidden = true;
      renderSeller();
      refresh();
    });
    $("seller-reset").addEventListener("click", function () {
      state.seller = MAP.sellerFromOrg(state.ctx.org);
      saveSettings(null);
      $("seller-form").hidden = true;
      renderSeller();
      refresh();
    });
    $("key-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var key = $("api-key").value.trim();
      if (!key) return;
      saveKey(key).then(function (where) {
        state.apiKey = key;
        state.keySource = where;
        renderKey();
        banner(where === "crm" ? "API key saved for this CRM account." : "API key saved in this browser only.", "ok");
      });
    });
    $("key-remove").addEventListener("click", function () {
      saveKey("").then(function () {
        state.apiKey = "";
        state.keySource = "";
        localSet("receiptedit_api_key", "");
        renderKey();
      });
    });
    $("make").addEventListener("click", makePdf);
  }

  bind();
  if (!ZOHO || !ZOHO.embeddedApp) {
    $("loading").textContent = "Open this page from Zoho CRM. It needs the Zoho CRM widget SDK.";
    return;
  }
  ZOHO.embeddedApp.on("PageLoad", onPageLoad);
  ZOHO.embeddedApp.init();
})();
