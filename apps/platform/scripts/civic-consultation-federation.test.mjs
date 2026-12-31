import test from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import {createConsultationStore,handleCivicConsultations} from "../fracta/pertitellu-consultations.mjs";
const {PGlite}=await import(process.env.PGLITE_MODULE||"@electric-sql/pglite");

test("federation combines only explicitly shared compatible aggregates and keeps local answers",async()=>{
  const db=new PGlite();
  const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",
    c="10000000-0000-4000-8000-000000000003";
  const schema={version:1,sections:[{id:"s",title:"S",questions:[
    {id:"choice",type:"radio",label:"Choix",options:["Oui","Non"]},
    {id:"score",type:"scale",label:"Note",min:1,max:10},
    {id:"email",type:"email",label:"Email",required:false}
  ]}]};
  const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
  const dir=new URL("../supabase/migrations/",import.meta.url);
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.instances(id uuid primary key,display_name text);
      grant select on public.instances to service_role;
      insert into public.instances values ('${a}','National'),('${b}','Commune B'),('${c}','Commune C');
    `);
    for(const suffix of ["_civic_scoped_consultations.sql","_civic_consultation_federation.sql"]){
      const f=(await readdir(dir)).find(n=>n.endsWith(suffix));
      await db.exec(await readFile(new URL(f,dir),"utf8"));
    }
    await db.exec("set role service_role");
    const create=(i,s,v=schema)=>scalar("insert into public.consultations(instance_id,slug,title,status,schema) values($1,$2,$2,'active',$3) returning id",[i,s,v]);
    const root=await create(a,"barometre"),local=await create(b,"barometre"),unlinked=await create(c,"barometre");
    const incompatible=await create(c,"different",{...schema,sections:[{...schema.sections[0],questions:[{...schema.sections[0].questions[0],options:["Autre"]}]}]});
    const result=(i,q)=>scalar("select public.consultation_federated_results($1,$2)",[i,q]);
    const share=(si,s,li,l,status)=>scalar("select public.consultation_share_aggregates($1,$2,$3,$4,$5)",[si,s,li,l,status]);
    for(const [i,q,score,choice] of [[a,root,2,"Oui"],[a,root,4,"Non"],[b,local,8,"Oui"],[b,local,8,"Oui"],[b,local,10,"Non"],[c,unlinked,1,"Non"]]){
      await scalar("select public.consultation_open_submit($1,$2,1,gen_random_uuid(),$3)",[i,q,{score,choice,email:"private@example.invalid"}]);
    }
    assert.equal(await result(a,root),null);
    await assert.rejects(share(a,root,c,incompatible,"active"),/consultation_share_incompatible/);
    await assert.rejects(share(a,root,c,local,"active"),/consultation_share_local_unavailable/);
    await assert.rejects(share(a,root,a,root,"active"),/invalid_consultation_share/);
    const first=await share(a,root,b,local,"active");
    assert.deepEqual(await share(a,root,b,local,"active"),first);
    const joined=await result(a,root);
    assert.equal(joined.totalResponses,5);
    assert.equal(joined.anonymousResponses,5);
    assert.equal(joined.byField.score._average,6.4);
    assert.equal(joined.byField.score._sum,32);
    assert.equal(joined.byField.score._count,5);
    assert.deepEqual(joined.byField.choice.values,{Oui:3,Non:2});
    assert.equal(joined.byField.email,undefined);
    assert.ok(!JSON.stringify(joined).includes("private@example.invalid"));
    assert.deepEqual(joined.sources.map(s=>[s.display_name,s.results.totalResponses]),[["National",2],["Commune B",3]]);
    assert.equal(await result(c,root),null);
    assert.equal(await result(b,local),null);
    const store=createConsultationStore({supabaseUrl:"https://fixture.invalid"},"sb_secret_fixture",async(url,options)=>{
      const p=JSON.parse(options.body),fn=url.pathname.split("/").pop();
      if(fn==="consultation_scoped_get")return Response.json(await scalar("select public.consultation_scoped_get($1,$2)",[p.p_instance,p.p_slug]));
      assert.equal(fn,"consultation_federated_results");
      return Response.json(await result(p.p_instance,p.p_consultation));
    });
    const http=instance=>handleCivicConsultations(new Request("https://fixture.invalid/api/consultations/barometre/federated-results"),{instanceId:instance},store);
    assert.equal((await http(a)).status,200);
    assert.deepEqual(await (await http(a)).json(),joined);
    assert.equal((await http(b)).status,404);
    await share(a,root,b,local,"paused");
    assert.equal(await result(a,root),null);
    await share(a,root,b,local,"active");
    assert.deepEqual(await result(a,root),joined);
    await share(a,root,b,local,"revoked");
    assert.equal(await result(a,root),null);
    assert.equal((await scalar("select public.consultation_scoped_results($1,$2)",[b,local])).totalResponses,3);
    assert.equal(await scalar("select count(*)::int from public.consultation_responses"),6);
    await db.exec("reset role");
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(result(a,root),/permission denied/);
      await assert.rejects(share(a,root,b,local,"active"),/permission denied/);
      await db.exec("reset role");
    }
  }finally{await db.close();}
});
