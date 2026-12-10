import test from "node:test";
import assert from "node:assert/strict";
import { planDocumentaryRegister, renderDocumentaryRegisterSql } from "../src/entities/documentary-register.js";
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
