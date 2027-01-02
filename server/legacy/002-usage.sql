-- Event identity prevents billing a replay twice. Tenant first on the time index keeps range scans local.
create table if not exists shikaki.events (
  id uuid primary key,
  org uuid not null references shikaki.orgs,
  device uuid not null references shikaki.devices,
  ts timestamptz not null,
  project text not null,
  provider text not null,
  model text not null,
  input bigint,
  output bigint,
  cost numeric,
  failed boolean,
  duration bigint,
  content jsonb
);
alter table shikaki.events
  add column if not exists outcome text;
create index if not exists usage_period on shikaki.events (org, ts);
create table if not exists shikaki.audit (
  org uuid not null,
  ts timestamptz default now(),
  actor text,
  action text,
  target text
);
create index if not exists audit_recent on shikaki.audit (org, ts desc);
-- Turning off the collection of texts finds them without reading everything.
create index if not exists events_content on shikaki.events (org)
where
  content is not null;
-- Names of projects and models can be too long for an index, so their digest stands in for them.
create or replace function shikaki.bucket (device uuid, project text, provider text, model text, outcome text)
  returns bytea
  language sql
  stable
  set search_path = pg_catalog
  as $$
  select
    sha256 (convert_to(jsonb_build_array(device, project, provider, model, coalesce(outcome, 'none'))::text, 'utf8'))
$$;
-- Adds new events to the day they belong to and takes removed ones out again. As a trigger it also
-- counts what an older version of the function writes.
create or replace function shikaki.tally ()
  returns trigger
  language plpgsql
  set search_path = pg_catalog, shikaki, pg_temp
  as $$
declare
  n integer := case when tg_op = 'DELETE' then -1 else 1 end;
begin
  insert into daily as d
  select
    org, day, bucket (device, project, provider, model, outcome), device, project, provider, model, outcome,
    n * count(*), n * count(input + output), n * coalesce(sum(input + output), 0), n * count(cost),
    n * coalesce(sum(cost), 0), n * count(*) filter (where failed), n * count(duration),
    n * coalesce(sum(duration), 0), max(ts)
  from (
    select
      c.org, (c.ts at time zone 'UTC')::date as day, c.device, c.project, c.provider, c.model,
      coalesce(c.outcome, 'none') as outcome, c.input, c.output, c.cost, c.failed, c.duration, c.ts
    from
      changed c) e
  group by
    org, day, device, project, provider, model, outcome
  on conflict (org, day, key)
    do update set
      calls = d.calls + excluded.calls, counted = d.counted + excluded.counted, tokens = d.tokens +
	excluded.tokens, priced = d.priced + excluded.priced, cost = d.cost + excluded.cost, failures =
	d.failures + excluded.failures, timed = d.timed + excluded.timed, ms = d.ms + excluded.ms,
	latest = greatest (d.latest, excluded.latest);
  if n < 0 then
    delete from daily d using (
      select distinct
        c.org, (c.ts at time zone 'UTC')::date as day
      from
        changed c) e
    where d.org = e.org
      and d.day = e.day
      and d.calls <= 0;
  end if;
  return null;
end
$$;
-- A judgement given later moves one event from one count of its day to another.
create or replace function shikaki.judged ()
  returns trigger
  language plpgsql
  set search_path = pg_catalog, shikaki, pg_temp
  as $$
declare
  at date := (new.ts at time zone 'UTC')::date;
  was bytea := bucket (old.device, old.project, old.provider, old.model, old.outcome);
begin
  update
    daily
  set
    calls = calls - 1, counted = counted - num_nonnulls (old.input + old.output), tokens = tokens -
      coalesce(old.input + old.output, 0), priced = priced - num_nonnulls (old.cost), cost = cost -
      coalesce(old.cost, 0), failures = failures - coalesce(old.failed, false)::int, timed = timed -
      num_nonnulls (old.duration), ms = ms - coalesce(old.duration, 0)
  where
    org = old.org
    and day = at
    and key = was;
  delete from daily
  where org = old.org
    and day = at
    and key = was
    and calls <= 0;
  insert into daily as d
    values (new.org, at, bucket (new.device, new.project, new.provider, new.model, new.outcome), new.device,
      new.project, new.provider, new.model, coalesce(new.outcome, 'none'), 1, num_nonnulls (new.input +
      new.output), coalesce(new.input + new.output, 0), num_nonnulls (new.cost), coalesce(new.cost, 0),
      coalesce(new.failed, false)::int, num_nonnulls (new.duration), coalesce(new.duration, 0), new.ts)
  on conflict (org, day, key)
    do update set
      calls = d.calls + 1, counted = d.counted + excluded.counted, tokens = d.tokens + excluded.tokens,
	priced = d.priced + excluded.priced, cost = d.cost + excluded.cost, failures = d.failures +
	excluded.failures, timed = d.timed + excluded.timed, ms = d.ms + excluded.ms, latest = greatest
	(d.latest, excluded.latest);
  return null;
end
$$;
-- What the reports read. Adding up every event takes longer than the web roles are given. It starts
-- with everything that is there already, while nobody can add to it.
do $$
begin
  if to_regclass('shikaki.daily') is not null then
    return;
  end if;
  lock table shikaki.events in share row exclusive mode;
  create table shikaki.daily (
    org uuid not null references shikaki.orgs,
    day date not null,
    key bytea not null,
    device uuid not null references shikaki.devices,
    project text not null,
    provider text not null,
    model text not null,
    outcome text not null,
    calls bigint not null,
    counted bigint not null,
    tokens numeric not null,
    priced bigint not null,
    cost numeric not null,
    failures bigint not null,
    timed bigint not null,
    ms numeric not null,
    latest timestamptz not null,
    primary key (org, day, key)
  );
  insert into shikaki.daily
  select
    org, day, shikaki.bucket (device, project, provider, model, outcome), device, project, provider, model,
    outcome, count(*), count(input + output), coalesce(sum(input + output), 0), count(cost),
    coalesce(sum(cost), 0), count(*) filter (where failed), count(duration), coalesce(sum(duration), 0), max(ts)
  from (
    select
      e.org, (e.ts at time zone 'UTC')::date as day, e.device, e.project, e.provider, e.model,
      coalesce(e.outcome, 'none') as outcome, e.input, e.output, e.cost, e.failed, e.duration, e.ts
    from
      shikaki.events e) x
  group by
    org, day, device, project, provider, model, outcome;
  create trigger added
    after insert on shikaki.events referencing new table as changed
    for each statement
    execute function shikaki.tally ();
  create trigger removed
    after delete on shikaki.events referencing old table as changed
    for each statement
    execute function shikaki.tally ();
  create trigger judged
    after update of outcome on shikaki.events
    for each row
    when (old.outcome is distinct from new.outcome)
    execute function shikaki.judged ();
end
$$;
