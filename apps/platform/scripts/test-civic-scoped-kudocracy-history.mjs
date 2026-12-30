import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");

const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [a, b, p, t, t2, u, v, p2, v2] = Array.from({ length: 9 }, (_, i) => id(i + 1));
const source = "fixture:survey";
const stamp = "2025-12-01T10:00:00Z";
const tag = (id, name) => ({
  id,
  name,
  description: null,
  created_at: null,
  updated_at: stamp,
  metadata: {},
});
const proposal = (id) => ({
  id,
  title: "Test",
  description: "A ou B",
  author_id: u,
  status: "active",
  created_at: stamp,
  updated_at: null,
  metadata: { historic: true },
});
const vote = (id, proposition_id) => ({
  id,
  user_id: u,
  proposition_id,
  vote_value: "false_choice",
  created_at: stamp,
  updated_at: null,
  metadata: { refusal_reason: "incomplete" },
});
const batch = {
  tags: [tag(t, "Sujet"), tag(t2, "Autre")],
  propositions: [proposal(p)],
  proposition_tags: [{ proposition_id: p, tag_id: t }],
  votes: [vote(v, p)],
  delegations: [],
};
const expected = { tags: 2, propositions: 1, proposition_tags: 1, votes: 1, delegations: 0 };
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
test("real PostgreSQL: atomic historical import, exact replay, no fabricated authority, scoped tally", async () => {
  const db = new PGlite();
  const scalar = async (q, params = []) => Object.values((await db.query(q, params)).rows[0])[0];
  const ingest = (instance, rows, origin = source) =>
    scalar("select public.kudocracy_import_survey($1,$2,$3)", [instance, origin, rows]);
  const tally = (instance, prop) =>
    scalar("select public.kudocracy_scoped_tally($1,$2)", [instance, prop]);
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create table public.instances(id uuid primary key, deployment_kind text not null default 'civic', subject_kind text not null default 'collective', status text not null default 'active', metadata jsonb not null default '{}'); grant select on public.instances to service_role;"
    );
    await db.query("insert into public.instances(id) values($1),($2)", [a, b]);
    const files = (await readdir(migrationDir)).filter((n) =>
      n.endsWith("_civic_scoped_kudocracy_history.sql")
    );
    assert.equal(files.length, 1);
    await db.exec(await readFile(new URL(files[0], migrationDir), "utf8"));
    await db.query(
      "insert into public.instances(id,deployment_kind,subject_kind) values($1,'personal','living_person')",
      [id(99)]
    );
    await db.exec("set role service_role");
    await assert.rejects(ingest(id(99), batch), /unknown_kudocracy_instance/);
    // All five actual historical table shapes, with source UUIDs and nulls.
    assert.deepEqual(await ingest(a, batch), expected);
    assert.deepEqual(await ingest(a, batch), expected);
    await assert.rejects(
      ingest(a, { ...batch, tags: [...batch.tags, batch.tags[0]] }),
      /duplicate_kudocracy_source_identity/
    );
    for (const [table, n] of Object.entries(expected))
      assert.equal(Number(await scalar("select count(*) from public." + table)), n);
    assert.equal(await scalar("select author_id from public.propositions"), u);
    assert.equal(await scalar("select updated_at from public.propositions"), null);
    assert.equal(await scalar("select source_ref from public.votes"), source + "/votes/" + v);
    assert.deepEqual(await scalar("select metadata from public.votes"), batch.votes[0].metadata);
    assert.deepEqual(await tally(a, p), {
      instance_id: a,
      proposition_id: p,
      basis: "historical_direct_rows",
      authoritative: false,
      delegation_status: "not_evaluated",
      approve: 0,
      disapprove: 0,
      blank: 0,
      falseChoice: 1,
      directCount: 1,
    });
    assert.equal(await tally(b, p), null);
    assert.equal(await tally(a, p2), null);
    // Changed replay and cross-instance reuse cannot silently overwrite.
    await assert.rejects(
      ingest(a, { ...batch, propositions: [{ ...proposal(p), title: "Changed" }] }),
      /kudocracy_source_conflict/
    );
    await assert.rejects(ingest(b, batch), /kudocracy_source_conflict/);
    // An invalid link after valid proposal insertion rolls back the full batch.
    const broken = {
      tags: [],
      propositions: [proposal(p2)],
      proposition_tags: [{ proposition_id: p2, tag_id: id(90) }],
      votes: [],
      delegations: [],
    };
    await assert.rejects(ingest(b, broken), /foreign key/);
    assert.equal(
      await scalar("select count(*)::int from public.propositions where id=$1", [p2]),
      0
    );
    // A cross-instance link is rejected even when its tag exists globally.
    await assert.rejects(
      ingest(b, { ...broken, proposition_tags: [{ proposition_id: p2, tag_id: t }] }),
      /foreign key/
    );
    assert.equal(await tally(b, p2), null);
    // A genuine empty proposal tally is distinct from missing.
    await ingest(b, {
      tags: [],
      propositions: [proposal(p2)],
      proposition_tags: [],
      votes: [],
      delegations: [],
    });
    assert.equal((await tally(b, p2)).directCount, 0);
    assert.equal((await tally(b, p2)).blank, 0);
    // Historical delegation does not create an effective proxy vote.
    const d = {
      id: id(70),
      delegator_id: id(71),
      delegate_id: u,
      tag_id: t,
      created_at: null,
      updated_at: stamp,
      metadata: {},
    };
    await ingest(a, {
      tags: [],
      propositions: [],
      proposition_tags: [],
      votes: [],
      delegations: [d],
    });
    assert.equal((await tally(a, p)).directCount, 1);
    assert.equal((await tally(a, p)).delegation_status, "not_evaluated");
    await assert.rejects(
      ingest(a, { ...batch, votes: [{ ...vote(v2, p), unexpected: "not silently dropped" }] }),
      /invalid_kudocracy_source_columns/
    );
    await assert.rejects(
      ingest(a, { ...batch, votes: [{ ...vote(v2, p), vote_value: "unknown" }] }),
      /check constraint/
    );
    // No browser-side write or read of raw history; no role escalation.
    await db.exec("reset role");
    for (const role of ["anon", "authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(db.query("select * from public.votes"), /permission denied/);
      await assert.rejects(tally(a, p), /permission denied/);
      await assert.rejects(ingest(a, batch), /permission denied/);
      await db.exec("reset role");
    }
  } finally {
    await db.close();
  }
});

