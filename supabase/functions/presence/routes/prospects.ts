// ── Prospects — the lead list (Semrush review, sales item 112, Nov 2026) ─────
// Semrush sells a Lead Finder; a studio here gets the same first step free:
// type a trade and a town, get real businesses (Google Places text search) with
// phone, website and address, each scored by a QUICK look at their website —
// no website scores highest, because that's the warmest gap a web studio fills.
// Tick the ones worth keeping; the saved list lives in presence_prospects.
// "→ Deal" starts at most one deal per prospect; "Draft a first email" only
// ever RETURNS words to copy — nothing on this surface sends email, ever.
//
//   POST /sales/prospects/discover  — search + quick score; saves nothing
//   GET  /sales/prospects           — the saved list
//   POST /sales/prospects           — save the ticked finds (dedupes)
//   PATCH /sales/prospects/:id      — status / notes
//   DELETE /sales/prospects/:id     — take one off the list (soft)
//   POST /sales/prospects/:id/convert — start the deal and its contact (once)
//   POST /sales/prospects/:id/draft — a first-email draft, never sent
//   GET  /sales/prospects/export    — the list as a CSV
//
// Needs a PLACES_KEY edge secret (a Google key with Places API (New) enabled);
// without it, discover answers places_not_configured and the page says who to ask.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { clearNotice } from '../lib/notice.ts';
import { rateAllow } from '../lib/ratelimit.ts';
import { toCsv } from '../lib/zip_csv.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from './estimates.ts';
import { dealEvent } from './sales.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { emailMatch } from '../lib/contact_email.ts';
import { townOf, addressParts } from '../lib/town.ts';
import { bareLetters } from '../../_shared/letters.ts';
import { businessKey, onSharedHost, pageKey, savedAlready } from '../lib/prospect_keys.ts';   // sales item 354
import { packNotes, ownAddress } from '../lib/pitch_notes.ts';
import { firstEmail, fillEmail, healthWord, reasonsOf } from '../lib/first_email.ts';   // sales item 255
import { appBase } from '../../_shared/app_url.ts';
import { afterResponseOrNow } from '../lib/after_response.ts';
import { normalizeAddress } from '../lib/contact_fields.ts';
import { digitsOf, phonePattern } from '../lib/record_search.ts';
import { missingInsertColumns } from '../lib/inbound_email.ts';
import { guardedFetch } from '../../_shared/tools/url_guard.ts';   // builder item 204
import { looksBlocked } from '../../_shared/tools/site_review/crawl.ts';
import { readCapped, sameSite } from '../../_shared/site_discovery.ts';   // review 2 of Prospects, 11
import { readPage, forwardsTo, phoneReady, notTheirs, namesBusiness, type PageRead } from '../lib/page_read.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];
const clean = (s: unknown, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
const needsUpdate = (cors: Record<string, string>) => json({ error: 'unavailable', message: 'Prospects need a one-time database update before they can be kept.' }, 503, cors);
const SEARCHES_PER_DAY = 25;
const HEALTH = new Set(['no_website', 'unreachable', 'dated', 'decent', 'unknown']);
const STATUSES = new Set(['New', 'Contacted', 'In pipeline', 'Not a fit']);
const COLS = 'id,business_name,phone,website,address,industry,site_health,score,status,search_query,source,notes,deal_id,created_at,updated_at';

// dedupe keys: a business is the same business by normalized name or website host
// sales item 426: the letters of every alphabet count, accents don't. A name with none at all ("★★★") is compared as it is
const norm = (s: unknown) => bareLetters(s).replace(/[^\p{L}\p{M}\p{N}]/gu, '') || String(s || '').trim();
// sales item 354: on a shared host (Facebook, Instagram, Yelp, Linktree…) the page is the business
const host = (u: unknown) => businessKey(u);

// ── the quick site look: a few bounded GETs, 6 s each ────────────────────────
// Scores OPPORTUNITY, not quality: the worse their web presence, the warmer the
// prospect. Overridable for tests: null is an address that refuses a connection, status 0 no answer we can read.
type Failed = 'refused' | 'no_name' | 'bad_cert' | '';
type Page = { ok: boolean; status: number; html: string; url?: string; failed?: Failed; cut?: boolean };
export const quickDeps: { fetchPage?: (url: string) => Promise<Page | null> } = {};
const PAGE_BYTES = 200_000;   // a head and its first screens; the rest is never asked for
/** Why a connection failed, when the words are sure: nothing is listening, there is no such address, or the certificate
 *  is out of date or for another name. Anything else (a dropped line, a missing middle certificate, a busy name
 *  service) says nothing about what a person sees. Pure. */
export function whyFailed(said: string): Failed {
  if (/connection refused|ECONNREFUSED/i.test(said)) return 'refused';
  if (/dns error|failed to lookup|name resolution/i.test(said)) return /not known|no address associated|nxdomain|no record/i.test(said) ? 'no_name' : '';
  return /certificate/i.test(said) && /\bexpired|not ?valid ?for ?name/i.test(said) ? 'bad_cert' : '';
}
async function fetchPage(url: string): Promise<Page> {
  if (quickDeps.fetchPage) return await quickDeps.fetchPage(url) || { ok: false, status: 0, html: '', url, failed: 'refused' };
  let at = url, answered = false;
  try {
    // builder item 204: through the guarded fetcher, so no private or internal address, on any hop
    const r = await guardedFetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'StudioOS-prospect-check/1.0' } }, { onHop: (_r, u) => { at = u; answered = true; } });
    const { bytes, truncated } = await readCapped(r, PAGE_BYTES);   // a page with no end is let go (review 2, 11)
    return { ok: r.ok, status: r.status, html: new TextDecoder('utf-8').decode(bytes), url: at, cut: truncated };
  } catch (e) {
    // only the address asked for can be "not there": a trip that broke on a later hop did answer
    const said = `${(e as Error)?.name || ''} ${(e as Error)?.message || ''} ${((e as any)?.cause as Error)?.message || ''}`;
    return { ok: false, status: 0, html: '', url: at, failed: answered ? '' : whyFailed(said) };
  }
}
const UNKNOWN = { health: 'unknown', score: 50 };
const hostname = (u: string) => { try { return new URL(u).hostname; } catch { return ''; } };
/** What a stranger's website looks like, said only as far as it was seen (an email repeats it to them):
 *   unreachable  no such address, or a connection refused, at https:// and http:// both;
 *   insecure     https:// refused, twice, or its certificate is out of date or for another name, and http:// answers;
 *   unknown      any answer that isn't their page: an error, a robot check, a host's notice, a page on a shared host, or
 *                on another domain that doesn't name `name`; or one we couldn't read far enough. */
