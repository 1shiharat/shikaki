-- Hide all rows by default. The only direct read grant is limited to metadata.
alter table shikaki.version enable row level security;
alter table shikaki.orgs enable row level security;
alter table shikaki.devices enable row level security;
alter table shikaki.invites enable row level security;
alter table shikaki.events enable row level security;
alter table shikaki.daily enable row level security;
alter table shikaki.audit enable row level security;
create or replace function shikaki.subject ()
  returns text
  language sql
  stable
  set search_path = pg_catalog
  as $$
  select
    coalesce(nullif (current_setting('request.jwt.claim.sub', true), ''),nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'sub')
$$;
create or replace function shikaki.visible (o uuid, d uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, shikaki
  as $$
  select
    exists (
      select
        1
      from
        devices
      where
        org = o
        and login = shikaki.subject ()
        and not revoked
        and (access <> 'member'
          or id = d))
$$;
drop policy if exists scoped on shikaki.events;
create policy scoped on shikaki.events
  for select
    using (shikaki.visible (org, device));
revoke all on function shikaki.bucket (uuid, text, text, text, text), shikaki.tally (), shikaki.judged () from public;
