import test from "node:test";
import assert from "node:assert/strict";
import {
  CIVIC_ORIGINS,
  resolveCivicOrigin,
} from "../../../packages/cop-host/src/lib/instanceResolver.js";
import { handleCivicPlatformRequest, validatePublicDatabase, readCivicServiceKey } from "../fracta/civic-platform-server.mjs";

const db = { supabaseUrl: "https://example.invalid", supabaseAnonKey: "sb_publishable_fixture" };
function fixture(host, overrides = {}, e = CIVIC_ORIGINS[host]) {
  const canonical = "https://" + host;
  const config = {
    community_name: e.displayName,
    app_url: canonical,
    canonical_url: canonical,
    subdomain: e.slug,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  return async (url, options) => {
    assert.equal(options.headers.apikey, db.supabaseAnonKey);
    const table = url.pathname.split("/").pop();
    if (table === "instance_aliases") assert.equal(url.searchParams.get("alias"), "eq." + host);
    else assert.equal(url.searchParams.get(table === "instances" ? "id" : "instance_id"),
      "eq." + (overrides.instance_aliases?.[0]?.instance_id ?? e.instanceId));
    const data =
      table === "instances"
        ? [
            {
              id: e.instanceId,
              canonical_slug: e.slug,
              display_name: e.displayName,
              bot_name: "Ophélia",
              subject_ref: e.subject,
              subject_root_ref: "twin:" + e.slug,
              subject_kind: "collective",
              deployment_kind: "civic",
              status: "provisional",
              metadata: { canonical_url: canonical },
            },
          ]
        : table === "instance_aliases"
          ? [{ instance_id: e.instanceId }]
          : Object.entries(config).map(([key, value]) => ({ key, value }));
    return Response.json(overrides[table] ?? data);
  };
}
test("all three civic origin contracts round-trip through the same HTTP handler and client", async () => {
  for (const [host, e] of Object.entries(CIVIC_ORIGINS)) {
    const value = await resolveCivicOrigin(host, (path) =>
      handleCivicPlatformRequest(new Request("https://" + host + path), db, fixture(host))
    );
    assert.equal(value.instanceId, e.instanceId);
    assert.equal(value.displayName, e.displayName);
    const health = await handleCivicPlatformRequest(
      new Request("https://" + host + "/health"),
      db,
      fixture(host)
    );
    assert.deepEqual(await health.json(), {
      ok: true,
      service: e.slug,
      identity_ready: true,
    });
  }
});
test("alias collision, missing identity, unrecognized host and write fail closed", async () => {
  const host = "lepp.baronsmariani.org";
  const request = new Request("https://" + host + "/api/instance");
  assert.equal(
    (
      await handleCivicPlatformRequest(
        request,
        db,
        fixture(host, {
          instance_aliases: [
            { instance_id: CIVIC_ORIGINS["pertitellu.baronsmariani.org"].instanceId },
          ],
        })
      )
    ).status,
    503
  );
  assert.equal(
    (await handleCivicPlatformRequest(request, db, fixture(host, { instances: [] }))).status,
    503
  );
  assert.equal(
    (
      await handleCivicPlatformRequest(
        new Request("https://jhn.baronsmariani.org/api/instance"),
        db,
        fixture("jhn.baronsmariani.org", { instance_aliases: [] }, CIVIC_ORIGINS[host])
      )
    ).status,
    404
  );
  assert.equal(
    (
      await handleCivicPlatformRequest(
        new Request("https://" + host + "/api/instance", { method: "POST" }),
        db,
        fixture(host)
      )
    ).status,
    405
  );
  assert.throws(() => validatePublicDatabase({ ...db, supabaseAnonKey: "sb_secret_fixture" }));
});

test("Ophélia's civic bridge projects only the situated question and does not inherit other profiles or history", async () => {
  const host = "pertitellu.baronsmariani.org";
  const {createCivicOpheliaClient} = await import("../fracta/civic-ophelia.mjs");
  let calls = 0;
  const dbWithOphelia = {...db, ophelia: createCivicOpheliaClient({fetchImpl: async (url, opts) => {
    calls++;
    assert.equal(url, "http://127.0.0.1:8791/guide/chat");
    assert.deepEqual(JSON.parse(opts.body), {question:"Convocations ?",profile:"pertitellu-corte",locale:"fr"});
    assert.equal(opts.headers.Authorization, undefined);
    return Response.json({ok:true,service:"ophelia",mode:"documentary_fallback",synthesis_available:false,
      epistemic_status:"documentary_orientation",answer:"Pistes documentaires [S1]",sources:[{source_id:"S1"}]});
  }})};
  const request = (name, path, input) => new Request("https://"+name+path, {method:"POST",
    headers:{"Content-Type":"application/json",Authorization:"Bearer fixture"},
    body:JSON.stringify(input)});
  const input = {question:"Convocations ?",profile:"fractavolta",user_id:"someone",conversation_history:[{content:"private"}],modelMode:"paid"};
  const json = await handleCivicPlatformRequest(request(host,"/api/ophelia",input),dbWithOphelia,fixture(host));
  assert.equal(json.status,200);assert.deepEqual(await json.json(),{success:true,answer:"Pistes documentaires [S1]",sources:[{source_id:"S1"}],mode:"documentary_fallback",synthesis_available:false,epistemic_status:"documentary_orientation",metadata:{provider:"documentary",model:null}});
  const stream=await handleCivicPlatformRequest(request(host,"/api/chat-stream",input),dbWithOphelia,fixture(host));
  assert.equal(await stream.text(),"Pistes documentaires [S1]");
  assert.equal(stream.headers.get("Content-Type"),"text/plain; charset=utf-8");
  for(const name of Object.keys(CIVIC_ORIGINS).filter(h=>h!==host)){
    const res=await handleCivicPlatformRequest(request(name,"/api/ophelia",input),dbWithOphelia,fixture(name));
    assert.equal(res.status,503);assert.equal((await res.json()).error,"ophelia_profile_unavailable");
  }
  assert.equal((await handleCivicPlatformRequest(request(host,"/api/ophelia",{question:""}),dbWithOphelia,fixture(host))).status,400);
  assert.equal((await handleCivicPlatformRequest(request(host,"/api/ophelia",{question:"x".repeat(1201)}),dbWithOphelia,fixture(host))).status,413);
  assert.equal((await handleCivicPlatformRequest(request(host,"/api/ophelia",{question:"Convocations ?",history:"x".repeat(70000)}),dbWithOphelia,fixture(host))).status,413);
  assert.equal((await handleCivicPlatformRequest(request(host,"/api/ophelia",input),dbWithOphelia,fixture(host,{instances:[]}))).status,503);
  assert.equal(calls,2);
});

test("a fourth canonical civic instance uses the registry without a compiled domain or UUID", async () => {
  const host = "new-collective.example.invalid";
  const e = {slug:"new-collective", displayName:"Fourth collective", subject:"collective:fourth",
    instanceId:"18500000-0000-4000-8000-000000000044"};
  assert.equal(CIVIC_ORIGINS[host], undefined);
  const call = (path, overrides={}) => handleCivicPlatformRequest(
    new Request("https://" + host + path), db, fixture(host,overrides,e));
  const client = await resolveCivicOrigin(host, call, {required:true});
  assert.equal(client.instanceId,e.instanceId);
  assert.equal(client.metadata.subject_root_ref,"twin:"+e.slug);
  const result = await call("/api/instance");
  assert.equal(result.status,200);
  assert.equal((await result.json()).instanceId,e.instanceId);
  assert.equal((await (await call("/health")).json()).service,e.slug);
  assert.equal((await call("/api/instance",{instance_aliases:[]})).status,404);
  assert.equal((await call("/api/instance",{instance_aliases:[{instance_id:e.instanceId},{instance_id:e.instanceId}]})).status,503);
  const row = {id:e.instanceId,canonical_slug:e.slug,display_name:e.displayName,
    subject_ref:e.subject,subject_root_ref:"twin:fourth",subject_kind:"collective",
    deployment_kind:"civic",status:"provisional",metadata:{canonical_url:"https://"+host}};
  for (const bad of [{...row,status:"archived"},{...row,subject_kind:"living_person"},
    {...row,metadata:{...row.metadata,documentary_only:true}},
    {...row,metadata:{canonical_url:"https://other.example.invalid"}}]) {
    assert.equal((await call("/api/instance",{instances:[bad]})).status,404);
  }
  assert.equal((await call("/api/instance",{instance_config:[]})).status,503);
  // Identity does not claim that a public ingress or a legacy feature is ready.
  assert.equal((await call("/wiki")).status,404);
});

 test("Ophélia preserves actual synthesis evidence and forwards only explicit visitor disclosure",async()=>{
 const host="pertitellu.baronsmariani.org";
 const {createCivicOpheliaClient}=await import("../fracta/civic-ophelia.mjs");
 const source={source_id:"S1",url:"https://github.com/JeanHuguesRobert/inseme/blob/"+"a".repeat(40)+"/apps/platform/public/docs/guide-citoyen-actes.md#L1-L2"};
 const inference={provider:"cloudflare_workers_free",model:"fixture",receipt_ref:"cop:event:01234567-89ab-4cde-8f01-234567890abc",usage:{neurons:1,prompt_tokens:5,completion_tokens:3,total_tokens:8}};
 let receipt=true;
 const local={...db,ophelia:createCivicOpheliaClient({fetchImpl:async(url,opts)=>{
  const p=JSON.parse(opts.body);assert.equal(p.profile,"pertitellu-corte");assert.equal(p.question,"Convocations ?");assert.equal(p.history,undefined);
  return Response.json({ok:true,service:"ophelia",mode:"cloudflare_resident",synthesis_available:true,epistemic_status:"candidate",answer:"Réponse [S1]",sources:[source],inference:receipt?inference:{}});
 }})};
 const send=(path,confirm)=>handleCivicPlatformRequest(new Request("https://"+host+path,{method:"POST",body:JSON.stringify({question:"Convocations ?",cloudflare_disclosure_confirmed:confirm,history:[{content:"PRIVATE"}]})}),local,fixture(host));
 assert.equal((await send("/api/ophelia",false)).status,503);
 const result=await send("/api/ophelia",true);assert.equal(result.status,200);assert.deepEqual((await result.json()).inference,inference);
 assert.match(await (await send("/api/chat-stream",true)).text(),/Sources :[\s\S]*github.com/);
 receipt=false;assert.equal((await send("/api/ophelia",true)).status,503);
 });

test("civic service consumes only the existing matching private authority, never the public binding", async () => {
  const readAuthority = async () => 'SUPABASE_URL=https://example.invalid\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_fixture\nOTHER_SECRET=unused';
  assert.equal(await readCivicServiceKey(db,{env:{},readAuthority}),"sb_secret_fixture");
  assert.equal(await readCivicServiceKey(db,{env:{SUPABASE_SERVICE_ROLE_KEY:"sb_secret_explicit"},readAuthority:async()=>{throw Error("unexpected read")}}),"sb_secret_explicit");
  await assert.rejects(readCivicServiceKey(db,{env:{},readAuthority:async()=> 'SUPABASE_URL=https://other.invalid\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_fixture'}),/project_mismatch/);
  assert.equal(await readCivicServiceKey(db,{env:{},readAuthority:async()=> 'SUPABASE_URL=https://example.invalid'}),null);
  const host="lepp.baronsmariani.org";
  const response=await handleCivicPlatformRequest(new Request("https://"+host+"/api/instance"),db,fixture(host));
  assert.equal(response.status,200);
  assert.ok(!(await response.text()).includes("sb_secret_"));
});
