-- 0335 — Bad days for the hosting account: one alarm when most sites are down at once, and the
--        credits watch (builder item 526, whole-product check of Nov 29 2026, live test of Nov 30).
-- APPLY THIS BEFORE THE RELEASE THAT SHIPS IT. The release waits for 335 in the ledger. Until it
-- lands, the uptime round and the credits watch do what they did before: every site sends its own
-- alarm, nothing is held, and the credits are not watched by email.
--
-- WHY
--   Every client site shares one hosting account, and at zero credits the host pauses them all at
--   once. The uptime round then confirmed each site down and emailed the studio, the platform and
--   every client whose "tell the client" switch is on, once per site, for one cause. Now, when
--   most of the sites checked in one round fail, the round holds each site's own alarm and sends
--   ONE alarm to the studio instead (monitor/heartbeat.ts). It must remember which sites it held,
--   and that the one alarm went, or it would send it every 15 minutes.
--   And nothing warned before the credits ran out: Health's card stayed green while its own pace
--   said they would run out before the renewal. The credits watch (ops/hosting_watch.ts) looks
--   every 6 hours and emails once for each level in a billing period, so it must remember what it
--   last said, and the weekly read of each site's page views is kept for Health's card.
--
-- WHAT CHANGES
--   presence_sites.uptime_held_at   when a round that was mostly down held this site's own alarm.
--                                   Back up, the site says nothing (nobody was told); still down
--                                   once the rest are back, it sends its alarm then. Empty
--                                   otherwise.
--   presence_ops_state (the platform's one row, id 1, made by 0059 for the weekly digest):
--     hosting_checked_at, hosting_told   the credits watch: when it last looked, and the level
--                                        (with its billing period) it last emailed about
--     traffic_week                       the weekly read of each live site's page views
--     mass_down_seen_at                  the first round in a row where most sites failed
--     mass_down_told_at                  when the one alarm went
--     mass_down                          what that round saw (sites checked, failed, the studios told)
--   Both tables keep their grants: presence_sites is read-only to signed-in users through its
--   row policy, and presence_ops_state has row-level security on and no policy, so only the
--   service role reads or writes it. No function is added. Nothing is backfilled: every new
--   column starts empty, and the one row is made if it isn't there.

alter table public.presence_sites add column if not exists uptime_held_at timestamptz;
comment on column public.presence_sites.uptime_held_at is
  'Builder item 526: when an uptime round that was mostly down held this site''s own alarm (monitor/heartbeat.ts). Cleared when the site answers again (quietly) or when its alarm is sent after the rest are back.';

alter table public.presence_ops_state
  add column if not exists hosting_checked_at timestamptz,
  add column if not exists hosting_told jsonb,
  add column if not exists traffic_week jsonb,
  add column if not exists mass_down_seen_at timestamptz,
  add column if not exists mass_down_told_at timestamptz,
  add column if not exists mass_down jsonb;
comment on column public.presence_ops_state.hosting_told is
  'Builder item 526: the credits level last emailed about, {period, level, at}; one email per level a billing period (ops/hosting_watch.ts).';
comment on column public.presence_ops_state.mass_down_told_at is
  'Builder item 526: when the one "most client sites aren''t answering" alarm went; cleared with the "answering again" email (monitor/heartbeat.ts).';

insert into public.presence_ops_state (id) values (1) on conflict (id) do nothing;

-- rollback: alter table public.presence_sites drop column if exists uptime_held_at;
--   alter table public.presence_ops_state drop column if exists hosting_checked_at, drop column if exists hosting_told,
--     drop column if exists traffic_week, drop column if exists mass_down_seen_at, drop column if exists mass_down_told_at,
--     drop column if exists mass_down;
--   The code then reads as it did before 0335: every site alarms on its own, and the credits watch does nothing.
--   delete from public.presence_change_ledger where number = 335;   -- takes 0335 out of the change ledger, so the next release stops and asks for it

select public.presence_ledger_note(335, 'bad_days_alarms');
