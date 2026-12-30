import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";
import { handleCivicPlatformRequest } from "../fracta/civic-platform-server.mjs";
import { createConsultationStore } from "../fracta/pertitellu-consultations.mjs";
import { projectQuasquaraResults } from "../src/lib/quasquaraResults.js";
import * as client from "../../../packages/brique-communes/src/lib/civicConsultationClient.js";

const hosts = Object.keys(CIVIC_ORIGINS);
const corte = "pertitellu.baronsmariani.org";
const national = "lepp.baronsmariani.org";
const regional = hosts.find((h) => h !== corte && h !== national);
const a = CIVIC_ORIGINS[corte].instanceId;
const b = CIVIC_ORIGINS[national].instanceId;
const c = CIVIC_ORIGINS[regional].instanceId;
const database = { supabaseUrl: "https://example.invalid", supabaseAnonKey: "sb_publishable_fixture" };
const serviceKey = "sb_secret_fixture";
const token = "20000000-0000-4000-8000-000000000001";
const otherToken = "20000000-0000-4000-8000-000000000002";
const qSlug = "quasquara-2024";
const bSlug = "democratie-locale-2024";
const endpoint = "/api/consultations";
const migrationDir = new URL("../supabase/migrations/", import.meta.url);

function identityFetch(host, fail = false) {
  const e = CIVIC_ORIGINS[host];
  if (!e) return async (url) => { assert.equal(url.pathname,"/rest/v1/instance_aliases"); return Response.json([]); };
  const canonical = "https://" + host;
  const config = {
    community_name: e.displayName, app_url: canonical, canonical_url: canonical,
    subdomain: e.slug, deployment_kind: "civic", application_profile: "civic-platform",
  };
  return async (url, options) => {
    assert.equal(options.headers.apikey, database.supabaseAnonKey);
    const table = url.pathname.split("/").pop();
    if (table === "instances") return Response.json(fail ? [] : [{
      id: e.instanceId, canonical_slug: e.slug, display_name: e.displayName, bot_name: "Ophélia",
      subject_ref: e.subject, subject_root_ref: "twin:" + e.slug, subject_kind: "collective",
      deployment_kind: "civic", status: "provisional", metadata: { canonical_url: canonical },
    }]);
    if (table === "instance_aliases") return Response.json([{ instance_id: e.instanceId }]);
    assert.equal(table, "instance_config");
    return Response.json(Object.entries(config).map(([key,value]) => ({key,value})));
  };
}

