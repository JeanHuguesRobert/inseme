import test from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { createConsultationStore,handleCivicConsultations } from "../fracta/pertitellu-consultations.mjs";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");

test("trusted situated lifecycle: drafts, validation, optimistic editing, publication and closure",async()=>{
  const db=new PGlite();
  const a="10000000-0000-4000-8000-000000000001", b="10000000-0000-4000-8000-000000000002",
    id="20000000-0000-4000-8000-000000000001", other="20000000-0000-4000-8000-000000000002",
    token="30000000-0000-4000-8000-000000000001";
  const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
  const dir=new URL("../supabase/migrations/",import.meta.url);
  const schema={version:1,sections:[{id:"s",title:"Votre avis",questions:[
    {id:"choice",type:"radio",label:"Votre choix",options:["Oui","Non"]},
    {id:"score",type:"scale",label:"Note",min:1,max:10},
    {id:"contact",type:"checkbox",label:"Contact ?"},
    {id:"email",type:"email",label:"Votre email",conditionalOn:"contact",required:false}
  ]}]};
  const draft={slug:"avis",title:"Avis"};
  const manage=(instance,key,action,revision=null,definition=null)=>scalar(
    "select public.consultation_manage($1,$2,$3,$4,$5)",[instance,key,action,revision,definition]);
  const publicGet=(i,s)=>scalar("select public.consultation_scoped_get($1,$2)",[i,s]);
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.instances(id uuid primary key,deployment_kind text,subject_kind text,status text,metadata jsonb);
      grant select on public.instances to service_role;
      insert into public.instances values ('${a}','civic','collective','active','{}'),('${b}','civic','collective','active','{}');
    `);
    for(const suffix of ["_civic_scoped_consultations.sql","_civic_consultation_lifecycle.sql"]){
      const f=(await readdir(dir)).find(n=>n.endsWith(suffix));
      await db.exec(await readFile(new URL(f,dir),"utf8"));
    }
    await db.exec("set role service_role");
    // The generic historical Barometer is self-describing. Quasquara has
    // labels in its dedicated React renderer, not its archived schema.
    const snapshot=await readFile(new URL("../instances/sql/import-survey-consultations.sql",import.meta.url),"utf8");
    const historical=JSON.parse(snapshot.split("$survey$")[1]);
    await scalar("select public.consultation_validate_definition($1,'open')",[historical.find(x=>x.slug==="democratie-locale-2024").schema]);
    await assert.rejects(scalar("select public.consultation_validate_definition($1,'open')",[historical.find(x=>x.slug==="quasquara-2024").schema]),/invalid_questionnaire_question/);
    const first=await manage(a,id,"create",null,draft);
    assert.equal(first.status,"draft");
    assert.deepEqual(await manage(a,id,"create",null,draft),first);
    assert.equal(await publicGet(a,"avis"),null);
    assert.equal(await manage(b,id,"get"),null);
    await assert.rejects(manage(b,id,"create",null,draft),/consultation_creation_conflict/);
    await assert.rejects(manage(a,id,"create",null,{...draft,title:"different"}),/consultation_creation_conflict/);
    await assert.rejects(manage(a,other,"create",null,draft),/consultation_creation_conflict/);
    await assert.rejects(manage(a,id,"publish",first.revision),/empty_questionnaire/);
    const changed=await manage(a,id,"edit",first.revision,{schema,description:"Un avis"});
    assert.notEqual(changed.revision,first.revision);
    await assert.rejects(manage(a,id,"edit",first.revision,{title:"stale"}),/consultation_revision_conflict/);
    await assert.rejects(manage(a,id,"edit",changed.revision,{instance_id:b}),/invalid_consultation_definition/);
    assert.deepEqual((await manage(a,id,"get")).schema,schema);
    const invalid=[
      {...schema,sections:[{...schema.sections[0],questions:[schema.sections[0].questions[0],schema.sections[0].questions[0]]}]},
      {...schema,sections:[{...schema.sections[0],questions:[{id:"q",label:"Q",type:"radio",options:["A","A"]}]}]},
      {...schema,sections:[{...schema.sections[0],questions:[{id:"q",label:"Q",type:"scale",min:10,max:1}]}]},
      {...schema,sections:[{...schema.sections[0],questions:[{id:"q",label:"Q",type:"text",conditionalOn:"unknown"}]}]},
    ];
    for(const value of invalid) await assert.rejects(scalar("select public.consultation_validate_definition($1,'open')",[value]),/invalid_questionnaire/);
    await assert.rejects(scalar("select public.consultation_validate_definition($1,'qualified')",[schema]),/unsupported_qualification/);
    await scalar("select public.consultation_validate_definition($1,'qualified')",[{...schema,qualification:"active_situated_membership"}]);
    const published=await manage(a,id,"publish",changed.revision);
    assert.equal(published.status,"active");
    assert.equal((await publicGet(a,"avis")).id,id);
    assert.equal(await publicGet(b,"avis"),null);
    await assert.rejects(manage(a,id,"edit",published.revision,{title:"rewritten"}),/published_consultation_immutable/);
    const response=await scalar("select public.consultation_open_submit($1,$2,1,$3,$4)",[a,id,token,{choice:"Oui",score:8}]);
    assert.ok(response);
    const closed=await manage(a,id,"close",published.revision);
    assert.equal(closed.status,"closed");
    assert.equal((await scalar("select public.consultation_scoped_results($1,$2)",[a,id])).totalResponses,1);
    await assert.rejects(manage(a,id,"publish",closed.revision),/invalid_consultation_transition/);
    const otherDraft=await manage(b,other,"create",null,draft);
    assert.equal(otherDraft.instance_id,b);
    // No browser authority is inferred from the trusted store.
    const store=createConsultationStore({supabaseUrl:"https://fixture.invalid"},"sb_secret_fixture",async(url,options)=>{
      assert.equal(url.pathname,"/rest/v1/rpc/consultation_manage");
      const p=JSON.parse(options.body);
      return Response.json(await manage(p.p_instance,p.p_id,p.p_action,p.p_revision,p.p_definition));
    });
    assert.equal((await store.manage(a,id,"get")).revision,closed.revision);
    const denied=await handleCivicConsultations(new Request("https://fixture.invalid/api/consultations",{method:"POST"}),{instanceId:a},store);
    assert.equal(denied.status,405);
    await db.exec("reset role");
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(manage(a,id,"get"),/permission denied/);
      await assert.rejects(manage(a,id,"close",closed.revision),/permission denied/);
      await db.exec("reset role");
    }
  }finally{await db.close();}
});
