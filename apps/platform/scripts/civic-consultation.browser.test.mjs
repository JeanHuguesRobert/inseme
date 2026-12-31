/** Real historical React pages in Chromium; fixture transport and SQL only.
 * PGLITE_MODULE, ESBUILD_MODULE, PLAYWRIGHT_MODULE and CHROMIUM may point to
 * existing installed dependencies, as in the other civic browser tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { handleCivicConsultations } from "../fracta/pertitellu-consultations.mjs";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const esbuild = await import(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = fileURLToPath(new URL("../../..", import.meta.url));
const app = root + "/apps/platform";
const pkg = root + "/packages";
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const x = "20000000-0000-4000-8000-000000000001";
const y = "20000000-0000-4000-8000-000000000002";
const qualifiedHost = "qualified.fixture.invalid";
const accountToken = id => "fixture."+Buffer.from(JSON.stringify({sub:id})).toString("base64url")+".signature";

test("historical and generic forms submit, restore responses and display federated aggregates in Chromium", async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import Quasquara from "./src/pages/consultations/ConsultationQuasquara.jsx";
        import Barometer from "../../packages/brique-communes/src/pages/ConsultationDemocratieLocale.jsx";
        import Catalogue from "./src/pages/consultations/ConsultationsHome.jsx";
        import { FixtureContext } from "./src/contexts/SupabaseContext.jsx";
        const Page=["corte.fixture.invalid","corse.fixture.invalid"].includes(location.hostname)?Quasquara:Barometer;
        function Fixture(){
          const [account,setAccount]=React.useState(new URLSearchParams(location.search).get("account"));
          window.setFixtureAccount=setAccount;
          const session=account?{user:{id:account,email:account+"@example.invalid"},access_token:"fixture."+btoa(JSON.stringify({sub:account})).replaceAll("+","-").replaceAll("/","_").replaceAll("=","")+".signature"}:null;
          const qualified=location.hostname==="qualified.fixture.invalid";
          const props=qualified?{slug:"member",session}:location.hostname==="generic.fixture.invalid"?{slug:"avis-2026"}:{};
          return React.createElement(FixtureContext.Provider,{value:{session}},
            React.createElement(MemoryRouter,null, location.pathname==="/catalogue"
              ?React.createElement(Catalogue):React.createElement(Page,{...props,key:account||"visitor"})));
        }
        createRoot(document.getElementById("root")).render(React.createElement(Fixture));
      `,
      resolveDir: app, sourcefile: "consultations.fixture.jsx",
    },
    bundle: true, write: false, format: "esm", platform: "browser", jsx: "automatic", loader:{".css":"empty"},
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    plugins: [{
      name: "unrelated-civic-surfaces",
      setup(build) {
        build.onResolve({filter:/SupabaseContext\.jsx$/},()=>({path:"session",namespace:"fixture"}));
        build.onResolve({filter:/\.\.\/\.\.\/lib\/supabase\.js$/},args=>/Consultation(?:Quasquara|sHome)\.jsx/.test(args.importer)?{path:"config",namespace:"fixture"}:null);
        build.onResolve({filter:/\.\.\/\.\.\/lib\/consultations\.js$/},()=>({path:pkg+"/brique-communes/src/lib/Communesconsultations.js"}));
        build.onResolve({filter:/^@inseme\/kudocracy$/},()=>({path:"petitions",namespace:"fixture"}));
        build.onResolve({filter:/PetitionLink$/},()=>({path:"petitions",namespace:"fixture"}));
        build.onResolve({ filter: /^@inseme\/brique-communes$/ }, () => ({
          path: pkg + "/brique-communes/src/lib/Communesconsultations.js",
        }));
        build.onResolve({ filter: /^@inseme\/brique-kudocracy$/ }, () => ({
          path: "charts", namespace: "fixture",
        }));
        build.onResolve({ filter: /^@inseme\/cop-host$|^@inseme\/ui$/ }, args => ({
          path: args.path, namespace: "fixture",
        }));
        build.onResolve({ filter: /^(\.\.\/)+.*(FilNewsFeed|GestureHeaderMenu|SiteFooter|FacebookPagePlugin)(\.jsx)?$/ }, () => ({
          path: "inert", namespace: "fixture",
        }));
        build.onResolve({ filter: /^\.\.\/\.\.\/constants\.js$/ }, args =>
          /Consultation(?:Quasquara|sHome)\.jsx/.test(args.importer) ? {path:"config",namespace:"fixture"} : null);
        const config = `
          export const COMMUNITY_NAME="Corte",REGION_NAME="Corse",HASHTAG="#PERTITELLU";
          export const COLORS=["#123456","#abcdef"];
          export const CONSULTATION_SCOPES={local:{color:"#123456",icon:"L",label:"Locale"},regional:{color:"#123456",icon:"R",label:"Régionale"},national:{color:"#123456",icon:"N",label:"Nationale"}};
          export const getInstance=()=>({source:"civic-origin",displayName:location.hostname==="corse.fixture.invalid"?"Corsica2038":"Fixture",subdomain:"fixture"});
          export const getConfig=(key,defaultValue)=>{
            const book=new URLSearchParams(location.search).get("book");
            if(key==="living_book_url" && book) return book==="capable"?"https://capable.acorsica.org/":"https://2038.baronsmariani.org/index.html";
            if(key==="living_book_label" && book==="capable") return "Capable — Livre Vivant";
            return defaultValue;
          };
          export const getCommunityLabels=()=>({citizens:"citoyenne",name:"démocratie locale"});
          export const getDynamicConfig=()=>({cityName:"Corte",communityName:"Corte",
            communityType:"municipality",movementName:"Pertitellu",cityTagline:"Corte",
            partyName:"Le Petit Parti",hashtag:"#PERTITELLU"});
          export const useCurrentUser=()=>({currentUser:null});
          export const getDisplayName=()=>""; export const getSupabase=()=>null;
        `;
        build.onLoad({filter:/.*/,namespace:"fixture"}, args => {
          if(args.path==="session") return {contents:'import {createContext,useContext} from "react"; export const FixtureContext=createContext({session:null}); export const useSupabase=()=>useContext(FixtureContext);',resolveDir:app};
          if(args.path==="petitions")return {contents:"export const hasPetitions=()=>false; export const extractPetitionsFromConsultation=()=>[]; export const PetitionLinks=()=>null;"};
          if(args.path==="charts") return {contents:`
            export {default as ConsultationLayout, PieChartSection, BarChartSection, ScoreSection}
              from ${JSON.stringify(pkg+"/brique-kudocracy/src/components/consultations/KudocracyConsultationLayout.jsx")};
            export const ShareCallToAction=()=>null,ShareButton=()=>null;
          `, resolveDir: app};
          if(args.path==="inert") return {contents:"export default function Inert(){return null}"};
          if(args.path==="@inseme/ui") return {contents:"export function AuthModal(){return null}"};
          return {contents:config};
        });
      },
    }],
  });
  const db = new PGlite();
  const scalar = async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium",
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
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
      create table public.instances(id uuid primary key,display_name text,deployment_kind text,subject_kind text,status text,metadata jsonb,
        principal_id uuid,canonical_slug text,subject_root_ref text,subject_ref text);
      create table public.instance_config(instance_id uuid,key text,value text,is_public boolean,is_secret boolean);
      grant select on public.instances to authenticated,service_role;
      insert into auth.users(id,email,email_confirmed_at,is_anonymous)
        values ('${x}','${x}@example.invalid',now(),false),('${y}','${y}@example.invalid',now(),false);
      insert into public.users(id,email) select id,email from auth.users;
    `);
    await db.query("insert into public.instances(id,display_name,deployment_kind,subject_kind,status,metadata) values ($1,'Corte','civic','collective','active','{}'),($2,'National','civic','collective','active','{}')",[a,b]);
    const dir=new URL("../supabase/migrations/",import.meta.url);
    for(const suffix of ["_civic_situated_memberships.sql","_civic_personal_twin_link.sql","_exclude_shared_guest_from_civic_memberships.sql","_civic_scoped_consultations.sql","_civic_consultation_situated_participation.sql","_civic_public_participation.sql","_civic_consultation_lifecycle.sql","_civic_consultation_public_enrollment.sql","_civic_consultation_federation.sql"]){
      const migration=(await readdir(dir)).find(x=>x.endsWith(suffix));
      await db.exec(await readFile(new URL(migration,dir),"utf8"));
    }
    const legacy=await readFile(new URL("../supabase/migrations_legacy/old_applied/20251204_consolidated_schema.sql",import.meta.url),"utf8");
    const schemas=[...legacy.matchAll(/'\{\s*"version"\s*:\s*1[\s\S]*?\}'::jsonb/g)]
      .map(([value])=>JSON.parse(value.slice(1,-8).replaceAll("''","'")));
    const cases=[
      {host:"corte.fixture.invalid",instance:a,slug:"quasquara-2024",schema:schemas[0],button:"Envoyer votre réponse",score:"Satisfaction de la démocratie locale",quasquara:true},
      {host:"corse.fixture.invalid",instance:b,slug:"quasquara-2024",schema:schemas[0],button:"Envoyer votre réponse",score:"Satisfaction de la démocratie locale",quasquara:true,regional:true},
      {host:"national.fixture.invalid",instance:b,slug:"democratie-locale-2024",schema:schemas[1],button:"Envoyer votre contribution",score:"Satisfaction démocratie locale"},
    ];
    for(const c of cases) await db.query("insert into public.consultations(instance_id,slug,title,schema,status) values($1,$2,$2,$3,'active')",[c.instance,c.slug,c.schema]);
    await scalar("select public.consultation_share_aggregates($1,(select id from public.consultations where instance_id=$1 and slug='quasquara-2024'),$2,(select id from public.consultations where instance_id=$2 and slug='quasquara-2024'),'active')",[b,a]);
    const genericSchema={version:1,sections:[{id:"s",title:"Votre avis",questions:[
      {id:"choice",type:"radio",label:"Votre choix",options:["Oui","Non"]},
      {id:"score",type:"scale",label:"Votre note",min:1,max:10},
      {id:"contact",type:"checkbox",label:"Acceptez-vous un contact ?"},
      {id:"email",type:"email",label:"Votre email",conditionalOn:"contact",required:false}
    ]}]};
    const publish=async(instance,scope)=>{
      const id=await scalar("select gen_random_uuid()");
      const draft=await scalar("select public.consultation_manage($1,$2,'create',null,$3)",[instance,id,{slug:"avis-2026",title:"Avis 2026",scope,schema:genericSchema}]);
      assert.equal(await scalar("select public.consultation_scoped_get($1,'avis-2026')",[instance]),null);
      await scalar("select public.consultation_manage($1,$2,'publish',$3)",[instance,id,draft.revision]);
      return id;
    };
    const source=await publish(b,"national"),local=await publish(a,"local");
    await scalar("select public.consultation_share_aggregates($1,$2,$3,$4,'active')",[b,source,a,local]);
    await scalar("select public.consultation_open_submit($1,$2,1,gen_random_uuid(),$3)",[a,local,{choice:"Oui",score:8}]);
    cases.push({host:"generic.fixture.invalid",instance:b,slug:"avis-2026",schema:genericSchema,button:"Envoyer votre contribution",score:"Votre note",generic:true});

    await db.query("insert into public.civic_memberships(instance_id,account_id,declared_name,public_email,public_terms_version,public_terms_accepted_at) values($1,$2,'A',$3,'platform-public-v1',now())",[b,x,x+"@example.invalid"]);
    const memberSchema={...genericSchema,qualification:"active_situated_membership"};
    const memberId=await scalar("select gen_random_uuid()");
    const memberDraft=await scalar("select public.consultation_manage($1,$2,'create',null,$3)",[b,memberId,{slug:"member",title:"Avis réservé",participation:"qualified",schema:memberSchema}]);
    await scalar("select public.consultation_manage($1,$2,'publish',$3)",[b,memberId,memberDraft.revision]);
    await db.exec("set role service_role");
    const store={
      list:async i=>(await db.query("select id,slug,title,description,scope,participation,status,starts_at,ends_at,schema_version from public.consultations where instance_id=$1 and status in ('active','closed') order by slug",[i])).rows,
      memberSubmit:(i,q,v,u,a,r)=>scalar("select public.consultation_member_submit($1,$2,$3,$4,$5,$6)",[i,q,v,u,a,r]),
      accountResponse:(i,q,u)=>scalar("select public.consultation_account_response($1,$2,$3)",[i,q,u]),
      get:(i,s)=>scalar("select public.consultation_scoped_get($1,$2)",[i,s]),
      results:(i,q)=>scalar("select public.consultation_scoped_results($1,$2)",[i,q]),
      federatedResults:(i,q)=>scalar("select public.consultation_federated_results($1,$2)",[i,q]),
      own:(i,q,t)=>scalar("select public.consultation_open_response($1,$2,$3)",[i,q,t]),
      submit:(i,q,v,t,r)=>scalar("select public.consultation_open_submit($1,$2,$3,$4,$5)",[i,q,v,t,r]),
    };
    for(const c of cases){
      const page=await browser.newPage();
      const pageErrors=[];
      page.on("pageerror",error=>pageErrors.push(error.message));
      page.setDefaultTimeout(10000);
      await page.route("**/*",async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.hostname!==c.host) return route.abort();
        if(url.pathname==="/bundle.js") return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
        if(url.pathname==="/") return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script type="module" src="/bundle.js"></script>'});
        if(url.pathname.startsWith("/api/consultations")){
          const response=await handleCivicConsultations(new Request(req.url(),{
            method:req.method(),headers:req.headers(),...(req.postData()?{body:req.postData()}:{}),
          }),{instanceId:c.instance},store);
          return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
        }
        return route.abort();
      });
      // Zero results must be shown as zero, not an endless loading state.
      await page.goto("https://"+c.host+"/?view=results");
      try { await page.getByText(c.quasquara?"Aucune réponse enregistrée.":"Aucune réponse locale pour le moment.",{exact:true}).waitFor(); } catch(e) { console.error("BROWSER DEBUG",c.host, await page.locator("body").innerText(),pageErrors); throw e; }
      await page.getByRole("button",{name:"Participer à la consultation",exact:true}).click();
      const button=page.getByRole("button",{name:c.button,exact:true});
      await button.waitFor();
      if(c.regional) {
        await page.getByText("Une consultation sur Corte, publiée par Corsica2038.",{exact:true}).waitFor();
        await page.getByText("Pensez-vous que Corte est en déclin ?",{exact:true}).waitFor();
      }
      for(const q of c.schema.sections.filter(s=>!s.optional).flatMap(s=>s.questions)){
        if(q.type==="radio") await page.locator('input[type="radio"][name="'+q.id+'"]').first().check();
        if(q.type==="scale") {
          const input=page.locator('input[type="radio"][name="'+q.id+'"][value="4"]').first();
          if(await input.count()) await input.check();
          else await page.locator('select[name="'+q.id+'"]').first().selectOption("4");
        }
      }
      await button.click();
      await page.getByText(c.score,{exact:true}).first().waitFor();
      await page.getByText(c.generic?"4.0/10":"4.0/5",{exact:true}).first().waitFor();
      if(c.regional){
        await page.getByRole("heading",{name:"Résultats fédérés",exact:true}).waitFor();
        await page.getByText("2 réponses sur 2 questionnaires associés (et non un nombre de personnes distinctes).",{exact:true}).waitFor();
      }
      if(c.generic){
        await page.getByRole("heading",{name:"Résultats fédérés",exact:true}).waitFor();
        await page.getByText("6.0/10",{exact:true}).waitFor();
        assert.equal(await page.getByText("2 réponses sur 2 questionnaires associés (et non un nombre de personnes distinctes).",{exact:true}).count(),1);
      }
      assert.equal(await scalar("select count(*)::int from public.consultation_responses r join public.consultations c on c.id=r.consultation_id where r.instance_id=$1 and c.slug=$2",[c.instance,c.slug]),1);
      await page.goto("https://"+c.host+"/");
      await page.getByRole("button",{name:"Vous avez déjà participé",exact:true}).waitFor();
      assert.equal(await page.locator('input[name="'+c.schema.sections[0].questions[0].id+'"]').first().isChecked(),true);
      assert.deepEqual(pageErrors,[]);
      await page.close();
    }
    // Browser session changes must not disclose the previous account's answer
    // or make a personal receipt appear to be a browser-wide participation.
    const page=await browser.newPage(),errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(10000);
    const binding={instanceId:b,supabaseUrl:"https://identity.fixture.invalid",supabaseAnonKey:"sb_publishable_fixture",
      metadata:{instance_id:b,canonical_url:"https://"+qualifiedHost,subject_ref:"subject:collective:fixture",deployment_kind:"civic",application_profile:"civic-platform"}};
    const identityFetch=async(url,options)=>{
      const bearer=options.headers.Authorization?.slice(7),account=[x,y].find(id=>accountToken(id)===bearer);
      if(!account)return Response.json({}, {status:401});
      if(url.pathname==="/auth/v1/user")return Response.json({id:account,email:account+"@example.invalid",is_anonymous:false});
      assert.equal(url.pathname,"/rest/v1/rpc/civic_contribution_attribution");
      const rows=(await db.query("select instance_id,membership_ref,subject_ref,declared_name,'unknown_or_unverified' as subject_kind,'authenticated_account_self_declaration' as attribution_basis from public.civic_public_users($1) where user_id=$2",[b,account])).rows;
      return Response.json(rows);
    };
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.hostname!==qualifiedHost)return route.abort();
      if(url.pathname==="/bundle.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
      if(url.pathname==="/"||url.pathname==="/catalogue")return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script type="module" src="/bundle.js"></script>'});
      if(url.pathname.startsWith("/api/consultations")){
        const response=await handleCivicConsultations(new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.postData()?{body:req.postData()}:{} )}),binding,store,identityFetch);
        return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
      }
      return route.abort();
    });
    const origin="https://"+qualifiedHost;
    await page.goto(origin+"/");
    await page.getByText("Connectez-vous avec votre compte personnel pour participer.",{exact:false}).waitFor();
    assert.equal(await page.locator("button.submit-btn").isDisabled(),true);
    await page.evaluate(id=>window.setFixtureAccount(id),y);
    const fill=async()=>{
      await page.locator('input[name="choice"][value="Oui"]').check();
      await page.locator('input[name="score"][value="8"]').check();
      await page.locator("button.submit-btn").click();
    };
    await fill();
    await page.getByText("Une participation déclarée active sur cette instance est requise.",{exact:false}).waitFor();
    assert.equal(await scalar("select count(*)::int from public.consultation_responses where consultation_id=$1",[memberId]),0);
    await page.evaluate(id=>window.setFixtureAccount(id),x);
    await fill();
    await page.getByText("8.0/10",{exact:true}).waitFor();
    assert.equal(await scalar("select count(*)::int from public.consultation_responses where consultation_id=$1",[memberId]),1);
    await page.goto(origin+"/?account="+x);
    await page.getByRole("button",{name:"Vous avez déjà participé",exact:true}).waitFor();
    assert.equal(await page.locator('input[name="score"][value="8"]').isChecked(),true);
    await page.evaluate(id=>window.setFixtureAccount(id),y);
    await page.locator("button.submit-btn").waitFor();
    assert.equal(await page.locator('input[name="score"][value="8"]').isChecked(),false);
    await page.goto(origin+"/catalogue?account="+x);
    await page.getByText("Annuaire public des usagers").waitFor();
    assert.equal(await page.getByRole("link",{name:"Livre Vivant",exact:true}).count(),0);
    await page.goto(origin+"/catalogue?account="+x+"&book=1");
    assert.equal(await page.getByRole("link",{name:"Livre Vivant",exact:true}).getAttribute("href"),"https://2038.baronsmariani.org/index.html");
    await page.goto(origin+"/catalogue?account="+x+"&book=capable");
    assert.equal(await page.getByRole("link",{name:"Capable — Livre Vivant",exact:true}).getAttribute("href"),"https://capable.acorsica.org/");
    const card=page.locator("article").filter({hasText:"Avis réservé"});
    await card.getByRole("link",{name:/Voir les résultats/}).waitFor();
    await page.evaluate(id=>window.setFixtureAccount(id),y);
    await card.getByRole("link",{name:/Participer/}).waitFor();
    assert.equal(await card.getByRole("link",{name:/Voir les résultats/}).count(),0);
    await page.evaluate(()=>window.setFixtureAccount(null));
    await card.getByRole("link",{name:/Participer/}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  } finally {await browser.close();await db.close();}
});
