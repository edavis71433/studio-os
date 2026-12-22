// ── The export — the right to leave, made executable (M14) ──────────────────
// Everything the customer owns, in one portable document: their content (the
// full draft snapshot), their media (paths + descriptions), their redirects,
// their brand profile, their knowledge imports, AND the rendered website
// itself (plain HTML/CSS through the one renderer) — hostable anywhere, by
// anyone, with no Studio OS dependency. This route existing is the ownership
// guarantee; a platform that ships its own exit cannot build lock-in.
import { svc } from '../lib/db.ts';
import { getTemplate } from '../lib/render.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { brandFromKit } from '../lib/email_brand.ts';
import { exportCoverHtml } from '../lib/export_cover.ts';
import type { SiteRow } from '../lib/site.ts';
import { studioDay } from '../lib/studio_clock.ts';

export interface SiteExport {
  format: 'studio-os-export/1';
  exported_at: string;
  ownership_note: string;
  site: { domain: string | null; edition: string; template: string };
  content: unknown;                       // the full snapshot content — every word they wrote
  media: Array<{ id: string; storage_path: string; alt_text: string; mime: string; width: number | null; height: number | null }>;
  redirects: unknown;
  brand_profile: unknown | null;
  knowledge_docs: Array<{ filename: string; content_text: string }>;
  website: Record<string, string> | null; // the rendered site: path → HTML/CSS, hostable anywhere
  cover_html: string;                     // BR-1: a branded cover (Brand Kit), openable in any browser
  terms_acceptances: Array<{ terms_version: string; privacy_version: string; accepted_at: string; method: string; context: string }>; // M4: the customer's own consent record, portable
  // P2-D: the working relationship is the customer's data too — their projects,
  // messages, deliverable records, support threads, and survey answers.
  projects: unknown[];
  project_messages: unknown[];
  deliverables: unknown[];
  support_requests: unknown[];
  survey_responses: unknown[];
  /** builder item 863: "How did it go?" answers, the ones this account wrote and the ones its own clients
   *  wrote about projects done here. null: they couldn't be read just now, never "none". */
  project_survey_answers: unknown[] | null;
  /** why some or all of them aren't here, in words; '' when they all are */
  project_survey_note: string;
}

/** `own`: the account itself is asking, not a studio working inside it. What the account told one studio
 *  about its work isn't another's to read, so a studio's copy leaves out the answers it wrote. `clients`: whether the
 *  caller may have what this account's own clients wrote, the same people Download my data lets in (sales_export.ts). */
