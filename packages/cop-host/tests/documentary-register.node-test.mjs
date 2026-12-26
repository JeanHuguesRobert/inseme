import test from "node:test";
import assert from "node:assert/strict";
import { planDocumentaryRegister, renderDocumentaryRegisterSql, projectDocumentaryReferences } from "../src/entities/documentary-register.js";
import { validateCopEventEnvelope } from "../../cop-core/src/cop-event-envelope.js";
import { validateFractalogActRecord } from "../../cop-core/src/fractalog.js";
const uri = "https://github.com/example/corpus/blob/" + "a".repeat(40) + "/register.json";
const opts = {observerRef:"twin:test",observerSlug:"test",observerId:"00000000-0000-0000-0000-000000000001",sourceUri:uri,actorRef:"assistant:test",recordedAt:"2026-12-10T11:49:00Z"};
const s = {
 schema:"subject-directory.seed/v1",namespace:"test",register:"gaffory",visibility:"open",sources:{doc:{uri}},
 subjects:[{id:"one",name:"François-Antoine",subject_kind:"deceased_person",assertions:[{kind:"birth",value:{year:1704},status:"disputed",source:"doc",locator:"p. 1"},{kind:"birth",value:{year:1710},status:"disputed",source:"doc",locator:"p. 2"}]},
 {id:"two",name:"François-Antoine",subject_kind:"deceased_person",assertions:[{kind:"identity",value:"other",status:"reported",source:"doc",locator:"p. 3"}]}],
 relationships:[{id:"rel",subject:"one",object:"two",kind:"parent_of",status:"disputed",source:"doc",locator:"p. 4"}]
};
test("preserves homonyms, contradictions, source references and independent observers",()=>{
 const a=planDocumentaryRegister(s,opts);
 const b=planDocumentaryRegister(s,{...opts,observerSlug:"other",observerRef:"twin:other",observerId:"00000000-0000-0000-0000-000000000002"});
 assert.equal(a.rows.length,2);
 assert.notEqual(a.rows[0].subject_ref,a.rows[1].subject_ref);
 assert.equal(a.rows[0].subject_ref,b.rows[0].subject_ref);
 assert.notEqual(a.rows[0].subject_root_ref,b.rows[0].subject_root_ref);
 assert.equal(a.rows[0].metadata.documentary_register.subject.assertions.length,2);
 assert.equal(a.rows[1].metadata.documentary_register.relationships[0].subject_ref,a.rows[0].subject_ref);
 assert.ok(a.rows.every(r=>r.principal_id===null&&!r.is_claimable&&r.metadata.documentary_only));
 assert.equal(a.event.idempotency_key,planDocumentaryRegister(s,opts).event.idempotency_key);
 assert.ok(validateCopEventEnvelope(a.event).ok);
 assert.ok(validateFractalogActRecord(a.event.payload).ok);
 const sql=renderDocumentaryRegisterSql(a);
 assert.match(sql,/public\.cop_event_append/);
 assert.doesNotMatch(sql,/INSERT INTO public\.users|UPDATE public\.instances/);
 assert.match(sql,/explicit correction required/);
});
test("rejects unpinned evidence, dangling links and private input",()=>{
 assert.throws(()=>planDocumentaryRegister({...s,visibility:"restricted"},opts),/public seed/);
 assert.throws(()=>planDocumentaryRegister({...s,sources:{doc:{uri:"https://example.com"}}},opts),/unpinned/);
 assert.throws(()=>planDocumentaryRegister({...s,relationships:[{...s.relationships[0],object:"missing"}]},opts),/invalid relation/);
});

