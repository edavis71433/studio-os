// ── The project survey's link, signed (builder item 497) ───────────────────────
// project-survey.html is the short "how did it go?" form a studio can send a client. Its link
// carried only the client's id (?c=<id>), and POST /survey filed the answer under whatever id
// was sent, so anyone holding one link could file answers as any client, and the alert always
// went to one fixed address.
//
// Now the link carries the id and a signature, in the same ?c= the page already reads and
// sends on unchanged: project-survey.html?c=<client id>.<signature>. It is signed like the
// other client links (its own key from _shared/link_keys.ts, kept nowhere), so only a link
// the server made files an answer under a client, and only that client's studio is told.
//
// A link from before this (the bare id) still works, kindly: the answer is kept, never filed
// under the id it names, and the platform's own address hears it, as before. Only the
// platform's old nightly job ever sent those (one, on Jul 1 2026), so the platform is the
// studio that sent it.
import { linkKey, signedWithAny } from '../../_shared/link_keys.ts';
import { hmacHex, timingSafeEqual } from '../../_shared/hmac.ts';
import { appBase } from '../../_shared/app_url.ts';

const signingKey = () => linkKey('survey');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sig = async (key: string, clientId: string) => (await hmacHex(key, `project-survey|${clientId}`)).slice(0, 32);

/** "<client id>.<signature>"; '' when the id isn't one or no signing key is set. */
export async function surveyLinkToken(clientId: string, key = signingKey()): Promise<string> {
  const id = String(clientId || '').toLowerCase();
  if (!key || !UUID.test(id)) return '';
  return `${id}.${await sig(key, id)}`;
}

/** The whole link to send a client; '' when no link can be made. */
export async function surveyLinkUrl(clientId: string, key = signingKey()): Promise<string> {
  const t = await surveyLinkToken(clientId, key);
  return t ? `${appBase()}/project-survey.html?c=${t}` : '';
}

/** What a survey link's ?c= turned out to be:
 *  signed: one the server made, for this client;
 *  old: a bare client id, as links carried before signing (never trusted, never filed);
 *  none: nothing, or something that isn't ours (a wrong signature included). */
export type SurveyLink = { kind: 'signed'; clientId: string } | { kind: 'old' } | { kind: 'none' };

export async function readSurveyLink(raw: unknown, key = signingKey()): Promise<SurveyLink> {
  const v = String(raw ?? '').trim().toLowerCase();
  if (UUID.test(v)) return { kind: 'old' };
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(v);
  if (!m || !UUID.test(m[1]) || !key) return { kind: 'none' };
  const good = await signedWithAny('survey', key, async (k) => timingSafeEqual(m[2], await sig(k, m[1])));
  return good ? { kind: 'signed', clientId: m[1] } : { kind: 'none' };
}
