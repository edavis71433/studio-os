// ── An earlier version put back at the host, and written down as the one that is live (builder item 964) ──
// A hosting plan puts back the very files a version went up with, so nothing is drawn or sent again. Everywhere in the app
// "what is live" is the newest live line of the publish list, so the version put back gets a line of its own there, as
// Publish again in Versions gives it, and the rules a version keeps on its way to the live site are kept here too.
// Loads late: only a hosting plan asks for it (routes/foundations.ts applyPlan).
import { json } from '../../_shared/http.ts';
import { mustRows, svc } from '../lib/db.ts';
import { publishRefusal } from '../lib/lifecycle.ts';
import { lockStop } from '../lib/publish_lock.ts';
import { changeActorKind, publishActorKind } from '../lib/actor_kind.ts';
import { reconcileOnePublish } from '../lib/deploy_reconcile.ts';
import { getSite } from '../lib/netlify.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { hostFor } from '../platform/contract.ts';
import { holdingPageOnItsWay, OFFLINE_IN_PROGRESS, publishedAgainSummary, siteZone } from './publish.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

/** Put the version back whose deploy starts with `part` (a plan names the first eight characters). Null when it is done, or
 *  taken by the host and finished by the next check; else the answer that says why not, with the live site as it was. */
export async function putDeployBack(site: SiteRow, part: string, principal: Principal, cors: Record<string, string>): Promise<Response | null> {
  const no = (status: number, error: string, message: string) => json({ error, message }, status, cors);
  const refused = publishRefusal(site.status, principal.kind);
  if (refused) return json(refused, 409, cors);
  const locked = await lockStop(site.id, publishActorKind(principal));
  if (locked) return json(locked.body, locked.status, cors);
  if (await holdingPageOnItsWay(site.id)) return no(409, 'offline_in_progress', OFFLINE_IN_PROGRESS);
  const was = !/^[a-z0-9]+$/i.test(part) ? null
    : mustRows(await svc(`presence_publishes?site_id=eq.${site.id}&netlify_deploy_id=like.${part}*&status=eq.live&snapshot_id=not.is.null&select=netlify_deploy_id,snapshot_id,version_label,created_at,deploy_files&order=created_at.desc&limit=1`), 'the versions of this site')[0];
  if (!was) return no(409, 'apply_failed', 'We don’t have that version any more, so it can’t be put back. Nothing was changed. The ones you can go back to are in Versions.');

  // its line first: the database keeps one publish at a time a site, so nothing else can go live in between
  const summary = publishedAgainSummary(was, await siteZone(site.id));
  const ins = await svc('presence_publishes', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ site_id: site.id, snapshot_id: was.snapshot_id, kind: 'restore', actor: principal.userId, actor_kind: changeActorKind(principal), change_summary: summary }),
  });
  if (ins.status === 409) return no(409, 'publish_in_progress', 'A publish is already in progress. Give it a moment to finish, then try again.');
  const line = ins.ok ? ins.json?.[0] : null;
  if (!line?.id) return no(502, 'record_failed', 'We couldn’t put that version back just now. Nothing was changed. Try again in a minute.');
  const save = async (set: Record<string, unknown>) => {
    for (let i = 0; i < 2; i++) if ((await svc(`presence_publishes?id=eq.${line.id}`, { method: 'PATCH', body: JSON.stringify(set) }).catch(() => null))?.ok) return true;
    return false;
  };

  const host = String(site.netlify_site_id), id = String(was.netlify_deploy_id);
  const back = await hostFor('netlify').restore(host, id).catch((e) => ({ ok: false, error: String((e as Error)?.message || e) }));
  // an answer that didn't come isn't a no: the host is asked what visitors get now
  if (!back.ok && (await getSite(host).catch(() => null))?.site?.published_deploy_id !== id) {
    await save({ status: 'failed', error_text: `restore: ${back.error || 'unknown'}`.slice(0, 500), completed_at: new Date().toISOString() });
    return no(502, 'apply_failed', 'The host didn’t put that version back. Try again in a minute.');
  }
  if (!await save({ status: 'deploying', netlify_deploy_id: id })) {
    return no(502, 'write_failed', 'That version is back on the live site, but we couldn’t write it down, so Versions doesn’t show it yet. Do this again in 15 minutes.');
  }
  if (was.deploy_files) await save({ deploy_files: was.deploy_files });   // what the live site has now, for the next publish to compare with
  await reconcileOnePublish({ id: line.id, site_id: site.id, netlify_deploy_id: id, created_at: line.created_at }, Date.now());
  await writeChangeEvent({ siteId: site.id, entityType: 'restore', entityId: null, action: 'restore', summary, principal, provenance: 'human' });
  return null;
}
