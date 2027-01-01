-- A digest identifies a device. Invitations expire before a device can inherit the role.
begin;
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
