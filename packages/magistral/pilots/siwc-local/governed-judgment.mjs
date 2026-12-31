/** Trusted host composition: bind an observed Magistral offer to the existing
 * COP durable dispatch and Step ledger. No new reservation or retry protocol. */
import {createCapabilityCatalog} from '../../src/capabilities.js';
import {bindCapabilityOffer} from '../../src/execution.js';
import {SIWC_PROVIDER,runSiwcJudgment} from '../../src/siwc-judgment.js';
import {invokeGovernedCapability} from '../../../cop-core/src/governed-act.js';
import {hashPayload} from '../../../cop-core/src/cop-event-envelope.js';
const fail=code=>({ok:false,code});
export function createSiwcGovernedJudgment({store,ledger,identity,client,offers,verifyAdmission,decodeJudgment,timeoutMs=90000}={}){
 if(store?.kind!=='sqlite'||!ledger||!identity?.topic_id||typeof verifyAdmission!=='function'||typeof decodeJudgment!=='function')throw TypeError('trusted_siwc_composition_required');
 const catalog=createCapabilityCatalog({offers});
 return async ({packet_ref,attempt_ref,requirement_ref,model,request,packet_claim_ref=null,claim_epoch=null})=>{
  const [offer]=catalog.resolve({capability:'semantic_judgment',provider_ref:SIWC_PROVIDER,intelligence_ref:'model:'+model,execution_surface:'http'});
  if(!offer)return fail('siwc_offer_unavailable');
  if(!packet_ref||!attempt_ref||typeof request?.input!=='string'||!request.input.trim()||Object.keys(request).some(k=>!['input','instructions'].includes(k))||
   (request.instructions!==undefined&&typeof request.instructions!=='string'))return fail('invalid_judgment_request');
  const binding=bindCapabilityOffer(offer,{requirement_ref,packet_claim_ref,claim_epoch});
  const input={packet_ref,attempt_ref,binding,request_hash:hashPayload(request),operation:'semantic_judgment'};
  // The trusted caller already owns authority, allocation and work correlation.
  // A selected offer and a connected account alone do not admit an Act.
  if(await verifyAdmission(input)!==true)return fail('siwc_admission_unverified');
  const result=await invokeGovernedCapability({store,ledger,identity,capability:'host.process.run',packet_id:packet_ref,input,demand:{max_steps:1},
   idempotency_key:'siwc-judgment:'+hashPayload({packet_ref,attempt_ref}),handler:{id:offer.handler_instance_ref,durableDispatch:true,
    async invoke(){
     const observed=await runSiwcJudgment({client,binding,request,signal:AbortSignal.timeout(timeoutMs)});
     const usage={execution_usage:{max_steps:1},resource_assessments:observed.resource_assessments};
     if(!observed.ok)throw Object.assign(Error(observed.code),usage);
     let choice;try{choice=await decodeJudgment(observed.choice,request);}catch{}
     if(choice===null||choice===undefined)throw Object.assign(Error('siwc_judgment_invalid'),usage);
     return {...usage,choice,result_hash:hashPayload(choice),terminal:observed.terminal,execution_receipt:observed.execution_receipt};
    }
   }});
  const trace=result.events?.find(e=>e.payload?.kind==='Trace');
  if(result.ok!==true||result.settlement?.ok!==true||result.execution_budget_settlement?.mode!=='observed'||!trace?.event_id||
   result.effect?.result_hash!==hashPayload(result.effect?.choice??null))return fail(result.error||'siwc_cop_result_unconfirmed');
  return {ok:true,choice:result.effect.choice,receipt_ref:'cop:event:'+trace.event_id,execution_receipt:result.effect.execution_receipt,
   terminal:result.effect.terminal,resource_assessments:result.effect.resource_assessments};
 };
}
