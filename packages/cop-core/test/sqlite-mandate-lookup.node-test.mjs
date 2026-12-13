import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSqliteCopEventStore} from '../src/sqlite-cop-event-store.js';
import {recordMandateDeclaration,recordMandateControl,resolveMandate,evaluateMandate,isMandateActive} from '../src/governed-act.js';

const ref='mandate:alice', principal='principal:alice', agent='agent:alice';
const declaration={mandate_id:ref,principal_ref:principal,logical_agent_ref:agent,scope:{allowed_actions:['corpus.read']}};
const query={mandate_ref:ref,version_pin:'v1',capability:'corpus.read',at_time:new Date('2026-12-13T00:00:00Z')};

test('indexed authority lookup is equivalent to replay, sees other connections and legacy topics',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cop-mandate-fixture-'));
 const file=join(dir,'store.sqlite');
 const s=createSqliteCopEventStore(file), writer=createSqliteCopEventStore(file);
 try{
  recordMandateDeclaration(s,{...declaration,topic_id:'custom:declaration'});
  for(const payload of [
   {kind:'MandateGranted',mandate_ref:'mandate:legacy',principal_ref:principal,logical_agent_ref:agent,authorized_capabilities:['corpus.read']},
   {artifactType:'identity/mandate',mandate_id:'mandate:artifact',version:'v1',principal_ref:principal,logical_agent_ref:agent,scope:{allowed_actions:['corpus.read']}},
  ])assert.equal(s.append({topic:{id:'legacy:arbitrary'},actor_ref:principal,payload}).ok,true);
  assert.equal(s.append({topic:{id:'noise'},mandate_ref:ref,payload:{kind:'unrelated',mandate_id:ref}}).ok,true);
  const old={replay:()=>s.replay()};
  const fast={...s,replay:()=>assert.fail('global replay is not permitted on indexed path')};
  function compare(){
   for(const id of [ref,ref+'@v1',ref+'@v2','mandate:legacy','mandate:artifact','mandate:missing']){
    assert.deepEqual(resolveMandate(fast,id),resolveMandate(old,id));
    assert.deepEqual(isMandateActive(fast,id),isMandateActive(old,id));
   }
   assert.deepEqual(evaluateMandate(fast,query),evaluateMandate(old,query));
  }
  compare();
  assert.equal(evaluateMandate(fast,query).granted,true);
  recordMandateDeclaration(writer,{...declaration,version:'v2',topic_id:'custom:declaration'});
  compare();
  assert.equal(evaluateMandate(fast,query).granted,false);
  recordMandateControl(writer,{mandate_ref:ref,principal_ref:principal,action:'revoke',topic_id:'arbitrary:revocations'});
  compare();
  assert.equal(evaluateMandate(fast,{...query,version_pin:'v2'}).granted,false);
  assert.equal(s.auditCommitments().ok,true);
 }finally{writer.close();s.close();rmSync(dir,{recursive:true,force:true});}
});

test('old journal is indexed on reopen without rewriting events or commitments',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const dir=mkdtempSync(join(tmpdir(),'cop-mandate-migration-'));
 const file=join(dir,'store.sqlite');
 let s=createSqliteCopEventStore(file);
 try{
  recordMandateDeclaration(s,declaration);
  recordMandateControl(s,{mandate_ref:ref,principal_ref:principal,action:'suspend',topic_id:'custom:controls'});
  const before=s.replay(), audit=s.auditCommitments();
  s.close();s=null;
  const raw=new DatabaseSync(file);
  try{
   for(const name of ['cop_mandate_payload_id','cop_mandate_payload_ref','cop_mandate_envelope_ref'])
    raw.exec('DROP INDEX '+name);
  }finally{raw.close()}
  s=createSqliteCopEventStore(file);
  assert.deepEqual(s.replay(),before);
  assert.deepEqual(s.auditCommitments(),audit);
  assert.equal(evaluateMandate(s,query).error,'mandate_inactive');
 }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});

test('exact event lookup and shared read-only query on indexed and old schemas',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {createSqliteCopEventLookup}=await import('../src/sqlite-cop-event-lookup.js');
 const dir=mkdtempSync(join(tmpdir(),'cop-read-lookup-')),file=join(dir,'journal.db');
 let writer=createSqliteCopEventStore(file);
 try{
  const result=recordMandateDeclaration(writer,{...declaration,topic_id:'custom:authority'});
  const expected=writer.replay();
  assert.deepEqual(writer.eventById(result.event.event_id),result.event);
  assert.equal(writer.eventById('absent'),null);
  for(const old of [false,true]){
   if(old){
    writer.close();writer=null;
    const raw=new DatabaseSync(file);
    try{for(const n of ['cop_mandate_payload_id','cop_mandate_payload_ref','cop_mandate_envelope_ref'])raw.exec('DROP INDEX '+n);}finally{raw.close()}
   }
   const db=new DatabaseSync(file,{readOnly:true});
   try{
    const before=db.prepare('SELECT name,sql FROM sqlite_master ORDER BY name').all();
    const read=createSqliteCopEventLookup(db);
    assert.deepEqual(read.listMandateEvents(ref),expected);
    assert.deepEqual(read.eventById(result.event.event_id),result.event);
    assert.equal(read.eventById('absent'),null);
    if(writer){
     recordMandateControl(writer,{mandate_ref:ref,principal_ref:principal,action:'revoke',topic_id:'custom:control'});
     assert.equal(isMandateActive({...read,replay:()=>assert.fail('global replay')},ref),false);
     expected.splice(0,expected.length,...writer.replay());
    }
    assert.deepEqual(db.prepare('SELECT name,sql FROM sqlite_master ORDER BY name').all(),before);
   }finally{db.close()}
  }
 }finally{writer?.close();rmSync(dir,{recursive:true,force:true});}
});
