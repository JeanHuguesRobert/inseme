import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {keyEncryption, vaultEncryption, VAULT_REF, catalogProbe} from './catalog-probe.mjs';

test('Vault-backed encryption roundtrip, random nonce, wrong key and tampering', async () => {
  const secret = randomBytes(32).toString('base64url');
  const a = await vaultEncryption({withSecret:async (ref, consume)=>{assert.equal(ref,VAULT_REF);return consume(secret)}});
  const b = keyEncryption(randomBytes(32).toString('base64url'));
  assert.throws(()=>keyEncryption('invalid'));
  assert.ok(!JSON.stringify(a).includes(secret));
  const plain = 'synthetic OAuth data';
  const cipher = a.encrypt(plain);
  assert.equal(a.decrypt(cipher),plain);
  assert.notDeepEqual(a.encrypt(plain),cipher);
  assert.throws(()=>b.decrypt(cipher));
  const tampered = Buffer.from(cipher); tampered[30]^=1;
  assert.throws(()=>a.decrypt(tampered));
});
test('connect uses issued profile, returns only nonsecret catalog', async () => {
  let calls=[];
  const result=await catalogProbe({stateDir:'/fixture',connect:true,encryption:{},log:()=>{},createChatGPT:config=>{
    assert.equal(config.appName,'Cogentia');assert.equal(config.sendHostId,true);
    return {getSession:async()=>({status:'disconnected',sharing:false}),listProfiles:async()=>[{id:'pending'}],signIn:async opts=>{calls.push(opts);return {status:'connected',sharing:true,identity:{email:'fixture@example.invalid'}}},listModels:async()=>[{slug:'fixture',displayName:'Fixture',secret:'never'}]};
  }});
  assert.deepEqual(calls,[{profileId:'pending'}]);
  assert.deepEqual(result,{status:'connected',sharing:true,phase:'catalog',inference_requests:0,model_count:1,models:[{slug:'fixture',displayName:'Fixture'}]});
});
test('no plan permission, damaged local store or catalogue denial never performs inference', async () => {
  for (const [session, expected] of [[{status:'connected',sharing:false},'connected'],[{status:'reauth_required',sharing:false,error:{code:'storage_encrypted_invalid',message:'private'}},'blocked']]) {
    const result=await catalogProbe({stateDir:'/fixture',connect:true,encryption:{},createChatGPT:()=>({getSession:async()=>session,listModels:async()=>{throw Error('must_not_call')},signIn:async()=>{throw Error('must_not_register')}})});
    assert.equal(result.status,expected); assert.equal(result.inference_requests,0); assert.ok(!JSON.stringify(result).includes('private'));
  }
  const result=await catalogProbe({stateDir:'/fixture',connect:false,encryption:{},createChatGPT:()=>({getSession:async()=>({status:'connected',sharing:true}),listModels:async()=>{throw Object.assign(Error('private'),{code:'subscription_sharing_usage_limit_exceeded',status:429})}})});
  assert.equal(result.code,'subscription_sharing_usage_limit_exceeded');assert.equal(result.http_status,429);assert.equal(result.phase,'catalog');assert.equal(result.inference_requests,0);
});

test('unavailable Vault is not replaced by a local key', async () => {
  await assert.rejects(vaultEncryption({withSecret:async()=>{throw Object.assign(Error('unavailable'),{code:'VAULT_LOOKUP_FAILED'})}}),{code:'VAULT_LOOKUP_FAILED'});
});
