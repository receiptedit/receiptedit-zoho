/* Sample Zoho CRM records. Fictional businesses only. Grand totals follow Zoho CRM's own math. */
"use strict";

const org = {
  company_name: "Northwind Studio",
  street: "120 Harbor Way",
  city: "Seattle",
  state: "WA",
  zip: "98101",
  country: "United States",
  primary_email: "billing@northwind.example",
  phone: "+1 206 555 0142",
  website: "northwind.example",
  iso_code: "USD",
  zgid: "700000001"
};

const account = {
  id: "4100000000001",
  Account_Name: "Contoso Ltd",
  Billing_Street: "350 Fifth Avenue",
  Billing_City: "New York",
  Billing_State: "NY",
  Billing_Code: "10118",
  Billing_Country: "USA"
};

const contact = {
  id: "4100000000002",
  Full_Name: "Alex Rivera",
  Email: "accounts@contoso.example",
  Mailing_Zip: "10118",
  Mailing_Country: "United States"
};

/* Quote in the CRM API v2 shape with line taxes, a record discount and an adjustment.
   Line 1: 2 x 500 - 50 = 950, tax 8.875% = 84.31. Line 2: 1 x 120, tax 10.65.
   Sub_Total 1164.96 (Zoho adds line tax into Sub_Total), Discount 20, Adjustment 5, Grand_Total 1149.96. */
const quoteV2 = {
  id: "4100000000123456",
  Subject: "Website refresh",
  Quote_Number: "QT-1042",
  Account_Name: { name: "Contoso Ltd", id: account.id },
  Contact_Name: { name: "Alex Rivera", id: contact.id },
  Currency: "USD",
  Valid_Till: "2027-01-31",
  Billing_Street: "350 Fifth Avenue",
  Billing_City: "New York",
  Billing_State: "NY",
  Billing_Code: "10118",
  Billing_Country: "USA",
  Terms_and_Conditions: "Valid for 30 days.",
  Product_Details: [
    { product: { name: "Design sprint", id: "p1" }, quantity: 2, list_price: 500, Discount: 50, total: 1000, total_after_discount: 950, Tax: 84.31, net_total: 1034.31, line_tax: [{ name: "Sales Tax", percentage: 8.875, value: 84.31 }] },
    { product: { name: "Hosting setup", id: "p2" }, quantity: 1, list_price: 120, Discount: 0, total: 120, total_after_discount: 120, Tax: 10.65, net_total: 130.65, line_tax: [{ name: "Sales Tax", percentage: 8.875, value: 10.65 }] }
  ],
  Sub_Total: 1164.96,
  Discount: 20,
  Tax: 0,
  Adjustment: 5,
  Grand_Total: 1149.96
};

/* Invoice in the CRM API v4+ shape with one record level tax (7%) and a record discount.
   Lines 3 x 40 + 1 x 80 = 200, Discount 15, tax 7% of 185 = 12.95, Grand_Total 197.95. */
const invoiceV4 = {
  id: "4100000000654321",
  Subject: "December support",
  Invoice_Number: "INV-2207",
  Account_Name: { name: "Contoso Ltd", id: account.id },
  Currency: "USD",
  Invoice_Date: "2026-12-20",
  Due_Date: "2027-01-19",
  Billing_Street: "350 Fifth Avenue",
  Billing_City: "New York",
  Billing_State: "NY",
  Billing_Code: "10118",
  Billing_Country: "USA",
  Shipping_Street: "1 Dock Road",
  Shipping_City: "Newark",
  Shipping_State: "NJ",
  Shipping_Code: "07114",
  Shipping_Country: "USA",
  Invoiced_Items: [
    { Product_Name: { name: "Support hours", id: "p3" }, Quantity: 3, List_Price: 40, Discount: 0, Tax: 0, Total: 120 },
    { Product_Name: { name: "On-site visit", id: "p4" }, Quantity: 1, List_Price: 80, Discount: 0, Tax: 0, Total: 80 }
  ],
  Line_Tax: [{ name: "VAT", percentage: 7, value: 12.95 }],
  Sub_Total: 200,
  Discount: 15,
  Tax: 12.95,
  Adjustment: 0,
  Grand_Total: 197.95
};

/* Deal: no products, only an amount. Account in Seattle for the ZIP test. */
const deal = {
  id: "4100000000777777",
  Deal_Name: "Brand workshop",
  Amount: 1250,
  Currency: "USD",
  Account_Name: { name: "Contoso Ltd", id: "4100000000009" },
  Contact_Name: { name: "Alex Rivera", id: contact.id }
};

const dealAccount = {
  id: "4100000000009",
  Account_Name: "Contoso Ltd",
  Billing_Street: "400 Pine Street",
  Billing_City: "Seattle",
  Billing_State: "WA",
  Billing_Code: "98101-2034",
  Billing_Country: "United States"
};

/* Sales tax answer for 98101 in the shape of GET /api/v1/sales-tax/zip/98101 (used only by the UI smoke test). */
const zip98101 = {
  zip: "98101",
  state: "Washington",
  state_code: "WA",
  rate_pct: 10.55,
  rates: [{ combined_rate_pct: 10.55, state_rate_pct: 6.5, local_rate_pct: 4.05, jurisdiction: "Washington; Seattle (King County)" }],
  mixed: false,
  accuracy: "estimate",
  rates_as_of: "2026-12-19"
};

module.exports = { org, account, contact, quoteV2, invoiceV4, deal, dealAccount, zip98101 };
