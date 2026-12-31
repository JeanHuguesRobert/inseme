// DevKit patch base 0a36fefeb913055c8c7a1a29b63d82b96b2e841a; apply with git apply --unidiff-zero, then build @siwc/local.
// One admitted experimental Judgment, no coding harness or tool loop.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { vaultEncryption } from './catalog-probe.mjs';
import { createSupabaseClient } from '../../../../apps/platform/scripts/lib/config.js';
import { createJhnVaultSecretLease } from '../../../../apps/platform/scripts/lib/vault-secret-lease.js';
import { packetRelateJudgmentRequest } from '../../../../../cogentia/scripts/lib/packet-relate-judgment.js';
const model='gpt-5.6-luna';
const input='j\u2019aimerai qu\u2019on creuse la piste Pi qui semble particulièrement compatible avec notre Lean Mode';
const sha=s=>createHash('sha256').update(s).digest('hex');
const code=e=>typeof e?.code==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(e.code)?e.code:'probe_failed';
const [sdkDir,stateDir]=process.argv.slice(2);
if(!sdkDir||!stateDir)throw Error('missing_arguments');
process.umask(0o077);
const report=JSON.parse(await readFile(new URL('./packet-relation-fixture.json',import.meta.url),'utf8'));
const request=packetRelateJudgmentRequest(report,{input,source:'inline'});
const prompt=JSON.stringify({question:request.question,context:request.context,expected_response:request.expected_response});
if(prompt.length>12000)throw Error('fixture_too_large');
const encryption=await vaultEncryption(createJhnVaultSecretLease({client:createSupabaseClient()}));
const {createChatGPT}=await import(pathToFileURL(resolve(sdkDir,'packages/local/dist/index.js')).href);
const client=createChatGPT({appName:'Cogentia',appId:'cogentia-siwc',redirectPort:1455,storageDir:join(stateDir,'connection'),credentialEncryption:encryption,sendHostId:true});
const session=await client.getSession();
if(session.status!=='connected'||session.sharing!==true||session.error)throw Error('session_unavailable');
const models=await client.listModels({signal:AbortSignal.timeout(30000)});
if(!models.some(m=>m.slug===model))throw Error('model_unavailable');
const dir=join(stateDir,'judgment-211-first');
await mkdir(dir,{mode:0o700,recursive:true});
const attempt={protocol:'siwc.judgment_probe.v1',attempt:'first-packet-relation',model,prompt_sha256:sha(prompt),request_dedupe_key:request.dedupe_key,started_at:new Date().toISOString(),status:'dispatch_pending'};
await writeFile(join(dir,'attempt.json'),JSON.stringify(attempt,null,2)+'\n',{mode:0o600,flag:'wx'});
// No automatic retry: an existing marker is a previous attempt, not permission to replay.
let terminal=null;let result;
const start=performance.now();
try{
 const answer=await client.streamResponse({model,input:prompt,instructions:'Return only one JSON object conforming to expected_response. Assess each provided reference. Do not add candidate references or perform actions.',signal:AbortSignal.timeout(90000),onCompleted:o=>{terminal=o}});
 let structured=null;try{structured=JSON.parse(answer.text)}catch{}
 const refs=report.candidates.map(c=>c.reference);
 const valid=!!structured&&['attach','no_attachment','needs_evidence'].includes(structured.decision)&&typeof structured.reason==='string'&&Array.isArray(structured.relations)&&structured.relations.length===refs.length&&new Set(structured.relations.map(r=>r.reference)).size===refs.length&&structured.relations.every(r=>refs.includes(r.reference)&&request.expected_response.relation_types.includes(r.relation)&&typeof r.reason==='string'&&Array.isArray(r.evidence_refs));
 result={...attempt,status:terminal?.status==='completed'?'completed':'terminal_unknown',elapsed_ms:Math.round(performance.now()-start),terminal,structured_valid:valid,answer:answer.text,answer_sha256:sha(answer.text),judgment:valid?structured:null};
}catch(e){result={...attempt,status:'failed_or_uncertain',elapsed_ms:Math.round(performance.now()-start),code:code(e),http_status:Number.isInteger(e?.status)?e.status:null,terminal};}
const tmp=join(dir,'receipt-'+randomBytes(8).toString('hex')+'.tmp');
await writeFile(tmp,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});await rename(tmp,join(dir,'receipt.json'));
console.log(JSON.stringify({status:result.status,model,elapsed_ms:result.elapsed_ms,usage:result.terminal?.usage??null,terminal_model:result.terminal?.model??null,structured_valid:result.structured_valid??false,judgment:result.judgment??null,code:result.code??null,http_status:result.http_status??null,prompt_sha256:result.prompt_sha256,answer_sha256:result.answer_sha256??null},null,2));
if(result.status!=='completed'||!result.structured_valid)process.exitCode=1;
