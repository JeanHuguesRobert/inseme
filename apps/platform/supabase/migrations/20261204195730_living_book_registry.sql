-- Candidate only: Cogentia #353 / #323, Capable #164.
-- Operational target JHN; no production application by this script.
create schema living_book_registry;
revoke all on schema living_book_registry from public;
create table living_book_registry.codes (
  record_id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^3[0-9A-HJKMNP-TV-Z]{2}-[0-9A-HJKMNP-TV-Z]{3}-[0-9A-HJKMNP-TV-Z]{3}$'),
  object_kind text not null,
  object_id uuid not null,
  created_at timestamptz not null default now(),
  unique(object_kind,object_id)
);
-- Removable initial allocation policy, not the identity of a code record.
create unique index codes_initial_unique on living_book_registry.codes(code);
create table living_book_registry.books (
  book_id text primary key,
  packet jsonb not null default '{}' check(jsonb_typeof(packet)='object')
);
create table living_book_registry.editions (
  edition_id uuid primary key default gen_random_uuid(),
  book_id text not null references living_book_registry.books,
  predecessor_id uuid unique references living_book_registry.editions,
  state text not null default 'preparing' check(state in ('preparing','frozen')),
  revision bigint not null default 0,
  packet jsonb not null default '{}' check(jsonb_typeof(packet)='object'),
  freeze_evidence jsonb,
  check((state='frozen') = (freeze_evidence is not null))
);
create unique index one_preparing_edition on living_book_registry.editions(book_id) where state='preparing';
create table living_book_registry.edition_revisions (
  edition_id uuid not null references living_book_registry.editions,
  revision bigint not null,
  packet jsonb not null,
  changed_at timestamptz not null default now(),
  primary key(edition_id,revision)
);
alter table living_book_registry.codes enable row level security;
alter table living_book_registry.books enable row level security;
alter table living_book_registry.editions enable row level security;
alter table living_book_registry.edition_revisions enable row level security;
create function living_book_registry.draw_code() returns text language plpgsql volatile as $$
declare n bigint; s text := ''; i integer; alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
begin
  n := ('x'||left(replace(gen_random_uuid()::text,'-',''),10))::bit(40)::bigint;
  for i in 1..8 loop
    s := substr(alphabet, (n & 31)::integer+1, 1)||s;
    n := n >> 5;
  end loop;
  return '3'||substr(s,1,2)||'-'||substr(s,3,3)||'-'||substr(s,6,3);
end $$;
create function living_book_registry.reserve_code(k text, obj uuid) returns text language plpgsql as $$
declare c text; attempt integer;
begin
  select code into c from living_book_registry.codes where object_kind=k and object_id=obj;
  if found then return c; end if;
  for attempt in 1..100 loop
    insert into living_book_registry.codes(code,object_kind,object_id)
      values(living_book_registry.draw_code(),k,obj) on conflict do nothing returning code into c;
    if found then return c; end if;
    select code into c from living_book_registry.codes where object_kind=k and object_id=obj;
    if found then return c; end if;
  end loop;
  raise exception 'allocation attempts exhausted';
end $$;
create function living_book_registry.current_edition(b text) returns uuid language sql stable as $$
 select edition_id from living_book_registry.editions where book_id=b and state='preparing'
$$;
create function living_book_registry.create_edition(b text) returns uuid language plpgsql as $$
declare e uuid;
begin
  insert into living_book_registry.books(book_id) values(b) on conflict do nothing;
  perform 1 from living_book_registry.books where book_id=b for update;
  e:=living_book_registry.current_edition(b);
  if e is not null then return e; end if;
  insert into living_book_registry.editions(book_id) values(b) returning edition_id into e;
  perform living_book_registry.reserve_code('edition',e);
  insert into living_book_registry.edition_revisions(edition_id,revision,packet) values(e,0,'{}');
  return e;
end $$;
-- Recursive object patch; explicit JSON null is a value, absent keys survive.
create function living_book_registry.merge_packet(base jsonb, patch jsonb) returns jsonb
language plpgsql immutable as $$
declare k text; v jsonb; result jsonb := base;
begin
  for k,v in select key,value from jsonb_each(patch) loop
    if jsonb_typeof(result->k)='object' and jsonb_typeof(v)='object' then
      result := jsonb_set(result,array[k],living_book_registry.merge_packet(result->k,v));
    else
      result := jsonb_set(result,array[k],v);
    end if;
  end loop;
  return result;
end $$;
create function living_book_registry.revise_edition(e uuid, expected bigint, patch jsonb) returns bigint language plpgsql as $$
declare rev bigint; p jsonb;
begin
  if patch is null or jsonb_typeof(patch)<>'object' then raise exception 'object patch required'; end if;
  update living_book_registry.editions set packet=living_book_registry.merge_packet(packet,patch),revision=revision+1
    where edition_id=e and state='preparing' and revision=expected returning revision,packet into rev,p;
  if not found then raise exception 'stale revision or frozen edition'; end if;
  insert into living_book_registry.edition_revisions(edition_id,revision,packet) values(e,rev,p);
  return rev;
end $$;
create function living_book_registry.freeze_edition(e uuid, expected bigint, evidence jsonb) returns uuid language plpgsql as $$
declare b text; old living_book_registry.editions%rowtype; successor uuid;
begin
  if evidence is null or jsonb_typeof(evidence)<>'object' or coalesce(evidence->>'sha256','') !~ '^[a-f0-9]{64}$' then
    raise exception 'freeze evidence hash required';
  end if;
  select book_id into strict b from living_book_registry.editions where edition_id=e;
  perform 1 from living_book_registry.books where book_id=b for update;
  select * into strict old from living_book_registry.editions where edition_id=e for update;
  if old.state='frozen' then
    if old.freeze_evidence is distinct from evidence then raise exception 'conflicting freeze evidence'; end if;
    select edition_id into strict successor from living_book_registry.editions where predecessor_id=e;
    return successor;
  end if;
  if old.revision<>expected then raise exception 'stale revision'; end if;
  update living_book_registry.editions set state='frozen',freeze_evidence=evidence where edition_id=e;
  insert into living_book_registry.editions(book_id,predecessor_id) values(b,e) returning edition_id into successor;
  perform living_book_registry.reserve_code('edition',successor);
  insert into living_book_registry.edition_revisions(edition_id,revision,packet) values(successor,0,'{}');
  return successor;
end $$;
create function living_book_registry.resolve_3code(c text) returns setof living_book_registry.codes language sql stable as $$
 select * from living_book_registry.codes where code=c order by record_id
$$;
revoke execute on all functions in schema living_book_registry from public;
revoke all on schema living_book_registry from anon, authenticated;
revoke all on all tables in schema living_book_registry from public, anon, authenticated;
revoke execute on all functions in schema living_book_registry from anon, authenticated;
grant usage on schema living_book_registry to service_role;
grant select, insert, update on all tables in schema living_book_registry to service_role;
grant execute on all functions in schema living_book_registry to service_role;
