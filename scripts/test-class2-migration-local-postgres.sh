#!/usr/bin/env bash
# Cogentia #323: isolated PostgreSQL qualification of class-2 concurrency and recovery.
# Requires a PostgreSQL bin directory; no network, production DB, or sudo.
set -euo pipefail
umask 077
repo="$(cd "$(dirname "$0")/.." && pwd)"
migrations="${1:-$repo/apps/platform/supabase/migrations}"
: "${PG_BIN:?Point PG_BIN to an installed or extracted PostgreSQL bin directory}"
work="$(mktemp -d /tmp/class2-qualification.XXXXXX)"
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
issuer=https://class2-fixture.invalid
admin <<'SQL' >/dev/null
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE identity_registry_runtime LOGIN;
CREATE TABLE public.instances (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 canonical_slug text UNIQUE NOT NULL, display_name text, bot_name text,
 subject_ref text NOT NULL, subject_root_ref text UNIQUE NOT NULL,
 status text NOT NULL, deployment_kind text, subject_kind text, is_claimable boolean,
 metadata jsonb, documentary_visibility text, documentary_owner_id uuid, principal_id uuid
);
SQL
for m in 20261218104814_class1_identity_registry.sql 20261218105945_class1_identity_registry_operations.sql 20261218110046_class1_identity_registry_proof_bound.sql 20261222200322_class2_representation_reference_registry.sql 20261222215706_class2_collision_and_list_qualification.sql 20261222225438_class1_documentary_account_reference.sql; do
  admin -f "$migrations/$m" >/dev/null
done
admin -c 'GRANT identity_registry_worker TO identity_registry_runtime' >/dev/null
admin <<'SQL' >/dev/null
INSERT INTO public.instances(canonical_slug,subject_ref,subject_root_ref,status,metadata,documentary_visibility)
SELECT x, 'subject:fixture:s','twin:fixture:'||x,'provisional',
 '{"documentary_only":true,"observer_ref":"twin:fixture:observer"}','restricted'
FROM unnest(ARRAY['a','b','c','d']) AS x;
SQL
allocate() {
  admin -c "SELECT code,created FROM identity_registry.allocate_representation('$issuer','twin:fixture:$1','fixture:source')"
}
# Hold the successful first transaction open while another session attempts
# the same first attribution. It must wait and then replay, not misclassify
# the concurrent insertion as a binding conflict.
admin -c "BEGIN; SELECT code,created FROM identity_registry.allocate_representation('$issuer','twin:fixture:a','fixture:source'); SELECT pg_sleep(2); COMMIT" >"$work/first" &
first=$!
# Observe the holder, rather than relying solely on process launch order.
for i in $(seq 1 50); do
  if [ "$(admin -c "SELECT count(*) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND query LIKE 'BEGIN; SELECT code,created FROM identity_registry.allocate_representation%' AND wait_event='PgSleep'")" = 1 ]; then break; fi
  sleep .05
done
[ "$i" -lt 50 ] || { echo 'FAIL: first transaction not observed'; exit 1; }
allocate a >"$work/replay" &
replay=$!
wait "$first"; wait "$replay"
a="$(grep -E '^2[0-9A-HJKMNP-TV-Z]{8}\|t$' "$work/first")"
b="$(cat "$work/replay")"
assert_eq "$b" "${a%|*}|f"
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_codes WHERE issuer='$issuer'")" 1
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_events")" 1
printf 'PASS overlapping initial attribution: one code, one event, one replay\n'
allocate b >"$work/b" & left=$!
allocate c >"$work/c" & right=$!
wait "$left"; wait "$right"
b="$(cat "$work/b")"; c="$(cat "$work/c")"
[ "${b##*|}" = t ] && [ "${c##*|}" = t ] && [ "${b%|*}" != "${c%|*}" ]
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.list_representations('$issuer','subject:fixture:s')")" 3
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_events")" 3
printf 'PASS concurrent independent representations of the same subject and observer\n'
# The first transaction aborts after allocation. A competing transaction
# must create the reservation itself; no orphan code or event may survive.
admin -c "BEGIN; SELECT code,created FROM identity_registry.allocate_representation('$issuer','twin:fixture:d','fixture:source'); SELECT pg_sleep(2); ROLLBACK" >"$work/abort" &
first=$!
for i in $(seq 1 50); do
  if [ "$(admin -c "SELECT count(*) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND query LIKE 'BEGIN; SELECT code,created FROM identity_registry.allocate_representation%' AND wait_event='PgSleep'")" = 1 ]; then break; fi
  sleep .05
done
[ "$i" -lt 50 ] || { echo 'FAIL: aborting transaction not observed'; exit 1; }
allocate d >"$work/d" & replay=$!
wait "$first"; wait "$replay"
d="$(cat "$work/d")"
assert_eq "${d##*|}" t
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_codes WHERE issuer='$issuer'")" 4
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_events")" 4
deny "SELECT * FROM identity_registry.representation_codes"
deny "SELECT * FROM identity_registry.list_representations('$issuer','subject:fixture:s')"
deny "SELECT * FROM identity_registry.resolve_representation('$issuer','${a%|*}')"
deny "SELECT * FROM identity_registry.allocate_representation('$issuer','twin:fixture:a','fixture:source')"
printf 'PASS aborted initial attribution, recovery, and unchanged application ACL\n'
# Clean shutdown and independent reconnection to the same durable data.
"$PG_BIN/pg_ctl" -D "$work/data" -m fast -w stop >/dev/null
started=0
"$PG_BIN/pg_ctl" -D "$work/data" -l "$work/server.log" -o "-h '' -k $work/socket -p $PGPORT -c jit=off -c fsync=off" -w start >/dev/null
started=1
assert_eq "$(allocate a)" "${a%|*}|f"
assert_eq "$(allocate d)" "${d%|*}|f"
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.list_representations('$issuer','subject:fixture:s')")" 4
assert_eq "$(admin -c "SELECT count(*) FROM identity_registry.representation_events")" 4
printf 'PASS restart and cold reconnection preserve codes and journal\n'
printf 'PASS all local PostgreSQL class-2 qualification groups\n'
