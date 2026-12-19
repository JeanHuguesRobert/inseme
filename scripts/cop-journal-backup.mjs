// COP #179 — consistent, content-addressed SQLite snapshots in private storage.
// Lean Mode: no additional encryption, key lifecycle or recovery service.
import assert from 'node:assert/strict';
import {DatabaseSync,backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
const sha=b=>createHash('sha256').update(b).digest('hex');
const bucket='cop-journal-backups';
const tables=['cop_events','cop_topic_commitments','cop_store_migrations','cop_sealed_budget_topics','cop_budget_balances','cop_budget_reservations'];
const report=x=>console.log(JSON.stringify(x));
function audit(path){
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    const counts=Object.fromEntries(tables.map(t=>[t,db.prepare(`SELECT count(*) n FROM ${t}`).get().n]));
    const heads=db.prepare('SELECT topic,seq,head FROM cop_topic_commitments ORDER BY topic').all();
    let total=0;const digest=createHash('sha256');
    for(const h of heads){let seq=0,hash='';
      for(const row of db.prepare('SELECT event_id,seq,idem,envelope FROM cop_events WHERE topic=? ORDER BY seq').iterate(h.topic)){
        const e=JSON.parse(row.envelope);assert.equal(row.seq,++seq,'sequence_gap');assert.equal(e.topic?.id,h.topic,'topic_binding');assert.equal(e.topic?.seq,seq,'sequence_binding');assert.equal(e.event_id,row.event_id,'event_binding');assert.equal(e.idempotency_key||null,row.idem,'idempotency_binding');hash='sha256:'+sha(hash+row.envelope);
      }
      assert.equal(h.seq,seq,'head_sequence');assert.equal(h.head,hash,'head_digest');total+=seq;digest.update(JSON.stringify([h.topic,h.seq,h.head])+'\n');
    }
    assert.equal(total,counts.cop_events,'missing_commitments');
    return {counts,commitments_sha256:digest.digest('hex')};
  }finally{db.close();}
}
function storage(expectedUrl,env=process.env){
  const url=env.SUPABASE_URL?.replace(/\/$/,'');const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key||url!==expectedUrl)throw Error('explicit_storage_target_required');
  const headers={apikey:key,Authorization:'Bearer '+key};
  async function req(path,opts={}){return fetch(url+'/storage/v1/'+path,{...opts,headers:{...headers,...opts.headers},signal:AbortSignal.timeout(60000)});}
  async function check(r,what){if(!r.ok)throw Error(what+' HTTP '+r.status);return r;}
  async function download(name){return Buffer.from(await (await check(await req('object/authenticated/'+bucket+'/'+name),'download')).arrayBuffer());}
  return {
    async ensure(create=false){
      const list=await (await check(await req('bucket'),'list buckets')).json();let b=list.find(b=>b.id===bucket);
      if(!b&&create){await check(await req('bucket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:bucket,name:bucket,public:false})}),'create private bucket');b=await (await check(await req('bucket/'+bucket),'inspect bucket')).json();}
      assert.ok(b,'backup bucket missing');assert.equal(b.public,false,'bucket must be private');
    },
    async upload(name,bytes){const r=await req('object/'+bucket+'/'+name,{method:'POST',headers:{'Content-Type':'application/gzip','x-upsert':'false'},body:bytes});if(r.ok)return; if(r.status===409||r.status===400){const previous=await download(name);assert.equal(sha(previous),sha(bytes),'existing object differs');return;}await check(r,'immutable upload');},
    download,
    async list(prefix){
      const names=[];for(let offset=0;offset<10000;offset+=100){
        const page=await (await check(await req('object/list/'+bucket,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix,limit:100,offset,sortBy:{column:'name',order:'asc'}})}),'list segments')).json();
        assert.ok(Array.isArray(page));for(const row of page)names.push(row.name);if(page.length<100)return names;
      }throw Error('segment_limit_reached_compact_checkpoint');
    },
  };
}
function objectHash(object){const m=/^[a-z0-9-]+\/([a-f0-9]{64})\.sqlite\.gz$/.exec(object);if(!m)throw Error('invalid_snapshot_reference');return m[1];}
async function snapshot(source,storeId,remote){
  assert.match(storeId,/^[a-z0-9-]+$/);const dir=mkdtempSync(join(tmpdir(),'cop-backup-'));
  try{const path=join(dir,'snapshot.sqlite');const db=new DatabaseSync(source,{readOnly:true});const started_at=new Date().toISOString();try{await backup(db,path);}finally{db.close();}
    const captured_at=new Date().toISOString(),verification=audit(path),bytes=readFileSync(path),compressed=gzipSync(bytes);const object=storeId+'/'+sha(compressed)+'.sqlite.gz';
    await remote.upload(object,compressed);const downloaded=await remote.download(object);assert.equal(sha(downloaded),objectHash(object),'remote_snapshot_digest');
    return {object,store_id:storeId,started_at,captured_at,snapshot_sha256:sha(bytes),snapshot_bytes:bytes.length,stored_bytes:compressed.length,verification};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
async function restore(object,remote){
  const digest=objectHash(object),dir=mkdtempSync(join(tmpdir(),'cop-restore-'));
  try{const compressed=await remote.download(object);assert.equal(sha(compressed),digest,'object_digest');const plain=gunzipSync(compressed),path=join(dir,'restored.sqlite');writeFileSync(path,plain,{mode:0o600,flag:'wx'});
    return {object,snapshot_sha256:sha(plain),snapshot_bytes:plain.length,verification:audit(path),restored:true,activated:false};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
// Incremental recovery transfers existing bytes, never performs COP acts.
// A single authorized producer per store; immutable child names expose forks.
const DELTA='cop.sqlite-delta/v1';
const auxTables=tables.filter(t=>t!=='cop_events');
const q=id=>'"'+id.replaceAll('"','""')+'"';
const same=(a,b)=>assert.equal(JSON.stringify(a),JSON.stringify(b),'state_mismatch');
function describe(db,previous=null){
  const schema=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  same(schema.map(x=>x.name).sort(),[...tables].sort());
  const schema_sha256=sha(JSON.stringify(schema));if(previous)assert.equal(schema_sha256,previous.schema_sha256,'schema_changed_new_snapshot_required');
  const oldHeads=new Map((previous?.heads||[]).map(h=>[h.topic,h]));
  const heads=db.prepare('SELECT topic,seq,head FROM cop_topic_commitments ORDER BY topic').all();
  const rows=[],aux={},aux_hashes={};let count=0;
  for(const h of heads){
    const old=oldHeads.get(h.topic);const from=old?.seq||0;let seq=0,hash='';
    if(from>h.seq)throw Error('remote_ahead_or_local_rollback');
    for(const row of db.prepare('SELECT event_id,topic,seq,idem,envelope FROM cop_events WHERE topic=? ORDER BY seq').iterate(h.topic)){
      const e=JSON.parse(row.envelope);assert.equal(row.seq,++seq,'sequence_gap');assert.equal(e.topic?.id,h.topic,'topic_binding');assert.equal(e.topic?.seq,seq,'sequence_binding');assert.equal(e.event_id,row.event_id,'event_binding');assert.equal(e.idempotency_key||null,row.idem,'idempotency_binding');
      hash='sha256:'+sha(hash+row.envelope);
      if(seq===from)assert.equal(hash,old.head,'remote_prefix_diverged');
      if(previous&&seq>from)rows.push(row);
    }
    assert.equal(h.seq,seq,'head_sequence');assert.equal(h.head,hash,'head_digest');count+=seq;oldHeads.delete(h.topic);
  }
  assert.equal(oldHeads.size,0,'remote_topic_missing_locally');assert.equal(count,db.prepare('SELECT count(*) n FROM cop_events').get().n,'missing_commitments');
  for(const t of auxTables){const pk=db.prepare('PRAGMA table_info('+q(t)+')').all().filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>q(c.name));assert.ok(pk.length);const values=db.prepare('SELECT * FROM '+q(t)+' ORDER BY '+pk.join(',')).all();const digest=sha(JSON.stringify(values));aux_hashes[t]=digest;if(previous&&previous.aux_hashes[t]!==digest)aux[t]=values;}
  return {state:{schema_sha256,heads,events:count,aux_hashes},rows,aux};
}
function readState(path,previous=null){const db=new DatabaseSync(path,{readOnly:true});try{db.exec('BEGIN');return describe(db,previous);}finally{db.close();}}
function segmentPrefix(base){const digest=objectHash(base);return base.split('/')[0]+'/deltas/'+digest+'/';}
function segmentPath(base,parent,digest){return segmentPrefix(base)+parent+'-'+digest+'.json.gz';}
async function chain(base,remote){
  const prefix=segmentPrefix(base),files=await remote.list(prefix),byParent=new Map();
  for(const name of files){const m=/^([a-f0-9]{64})-([a-f0-9]{64})\.json\.gz$/.exec(name);assert.ok(m,'unexpected_segment_name');const [,parent,digest]=m;if(byParent.has(parent))throw Error('replication_fork');byParent.set(parent,{parent,digest,object:prefix+name});}
  const ordered=[];let cursor=objectHash(base);while(byParent.has(cursor)){const next=byParent.get(cursor);ordered.push(next);byParent.delete(cursor);cursor=next.digest;}
  assert.equal(byParent.size,0,'replication_gap_or_unreachable_segment');return ordered;
}
async function loadSegment(base,entry,remote){const bytes=await remote.download(entry.object);assert.equal(sha(bytes),entry.digest,'segment_digest');const d=JSON.parse(gunzipSync(bytes));assert.equal(d.schema,DELTA);assert.equal(d.base,base);assert.equal(d.parent,entry.parent);assert.ok(Array.isArray(d.rows)&&d.aux&&d.state);return d;}
async function baseFile(base,remote,dir){const bytes=await remote.download(base);assert.equal(sha(bytes),objectHash(base),'base_digest');const path=join(dir,'base.sqlite');writeFileSync(path,gunzipSync(bytes),{mode:0o600,flag:'wx'});audit(path);return path;}
async function forward(source,base,remote){
  const dir=mkdtempSync(join(tmpdir(),'cop-forward-'));try{
    const links=await chain(base,remote),last=links.at(-1),parent=last?.digest||objectHash(base);
    const previous=last?(await loadSegment(base,last,remote)).state:readState(await baseFile(base,remote,dir)).state;
    const {state,rows,aux}=readState(source,previous);
    // Publish an initial checkpoint even if no new rows, to avoid fetching the
    // full base snapshot for each subsequent no-op. No timestamp in the bytes.
    if(last&&rows.length===0&&Object.keys(aux).length===0){same(state,previous);return {base,head:parent,events:state.events,forwarded:0,stored_bytes:0,status:'up_to_date'};}
    const bytes=gzipSync(Buffer.from(JSON.stringify({schema:DELTA,base,parent,state,rows,aux}))),digest=sha(bytes),object=segmentPath(base,parent,digest);
    await remote.upload(object,bytes);assert.equal(sha(await remote.download(object)),digest,'segment_ack_digest');
    const observed=await chain(base,remote);assert.equal(observed.at(-1)?.digest,digest,'concurrent_forward_detected');
    return {base,head:digest,object,events:state.events,forwarded:rows.length,stored_bytes:bytes.length,status:'acknowledged'};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
async function restoreChain(base,remote,expectedHead=null){
  const dir=mkdtempSync(join(tmpdir(),'cop-restore-chain-'));try{
    const path=await baseFile(base,remote,dir),links=await chain(base,remote),head=links.at(-1)?.digest||objectHash(base);
    if(expectedHead!==null)assert.equal(head,expectedHead,'expected_remote_head_missing_or_changed');
    const db=new DatabaseSync(path);try{
      const insert=db.prepare('INSERT INTO cop_events(event_id,topic,seq,idem,envelope) VALUES (?,?,?,?,?)');
      const readHead=db.prepare('SELECT seq,head FROM cop_topic_commitments WHERE topic=?');
      const advanceHead=db.prepare('INSERT INTO cop_topic_commitments(topic,seq,head,recorded_at) VALUES (?,?,?,?) ON CONFLICT(topic) DO UPDATE SET seq=excluded.seq,head=excluded.head,recorded_at=excluded.recorded_at');
      for(const entry of links){const d=await loadSegment(base,entry,remote);const previous=describe(db).state;db.exec('BEGIN IMMEDIATE');try{
        assert.equal(d.state.schema_sha256,previous.schema_sha256,'schema_changed_new_snapshot_required');
        // Preserve the append-only triggers even during restoration. Advance
        // each head with the exact serialized event, never replace the table.
        for(const row of d.rows){
          const before=readHead.get(row.topic),event=JSON.parse(row.envelope);
          assert.equal(row.seq,(before?.seq||0)+1,'restore_sequence_conflict');
          insert.run(row.event_id,row.topic,row.seq,row.idem,row.envelope);
          advanceHead.run(row.topic,row.seq,'sha256:'+sha((before?.head||'')+row.envelope),event.time?.recorded_at||event.time?.occurred_at||'');
        }
        for(const [t,values] of Object.entries(d.aux)){assert.ok(auxTables.includes(t),'unexpected_aux_table');if(t==='cop_topic_commitments')continue;const cols=db.prepare('PRAGMA table_info('+q(t)+')').all().map(c=>c.name);db.exec('DELETE FROM '+q(t));const put=db.prepare('INSERT INTO '+q(t)+'('+cols.map(q).join(',')+') VALUES('+cols.map(()=>'?').join(',')+')');for(const row of values)put.run(...cols.map(c=>row[c]));}
        const reconstructed=describe(db,previous);same(reconstructed.state,d.state);same(reconstructed.rows,d.rows);same(reconstructed.aux,d.aux);db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}}
    }finally{db.close();}
    return {base,head,segments:links.length,verification:audit(path),state_sha256:sha(JSON.stringify(readState(path).state)),restored:true,activated:false};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
async function selfTest(){
  const {createSqliteCopEventStore}=await import('../packages/cop-core/src/sqlite-cop-event-store.js');
  const {recordExecutionBudgetGrant}=await import('../packages/cop-core/src/execution-budget.js');
  const dir=mkdtempSync(join(tmpdir(),'cop-backup-fixture-'));let store;
  try {
    const path=join(dir,'fixture.sqlite');store=createSqliteCopEventStore(path);
    assert.ok(recordExecutionBudgetGrant(store,{budget_id:'fixture',mandate_ref:'mandate:fixture@v1',principal_ref:'person:fixture',limits:{max_steps:10}}).ok);
    for(let i=0;i<4;i++)assert.ok(store.append({event_type:'FixtureObserved',topic_id:'fixture:work',idempotency_key:'fixture-'+i,epistemic_status:'observed',visibility:'restricted',payload:{kind:'FixtureObserved',n:i}}).ok);
    const objects=new Map();const remote={async upload(name,bytes){if(objects.has(name))assert.deepEqual(objects.get(name),bytes);else objects.set(name,Buffer.from(bytes));},async download(name){assert.ok(objects.has(name));return Buffer.from(objects.get(name));}};
    const saved=await snapshot(path,'fixture',remote);assert.equal(saved.verification.counts.cop_events,5);
    assert.ok(store.append({event_type:'FixtureObserved',topic_id:'fixture:work',idempotency_key:'fixture-later',epistemic_status:'observed',visibility:'restricted',payload:{kind:'FixtureObserved',n:5}}).ok);
    const restored=await restore(saved.object,remote);assert.equal(restored.snapshot_sha256,saved.snapshot_sha256);assert.deepEqual(restored.verification,saved.verification);assert.equal(restored.activated,false);report({test:'consistent SQLite WAL snapshot with live writer and exact restore',pass:true});
    const original=objects.get(saved.object);const corrupted=Buffer.from(original);corrupted[corrupted.length-1]^=1;objects.set(saved.object,corrupted);await assert.rejects(restore(saved.object,remote),/object_digest/);objects.set(saved.object,original);report({test:'corrupted remote object refused',pass:true});
    const second=await snapshot(path,'fixture',remote);assert.equal(second.verification.counts.cop_events,6);assert.notEqual(second.object,saved.object);assert.equal(objects.size,2);report({test:'later snapshot has distinct immutable reference and retains first',pass:true});
    store.close();store=null;const corrupt=new DatabaseSync(path);try{corrupt.prepare("UPDATE cop_topic_commitments SET head='wrong' WHERE topic=?").run('fixture:work');}finally{corrupt.close();}await assert.rejects(snapshot(path,'fixture',remote),/head_digest/);assert.equal(objects.size,2);report({test:'corrupt source commitment refused before upload',pass:true});
  }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
}
async function forwardTest(){
  const {createSqliteCopEventStore}=await import('../packages/cop-core/src/sqlite-cop-event-store.js');
  const {recordExecutionBudgetGrant,createEventSourcedExecutionBudgetLedger}=await import('../packages/cop-core/src/execution-budget.js');
  const dir=mkdtempSync(join(tmpdir(),'cop-forward-fixture-'));let store;
  try{
    const path=join(dir,'fixture.sqlite');store=createSqliteCopEventStore(path,{guardBudgetHistory:true});
    assert.ok(recordExecutionBudgetGrant(store,{budget_id:'fixture',mandate_ref:'mandate:fixture@v1',principal_ref:'person:fixture',limits:{max_steps:10}}).ok);
    const append=i=>assert.ok(store.append({event_type:'FixtureObserved',topic_id:'fixture:work',idempotency_key:'fixture-'+i,epistemic_status:'observed',visibility:'restricted',payload:{kind:'FixtureObserved',n:i}}).ok);
    append(1);const objects=new Map();let offline=false,lostAck=false;
    const remote={async upload(name,bytes){if(offline)throw Error('offline');if(objects.has(name))same([...objects.get(name)],[...bytes]);else objects.set(name,Buffer.from(bytes));if(lostAck){lostAck=false;throw Error('lost_ack');}},async download(name){if(offline)throw Error('offline');assert.ok(objects.has(name),'missing_object');return Buffer.from(objects.get(name));},async list(prefix){if(offline)throw Error('offline');return [...objects.keys()].filter(k=>k.startsWith(prefix)).map(k=>k.slice(prefix.length));}};
    const base=await snapshot(path,'fixture',remote);const initial=await forward(path,base.object,remote);assert.equal(initial.forwarded,0);assert.equal((await forward(path,base.object,remote)).status,'up_to_date');
    report({test:'initial checkpoint, stable remote prefix and no new upload on no-op',pass:true});
    offline=true;append(2);append(3);await assert.rejects(forward(path,base.object,remote),/offline/);append(4);offline=false;
    lostAck=true;await assert.rejects(forward(path,base.object,remote),/lost_ack/);const count=objects.size;const recovered=await forward(path,base.object,remote);assert.equal(recovered.status,'up_to_date');assert.equal(objects.size,count);assert.equal(recovered.events,5);
    report({test:'offline writes preserved; lost ACK reconciled without duplicate upload',pass:true});
    // Deliberately change a derived accounting projection as well as a stream.
    const ledger=createEventSourcedExecutionBudgetLedger({store,budget_id:'fixture',limits:{max_steps:10},require_authority_grant:true});const snap=ledger.snapshot();assert.equal(snap.available.max_steps,10);
    const reserved=ledger.reserve({idempotency_key:'fixture-budget-reservation',expected_version:snap.version,demand:{max_steps:4}});assert.ok(reserved.ok);assert.equal(ledger.snapshot().available.max_steps,6);
    const reserved2=ledger.reserve({idempotency_key:'fixture-budget-reservation-2',expected_version:ledger.snapshot().version,demand:{max_steps:2}});assert.ok(reserved2.ok);assert.equal(ledger.snapshot().available.max_steps,4);
    append(5);const next=await forward(path,base.object,remote);assert.equal(next.forwarded,3);const expected=readState(path).state;
    const restored=await restoreChain(base.object,remote,next.head);assert.equal(restored.state_sha256,sha(JSON.stringify(expected)));assert.equal(restored.verification.counts.cop_events,8);assert.equal(restored.activated,false);
    report({test:'exact envelopes, accounting state and consecutive budget events restored with append-only guards active',pass:true});
    const old=join(dir,'old.sqlite');writeFileSync(old,gunzipSync(objects.get(base.object)),{mode:0o600});await assert.rejects(forward(old,base.object,remote),/remote_ahead_or_local_rollback|remote_topic_missing_locally/);
    report({test:'older local snapshot cannot replace acknowledged history',pass:true});
    const key=next.object,bytes=objects.get(key);objects.delete(key);await assert.rejects(restoreChain(base.object,remote,next.head),/expected_remote_head_missing_or_changed/);objects.set(key,bytes);
    const bad=Buffer.from(bytes);bad[bad.length-1]^=1;objects.set(key,bad);await assert.rejects(restoreChain(base.object,remote,next.head),/segment_digest/);objects.set(key,bytes);
    const entries=await chain(base.object,remote);const fake=segmentPath(base.object,entries.at(-1).parent,'0'.repeat(64));objects.set(fake,Buffer.from('fixture fork'));await assert.rejects(forward(path,base.object,remote),/replication_fork/);objects.delete(fake);
    report({test:'missing acknowledged tail, damaged segment and fork rejected',pass:true});
    store.close();store=null;
  }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
}
async function forwardPairs(expectedUrl,args,env=process.env){
  const remote=storage(expectedUrl,env);await remote.ensure();assert.ok(args.length);const results=[];
  for(const pair of args){const split=pair.indexOf('=');assert.ok(split>0);results.push(await forward(pair.slice(split+1),pair.slice(0,split),remote));}
  return results;
}
// ONA's existing script-job runner imports this without executing the CLI.
export async function runScheduledHeartbeat({env=process.env,args=[]}={}){
  const [expectedUrl,...pairs]=args;
  try{const results=await forwardPairs(expectedUrl,pairs,env);return {ok:true,exitCode:0,results};}
  catch(error){return {ok:false,exitCode:1,error:safeError(error)};}
}
function safeError(e){return typeof e.message==='string'&&/^[a-zA-Z0-9_ :.-]{1,140}$/.test(e.message)?e.message:'details withheld';}
async function main(){
  const [mode,expectedUrl,...args]=process.argv.slice(2);
  try{
    if(mode==='self-test'){await selfTest();await forwardTest();}
    else if(mode==='backup'){
      const remote=storage(expectedUrl);await remote.ensure(true);assert.ok(args.length);for(const pair of args){const split=pair.indexOf('=');assert.ok(split>0);report(await snapshot(pair.slice(split+1),pair.slice(0,split),remote));}
    }else if(mode==='forward'){
      for(const result of await forwardPairs(expectedUrl,args))report(result);
    }else if(mode==='restore-chain-test'){
      const remote=storage(expectedUrl);await remote.ensure();assert.ok(args.length);for(const pair of args){const split=pair.indexOf('=');report(await restoreChain(split<0?pair:pair.slice(0,split),remote,split<0?null:pair.slice(split+1)));}
    }else if(mode==='restore-test'){
      const remote=storage(expectedUrl);await remote.ensure();assert.ok(args.length);for(const object of args)report(await restore(object,remote));
    }else throw Error('usage: self-test | backup EXPECTED_URL STORE=SQLITE... | restore-test EXPECTED_URL OBJECT... | forward EXPECTED_URL BASE=SQLITE... | restore-chain-test EXPECTED_URL BASE[=HEAD]...');
  }catch(e){console.error('COP backup failed:',e.code||e.name,safeError(e));process.exitCode=1;}
}
if(process.argv[1]==='-'||(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href))await main();