export async function quickSiteLook(website: string, name = ''): Promise<{ health: string; score: number; reason?: string; partly?: boolean }> {
  const site = clean(website, 300);
  if (!site) return { health: 'no_website', score: 95 };
  let url: URL; try { url = new URL(site); } catch { return { ...UNKNOWN }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ...UNKNOWN };
  // sales item 354: a Facebook, Instagram or Yelp page is no website of their own (it scored "Decent site", 30)
  if (onSharedHost(url.href)) return { health: 'no_website', score: 95 };
  // https first, whatever Google listed: a site listed at http:// often works at both
  const own = url.port && url.protocol === 'http:' ? [url.href] : [url.href.replace(/^http:/, 'https:'), url.href.replace(/^https:/, 'http:')];
  let first = await fetchPage(own[0]);
  if (first.failed) first = await fetchPage(own[0]);   // one bad moment is no fault of theirs
  let page = first.ok || !own[1] || (first.status && url.protocol === 'https:') ? first : await fetchPage(own[1]);
  const gone = (p: Page) => p.failed === 'refused' || p.failed === 'no_name';
  if (gone(first) && gone(page)) return { health: 'unreachable', score: 85 };
  const been = new Set<string>();
  let at = '', read: PageRead;
  for (let hop = 0; ; hop++) {
    if (!page.ok || page.status === 202) return { ...UNKNOWN };
    at = String(page.url || own[0]);
    been.add(at);
    read = readPage(page.html);
    if (onSharedHost(at) || looksBlocked(page.status, page.html) || notTheirs(read)) return { ...UNKNOWN };
    const to = forwardsTo(read, at);
    if (!to) break;
    if (hop >= 2 || been.has(to) || onSharedHost(to)) return { ...UNKNOWN };
    page = await fetchPage(to);
  }
  if (!sameSite(url.hostname, hostname(at)) && !namesBusiness(read, name)) return { ...UNKNOWN };
  // sales item 255: an answer that is no web page (empty, a PDF, a photo, JSON, a line of plain words), or a page cut off
  // before its head ended, says nothing about the site; nor does one whose words only a script or a frame would bring
  if (!read.headRead && read.title === null) return { ...UNKNOWN };
  if (read.words.length < 100 && !read.links && (read.framed || /<(?:script|noscript)[\s>]/i.test(page.html))) return { ...UNKNOWN };
  const wholeHead = read.headRead || !page.cut;
  // it was seen at http:// only: a fault when https:// at that same name is sure not to work, else not known
  const plainOnly = at.startsWith('http:') && first.status === 0;
  const insecure = plainOnly && (first.failed === 'refused' || first.failed === 'bad_cert') && hostname(own[0]) === hostname(at);
  // the cheap tells, each kept so the list can say which: not phone-ready, not secure, no title
  const reason = [
    wholeHead && !phoneReady(read) ? 'phone' : '',
    insecure ? 'insecure' : '',
    wholeHead && read.title === null ? 'no_title' : '',
  ].filter(Boolean).join(',');
  if (reason) return { health: 'dated', score: 65, reason, ...(plainOnly && !insecure ? { partly: true } : {}) };
  return !wholeHead || (plainOnly && !insecure) ? { ...UNKNOWN } : { health: 'decent', score: 30 };
}