export async function buildExport(site: SiteRow, own = false, clients = false): Promise<SiteExport> {
  const now = new Date().toISOString();
  const t = getTemplate(site.template_slug, site.template_version);
  const [{ snapshot }, mediaQ, brandQ, docsQ, today] = await Promise.all([
    serializeDraft(site.id, t!.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now }),
    svc(`presence_media?site_id=eq.${site.id}&deleted_at=is.null&select=id,storage_path,alt_text,mime,width,height&limit=500`),
    svc(`presence_brand_profile?site_id=eq.${site.id}&select=mission,vision,core_values,personality,voice_characteristics,preferred_vocabulary,words_prefer,words_avoid,never_claims,reading_level,industry_terminology,taglines,elevator_pitch,target_audience,brand_promise,selling_points&limit=1`),
    svc(`presence_knowledge_docs?site_id=eq.${site.id}&deleted_at=is.null&select=filename,content_text&limit=20`),
    studioDay(site.id, now),   // builder item 735: the day on the cover is the business's own
  ]);
  // M4: include the customer's own consent evidence (no IP/UA — that's internal
  // audit data, not part of what they "own and take with them").
  const acceptQ = site.client_id
    ? await svc(`presence_terms_acceptances?client_id=eq.${encodeURIComponent(site.client_id)}&select=terms_version,privacy_version,accepted_at,method,context&order=accepted_at.desc&limit=50`)
    : { json: [] as any[] };

  // P2-D: the working relationship — projects on THIS site plus everything
  // client-visible inside them. Internal-audience messages stay internal (they
  // are the studio's notes, not the customer's data); deliverable rows carry
  // the record, not the file bytes (files are in their media export already).
  const projQ = await svc(`presence_projects?site_id=eq.${site.id}&deleted_at=is.null&select=id,name,status,created_at&order=created_at.asc&limit=200`);
  const projects = Array.isArray(projQ.json) ? projQ.json : [];
  const projIds = projects.map((p: any) => p.id);
  const inProj = projIds.length ? `project_id=in.(${projIds.join(',')})` : 'project_id=eq.00000000-0000-0000-0000-000000000000';
  const [msgsQ, delivQ, supportQ, surveyQ] = await Promise.all([
    svc(`presence_project_messages?${inProj}&audience=eq.client&deleted_at=is.null&select=project_id,body,author_kind,created_at&order=created_at.asc&limit=2000`),
    svc(`presence_deliverables?${inProj}&deleted_at=is.null&client_visible=eq.true&select=project_id,title,note,status,created_at&order=created_at.asc&limit=500`),
    svc(`presence_support_requests?site_id=eq.${site.id}&select=subject,status,created_at&order=created_at.asc&limit=500`),
    svc(`presence_survey_responses?site_id=eq.${site.id}&select=survey_id,answers,created_at&order=created_at.asc&limit=500`),
  ]);

  // builder item 863: the project survey's answers live in an old table that names the client alone
  const { surveyAnswersFor } = await import('../lib/survey_answers.ts');
  const [wrote, given] = await Promise.all([
    own && site.client_id ? svc(`survey_responses?client_id=eq.${encodeURIComponent(site.client_id)}&select=message,created_at&order=created_at.asc,id.asc&limit=500`) : Promise.resolve({ ok: true, json: [] as any[] }),
    clients ? surveyAnswersFor(site.id) : Promise.resolve([]),
  ]);
  const project_survey_answers = wrote.ok && Array.isArray(wrote.json) && given
    ? [...wrote.json.map((r: any) => ({ from: 'you', project_id: null, message: r.message, created_at: r.created_at })),
      ...given.map((a) => ({ from: a.name, project_id: a.project_id, message: a.message, created_at: a.at }))]
    : null;

  // the rendered site — portable, framework-free HTML through the ONE renderer
  let website: Record<string, string> | null = null;
  try {
    const fm = await t!.render(
      { content: structuredClone(snapshot.content), content_contract_version: snapshot.content_contract_version, template_slug: site.template_slug, template_version: site.template_version, created_at: now },
      t!.manifest,
      { baseUrl: site.custom_domain ? `https://${site.custom_domain}` : 'https://example.com' },
    );
    website = {};
    for (const [k, v] of Object.entries(fm)) if (typeof v === 'string') website[k] = v;
  } catch { website = null; }

  const content = snapshot.content as { redirects?: unknown; identity?: { business_name?: string }; settings?: { brand_kit?: { primary?: string } } };
  // BR-1: derive the brand from the SAME source as the emails (the Brand Kit), and
  // build a branded cover for this ownership document — reuses the export pipeline.
  const brand = brandFromKit(content?.settings?.brand_kit, content?.identity?.business_name);
  const pages = website ? Object.keys(website).filter((k) => k.endsWith('.html')).length : 0;
  const cover_html = exportCoverHtml(brand, { exportedAt: today, pages, photos: (mediaQ.json ?? []).length, hasBrand: !!brandQ.json?.[0], domain: site.custom_domain });
  return {
    format: 'studio-os-export/1',
    exported_at: now,
    ownership_note: 'Everything in this file is yours: your words, your media references, your brand, your redirects, and your rendered website. Host it anywhere. Nothing here requires Studio OS.',
    site: { domain: site.custom_domain, edition: site.edition, template: `${site.template_slug} ${site.template_version}` },
    content: snapshot.content,
    media: mediaQ.json ?? [],
    redirects: content?.redirects ?? [],
    brand_profile: brandQ.json?.[0] ?? null,
    knowledge_docs: docsQ.json ?? [],
    website,
    cover_html,
    terms_acceptances: acceptQ.json ?? [],
    projects,
    project_messages: msgsQ.json ?? [],
    deliverables: delivQ.json ?? [],
    support_requests: supportQ.json ?? [],
    survey_responses: surveyQ.json ?? [],
    project_survey_answers,
    project_survey_note: !project_survey_answers ? 'The answers to “How did it go?” couldn’t be read just now, so they aren’t in this file. Download it again in a few minutes.'
      : clients ? '' : 'What this account’s own clients answered to “How did it go?” is left out: only its owner, and whoever may use Download my data, gets those.',
  };
}
