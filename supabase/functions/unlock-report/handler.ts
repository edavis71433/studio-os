// ── unlock-report: trade an email for the full Free Tools report ─────────────
//   POST /functions/v1/unlock-report
//   { report_id, email, name?, consent_marketing? }
// Public (deployed --no-verify-jwt). In order:
//   1. limits: unlocks per IP per day; 2 runs per email per tool per week
//   2. writes the tool_leads row and marks the report unlocked
//   3. mirrors the lead into audit_leads so it shows in the Studio OS pipeline
//   4. emails the visitor the report link ("Your report is ready")
//   5. triggers send-lead-alert so Eric hears about it right away
// Steps 3-5 run AFTER the response (EdgeRuntime.waitUntil) and are best-effort:
// the visitor gets the full report at once, and a slow or failed email never
// holds the page. The usage log's note records what was actually sent.

import { CALENDLY_URL, LIMITS, TOOL_NAMES, reportUrl, toolsCors, toolsJson, type ToolId } from '../_shared/tools/config.ts';
import { dbReady, getReport, insert, patch, patchReturning, enc } from '../_shared/tools/db.ts';
import { clientIp, hashId, isEmail, logUsage, rateHit } from '../_shared/tools/guard.ts';
import { publicReport } from '../_shared/tools/report_view.ts';
import { reportReadyEmail, sendEmail } from '../_shared/tools/email.ts';
import { maySend, unsubscribeUrl, unsubscribePageUrl } from '../_shared/email_infra.ts';
import { reportPdf } from '../_shared/tools/pdf.ts';
import { plainLetters } from '../_shared/letters.ts';

/** "Cedar-Core-Site-Review.pdf" */
export const pdfName = (business: string | null, toolName: string) =>
  `${plainLetters(business || 'Your').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Your'}-${toolName.replace(/\s+/g, '-')}.pdf`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

async function mirrorToAuditLeads(tool: ToolId, input: Record<string, unknown>, email: string, view: ReturnType<typeof publicReport>): Promise<string | null> {
  try {
    const row = await insert<{ id: string }>('audit_leads', {
      tool, source: 'free_tools', client_email: email,
      business_name: input.business_name ?? null, url: input.url ?? null, city: input.city ?? null, business_type: input.business_type ?? null,
      score: view.overall, pillars: view.pillars, findings: view.findings,
      notes: `Free Tools report: ${reportUrl(view.id)}`,
    });
    return row?.id || null;
  } catch { return null; }
}