// ── discover: Places text search + the quick look; adds nothing to the list. A business already on it takes the fresh
// look (sales item 354: the results said "Decent site" while the list still said "Site not working") ──
export async function handleProspectDiscover(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const KEY = Deno.env.get('PLACES_KEY') || '';
  if (!KEY) return json({ error: 'places_not_configured', message: 'Finding businesses isn’t switched on yet — the platform needs a Google Places key first.' }, 200, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  const trade = clean(b.trade, 60), town = clean(b.town, 80);
  if (trade.length < 2 || town.length < 2) return json({ error: 'validation', message: 'Say what kind of business and where — like “plumbers” in “Burbank”.' }, 422, cors);
  if (!(await rateAllow(`prospect_discover:${site.id}`, SEARCHES_PER_DAY, 86_400, site.id))) {
    return json({ error: 'too_many', message: 'That’s plenty of searches for today. Try again tomorrow.' }, 429, cors);
  }
  const query = `${trade} in ${town}`;
  let places: any[] = [];
  try {
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY,
        'X-Goog-FieldMask': 'places.displayName,places.websiteUri,places.nationalPhoneNumber,places.formattedAddress,places.primaryTypeDisplayName',
      },
      body: JSON.stringify({ textQuery: query, maxResultCount: 20 }),
      signal: AbortSignal.timeout(15_000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: 'places_error', message: 'Google couldn’t run that search just now. Try again in a minute.' }, 502, cors);
    places = Array.isArray(d.places) ? d.places : [];
  } catch { return json({ error: 'places_error', message: 'Google couldn’t be reached just now. Try again in a minute.' }, 502, cors); }

  // already on the list? (saved prospects, by name or website host)
  const keptR = await readProspects((cols) => `presence_prospects?site_id=eq.${site.id}&deleted_at=is.null&select=${cols}&limit=1000`);
  const kept = keptR && (keptR as any).ok ? rows(keptR) : [];
  const keptNames = new Set(kept.map((p: any) => norm(p.business_name)));

  const finds = places.map((pl: any) => ({
    business_name: clean(pl?.displayName?.text, 200),
    phone: clean(pl?.nationalPhoneNumber, 40) || null,
    website: clean(pl?.websiteUri, 300) || null,
    address: clean(pl?.formattedAddress, 200) || null,
    industry: clean(pl?.primaryTypeDisplayName?.text, 80) || null,
  })).filter((f) => f.business_name);
  // the quick look, in parallel, bounded per site by its own timeout
  const looks = await Promise.all(finds.map((f) => quickSiteLook(f.website || '', f.business_name)));
  const data = finds.map((f, i) => ({
    ...f, site_health: looks[i].health, score: looks[i].score,
    site_reason: looks[i].reason || '', health_word: healthWord(looks[i].health, looks[i].reason),
    already_saved: keptNames.has(norm(f.business_name)) || savedAlready(kept, f.business_name, f.website),
  })).sort((a, b) => b.score - a.score);
  const updated = (await Promise.all(kept.map((p: any) => {
    const i = findOf(p, finds);
    return i < 0 ? null : keepLook(site.id, p, looks[i], p.website ? '' : finds[i].website || '').then((k) => k.kept);
  }))).filter(Boolean).map(forList);
  return json({ data: { query, found: data.length, finds: data, updated } }, 200, cors);
}

