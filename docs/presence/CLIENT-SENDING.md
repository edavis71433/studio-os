# Clients' websites and email: who sends it

Builder item 533. Every email from a client's website used to go out from the studio's own
address, with one standing at the email service and one monthly allowance. One client who
imports an old list could get email paused for every client, including sign-in codes and the
studio's own invoices. A salon's customer also saw a web studio's address under the salon's name.

This page says what Studio OS does now, what turns on the next step, and the way to a client
sending from its own domain.

## What it does now

- **The business's own name.** Mail a client's website sends to its customers carries the
  business's name as the sender: booking confirmations, the "we got your message" note,
  review requests, list welcomes, follow-ups and updates.
- **Its own replies.** A reply goes to the business. With the reply domain set up
  (`RESEND_INBOUND_DOMAIN`) it lands in that business's Messages. Without it, it goes to the
  business's own email address from Business details, else its owner's. It goes to the
  platform's mailbox only when the business has no email address at all.
- **The studio stays the sender of record.** The address in the From line is always one of
  the studio's, on a domain the studio has verified at the email service, so delivery keeps
  working while the business's name is what the customer sees.
- **Counted.** Every email the server sends is counted by whose it is: the platform's own,
  a studio's own business mail, or a client's website. Health shows the month against the
  plan's allowance and asks for a look at 80%. The count is what Studio OS sends; the sign-in
  service's own emails aren't in it. `EMAIL_MONTH_ALLOWANCE` sets the allowance if the plan
  isn't 50,000 a month.

## The next step: a sending address kept for clients' websites

This keeps a client's bad day away from the studio's invoices and sign-in codes at the
mailbox companies, which judge mail by the domain it is signed for.

1. At the email service, add a sending domain of the studio's own that is only for clients'
   websites, for example `sites.davisdigitalstudio.com`.
2. Add the records the email service shows for it at the domain company: usually three,
   for signing, for bounces and for the sending policy.
3. Wait until the email service shows the domain as verified.
4. Set `CLIENT_EMAIL_FROM` on the server to an address on it, for example
   `hello@sites.davisdigitalstudio.com`.

From then on, a client's website sends from that address, still in the business's own name.
The studio's own mail, its proposals, invoices and reports, keeps the studio's address. Until
the email service shows the new domain as verified, nothing changes: the server checks before
it uses it, so setting it early can't stop an email. Settings shows which address clients'
websites send from.

Steps 1 to 3 change the email service and the studio's domain records, so they are Eric's.

A separate account at the email service would also give clients' websites their own allowance
and their own standing there. That is a bigger step and isn't built.

## Later: a client's own domain

The aim is a salon's mail coming from `hello@thesalon.com`.

1. The studio adds the client's domain at the email service.
2. The client, or the studio for them, adds the records it shows at the client's domain company.
3. Once the email service shows it verified, that website's mail goes from the client's own
   address. Until then, from the clients' sending address above.

What Studio OS would need for this: a place on the client's website to keep its own sending
address, the same "is it verified" check before every use, and Settings saying where the
client's mail goes out from. The send point already picks the address in one place,
`sendingAddressFor` in `supabase/functions/presence/lib/sender.ts`, so a client's own address
fits in there. When a client leaves, the client takes the domain with them, and their mail
keeps working from their own account.
