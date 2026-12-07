// ── The server's public address (builder item 549) ──
// Every published site and every link in an email names the server by an address: a site's forms,
// booking, reviews and visit counter, an email's unsubscribe link, open pixel, images and logo, a
// document's link and a calendar feed. It was the database project's own (SUPABASE_URL), so if that
// project were ever lost and rebuilt, every client site would need publishing again and the links in
// emails already sent would stop working. Each of them now takes its address from here:
// PUBLIC_API_BASE when it is set to an address the studio owns (an https origin, nothing after the
// host, e.g. https://api.davisdigitalstudio.com, a Supabase custom domain in front of the project),
// else SUPABASE_URL as before. A custom domain keeps Cloudflare in front of the server, so the address
// each visitor came from still reaches the limits (lib/host_ip.ts). docs/RUN-SHEET.md, "The server's
// public address", says how to move it. Calls the server makes to itself and to the database keep
// SUPABASE_URL.

/** The origin public links and published sites use for the server. Never ends in a slash. */
export function publicBase(): string {
  const own = String(Deno.env.get('PUBLIC_API_BASE') || '').trim().replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(own)) return own;
  return String(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
}