// Optional input from a private, read-only source extraction. Never persist
// the payload or print identities, descriptions, metadata or orientations.
if (process.env.KUDOCRACY_SOURCE_STDIN === "1") {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const rows = JSON.parse(input);
  test("actual Survey history: preserve all rows, references and values in memory", async () => {
    const db = new PGlite();
    const counts = Object.fromEntries(
      Object.entries(rows).map(([table, values]) => [table, values.length])
    );
    const normal = (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          ["created_at", "updated_at"].includes(key) && value !== null
            ? new Date(value).toISOString()
            : value,
        ])
      );
    try {
      await db.exec(
        "create role anon; create role authenticated; create role service_role bypassrls; create table public.instances(id uuid primary key, deployment_kind text not null default 'civic', subject_kind text not null default 'collective', status text not null default 'active', metadata jsonb not null default '{}'); grant select on public.instances to service_role;"
      );
      await db.query("insert into public.instances(id) values($1)", [a]);
      const migration = (await readdir(migrationDir)).find((n) =>
        n.endsWith("_civic_scoped_kudocracy_history.sql")
      );
      await db.exec(await readFile(new URL(migration, migrationDir), "utf8"));
      await db.exec("set role service_role");
      const ingest = async () =>
        Object.values(
          (
            await db.query("select public.kudocracy_import_survey($1,$2,$3)", [
              a,
              "survey:opnotbjrbphwcezaqgim",
              rows,
            ])
          ).rows[0]
        )[0];
      assert.deepEqual(await ingest(), counts);
      assert.deepEqual(await ingest(), counts);
      for (const [table, values] of Object.entries(rows)) {
        assert.ok(Object.hasOwn(expected, table));
        const actual = (
          await db.query(
            "select to_jsonb(r)-'instance_id'-'source_ref' as row from public." + table + " r"
          )
        ).rows.map((x) => normal(x.row));
        assert.equal(actual.length, values.length);
        for (const sourceRow of values) {
          const ref = sourceRow.id || sourceRow.proposition_id + "/" + sourceRow.tag_id;
          const match = actual.find((r) => (r.id || r.proposition_id + "/" + r.tag_id) === ref);
          // Boolean comparison avoids dumping a personal record on failure.
          try {
            assert.deepEqual(match, normal(sourceRow));
          } catch {
            throw new Error("Historical value mismatch in " + table);
          }
        }
      }
      console.log("Historical counts verified, two exact replays:", JSON.stringify(counts));
    } catch (error) {
      // Do not surface database details containing private input.
      throw new Error("Historical import fixture failed: " + (error.code || error.name));
    } finally {
      await db.close();
    }
  });
}
