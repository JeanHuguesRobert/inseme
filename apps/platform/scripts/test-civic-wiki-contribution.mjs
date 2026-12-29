import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { GitWikiRepository } from "../../../packages/brique-wiki/src/lib/gitWikiRepository.js";
import {
  createCivicWikiContributionService,
  createWikiProjection,
  createSupabaseWikiProjection,
} from "../../../packages/brique-wiki/src/lib/civicWikiContribution.js";
import { createSqliteCopEventStore } from "../../../packages/cop-core/src/sqlite-cop-event-store.js";
import { recordMandateDeclaration } from "../../../packages/cop-core/src/governed-act.js";
import {
  createEventSourcedExecutionBudgetLedger,
  recordExecutionBudgetGrant,
} from "../../../packages/cop-core/src/execution-budget.js";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const root = await mkdtemp(join(tmpdir(), "civic-wiki-contribution-"));
let store = createSqliteCopEventStore(join(root, "cop.sqlite"));
const host = "pertitellu.baronsmariani.org";
const nationalHost = "lepp.baronsmariani.org";
const local = CIVIC_ORIGINS[host].instanceId;
const national = CIVIC_ORIGINS[nationalHost].instanceId;
const a = "10000000-0000-0000-0000-000000000001";
const b = "10000000-0000-0000-0000-000000000002";
const query = async (q, p = []) => (await db.query(q, p)).rows;
const auth = async (id, claims = {}) => {
  await db.exec("reset role; set role authenticated");
  await query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: id, ...claims }),
  ]);
};
const serviceRole = () => db.exec("reset role; set role service_role");
const binding = async (name) => {
  const match = CIVIC_ORIGINS[name];
  return {
    instanceId: match.instanceId,
    supabaseUrl: "https://fixture.invalid",
    supabaseAnonKey: "sb_publishable_fixture",
    metadata: {
      canonical_url: "https://" + name,
      subject_ref: match.subject,
      deployment_kind: "civic",
      application_profile: "civic-platform",
    },
  };
};
const fetcher = async (url, opts) => {
  assert.equal(url.pathname, "/rest/v1/rpc/civic_contribution_attribution");
  assert.equal(opts.headers.apikey, "sb_publishable_fixture");
  const token = opts.headers.Authorization.slice(7);
  const claims = {
    a: [a, {}],
    b: [b, {}],
    anonymous: [a, { is_anonymous: true }],
    delegated: [a, { client_id: "agent" }],
    guest: [a, { email: "anonymous@lepp.com" }],
  }[token];
  if (!claims) return new Response(null, { status: 401 });
  await auth(...claims);
  const { p_instance_id } = JSON.parse(opts.body);
  return Response.json(
    await query("select * from public.civic_contribution_attribution($1)", [p_instance_id])
  );
};
const repos = {};
for (const id of [local, national]) {
  const gitDir = join(root, id + ".git");
  execFileSync("git", ["init", "--bare", "--initial-branch=main", gitDir], { stdio: "ignore" });
  repos[id] = new GitWikiRepository({ instanceId: id, gitDir });
}
let failProjection = true;
const readHead = async (id) => {
  await serviceRole();
  return (
    (
      await query("select repository_head from public.wiki_projection_heads where instance_id=$1", [
        id,
      ])
    )[0]?.repository_head ?? null
  );
};
const replace = async ({ instanceId, expected, repositoryHead, rows }) => {
  if (failProjection) throw new Error("simulated SQL outage");
  await serviceRole();
  return query("select public.wiki_replace_projection($1,$2,$3,$4)", [
    instanceId,
    expected,
    repositoryHead,
    JSON.stringify(rows),
  ]);
};
const projection = createWikiProjection({ readHead, replace });
const makeService = (id) =>
  createCivicWikiContributionService({
    store,
    repository: repos[id],
    resolveBinding: binding,
    fetcher,
    projection,
  });
const identity = {
  principal_ref: CIVIC_ORIGINS[host].subject,
  mandate_ref: "mandate:fixture:wiki",
  logical_agent_ref: "agent:fixture:editor",
};
const budget_id = "budget:fixture:wiki";
const ledger = () => createEventSourcedExecutionBudgetLedger({ store, budget_id });
const accept = (service, proposalRef, editor = identity) =>
  service.accept({
    proposalRef,
    identity: editor,
    ledger: ledger(),
    handlerId: "handler:fixture:wiki",
  });
