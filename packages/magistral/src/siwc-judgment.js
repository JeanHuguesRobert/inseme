/** Personal Sign in with ChatGPT: text Judgment, not a coding agent or an
 * authority issuer. The host supplies the connected DevKit client. */
import {createCapabilityCatalog} from './capabilities.js';
import {attachProviderExecution,createExecutionReceipt} from './execution.js';
export const SIWC_PROVIDER='provider:openai-siwc';
const slug=x=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,120}$/.test(x);
const code=e=>typeof e?.code==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(e.code)?e.code:'siwc_provider_unconfirmed';
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
export async function observeSiwcJudgmentOffers({client,qualifiedModels,host_ref='host:fracta2',signal}={}){
 if(!Array.isArray(qualifiedModels)||qualifiedModels.some(m=>!slug(m)))throw TypeError('qualified_models_required');
 const session=await client.getSession();
 if(session.status!=='connected'||session.sharing!==true||session.error)return {ok:false,code:'siwc_connection_unavailable',offers:[]};
 const models=await client.listModels({signal});
 const available=[...new Set(models.map(m=>m.slug).filter(slug))];
 const offers=available.map(model=>({id:'offer:openai-siwc:'+model,runtime_id:'runtime:openai-siwc:'+host_ref,
  host_ref,handler_instance_ref:'handler:openai-siwc:'+host_ref,provider_ref:SIWC_PROVIDER,
  intelligence_ref:'model:'+model,capabilities:['judgment','semantic_judgment'],execution_surface:'http',
  delivery_mode:'automatic',result_timing:'synchronous',context_inheritance:'none',
  enabled:qualifiedModels.includes(model),dependencies:['personal-chatgpt-subscription','siwc-local'],
  recovery:'durable-cop-dispatch'}));
 return {ok:true,models:available,offers:createCapabilityCatalog({offers}).list()};
}
export function siwcResourceAssessments(terminal){
 const n=count(terminal?.usage?.total_tokens);
 const evidence_ref=slug(terminal?.responseId)?'openai:response:'+terminal.responseId:null;
 return [n===null?{status:'not_estimated',resource_type:'compute/llm_tokens',reason:'provider_usage_unavailable',method:'provider_reported_usage'}:
  {status:'measured',resource_type:'compute/llm_tokens',quantity:{coefficient:String(n),scale:0,unit:'tokens'},method:'provider_reported_usage',evidence_ref},
  {status:'not_estimated',resource_type:'compute/chatgpt_subscription_allowance',reason:'provider_does_not_report_native_allowance_debit',method:'provider_reported_usage'}];
}
export async function runSiwcJudgment({client,binding,request,signal}={}){
 const model=binding?.intelligence_ref?.slice(6);
 if(binding?.schema!=='magistral.execution-binding/v1'||binding.provider_ref!==SIWC_PROVIDER||!binding.intelligence_ref?.startsWith('model:')||!slug(model)||
  typeof request?.input!=='string'||!request.input.trim()||(request.instructions!==undefined&&typeof request.instructions!=='string')||
  Object.keys(request).some(k=>!['input','instructions'].includes(k)))throw TypeError('siwc_text_judgment_required');
 let terminal=null;
 try{
  const result=await client.streamResponse({model,input:request.input,...(request.instructions===undefined?{}:{instructions:request.instructions}),signal,onCompleted:o=>{terminal=o}});
  if(terminal?.status!=='completed'||terminal.model!==model||typeof result?.text!=='string')return {ok:false,code:'siwc_terminal_unconfirmed',terminal,resource_assessments:siwcResourceAssessments(terminal)};
  const actualBinding=terminal.responseId?attachProviderExecution(binding,terminal.responseId):binding;
  return {ok:true,choice:{message:{role:'assistant',content:result.text},finish_reason:'stop'},terminal,
   resource_assessments:siwcResourceAssessments(terminal),execution_receipt:createExecutionReceipt({binding:actualBinding,status:'completed'})};
 }catch(e){return {ok:false,code:code(e),terminal,resource_assessments:siwcResourceAssessments(terminal)};}
}
