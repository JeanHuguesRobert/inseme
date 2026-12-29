// #185 — portability across two local fixture hosts, not a production move.
// The existing COP authority evaluator and Wiki storage are exercised together.
// Declarations and acceptance decisions below are synthetic, not actual consent.
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GitWikiRepository } from "../../../packages/brique-wiki/src/lib/gitWikiRepository.js";
import {
  createPortableCapabilityBundle, evaluateMandate, invokeGovernedCapability,
  recordGovernedAct, recordMandateControl, recordMandateDeclaration, rebindPortableAuthority,
} from "../../../packages/cop-core/src/governed-act.js";

function fixtureStore(initial = []) {
  const events = structuredClone(initial);
  return {
    append(event) { events.push(event); return { ok: true, event }; },
    replay() { return structuredClone(events); },
    listTopic(id) { return structuredClone(events.filter(e => (e.topic?.id || e.topic_id) === id)); },
  };
}

test("collective Wiki export preserves provenance; a new technical host does not acquire its mandate", async t => {
  const root = mkdtempSync(join(tmpdir(), "civic-185-portability-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const oldDir = join(root, "old.git"), newDir = join(root, "new.git");
  const siblingDir = join(root, "sibling.git");
  const git = args => execFileSync("git", args, { stdio: "ignore" });
  git(["init", "--bare", "--initial-branch=main", oldDir]);
  git(["init", "--bare", "--initial-branch=main", siblingDir]);
  const instanceId = "fixture-185-collective";
  const old = new GitWikiRepository({ instanceId, gitDir: oldDir });
  const sibling = new GitWikiRepository({ instanceId: "fixture-185-sibling", gitDir: siblingDir });
  const collective = { principal_ref:"principal:fixture-collective", logical_agent_ref:"agent:fixture-collective", mandate_ref:"mandate:fixture-collective@v1" };
  const host = { principal_ref:"principal:fixture-new-host", logical_agent_ref:"agent:fixture-new-host", mandate_ref:"mandate:fixture-new-host@v1" };
  const capability = "repo:commit";
  const oldStore = fixtureStore();
  const declare = (store, identity) => recordMandateDeclaration(store, {
    mandate_id: identity.mandate_ref, version:"v1", principal_ref:identity.principal_ref,
    logical_agent_ref:identity.logical_agent_ref, scope:{allowed_actions:[capability]},
  });
  declare(oldStore, collective);
  const proposal = (wiki, n, expected) => wiki.proposeRevision({
    slug:"constitution", title:"Fixture charter", content:"Fixture revision " + n,
    proposalRef:"proposal:fixture185:" + n, subjectRef:"subject:fixture185:member",
    authorName:"Fixture Member",
  }, expected);
  // An accepted fixture Act is not an authorization minted by the Wiki itself.
  const accept = (store, p, handler) => {
    const result = recordGovernedAct(store, {
      ...collective, handler_instance_ref:handler, capability,
      invocation_input:{proposal_ref:p.proposalRef, decision:"accept_fixture"},
      effect:{accepted_fixture:true},
    });
    assert.equal(result.ok,true);
    return { actRef:"act:"+result.act_id, proposalRef:p.proposalRef,
      mandateRef:collective.mandate_ref, actorRef:collective.logical_agent_ref };
  };
  const first = proposal(old,1,null);
  const acceptedFirst = accept(oldStore,first,"handler:fixture-old");
  const r1 = old.commitRevision(first, acceptedFirst);
  const second = proposal(old,2,r1.revision);
  const acceptedSecond = accept(oldStore,second,"handler:fixture-old");
  const bundle = createPortableCapabilityBundle({
    continuation_id:"fixture185-wiki-move", required_capability:capability,
    authority_lineage:collective, state:{instanceId, revision:r1.revision},
  });
  // Real Git transfer with independent object storage, not merely a new pointer.
  git(["clone","--bare","--no-local",oldDir,newDir]);
  const next = new GitWikiRepository({instanceId,gitDir:newDir});
  assert.equal(next.head(),r1.revision);
  assert.deepEqual(next.readPage("constitution"),old.readPage("constitution"));
  assert.equal(next.readPage("constitution").actRef,acceptedFirst.actRef);
  assert.throws(() => new GitWikiRepository({instanceId:sibling.instanceId,gitDir:newDir}).readPage("constitution"),/another or uninitialized instance/);
  assert.equal(sibling.head(),null);

  const localStore = fixtureStore(oldStore.replay());
  declare(localStore,host);
  const decision = (identity) => evaluateMandate(localStore,{
    mandate_ref:identity.mandate_ref,
    expected_principal_ref:bundle.authority_lineage.principal_ref,
    expected_actor_ref:bundle.authority_lineage.logical_agent_ref, capability,
  });
  const hostGrant = decision(host);
  assert.equal(hostGrant.granted,false);
  assert.equal(hostGrant.error,"principal_mismatch");
  assert.throws(()=>rebindPortableAuthority(bundle,hostGrant),/without a granted/);
  const hostControl = recordMandateControl(localStore,{
    principal_ref:host.principal_ref, mandate_ref:collective.mandate_ref, action:"revoke",
  });
  assert.equal(hostControl.ok,false);
  assert.equal(hostControl.error,"unauthorized_principal_control");
  let calls = 0;
  const handler = {id:"handler:fixture-new", invoke:async()=>{
    calls++;
    return next.commitRevision(second,acceptedSecond);
  }};
  const refused = await invokeGovernedCapability({store:localStore,handler,
    portable_bundle:bundle,identity:collective,capability});
  assert.equal(refused.error,"unbound_portable_authority");
  assert.equal(calls,0);
  const grant = decision(collective);
  assert.equal(grant.granted,true);
  const rebound = rebindPortableAuthority(bundle,grant);
  const result = await invokeGovernedCapability({store:localStore,handler,
    portable_bundle:rebound,identity:collective,capability});
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.receipt.principal_ref,collective.principal_ref);
  assert.equal(result.receipt.handler_instance_ref,handler.id);
  assert.equal(calls,1);
  assert.equal(next.readPage("constitution").actRef,acceptedSecond.actRef);
  assert.equal(next.readPage("constitution",r1.revision).content,first.content);
  assert.equal(old.head(),r1.revision);
  assert.equal(sibling.head(),null);
  const projected = [];
  await next.rebuildProjection(snapshot=>projected.push(...snapshot.rows));
  assert.equal(projected[0].instance_id,instanceId);
  assert.equal(projected[0].act_ref,acceptedSecond.actRef);
  assert.equal(projected[0].git_head_sha,result.effect.revision);
});
