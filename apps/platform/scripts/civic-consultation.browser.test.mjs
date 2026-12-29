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

test("historical forms submit, display real aggregates and recover own responses in Chromium", async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import Quasquara from "./src/pages/consultations/ConsultationQuasquara.jsx";
        import Barometer from "../../packages/brique-communes/src/pages/ConsultationDemocratieLocale.jsx";
        const Page=location.hostname==="corte.fixture.invalid"?Quasquara:Barometer;
        createRoot(document.getElementById("root")).render(
          React.createElement(MemoryRouter,null,React.createElement(Page)));
      `,
      resolveDir: app, sourcefile: "consultations.fixture.jsx",
    },
    bundle: true, write: false, format: "esm", platform: "browser", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    plugins: [{
      name: "unrelated-civic-surfaces",
      setup(build) {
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
          args.importer.includes("ConsultationQuasquara.jsx") ? {path:"config",namespace:"fixture"} : null);
        const config = `
          export const COMMUNITY_NAME="Corte",REGION_NAME="Corse",HASHTAG="#PERTITELLU";
          export const COLORS=["#123456","#abcdef"];
          export const getConfig=(key,defaultValue)=>defaultValue;
          export const getCommunityLabels=()=>({citizens:"citoyenne",name:"démocratie locale"});
          export const getDynamicConfig=()=>({cityName:"Corte",communityName:"Corte",
            communityType:"municipality",movementName:"Pertitellu",cityTagline:"Corte",
            partyName:"Le Petit Parti",hashtag:"#PERTITELLU"});
          export const useCurrentUser=()=>({currentUser:null});
          export const getDisplayName=()=>""; export const getSupabase=()=>null;
        `;
        build.onLoad({filter:/.*/,namespace:"fixture"}, args => {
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
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.instances(id uuid primary key);");
    await db.query("insert into public.instances values ($1),($2)",[a,b]);
    const dir=new URL("../supabase/migrations/",import.meta.url);
    const migration=(await readdir(dir)).find(x=>x.endsWith("_civic_scoped_consultations.sql"));
    await db.exec(await readFile(new URL(migration,dir),"utf8"));
    const legacy=await readFile(new URL("../supabase/migrations_legacy/old_applied/20251204_consolidated_schema.sql",import.meta.url),"utf8");
    const schemas=[...legacy.matchAll(/'\{\s*"version"\s*:\s*1[\s\S]*?\}'::jsonb/g)]
      .map(([value])=>JSON.parse(value.slice(1,-8).replaceAll("''","'")));
    const cases=[
      {host:"corte.fixture.invalid",instance:a,slug:"quasquara-2024",schema:schemas[0],button:"Envoyer votre réponse",score:"Satisfaction de la démocratie locale"},
      {host:"national.fixture.invalid",instance:b,slug:"democratie-locale-2024",schema:schemas[1],button:"Envoyer votre contribution",score:"Satisfaction démocratie locale"},
    ];
    for(const c of cases) await db.query("insert into public.consultations(instance_id,slug,title,schema,status) values($1,$2,$2,$3,'active')",[c.instance,c.slug,c.schema]);
    await db.exec("set role service_role");
    const store={
      get:(i,s)=>scalar("select public.consultation_scoped_get($1,$2)",[i,s]),
      results:(i,q)=>scalar("select public.consultation_scoped_results($1,$2)",[i,q]),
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
      try { await page.getByText(c.instance===a?"Aucune réponse enregistrée.":"Aucune réponse locale pour le moment.",{exact:true}).waitFor(); } catch(e) { console.error("BROWSER DEBUG",c.host, await page.locator("body").innerText(),pageErrors); throw e; }
      await page.getByRole("button",{name:"Participer à la consultation",exact:true}).click();
      const button=page.getByRole("button",{name:c.button,exact:true});
      await button.waitFor();
      for(const q of c.schema.sections.filter(s=>!s.optional).flatMap(s=>s.questions)){
        if(q.type==="radio") await page.locator('input[type="radio"][name="'+q.id+'"]').first().check();
        if(q.type==="scale") {
          const input=page.locator('input[type="radio"][name="'+q.id+'"][value="4"]').first();
          if(await input.count()) await input.check();
          else await page.locator('select[name="'+q.id+'"]').first().selectOption("4");
        }
      }
      await button.click();
      await page.getByText(c.score,{exact:true}).waitFor();
      await page.getByText("4.0/5",{exact:true}).first().waitFor();
      assert.equal(await scalar("select count(*)::int from public.consultation_responses where instance_id=$1",[c.instance]),1);
      await page.goto("https://"+c.host+"/");
      await page.getByRole("button",{name:"Vous avez déjà participé",exact:true}).waitFor();
      assert.equal(await page.locator('input[name="'+c.schema.sections[0].questions[0].id+'"]').first().isChecked(),true);
      assert.deepEqual(pageErrors,[]);
      await page.close();
    }
  } finally {await browser.close();await db.close();}
});