// ── the saved list: GET (list) + POST (save the ticked finds) ────────────────
export async function handleProspects(req: Request, site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (req.method === 'GET') {
    const r = await readProspects((cols) => `presence_prospects?site_id=eq.${site.id}&deleted_at=is.null&select=${cols}&order=score.desc.nullslast,created_at.desc&limit=500`);
    if (!r || !(r as any).ok) return r && tableMissing(r as any) ? needsUpdate(cors) : json({ error: 'read_failed', message: 'We couldn’t load your prospects just now.' }, 502, cors);
    // item 113: each row knows its pitch pack (one read; before APPLY-0150 there are simply none)
    // item 119: and the studio's notes on it (what it couldn't check), which the public pack never shows
    // sales item 255: rows kept before the reason was (site_reason null) are looked at again, ten a visit, after the answer;
    // sales item 354: so are the ones that said "Site not working" by the old rule
    const old = rows(r).filter((p: any) => p.site_reason === null && (p.site_health === 'dated' || p.site_health === 'unreachable')).slice(0, 10);
    if (old.length) await afterResponseOrNow(Promise.all(old.map((p: any) => lookAgain(site.id, p))));
    const packs = new Map<string, any>();
    const backs = new Map<string, any>();   // sales item 255: the open call-back about each (before APPLY-0655, none)
    const [pk, cb] = await Promise.all([
      svc(`presence_pitch_packs?site_id=eq.${site.id}&select=prospect_id,token,status,pieces,views,last_viewed_at&limit=1000`)   // sales item 253: its looks (APPLY-0655)
        .then((r) => r.ok ? r : svc(`presence_pitch_packs?site_id=eq.${site.id}&select=prospect_id,token,status,pieces&limit=1000`)).catch(() => null),
      svc(`presence_deal_tasks?site_id=eq.${site.id}&prospect_id=not.is.null&status=eq.open&deleted_at=is.null&select=id,prospect_id,due_date&order=created_at.asc&limit=1000`).catch(() => null),
    ]);
    if (cb && (cb as any).ok) for (const t of rows(cb)) backs.set(String(t.prospect_id), { id: t.id, due: t.due_date || null });
    // review of 255: packs that couldn't be read are not "no packs"
    const unread = !pk || (!(pk as any).ok && !tableMissing(pk as any));
    if (pk && (pk as any).ok) for (const row of rows(pk)) packs.set(String(row.prospect_id), row);
    return json({ packs_unread: unread, data: rows(r).map((p: any) => { const k = packs.get(String(p.id)); const ready = k?.status === 'ready'; return { ...withWord(p), call_back: backs.get(String(p.id)) || null, pack_status: unread ? 'unread' : k?.status || null, pack_url: ready ? `/pitch.html?t=${k.token}` : null, pack_views: Number(k?.views) || 0, pack_last_viewed_at: k?.last_viewed_at || null, pack_notes: ready ? packNotes(k.pieces) : [] }; }) }, 200, cors);
  }
  if (req.method === 'POST') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const asked = Array.isArray(b.prospects) ? b.prospects.slice(0, 20) : [];
    if (!asked.length) return json({ error: 'validation', message: 'Tick at least one business to save.' }, 422, cors);
    const keptR = await svc(`presence_prospects?site_id=eq.${site.id}&deleted_at=is.null&select=business_name,website&limit=1000`).catch(() => null);
    if (keptR && !(keptR as any).ok && tableMissing(keptR as any)) return needsUpdate(cors);
    const kept = keptR && (keptR as any).ok ? rows(keptR) : [];
    const seenNames = new Set(kept.map((p: any) => norm(p.business_name)));
    const saved: any[] = []; let skipped = 0;
    for (const f of asked) {
      const name = clean(f?.business_name, 200);
      if (!name) { skipped++; continue; }
      const site_ = clean(f?.website, 300);
      if (seenNames.has(norm(name)) || savedAlready(kept, name, site_)) { skipped++; continue; }
      const health = HEALTH.has(String(f?.site_health)) ? String(f.site_health) : 'unknown';
      const score = Number.isFinite(Number(f?.score)) ? Math.min(100, Math.max(0, Math.trunc(Number(f.score)))) : null;
      const row_: Record<string, unknown> = {
        site_id: site.id, business_name: name, phone: clean(f?.phone, 40) || null, website: site_ || null,
        address: clean(f?.address, 200) || null, industry: clean(f?.industry, 80) || null,
        site_health: health, score, search_query: clean(b.query ?? f?.search_query, 160) || null,
        site_reason: health === 'dated' ? reasonsOf(f?.site_reason).join(',') || null : '',   // null: looked at again when the list is next read
        site_checked_at: new Date().toISOString(),   // the search looked a moment ago
      };
      const add = () => svc(`presence_prospects`, { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(row_) }).catch(() => null);
      let ins = await add();
      if (ins && !(ins as any).ok && missingInsertColumns((ins as any).json, (ins as any).text, ['site_reason', 'site_checked_at']).length) { delete row_.site_reason; delete row_.site_checked_at; ins = await add(); }   // before APPLY-0655
      if (ins && !(ins as any).ok && tableMissing(ins as any)) return needsUpdate(cors);
      const row = ins && (ins as any).ok ? rows(ins)[0] : null;
      if (row) { saved.push(withWord(row)); seenNames.add(norm(name)); kept.push(row); } else skipped++;
    }
    return json({ data: { saved, skipped } }, 201, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

function withWord(p: any) { return { ...p, health_word: healthWord(p.site_health, p.site_reason) }; }
type Look = { health: string; score: number; reason?: string; partly?: boolean };
/** Sales items 255 and 354: a fresh look at a saved prospect's website, kept on its row: the label, the score, why, and
 *  the day. Nothing else on the row moves. `row` is the prospect as today's look saw it; `kept` is the row as it is
 *  saved now, or null when nothing changed or the save failed.
 *  A look that couldn't tell (a robot check) leaves what was known on the row, but `row` says "unknown", so an email
 *  claims nothing we couldn't see today; a row kept as not loading did answer, so it is "unknown" now. One that wouldn't
 *  open today, over an earlier look that saw it working, is the same: it couldn't be checked.
 *  The reason is written as '' when there was none, so the list's ten a visit move on to the next ones.
 *  Before APPLY-0655 (no site_reason) the look is used and not kept. */
async function keepLook(siteId: string, p: any, look: Look, website = ''): Promise<{ row: any; kept: any | null }> {
  // nor does a look that saw only part of it (its https:// couldn't be told) go over “Website looks fine”
  if ((look.health === 'unreachable' && (p.site_health === 'dated' || p.site_health === 'decent')) || (look.partly && p.site_health === 'decent')) look = { ...UNKNOWN };
  const seen = { site_health: look.health, site_reason: look.reason || '', score: look.score };
  const keep: Record<string, unknown> = look.health !== 'unknown' ? { ...seen, site_checked_at: new Date().toISOString(), ...(website ? { website } : {}) }
    : { ...(p.site_health === 'unreachable' ? { site_health: 'unknown', score: look.score } : {}), ...(p.site_reason === null ? { site_reason: '' } : {}) };
  const w = Object.keys(keep).length ? await svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify(keep) }).catch(() => null) : null;
  return { row: { ...p, ...seen }, kept: w && (w as any).ok ? { ...p, ...keep } : null };
}
const lookAgain = async (siteId: string, p: any) => keepLook(siteId, p, await quickSiteLook(p.website || '', String(p.business_name || '')).catch(() => ({ ...UNKNOWN })));
/** What the page needs to change a row it is already showing. */
const forList = (p: any) => { const { id, website, site_health, site_reason, score, site_checked_at } = p; return withWord({ id, website, site_health, site_reason, score, site_checked_at: site_checked_at || null }); };
/** Sales item 354: which of a search's finds is this saved business: the same name at the same website, the same page, or, for one saved with none, the
 *  same name and phone number. A namesake at another website is another website. Answers its place in the list, or -1. */
function findOf(p: any, finds: any[]): number {
  const at = host(p.website), tel = digitsOf(p.phone).slice(-10);
  const named = (f: any) => norm(f.business_name) === norm(p.business_name);
  if (!at) return tel.length < 7 ? -1 : finds.findIndex((f) => named(f) && digitsOf(f.phone).slice(-10) === tel);
  const same = finds.findIndex((f) => named(f) && host(f.website) === at);
  return same >= 0 ? same : finds.findIndex((f) => pageKey(f.website) === pageKey(p.website));   // by address alone: the same page (review 2, 10)
}
/** A read of prospects with why each website needs work, or as it was before APPLY-0655. */
async function readProspects(path: (cols: string) => string) {
  const r = await svc(path(`${COLS},site_reason,site_checked_at`)).catch(() => null);
  return r && !(r as any).ok && !tableMissing(r as any) ? await svc(path(COLS)).catch(() => null) : r;
}
async function loadProspect(siteId: string, id: string): Promise<any | null> {
  if (!UUID_RE.test(id)) return null;
  const r = await readProspects((cols) => `presence_prospects?id=eq.${id}&site_id=eq.${siteId}&deleted_at=is.null&select=${cols}&limit=1`);
  return r && (r as any).ok ? rows(r)[0] || null : null;
}

