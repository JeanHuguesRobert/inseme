import test from "node:test";
import { handleCivicPlatformRequest } from "../fracta/civic-platform-server.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { GitWikiRepository } from "../../../packages/brique-wiki/src/lib/gitWikiRepository.js";
import { createCivicWikiContributionService } from "../../../packages/brique-wiki/src/lib/civicWikiContribution.js";
import { createSqliteCopEventStore } from "../../../packages/cop-core/src/sqlite-cop-event-store.js";
import { recordMandateDeclaration } from "../../../packages/cop-core/src/governed-act.js";
import {
  createEventSourcedExecutionBudgetLedger,
  recordExecutionBudgetGrant,
} from "../../../packages/cop-core/src/execution-budget.js";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";
import {
  createCivicPortfolioHandler,
  projectCivicWikiPortfolio,
} from "../fracta/civic-portfolio.mjs";

test("private portfolio reconstructs verified historical Git/COP effects after restart, not proposals or foreign acts", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "civic-portfolio-"));
  const file = join(root, "cop.sqlite");
  let store = createSqliteCopEventStore(file);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const host = "pertitellu.baronsmariani.org";
  const nationalHost = "lepp.baronsmariani.org";
  const local = CIVIC_ORIGINS[host].instanceId;
  const national = CIVIC_ORIGINS[nationalHost].instanceId;
  const repos = {};
  for (const id of [local, national]) {
    const gitDir = join(root, id + ".git");
    execFileSync("git", ["init", "--bare", "--initial-branch=main", gitDir], { stdio: "ignore" });
    repos[id] = new GitWikiRepository({ instanceId: id, gitDir });
  }
  const attribution = (id, person) => ({
    instance_id: id,
    membership_ref: "membership:" + id + ":" + person,
    subject_ref: "subject:declared:" + id + ":" + person,
    declared_name: person,
    subject_kind: "unknown_or_unverified",
    attribution_basis: "authenticated_account_self_declaration",
  });
  const resolveBinding = async (name) => {
    const e = CIVIC_ORIGINS[name];
    return (
      e && {
        instanceId: e.instanceId,
        supabaseUrl: "https://fixture.invalid",
        supabaseAnonKey: "sb_publishable_fixture",
        metadata: {
          canonical_url: "https://" + name,
          subject_ref: e.subject,
          deployment_kind: "civic",
          application_profile: "civic-platform",
        },
      }
    );
  };
  const fetcher = async (url, opts) => {
    assert.equal(url.pathname, "/rest/v1/rpc/civic_contribution_attribution");
    const id = JSON.parse(opts.body).p_instance_id;
    const person = opts.headers.Authorization.slice(7);
    return Response.json(["Camille", "Alex"].includes(person) ? [attribution(id, person)] : []);
  };
  const identity = {
    principal_ref: CIVIC_ORIGINS[host].subject,
    mandate_ref: "mandate:fixture:wiki",
    logical_agent_ref: "agent:fixture:editor",
  };
  const budget_id = "budget:fixture:wiki";
  const service = () =>
    createCivicWikiContributionService({
      store,
      repository: repos[local],
      resolveBinding,
      fetcher,
    });
  const propose = (person, requestId, content, expectedRevision = null, slug = "actes") =>
    service().propose({
      host,
      bearer: person,
      requestId,
      change: {
        slug,
        title: "Actes municipaux",
        content,
        expectedRevision,
        subjectRef: "forged-subject",
        authorName: "forged-author",
      },
    });
  const accept = (proposalRef) =>
    service().accept({
      proposalRef,
      identity,
      ledger: createEventSourcedExecutionBudgetLedger({ store, budget_id }),
      handlerId: "handler:fixture:wiki",
    });
  const handler = () =>
    createCivicPortfolioHandler({
      resolveBinding,
      fetcher,
      resolveSources: async (id) => repos[id] && { repository: repos[id], store },
    });
  const request = (person, name = host, path = "/api/civic/portfolio", method = "GET") =>
    handleCivicPlatformRequest(
      new Request("https://" + name + path, {
        method,
        headers: person ? { Authorization: "Bearer " + person } : {},
      }),
      { supabaseUrl: "https://fixture.invalid", supabaseAnonKey: "sb_publishable_fixture" },
      fetcher,
      undefined,
      handler()
    );
  const read = async (person, name = host) => {
    const response = await request(person, name);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  };

  const p1 = await propose("Camille", "first", "Private content A");
  const denied = await accept(p1.proposalRef);
  assert.equal(denied.status, "not_confirmed");
  assert.equal((await read("Camille"))._stats.wiki_revisions, 0);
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
      limits: { max_steps: 5 },
    }).ok
  );
  const c1 = await accept(p1.proposalRef);
  assert.equal(c1.status, "committed", JSON.stringify(c1));
  assert.equal((await read("Camille"))._stats.wiki_revisions, 1);
  const p2 = await propose("Camille", "second", "Private content B", c1.revision);
  const c2 = await accept(p2.proposalRef);
  assert.equal(c2.status, "committed", JSON.stringify(c2));
  assert.equal((await accept(p2.proposalRef)).actRef, c2.actRef);
  const p3 = await propose("Alex", "third", "Other person's private content", c2.revision);
  const c3 = await accept(p3.proposalRef);
  assert.equal(c3.status, "committed", JSON.stringify(c3));
  await propose("Camille", "pending", "Unaccepted draft", null, "pending");
  // A raw Git record without COP evidence is not a verified civic contribution.
  const unconfirmed = repos[local].proposeRevision(
    {
      slug: "unconfirmed",
      title: "Unconfirmed",
      content: "not an admitted act",
      proposalRef: "raw:proposal",
      subjectRef: attribution(local, "Camille").subject_ref,
      authorName: "Camille",
      attribution: attribution(local, "Camille"),
    },
    null
  );
  repos[local].commitRevision(unconfirmed, {
    actRef: "raw:act",
    proposalRef: "raw:proposal",
    actorRef: "raw:actor",
    mandateRef: "raw:mandate",
  });
  store.close();
  store = createSqliteCopEventStore(file);
  const result = await read("Camille");
  assert.equal(result._stats.wiki_revisions, 2);
  assert.equal(result._meta.unconfirmed_wiki_revisions, 1);
  assert.deepEqual(
    new Set(result.items.map((x) => x._meta.revision)),
    new Set([c1.revision, c2.revision])
  );
  assert.deepEqual(new Set(result.items.map((x) => x.id)), new Set([c1.actRef, c2.actRef]));
  assert(!JSON.stringify(result).includes("Private content"));
  assert(!JSON.stringify(result).includes("membership:"));
  assert(!JSON.stringify(result).includes("subject:"));
  assert.equal((await read("Alex"))._stats.wiki_revisions, 1);
  assert.equal((await read("Camille", nationalHost))._stats.wiki_revisions, 0);
  const inactive = await handleCivicPlatformRequest(
    new Request("https://" + host + "/api/civic/portfolio"),
    { supabaseUrl: "https://fixture.invalid", supabaseAnonKey: "sb_publishable_fixture" }
  );
  assert.equal(inactive.status, 503);
  assert.equal((await request()).status, 401);
  assert.equal((await request("anonymous")).status, 403);
  assert.equal((await request("Camille", host, "/api/civic/portfolio?subject=Alex")).status, 404);
  assert.equal((await request("Camille", host, "/api/civic/portfolio", "POST")).status, 405);
  assert.equal((await request("Camille", "other.invalid")).status, 404);
  assert.throws(
    () =>
      projectCivicWikiPortfolio({
        repository: repos[national],
        store,
        attribution: attribution(local, "Camille"),
      }),
    /source unavailable/
  );
  assert(store.auditCommitments().ok);
});
