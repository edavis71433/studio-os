# Davis Digital Studio — Owner Setup Runbooks

The set-up steps that happen outside the code. The numbers start at 3, the way other
notes name these steps.

---

## 3. Google Business Profile for Davis Digital Studio

Why it matters: a studio that helps clients show up on Google should show up there
itself. The same steps serve each client later.

Steps:
1. Go to google.com/business and create a profile for Davis Digital Studio.
2. Service-area business: set the service area to LA + remote/US.
3. Category: "Website designer" (and add "Marketing agency" / "Internet marketing service").
4. Add: logo, a few portfolio images, hours, phone, your site URL, a short description
   in your voice.
5. Verify (Google will mail a code or offer video verification).
6. Get your first reviews: at each client launch, send them your
   direct review link and ask.

Direct review link: in your GBP dashboard, "Ask for reviews" gives you a short link.
Save it; it's the one you paste into the testimonial email.

Time: 30 minutes to set up, plus verification wait.

---

## 4. Stripe Invoicing (upgrade from raw payment links)

Why it matters: a raw Stripe payment link has no invoice number, no amount tied to a
specific invoice, and no automatic "paid" status. Stripe's own Invoicing emails a
real invoice, takes the payment, sends the receipt, and marks it paid.

Steps:
1. In your Stripe dashboard, go to Invoices (or Billing → Invoices).
2. Create a customer for each client (name, email).
3. Create an invoice: line items (e.g. "Deposit, 50%"), amount, due date.
4. Turn on automatic receipts and payment reminders in Settings.
5. Send the invoice. Stripe emails it; the client pays in the invoice itself.
6. In the portal, instead of a per-invoice Stripe payment link, you can link to the
   Stripe-hosted invoice URL, or just let Stripe's own emails carry it.
7. Set invoice numbering so they run in sequence (DDS-0001, DDS-0002...).

Time: 20 minutes to set up the first one, faster after.

---

## 5. Real e-signature for contracts (before the deposit)

Why it matters: a signed agreement before the deposit, stored with a timestamp, is the
main record. The portal acknowledgment can stay as a second one.

Steps:
1. Pick a free/cheap e-sign tool: Dropbox Sign (formerly HelloSign), PandaDoc, or
   Docusign all have free or low tiers that cover a solo studio's volume.
2. Upload your DEFAULT_CONTRACT (you already have the text in the admin panel) as a
   template with signature and date fields.
3. New client flow: send the agreement to e-sign FIRST. Only after it's signed do you
   send the deposit invoice and create the portal.
4. Save the signed PDF (the tool stores it; keep your own copy too).

Time: 30 minutes to set up the template once.

---

## 6. Uptime monitoring on every client site

Why it matters: a client's site going down before you notice is a trust disaster. You
should know before they do.

Steps:
1. Sign up at uptimerobot.com (free tier covers up to 50 monitors).
2. Add a monitor for each live client site (HTTP(s) check, 5-minute interval).
3. Set alert contacts to your email (and optionally SMS).
4. Add this as a line in your launch checklist so every new site gets monitored.

Time: 5 minutes per site.

---

## 7. Client infrastructure register

Why it matters: a lapsed domain can lose a client their entire site, sometimes
permanently. Keep one place that records who owns what and when it renews.

Make a simple sheet with one row per client:
- Client name
- Domain(s) and registrar
- Domain expiry date + auto-renew on/off
- Who owns the registrar account (client or you)
- SSL provider and renewal (or "auto via host")
- Hosting / platform
- Where credentials are stored (a password manager, never a plain sheet)
- Date the project launched

Set a calendar reminder 30 days before each domain expiry. State clearly in your
contract that domain ownership and renewal are the client's responsibility unless they
buy ongoing support.

Time: 10 minutes to build, 2 minutes per client.

---

## 8. Password manager for client credentials

Why it matters: client logins belong in a password manager, never in a spreadsheet or
in notes.

Steps:
1. Use a real password manager (Bitwarden has a solid free tier, 1Password is excellent paid).
2. Make a folder/collection per client.
3. Store: platform logins, registrar, analytics, any third-party tools.
4. Never put credentials in the client infrastructure sheet itself; the sheet just notes
   WHERE they live.

Time: ongoing, a minute per credential.
