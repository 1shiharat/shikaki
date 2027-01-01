-- Derive tenant scope from the device rather than a client-supplied organization.
create or replace function public.shikaki_rpc (action text, p jsonb)
  returns jsonb
  language plpgsql
  security definer
  set search_path = pg_catalog, shikaki, pg_temp
  as $$
declare
  who devices;
  link invites;
  company orgs;
  result jsonb;
  entry jsonb;
  skipped integer := 0;
  price jsonb;
  subject_id text := shikaki.subject ();
  code text;
  secret text := p ->> 'device';
  uid uuid;
  budget numeric;
begin
  if (
    select
      count(*)
    from
      version
    where
      n = 1) <> 1 then
    raise exception 'Schema version mismatch';
  end if;
  if action = 'check' then
    return '{"version":1}';
  end if;
  if length(coalesce(secret, '')) < 32 then
    raise exception 'Device required';
  end if;
  if action = 'register' then
    if nullif (p ->> 'invite', '') is null then
      insert into orgs (name)
        values (p ->> 'name')
      returning
        * into company;
      link.org := company.id;
      link.access := 'owner';
      link.person := p ->> 'person';
      link.team := coalesce(p ->> 'team', '');
    else
      delete from invites
      where digest = sha256 (convert_to(p ->> 'invite', 'utf8'))
        and expires > now()
      returning
        * into link;
      if not found then
        raise exception 'Invalid invitation';
      end if;
    end if;
    insert into devices (org, person, team, access, login, digest)
      values (link.org, link.person, link.team, link.access, subject_id, sha256 (convert_to(secret, 'utf8')))
    returning
      * into who;
  else
    select
      * into who
    from
      devices
    where
      digest = sha256 (convert_to(secret, 'utf8'))
      and login is not distinct from subject_id
      and (not revoked or action = 'sync');
    if not found then
      raise exception 'Invalid device';
    end if;
    if who.revoked then
      return '{"version":1,"revoked":true}';
    end if;
  end if;
  select
    * into company
  from
    orgs
  where
    id = who.org
  for update;
  if action in ('invite', 'revoke', 'policy', 'purge') then
    if who.access not in ('owner', 'admin') then
      raise exception 'Forbidden';
    end if;
    if action = 'invite' then
      if coalesce(p ->> 'access', '')
	not in ('admin', 'member', 'viewer') or (who.access = 'admin' and p ->>
	  'access' = 'admin') then
        raise exception 'Role';
      end if;
      code := gen_random_uuid ()::text;
      insert into invites (digest, org, team, person, access)
	values (sha256 (convert_to(code, 'utf8')), who.org, p ->> 'team', p ->>
	  'person', p ->> 'access');
    elsif action = 'revoke' then
      update
        devices
      set
        revoked = true
      where
        org = who.org
        and id = (p ->> 'id')::uuid
        and access <> 'owner'
        and (who.access = 'owner'
          or access <> 'admin');
      if not found then
        raise exception 'Device';
      end if;
    elsif action = 'policy' then
      if jsonb_typeof(p -> 'policy') <> 'object' then
        raise exception 'Policy';
      end if;
      update
        orgs
      set
        policy = p -> 'policy'
      where
        id = who.org
      returning
        * into company;
      if not coalesce((company.policy ->> 'content')::boolean, false) then
        update
          events
        set
          content = null
        where
          org = who.org;
      end if;
    else
      delete from events
      where org = who.org;
    end if;
  elsif action = 'outcome' then
    if coalesce(p ->> 'value', '')
      not in ('coding', 'testing', 'reviewing', 'learning', 'none') then
      raise exception 'Outcome';
    end if;
    update
      events
    set
      outcome = nullif (p ->> 'value', 'none')
    where
      device = who.id
      and org = who.org
      and id = (p ->> 'id')::uuid;
    if not found then
      raise exception 'Event';
    end if;
  elsif action = 'sync' then
    if jsonb_typeof(p -> 'events') is distinct from 'array' then
      skipped := case when p ? 'events' then 1 else 0 end;
    elsif who.access = 'viewer' then
      skipped := jsonb_array_length(p -> 'events');
    else
      for entry in select value from jsonb_array_elements(p -> 'events') loop
        -- Reject malformed records locally. Database failures still abort the whole sync.
        begin
          if jsonb_typeof(entry -> 'provider') is distinct from 'string'
            or jsonb_typeof(entry -> 'model') is distinct from 'string'
            or jsonb_typeof(entry -> 'project') is distinct from 'string'
            or (entry ->> 'ts')::timestamptz not between to_timestamp(0) and now() + interval '5 minutes'
            or (entry ->> 'input')::bigint not between 0 and 1000000000000
            or (entry ->> 'output')::bigint not between 0 and 1000000000000
            or (entry ->> 'duration')::bigint not between 0 and 1000000000000 then
            skipped := skipped + 1;
            continue;
          end if;
          price := company.policy -> 'prices' -> ((entry ->> 'provider') || '/' || (entry ->> 'model'));
          insert into events (id, org, device, ts, project, provider, model, input, output, cost, failed, duration, content)
            values ((entry ->> 'id')::uuid, who.org, who.id, (entry ->> 'ts')::timestamptz,
              entry ->> 'project', entry ->> 'provider', entry ->> 'model',
              (entry ->> 'input')::bigint, (entry ->> 'output')::bigint,
              ((entry ->> 'input')::bigint * (price ->> 0)::numeric +
               (entry ->> 'output')::bigint * (price ->> 1)::numeric) / 1000000,
              (entry ->> 'failed')::boolean, (entry ->> 'duration')::bigint,
              case when company.policy ->> 'content' = 'true' and p ->> 'consent' = 'true'
                then entry -> 'content' end)
          on conflict do nothing;
        exception when data_exception or not_null_violation then
          skipped := skipped + 1;
        end;
      end loop;
    end if;
  elsif action not in ('register', 'report') then
    raise exception 'Invalid action';
  end if;
  if action not in ('report', 'sync', 'outcome') then
    insert into audit (org, actor, action, target)
      values (who.org, who.person, action, coalesce(p ->> 'id', p ->> 'person'));
  end if;
  delete from events
  where org = who.org
    and ts < now() - make_interval(days => greatest (coalesce((company.policy ->> 'days')::int, 90), 1));
  select
    sum(
      cost) into budget
  from
    events
  where
    org = who.org
    and ts >= date_trunc('month', now(), 'UTC');
  result := jsonb_build_object('version', 1, 'org', company.id, 'name',
    company.name, 'person', who.person, 'access', who.access, 'team', who.team,
    'policy', company.policy, 'spent', budget, 'invite', code);
  if action = 'sync' then
    result := result || jsonb_build_object('skipped', skipped);
  end if;
  if action = 'report' then
    result := result || jsonb_build_object('rows', coalesce((
        select
          jsonb_agg(x)
        from (
          select
	    d.person, d.team, e.project, e.provider, e.model, (e.ts at time zone 'UTC')::date as
	      day, coalesce(e.outcome, 'none') as outcome, count(*) as calls, case when
	      count(e.input + e.output) = count(*) then
            sum(e.input + e.output)
          end as tokens, case when count(e.cost) = count(*) then
            sum(e.cost)
          end as
          cost, count(*) filter (where e.failed) as failures, sum(e.duration) as ms from events e
          join devices d on d.id = e.device
          where
            e.org = who.org
            and (who.access <> 'member'
              or d.id = who.id)
          group by 1, 2, 3, 4, 5, 6, 7 order by 6 desc) x), '[]'));
    if who.access in ('owner', 'admin') then
      result := result || jsonb_build_object('devices', (
          select
	    jsonb_agg(jsonb_build_object('id', id, 'person', person, 'team',
	      team, 'access', access, 'revoked', revoked, 'lastUse', (
                  select
                    max(e.ts)
                from events e
                where
                  e.device = devices.id
                  and e.org = who.org)))
          from devices
          where
            org = who.org), 'audit', (
            select
              jsonb_agg(x)
            from (
              select
                ts, actor, audit.action, target
              from audit
            where
              org = who.org order by ts desc limit 100) x));
    end if;
  end if;
  return result;
end
$$;
revoke all on function public.shikaki_rpc (text, jsonb) from public;
revoke all on function shikaki.visible (uuid, uuid) from public;
do $$
begin
  if exists (
    select
      1
    from
      pg_roles
    where
      rolname = 'anon') then
  revoke all on function public.shikaki_rpc (text, jsonb) from anon;
end if;
  if exists (
    select
      1
    from
      pg_roles
    where
      rolname = 'authenticated') then
  grant execute on function public.shikaki_rpc (text, jsonb) to authenticated;
  grant usage on schema shikaki to authenticated;
  grant execute on function shikaki.visible (uuid, uuid) to authenticated;
  grant select (id, org, device, ts, project, provider, model, input, output, cost, failed, duration) on
    shikaki.events to authenticated;
end if;
end
$$;
commit;
