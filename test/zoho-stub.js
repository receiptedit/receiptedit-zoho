/* Stand-in for the Zoho CRM widget SDK (ZohoEmbededAppSDK.min.js) used by the browser smoke test.
   It answers only the calls the widget makes and records them in window.__zohoCalls. */
"use strict";

function stubSource(scenario) {
  return `(function () {
  var sc = ${JSON.stringify(scenario)};
  var calls = window.__zohoCalls = [];
  var vars = sc.vars || {};
  var handlers = {};
  function later(value, fail) {
    return new Promise(function (resolve, reject) { setTimeout(function () { fail ? reject(value) : resolve(value); }, 5); });
  }
  window.ZOHO = {
    embeddedApp: {
      on: function (ev, fn) { handlers[ev] = fn; },
      init: function () { setTimeout(function () { handlers.PageLoad && handlers.PageLoad(sc.pageLoad); }, 10); return later(true); }
    },
    CRM: {
      API: {
        getRecord: function (a) {
          calls.push({ fn: "getRecord", Entity: a.Entity, RecordID: a.RecordID });
          var rec = sc.records[a.Entity + ":" + a.RecordID];
          return later(rec ? { data: [rec] } : { data: [] });
        },
        getOrgVariable: function (name) {
          calls.push({ fn: "getOrgVariable", name: name });
          return later(vars[name] ? { Success: { Content: vars[name] } } : { Error: { Content: "Variable not found" } });
        },
        attachFile: function (a) {
          var c = { fn: "attachFile", Entity: a.Entity, RecordID: a.RecordID, Name: a.File && a.File.Name, size: a.File && a.File.Content && a.File.Content.size, type: a.File && a.File.Content && a.File.Content.type };
          calls.push(c);
          return sc.attachFail ? later({ code: "NO_PERMISSION" }, true) : later({ data: [{ code: "SUCCESS", details: { id: "att1" } }] });
        }
      },
      CONFIG: {
        getOrgInfo: function () { calls.push({ fn: "getOrgInfo" }); return later({ org: [sc.org] }); }
      },
      UI: {
        Resize: function (o) { calls.push({ fn: "Resize", width: o.width, height: o.height }); return later(true); }
      },
      CONNECTOR: {
        invokeAPI: function (name, data) {
          calls.push({ fn: "invokeAPI", name: name, apiname: data.apiname, value: data.value });
          if (sc.connectorFail) return later({ code: "FAILED" }, true);
          vars[data.apiname] = data.value;
          return later({ status_code: 200, response: "{\\"status\\":\\"success\\"}" });
        }
      }
    }
  };
})();`;
}

module.exports = { stubSource };