test("HTTP and browser client round-trip both historical schemas through real PostgreSQL", async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
  const db = new PGlite();
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  const scalar = async (q,p=[]) => Object.values((await db.query(q,p)).rows[0])[0];
  const request = (host,path="",body,fail=false,store) => handleCivicPlatformRequest(
    new Request("https://" + host + endpoint + path, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : { headers: {"Content-Type":"application/json"}, body: JSON.stringify(body) }),
    }), { ...database, consultations: store }, identityFetch(host,fail)
  );
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.instances(id uuid primary key);");
    await db.query("insert into public.instances values ($1),($2),($3)", [a,b,c]);
    const migration = (await readdir(migrationDir)).find((n)=>n.endsWith("_civic_scoped_consultations.sql"));
    await db.exec(await readFile(new URL(migration,migrationDir),"utf8"));
    const legacy = await readFile(new URL("../supabase/migrations_legacy/old_applied/20251204_consolidated_schema.sql",import.meta.url),"utf8");
    const schemas = [...legacy.matchAll(/'\{\s*"version"\s*:\s*1[\s\S]*?\}'::jsonb/g)]
      .map(([value]) => JSON.parse(value.slice(1,-8).replaceAll("''","'")));
    const create = (instance,slug,schema,participation="open") => scalar(
      "insert into public.consultations(instance_id,slug,title,schema,status,participation) values($1,$2,$2,$3,'active',$4) returning id",
      [instance,slug,schema,participation]);
    const qa = await create(a,qSlug,schemas[0]);
    const qb = await create(b,bSlug,schemas[1]);
    await create(c,bSlug,schemas[1],"qualified");
    await db.exec("set role service_role");

    // Fixture is a PostgREST-shaped transport, not a mock of the SQL logic.
    const serviceFetch = async (url, options) => {
      assert.equal(options.headers.apikey, serviceKey);
      try {
        if (url.pathname === "/rest/v1/consultations") {
          assert.equal(options.method,"GET");
          const instance = url.searchParams.get("instance_id").slice(3);
          return Response.json((await db.query(
            "select id,slug,title,description,scope,participation,status,starts_at,ends_at,schema_version from public.consultations where instance_id=$1 and status in ('active','closed')",
            [instance])).rows);
        }
        const body = JSON.parse(options.body);
        const fn = url.pathname.split("/").pop();
        const calls = {
          consultation_scoped_get: ["select public.consultation_scoped_get($1,$2)",[body.p_instance,body.p_slug]],
          consultation_scoped_results: ["select public.consultation_scoped_results($1,$2)",[body.p_instance,body.p_consultation]],
          consultation_open_response: ["select public.consultation_open_response($1,$2,$3)",[body.p_instance,body.p_consultation,body.p_session]],
          consultation_open_submit: ["select public.consultation_open_submit($1,$2,$3,$4,$5)",[body.p_instance,body.p_consultation,body.p_version,body.p_session,body.p_responses]],
        };
        assert.ok(calls[fn]);
        return Response.json(await scalar(...calls[fn]));
      } catch (e) { return Response.json({ code:e.code, message:e.message }, {status:400}); }
    };
    const store = createConsultationStore(database,serviceKey,serviceFetch);
    const invoke = (host,path="",body,fail=false) => request(host,path,body,fail,store);
    assert.equal((await request(corte)).status,503);
    assert.equal((await invoke(corte,"",undefined,true)).status,503);
    assert.equal((await invoke("jhn.baronsmariani.org")).status,404);
    assert.deepEqual((await (await invoke(corte)).json()).map(x=>x.slug),[qSlug]);
    assert.deepEqual((await (await invoke(national)).json()).map(x=>x.slug),[bSlug]);
    assert.equal((await invoke(national,"/"+qSlug)).status,404);
    assert.equal((await invoke(regional,"/"+bSlug+"/submit",{token,schemaVersion:1,responses:{}})).status,403);
    const q = await (await invoke(corte,"/"+qSlug)).json();
    assert.equal(q.id,qa);
    assert.ok(!JSON.stringify(q).includes(serviceKey));
    const first = {
      connaissanceQuasquara:"Oui",positionQuasquara:"Maintien",quiDecide:"Référendum des habitants",
      satisfactionDemocratie:"4",declinVille:2,favorableReferendum:"Oui",horaireConseil:"Non",
      sujetsReferendum:["culture","budget"],accepteContact:true,email:"fixture@example.invalid",
      commentaire:"texte privé",participationEtudeIA:false,
    };
    const submitPath = "/"+qSlug+"/submit";
    const ownPath = "/"+qSlug+"/response";
    const body = {token,schemaVersion:1,responses:first,instanceId:b};
    assert.equal((await invoke(corte,submitPath,{...body,schemaVersion:2})).status,409);
    assert.equal((await invoke(corte,submitPath,{...body,responses:{...first,satisfactionDemocratie:"4abc"}})).status,422);
    assert.equal((await invoke(corte,submitPath,{...body,responses:{...first,accepteContact:false}})).status,422);
    assert.equal((await invoke(corte,submitPath,{...body,responses:{...first,sujetsReferendum:"culture"}})).status,422);
    assert.equal((await invoke(corte,submitPath,{...body,responses:{...first,commentaire:"x".repeat(65536)}})).status,400);
    assert.equal((await invoke(corte,ownPath,{token})).status,404);
    const submitted = await invoke(corte,submitPath,body);
    assert.equal(submitted.status,200);
    const receipt = await submitted.json();
    assert.deepEqual(await (await invoke(corte,submitPath,body)).json(),receipt);
    assert.equal((await invoke(corte,submitPath,{...body,responses:{...first,positionQuasquara:"Retrait"}})).status,409);
    assert.equal((await invoke(corte,ownPath,{token:otherToken})).status,404);
    assert.deepEqual((await (await invoke(corte,ownPath,{token})).json()).responses,first);
    assert.equal((await invoke(national,ownPath,{token})).status,404);
    assert.equal((await invoke(national,"/"+bSlug+"/response",{token})).status,404);

    // Browser transport uses the same endpoints; simulate reload using the
    // stored opaque token and never send a user or instance assertion.
    const memory = new Map();
    Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
      getItem:(k)=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),
    }});
    globalThis.fetch = async (path,options) => handleCivicPlatformRequest(
      new Request("https://"+corte+path,options),{ ...database, consultations: store },identityFetch(corte));
    const clientQ = await client.getConsultationBySlug(qSlug);
    assert.equal(clientQ.id,qa);
    assert.equal(await client.hasAlreadyResponded(qa),false);
    const next = {...first,positionQuasquara:"NoAnswer",satisfactionDemocratie:2};
    const sent = await client.submitConsultationResponse(qa,next);
    assert.equal(sent.success,true);
    assert.deepEqual(await client.submitConsultationResponse(qa,next),sent);
    assert.deepEqual((await client.getOwnConsultationResponse(qa)).responses,next);
    assert.equal(await client.hasAlreadyResponded(qa),true);
    const aggregate = await client.getConsultationStats(qa);
    assert.equal(aggregate.totalResponses,2);
    assert.equal(projectQuasquaraResults(aggregate).satisfactionMoyenne,3);
    assert.equal(aggregate.byField.email,undefined);
    assert.equal(aggregate.byField.commentaire,undefined);
    assert.equal(await client.getConsultationBySlug(bSlug),null);
    // Barometer answers are derived from the exact published schema.
    const barometer = Object.fromEntries(schemas[1].sections.filter(s=>!s.optional)
      .flatMap(s=>s.questions).map(q=>[q.id,q.type==="scale"?5:q.options[0]]));
    const bResult = await invoke(national,"/"+bSlug+"/submit",{token,schemaVersion:1,responses:barometer});
    assert.equal(bResult.status,200);
    assert.equal((await (await invoke(national,"/"+bSlug+"/results")).json()).totalResponses,1);
    assert.equal((await (await invoke(national,"/"+bSlug+"/results")).json()).byField.satisfactionDemocratie._average,5);
    assert.equal(await scalar("select count(*)::int from public.consultation_responses where instance_id=$1",[a]),2);
    assert.equal(await scalar("select count(*)::int from public.consultation_responses where instance_id=$1",[b]),1);
    assert.equal(await scalar("select count(*)::int from public.consultation_responses where instance_id=$1",[c]),0);
    assert.equal((await (await invoke(national,"/"+bSlug)).json()).id,qb);
    assert.throws(()=>createConsultationStore(database,database.supabaseAnonKey,serviceFetch));
  } finally {
    globalThis.fetch=originalFetch;
    if (originalStorage) Object.defineProperty(globalThis,"localStorage",originalStorage);
    else delete globalThis.localStorage;
    await db.close();
  }
});