// ── one prospect: PATCH status/notes · DELETE (soft) ─────────────────────────
export async function handleProspect(req: Request, site: SiteRow, _principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const p = await loadProspect(site.id, id);
  if (!p) return json({ error: 'not_found', message: 'That prospect isn’t on your list.' }, 404, cors);
  if (req.method === 'DELETE') {
    const r = await svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => null);
    if (!r || !(r as any).ok) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
    await clearNotice(site.client_id, 'pack_looked', `pack:${p.id}`);   // sales item 253: “looked at their preview” goes with them
    return json({ data: { removed: true } }, 200, cors);
  }
  if (req.method === 'PATCH') {
    let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (b.status !== undefined) {
      if (!STATUSES.has(String(b.status))) return json({ error: 'validation', message: 'That isn’t a prospect status.' }, 422, cors);
      patch.status = String(b.status);
    }
    if (b.notes !== undefined) patch.notes = clean(b.notes, 2000) || null;
    const r = await svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(patch) }).catch(() => null);
    if (!r || !(r as any).ok || !rows(r)[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
    return json({ data: withWord(rows(r)[0]) }, 200, cors);
  }
  return json({ error: 'method_not_allowed' }, 405, cors);
}

// ── "→ Deal": at most one deal per prospect, like an enquiry's convert ───────
// Sales item 119: the deal is WITH someone. The business becomes a contact that
// carries its phone, website and address, so calling, logging a call or sending
// a proposal needs no retyping (the free-tool convert below always did this).
// A contact already holding the same phone number is used instead of a second one.
async function contactForProspect(siteId: string, p: any): Promise<{ id: string; name: string; reused: boolean } | null> {
  const digits = digitsOf(p.phone);
  if (digits.length >= 7) {
    const same = rows(await svc(`presence_contacts?site_id=eq.${siteId}&deleted_at=is.null&phone=ilike.${encodeURIComponent(phonePattern(digits))}&select=id,name,phone&limit=20`).catch(() => null) || { json: [] });
    const last10 = digits.slice(-10);
    const hit = same.find((c: any) => digitsOf(c.phone).slice(-10) === last10);
    if (hit) return { id: String(hit.id), name: String(hit.name || p.business_name), reused: true };
  }
  const notes = [
    p.search_query ? `Found on Prospects by searching “${clean(p.search_query, 160)}”.` : 'Found on Prospects.',
    p.website ? `Website: ${clean(p.website, 300)}` : 'No website found.',
  ].join('\n');
  const address = normalizeAddress(addressParts(p.address));
  // sales item 230: made from Prospects, so "All contacts" leaves them out until they reply, book or buy
  const row: Record<string, unknown> = { site_id: siteId, name: clean(p.business_name, 120), email: '', phone: clean(p.phone, 40), company: '', notes, came_in: 'prospect', ...(Object.keys(address).length ? { address } : {}) };
  let ins = await svc('presence_contacts', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(row) }).catch(() => null);
  // before APPLY-0303 there is no came_in: the contact saves without it
  if (ins && !(ins as any).ok && missingInsertColumns((ins as any).json, (ins as any).text, ['came_in']).length) {
    delete row.came_in;
    ins = await svc('presence_contacts', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(row) }).catch(() => null);
  }
  // before APPLY-0166 the address column isn't there yet: the contact saves without it
  if (ins && !(ins as any).ok && 'address' in row && missingInsertColumns((ins as any).json, (ins as any).text, ['address']).length) {
    delete row.address;
    ins = await svc('presence_contacts', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(row) }).catch(() => null);
  }
  const c = ins && (ins as any).ok ? rows(ins)[0] : null;
  return c ? { id: String(c.id), name: String(c.name || p.business_name), reused: false } : null;
}

