/** Synthetic admission benchmark; no production journal access. */
import {performance} from 'node:perf_hooks';
import {createSqliteCopEventStore} from '../src/sqlite-cop-event-store.js';
import {recordMandateDeclaration,evaluateMandate} from '../src/governed-act.js';
const sizes=process.argv.slice(2).map(Number);
const store=createSqliteCopEventStore(':memory:');
const ref='mandate:benchmark';
try{
 recordMandateDeclaration(store,{mandate_id:ref,principal_ref:'principal:bench',logical_agent_ref:'agent:bench',scope:{allowed_actions:['corpus.read']}});
 const query={mandate_ref:ref,version_pin:'v1',capability:'corpus.read'};
 let populated=0;
 const legacy={replay:()=>store.replay()};
 function measure(adapter,n){
  const times=[];let cpu=0;
  for(let i=0;i<n;i++){
   const t=performance.now(),u=process.cpuUsage();
   if(!evaluateMandate(adapter,query).granted)throw Error('fixture denied');
   times.push(performance.now()-t);
   const elapsed=process.cpuUsage(u);cpu+=(elapsed.user+elapsed.system)/1000;
  }
  times.sort((a,b)=>a-b);
  return {runs:n,cpu_mean_ms:+(cpu/n).toFixed(3),wall_p95_ms:+times[Math.ceil(n*.95)-1].toFixed(3)};
 }
 for(const size of sizes.length?sizes:[1000,10000,100000]){
  if(!Number.isSafeInteger(size)||size<populated||size>1000000)throw Error('invalid size');
  while(populated<size){
   const count=Math.min(1000,size-populated);
   const batch=Array.from({length:count},(_,i)=>({event_type:'Act',topic:{id:'unrelated:'+((populated+i)%100)},mandate_ref:ref,payload:{kind:'unrelated',i:populated+i}}));
   const result=store.appendBatch(batch,{maxBatchSize:1000});
   if(!result.ok)throw Error(result.error);
   populated+=count;
  }
  console.log(JSON.stringify({unrelated_events:size,indexed:measure(store,100),full_replay:measure(legacy,3)}));
 }
}finally{store.close()}
