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
  budget numeric;
  named text := coalesce(p ->> 'id', p ->> 'person');
  former text;
  noted boolean := true;
  rest integer := 0;
  cutoff timestamptz;
  settings version;
  known boolean := false;
  -- Who asks. The role of a request from the web stays visible although the function runs as its owner.
  -- A connection of the administrator is one whose own login may act as that owner, whatever role it
  -- has taken on. Everything else counts as the public role.
  caller text := case when current_setting('role', true) in ('anon', 'authenticated') then
    current_setting('role', true)
  when pg_has_role(session_user, current_user, 'MEMBER')
    and coalesce(current_setting('request.method', true), '') = '' then
    'direct'
  else
    'anon'
  end;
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
  select
    * into settings
  from
    version;
  if caller = 'anon' and not settings.anon then
    raise exception 'Invalid device';
  end if;
  if octet_length(p::text) > 4000000 then
    raise exception 'Too large';
  end if;
  if action = 'check' and caller <> 'anon' then
    return '{"version":1}';
  end if;
  if action = 'invitation' then
    -- Shows an invitation to whoever holds it, and leaves it usable.
    select
      i.* into link
    from
      invites i
      join orgs o on o.id = i.org
    where
      i.digest = sha256 (convert_to(p ->> 'invite', 'utf8'))
      and (i.keyed
        or caller <> 'anon');
    if not found then
      raise exception 'Invalid invitation';
    end if;
    if link.expires <= now() then
      raise exception 'Expired invitation';
    end if;
    return jsonb_build_object('version', 1, 'invitation', jsonb_build_object('org', link.org, 'name', (
          select
            name
          from orgs
          where
            id = link.org), 'person', link.person, 'team', coalesce(link.team, ''), 'access', link.access,
	      'expires', link.expires));
  end if;
  if length(coalesce(secret, '')) not between 32 and 150 then
    raise exception 'Device required';
  end if;
  if action = 'register' and caller = 'anon' then
    -- The answer may have been lost on its way. The same key gets the same membership again.
    select
      * into who
    from
      devices
    where
      digest = sha256 (convert_to(secret, 'utf8'))
      and login is null
      and not revoked;
    known := found;
  end if;
  if known then
    null;
  elsif action = 'register' then
    if nullif (p ->> 'invite', '') is null then
      if not (caller = 'direct' or (caller = 'authenticated' and not settings.keyed)) then
        raise exception 'Invalid invitation';
      end if;
      link.access := 'owner';
    else
      -- An invitation for people with an account is no use without one, and looks like none at all.
      select
        * into link
      from
        invites
      where
        digest = sha256 (convert_to(p ->> 'invite', 'utf8'))
        and (invites.keyed
          or caller <> 'anon');
      -- The organization first, as everywhere, so that withdrawing and joining wait for each other.
      perform
        1
      from
        orgs
      where
        id = link.org
      for share;
      delete from invites
      where digest = link.digest
      returning
        * into link;
      if not found then
        raise exception 'Invalid invitation';
      end if;
      if link.expires <= now() then
        raise exception 'Expired invitation';
      end if;
    end if;
    if link.org is null and link.access = 'owner' then
      insert into orgs (name, keyed)
        values (left (p ->> 'name', 128), coalesce(link.keyed, false))
      returning
        * into company;
      link.org := company.id;
    end if;
    -- Whoever starts an organization gives their own name. Everybody else was named by the invitation.
    if link.access = 'owner' then
      link.person := coalesce(link.person, left (p ->> 'person', 128));
      link.team := coalesce(link.team, left (p ->> 'team', 128), '');
    end if;
    insert into devices (org, person, team, access, login, digest)
      values (link.org, link.person, coalesce(link.team, ''), link.access, subject_id, sha256 (convert_to(secret, 'utf8')))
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
  -- Changes come one after the other, and wait for usage that is on its way in. Reading waits for nobody.
  if action in ('invite', 'withdraw', 'revoke', 'policy', 'purge') then
    perform
      1
    from
      orgs
    where
      id = who.org
    for no key update;
  elsif action = 'outcome' or (action = 'sync' and jsonb_typeof(p -> 'events') = 'array' and p -> 'events' <> '[]') then
    perform
      1
    from
      orgs
    where
      id = who.org
    for share;
  end if;
  select
    * into company
  from
    orgs
  where
    id = who.org;
  -- Meanwhile somebody may have revoked the device that asks.
  select
    * into who
  from
    devices
  where
    id = who.id;
  if who.revoked then
    if action = 'sync' then
      return '{"version":1,"revoked":true}';
    end if;
    raise exception 'Invalid device';
  end if;
  if action in ('invite', 'withdraw', 'revoke', 'policy', 'purge') then
    if who.access not in ('owner', 'admin') then
      raise exception 'Forbidden';
    end if;
    if action = 'invite' then
      if coalesce(p ->> 'access', '')
	not in ('admin', 'member', 'viewer') or (who.access = 'admin' and p ->>
	  'access' = 'admin') then
        raise exception 'Role';
      end if;
      delete from invites
      where org = who.org
        and expires < now() - interval '7 days';
      if (
        select
          count(*)
        from
          invites
        where
          org = who.org) >= 1000 then
        raise exception 'Too many invitations';
      end if;
      code := replace(gen_random_uuid ()::text || gen_random_uuid ()::text, '-', '');
      insert into invites (digest, org, team, person, access, keyed, issuer)
	values (sha256 (convert_to(code, 'utf8')), who.org, left (p ->> 'team', 128), left (p ->>
	  'person', 128), p ->> 'access', company.keyed, who.id);
    elsif action = 'withdraw' then
      delete from invites
      where org = who.org
        and id = (p ->> 'id')::uuid
        and (who.access = 'owner'
          or access in ('member', 'viewer'))
      returning
        person into named;
      if not found then
        raise exception 'Invitation';
      end if;
    elsif action = 'revoke' then
      -- Owners may revoke each other but never themselves, so one always stays.
      update
        devices
      set
        revoked = true
      where
        org = who.org
        and id = (p ->> 'id')::uuid
        and id <> who.id
        and not revoked
        and (who.access = 'owner'
          or access in ('member', 'viewer'))
      returning
        access into former;
      if not found then
        raise exception 'Device';
      end if;
      -- Nobody comes back with an invitation made beforehand. Where nobody knows who made it, it goes too.
      delete from invites
      where org = who.org
        and (issuer = (p ->> 'id')::uuid
          or (issuer is null
            and former in ('owner', 'admin')));
    elsif action = 'policy' then
      if jsonb_typeof(p -> 'policy') <> 'object' then
        raise exception 'Policy';
      end if;
      noted := company.policy is distinct from p -> 'policy';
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
          id = any (array (
              select
                id
              from events
              where
                org = who.org
                and content is not null limit 20000));
        get diagnostics rest = row_count;
      end if;
    else
      -- The caller asks again until nothing is left. One request is not given the time for all of it.
      select
        not exists (
          select
            1
          from
            audit a
          where
            a.org = who.org
            and a.actor = who.person
            and a.action = 'purge'
            and a.ts > now() - interval '1 minute') into noted;
      delete from events
      where id = any (array (
            select
              id
            from events
          where
            org = who.org limit 20000));
      get diagnostics rest = row_count;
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
    elsif jsonb_array_length(p -> 'events') > 500 then
      raise exception 'Too large';
    else
      for entry in select value from jsonb_array_elements(p -> 'events') loop
        -- Reject malformed records locally. Database failures still abort the whole sync.
        begin
          if jsonb_typeof(entry -> 'provider') is distinct from 'string'
            or jsonb_typeof(entry -> 'model') is distinct from 'string'
            or jsonb_typeof(entry -> 'project') is distinct from 'string'
            or greatest (length(entry ->> 'provider'), length(entry ->> 'model'), length(entry ->> 'project')) > 300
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
  if action not in ('report', 'sync', 'outcome') and not known and noted then
    insert into audit (org, actor, action, target)
      values (who.org, who.person, action, named);
  end if;
  cutoff := now() - make_interval(days => greatest (coalesce((company.policy ->> 'days')::int, 90), 1));
  if action in ('sync', 'policy') then
    -- A part at a time, and never one that another device is removing already.
    delete from events
    where id = any (array (
          select
            id
          from events
          where
            org = who.org
            and ts < cutoff
          order by
            ts
          limit 5000
          for update
            skip locked));
  end if;
  select
    sum(
      cost) into budget
  from
    daily
  where
    org = who.org
    and day >= date_trunc('month', now() at time zone 'UTC')::date
    and priced > 0;
  result := jsonb_build_object('version', 1, 'org', company.id, 'name',
    company.name, 'person', who.person, 'access', who.access, 'team', who.team,
    'policy', company.policy, 'spent', budget, 'invite', code, 'keyed', company.keyed, 'left', rest = 20000);
  if action = 'sync' then
    result := result || jsonb_build_object('skipped', skipped);
  end if;
  if action = 'report' then
    result := result || jsonb_build_object('rows', coalesce((
        select
          jsonb_agg(x)
        from (
          select
	    d.person, d.team, e.project, e.provider, e.model, e.day, e.outcome, sum(e.calls) as calls, case when
	      sum(e.counted) = sum(e.calls) then
            sum(e.tokens)
          end as tokens, case when sum(e.priced) = sum(e.calls) then
            sum(e.cost)
          end as
          cost, sum(e.failures) as failures, case when sum(e.timed) > 0 then
            sum(e.ms)
          end as ms from daily e
          join devices d on d.id = e.device
          where
            e.org = who.org
            and e.day >= (cutoff at time zone 'UTC')::date
            and (who.access <> 'member'
              or d.id = who.id)
          group by 1, 2, 3, 4, 5, 6, 7 order by 6 desc) x), '[]'));
    if who.access in ('owner', 'admin') then
      result := result || jsonb_build_object('devices', (
          select
            jsonb_agg(jsonb_build_object('id', id, 'person', person, 'team', team, 'access', access, 'revoked', revoked,
	      'own', id = who.id, 'lastUse', used.latest) order by person, id)
          from devices
          left join (
            select
              device, max(latest) as latest
            from daily
            where
              daily.org = who.org
            group by device) used on used.device = devices.id
          where
            org = who.org), 'invites', (
              select
                jsonb_agg(jsonb_build_object('id', id, 'person', coalesce(person, ''), 'team', coalesce(team, ''), 'access', access,
                  'expires', expires) order by expires desc)
            from invites
            where
              org = who.org
              and expires > now()), 'audit', (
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
  revoke all on schema shikaki from anon;
  revoke all on all tables in schema shikaki from anon;
  revoke all on function shikaki.visible (uuid, uuid) from anon;
  -- People who joined with a link call as anon. Updating the tables must not lock them out.
  if exists (
    select
      1
    from
      shikaki.version
    where
      anon) then
  grant execute on function public.shikaki_rpc (text, jsonb) to anon;
else
  revoke all on function public.shikaki_rpc (text, jsonb) from anon;
end if;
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
