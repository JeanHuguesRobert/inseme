-- Applied to JHN through Supabase migration class1_identity_registry, 20261218104814.
-- Schema only: private identity records and proofs are not versioned in Git.
create schema identity_registry;
revoke all on schema identity_registry from public, anon, authenticated, service_role;
create table identity_registry.identities (
  record_id uuid primary key,
  issuer text not null,
  code text not null check (code ~ '^1[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$'),
  created_at timestamptz not null,
  unique (issuer, code)
);
create table identity_registry.email_addresses (
  email text primary key check (email = lower(btrim(email)) and position('@' in email)>1),
  record_id uuid not null references identity_registry.identities(record_id),
  is_primary boolean not null default false,
  proof_ref text not null
);
create unique index identity_one_primary_email on identity_registry.email_addresses(record_id) where is_primary;
create table identity_registry.events (
  sequence bigint generated always as identity unique,
  event_id uuid primary key,
  record_id uuid not null references identity_registry.identities(record_id),
  event_type text not null,
  occurred_at timestamptz not null,
  proof_ref text
);
create index identity_events_record_order on identity_registry.events(record_id, sequence);
alter table identity_registry.identities enable row level security;
alter table identity_registry.email_addresses enable row level security;
alter table identity_registry.events enable row level security;
revoke all on all tables in schema identity_registry from public, anon, authenticated, service_role;
revoke all on all sequences in schema identity_registry from public, anon, authenticated, service_role;
comment on schema identity_registry is 'Private class-1 identity registry. Stable references and contacts, not an authentication or mandate authority. Administrative access only until scoped service access is qualified.';
comment on table identity_registry.events is 'Append-only application journal. No raw messages or credentials. Preserve event IDs and occurrence times on import.';
