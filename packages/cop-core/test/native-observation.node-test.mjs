import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteCopEventStore as open} from '../src/sqlite-cop-event-store.js';
import {createEventSourcedExecutionBudgetLedger as ledger,recordExecutionBudgetGrant as grant} from '../src/execution-budget.js';
import {nativeBudgetDimension} from '../src/native-budget-dimension.js';
import {OBSERVED_SERIAL} from '../src/native-observation.js';
const start=Date.parse('2026-12-22T00:00:00Z');
const d=nativeBudgetDimension({scope:'fixture-account',resource:'neurons',unit:'neurons',scale:4,start,end:start+86400000});
const hash='sha256:'+'a'.repeat(64),evidence={evidence_ref:'fixture:provider-receipt'};
const funding={budget_id:'fixture',mandate_ref:'mandate:fixture',principal_ref:'principal:fixture',limits:{[d]:100000}};

test('native observation: exclusive durable engagement, measured debit, crash recovery and replay',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-observation-')),file=join(dir,'journal.sqlite');
 let a,b,clock=start+1;
 const l=store=>ledger({store,budget_id:'fixture',require_authority_grant:true,now:()=>clock});
 const engage=(x,key,version=x.snapshot().version,request_hash=hash)=>x.startObservation({idempotency_key:key,expected_version:version,request_hash});
 const record=(x,id,amount,proof=evidence)=>x.recordObservation({observation_id:id,expected_version:x.snapshot().version,usage:{[d]:amount},evidence:proof});
 try{
  a=open(file);b=open(file);
  assert.equal(engage(l(a),'no-grant').error,'native_observation_grant_required');
  grant(a,{...funding,accounting_mode:OBSERVED_SERIAL});
  const x=l(a),y=l(b),version=x.snapshot().version;
  const first=engage(x,'first');assert.equal(first.ok,true);
  assert.equal(x.snapshot().reserved[d],0);assert.equal(x.snapshot().settled[d],0);assert.equal(x.snapshot().available[d],100000);
  assert.equal(engage(y,'race',version).error,'budget_version_conflict');
  assert.equal(engage(y,'race').error,'native_observation_pending');
  assert.equal(engage(y,'first').duplicate,true);
  assert.equal(engage(y,'first',y.snapshot().version,'sha256:'+'b'.repeat(64)).error,'native_observation_retry_mismatch');
  assert.equal(y.reserve({idempotency_key:'no-reservation',expected_version:y.snapshot().version,demand:{[d]:1}}).error,'native_observation_pending');
  a.close();a=null;b.close();b=null;
  const disposable=new DatabaseSync(file);disposable.exec('DELETE FROM cop_budget_balances; DELETE FROM cop_budget_reservations');disposable.close();
  a=open(file);const z=l(a);
  assert.equal(z.snapshot().pending_observation.observation_id,first.observation_id);
  assert.equal(engage(z,'new').error,'native_observation_pending');
  assert.equal(record(z,first.observation_id,30000,null).error,'native_reconciliation_evidence_required');
  assert.equal(record(z,first.observation_id,30000).ok,true);
  assert.equal(record(z,first.observation_id,30000).duplicate,true);
  assert.equal(record(z,first.observation_id,30001).error,'native_observation_retry_mismatch');
  assert.equal(z.snapshot().settled[d],30000);assert.equal(z.snapshot().pending_observation,null);
  const second=engage(z,'second');assert.equal(second.ok,true);
  clock=start+86400000;
  assert.equal(record(z,second.observation_id,80000).ok,true);
  assert.equal(z.snapshot().settled[d],110000);assert.equal(z.snapshot().available[d],-10000);
  clock=start+1;assert.equal(engage(z,'overdrawn').error,'budget_exhausted');
  assert.equal(a.listTopic('execution-budget:fixture').filter(e=>e.event_type==='ExecutionBudgetReservation').length,0);
  assert.equal(a.auditCommitments().ok,true);
 }finally{a?.close();b?.close();rmSync(dir,{recursive:true,force:true});}
});
test('observation is opt-in and does not reinterpret existing budgets',()=>{
 const s=open(':memory:');try{
  grant(s,funding);
  const x=ledger({store:s,budget_id:'fixture',require_authority_grant:true,now:()=>start+1});
  assert.equal(x.startObservation({idempotency_key:'denied',expected_version:x.snapshot().version,request_hash:hash}).error,'native_observation_grant_required');
  assert.throws(()=>grant(s,{...funding,authority_version:2,accounting_mode:OBSERVED_SERIAL}),/budget_accounting_mode_conflict/);
  assert.throws(()=>grant(s,{...funding,budget_id:'steps',limits:{max_steps:10},accounting_mode:OBSERVED_SERIAL}),/invalid_native_observation_grant/);
  assert.equal(x.reserve({idempotency_key:'legacy',expected_version:x.snapshot().version,demand:{[d]:10}}).ok,true);
 }finally{s.close();}
});

// An explicit allocation still makes sense when a child must be guaranteed
// future resource availability. It is not a forecast of the next inference.
test('genuine reserved allocations and observed work do not overlap',()=>{
 const s=open(':memory:');try{
  grant(s,{...funding,accounting_mode:OBSERVED_SERIAL});
  const x=ledger({store:s,budget_id:'fixture',require_authority_grant:true,now:()=>start+1});
  const r=x.reserve({idempotency_key:'child-allocation',expected_version:x.snapshot().version,demand:{[d]:10000}});
  assert.equal(r.ok,true);
  const engage=()=>x.startObservation({idempotency_key:'direct',expected_version:x.snapshot().version,request_hash:hash});
  assert.equal(engage().error,'budget_exhausted');
  assert.equal(x.release({reservation_id:r.reservation.reservation_id,expected_version:x.snapshot().version}).ok,true);
  assert.equal(engage().ok,true);
  assert.equal(s.auditCommitments().ok,true);
 }finally{s.close();}
});
