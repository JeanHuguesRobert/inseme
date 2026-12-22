import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSqliteCopEventStore} from '../src/sqlite-cop-event-store.js';
import {createGovernedDispatchJournal} from '../src/governed-dispatch.js';
import {recordExecutionBudgetGrant,createEventSourcedExecutionBudgetLedger} from '../src/execution-budget.js';
const topic_id='packet:fixture',idempotency_key='fixture:mission',budget_id='budget:fixture',reservation_key=idempotency_key+':reserve';
const binding={budget_id,reservation_key,principal_ref:'principal:fixture',mandate_ref:'mandate:fixture',logical_agent_ref:'agent:fixture',handler_id:'handler:fixture',capability:'reasoning.fixture',input_hash:'fixture-input'};
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'cop-dispatch-'));const path=join(dir,'fixture.sqlite');try{fn(path)}finally{rmSync(dir,{recursive:true,force:true})}}
function open(path){const store=createSqliteCopEventStore(path);const ledger=createEventSourcedExecutionBudgetLedger({store,budget_id});const journal=createGovernedDispatchJournal({store,topic_id,idempotency_key,binding});return {store,ledger,journal};}
function grant(s){assert(recordExecutionBudgetGrant(s,{budget_id,mandate_ref:binding.mandate_ref,principal_ref:binding.principal_ref,limits:{max_steps:4}}).ok);}
function reserve(l){const r=l.reserve({idempotency_key:reservation_key,expected_version:l.snapshot().version,demand:{max_steps:1}});assert(r.ok);return r.reservation.reservation_id;}
test('prepared reservation can be distinguished from legacy unknown and resumed before dispatch',()=>fixture(path=>{
 let f=open(path);grant(f.store);assert.equal(f.journal.prepare().status,'prepared');const id=reserve(f.ledger);f.store.close();
 f=open(path);assert.equal(f.journal.inspect().status,'prepared');const intent=f.journal.begin(id);assert(intent.ok);assert.equal(f.journal.inspect().status,'outcome_unknown');f.store.close();
 f=open(path);assert.equal(f.journal.begin(id).error,'governed_dispatch_already_started');assert.equal(f.journal.inspect().status,'outcome_unknown');assert(f.store.auditCommitments().ok);f.store.close();
}));
test('observed provider result survives restart and can be reconciled without a second invocation',()=>fixture(path=>{
 let f=open(path);grant(f.store);f.journal.prepare();const id=reserve(f.ledger);const i=f.journal.begin(id);assert(i.ok);
 const observation={outcome:'ok',effect:{text:'fixture',execution_usage:{max_steps:1}},error:null};assert(f.journal.observe(i.intent.event_id,observation).ok);f.store.close();
 f=open(path);const s=f.journal.inspect();assert.equal(s.status,'provider_observed');assert.deepEqual(s.result.payload.observation,observation);
 assert.equal(f.journal.begin(id).error,'governed_dispatch_already_started');assert(f.journal.observe(s.intent.event_id,observation).duplicate);
 assert.equal(f.journal.observe(s.intent.event_id,{...observation,effect:{text:'other'}}).error,'governed_dispatch_observation_conflict');
 assert(f.ledger.settle({reservation_id:id,expected_version:f.ledger.snapshot().version,idempotency_key:idempotency_key+':settle',usage:{max_steps:1}}).ok);
 assert.equal(f.ledger.snapshot().settled.max_steps,1);assert.equal(f.ledger.snapshot().reserved.max_steps,0);assert(f.store.auditCommitments().ok);f.store.close();
}));
test('legacy orphan and changed binding are refused without inventing dispatch evidence',()=>fixture(path=>{
 const f=open(path);grant(f.store);reserve(f.ledger);assert.equal(f.journal.prepare().error,'legacy_reservation_requires_reconciliation');assert.equal(f.store.listTopic(topic_id).length,0);f.store.close();
}));
test('binding conflict and inactive reservation cannot dispatch',()=>fixture(path=>{
 const f=open(path);grant(f.store);f.journal.prepare();const id=reserve(f.ledger);
 const changed=createGovernedDispatchJournal({store:f.store,topic_id,idempotency_key,binding:{...binding,input_hash:'changed'}});assert.equal(changed.prepare().error,'governed_dispatch_binding_conflict');
 assert(f.ledger.release({reservation_id:id,expected_version:f.ledger.snapshot().version}).ok);assert.equal(f.journal.begin(id).error,'governed_dispatch_reservation_not_active');f.store.close();
}));

