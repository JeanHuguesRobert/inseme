import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";
import { handleCivicPlatformRequest } from "../fracta/civic-platform-server.mjs";
import { createKudocracyStore } from "../fracta/civic-kudocracy.mjs";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const corte = "pertitellu.baronsmariani.org",
  national = "lepp.baronsmariani.org";
const a = CIVIC_ORIGINS[corte].instanceId,
  b = CIVIC_ORIGINS[national].instanceId;
const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [p, d, t, u, v] = Array.from({ length: 5 }, (_, i) => id(i + 1));
const source = "fixture:survey",
  time = "2025-01-01T00:00:00Z";
const database = {
  supabaseUrl: "https://example.invalid",
  supabaseAnonKey: "sb_publishable_fixture",
};
function registry(host) {
  return async (url, options) => {
    assert.equal(options.headers.apikey, database.supabaseAnonKey);
    const e = CIVIC_ORIGINS[host];
    const table = url.pathname.split("/").pop();
    if (table === "instance_aliases")
      return Response.json(e ? [{ instance_id: e.instanceId }] : []);
    assert.ok(e);
    const canonical = "https://" + host;
    if (table === "instances")
      return Response.json([
        {
          id: e.instanceId,
          canonical_slug: e.slug,
          display_name: e.displayName,
          bot_name: "Ophélia",
          subject_ref: e.subject,
          subject_root_ref: "twin:" + e.slug,
          subject_kind: "collective",
          deployment_kind: "civic",
          status: "active",
          metadata: { canonical_url: canonical },
        },
      ]);
    assert.equal(table, "instance_config");
    return Response.json(
      Object.entries({
        community_name: e.displayName,
        app_url: canonical,
        canonical_url: canonical,
        subdomain: e.slug,
        deployment_kind: "civic",
        application_profile: "civic-platform",
      }).map(([key, value]) => ({ key, value }))
    );
  };
}

test("historical catalogue, detail and tally traverse the actual civic host adapter and PostgreSQL", async () => {
  const db = new PGlite();
  const scalar = async (q, params = []) => Object.values((await db.query(q, params)).rows[0])[0];
  const migrationDir = new URL("../supabase/migrations/", import.meta.url);
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create table public.instances(id uuid primary key, deployment_kind text not null default 'civic', subject_kind text not null default 'collective', status text not null default 'active', metadata jsonb not null default '{}'); grant select on public.instances to service_role;"
    );
    await db.query("insert into public.instances(id) values($1),($2)", [a, b]);
    for (const suffix of [
      "_civic_scoped_kudocracy_history.sql",
      "_civic_kudocracy_public_read.sql",
    ]) {
      const f = (await readdir(migrationDir)).find((x) => x.endsWith(suffix));
      await db.exec(await readFile(new URL(f, migrationDir), "utf8"));
    }
    const prop = (id, status) => ({
      id,
      title: "Proposition " + status,
      description: "Texte public",
      author_id: u,
      status,
      created_at: time,
      updated_at: null,
      metadata: { secret: "private-fixture" },
    });
    const rows = {
      tags: [
        {
          id: t,
          name: "Transport",
          description: null,
          created_at: null,
          updated_at: time,
          metadata: {},
        },
      ],
      propositions: [prop(p, "active"), prop(d, "draft")],
      proposition_tags: [{ proposition_id: p, tag_id: t }],
      votes: [
        {
          id: v,
          user_id: u,
          proposition_id: p,
          vote_value: "false_choice",
          created_at: time,
          updated_at: null,
          metadata: { refusal_reason: "private-fixture" },
        },
      ],
      delegations: [],
    };
    await db.exec("set role service_role");
    await scalar("select public.kudocracy_import_survey($1,$2,$3)", [a, source, rows]);
    const secret = "sb_secret_fixture";
    const store = createKudocracyStore(database, secret, async (url, options) => {
      assert.equal(url.pathname, "/rest/v1/rpc/kudocracy_public_propositions");
      assert.equal(options.headers.apikey, secret);
      const body = JSON.parse(options.body);
      return Response.json(
        await scalar("select public.kudocracy_public_propositions($1,$2)", [
          body.p_instance,
          body.p_proposition,
        ])
      );
    });
    const invoke = (host, path = "/api/propositions", method = "GET", bound = store) =>
      handleCivicPlatformRequest(
        new Request("https://" + host + path, { method }),
        { ...database, kudocracy: bound },
        registry(host)
      );
    const catalogue = await (await invoke(corte)).json();
    assert.equal(catalogue.length, 1);
    assert.equal(catalogue[0].id, p);
    assert.equal(catalogue[0].source_ref, source + "/propositions/" + p);
    assert.deepEqual(catalogue[0].tags, [{ id: t, name: "Transport" }]);
    assert.equal(catalogue[0].tally.falseChoice, 1);
    assert.equal(catalogue[0].tally.delegation_status, "not_evaluated");
    assert.equal(catalogue[0].tally.authoritative, false);
    assert.ok(!JSON.stringify(catalogue).includes("private-fixture"));
    assert.ok(!JSON.stringify(catalogue).includes(u));
    assert.deepEqual(await (await invoke(corte, "/api/propositions/" + p)).json(), catalogue[0]);
    assert.deepEqual(await (await invoke(corte, "/api/tally/" + p)).json(), catalogue[0].tally);
    assert.deepEqual(
      await (await invoke(national, "/api/propositions?instance_id=" + a)).json(),
      []
    );
    assert.equal((await invoke(national, "/api/propositions/" + p)).status, 404);
    assert.equal((await invoke(corte, "/api/propositions/" + d)).status, 404);
    assert.equal((await invoke(corte, "/api/tally/" + d)).status, 404);
    assert.equal((await invoke(corte, "/api/propositions/" + p, "POST")).status, 405);
    assert.equal((await invoke("jhn.baronsmariani.org")).status, 404);
    assert.equal((await invoke(corte, "/api/propositions", "GET", null)).status, 503);
    assert.equal(
      (
        await invoke(corte, "/api/propositions", "GET", async () => [
          { ...catalogue[0], instance_id: b },
        ])
      ).status,
      503
    );
    await db.exec("reset role; set role anon");
    await assert.rejects(
      scalar("select public.kudocracy_public_propositions($1,$2)", [a, p]),
      /permission denied/
    );
    await db.exec("reset role; set role authenticated");
    await assert.rejects(
      scalar("select public.kudocracy_public_propositions($1,$2)", [a, p]),
      /permission denied/
    );
  } finally {
    await db.close();
  }
});