async function triggerLeadAlert(reportId: string): Promise<boolean> {
  const base = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const url = Deno.env.get('LEAD_ALERT_URL') || `${base}/functions/v1/send-lead-alert`;
  try {
    const r = await fetch(url, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ report_id: reportId }), signal: AbortSignal.timeout(10_000),
    });
    return r.ok;
  } catch { return false; }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: toolsCors(req) });
  if (req.method !== 'POST') return toolsJson(req, { error: 'method_not_allowed' }, 405);
  if (!dbReady()) return toolsJson(req, { error: 'not_configured' }, 500);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* empty body falls through to validation */ }
  const reportId = String(body.report_id || '');
  const email = String(body.email || '').trim().toLowerCase();
  if (!UUID.test(reportId)) return toolsJson(req, { error: 'not_found', message: "We couldn't find that report." }, 404);
  if (!isEmail(email)) return toolsJson(req, { error: 'invalid_email', message: 'Enter a valid email address.' }, 400);

  const ipHash = await hashId('ip', clientIp(req));
  if (!(await rateHit(`tools:unlock:ip:${ipHash}`, 'day', LIMITS.unlocksPerIpPerDay))) {
    return toolsJson(req, { error: 'rate_limited', message: "That's a lot of reports for one day. Book a call and I'll go through them with you.", calendly: CALENDLY_URL }, 429);
  }

  let row: Record<string, unknown> | null;
  try { row = await getReport(reportId); } catch { return toolsJson(req, { error: 'unavailable', message: 'Something went wrong on our side. Try again in a minute.' }, 503); }
  if (!row) return toolsJson(req, { error: 'not_found', message: "We couldn't find that report." }, 404);
  if (row.unlocked === true) return toolsJson(req, { ok: true, already_unlocked: true, emailed: false, report: publicReport(row) });

  const tool = row.tool as ToolId;
  const emailHash = await hashId('email', email);
  if (!(await rateHit(`tools:unlock:${tool}:${emailHash}`, 'week', LIMITS.unlocksPerEmailPerToolPerWeek))) {
    return toolsJson(req, { error: 'rate_limited', message: `You've already run the ${TOOL_NAMES[tool]} twice this week with that email. Book a call and I'll go through it with you.`, calendly: CALENDLY_URL }, 429);
  }

  const input = (row.input || {}) as Record<string, unknown>;
  const name = clip(body.name, 120);
  let lead: Record<string, unknown>;
  // sales item 342 (L16 #15): the report is unlocked first, by a guarded write, and only the press that unlocked it
  // saves the lead and sends the emails. Two presses close together both saw "locked" and both saved a lead, emailed
  // the report and alerted the studio; and a lead saved before a failed unlock was saved again on the retry
  const unlockedAt = new Date().toISOString();
  let claimed: Record<string, unknown>[];
  try { claimed = await patchReturning(`tool_reports?id=eq.${enc(reportId)}&unlocked=not.is.true&select=id`, { unlocked: true, unlocked_at: unlockedAt }); }
  catch { return toolsJson(req, { error: 'unavailable', message: 'Something went wrong on our side. Try again in a minute.' }, 503); }
  if (!claimed.length) {
    const now = await getReport(reportId).catch(() => null);
    return toolsJson(req, { ok: true, already_unlocked: true, emailed: false, report: publicReport(now || { ...row, unlocked: true }) });
  }
  try {
    lead = await insert('tool_leads', {
      email, name, source_tool: tool, consent_marketing: body.consent_marketing === true,
      business_name: clip(input.business_name, 200), business_type: clip(input.business_type, 80),
      city: clip(input.city, 120), website_url: clip(input.url, 500),
    });
  } catch {
    await patch(`tool_reports?id=eq.${enc(reportId)}&unlocked_at=eq.${enc(unlockedAt)}`, { unlocked: false, unlocked_at: null }).catch(() => {});   // the unlock comes off, so a try again works
    return toolsJson(req, { error: 'unavailable', message: 'Something went wrong on our side. Try again in a minute.' }, 503);
  }
  await patch(`tool_reports?id=eq.${enc(reportId)}`, { lead_id: lead.id }).catch(() => {});   // the lead is saved and the report open; the link back is a nicety
  row = { ...row, unlocked: true, unlocked_at: unlockedAt, lead_id: lead.id };

  const view = publicReport(row);

  // An unsubscribed, bounced or complaining address is never mailed, even for
  // the report it just asked for: the form takes any address, so this is what
  // keeps it from being used to mail people who said no (audit 1.3). Checked
  // before the response so the page can say whether a copy is coming.
  const sendable = (await maySend(email)).ok;

  // The visitor sees the full report as soon as the lead is saved. The mirror
  // and both emails (each up to 10s, the alert on a cold function) run after
  // the response, so a slow send never leaves the page sitting on "Unlocking…".
  const followUp = async () => {
    const auditLeadId = await mirrorToAuditLeads(tool, input, email, view);
    if (auditLeadId) await patch(`tool_leads?id=eq.${enc(String(lead.id))}`, { audit_lead_id: auditLeadId }).catch(() => {});
    let emailed = false;
    if (sendable) {
      const unsub = await unsubscribeUrl(email);
      // Phase 4: the full report as a PDF attachment. If it can't be built,
      // the email still goes, pointing at the page's "Save as PDF" button.
      let pdf: Uint8Array | null = null;
      try { pdf = reportPdf(view, reportUrl(reportId)); } catch { pdf = null; }
      const msg = reportReadyEmail({ name, toolName: TOOL_NAMES[tool], businessName: view.business.name, score: view.overall, label: view.label, reportUrl: reportUrl(reportId), calendlyUrl: CALENDLY_URL, unsubscribeUrl: await unsubscribePageUrl(email), pdfAttached: !!pdf });
      emailed = (await sendEmail({ to: email, ...msg, unsubscribeUrl: unsub, ...(pdf ? { attachments: [{ filename: pdfName(view.business.name, TOOL_NAMES[tool]), content: pdf }] } : {}) })).ok;
    }
    const alerted = await triggerLeadAlert(reportId);
    await logUsage({ tool, kind: 'unlock', ip_hash: ipHash, email, report_id: reportId, note: `emailed=${emailed} alerted=${alerted}` });
  };
  runAfterResponse(followUp().catch(() => {}));

  return toolsJson(req, { ok: true, email_queued: sendable, report: view });
}

// Supabase's edge runtime keeps the function alive for a promise handed to
// EdgeRuntime.waitUntil after the response is sent. Anywhere else (tests, a
// local run) there is no such hook, so the work is tracked here instead and a
// caller can await pendingFollowUps().
const pending: Promise<unknown>[] = [];
function runAfterResponse(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
  else pending.push(p);
}
export async function pendingFollowUps(): Promise<void> {
  await Promise.all(pending.splice(0));
}
