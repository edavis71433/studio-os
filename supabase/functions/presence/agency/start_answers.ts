// ── GET /agency/customers/:id/start-answers (builder list item 483) ────────────────────────────
// + New site opened for a customer (Create website on their profile) asks what their questionnaire said,
// so it can offer "Use the answers from <name>'s questionnaire": their three services, their town, what
// makes them different and the voice, plus the photos they sent their project, which take the place of the
// stand-ins. Read only. The customer must be one of this studio's; their project, its questionnaire and the
// files they sent all live on the studio's own site (routes/client_delivery.ts).
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { signThumb } from '../lib/media.ts';
import { isClientUpload } from '../lib/dam.ts';
import { pickAnswers } from '../lib/website_answers.ts';
import type { ResponseRow, SurveyRow } from '../lib/website_answers.ts';
import { UUID_RE } from '../lib/uuid.ts';

/** How many of their photos + New site shows to pick from, newest first. */
export const START_PHOTOS_SHOWN = 8;
const rows = <T,>(r: { ok?: boolean; json?: unknown } | null | undefined): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

export async function handleStartAnswers(clientId: string, ownSiteId: string | null, cors: Record<string, string>): Promise<Response> {
  const notYours = () => json({ error: 'not_found', message: 'That customer isn’t one of yours.' }, 404, cors);
  if (!UUID_RE.test(clientId) || !ownSiteId || !UUID_RE.test(ownSiteId)) return notYours();
  const links = rows<{ project_id: string | null }>(await svc(`presence_service_links?agency_site_id=eq.${ownSiteId}&customer_client_id=eq.${clientId}&status=eq.active&select=project_id&limit=50`).catch(() => null));
  if (!links.length) return notYours();
  // builder item 809: their phone and email from their record, for + New site's "How customers reach them"
  const contact = await (await import('./first_draft.ts')).recordContact(clientId, ownSiteId).catch(() => null);
  const known = contact && (contact.phone || contact.email) ? { contact } : {};
  const projects = [...new Set(links.map((l) => String(l.project_id || '')).filter((p) => UUID_RE.test(p)))];
  if (!projects.length) return json({ data: { found: false, photos: [], ...known } }, 200, cors);
  const inP = projects.join(',');
  const [surveysR, filesR] = await Promise.all([
    svc(`presence_surveys?site_id=eq.${ownSiteId}&project_id=in.(${inP})&deleted_at=is.null&select=id,title,questions&limit=100`).catch(() => null),
    svc(`presence_deliverables?site_id=eq.${ownSiteId}&project_id=in.(${inP})&deleted_at=is.null&media_id=not.is.null&select=media_id,created_at&order=created_at.desc&limit=60`).catch(() => null),
  ]);
  const surveys = rows<SurveyRow>(surveysR);
  const responses = surveys.length
    ? rows<ResponseRow>(await svc(`presence_survey_responses?site_id=eq.${ownSiteId}&survey_id=in.(${surveys.map((s) => s.id).join(',')})&status=eq.submitted&deleted_at=is.null&select=survey_id,answers,submitted_at&order=submitted_at.desc&limit=50`).catch(() => null))
    : [];
  const picked = pickAnswers(surveys, responses);
  // the pictures they sent their project: client uploads of this customer, JPEG, PNG or WebP
  const ids = [...new Set(rows<{ media_id: string }>(filesR).map((f) => String(f.media_id)).filter((m) => UUID_RE.test(m)))];
  const media = ids.length
    ? rows<{ id: string; storage_path: string; mime: string; alt_text?: string; metadata?: Record<string, unknown>; created_at?: string }>(await svc(`presence_media?site_id=eq.${ownSiteId}&id=in.(${ids.join(',')})&deleted_at=is.null&select=id,storage_path,mime,alt_text,metadata,created_at`).catch(() => null))
    : [];
  const theirs = media
    .filter((m) => /^image\/(jpeg|png|webp)$/.test(String(m.mime || '')) && isClientUpload({ metadata: m.metadata || {} } as never) && String((m.metadata || {}).upload_customer || '') === clientId)
    .sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')))
    .slice(0, START_PHOTOS_SHOWN);
  const photos = await Promise.all(theirs.map(async (m) => ({
    id: m.id, alt: String(m.alt_text || ''), name: String((m.metadata || {}).title || ''),
    thumb_url: await signThumb(m.storage_path, m.mime, 320).catch(() => null),
  })));
  if (!picked) return json({ data: { found: false, photos, ...known } }, 200, cors);
  return json({ data: { found: true, survey: String(picked.survey.title || 'Questionnaire'), answered_at: picked.answered_at, ...picked.answers, photos, ...known } }, 200, cors);
}

// ── POST /agency/designs/:slug/draft (builder list item 481) ────────────────────────────────────
// One page of the draft + New site's answers make, drawn in the design picked, for the frame beside the
// questions: { page, industry, opening, name, about, make, client_id?, photos? }. Their photos, when the
// sheet is for a customer, must be pictures that customer sent their project; they are shown by a signed
// link and never copied here. Nothing is saved; no AI.
export async function handleDraftPreview(slug: string, body: unknown, ownSiteId: string | null, cors: Record<string, string>): Promise<Response> {
  const { cleanStart } = await import('../lib/new_site_answers.ts');
  const { previewPage } = await import('../lib/draft_preview.ts');
  const { isKnownIndustry } = await import('../lib/industry_vocab.ts');
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const ask = cleanStart(o);
  const industry = typeof o.industry === 'string' && isKnownIndustry(o.industry) ? o.industry : 'generic';
  const page = ['home', 'services', 'about', 'contact', 'book', 'updates'].includes(String(o.page)) ? String(o.page) : 'home';
  const name = String(o.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const clientId = typeof o.client_id === 'string' && UUID_RE.test(o.client_id) ? o.client_id.toLowerCase() : '';
  let photos: Array<{ url: string; alt: string }> = [];
  if (clientId && ask.photos.length && ownSiteId && UUID_RE.test(ownSiteId)) {
    const read = rows<{ id: string; storage_path: string; mime: string; alt_text?: string; metadata?: Record<string, unknown>; deleted_at?: string | null }>(
      await svc(`presence_media?site_id=eq.${ownSiteId}&id=in.(${ask.photos.join(',')})&select=id,storage_path,mime,alt_text,metadata,deleted_at`).catch(() => null));
    const { theirPhotos } = await import('./site_start.ts');
    const keep = theirPhotos(ask.photos, read, clientId);
    const byId = new Map(read.map((m) => [String(m.id).toLowerCase(), m]));
    photos = (await Promise.all(keep.map(async (id) => {
      const m = byId.get(id)!;
      const url = await signThumb(m.storage_path, m.mime, 1600).catch(() => null);
      return url ? { url, alt: String(m.alt_text || '') } : null;
    }))).filter((x): x is { url: string; alt: string } => !!x);
  }
  const drawn = await previewPage({ slug, industry, opening: typeof o.opening === 'string' ? o.opening : '', name, about: ask.about, make: { booking: ask.make.booking, blog: ask.make.blog }, photos }, page as never).catch(() => null);
  if (!drawn) return json({ error: 'not_found', message: 'That design or page isn’t one we can draw.' }, 404, cors);
  return json({ data: { html: drawn.html, pages: drawn.pages.map((p) => ({ key: p.key, label: p.label })), photos: photos.length } }, 200, cors);
}