export async function handleProspectConvert(_req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const p = await loadProspect(site.id, id);
  if (!p) return json({ error: 'not_found', message: 'That prospect isn’t on your list.' }, 404, cors);
  if (p.deal_id) {
    const d = rows(await svc(`presence_deals?id=eq.${p.deal_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,stage&limit=1`).catch(() => null) || { json: [] })[0];
    if (d) return json({ data: d, already_converted: true }, 200, cors);
  }
  const facts = [
    p.phone ? `Phone: ${p.phone}` : '', p.website ? `Website: ${p.website}` : 'No website',
    p.address ? `Address: ${p.address}` : '', p.industry ? `Trade: ${p.industry}` : '',
    p.search_query ? `Found by searching: ${p.search_query}` : '',
  ].filter(Boolean).join('\n');
  // sales item 342 (22 #21g, L14 #15b): the prospect is claimed first, guarded on what was read, so two quick
  // presses can't both make a contact and a deal; a press that lost waits for nothing and says so
  const claimedAt = new Date().toISOString();
  const claim = await svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${site.id}&deal_id=is.null&${p.updated_at ? `updated_at=eq.${encodeURIComponent(String(p.updated_at))}` : 'updated_at=is.null'}&select=id`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ status: 'In pipeline', updated_at: claimedAt }) }).catch(() => null);
  if (!claim || !(claim as any).ok || !rows(claim)[0]) return json({ error: 'busy', message: 'This prospect is being added already. Reload in a moment to open its deal.' }, 409, cors);
  const unclaim = () => svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${site.id}&deal_id=is.null`, { method: 'PATCH', body: JSON.stringify({ status: p.status, updated_at: new Date().toISOString() }) }).catch(() => {});
  const contact = await contactForProspect(site.id, p);
  if (!contact) { await unclaim(); return json({ error: 'write_failed', message: 'That contact didn’t save, so no deal was started. Please try again.' }, 502, cors); }
  const ins = await svc('presence_deals', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({
    site_id: site.id, contact_id: contact.id, title: p.business_name, stage: 'lead', source: 'prospecting', notes: `Prospecting find.\n${facts}`.slice(0, 2000),
  }) }).catch(() => null);
  const deal = ins && (ins as any).ok ? rows(ins)[0] : null;
  if (!deal) {
    // a contact made just now for a deal that didn't save goes again, so a retry doesn't leave two
    if (!contact.reused) await svc(`presence_contacts?id=eq.${contact.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => {});
    await unclaim();
    return json({ error: 'write_failed', message: 'That deal didn’t save — please try again.' }, 502, cors);
  }
  await dealEvent(site.id, deal.id, 'created', principal, { to_stage: 'lead', detail: { prospect_id: p.id, contact_id: contact.id } }).catch(() => {});
  await svc(`presence_prospects?id=eq.${p.id}&site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ deal_id: deal.id, status: 'In pipeline', updated_at: new Date().toISOString() }) }).catch(() => {});
  return json({ data: deal, contact }, 201, cors);
}

