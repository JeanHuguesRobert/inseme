import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteCopEventStore} from '../src/sqlite-cop-event-store.js';
import {recordExecutionBudgetGrant,createEventSourcedExecutionBudgetLedger} from '../src/execution-budget.js';
const budget_id='fixture',topic='execution-budget:'+budget_id;
function grant(s){return recordExecutionBudgetGrant(s,{budget_id,mandate_ref:'mandate:test',principal_ref:'principal:test',limits:{max_steps:100}})}
function step(s,id){const l=createEventSourcedExecutionBudgetLedger({store:s,budget_id,require_authority_grant:true});
 const r=l.reserve({idempotency_key:id,expected_version:l.snapshot().version,demand:{max_steps:1}});
 assert.equal(r.ok,true);
 assert.equal(l.settle({reservation_id:r.reservation.reservation_id,expected_version:r.snapshot.version,usage:{max_steps:1}}).ok,true);
}
test('qualify existing history once, protect prefix and keep old writer compatible',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cop-budget-guard-')),file=join(dir,'journal.db');
 let s=createSqliteCopEventStore(file),other,raw;
 try{
  grant(s);step(s,'a');const before=s.replay(),head=s.topicCommitment(topic);s.close();
  s=createSqliteCopEventStore(file,{guardBudgetHistory:true});
  assert.deepEqual(s.replay(),before);assert.deepEqual(s.topicCommitment(topic),head);
  assert.equal(s.verifyAppendOnlyBudgetHead(topic).ok,true);
  assert.equal(s.lastBudgetGrant(topic).event_id,before[0].event_id);
  raw=new DatabaseSync(file);
  assert.throws(()=>raw.prepare('UPDATE cop_events SET envelope=envelope WHERE topic=?').run(topic),/append_only/);
  assert.throws(()=>raw.prepare('DELETE FROM cop_events WHERE topic=?').run(topic),/append_only/);
  assert.throws(()=>raw.prepare('INSERT OR REPLACE INTO cop_events SELECT * FROM cop_events WHERE topic=? AND seq=1').run(topic),/append_only/);
  assert.throws(()=>raw.prepare("UPDATE cop_topic_commitments SET head='sha256:'||printf('%064d',0) WHERE topic=?").run(topic),/append_only/);
  other=createSqliteCopEventStore(file);step(other,'b');
  assert.equal(s.verifyAppendOnlyBudgetHead(topic).ok,true);
  assert.equal(s.auditTopicCommitment(topic).ok,true);
  assert.equal(s.verifyAppendOnlyBudgetHead('execution-budget:absent').ok,false);
  // A raw appended row without its corresponding commitment cannot pass.
  raw.prepare('INSERT INTO cop_events(event_id,topic,seq,idem,envelope) VALUES(?,?,?,?,?)').run('raw-tail',topic,s.topicCommitment(topic).seq+1,null,JSON.stringify({payload:{}}));
  assert.equal(s.verifyAppendOnlyBudgetHead(topic).ok,false);
  assert.equal(s.auditTopicCommitment(topic).ok,false);
 }finally{raw?.close();other?.close();s.close();rmSync(dir,{recursive:true,force:true})}
});
test('migration refuses a corrupt historical budget; removed guards invalidate fast verification',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cop-budget-guard-corrupt-')),file=join(dir,'journal.db');
 let s=createSqliteCopEventStore(file),raw;
 try{
  grant(s);s.close();s=null;
  raw=new DatabaseSync(file);
  raw.prepare("UPDATE cop_events SET envelope=json_set(envelope,'$.payload.reason','altered') WHERE topic=?").run(topic);
  raw.close();raw=null;
  assert.throws(()=>createSqliteCopEventStore(file,{guardBudgetHistory:true}),/budget_history_unverified/);
  s=createSqliteCopEventStore(':memory:',{guardBudgetHistory:true});grant(s);
  assert.equal(s.verifyAppendOnlyBudgetHead(topic).ok,true);
 }finally{raw?.close();s?.close();rmSync(dir,{recursive:true,force:true})}
});
test('removed immutability trigger invalidates fast verification across connections and reopen',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cop-budget-guard-dropped-')),file=join(dir,'journal.db');
 let s=createSqliteCopEventStore(file,{guardBudgetHistory:true}),raw;
 try{
  grant(s);raw=new DatabaseSync(file);
  raw.exec('DROP TRIGGER cop_budget_events_no_update_v1');
  assert.equal(s.verifyAppendOnlyBudgetHead(topic).ok,false);
  s.close();s=null;
  assert.throws(()=>createSqliteCopEventStore(file,{guardBudgetHistory:true}),/budget_history_guards_missing/);
 }finally{raw?.close();s?.close();rmSync(dir,{recursive:true,force:true})}
});
