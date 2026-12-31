import test from "node:test";
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { handleCivicConsultations,createConsultationStore } from "../fracta/pertitellu-consultations.mjs";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");

test("qualified participation reuses the actual situated membership and account, never the submitted identity",async()=>{
  const db=new PGlite();
  const a="10000000-0000-4000-8000-000000000001", b="10000000-0000-4000-8000-000000000002";
  const x="20000000-0000-4000-8000-000000000001", y="20000000-0000-4000-8000-000000000002";
  const binding={instanceId:a,supabaseUrl:"https://fixture.invalid",supabaseAnonKey:"sb_publishable_fixture",
    metadata:{instance_id:a,canonical_url:"https://new-civic.fixture.invalid",subject_ref:"subject:collective:fixture",deployment_kind:"civic",application_profile:"civic-platform"}};
  const query=async(q,p=[]) => (await db.query(q,p)).rows;
  const scalar=async(q,p=[]) => Object.values((await query(q,p))[0])[0];
  const dir=new URL("../supabase/migrations/",import.meta.url);
  const claims=(id,extra={})=>({sub:id,...extra});
  const token=(c)=>"fixture."+Buffer.from(JSON.stringify(c)).toString("base64url")+".signature";
  const ta=token(claims(x)),tb=token(claims(y)),delegated=token(claims(x,{client_id:"delegated"})),guest=token(claims(x,{email:"anonymous@lepp.com"}));
  const issued=new Map([[ta,claims(x)],[tb,claims(y)],[delegated,claims(x,{client_id:"delegated"})],[guest,claims(x,{email:"anonymous@lepp.com"})]]);
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as
        $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema auth to authenticated,anon;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
        is_anonymous boolean,deleted_at timestamptz,banned_until timestamptz);
      create table public.users(id uuid primary key,email text,role text default 'user');
      create table public.instances(id uuid primary key, deployment_kind text,subject_kind text,status text,metadata jsonb,
        principal_id uuid,canonical_slug text,subject_root_ref text,subject_ref text);
      create table public.instance_config(instance_id uuid,key text,value text,is_public boolean,is_secret boolean);
      grant select on public.instances to authenticated,service_role;
      insert into auth.users(id,email,email_confirmed_at,is_anonymous)
        values ('${x}','fixture@example.invalid',now(),false),('${y}','other@example.invalid',now(),false);
      insert into public.users(id,email) select id,email from auth.users;
      insert into public.instances(id,deployment_kind,subject_kind,status,metadata) values ('${a}','civic','collective','active','{}'),('${b}','civic','collective','active','{}');
    `);
    for(const suffix of ["_civic_situated_memberships.sql","_civic_personal_twin_link.sql","_exclude_shared_guest_from_civic_memberships.sql","_civic_scoped_consultations.sql","_civic_consultation_situated_participation.sql","_civic_public_participation.sql","_civic_consultation_public_enrollment.sql"]){
      const filename=(await readdir(dir)).find(n=>n.endsWith(suffix));
      await db.exec(await readFile(new URL(filename,dir),"utf8"));
    }
    await query("insert into public.civic_memberships(instance_id,account_id,declared_name) values($1,$2,'A'),($3,$4,'B')",[a,x,b,y]);
    const enrollment=async(id,instance,email,name,action="publish")=>{
      await db.exec("reset role; set role authenticated");
      try{
        await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,email})]);
        if(action==="publish") await query("select public.civic_set_public_participation($1,'publish',$2,$3,'platform-public-v1')",[instance,name,email]);
        else await query("select public.civic_set_public_participation($1,'withdraw')",[instance]);
      }finally{await db.exec("reset role");}
    };
    const schema={version:1,qualification:"active_situated_membership",sections:[{id:"s",questions:[{id:"choice",type:"radio",options:["Oui","Non"]}]}]};
    const id=await scalar("insert into public.consultations(instance_id,slug,title,status,participation,schema) values($1,'member','Member','active','qualified',$2) returning id",[a,schema]);
    const unknown=await scalar("insert into public.consultations(instance_id,slug,title,status,participation,schema) values($1,'other','Other','active','qualified',$2) returning id",[a,{...schema,qualification:"unspecified"}]);
    const authFetch=async(url,options)=>{
      const bearer=options.headers.Authorization?.slice(7);
      const c=issued.get(bearer);
      if(!c) return Response.json({}, {status:401});
      if(url.pathname==="/auth/v1/user")return Response.json({id:c.sub,email:c.email||"fixture@example.invalid",is_anonymous:false});
      assert.equal(url.pathname,"/rest/v1/rpc/civic_contribution_attribution");
      await db.exec("reset role; set role authenticated");
      try{
        await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(c)]);
        const rows=await query("select * from public.civic_contribution_attribution($1)",[JSON.parse(options.body).p_instance_id]);
        return Response.json(rows);
      }finally{await db.exec("reset role");}
    };
    const serviceFetch=async(url,options)=>{
      assert.equal(options.headers.apikey,"sb_secret_fixture");
      const p=JSON.parse(options.body),fn=url.pathname.split("/").pop();
      const calls={
        consultation_scoped_get:["select public.consultation_scoped_get($1,$2)",[p.p_instance,p.p_slug]],
        consultation_scoped_results:["select public.consultation_scoped_results($1,$2)",[p.p_instance,p.p_consultation]],
        consultation_member_submit:["select public.consultation_member_submit($1,$2,$3,$4,$5,$6)",[p.p_instance,p.p_consultation,p.p_version,p.p_account,p.p_attribution,p.p_responses]],
        consultation_account_response:["select public.consultation_account_response($1,$2,$3)",[p.p_instance,p.p_consultation,p.p_account]],
      };
      assert.ok(calls[fn]);
      await db.exec("reset role; set role service_role");
      try{return Response.json(await scalar(...calls[fn]));}
      catch(e){return Response.json({code:e.code,message:e.message},{status:400});}
      finally{await db.exec("reset role");}
    };
    const store=createConsultationStore(binding,"sb_secret_fixture",serviceFetch);
    const call=(path,bearer,body)=>handleCivicConsultations(new Request("https://new-civic.fixture.invalid/api/consultations/"+path,{
      method:body===undefined?"GET":"POST",headers:{...(bearer?{Authorization:"Bearer "+bearer}:{}),"Content-Type":"application/json"},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    }),binding,store,authFetch);
    const payload={schemaVersion:1,responses:{choice:"Oui"},user_id:y,instance_id:b,attribution:{subject_ref:"forged"}};
    assert.equal((await call("other/submit",ta,payload)).status,403);
    assert.equal((await call("member/submit",null,payload)).status,401);
    assert.equal((await call("member/submit","forged",payload)).status,401);
    assert.equal((await call("member/submit",delegated,payload)).status,401);
    assert.equal((await call("member/submit",guest,payload)).status,401);
    assert.equal((await call("member/submit",tb,payload)).status,403);
    assert.equal((await call("member/submit",ta,payload)).status,403);
    await enrollment(x,a,"fixture@example.invalid","A");
    await enrollment(y,b,"other@example.invalid","B");
    const first=await call("member/submit",ta,payload);
    assert.equal(first.status,200);
    const receipt=await first.json();
    assert.deepEqual(await (await call("member/submit",ta,payload)).json(),receipt);
    assert.equal((await call("member/submit",ta,{...payload,responses:{choice:"Non"}})).status,409);
    assert.equal((await call("member/response",tb,{})).status,404);
    assert.deepEqual((await (await call("member/response",ta,{})).json()).responses,payload.responses);
    const row=(await query("select user_id,instance_id,attribution from public.consultation_responses"))[0];
    assert.equal(row.user_id,x);assert.equal(row.instance_id,a);assert.equal(row.attribution.declared_name,"A");
    const aggregate=await (await call("member/results")).json();
    assert.equal(aggregate.totalResponses,1);
    assert.equal(aggregate.anonymousResponses,0);
    assert.ok(!JSON.stringify(aggregate).includes(x));
    assert.ok(!JSON.stringify(aggregate).includes("membership:"));
    // Withdrawal, not only membership status, invalidates a previously
    // observed attribution. The commit boundary reuses the #30 predicate.
    await enrollment(x,a,"fixture@example.invalid","A","withdraw");
    assert.equal((await call("member/submit",ta,payload)).status,403);
    await db.exec("set role service_role");
    await assert.rejects(query("select public.consultation_member_submit($1,$2,1,$3,$4,$5)",[a,id,x,row.attribution,payload.responses]),/situated_membership_required/);
    await db.exec("reset role");
    assert.equal((await call("member/response",ta,{})).status,200);
    await enrollment(x,a,"fixture@example.invalid","A");
    await query("update public.civic_memberships set status='revoked' where account_id=$1",[x]);
    assert.equal((await call("member/submit",ta,payload)).status,403);
    assert.equal((await call("member/response",ta,{})).status,200);
    await db.exec("set role authenticated");
    await assert.rejects(query("select public.consultation_account_response($1,$2,$3)",[a,id,x]),/permission denied/);
    await assert.rejects(query("select public.consultation_member_submit($1,$2,1,$3,'{}','{}')",[a,id,x]),/permission denied/);
    await db.exec("reset role");
    assert.equal(await scalar("select count(*)::int from public.consultation_responses"),1);
    assert.ok(unknown);
  }finally{await db.close();}
});
