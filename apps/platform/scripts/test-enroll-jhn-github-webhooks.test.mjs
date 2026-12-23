import test from 'node:test';
import assert from 'node:assert/strict';
import {enroll} from './enroll-jhn-github-webhooks.mjs';
import {JHN_VAULT_INSTANCE_ID} from './lib/vault-catalog.js';
const source='JeanHuguesRobert/inseme',c='JeanHuguesRobert/cogentia',o='JeanHuguesRobert/operium',b='JeanHuguesRobert/barons-Mariani';
const config={url:'https://jhn.baronsmariani.org/api/webhooks/github',content_type:'json',insecure_ssl:'0'};
function fixture(){
 const allow={instance_id:JHN_VAULT_INSTANCE_ID,key:'github_repo_allowlist',is_secret:false,is_public:false,value_json:[source,c,o,b]};
 const hooks={[source]:[{id:686776940,active:true,events:['issues','issue_comment','pull_request','push','workflow_run'],config}],[c]:[],[o]:[],[b]:[]};
 let uses=0,creates=0;
 const adapters={
  readAllowlist:async()=>allow,list:async repo=>hooks[repo],
  lease:{withSecret:async(ref,cb)=>{assert.equal(ref,'jhn-vault:github_webhook_secret');uses++;return cb('fixture-only-secret');}},
  create:async(repo,body)=>{creates++;assert.equal(body.config.secret,'fixture-only-secret');assert.equal(body.config.url,config.url);
   hooks[repo].push({id:creates,active:true,events:body.events,config});},
 };
 return {allow,hooks,adapters,counts:()=>[uses,creates]};
}
test('dry run never reads the secret; apply is exact, idempotent and redacted',async()=>{
 const f=fixture();
 assert.equal((await enroll(f.adapters)).hooks.length,3);
 assert.deepEqual(f.counts(),[0,0]);
 const result=await enroll({...f.adapters,apply:true});
 assert.deepEqual(f.counts(),[3,3]);assert.equal(result.delivery_verified,false);
 assert.deepEqual(f.hooks[c][0].events,['push']);assert.deepEqual(f.hooks[o][0].events,['push','workflow_run']);assert.deepEqual(f.hooks[b][0].events,['push']);
 assert.ok(!JSON.stringify(result).includes('fixture-only-secret'));
 await enroll({...f.adapters,apply:true});assert.deepEqual(f.counts(),[3,3]);
 assert.equal(f.hooks[source].length,1);
});
test('refuse conflicts and missing scope without using the secret',async()=>{
 const f=fixture();f.allow.value_json.pop();
 await assert.rejects(enroll({...f.adapters,apply:true}),{code:'allowlist_not_enrolled'});
 f.allow.value_json.push(b);f.hooks[c].push({id:4,active:false,events:['push'],config});
 await assert.rejects(enroll({...f.adapters,apply:true}),{code:'existing_hook_conflict'});
 assert.deepEqual(f.counts(),[0,0]);
});
test('lost creation reply is reconciled, never blindly retried',async()=>{
 const f=fixture(),create=f.adapters.create;
 f.adapters.create=async(...args)=>{await create(...args);throw Error('lost response');};
 assert.equal((await enroll({...f.adapters,apply:true})).ok,true);
 assert.deepEqual(f.counts(),[3,3]);
});
