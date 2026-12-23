#!/usr/bin/env node
// Owner-operated enrollment. Not a generic credential reader or agent tool.
// No secret in argv, stdout, temporary files, or a caller-selected destination.
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createJhnVaultSecretLease} from './lib/vault-secret-lease.js';
import {JHN_VAULT_INSTANCE_ID} from './lib/vault-catalog.js';

// Preserve the operator's GitHub CLI identity before dotenv loads Vault bootstrap.
const githubEnv=Object.fromEntries([
 'PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TERM','GH_TOKEN','GITHUB_TOKEN',
 'GH_CONFIG_DIR','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME',
 'HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy',
 'SSL_CERT_FILE','SSL_CERT_DIR',
].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
githubEnv.GH_PROMPT_DISABLED='1';
const endpoint='https://jhn.baronsmariani.org/api/webhooks/github';
const source='JeanHuguesRobert/inseme';
const targets=Object.freeze({
 'JeanHuguesRobert/cogentia':['push'],
 'JeanHuguesRobert/operium':['push','workflow_run'],
 'JeanHuguesRobert/barons-Mariani':['push'],
});
const fail=code=>Object.assign(new Error('enrollment refused'),{code});
const exactEvents=(actual,expected)=>Array.isArray(actual)&&
 actual.length===expected.length&&expected.every(e=>actual.includes(e));
function validHook(h,events){
 return Number.isSafeInteger(h?.id)&&h.active===true&&h.config?.url===endpoint&&
 h.config?.content_type==='json'&&String(h.config?.insecure_ssl)==='0'&&exactEvents(h.events,events);
}
export async function planEnrollment({list,readAllowlist}){
 const row=await readAllowlist();
 if(!row||row.instance_id!==JHN_VAULT_INSTANCE_ID||row.key!=='github_repo_allowlist'||
 row.is_secret!==false||row.is_public!==false||!Array.isArray(row.value_json)||
 ![source,...Object.keys(targets)].every(repo=>row.value_json.includes(repo)))throw fail('allowlist_not_enrolled');
 const baseline=(await list(source)).filter(h=>h.config?.url===endpoint);
 if(baseline.length!==1||baseline[0].id!==686776940||
 !validHook(baseline[0],['issues','issue_comment','pull_request','push','workflow_run']))
  throw fail('existing_inseme_hook_changed');
 const plan=[];
 for(const [repo,events] of Object.entries(targets)){
  const hooks=(await list(repo)).filter(h=>h.config?.url===endpoint);
  if(hooks.length>1||hooks.length===1&&!validHook(hooks[0],events))throw fail('existing_hook_conflict');
  plan.push({repo,events:[...events],state:hooks.length?'present':'create',hook_id:hooks[0]?.id??null});
 }
 return plan;
}
export async function enroll({list,readAllowlist,lease,create,apply=false}){
 const plan=await planEnrollment({list,readAllowlist});
 if(!apply)return {ok:true,mode:'dry_run',hooks:plan};
 const results=[];
 for(const entry of plan){
  if(entry.state==='present'){results.push(entry);continue;}
  // Recheck authoritative state immediately before each external creation.
  const current=(await planEnrollment({list,readAllowlist})).find(x=>x.repo===entry.repo);
  if(current.state==='present'){results.push(current);continue;}
  try{
   await lease.withSecret('jhn-vault:github_webhook_secret',secret=>create(entry.repo,{
    name:'web',active:true,events:entry.events,
    config:{url:endpoint,content_type:'json',insecure_ssl:'0',secret},
   }));
  }catch{
   // A lost response is not a license to send the same creation again.
   // Observe the provider first, including on an ambiguous failure.
  }
  const confirmed=(await planEnrollment({list,readAllowlist})).find(x=>x.repo===entry.repo);
  if(confirmed.state!=='present')throw fail('hook_creation_unconfirmed');
  results.push({...confirmed,state:'created'});
 }
 return {ok:true,mode:'apply',hooks:results,delivery_verified:false};
}
function github(args,input){
 const r=spawnSync('gh',['api','--hostname','github.com',...args],{
  env:githubEnv,input:input===undefined?undefined:JSON.stringify(input),
  encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024,
 });
 if(r.status!==0)throw fail('github_api_failed');
 return r.stdout;
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length>1||args.length===1&&args[0]!=='--apply')throw fail('usage_dry_run_or_apply');
 const {createSupabaseClient}=await import('./lib/config.js');
 if(process.env.SUPABASE_URL!=='https://ndiysuhzmztatpxbkezn.supabase.co')
  throw fail('unexpected_supabase_project');
 const client=createSupabaseClient();
 const readAllowlist=async()=>{
  const {data,error}=await client.from('instance_config')
   .select('instance_id,key,value_json,is_secret,is_public')
   .eq('instance_id',JHN_VAULT_INSTANCE_ID).eq('key','github_repo_allowlist').single();
  if(error)throw fail('allowlist_unavailable');return data;
 };
 // Project only hook metadata, not request payloads or credentials.
 const list=async repo=>github(['--paginate','repos/'+repo+'/hooks?per_page=100',
   '--jq','.[] | {id,active,events,config:{url:.config.url,content_type:.config.content_type,insecure_ssl:.config.insecure_ssl}}'])
   .split('\n').filter(Boolean).map(line=>JSON.parse(line));
 const create=async(repo,body)=>{github(['--method','POST','repos/'+repo+'/hooks','--input','-','--jq','.id'],body);};
 const result=await enroll({list,readAllowlist,lease:createJhnVaultSecretLease({client}),create,apply:args.includes('--apply')});
 console.log(JSON.stringify(result));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{await main();}catch(e){
  console.error(JSON.stringify({ok:false,error:e?.code&&/^[a-z_]+$/.test(e.code)?e.code:'enrollment_failed'}));
  process.exitCode=1;
 }
}
