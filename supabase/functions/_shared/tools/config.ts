// ── Free Tools: shared settings (Free Tools Build Spec, Oct 2026) ────────────
// Site Review and AI Visibility Check run on one foundation: the same tables
// (migration 0136), the same guards, the same report template, the same unlock
// flow. Every number the spec fixes lives here so the two tools can't drift.

export type ToolId = 'site_review' | 'ai_visibility';
export const TOOLS: ToolId[] = ['site_review', 'ai_visibility'];
export const isTool = (t: unknown): t is ToolId => TOOLS.includes(t as ToolId);

export const TOOL_NAMES: Record<ToolId, string> = {
  site_review: 'Site Review',
  ai_visibility: 'AI Visibility Check',
};

export const CALENDLY_URL = 'https://calendly.com/eric-davisdigitalstudio/30min';

// Builder item 386: each tool's start page links one real report, run on the studio's own
// website, so a visitor sees what they get before typing anything. These show in full with no
// email form, as an unlocked report does, and say they are a sample. Only the studio's own
// reports belong here: a visitor's report is theirs. site-review.html and ai-visibility.html
// link these same two (free_tools_test checks they match).
export const SAMPLE_REPORTS: Record<ToolId, string> = {
  site_review: '05d742cc-d2f9-4595-8aa5-783a3f1356dd',
  ai_visibility: '9e5e23f9-b09a-4d01-8538-f9327fdde295',
};
export const isSampleReport = (id: unknown): boolean => Object.values(SAMPLE_REPORTS).includes(String(id || '').toLowerCase());
export const ERIC_EMAIL = 'eric@davisdigitalstudio.com';
export const FROM = `Eric Davis <${ERIC_EMAIL}>`;

// Where the hosted report lives. Overridable so a staging or local run links
// to its own page instead of production.
export const TOOLS_BASE_URL = (Deno.env.get('TOOLS_BASE_URL') || 'https://tools.davisdigitalstudio.com').replace(/\/$/, '');
export const reportUrl = (id: string) => `${TOOLS_BASE_URL}/report/${id}`;

// Rate limits: 3 scans per IP per hour and 15 per day (Eric, Oct 26; was 10); 2 runs per email per
// tool per week (counted at unlock, since the teaser comes before the email).
// Unlocks per IP are capped too, so the form can't be used to spray email.
export const LIMITS = {
  scansPerHour: 3,
  scansPerDay: 15,
  unlocksPerEmailPerToolPerWeek: 2,
  unlocksPerIpPerDay: 12,
};

// What a scan is expected to cost, reserved against the daily cap the moment
// it starts (audit 1.2: the cap was only charged when a scan finished, so
// scans started in the same minute all passed it). Set above the typical
// run so the cap is conservative: Site Review is one Haiku call, AI
// Visibility measured $0.31-0.40 on Sonnet.
export const ESTIMATED_COST_USD: Record<ToolId, number> = { site_review: 0.01, ai_visibility: 0.45 };

// Cache: Site Review 24 hours per URL; AI Visibility 7 days per business + city.
export const CACHE_HOURS: Record<ToolId, number> = { site_review: 24, ai_visibility: 24 * 7 };

// Daily spend cap in dollars across both tools ($10 to start, per Eric).
export const dailySpendCapUsd = () => {
  const n = Number(Deno.env.get('DAILY_SPEND_CAP_USD') || '10');
  return Number.isFinite(n) && n >= 0 ? n : 10;
};

export const RESTING_MESSAGE = "The tools are resting for today. Book a call and I'll run it by hand.";

// What a locked report shows before the email (spec: "Teaser vs full").
//   Site Review: overall score, four pillar scores, summary, two findings.
//   AI Visibility: overall score, "appeared in X of N answers", the top
//   competitor's name, summary.
export const TEASER: Record<ToolId, { findings: number; pillars: boolean; highlights: boolean }> = {
  site_review: { findings: 2, pillars: true, highlights: false },
  ai_visibility: { findings: 0, pillars: false, highlights: true },
};

export const CLOSING: Record<ToolId, string> = {
  site_review: 'Want me to go through the rest of your site? Book a free 30 minute call.',
  ai_visibility: 'Want to show up where your competitors do? Book a free 30 minute call.',
};

// CORS: the main site and the tools subdomain only. TOOLS_EXTRA_ORIGINS
// (comma-separated) lets a staging or local run add its own origin without a
// code change.
const TOOL_ORIGINS = [
  'https://davisdigitalstudio.com',
  'https://www.davisdigitalstudio.com',
  'https://tools.davisdigitalstudio.com',
  ...(Deno.env.get('TOOLS_EXTRA_ORIGINS') || '').split(',').map((o) => o.trim()).filter(Boolean),
];

export function toolsCors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': TOOL_ORIGINS.includes(origin) ? origin : TOOL_ORIGINS[0],
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',   // the browser keeps the "may I?" answer, as _shared/cors.ts does
    'Vary': 'Origin',
  };
}

export function toolsJson(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...toolsCors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// Builder item 706 (review L01 #6): the AI check's note says when its questions were asked by
// pointing at the report's own date (a cached copy can be up to a week old), never "today".
export const AI_SNAPSHOT_NOTE = "Based on live AI queries through each company's API, asked on the date this report shows. Answers vary by person and day, so treat this as a snapshot.";
/** The note as reports saved before Dec 13, 2026 hold it: the report view shows AI_SNAPSHOT_NOTE in its place. */
export const AI_SNAPSHOT_NOTE_OLD = "Based on live AI queries run today through each company's API. Answers vary by person and day, so treat this as a snapshot.";
