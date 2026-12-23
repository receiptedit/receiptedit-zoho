# ReceiptEdit for Zoho CRM

Make a clean invoice, quote, estimate, proforma invoice or receipt PDF from a Zoho CRM record, and attach it to that record. Works on Deals, Quotes, Sales Orders and Invoices. US sales tax by ZIP code is built in.

ReceiptEdit is a free online receipt maker and invoice generator: https://receiptedit.com

![Quote with CRM taxes](listing/screenshot-1-quote.png)

## What it does

- Reads the open record: products with quantity, list price, discount and line taxes, the record discount, adjustment and taxes, the account or contact (name, email, billing and shipping address), the currency, the quote, sales order or invoice number, dates and terms.
- Deals without products become one line with the deal amount.
- Shows the lines and the totals before you make anything, and tells you when the total matches the grand total in Zoho CRM.
- Tax choices: the taxes already on the record, US sales tax for a ZIP code (the ZIP is taken from the billing or shipping address, the account or the contact; you can type any rate), or no tax.
- Your business details come from the CRM company profile. Edit them once and they are saved for everyone in the CRM account.
- Make PDF creates the document with your free ReceiptEdit API key, attaches it to the record (Attachments related list) and offers a download.
- Document types: invoice, quote, estimate, proforma invoice, receipt. Layouts: Classic or Modern for invoices, Thermal or Simple for receipts.

## Before you start

1. A Zoho CRM edition with widgets (Professional, Enterprise or Ultimate). See https://www.zoho.com/crm/developer/docs/widgets/
2. A free ReceiptEdit API key for making PDFs: sign in at https://receiptedit.com/account/developer and create a key. The free plan makes 300 documents a month, and each document carries a small "Made with ReceiptEdit" line. Previews, totals and sales tax lookups need no key.

## How to use

1. Install ReceiptEdit for Zoho CRM from Zoho Marketplace. When asked, paste your ReceiptEdit API key (you can also add it later inside the widget).
2. Open a Deal, Quote, Sales Order or Invoice and click the **ReceiptEdit** button (or open the ReceiptEdit related list).
3. Check the document type, the lines and the tax choice. For US customers, pick **US sales tax by ZIP code** to use the combined state and local rate.
4. Click **Make PDF**. The PDF is attached to the record and you can download it right away.

If the button is not on your layout, add it in Setup > Customization > Modules and Fields > the module > Links and Buttons, or ask your Zoho CRM administrator.

## Data and privacy

- While you look at the preview, the widget sends only the line items (product name, quantity, price, discount, tax rate), the currency and the document type to `https://receiptedit.com/api/v1/.../totals`, and the 5-digit ZIP code to `https://receiptedit.com/api/v1/sales-tax/zip/...`. No names, emails or addresses are sent for previews. These calls need no key, make no document and are not counted.
- When you click **Make PDF**, the document details shown in the widget (your business, the customer name, email and addresses, lines, notes and terms) are sent to ReceiptEdit to make the PDF. The PDF is returned to your browser and attached to the record in Zoho CRM. It is saved in your ReceiptEdit account history only if you tick "Keep a copy in my ReceiptEdit history".
- The API key and your business details are stored in the extension's Zoho CRM variables for your CRM account (or in this browser if your role cannot change them). Recently looked up ZIP rates are kept in the browser for 24 hours.
- No other services are called. The widget loads the Zoho CRM widget SDK from `live.zwidgets.com`.
- Privacy policy: https://receiptedit.com/privacy-policy. Terms: https://receiptedit.com/terms-and-conditions.

## Support

Email hello@receiptedit.com. Developer docs: https://receiptedit.com/developers

## For developers

```
crm-widget/            ZET project (zoho-extension-toolkit)
  plugin-manifest.json   {"service": "CRM"}
  app/widget.html        the widget (index page: /app/widget.html)
  app/js/config.js       API base and the custom variable names (receiptedit__api_key, receiptedit__settings)
  app/js/crm-map.js      record to API request mapping (pure, unit tested)
  app/js/money.js        rounding and formatting
  app/js/app.js          UI, Zoho CRM SDK calls, ReceiptEdit API calls
  server/index.js        local https server used by `zet run` (from the ZET template, MIT)
test/                  unit tests, live tests (free endpoints only), browser smoke test with a stand-in Zoho SDK
listing/               Marketplace icon, banners and screenshots
scripts/               dev certificate for `zet run`, banner maker
```

Build the upload package:

```
npm install -g zoho-extension-toolkit
cd crm-widget
zet validate
zet pack            # writes dist/crm-widget.zip
```

Run it locally against a Zoho CRM sandbox: `sh scripts/dev-cert.sh`, `cd crm-widget && npm install && zet run`, open https://127.0.0.1:5000/app/widget.html once and accept the certificate, then point an External widget at `https://127.0.0.1:5000/app/widget.html`. On macOS, port 5000 is used by AirPlay Receiver; turn it off in System Settings > General > AirDrop and Handoff while you test.

Tests:

```
npm test              # 17 unit tests for the mapping and money math
npm run test:live     # 4 calls to the free, no-key ReceiptEdit endpoints (totals and ZIP sales tax)
npm run smoke         # Playwright Chromium, stand-in Zoho SDK, every ReceiptEdit call answered locally
```

The widget uses these Zoho CRM JS SDK calls: `ZOHO.embeddedApp.on("PageLoad")`, `ZOHO.embeddedApp.init`, `ZOHO.CRM.API.getRecord`, `ZOHO.CRM.CONFIG.getOrgInfo`, `ZOHO.CRM.API.getOrgVariable`, `ZOHO.CRM.CONNECTOR.invokeAPI("crm.set")`, `ZOHO.CRM.API.attachFile` and `ZOHO.CRM.UI.Resize`.

## License

MIT. Made by ReceiptEdit.
