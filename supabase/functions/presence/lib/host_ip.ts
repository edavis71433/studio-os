// ── The caller's internet address, as the host reports it (sales item 240) ─────────
// A signing certificate prints the internet address a yes came from (sales item 184). It was the
// first entry of x-forwarded-for (lib/ratelimit.ts clientIp), a line the signer's own software can
// write: a signer could plant any address, and it would print on the certificate as theirs.
//
// The host reports the address itself. Every request reaches the function through Cloudflare,
// which sets cf-connecting-ip to the address that connected to it and overwrites whatever the
// caller sent under that name, and the platform passes the same address on as x-real-ip. Read from
// the function's own request logs on Dec 6 2026 (names and counts only): 2,213 of 2,213 requests
// in a day carried both, never empty, never a list, and always the same. So the certificate takes
// that, and never x-forwarded-for. With neither (a local test), the address is not known.
// Small on purpose: the signing routes load it when a yes is kept.

/** One address as the host wrote it: one value, no list, at most 64 characters. Pure. */
const one = (v: string | null): string => {
  const s = String(v || '').trim();
  return s && !s.includes(',') && !/\s/.test(s) && s.length <= 64 ? s : '';
};

/** The address that connected, as Cloudflare and the platform report it; '' when neither did. Pure. */
export function hostIp(req: Request): string {
  return one(req.headers.get('cf-connecting-ip')) || one(req.headers.get('x-real-ip'));
}
