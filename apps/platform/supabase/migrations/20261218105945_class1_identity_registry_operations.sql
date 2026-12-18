-- Private registrar operations. No HTTP exposure or login credential.
create role identity_registry_worker nologin noinherit;
grant usage on schema identity_registry to identity_registry_worker;
grant select, insert on identity_registry.identities, identity_registry.email_addresses, identity_registry.events to identity_registry_worker;
grant usage on sequence identity_registry.events_sequence_seq to identity_registry_worker;
create policy registry_worker_select_identities on identity_registry.identities for select to identity_registry_worker using (true);
create policy registry_worker_insert_identities on identity_registry.identities for insert to identity_registry_worker with check (true);
create policy registry_worker_select_addresses on identity_registry.email_addresses for select to identity_registry_worker using (true);
create policy registry_worker_insert_addresses on identity_registry.email_addresses for insert to identity_registry_worker with check (true);
create policy registry_worker_select_events on identity_registry.events for select to identity_registry_worker using (true);
create policy registry_worker_insert_events on identity_registry.events for insert to identity_registry_worker with check (true);

create function identity_registry.draw_code() returns text language plpgsql volatile
set search_path = pg_catalog as $$
declare n bigint; s text := ''; i integer; alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
begin
  n := ('x'||left(replace(gen_random_uuid()::text,'-',''),10))::bit(40)::bigint;
  for i in 1..8 loop
    s := substr(alphabet,(n & 31)::integer+1,1)||s;
    n := n >> 5;
  end loop;
  return '1'||s;
end $$;

create function identity_registry.allocate(p_record_id uuid,p_issuer text,p_email text,p_proof_ref text)
returns table(code text,created boolean) language plpgsql volatile security invoker
set search_path = pg_catalog as $$
declare existing identity_registry.identities%rowtype; candidate text; attempt integer;
begin
  p_email:=lower(btrim(p_email));
  if p_record_id is null or p_issuer is null or p_issuer !~ '^https://[^/?#]+$' or
     p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or
     p_proof_ref is null or p_proof_ref !~ '^[A-Za-z0-9:._-]{1,256}$' then
    raise exception 'invalid_verified_identity';
  end if;
  for attempt in 1..128 loop
    select i.* into existing from identity_registry.identities i where i.record_id=p_record_id;
    if found then
      if existing.issuer<>p_issuer or not exists(select 1 from identity_registry.email_addresses e where e.record_id=p_record_id and e.is_primary and e.email=p_email) then
        raise exception 'identity_conflict';
      end if;
      return query select existing.code,false;return;
    end if;
    insert into identity_registry.identities(record_id,issuer,code,created_at)
      values(p_record_id,p_issuer,identity_registry.draw_code(),clock_timestamp())
      on conflict do nothing returning identities.code into candidate;
    if found then
      insert into identity_registry.email_addresses(email,record_id,is_primary,proof_ref) values(p_email,p_record_id,true,p_proof_ref);
      insert into identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
        values(gen_random_uuid(),p_record_id,'allocated',clock_timestamp(),p_proof_ref);
      return query select candidate,true;return;
    end if;
  end loop;
  raise exception '3code_allocation_exhausted';
end $$;

create function identity_registry.link_email(p_record_id uuid,p_email text,p_proof_ref text)
returns boolean language plpgsql volatile security invoker
set search_path = pg_catalog as $$
declare existing uuid;
begin
  p_email:=lower(btrim(p_email));
  if p_record_id is null or p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or
     p_proof_ref is null or p_proof_ref !~ '^[A-Za-z0-9:._-]{1,256}$' then
    raise exception 'invalid_verified_contact';
  end if;
  insert into identity_registry.email_addresses(email,record_id,is_primary,proof_ref) values(p_email,p_record_id,false,p_proof_ref)
    on conflict (email) do nothing;
  if found then
    insert into identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
      values(gen_random_uuid(),p_record_id,'email_linked',clock_timestamp(),p_proof_ref);
    return true;
  end if;
  select a.record_id into existing from identity_registry.email_addresses a where a.email=p_email;
  if existing is distinct from p_record_id then raise exception 'email_already_linked'; end if;
  return false;
end $$;
create function identity_registry.resolve_email(p_email text)
returns table(record_id uuid,issuer text,code text) language sql stable security invoker
set search_path = pg_catalog as $$
  select i.record_id,i.issuer,i.code from identity_registry.identities i join identity_registry.email_addresses a using(record_id)
  where a.email=lower(btrim(p_email))
$$;

revoke execute on all functions in schema identity_registry from public, anon, authenticated, service_role;
grant execute on function identity_registry.draw_code(), identity_registry.allocate(uuid,text,text,text), identity_registry.link_email(uuid,text,text), identity_registry.resolve_email(text) to identity_registry_worker;
comment on role identity_registry_worker is 'No-login capability role for the private class-1 registry; a separately provisioned service login may inherit it. No UPDATE or DELETE grants.';