test("append-only batch may link an explicitly referenced prior receipt",()=>{
 const previous={receipt_id:"5e48ad39-6f51-46ce-8c0e-ef4a279e2f63",subject_ids:["old"]};
 const seed={...s,extends:previous,relationships:[{...s.relationships[0],subject:"old"}]};
 const plan=planDocumentaryRegister(seed,opts);
 assert.equal(plan.rows.length,2);
 assert.equal(plan.previous.subject_refs[0],"subject:test:old");
 assert.equal(plan.event.payload.act_kind,"subject.documentary-register.extend");
 assert.equal(plan.event.payload.links[0].event_id,previous.receipt_id);
 assert.equal(plan.rows[1].metadata.documentary_register.relationships[0].subject_ref,"subject:test:old");
 assert.match(renderDocumentaryRegisterSql(plan),/previous subject missing or ambiguous/);
 assert.throws(()=>planDocumentaryRegister({...seed,extends:{...previous,subject_ids:["one"]}},opts),/invalid previous subject/);
 assert.throws(()=>planDocumentaryRegister({...seed,relationships:[{...seed.relationships[0],object:"old"}]},opts),/invalid relation/);
});

// Public living-person representations are documentary, not accounts or claimable twins.
test("explicit open living-person representation retains standpoint and identity kind",()=>{
 const living={...s,subjects:[{id:"living-one",name:"Fictitious Person",subject_kind:"living_person",assertions:[{kind:"identity",value:{provider:"example",provider_subject_id:"123"},status:"observed",source:"doc",locator:"author link"}]}],relationships:[]};
 const a=planDocumentaryRegister(living,opts);
 const b=planDocumentaryRegister(living,{...opts,observerSlug:"other",observerRef:"twin:other",observerId:"00000000-0000-0000-0000-000000000002"});
 assert.equal(a.rows[0].subject_kind,"living_person");
 assert.equal(a.rows[0].principal_id,null);
 assert.equal(a.rows[0].is_claimable,false);
 assert.equal(a.rows[0].metadata.documentary_only,true);
 assert.equal(a.rows[0].metadata.observer_ref,"twin:test");
 assert.equal(a.rows[0].subject_ref,b.rows[0].subject_ref);
 assert.notEqual(a.rows[0].subject_root_ref,b.rows[0].subject_root_ref);
 assert.ok(validateCopEventEnvelope(a.event).ok);
 assert.ok(validateFractalogActRecord(a.event.payload).ok);
 const sql=renderDocumentaryRegisterSql(a);
 assert.match(sql,/r->>'subject_kind',false,expected_metadata/);
 assert.match(sql,/existing.subject_kind IS DISTINCT FROM r->>'subject_kind'/);
 assert.doesNotMatch(sql,/INSERT INTO public\.users|UPDATE public\.instances/);
 assert.throws(()=>planDocumentaryRegister({...living,visibility:"restricted"},opts),/public seed/);
 assert.throws(()=>planDocumentaryRegister({...living,subjects:[{...living.subjects[0],subject_kind:"digital_native"}]},opts),/documentary subject/);
});

