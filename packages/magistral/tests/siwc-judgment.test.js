import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createSqliteCopEventStore} from '../../cop-core/src/sqlite-cop-event-store.js';
import {recordMandateDeclaration} from '../../cop-core/src/governed-act.js';
import {recordExecutionBudgetGrant,createEventSourcedExecutionBudgetLedger} from '../../cop-core/src/execution-budget.js';
import {createCapabilityCatalog} from '../src/capabilities.js';
import {observeSiwcJudgmentOffers} from '../src/siwc-judgment.js';
import {createSiwcGovernedJudgment} from '../pilots/siwc-local/governed-judgment.mjs';
const model='gpt-5.6-luna';
const identity={principal_ref:'principal:fixture',logical_agent_ref:'agent:fixture',mandate_ref:'mandate:fixture',version_pin:'v1',topic_id:'packet:fixture'};
const args={packet_ref:'packet:fixture',attempt_ref:'attempt:1',requirement_ref:'continuation:fixture',model,request:{input:'Assess this synthetic packet relation.'}};
test('actual availability intersects qualified models; no ambient context or implied admission',async()=>{
 const client={getSession:async()=>({status:'connected',sharing:true}),listModels:async()=>[{slug:model},{slug:'other'}]};
 const r=await observeSiwcJudgmentOffers({client,qualifiedModels:[model,'absent']});
 assert.equal(r.offers.length,2);const catalog=createCapabilityCatalog({offers:r.offers});
 assert.deepEqual(catalog.resolve({capability:'semantic_judgment',allow_situated:false}).map(o=>o.intelligence_ref),['model:'+model]);
 assert.equal((await observeSiwcJudgmentOffers({client:{getSession:async()=>({status:'disconnected'}),listModels:async()=>{throw Error('must not fetch')}},qualifiedModels:[model]})).ok,false);
});
test('real COP durable dispatch: admitted result, restart replay, failure accounting and no fallback',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'siwc-cop-')),file=join(dir,'cop.sqlite');let store=createSqliteCopEventStore(file),calls=0,mode='ok';
 try{
  recordMandateDeclaration(store,{mandate_id:identity.mandate_ref,version:'v1',principal_ref:identity.principal_ref,logical_agent_ref:identity.logical_agent_ref,scope:{allowed_actions:['host.process.run']}});
  recordExecutionBudgetGrant(store,{budget_id:'fixture-budget',mandate_ref:identity.mandate_ref,principal_ref:identity.principal_ref,limits:{max_steps:4}});
  const ledger=()=>createEventSourcedExecutionBudgetLedger({store,budget_id:'fixture-budget',require_authority_grant:true});
  const client={getSession:async()=>({status:'connected',sharing:true}),listModels:async()=>[{slug:model}],async streamResponse(o){calls++;assert.equal(o.model,model);assert.equal(o.input,args.request.input);assert.ok(!('max_output_tokens' in o));
    if(mode==='quota')throw Object.assign(Error('private fixture'),{code:'subscription_sharing_usage_limit_exceeded'});
    if(mode!=='truncated')o.onCompleted({status:'completed',model,responseId:'resp_fixture',usage:{input_tokens:1732,output_tokens:641,total_tokens:2373,cached_tokens:0,reasoning_tokens:169}});
    return {text:mode==='invalid'?'not JSON':'{"decision":"needs_evidence"}'};
  }};
  const {offers}=await observeSiwcJudgmentOffers({client,qualifiedModels:[model]});
  const run=(allowed=true)=>createSiwcGovernedJudgment({store,ledger:ledger(),identity,client,offers,verifyAdmission:async()=>allowed,decodeJudgment:choice=>JSON.parse(choice.message.content)});
  assert.equal((await run(false)(args)).ok,false);assert.equal(calls,0);
  const first=await run()(args);assert.ok(first.ok,JSON.stringify(first));assert.equal(calls,1);assert.equal(first.choice.decision,'needs_evidence');assert.equal(first.execution_receipt.binding.provider_execution_id,'resp_fixture');
  assert.equal(first.resource_assessments[0].quantity.coefficient,'2373');assert.equal(first.resource_assessments[1].status,'not_estimated');
  assert.equal(ledger().snapshot().settled.max_steps,1);
  store.close();store=createSqliteCopEventStore(file);
  const replay=await run()(args);assert.ok(replay.ok,JSON.stringify(replay));assert.equal(replay.receipt_ref,first.receipt_ref);assert.equal(calls,1);
  for(const [i,m] of ['quota','truncated','invalid'].entries()){mode=m;const r=await run()({...args,attempt_ref:'attempt:'+String(i+2)});assert.equal(r.ok,false);}
  assert.equal(calls,4);assert.equal(ledger().snapshot().settled.max_steps,4);
  const traces=store.listTopic(identity.topic_id).filter(e=>e.payload?.kind==='Trace');assert.equal(traces.length,4);assert.equal(traces[1].payload.resource_assessments[0].status,'not_estimated');assert.equal(traces[3].payload.resource_assessments[0].quantity.coefficient,'2373');assert.ok(store.auditCommitments().ok);
  assert.equal((await run()({...args,attempt_ref:'attempt:5'})).ok,false);assert.equal(calls,4);
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