const propose = (
  service,
  bearer,
  requestId,
  content = "# Première version\n",
  expectedRevision = null,
  name = host
) =>
  service.propose({
    host: name,
    bearer,
    requestId,
    change: {
      slug: "actes",
      title: "Actes municipaux",
      content,
      expectedRevision,
      subjectRef: "forged:subject",
      authorName: "Forged",
      instanceId: national,
      role: "admin",
    },
  });
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; create schema auth;"
  );
  await db.exec(
    "create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$; create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$; grant usage on schema auth to authenticated,anon;"
  );
  await db.exec(
    "create table auth.users(id uuid primary key); create table public.instances(id uuid primary key, deployment_kind text, subject_kind text, status text, metadata jsonb default '{}'); grant select on public.instances to authenticated,anon;"
  );
  await query("insert into auth.users values($1),($2)", [a, b]);
  await query(
    "insert into public.instances values($1,'civic','collective','autonomous','{}'),($2,'civic','collective','provisional','{}')",
    [local, national]
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261229220305_civic_situated_memberships.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  await db.exec(
    await readFile(
      new URL("../instances/sql/prepare-civic-wiki-projection.sql", import.meta.url),
      "utf8"
    )
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261229225119_exclude_shared_guest_from_civic_memberships.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  await auth(a);
  await query(
    "insert into public.civic_memberships(instance_id,declared_name) values($1,'Camille Test'),($2,'Camille National')",
    [local, national]
  );
  const [attribution] = await query("select * from public.civic_contribution_attribution($1)", [
    local,
  ]);
  let service = makeService(local);
  await assert.rejects(propose(service, "b", "missing"), /membership/);
  await assert.rejects(propose(service, "anonymous", "anonymous"), /membership/);
  await assert.rejects(propose(service, "delegated", "delegated"), /membership/);
  await assert.rejects(propose(service, "guest", "guest"), /membership/);
  await assert.rejects(
    propose(service, "a", "cross", "other", null, nationalHost),
    /Wrong Wiki repository/
  );
  const p = await propose(service, "a", "first");
  const proposal = store.eventById(p.proposalEventId).payload.proposal;
  assert.equal(proposal.subjectRef, attribution.subject_ref);
  assert.equal(proposal.authorName, "Camille Test");
  assert.equal(proposal.attribution.membership_ref, attribution.membership_ref);
  assert.equal(proposal.instanceId, local);
  assert(!JSON.stringify(proposal).includes("forged"));
  assert.equal(repos[local].head(), null);
  assert.deepEqual(await propose(service, "a", "first"), p);
  await assert.rejects(propose(service, "a", "first", "different"), /COP event conflict/);
  const denied = await accept(service, p.proposalRef);
  assert.equal(denied.status, "not_confirmed");
  assert.equal(repos[local].head(), null);
  assert(
    recordMandateDeclaration(store, {
      mandate_id: identity.mandate_ref,
      principal_ref: identity.principal_ref,
      logical_agent_ref: identity.logical_agent_ref,
      scope: { allowed_actions: ["wiki.page.create", "wiki.page.revise"] },
    }).ok
  );
  assert(
    recordExecutionBudgetGrant(store, {
      budget_id,
      mandate_ref: identity.mandate_ref,
      principal_ref: identity.principal_ref,
      limits: { max_steps: 4 },
    }).ok
  );
  await assert.rejects(
    accept(service, p.proposalRef, {
      ...identity,
      principal_ref: CIVIC_ORIGINS[nationalHost].subject,
    }),
    /Wrong Wiki Principal/
  );
  const committed = await accept(service, p.proposalRef);
  assert.equal(committed.status, "committed_not_projected", JSON.stringify(committed));
  assert.equal(repos[local].readPage("actes").actRef, committed.actRef);
  assert.equal(
    repos[local].readPage("actes").attribution.membership_ref,
    attribution.membership_ref
  );
  assert.equal(await readHead(local), null);
  // Real restart of the SQLite store; replay uses the existing Act and budget.
  store.close();
  store = createSqliteCopEventStore(join(root, "cop.sqlite"));
  service = makeService(local);
  failProjection = false;
  const projected = await accept(service, p.proposalRef);
  assert.equal(projected.status, "projected", JSON.stringify(projected));
  assert.equal(projected.revision, committed.revision);
  assert.equal(projected.actRef, committed.actRef);
  assert.equal(ledger().snapshot().settled.max_steps, 1);
  assert.equal(repos[local].history("actes").length, 1);
  const rows = await query("select * from public.wiki_pages where instance_id=$1", [local]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].git_head_sha, committed.revision);
  assert.equal(rows[0].act_ref, committed.actRef);
  assert.equal(rows[0].membership_ref, attribution.membership_ref);
  assert.equal(await readHead(national), null);
  const p2 = await propose(service, "a", "second", "# Seconde version\n", committed.revision);
  const second = await accept(service, p2.proposalRef);
  assert.equal(second.status, "projected", JSON.stringify(second));
  assert.equal(ledger().snapshot().settled.max_steps, 2);
  assert.notEqual(second.revision, committed.revision);
  assert.equal(await readHead(local), second.revision);
  await assert.rejects(
    replace({
      instanceId: local,
      expected: committed.revision,
      repositoryHead: committed.revision,
      rows,
    }),
    /wiki_projection_conflict/
  );
  await assert.rejects(
    replace({ instanceId: national, expected: null, repositoryHead: committed.revision, rows }),
    /wiki_projection_wrong_instance/
  );
  await assert.rejects(
    replace({
      instanceId: local,
      expected: second.revision,
      repositoryHead: second.revision,
      rows: [{ ...rows[0], content: "tampered" }],
    }),
    /check constraint/
  );
  assert.equal(
    (await query("select git_head_sha from public.wiki_pages where instance_id=$1", [local]))[0]
      .git_head_sha,
    second.revision
  );
  await auth(a);
  await assert.rejects(query("select * from public.wiki_pages"), /permission denied/);
  await assert.rejects(
    query("select public.wiki_replace_projection($1,null,null,'[]')", [local]),
    /permission denied/
  );
  await db.exec("reset role; set role anon");
  await assert.rejects(query("select * from public.wiki_pages"), /permission denied/);
  // The concrete Supabase client contract uses the same real SQL fixture.
  const supabaseProjection = createSupabaseWikiProjection({
    from(table) {
      assert.equal(table, "wiki_projection_heads");
      return {
        select(columns) {
          assert.equal(columns, "repository_head");
          return {
            eq(field, id) {
              assert.equal(field, "instance_id");
              return {
                async maybeSingle() {
                  const head = await readHead(id);
                  return { data: head ? { repository_head: head } : null, error: null };
                },
              };
            },
          };
        },
      };
    },
    async rpc(fn, params) {
      assert.equal(fn, "wiki_replace_projection");
      const rows = await replace({
        instanceId: params.p_instance,
        expected: params.p_expected,
        repositoryHead: params.p_head,
        rows: params.p_rows,
      });
      return { data: rows[0].wiki_replace_projection, error: null };
    },
  });
  assert.equal((await supabaseProjection.rebuild(repos[local], store)).count, 1);
  // A raw/unconfirmed Git revision must not silently become shared SQL state.
  const raw = repos[local].proposeRevision(
    {
      slug: "raw",
      title: "Unconfirmed",
      content: "raw",
      proposalRef: "raw:proposal",
      subjectRef: attribution.subject_ref,
      authorName: attribution.declared_name,
      attribution,
    },
    null
  );
  repos[local].commitRevision(raw, {
    actRef: "raw:act",
    proposalRef: "raw:proposal",
    actorRef: "raw:actor",
    mandateRef: "raw:mandate",
  });
  await assert.rejects(supabaseProjection.rebuild(repos[local], store), /unconfirmed COP revision/);
  assert.equal(await readHead(local), second.revision);
  assert.equal(
    (
      await query("select count(*)::int as n from public.wiki_pages where instance_id=$1", [local])
    )[0].n,
    1
  );
  assert(store.auditCommitments().ok);
  console.log(
    "PASS actual SQL attribution/RLS, immutable COP proposal and governed acceptance, Git commit, projection outage and restart/replay, budget charged once, atomic scoped SQL CAS, tampering and anonymous denial"
  );
} finally {
  store.close();
  await db.close();
  await rm(root, { recursive: true, force: true });
}
