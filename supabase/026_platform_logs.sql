-- Platform logs: what the Hub knows about its own health and about attacks on it.
-- Idempotent; safe to run again. Server only: nobody reads or writes these from the browser.
--
--   platform_events          one row per thing that happened (a service went down or came back,
--                            a burst of failed sign-ins, a scanner probing for /wp-admin, a server
--                            error). Repeats of the same thing inside a short window add to `hits`
--                            on one row instead of writing a new row each time, so a flood of
--                            requests cannot flood the table.
--   platform_service_status  the current state of each service the Hub depends on, written by the
--                            health checks; the Logs page shows it as a status board.
--
-- Addresses are never stored in full: `ip_hash` is an HMAC (lib/monitoring/events.ts) and
-- `ip_prefix` keeps only the network part (102.68.x.x), enough to see a pattern and no more.

create table if not exists public.platform_events (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('health', 'security', 'error', 'info')),
  severity      text not null check (severity in ('info', 'warning', 'critical')),
  source        text not null check (char_length(source) <= 60),
  message       text not null check (char_length(message) <= 500),
  detail        jsonb not null default '{}'::jsonb,
  fingerprint   text check (char_length(fingerprint) <= 200),
  ip_hash       text check (char_length(ip_hash) <= 64),
  ip_prefix     text check (char_length(ip_prefix) <= 64),
  hits          integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   uuid references public.profiles(id) on delete set null
);
create index if not exists platform_events_recent_idx on public.platform_events (last_seen_at desc);
create index if not exists platform_events_kind_idx on public.platform_events (kind, last_seen_at desc);
create index if not exists platform_events_fingerprint_idx on public.platform_events (fingerprint, last_seen_at desc) where fingerprint is not null;

create table if not exists public.platform_service_status (
  service     text primary key check (char_length(service) <= 60),
  label       text not null,
  status      text not null check (status in ('up', 'degraded', 'down', 'unknown')),
  latency_ms  integer,
  message     text check (char_length(message) <= 500),
  checked_at  timestamptz not null default now(),
  since       timestamptz not null default now()
);

alter table public.platform_events enable row level security;          -- no policies for people
alter table public.platform_service_status enable row level security;  -- no policies for people
revoke all on public.platform_events from anon, authenticated;
revoke all on public.platform_service_status from anon, authenticated;

-- Record an event, folding repeats of the same fingerprint inside p_dedupe_seconds into one row.
-- Returns the row id and whether it was new, so the caller alerts once per incident, not per hit.
create or replace function public.log_platform_event(
  p_kind text, p_severity text, p_source text, p_message text,
  p_detail jsonb default '{}'::jsonb, p_fingerprint text default null,
  p_ip_hash text default null, p_ip_prefix text default null, p_dedupe_seconds integer default 600
) returns table (id bigint, is_new boolean, hits integer)
language plpgsql security definer set search_path = public as $fn$
#variable_conflict use_column
declare r public.platform_events;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'legacy_auth' and p.proname = 'is_service') then
    if not legacy_auth.is_service() then raise exception 'not allowed' using errcode = '42501'; end if;
  end if;

  if p_fingerprint is not null and p_dedupe_seconds > 0 then
    -- Requests that arrive at the same instant would otherwise each insert a row.
    perform pg_advisory_xact_lock(hashtext(p_fingerprint));
    update public.platform_events e
       set hits = e.hits + 1,
           last_seen_at = now(),
           severity = case when p_severity = 'critical' or e.severity = 'critical' then 'critical'
                           when p_severity = 'warning' or e.severity = 'warning' then 'warning' else 'info' end,
           detail = e.detail || coalesce(p_detail, '{}'::jsonb)
     where e.id = (select x.id from public.platform_events x
                    where x.fingerprint = p_fingerprint and x.resolved_at is null
                      and x.last_seen_at > now() - make_interval(secs => p_dedupe_seconds)
                    order by x.last_seen_at desc limit 1)
    returning * into r;
    if found then
      id := r.id; is_new := false; hits := r.hits; return next; return;
    end if;
  end if;

  insert into public.platform_events (kind, severity, source, message, detail, fingerprint, ip_hash, ip_prefix)
  values (p_kind, p_severity, left(p_source, 60), left(p_message, 500), coalesce(p_detail, '{}'::jsonb),
          left(p_fingerprint, 200), left(p_ip_hash, 64), left(p_ip_prefix, 64))
  returning * into r;
  id := r.id; is_new := true; hits := r.hits; return next;
end $fn$;

-- Keep 90 days of events.
create or replace function public.purge_platform_events() returns integer
language plpgsql security definer set search_path = public as $fn$
declare n integer;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'legacy_auth' and p.proname = 'is_service') then
    if not legacy_auth.is_service() then raise exception 'not allowed' using errcode = '42501'; end if;
  end if;
  with d as (delete from public.platform_events where last_seen_at < now() - interval '90 days' returning 1)
  select count(*)::integer into n from d;
  return n;
end $fn$;

revoke all on function public.log_platform_event(text, text, text, text, jsonb, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.purge_platform_events() from public, anon, authenticated;
do $do$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.log_platform_event(text, text, text, text, jsonb, text, text, text, integer) to service_role;
    grant execute on function public.purge_platform_events() to service_role;
    grant select, insert, update, delete on public.platform_events, public.platform_service_status to service_role;
  end if;
  -- On Neon the server signs in as one dedicated account (supabase/neon/04_service_and_accounts.sql).
  if exists (select 1 from pg_roles where rolname = 'authenticated_legacy')
     and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'legacy_auth' and p.proname = 'is_service') then
    execute 'grant execute on function public.log_platform_event(text, text, text, text, jsonb, text, text, text, integer) to authenticated_legacy';
    execute 'grant execute on function public.purge_platform_events() to authenticated_legacy';
    execute 'drop policy if exists server_account_all on public.platform_events';
    execute 'create policy server_account_all on public.platform_events for all to authenticated_legacy '
         || 'using (legacy_auth.is_service()) with check (legacy_auth.is_service())';
    execute 'drop policy if exists server_account_all on public.platform_service_status';
    execute 'create policy server_account_all on public.platform_service_status for all to authenticated_legacy '
         || 'using (legacy_auth.is_service()) with check (legacy_auth.is_service())';
    execute 'grant select, insert, update, delete on public.platform_events, public.platform_service_status to authenticated_legacy';
  end if;
end $do$;
