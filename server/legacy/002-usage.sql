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
