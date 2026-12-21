// ── HELP-1 · In-app "how do I…?" helper — route ──────────────────────────────
//   POST /help/ask  { question, where?, page?, ask?, id? }
// Deterministic-first product help: the written help (lib/help_assistant.ts and the how-tos)
// grounds every answer in our own help copy + real screens. The deterministic answer IS the
// product, and it is never reworded. Distinct from /concierge/ask (which speaks about the
// owner's own site).
//
// Builder item 797, Ask for help (ask-help.js, Figma PC6veAy1hwHicCZCP5SS47 frame 1:172):
//   question   what they typed
//   where      'studio', 'client' (a studio inside one client) or 'site' (a business with its
//              own website): which steps fit them. Anything else is 'studio'.
//   page       the page they asked from, a path ("/invoices.html"), kept with the question
//   ask        'press' when they pressed Ask. Only then may AI help, and only then is anything
//              kept: the ? panel asks as they type, and typing never calls AI.
//   id         one of the written answers by its id, from "Did you mean": that answer, whole.
// The written help's own reading of the words answers first, for nothing. When it isn't sure and
// they pressed Ask, the small model picks ONE written answer by its id (lib/help_understand.ts);
// it never writes one. When neither is sure, the answer says so and the page offers Send my
// question.
//
// The day's AI limit (PR 717 review, Dec 19): only a press that really called the model counts,
// and its row is written BEFORE the call, so presses sent at the same moment count each other;
// no row, no call. A press past the limit writes nothing. Kept besides: a press whose answer was
// "not sure", so Studio OS sees what found no answer, at most HELP_KEEP_DAY a person a day. A
// press the words answered surely keeps nothing. The old optional reword of answers (HELP_POLISH)
// is gone: it called AI with no press and outside the limit, and the answers are written ones.
import { json } from '../../_shared/http.ts';
import type { Principal } from '../../_shared/auth.ts';
import { answerHelp, helpAnswerFor, helpChoices, HELP_WHERE, type HelpWhere, type HelpAnswer } from '../lib/help_assistant.ts';
import { HELP_AI_DAY, HELP_KEEP_DAY, HELP_QUESTION_MAX } from '../lib/help_understand.ts';

/** The question as asked: one line, no control characters, at most HELP_QUESTION_MAX. */
const cleanQuestion = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, HELP_QUESTION_MAX) : '');
/** The page asked from: a plain path, never its address's query or anything else. */
const cleanPage = (v: unknown): string | null => (typeof v === 'string' && /^\/[A-Za-z0-9._\/-]{0,150}$/.test(v) && !v.includes('//') ? v : null);
const askerOf = (p?: Principal | null): string => String((p && (p.userId || p.email)) || '').slice(0, 320);
const claudeKey = () => Deno.env.get('ANTHROPIC_KEY') || Deno.env.get('ANTHROPIC_API_KEY') || '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayAgo = (nowMs: number) => encodeURIComponent(new Date(nowMs - 86_400_000).toISOString());

type Ai = { state: 'off' | 'used' | 'limit' | 'resting' | 'failed'; left: number | null; cents: number; id: string | null; row: string | null };
const OFF: Ai = { state: 'off', left: null, cents: 0, id: null, row: null };

/** AI's pick of one written answer, when the person may have one now. Never throws. The press's
 *  row goes in first and counts at once; a second count then sees presses sent at the same moment,
 *  and one past the limit takes its row back and calls nothing. A count or a row that can't be
 *  read or written (no table yet, a failed read) means no call. */
