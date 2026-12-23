/* Money helpers. No dependencies. Works as a browser script (window.ReceiptEditMoney) and in Node (require). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ReceiptEditMoney = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** Decimal places for an ISO 4217 code (JPY 0, KWD 3, most 2). Unknown codes fall back to 2. */
  function currencyDigits(code) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency: String(code || "USD").toUpperCase() })
        .resolvedOptions().maximumFractionDigits;
    } catch (e) {
      return 2;
    }
  }

  /** Rounds to the currency's minor unit, half away from zero, without binary float drift. */
  function roundMoney(amount, code) {
    var n = Number(amount);
    if (!isFinite(n)) return 0;
    var factor = Math.pow(10, currencyDigits(code || "USD"));
    var rounded = Math.round(Number((Math.abs(n) * factor).toPrecision(12))) / factor;
    return n < 0 ? -rounded : rounded;
  }

  /** A finite number or the fallback. Accepts numbers and numeric strings only. */
  function num(value, fallback) {
    if (fallback === undefined) fallback = 0;
    if (typeof value === "number") return isFinite(value) ? value : fallback;
    if (typeof value === "string" && value.trim() !== "") {
      var n = Number(value.replace(/,/g, ""));
      return isFinite(n) ? n : fallback;
    }
    return fallback;
  }

  /** A valid 3-letter currency code, upper case, or the fallback. */
  function currencyCode(value, fallback) {
    if (fallback === undefined) fallback = "USD";
    var code = String(value || "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return fallback;
    try {
      new Intl.NumberFormat("en", { style: "currency", currency: code });
      return code;
    } catch (e) {
      return fallback;
    }
  }

  /** Formats an amount for the screen, for example "$1,234.50". */
  function formatMoney(amount, code) {
    var c = currencyCode(code, "USD");
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(Number(amount) || 0);
    } catch (e) {
      return c + " " + (Number(amount) || 0).toFixed(2);
    }
  }

  /** Cuts text to a maximum length (the API refuses longer fields) and trims it. */
  function clip(value, max) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).replace(/\s+$/, "") + "." : text;
  }

  /** Multi-line text (addresses): at most maxLines lines and max characters. */
  function clipLines(lines, max, maxLines) {
    if (max === undefined) max = 300;
    if (maxLines === undefined) maxLines = 6;
    var kept = lines.map(function (l) { return String(l == null ? "" : l).replace(/\s+/g, " ").trim(); })
      .filter(Boolean).slice(0, maxLines);
    var text = kept.join("\n");
    return text.length > max ? text.slice(0, max).replace(/\s+$/, "") : text;
  }

  return { currencyDigits: currencyDigits, roundMoney: roundMoney, num: num, currencyCode: currencyCode, formatMoney: formatMoney, clip: clip, clipLines: clipLines };
});
