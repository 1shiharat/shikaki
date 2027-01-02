-- A digest identifies a device. Invitations expire before a device can inherit the role.
begin;
-- Counting what an older version stored can take longer than a request may.
set local statement_timeout = '10min';
create schema if not exists shikaki;
revoke all on schema shikaki from public;
create table if not exists shikaki.version (
  n int primary key
);
insert into shikaki.version
  values (1)
on conflict
  do nothing;
do $$
begin
  if exists (
    select
      1
    from
      shikaki.version
    where
      n <> 1) then
  raise exception 'Schema version mismatch';
end if;
end
$$;
-- `anon`: the public web role may call the function, which then asks for the key of a device or an
-- invitation made for that. `keyed`: nobody makes an organization over the web without a start code,
-- also not with an account.
alter table shikaki.version
  add column if not exists keyed boolean not null default false,
  add column if not exists anon boolean not null default false;
create table if not exists shikaki.orgs (
  id uuid primary key default gen_random_uuid (),
  name text not null,
  policy jsonb not null default '{}'
);
create table if not exists shikaki.devices (
  id uuid primary key default gen_random_uuid (),
  org uuid not null references shikaki.orgs,
  person text not null,
  team text not null,
  access text not null check (access in ('owner', 'admin', 'member', 'viewer')),
  login text,
  digest bytea unique not null,
  revoked boolean default false
);
create table if not exists shikaki.invites (
  digest bytea primary key,
  org uuid references shikaki.orgs,
  team text,
  person text,
  access text,
  expires timestamptz default now() + interval '7 days'
);
-- Whether people join with a link alone. An organization whose people sign in at Supabase never
-- changes to that, and neither do its invitations.
alter table shikaki.orgs
  add column if not exists keyed boolean not null default false;
-- An invitation goes when the device that made it is revoked. Older ones do not know who that was.
alter table shikaki.invites
  add column if not exists id uuid not null default gen_random_uuid (),
  add column if not exists keyed boolean not null default false,
  add column if not exists issuer uuid;
