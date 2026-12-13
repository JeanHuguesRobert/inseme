/** Synthetic comparison of full audit vs qualified append-only head. */
import {performance} from 'node:perf_hooks';
import {createSqliteCopEventStore} from '../src/sqlite-cop-event-store.js';
import {recordExecutionBudgetGrant} from '../src/execution-budget.js';
const store=createSqliteCopEventStore(':memory:',{guardBudgetHistory:true});
const topic='execution-budget:bench';
try{
 recordExecutionBudgetGrant(store,{budget_id:'bench',mandate_ref:'mandate:bench',principal_ref:'principal:bench',limits:{max_steps:1000000}});
 let n=1;
 const measure=(fn,count)=>{let cpu=0,wall=0;for(let i=0;i<count;i++){const start=performance.now(),u=process.cpuUsage();
  if(!fn())throw Error('verification failed');const d=process.cpuUsage(u);cpu+=(d.user+d.system)/1000;wall+=performance.now()-start;
 }return {cpu_ms:cpu/count,wall_ms:wall/count}};
 for(const size of process.argv.slice(2).map(Number)){
  if(!Number.isSafeInteger(size)||size<n||size>1000000)throw Error('invalid size');
  while(n<size){const k=Math.min(1000,size-n);
   const r=store.appendBatch(Array.from({length:k},(_,i)=>({topic:{id:topic},event_type:'Act',payload:{kind:'synthetic',i:n+i}})),{maxBatchSize:1000});
   if(!r.ok)throw Error(r.error);n+=k;
  }
  console.log(JSON.stringify({events:n,full:measure(()=>store.auditTopicCommitment(topic).ok&&!!store.listTopic(topic).findLast(e=>e.event_type==='ExecutionBudgetGrant'),3),
    head:measure(()=>store.verifyAppendOnlyBudgetHead(topic).ok&&!!store.lastBudgetGrant(topic),100)}));
 }
}finally{store.close()}