async function aiPick(question: string, asker: string, page: string | null, nowMs: number): Promise<Ai> {
  const key = claudeKey();
  if (!key || !asker) return OFF;
  const { svc, svcCount } = await import('../lib/db.ts');
  const calls = `presence_help_asks?asked_by=eq.${encodeURIComponent(asker)}&via=eq.ai&created_at=gte.${dayAgo(nowMs)}`;
  const used = await svcCount(calls).catch(() => null);
  if (used === null) return OFF;
  if (used >= HELP_AI_DAY) return { ...OFF, state: 'limit', left: 0 };
  const { spendCapReached } = await import('../../_shared/tools/guard.ts');
  if (await spendCapReached()) return { ...OFF, state: 'resting', left: HELP_AI_DAY - used };
  const ins = await svc('presence_help_asks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ asked_by: asker, question, page, answer_id: null, outcome: 'failed', via: 'ai', cost_cents: 0 }) }).catch(() => null);
  const row = ins && ins.ok && Array.isArray(ins.json) && UUID.test(String(ins.json[0]?.id || '')) ? String(ins.json[0].id) : null;
  if (!row) return OFF;
  const now = await svcCount(calls).catch(() => null);
  if (now === null || now > HELP_AI_DAY) {
    await svc(`presence_help_asks?id=eq.${row}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => null);
    return now === null ? OFF : { ...OFF, state: 'limit', left: 0 };
  }
  const { pickWithAi } = await import('../lib/help_understand.ts');
  const r = await pickWithAi(key, helpChoices(), question);
  const left = Math.max(0, HELP_AI_DAY - now);
  return r.ok ? { state: 'used', left, cents: r.cents, id: r.id, row } : { state: 'failed', left, cents: r.cents, id: null, row };
}

/** What a press keeps: the AI press's own row gets its answer and cost (and the cost goes to the
 *  tools' spend log, which the daily spend cap counts); a "not sure" answer the words gave is kept
 *  as its own row, while the person has kept fewer than HELP_KEEP_DAY today. */
async function keep(ai: Ai, k: { asked_by: string; question: string; page: string | null; answer_id: string | null; outcome: 'answered' | 'unsure' | 'failed' }, nowMs: number): Promise<void> {
  const { svc, svcCount } = await import('../lib/db.ts');
  if (ai.row) {
    const { logUsage } = await import('../../_shared/tools/guard.ts');
    await Promise.all([
      svc(`presence_help_asks?id=eq.${ai.row}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ answer_id: k.answer_id, outcome: k.outcome, cost_cents: ai.cents }) }).catch(() => null),
      logUsage({ tool: 'help_ask', kind: 'scan', cost_usd: Math.round(ai.cents * 1000) / 100_000, note: `help ask ${k.outcome}` }),
    ]);
    return;
  }
  if (k.outcome === 'answered' || ai.state === 'limit') return;   // a sure answer, or a press past the limit: nothing kept
  const today = await svcCount(`presence_help_asks?asked_by=eq.${encodeURIComponent(k.asked_by)}&created_at=gte.${dayAgo(nowMs)}`).catch(() => null);
  if (today === null || today >= HELP_KEEP_DAY) return;
  await svc('presence_help_asks', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...k, via: 'words', cost_cents: 0 }) }).catch(() => null);
}

const AI_WORDS: Record<Ai['state'], string> = {
  off: '', used: '',
  limit: `You’ve used today’s ${HELP_AI_DAY} questions that need AI to read them. Plain words still work, and Send my question reaches a person.`,
  resting: 'AI help is resting for today. Plain words still work, and Send my question reaches a person.',
  failed: 'AI couldn’t read that one just now.',
};

export async function handleHelpAsk(req: Request, cors: Record<string, string>, principal?: Principal | null) {
  let body: { question?: unknown; where?: unknown; page?: unknown; ask?: unknown; id?: unknown } = {};
  try { body = await req.json(); } catch { /* empty ask → the honest prompt */ }
  const question = cleanQuestion(body?.question);
  const where: HelpWhere = HELP_WHERE.includes(body?.where as HelpWhere) ? body.where as HelpWhere : 'studio';
  const pressed = body?.ask === 'press';
  const asker = askerOf(principal), page = cleanPage(body?.page), nowMs = Date.now();
  // "Did you mean": one written answer, chosen by the person
  const chosen = typeof body?.id === 'string' ? helpAnswerFor(body.id, where) : null;
  let a: HelpAnswer = chosen || answerHelp(question, where);
  let ai: Ai = OFF;
  if (!chosen && !a.sure && pressed && question && asker) {
    ai = await aiPick(question, asker, page, nowMs);
    const picked = ai.id ? helpAnswerFor(ai.id, where) : null;
    if (picked) a = picked;
  }
  if (pressed && question && asker && !chosen) {
    await keep(ai, { asked_by: asker, question, page, answer_id: a.id, outcome: ai.state === 'failed' && !a.matched ? 'failed' : a.matched ? 'answered' : 'unsure' }, nowMs);
  }
  return json({ data: {
    matched: a.matched, sure: a.sure, id: a.id, question: a.question, answer: a.answer, lead: a.lead,
    steps: a.steps, go: a.go, go_client: a.go_client, links: a.links, low_confidence: a.low_confidence, near: a.near,
    via: a.matched && ai.row && ai.id ? 'ai' : 'words',
    ai: { state: ai.state, left_today: ai.left, day_limit: HELP_AI_DAY, words: AI_WORDS[ai.state] },
  } }, 200, cors);
}
