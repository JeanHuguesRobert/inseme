import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteCopEventStore as open} from '../src/sqlite-cop-event-store.js';
import {createEventSourcedExecutionBudgetLedger as ledger,recordExecutionBudgetGrant as grant} from '../src/execution-budget.js';
import {nativeBudgetDimension,encodeNativeBudgetQuantity} from '../src/native-budget-dimension.js';
const start=Date.parse('2026-11-28T00:00:00Z'),end=start+86400000;
const d=nativeBudgetDimension({scope:'fixture-account',resource:'neurons',unit:'neuron',scale:4,start,end});
const n=(coefficient,scale=4)=>encodeNativeBudgetQuantity(d,{coefficient,scale,unit:'neuron'});
test('exact quantity, no conversion of units, no implicit rounding or overflow',()=>{
 assert.equal(n('28543'),28543);
 assert.equal(n('150',0),1500000);
 assert.throws(()=>n('1',5),/not_exact/);
 assert.throws(()=>n('9999999999999999999999'),/safe_integer/);
 assert.throws(()=>encodeNativeBudgetQuantity(d,{coefficient:'1',scale:0,unit:'USD'}),/invalid/);
});
test('same shared pool, independent connections, exact debit, unknown usage retained after restart, settle after window',()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-budget-')),file=join(dir,'journal.sqlite');let a,b,clock=start+1;
 const l=s=>ledger({store:s,budget_id:'fixture',require_authority_grant:true,now:()=>clock});
 try{a=open(file);b=open(file);
 assert.equal(l(a).reserve({idempotency_key:'unauth',expected_version:0,demand:{[d]:1}}).error,'budget_not_authorized');
 grant(a,{budget_id:'fixture',mandate_ref:'mandate:fixture',principal_ref:'principal:fixture',limits:{[d]:n('150',0)}});
 const x=l(a),y=l(b),version=x.snapshot().version;
 const reserve=(z,key,amount,v=z.snapshot().version)=>z.reserve({idempotency_key:key,expected_version:v,demand:{[d]:n(amount,0)}});
 const r=reserve(x,'embedding','100',version);assert.equal(r.ok,true);
 assert.equal(reserve(y,'inference','100',version).error,'budget_version_conflict');
 assert.equal(reserve(y,'inference','100').error,'budget_exhausted');
 const t=reserve(y,'inference','50');assert.equal(t.ok,true);
 assert.equal(reserve(x,'embedding','99').error,'native_reservation_retry_mismatch');
 assert.equal(x.markUsageUnknown({reservation_id:r.reservation.reservation_id,expected_version:x.snapshot().version,evidence_ref:'fixture:timeout'}).ok,true);
 a.close();a=null;b.close();b=null;
 const disposable=new DatabaseSync(file);disposable.exec("DELETE FROM cop_budget_balances; DELETE FROM cop_budget_reservations");disposable.close();
 a=open(file);const z=l(a);
 assert.equal(z.snapshot().reserved[d],n('150',0));
 assert.equal(z.release({reservation_id:r.reservation.reservation_id,expected_version:z.snapshot().version}).error,'native_usage_requires_reconciliation');
 clock=end;
 assert.equal(reserve(z,'late','1').error,'native_budget_window_closed');
 assert.equal(z.settle({reservation_id:r.reservation.reservation_id,expected_version:z.snapshot().version,usage:{[d]:n('28543')}}).error,'native_reconciliation_evidence_required');
 const settled=z.settle({reservation_id:r.reservation.reservation_id,expected_version:z.snapshot().version,usage:{[d]:n('28543')},evidence:{evidence_ref:'fixture:provider-receipt'}});
 assert.equal(settled.ok,true);assert.equal(z.snapshot().settled[d],28543);
 assert.equal(z.settle({reservation_id:r.reservation.reservation_id,expected_version:z.snapshot().version,usage:{[d]:1}}).error,'native_settlement_retry_mismatch');
 assert.equal(z.release({reservation_id:t.reservation.reservation_id,expected_version:z.snapshot().version}).ok,true);
 assert.equal(z.snapshot().available[d],1500000-28543);
 assert.equal(a.auditCommitments().ok,true);
 }finally{a?.close();b?.close();rmSync(dir,{recursive:true,force:true});}
});

test('independent processes contend for the same native budget, one wins',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'native-budget-race-')),file=join(dir,'journal.sqlite');
 let a;
 try{
  a=open(file);grant(a,{budget_id:'race',mandate_ref:'mandate:fixture',principal_ref:'principal:fixture',limits:{[d]:n('100',0)}});a.close();a=null;
  const code=[
   "import {createSqliteCopEventStore as open} from './packages/cop-core/src/sqlite-cop-event-store.js';",
   "import {createEventSourcedExecutionBudgetLedger as ledger} from './packages/cop-core/src/execution-budget.js';",
   "const [file,d,key,start]=process.argv.slice(1);const s=open(file);const l=ledger({store:s,budget_id:'race',require_authority_grant:true,now:()=>Number(start)+1});",
   "let r=l.reserve({idempotency_key:key,expected_version:l.snapshot().version,demand:{[d]:700000}});if(r.error==='budget_version_conflict')r=l.reserve({idempotency_key:key,expected_version:l.snapshot().version,demand:{[d]:700000}});console.log(JSON.stringify({ok:r.ok,error:r.error}));s.close();"
  ].join('');
  const run=key=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['--input-type=module','-e',code,file,d,key,String(start)],{cwd:fileURLToPath(new URL('../../../',import.meta.url))});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('close',status=>status===0?resolve(JSON.parse(out)):reject(Error(err)));});
  const results=await Promise.all([run('one'),run('two')]);assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.filter(r=>r.error==='budget_exhausted').length,1);
  a=open(file);const l=ledger({store:a,budget_id:'race',require_authority_grant:true,now:()=>start+1});assert.equal(l.snapshot().reserved[d],700000);
 }finally{a?.close();rmSync(dir,{recursive:true,force:true});}
});