// ── "Draft a first email": words to copy. NOTHING here sends — by design. ────
// Sales item 255: from the pitch pack's own findings and with its link; with no pack, from a fresh
// quick look, and `notes` says so (for the studio, beside the draft, never in it).
export async function handleProspectDraft(_req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>, jwt = ''): Promise<Response> {
  let p = await loadProspect(site.id, id);
  if (!p) return json({ error: 'not_found', message: 'That prospect isn’t on your list.' }, 404, cors);
  const [identR, packR] = await Promise.all([
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`).catch(() => null),
    svc(`presence_pitch_packs?site_id=eq.${site.id}&prospect_id=eq.${p.id}&select=token,status,pieces,built_at&limit=1`).catch(() => null),
  ]);
  // a pack that couldn't be read is not "no pack yet": the email would go out without its link
  if (!packR || (!(packR as any).ok && !tableMissing(packR as any))) return json({ error: 'read_failed', message: 'We couldn’t read their pitch pack just now. Try again in a moment.' }, 502, cors);
  const studio = clean(identR && (identR as any).ok ? rows(identR)[0]?.business_name : '', 120) || 'our studio';
  const pack = (packR as any).ok ? rows(packR)[0] || null : null;
  // a pack made before a website of theirs was found opens on “No website found”: no link to it, until it is built again
  const early = pack?.status === 'ready' && !!clean(p.website, 300) && !onSharedHost(p.website) && pack.pieces?.you?.why === 'no_site' && !ownAddress(pack.pieces.you);
  const ready = pack?.status === 'ready' && !early;
  const you = ready ? pack.pieces?.you : null, issues = Array.isArray(you?.summary?.top_issues) ? you.summary.top_issues : [];
  let updated: any[] = [];
  if (!issues.length) { const l = await lookAgain(site.id, p); p = l.row; if (l.kept) updated = [forList(l.kept)]; }   // what the email says about their website is true today
  const e = firstEmail({
    business: clean(p.business_name, 200), studio, town: townOf(p), health: String(p.site_health || ''), reason: p.site_reason,
    link: ready ? `${appBase()}/pitch.html?t=${pack.token}` : '',
    pack: ready ? { issues, rivals: (Array.isArray(pack.pieces?.rivals) ? pack.pieces.rivals : []).filter((r: any) => r?.summary).length } : null,
  });
  const mine = await (await import('./sales_ai.ts')).firstEmailInMyWords(e, jwt || String((principal as any).jwt || ''), site, principal, String(p.id)).catch(() => ({ frame: '', why: 'failed' }));
  const notes: string[] = [];
  if (!pack) notes.push('There’s no pitch pack for them yet, so this has no preview link and only says what a quick look found.');
  else if (early) notes.push('Their pitch pack was made before we found their website, and it says they have none. This has no link to it. Press Rebuild beside the pack on the list, then write the email again.');
  else if (!ready) notes.push('Their pitch pack isn’t finished, so this has no preview link and only says what a quick look found.');
  else if (!issues.length && p.site_health !== 'no_website' && p.site_health !== 'unreachable') notes.push('Their pitch pack has no findings about their website, so the email names only what a quick look found.');
  // from the day their website was checked, which a pack finished today may have reused from weeks ago
  if (issues.length && Date.now() - Date.parse(String(you?.summary?.checked_at || pack.built_at || '')) > 30 * 86_400_000) notes.push('The website check in their pitch pack is more than 30 days old. Rebuild it before you send this, in case they’ve fixed something.');
  if (!mine.why) notes.push('Written the way “How I write” says. About 1¢ of AI help.');
  else if (mine.why === 'off') notes.push('AI help is off, so this doesn’t follow “How I write”. Switch it on in Settings, under Goal and AI help.');
  else if (mine.why === 'failed') notes.push('This is the plain version: “How I write” couldn’t be followed just now.');
  return json({ data: { subject: e.subject, body: fillEmail(mine.frame || e.frame, e), sent: false, notes, needs_pack: !ready && !early, updated, note: 'This is only a draft to copy. Studio OS doesn’t send it.' } }, 200, cors);
}

// ── Free-tool leads (sales review item 114) ──────────────────────────────────
// A free Site Review / AI Visibility unlock mirrors the visitor into
// audit_leads (migration 0136) — and until now no app page read that table.
// They surface HERE, on the Prospects page the studio already works: each with
// its score and report link, and one click that makes a contact AND a deal
// together. These are the PLATFORM's own enquiries (audit_leads has no
// site_id), so every route is staff-only; the contact and deal land in the
// site the staff member is scoped into. Nothing here sends email, ever.
//
//   GET   /sales/tool-leads             — the leads, newest first
//   PATCH /sales/tool-leads/:id         — status (contacted / not a fit)
//   POST  /sales/tool-leads/:id/convert — one click: contact + deal (once)
const TOOL_WORDS: Record<string, string> = {
  site_review: 'Site Review', ai_visibility: 'AI Visibility Check',
  website_audit: 'Website audit', local_visibility: 'Local visibility quiz', free_tools: 'Free tool',
};
const LEAD_STATUSES = new Set(['new', 'contacted', 'not_a_fit']);
const LEAD_COLS = 'id,created_at,tool,business_name,client_email,url,city,business_type,score,status,notes,contact_id,deal_id';
const LEAD_COLS_PRE_0151 = LEAD_COLS.replace(',deal_id', '');   // before APPLY-0151, audit_leads has no deal_id

const staffOnly = (principal: Principal, cors: Record<string, string>) =>
  principal.kind === 'staff' ? null : json({ error: 'forbidden', message: 'Free-tool leads are the platform’s own enquiries — staff only.' }, 403, cors);

// what the page shows; the raw notes stay server-side (only the report link travels)
function leadView(l: any) {
  const report = /Free Tools report: (https?:\/\/\S+)/.exec(String(l.notes || ''));
  return {
    id: l.id, created_at: l.created_at, tool: l.tool,
    tool_word: TOOL_WORDS[String(l.tool)] || 'Free tool',
    business_name: l.business_name || null, client_email: l.client_email || null,
    url: l.url || null, city: l.city || null, business_type: l.business_type || null,
    score: Number.isFinite(Number(l.score)) && l.score !== null ? Number(l.score) : null,
    status: l.status || 'new', contact_id: l.contact_id || null, deal_id: l.deal_id ?? null,
    report_url: report ? report[1] : null,
  };
}

// deploy-order tolerant read: with deal_id first, then the pre-0151 shape
async function readLeads(filter: string) {
  let r = await svc(`audit_leads?${filter}&select=${LEAD_COLS}`).catch(() => null);
  if (r && !(r as any).ok && (r as any).status === 400) r = await svc(`audit_leads?${filter}&select=${LEAD_COLS_PRE_0151}`).catch(() => null);
  return r;
}

export async function handleToolLeads(_site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  const refuse = staffOnly(principal, cors); if (refuse) return refuse;
  // or-filter, not a bare neq: a pre-default row with NULL status must still show
  const r = await readLeads('or=(status.is.null,status.neq.not_a_fit)&order=created_at.desc&limit=200');
  if (!r || !(r as any).ok) return json({ error: 'read_failed', message: 'We couldn’t load the free-tool leads just now.' }, 502, cors);
  return json({ data: rows(r).map(leadView) }, 200, cors);
}

async function loadLead(id: string): Promise<any | null> {
  if (!UUID_RE.test(id)) return null;
  const r = await readLeads(`id=eq.${id}&limit=1`);
  return r && (r as any).ok ? rows(r)[0] || null : null;
}

// ── PATCH one lead: worked by hand (contacted), or off the list (not a fit) ──
export async function handleToolLead(req: Request, _site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const refuse = staffOnly(principal, cors); if (refuse) return refuse;
  if (req.method !== 'PATCH') return json({ error: 'method_not_allowed' }, 405, cors);
  const lead = await loadLead(id);
  if (!lead) return json({ error: 'not_found', message: 'That lead isn’t on the list.' }, 404, cors);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
  if (!LEAD_STATUSES.has(String(b.status))) return json({ error: 'validation', message: 'That isn’t a lead status.' }, 422, cors);
  const r = await svc(`audit_leads?id=eq.${lead.id}`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ status: String(b.status) }) }).catch(() => null);
  if (!r || !(r as any).ok || !rows(r)[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  return json({ data: leadView(rows(r)[0]) }, 200, cors);
}

// ── "→ Contact + deal": one click, once — like a prospect's or enquiry's convert ──
export async function handleToolLeadConvert(_req: Request, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  const refuse = staffOnly(principal, cors); if (refuse) return refuse;
  const lead = await loadLead(id);
  if (!lead) return json({ error: 'not_found', message: 'That lead isn’t on the list.' }, 404, cors);
  if (lead.deal_id) {
    const d = rows(await svc(`presence_deals?id=eq.${lead.deal_id}&site_id=eq.${site.id}&deleted_at=is.null&select=id,title,stage,contact_id&limit=1`).catch(() => null) || { json: [] })[0];
    return json({ data: { deal: d || { id: lead.deal_id }, contact: lead.contact_id ? { id: lead.contact_id } : null }, already_converted: true }, 200, cors);
  }
  // sales item 342 (L14 #15b): the lead is claimed first (its status moves to converted, guarded on what it was),
  // so two quick presses can't both make a contact and a deal; it goes back if the convert fails
  const wasStatus = String(lead.status || 'new');
  let claim = await svc(`audit_leads?id=eq.${lead.id}&deal_id=is.null&status=eq.${encodeURIComponent(wasStatus)}&select=id`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ status: 'converted' }) }).catch(() => null);
  if (claim && !(claim as any).ok && missingInsertColumns((claim as any).json, (claim as any).text, ['deal_id']).length) {   // before APPLY-0151: no deal_id to guard on
    claim = await svc(`audit_leads?id=eq.${lead.id}&status=eq.${encodeURIComponent(wasStatus)}&select=id`, { method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({ status: 'converted' }) }).catch(() => null);
  }
  if (!claim || !(claim as any).ok || !rows(claim)[0]) return json({ error: 'busy', message: 'This lead is being added already. Reload in a moment to open its deal.' }, 409, cors);
  const unclaim = () => svc(`audit_leads?id=eq.${lead.id}&deal_id=is.null`, { method: 'PATCH', body: JSON.stringify({ status: wasStatus }) }).catch(() => {});
  // the contact: reuse this site's contact with the lead's email, else make one
  const email = clean(lead.client_email, 160).toLowerCase();
  const who = clean(lead.business_name, 120) || email || 'Free-tool lead';
  let contact: any = null;
  if (email) {
    const existing = await svc(`presence_contacts?site_id=eq.${site.id}&${emailMatch(email)}&deleted_at=is.null&select=id,name,email&limit=1`).catch(() => null);   // item 110 (K1)
    contact = existing && (existing as any).ok ? rows(existing)[0] || null : null;
  }
  if (!contact) {
    const ins = await svc('presence_contacts', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({
      // sales item 356: '' for no email, as the Prospects path and Add a booking (item 654) send; the
      // column is NOT NULL, so a null refused every free-tool lead who left none
      site_id: site.id, name: who, email: email || '',
    }) }).catch(() => null);
    contact = ins && (ins as any).ok ? rows(ins)[0] : null;
    if (!contact) { await unclaim(); return json({ error: 'write_failed', message: 'That contact didn’t save — please try again.' }, 502, cors); }
  }
  // the deal, with the lead's facts along (score, their site, the report)
  const toolWord = TOOL_WORDS[String(lead.tool)] || 'Free tool';
  const report = /Free Tools report: (https?:\/\/\S+)/.exec(String(lead.notes || ''));
  const facts = [
    `${toolWord} request.`,
    Number.isFinite(Number(lead.score)) && lead.score !== null ? `Score: ${Number(lead.score)}/100` : '',
    lead.url ? `Their site: ${clean(lead.url, 300)}` : '',
    [clean(lead.business_type, 80), clean(lead.city, 80)].filter(Boolean).join(' in '),
    report ? `Report: ${report[1]}` : '',
  ].filter(Boolean).join('\n');
  const ins = await svc('presence_deals', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify({
    site_id: site.id, contact_id: contact.id, title: who, stage: 'lead', source: 'free_tools', notes: facts.slice(0, 2000),
  }) }).catch(() => null);
  const deal = ins && (ins as any).ok ? rows(ins)[0] : null;
  if (!deal) { await unclaim(); return json({ error: 'write_failed', message: 'That deal didn’t save — please try again.' }, 502, cors); }
  await dealEvent(site.id, deal.id, 'created', principal, { to_stage: 'lead', detail: { audit_lead_id: lead.id } }).catch(() => {});
  // remember the conversion on the lead — converted leads also never meet the
  // day-7 follow-up sweep, which only looks at status=new. Before APPLY-0151
  // the deal_id column isn't there (PostgREST 400s the whole patch), so fall
  // back to stamping contact and status alone.
  const stamp = { contact_id: contact.id, deal_id: deal.id, status: 'converted' };
  const patched = await svc(`audit_leads?id=eq.${lead.id}`, { method: 'PATCH', body: JSON.stringify(stamp) }).catch(() => null);
  if (!patched || !(patched as any).ok) await svc(`audit_leads?id=eq.${lead.id}`, { method: 'PATCH', body: JSON.stringify({ contact_id: contact.id, status: 'converted' }) }).catch(() => {});
  return json({ data: { deal, contact } }, 201, cors);
}

// ── export: the saved list as one CSV ────────────────────────────────────────
export async function handleProspectsExport(site: SiteRow, _principal: Principal, cors: Record<string, string>): Promise<Response> {
  const r = await readProspects((cols) => `presence_prospects?site_id=eq.${site.id}&deleted_at=is.null&select=${cols}&order=score.desc.nullslast,created_at.desc&limit=2000`);
  if (!r || !(r as any).ok) return r && tableMissing(r as any) ? needsUpdate(cors) : json({ error: 'read_failed', message: 'We couldn’t load your prospects just now.' }, 502, cors);
  const csv = toCsv(
    ['Business', 'Phone', 'Website', 'Address', 'Trade', 'Their site', 'Status', 'Found by searching', 'Saved'],
    rows(r).map((p: any) => [p.business_name, p.phone, p.website, p.address, p.industry, healthWord(p.site_health, p.site_reason), p.status, p.search_query, String(p.created_at || '').slice(0, 10)]),
  );
  return new Response(csv, { status: 200, headers: { ...cors, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="prospects.csv"' } });
}
