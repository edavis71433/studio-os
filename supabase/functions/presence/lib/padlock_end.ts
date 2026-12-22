// ── When the padlock of a website on its own host ends (builder item 947) ───────────────────────
// The company that hosts the website renews it. When that hasn't happened, visitors meet a warning in place of the
// website, and nobody here knew before that day. The end is on the certificate a website hands every visitor before
// anything is private, so the daily domain round reads it there: it says hello as a browser does, reads the certificate
// and hangs up. No page is asked for. What can't be read is null, and then nothing is said about it.
// Loads with the round, never when the server wakes.
import { ipBlocked } from '../../_shared/tools/url_guard.ts';
import { dnsLookup } from './domain_health.ts';

/** One made for less time than this is renewed in its own last two weeks as a matter of course, so its end warns of nothing. */
const LONG_DAYS = 60;
/** For the tests: how the website is reached, and how long it gets to answer. */
export const padlockDeps = { connect: (o: { hostname: string; port: number }): Promise<Deno.Conn> => Deno.connect(o), waitMs: 5000 };

const u16 = (n: number) => [n >> 8, n & 255];
const list = (words: number[]) => [...u16(words.length * 2), ...words.flatMap(u16)];
/** The hello of a browser that knows no newer way than TLS 1.2, the last one in which the certificate is sent in the clear. Pure but for its random part. */
function hello(host: string): Uint8Array {
  const name = [...new TextEncoder().encode(host)], part = (kind: number, body: number[]) => [...u16(kind), ...u16(body.length), ...body];
  const parts = [
    ...part(0, [...u16(name.length + 3), 0, ...u16(name.length), ...name]),   // which website: one machine holds many
    ...part(10, list([0x1d, 0x17, 0x18])), ...part(11, [1, 0]), ...part(23, []), ...part(0xff01, [0]),
    ...part(13, list([0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601, 0x0201])),
  ];
  const suites = list([0xc02b, 0xc02f, 0xc02c, 0xc030, 0xcca9, 0xcca8, 0xc009, 0xc013, 0xc00a, 0xc014, 0x9c, 0x9d, 0x2f, 0x35]);
  const body = [3, 3, ...crypto.getRandomValues(new Uint8Array(32)), 0, ...suites, 1, 0, ...u16(parts.length), ...parts];
  return Uint8Array.from([22, 3, 1, ...u16(body.length + 4), 1, 0, ...u16(body.length), ...body]);
}

/** The website's own certificate out of its answer; null when it won't speak this way, hangs up, or says more than an answer holds. */
async function certificate(conn: { read(into: Uint8Array): Promise<number | null> }): Promise<Uint8Array | null> {
  const got: number[] = [], into = new Uint8Array(16384);
  while (got.length < 65536) {
    const n = await conn.read(into);
    if (n === null) return null;
    got.push(...into.subarray(0, n));
    const said: number[] = [];   // what the records so far carry, put together: one message may be cut over several
    for (let at = 0; at + 5 <= got.length; at += 5 + got[at + 3] * 256 + got[at + 4]) {
      if (got[at] !== 22) return null;
      said.push(...got.slice(at + 5, at + 5 + got[at + 3] * 256 + got[at + 4]));
    }
    for (let at = 0; at + 10 <= said.length; at += 4 + said[at + 1] * 65536 + said[at + 2] * 256 + said[at + 3]) {
      if (said[at] !== 11) continue;
      const end = at + 10 + said[at + 7] * 65536 + said[at + 8] * 256 + said[at + 9];   // the first in the list is the website's own
      if (said.length >= end) return Uint8Array.from(said.slice(at + 10, end));
    }
  }
  return null;
}

type Piece = { kind: number; from: number; to: number };
/** The piece of a certificate that starts at `at`. Throws where there is none. */
function piece(b: Uint8Array, at: number): Piece {
  let from = at + 2, len = b[at + 1];
  if (len > 127) { const n = len - 128; len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[from++]; }
  if (!(from + len <= b.length)) throw new Error('not a certificate');
  return { kind: b[at], from, to: from + len };
}
/** From when until when a certificate counts, as ISO moments. Throws on what isn't one. Pure. */
export function certificateDays(b: Uint8Array): { from: string; until: string } {
  const signed = piece(b, piece(b, 0).from), first = piece(b, signed.from);
  let at = first.kind === 0xa0 ? first.to : signed.from;   // its version, when it says one
  for (let i = 0; i < 3; i++) at = piece(b, at).to;        // its number, how it was signed, who gave it
  const start = piece(b, piece(b, at).from), end = piece(b, start.to);
  const moment = (p: Piece) => {
    const s = String.fromCharCode(...b.subarray(p.from, p.to));
    const m = `${p.kind === 0x17 ? (Number(s.slice(0, 2)) < 50 ? '20' : '19') : ''}${s}`.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/);
    if (!m) throw new Error('not a certificate');
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  };
  return { from: moment(start), until: moment(end) };
}
/** Is it this website's, by its name or a "*." above it? A machine that doesn't hold the website hands out another's. Pure. */
export function certificateNames(b: Uint8Array, host: string): boolean {
  let text = ''; for (const c of b) text += String.fromCharCode(c);
  return [host, `*${host.slice(host.indexOf('.'))}`].some((n) => text.includes(String.fromCharCode(0x82, n.length) + n));
}

/** When this website's padlock ends, or null when it can't be read, isn't this website's, or is one made for a short time. Never throws. */
export async function padlockEnd(host: string): Promise<string | null> {
  let conn: Deno.Conn | null = null, over = false, timer = 0;
  const work = async (): Promise<string | null> => {
    // the address looked up here is the one it goes to, so a public name can't lead to a machine inside
    const at = (await dnsLookup(host, 'A')).filter((ip) => /^\d+(\.\d+){3}$/.test(ip));
    if (over || !at.length || at.some(ipBlocked)) return null;
    const c = await padlockDeps.connect({ hostname: at[0], port: 443 });
    if (over) { c.close(); return null; }
    conn = c;
    await c.write(hello(host));
    const cert = await certificate(c);
    if (!cert || !certificateNames(cert, host)) return null;
    const { from, until } = certificateDays(cert);
    return Date.parse(until) - Date.parse(from) >= LONG_DAYS * 86_400_000 ? until : null;
  };
  try {
    return await Promise.race([work(), new Promise<null>((r) => { timer = setTimeout(() => r(null), padlockDeps.waitMs) as unknown as number; })]);
  } catch { return null; } finally {
    over = true; clearTimeout(timer);
    try { (conn as Deno.Conn | null)?.close(); } catch { /* it had hung up */ }
  }
}