const scoped = { observer_ref:"twin:test", representation_ref:"twin:test:documentary:fixture:one", subject_ref:"subject:fixture:one" };
const restrictedIdentity = {...scoped, kind:"identity", source_ref:"source:restricted:identity", visibility:"restricted", display_name:"Fixture Person"};
const restrictedInteraction = {...scoped, kind:"own_interaction", source_ref:"source:restricted:exchange", visibility:"restricted"};
const publicIdentity = {...scoped, kind:"identity", source_ref:"source:open:identity", visibility:"open", display_name:"Fixture Person"};
const publicInteraction = {...scoped, kind:"own_interaction", source_ref:"source:open:exchange", visibility:"open"};
const publicView = {observerRef:"twin:test", view:"public"};
const ownerView = {observerRef:"twin:test", view:"owner"};
test("private existence and references remain invisible in public directory",()=>{
  assert.deepEqual(projectDocumentaryReferences([restrictedIdentity,restrictedInteraction],publicView),[]);
  assert.deepEqual(projectDocumentaryReferences([restrictedIdentity,publicInteraction],publicView),[]);
  assert.equal(projectDocumentaryReferences([restrictedIdentity,restrictedInteraction],ownerView).length,1);
});
test("one situated identity can acquire open evidence without disclosing restricted material",()=>{
  const entries=[restrictedIdentity,restrictedInteraction,publicIdentity,publicInteraction];
  const pub=projectDocumentaryReferences(entries,publicView), own=projectDocumentaryReferences(entries,ownerView);
  assert.deepEqual(pub,projectDocumentaryReferences([publicIdentity,publicInteraction],publicView));
  assert.equal(pub.length,1);assert.equal(own.length,1);
  assert.equal(pub[0].representation_ref,own[0].representation_ref);
  assert.equal(pub[0].references.length,2);assert.equal(own[0].references.length,4);
  assert.deepEqual(projectDocumentaryReferences([...entries,...entries].reverse(),ownerView),own);
  assert.deepEqual(projectDocumentaryReferences(entries,{observerRef:"twin:other",view:"owner"}),[]);
});
test("rejects visible identity and visibility conflicts; private conflict cannot leak into public result",()=>{
  const conflict={...restrictedIdentity,subject_ref:"subject:fixture:other"};
  assert.deepEqual(projectDocumentaryReferences([publicIdentity,conflict],publicView),projectDocumentaryReferences([publicIdentity],publicView));
  assert.throws(()=>projectDocumentaryReferences([publicIdentity,conflict],ownerView),/subject conflict/);
  assert.throws(()=>projectDocumentaryReferences([publicIdentity,{...publicIdentity,visibility:"restricted"}],ownerView),/visibility conflict/);
  assert.throws(()=>projectDocumentaryReferences([publicIdentity,{...publicIdentity,display_name:"Another"}],ownerView),/label conflict/);
  assert.throws(()=>projectDocumentaryReferences([{...publicIdentity,visibility:undefined}],publicView),/visibility required/);
});

