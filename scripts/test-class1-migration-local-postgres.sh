#!/usr/bin/env bash
# Cogentia #323: isolated PostgreSQL qualification of the class-1 candidate.
# Requires a PostgreSQL bin directory; no network, production DB, or sudo.
set -euo pipefail
umask 077
repo="$(cd "$(dirname "$0")/.." && pwd)"
migrations="${1:-$repo/apps/platform/supabase/migrations}"
candidate="${2:-$repo/apps/platform/supabase/migrations/20261222225438_class1_documentary_account_reference.sql}"
: "${PG_BIN:?Point PG_BIN to an installed or extracted PostgreSQL bin directory}"
work="$(mktemp -d /tmp/class1-qualification.XXXXXX)"
started=0
cleanup() {
  if [ "$started" = 1 ]; then "$PG_BIN/pg_ctl" -D "$work/data" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
mkdir "$work/socket"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD PGAPPNAME PGUSER
export PGHOST="$work/socket" PGPORT=15432 PGDATABASE=postgres PGSSLMODE=disable
args=(-D "$work/data" -U fixture_admin --auth=trust --no-sync --locale=C --encoding=UTF8)
if [ -n "${PG_SHARE:-}" ]; then args+=(-L "$PG_SHARE"); fi
"$PG_BIN/initdb" "${args[@]}" >"$work/init.log"
"$PG_BIN/pg_ctl" -D "$work/data" -l "$work/server.log" -o "-h '' -k $work/socket -p $PGPORT -c jit=off -c fsync=off" -w start >/dev/null
started=1
psql_base=("$PG_BIN/psql" -X -w -v ON_ERROR_STOP=1 -At -F '|')
admin() { "${psql_base[@]}" -U fixture_admin "$@"; }
runtime() { "${psql_base[@]}" -U identity_registry_runtime "$@"; }
assert_eq() { if [ "$1" != "$2" ]; then printf 'FAIL: expected %s, got %s\n' "$2" "$1" >&2; exit 1; fi; }
deny() {
  if runtime -v VERBOSITY=verbose -c "$1" >"$work/denied.out" 2>&1; then
    printf 'FAIL: unexpectedly authorized: %s\n' "$1" >&2; exit 1
  fi
  grep -q '42501' "$work/denied.out" || { cat "$work/denied.out" >&2; exit 1; }
}
issuer=https://class1-fixture.invalid
legacy=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
account=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb
race_account=cccccccc-cccc-4ccc-8ccc-cccccccccccc
bind_account=dddddddd-dddd-4ddd-8ddd-dddddddddddd
admin <<'SQL' >/dev/null
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE identity_registry_runtime LOGIN;
CREATE TABLE public.instances(subject_ref text NOT NULL,subject_kind text NOT NULL);
SQL
for m in 20261218104814_class1_identity_registry.sql 20261218105945_class1_identity_registry_operations.sql 20261218110046_class1_identity_registry_proof_bound.sql; do
  admin -f "$migrations/$m" >/dev/null
done
admin -c 'GRANT identity_registry_worker TO identity_registry_runtime' >/dev/null
old="$(runtime -c "SELECT code FROM identity_registry.allocate('$legacy','$issuer','legacy@example.invalid','fixture:proof')")"
[ "${#old}" -eq 9 ]
admin -f "$candidate" >/dev/null
assert_eq "$(runtime -c "SELECT code FROM identity_registry.identities WHERE account_ref='$legacy'")" "$old"
assert_eq "$(runtime -c 'SELECT current_user')" identity_registry_runtime
admin -c "INSERT INTO public.instances VALUES ('subject:fixture:a','living_person'),('subject:fixture:b','living_person'),('subject:fixture:race','living_person'),('subject:fixture:bind','living_person'),('subject:fixture:conflict','living_person')" >/dev/null
doc="$(admin -c "SELECT record_id FROM identity_registry.reserve_subject('$issuer','subject:fixture:a','fixture:source')")"
doccode="$(admin -c "SELECT code FROM identity_registry.identities WHERE record_id='$doc'")"
assert_eq "$(runtime -c "SELECT count(*) FROM identity_registry.identities WHERE record_id='$doc'")" 0
assert_eq "$(runtime -c "SELECT count(*) FROM identity_registry.events WHERE record_id='$doc'")" 0
assert_eq "$(runtime -c 'SELECT count(*) FROM identity_registry.identities')" 1
deny 'SELECT * FROM identity_registry.subject_links'
deny "SELECT * FROM identity_registry.reserve_subject('$issuer','subject:fixture:b','fixture:source')"
deny "SELECT * FROM identity_registry.bind_verified_subject('$issuer','subject:fixture:a','$account','a@example.invalid','fixture:proof')"
deny "INSERT INTO identity_registry.email_addresses(email,record_id,is_primary,proof_ref) VALUES ('bad@example.invalid','$doc',true,'fixture')"
deny "INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref) VALUES (gen_random_uuid(),'$doc','allocated',clock_timestamp(),'fixture')"
deny "INSERT INTO identity_registry.identities(record_id,issuer,code,created_at) VALUES (gen_random_uuid(),'$issuer','100000000',clock_timestamp())"
printf 'PASS runtime role cannot discover or modify documentary-only reservations\n'
assert_eq "$(admin -c "SELECT code FROM identity_registry.bind_verified_subject('$issuer','subject:fixture:a','$account','a@example.invalid','fixture:proof')")" "$doccode"
assert_eq "$(runtime -c "SELECT code,created FROM identity_registry.allocate('$account','$issuer','a@example.invalid','fixture:proof')")" "$doccode|f"
assert_eq "$(runtime -c "SELECT record_id,code FROM identity_registry.resolve_email('a@example.invalid')")" "$account|$doccode"
assert_eq "$(runtime -c "SELECT account_ref,code FROM identity_registry.identities WHERE account_ref='$account'")" "$account|$doccode"
assert_eq "$(runtime -c "SELECT identity_registry.link_email('$account','alias@example.invalid','fixture:proof')")" t
assert_eq "$(runtime -c "SELECT identity_registry.link_email('$account','alias@example.invalid','fixture:proof')")" f
assert_eq "$(runtime -c "SELECT record_id,code FROM identity_registry.resolve_email('alias@example.invalid')")" "$account|$doccode"
assert_eq "$(runtime -c "SELECT count(*) FROM identity_registry.events WHERE event_type LIKE 'subject_%'")" 0
deny "INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref) VALUES (gen_random_uuid(),'$doc','subject_reserved',clock_timestamp(),'fixture')"
assert_eq "$(admin -c "SELECT code FROM identity_registry.bind_verified_subject('$issuer','subject:fixture:b','$legacy','legacy@example.invalid','fixture:proof')")" "$old"
printf 'PASS historical identity, both linkage orders, authenticated API, alias and private provenance\n'
parallel_pair() {
  local caller="$1" query="$2" left right
  "$caller" -c "$query" >"$work/left" & left=$!
  "$caller" -c "$query" >"$work/right" & right=$!
  wait "$left"; wait "$right"
  local l r
  l="$(cat "$work/left")"; r="$(cat "$work/right")"
  assert_eq "${l%|*}" "${r%|*}"
  assert_eq "$(printf '%s\n' "${l##*|}" "${r##*|}" | sort | tr '\n' ' ')" 'f t '
}
parallel_pair admin "SELECT code,created FROM identity_registry.reserve_subject('$issuer','subject:fixture:race','fixture:source')"
parallel_pair runtime "SELECT code,created FROM identity_registry.allocate('$race_account','$issuer','race@example.invalid','fixture:proof')"
admin -c "SELECT * FROM identity_registry.reserve_subject('$issuer','subject:fixture:bind','fixture:source')" >/dev/null
parallel_pair admin "SELECT code,created FROM identity_registry.bind_verified_subject('$issuer','subject:fixture:bind','$bind_account','bind@example.invalid','fixture:proof')"
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.subject_links WHERE subject_ref='subject:fixture:race'")" 1
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.events e JOIN identity_registry.subject_links s USING(record_id) WHERE s.subject_ref='subject:fixture:race' AND e.event_type='subject_reserved'")" 1
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.events e JOIN identity_registry.identities i USING(record_id) WHERE i.account_ref='$race_account' AND e.event_type='allocated'")" 1
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.events e JOIN identity_registry.subject_links s USING(record_id) WHERE s.subject_ref='subject:fixture:bind' AND e.event_type='subject_account_bound'")" 1
printf 'PASS independent sessions: first Subject reservation, first authenticated allocation and verified binding\n'
admin -c "SELECT * FROM identity_registry.reserve_subject('$issuer','subject:fixture:conflict','fixture:source')" >/dev/null
if admin -c "SELECT * FROM identity_registry.bind_verified_subject('$issuer','subject:fixture:conflict','$race_account','race@example.invalid','fixture:proof')" >"$work/conflict" 2>&1; then
  printf 'FAIL expected distinct allocations to conflict\n' >&2; exit 1
fi
grep -q allocation_conflict "$work/conflict"
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.subject_links s JOIN identity_registry.identities i USING(record_id) WHERE s.subject_ref='subject:fixture:conflict' AND i.account_ref IS NULL")" 1
printf 'PASS no silent merge after independent reservations\n'
printf 'PASS all local PostgreSQL class-1 qualification groups\n'