// Exercise the actual Core across process death, not only the journal API.
import {spawnSync} from 'node:child_process';
const coreUrl=new URL('../src/governed-act.js',import.meta.url).href;
const sqliteUrl=new URL('../src/sqlite-cop-event-store.js',import.meta.url).href;
const budgetUrl=new URL('../src/execution-budget.js',import.meta.url).href;
const childCode=`
import assert from 'node:assert/strict';
import {createSqliteCopEventStore} from ${JSON.stringify(sqliteUrl)};
import {recordMandateDeclaration,invokeGovernedCapability} from ${JSON.stringify(coreUrl)};
import {recordExecutionBudgetGrant,createEventSourcedExecutionBudgetLedger} from ${JSON.stringify(budgetUrl)};
const [path,phase]=process.argv.slice(1);
const store=createSqliteCopEventStore(path);
const identity={principal_ref:'principal:fixture',mandate_ref:'mandate:fixture',logical_agent_ref:'agent:fixture',topic_id:'packet:fixture'};
const budget_id='budget:fixture',key='fixture:crash';
if(phase!=='retry'){
 assert(recordMandateDeclaration(store,{mandate_id:identity.mandate_ref,principal_ref:identity.principal_ref,logical_agent_ref:identity.logical_agent_ref,scope:{allowed_actions:['reasoning.fixture']}}).ok);
 assert(recordExecutionBudgetGrant(store,{budget_id,mandate_ref:identity.mandate_ref,principal_ref:identity.principal_ref,limits:{max_steps:4}}).ok);
}
const ledger=createEventSourcedExecutionBudgetLedger({store,budget_id});
let calls=0;
const handler={id:'handler:fixture',durableDispatch:true,async invoke(_input,ctx){
 assert(ctx.dispatch_ref);calls++;
 if(phase==='during-provider')process.exit(42);
 return {text:'observed',execution_usage:{max_steps:1}};
}};
const effectiveLedger={...ledger,
 reserve(args){const r=ledger.reserve(args);if(r.ok&&phase==='after-reserve')process.exit(42);return r;},
 settle(args){if(phase==='before-settle')process.exit(42);const r=ledger.settle(args);if(r.ok&&phase==='after-settle')process.exit(42);return r;},
};
const opts={store,ledger:effectiveLedger,handler,identity,capability:'reasoning.fixture',input:{text:'bounded fixture'},demand:{max_steps:1},idempotency_key:key};
const result=await invokeGovernedCapability(opts);
assert.equal(phase,'retry');
const b=store.listTopic('execution-budget:'+budget_id),p=store.listTopic(identity.topic_id);
const snap=ledger.snapshot();
const before=store.replay();
let replay=null;
if(result.ok){replay=await invokeGovernedCapability(opts);assert(replay.ok);assert.equal(replay.act_id,result.act_id);assert.deepEqual(store.replay(),before);}
assert(store.auditCommitments().ok);
console.log(JSON.stringify({ok:result.ok,error:result.error??null,recovered:result.replayed_provider_result??false,calls,reservations:b.filter(e=>e.event_type==='ExecutionBudgetReservation').length,settlements:b.filter(e=>e.event_type==='ExecutionBudgetSettlement').length,invocations:p.filter(e=>e.payload?.kind==='CapabilityInvocation').length,steps:snap.settled.max_steps,reserved:snap.reserved.max_steps}));store.close();
`;
for(const phase of ['after-reserve','during-provider','before-settle','after-settle'])test('Core process restart '+phase,()=>fixture(path=>{
 const first=spawnSync(process.execPath,['--input-type=module','-e',childCode,path,phase],{encoding:'utf8'});
 assert.equal(first.status,42,first.stderr||first.stdout);
 const retry=spawnSync(process.execPath,['--input-type=module','-e',childCode,path,'retry'],{encoding:'utf8'});
 assert.equal(retry.status,0,retry.stderr||retry.stdout);
 const r=JSON.parse(retry.stdout.trim());
 if(phase==='during-provider')assert.deepEqual(r,{ok:false,error:'governed_dispatch_outcome_unknown',recovered:false,calls:0,reservations:1,settlements:0,invocations:0,steps:0,reserved:1});
 else assert.deepEqual(r,{ok:true,error:null,recovered:phase!=='after-reserve',calls:phase==='after-reserve'?1:0,reservations:1,settlements:1,invocations:1,steps:1,reserved:0});
}));