test("reference import binds one identity, separates receipt partitions and rejects mixed sources",async()=>{
 const {planSituatedDocumentaryImport,renderSituatedDocumentaryImportSql}=await import("../src/entities/documentary-register.js");
 const subject={namespace:"fixture",id:"one",name:"Synthetic subject",subject_kind:"living_person"};
 const seed={schema:"subject-directory.references/v1",subject,visibility:"restricted",references:[
  {kind:"identity",source_ref:uri,visibility:"restricted"},
  {kind:"own_interaction",source_ref:uri+"#exchange",visibility:"restricted"}]};
 const a=planSituatedDocumentaryImport(seed,opts);
 const b=planSituatedDocumentaryImport({...seed,visibility:"open",open_identity:true,references:[
  {kind:"identity",source_ref:uri+"#open",visibility:"open"}]},opts);
 assert.equal(a.identity.representation_ref,b.identity.representation_ref);
 assert.equal(a.identity.subject_ref,b.identity.subject_ref);
 assert.equal(a.event.visibility,"restricted");
 assert.match(a.event.topic.id,/^subject-directory:restricted:/);
 assert.doesNotMatch(b.event.topic.id,/^subject-directory:restricted:/);
 assert.ok(validateCopEventEnvelope(a.event).ok);
 assert.ok(validateFractalogActRecord(a.event.payload).ok);
 assert.equal(a.event.idempotency_key,planSituatedDocumentaryImport({...seed,references:[...seed.references].reverse()},opts).event.idempotency_key);
 assert.doesNotMatch(JSON.stringify(b),/#exchange/);
 assert.throws(()=>planSituatedDocumentaryImport({...seed,visibility:"open"},opts),/scope or provenance/);
 assert.throws(()=>planSituatedDocumentaryImport({...seed,open_identity:true},opts),/open identity evidence/);
 assert.throws(()=>planSituatedDocumentaryImport({...seed,references:[{...seed.references[0],source_ref:"https://example.com"}]},opts),/provenance/);
 const sql=renderSituatedDocumentaryImportSql(a);
 assert.match(sql,/documentary_owner_id/);assert.match(sql,/reference visibility conflict/);
 assert.match(sql,/public\.cop_event_append/);assert.match(sql,/explicit open identity evidence required/);
 assert.doesNotMatch(sql,/INSERT INTO public\.users/);
});

test("retained own interactions reconcile immutable revisions without exposing text or creating identities",async()=>{
 const {planRetainedOwnInteraction,renderSituatedDocumentaryImportSql}=await import("../src/entities/documentary-register.js");
 const source="https://github.com/example/corpus/blob/"+"b".repeat(40)+"/interaction_packets/packets/2026/fixture.yaml";
 const previous=source.replace("b".repeat(40),"a".repeat(40));
 const instance={documentary_only:true,principal_bound:false,is_claimable:false,status:"provisional",
  observer_ref:"twin:test",subject_ref:"subject:fixture:one",subject_root_ref:"twin:test:documentary:fixture:one",
  canonical_slug:"test-fixture-one",display_name:"Fixture",subject_kind:"living_person",
  documentary_visibility:"open",documentary_references:[]};
 const packet={type:"interaction_packet",id:"fixture",status:"sent",direction:"outbound",visibility:"public",
  source_register:"public",subject_ref:instance.subject_ref,representation_ref:instance.subject_root_ref,
  interaction:{publication_actor:"principal:test",contribution_url:"https://example.invalid/fixture",observation_status:"verified"},
  public_text_projection:{text_snapshot:"OWN_TEXT_NOT_FOR_PROJECTION",archive_visibility:"public",authorization:"explicit fixture consent"}};
 const readPacket=async()=>({verified:true,repositoryVisibility:"public",packet});
 const o={...opts,principalRef:"principal:test"};
 const run=(i=instance,reader=readPacket)=>planRetainedOwnInteraction({instance:i,source,readPacket:reader},o);
 const ready=await run();
 assert.equal(ready.status,"ready");assert.equal(ready.plan.identityEvidence,false);
 assert.equal(ready.plan.openIdentity,false);
 assert.doesNotMatch(JSON.stringify(ready),/OWN_TEXT_NOT_FOR_PROJECTION/);
 assert.match(renderSituatedDocumentaryImportSql(ready.plan),/interaction source revision requires reconciliation/);
 const explicit=(await import("../src/entities/documentary-register.js")).planSituatedDocumentaryImport({schema:"subject-directory.references/v1",subject:{namespace:"fixture",id:"one",name:"Fixture",subject_kind:"living_person",representation_id:"second"},visibility:"open",open_identity:true,references:[{kind:"identity",source_ref:uri,visibility:"open"}]},opts).identity;
 const second={...instance,canonical_slug:explicit.canonical_slug,subject_root_ref:explicit.representation_ref};
 const secondReady=await run(second,async()=>({verified:true,repositoryVisibility:"public",packet:{...packet,representation_ref:second.subject_root_ref}}));
 assert.equal(secondReady.plan.identity.representation_ref,second.subject_root_ref);
 assert.equal(secondReady.plan.identity.canonical_slug,second.canonical_slug);
 const attached={...instance,documentary_references:[{kind:"own_interaction",source_ref:previous,visibility:"open"}]};
 assert.equal((await run(attached)).status,"already_referenced");
 await assert.rejects(run(attached,async loc=>({verified:true,repositoryVisibility:"public",packet:loc.revision==="a".repeat(40)?{...packet,public_text_projection:{...packet.public_text_projection,text_snapshot:"old changed"}}:packet})),/revision conflict/);
 await assert.rejects(run({...instance,documentary_visibility:"restricted"}),/separate decision/);
 await assert.rejects(run(instance,async()=>({verified:true,repositoryVisibility:"private",packet})),/custody mismatch/);
 await assert.rejects(run(instance,async()=>({verified:true,repositoryVisibility:"public",packet:{...packet,status:"superseded"}})),/not resolved/);
 await assert.rejects(run({...instance,subject_ref:"subject:fixture:other"}),/identity mismatch/);
 await assert.rejects(run(instance,async()=>({verified:true,repositoryVisibility:"public",packet:{...packet,public_text_projection:{text_snapshot:"draft"}}})),/retention evidence/);
 await assert.rejects(run({...instance,documentary_references:[{kind:"own_interaction",source_ref:previous.replace("example/corpus","example/private"),visibility:"restricted"}]}),/cross-custody transfer/);
});

// An explicit stable key selects a distinct Double, not a revision or a new Subject.
test("same Subject and observer may have independent representations with separate visibility",async()=>{
 const {planSituatedDocumentaryImport,renderSituatedDocumentaryImportSql}=await import("../src/entities/documentary-register.js");
 const subject={namespace:"fixture",id:"one",name:"Synthetic subject",subject_kind:"living_person"};
 const seed={schema:"subject-directory.references/v1",subject,visibility:"restricted",references:[{kind:"identity",source_ref:uri,visibility:"restricted"}]};
 const legacy=planSituatedDocumentaryImport(seed,opts);
 const a=planSituatedDocumentaryImport({...seed,subject:{...subject,representation_id:"study-a"}},opts);
 const b=planSituatedDocumentaryImport({...seed,subject:{...subject,representation_id:"study-b"},visibility:"open",open_identity:true,references:[{kind:"identity",source_ref:uri+"#other",visibility:"open"}]},opts);
 assert.equal(legacy.identity.representation_ref,"twin:test:documentary:fixture:one");
 assert.equal(a.identity.subject_ref,b.identity.subject_ref);
 assert.equal(a.identity.observer_ref,b.identity.observer_ref);
 assert.notEqual(a.identity.representation_ref,b.identity.representation_ref);
 assert.notEqual(a.identity.canonical_slug,b.identity.canonical_slug);
 const revised=planSituatedDocumentaryImport({...seed,subject:{...subject,representation_id:"study-a"},references:[{kind:"identity",source_ref:uri+"#revision",visibility:"restricted"}]},opts);
 assert.equal(revised.identity.representation_ref,a.identity.representation_ref);
 assert.notEqual(revised.event.idempotency_key,a.event.idempotency_key);
 assert.throws(()=>planSituatedDocumentaryImport({...seed,subject:{...subject,representation_id:""}},opts),/invalid representation id/);
 assert.doesNotMatch(renderSituatedDocumentaryImportSql(a),/OR \(subject_ref=input/);
 const entries=[{...a.identity,kind:"identity",source_ref:uri,visibility:"restricted"},{...b.identity,kind:"identity",source_ref:uri+"#other",visibility:"open"}];
 assert.equal(projectDocumentaryReferences(entries,ownerView).length,2);
 assert.equal(projectDocumentaryReferences(entries,publicView).length,1);
 const bulk=planDocumentaryRegister({...s,subjects:s.subjects.map(x=>({...x,representation_id:"study-a"}))},opts);
 assert.notEqual(bulk.rows[0].subject_root_ref,planDocumentaryRegister(s,opts).rows[0].subject_root_ref);
 assert.equal(bulk.rows[0].subject_ref,planDocumentaryRegister(s,opts).rows[0].subject_ref);
});

test("collective documentary subjects use the same reference import and retention contract", async()=>{
 const {planSituatedDocumentaryImport,renderSituatedDocumentaryImportSql,planRetainedOwnInteraction}=await import("../src/entities/documentary-register.js");
 const subject={namespace:"fixture",id:"association",name:"Synthetic association",subject_kind:"collective",representation_id:"public-docs"};
 const seed={schema:"subject-directory.references/v1",subject,visibility:"open",open_identity:true,references:[{kind:"identity",source_ref:uri,visibility:"open"}]};
 const a=planSituatedDocumentaryImport(seed,opts);
 assert.equal(a.identity.subject_kind,"collective");
 assert.equal(a.identity.subject_ref,"subject:fixture:association");
 assert.equal(a.identity.representation_ref,"twin:test:documentary:fixture:association:representation:public-docs");
 assert.ok(validateCopEventEnvelope(a.event).ok);
 assert.ok(validateFractalogActRecord(a.event.payload).ok);
 assert.equal(a.event.idempotency_key,planSituatedDocumentaryImport(seed,opts).event.idempotency_key);
 assert.doesNotMatch(renderSituatedDocumentaryImportSql(a),/INSERT INTO public\.users/);
 const restricted=planSituatedDocumentaryImport({...seed,visibility:"restricted",open_identity:false,references:[{kind:"identity",source_ref:uri,visibility:"restricted"}]},opts);
 assert.equal(restricted.identity.representation_ref,a.identity.representation_ref);
 assert.equal(restricted.event.visibility,"restricted");
 assert.throws(()=>planSituatedDocumentaryImport({...seed,subject:{...subject,subject_kind:"digital_native"}},opts),/invalid documentary identity/);
 const legacy=planDocumentaryRegister({...s,subjects:[{id:"association",name:subject.name,subject_kind:"collective",assertions:[{kind:"identity",value:"Synthetic association",status:"observed",source:"doc",locator:"public source"}]}],relationships:[]},opts);
 assert.equal(legacy.rows[0].subject_kind,"collective");
 assert.equal(legacy.rows[0].principal_id,null);
 assert.equal(legacy.rows[0].is_claimable,false);
 const instance={...a.identity,subject_root_ref:a.identity.representation_ref,documentary_only:true,principal_bound:false,is_claimable:false,status:"provisional",documentary_visibility:"open",documentary_references:[]};
 const packet={type:"interaction_packet",id:"fixture",status:"sent",direction:"outbound",visibility:"public",source_register:"public",subject_ref:instance.subject_ref,representation_ref:instance.subject_root_ref,interaction:{publication_actor:"principal:test",contribution_url:"https://example.invalid/fixture",observation_status:"verified"},public_text_projection:{text_snapshot:"OWN",archive_visibility:"public",authorization:"fixture"}};
 const source=uri.replace("register.json","interaction_packets/packets/2026/fixture.yaml");
 const retained=await planRetainedOwnInteraction({instance,source,readPacket:async()=>({verified:true,repositoryVisibility:"public",packet})},{...opts,principalRef:"principal:test"});
 assert.equal(retained.status,"ready");
 assert.equal(retained.plan.identity.subject_kind,"collective");
});

// A permalink is evidence of an observed interaction, not of unavailable
// historical bytes. The descriptor can evolve independently of event identity.
test("P1/P2 retained interactions use locators without duplicating text", async()=>{
 const {planRetainedOwnInteraction,renderSituatedDocumentaryImportSql}=await import("../src/entities/documentary-register.js");
 const source="https://github.com/example/corpus/blob/"+"b".repeat(40)+"/interaction_packets/packets/2026/light.yaml";
 const previous=source.replace("b".repeat(40),"a".repeat(40));
 const instance={documentary_only:true,principal_bound:false,is_claimable:false,status:"provisional",
  observer_ref:"twin:test",subject_ref:"subject:fixture:one",subject_root_ref:"twin:test:documentary:fixture:one",
  canonical_slug:"test-fixture-one",display_name:"Fixture",subject_kind:"living_person",
  documentary_visibility:"open",documentary_references:[]};
 const packet={type:"interaction_packet",id:"light",status:"sent",direction:"outbound",visibility:"public",
  source_register:"public",subject_ref:instance.subject_ref,representation_ref:instance.subject_root_ref,
  date:"2026-12-26",primary_channel:"forum",
  interaction:{publication_actor:"principal:test",contribution_url:"https://example.invalid/comment/1",
   parent_url:"https://example.invalid/post/1",appearance_ref:"forum:comment:1",
   observation_status:"verified",observed_at:"2026-12-26T10:00:00Z",
   retention_level:"P1",retention_authority:"explicit fixture consent",archive_visibility:"public"}};
 const o={...opts,principalRef:"principal:test"};
 const read=(p,repositoryVisibility="public")=>({verified:true,repositoryVisibility,packet:p});
 const run=(p=packet,i=instance,old=p,custody="public")=>planRetainedOwnInteraction({
  instance:i,source,readPacket:async loc=>read(loc.revision==="a".repeat(40)?old:p,custody)},o);
 const ready=await run();
 assert.equal(ready.status,"ready");
 assert.equal(ready.plan.identityEvidence,false);
 assert.equal(ready.plan.openIdentity,false);
 assert.ok(validateFractalogActRecord(ready.plan.event.payload).ok);
 const described={...packet,interaction:{...packet.interaction,retention_level:"P2"},
  memory_descriptor:{summary:"PRIVATE_FIXTURE_DESCRIPTOR",generation_sources:["https://example.invalid/source"]}};
 const p2=await run(described);
 assert.equal(p2.status,"ready");
 assert.equal(p2.plan.event.idempotency_key,ready.plan.event.idempotency_key);
 assert.doesNotMatch(JSON.stringify(p2),/PRIVATE_FIXTURE_DESCRIPTOR|example\.invalid\/comment/);
 assert.doesNotMatch(renderSituatedDocumentaryImportSql(p2.plan),/PRIVATE_FIXTURE_DESCRIPTOR|example\.invalid\/comment/);
 const attached={...instance,documentary_references:[{kind:"own_interaction",source_ref:previous,visibility:"open"}]};
 // A metadata-only revision is not a new event and does not claim textual equality.
 assert.equal((await run(described,attached,packet)).status,"already_referenced");
 const recheck={...described,interaction:{...described.interaction,observed_at:"2026-12-26T11:00:00Z"}};
 assert.equal((await run(recheck,attached,packet)).source_ref,previous);
 const change=(fields)=>({...packet,interaction:{...packet.interaction,...fields}});
 const digest="sha256:"+"a".repeat(64);
 const hashed=change({text_snapshot_sha256:digest});
 assert.equal((await run(hashed)).status,"ready");
 assert.equal((await run(hashed,attached,hashed)).status,"already_referenced");
 await assert.rejects(run(hashed,attached,packet),/revision conflict/);
 await assert.rejects(run(change({text_snapshot_sha256:"sha256:"+"b".repeat(64)}),attached,hashed),/revision conflict/);
 for(const fields of [{contribution_url:"https://example.invalid/comment/2"},
   {parent_url:"https://example.invalid/post/2"},{appearance_ref:"forum:comment:2"}]){
   await assert.rejects(run(change(fields),attached,packet),/revision conflict/);
 }
 await assert.rejects(run({...packet,date:"2026-12-25"},attached,packet),/revision conflict/);
 await assert.rejects(run(packet,attached,{...packet,subject_ref:"subject:fixture:other"}),/revision conflict/);
 // The source is intentionally unreachable. No fetch is attempted.
 for(const fields of [{retention_level:"P0"},{retention_level:"P3"},{retention_level:"P4"},
   {retention_level:undefined},{observation_status:"reported"},{observed_at:"not a date"},
   {contribution_url:"https://user:pass@example.invalid/comment/1"},{contribution_url:"https://"},
   {text_snapshot_sha256:"wrong"},{retention_level:"P2"}]){
   await assert.rejects(run(change(fields)),/evidence required|retention level/);
 }
 await assert.rejects(run(change({retention_authority:""})),/retention evidence/);
 await assert.rejects(run(change({archive_visibility:undefined})),/retention evidence/);
 await assert.rejects(run(packet,{...instance,documentary_visibility:"restricted"}),/separate decision/);
 await assert.rejects(run(packet,instance,packet,"private"),/custody mismatch/);
 await assert.rejects(run({...packet,status:"draft"}),/not resolved/);
 const restricted={...described,visibility:"restricted",source_register:"private",
  interaction:{...described.interaction,archive_visibility:"restricted"}};
 const pr=await run(restricted,instance,restricted,"private");
 assert.equal(pr.visibility,"restricted");
 assert.equal(pr.plan.openIdentity,false);
 assert.doesNotMatch(JSON.stringify(pr),/PRIVATE_FIXTURE_DESCRIPTOR/);
 // A reference cannot silently replace a historical exact snapshot.
 const oldExact={...packet,interaction:{...packet.interaction,retention_level:undefined},
  public_text_projection:{text_snapshot:"OLD_EXACT",archive_visibility:"public",authorization:"fixture"}};
 await assert.rejects(run(packet,attached,oldExact),/revision conflict/);
});
