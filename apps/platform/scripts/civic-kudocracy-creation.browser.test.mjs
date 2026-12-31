import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  hashPayload,
  createCopEventEnvelope,
  validateCopEventEnvelope,
} from "../../../packages/cop-core/src/cop-event-envelope.js";
import { handleCivicKudocracy } from "../fracta/civic-kudocracy.mjs";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const esbuild = await import(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = fileURLToPath(new URL("../../..", import.meta.url));
test("existing Kudocracy UI -> authenticated RPC -> real PostgreSQL COP append and projection", async () => {
  const db = new PGlite();
  let browser;
  const a = "10000000-0000-0000-0000-000000000001",
    b = "10000000-0000-0000-0000-000000000002",
    guest = "10000000-0000-0000-0000-000000000003";
  const local = "20000000-0000-0000-0000-000000000001",
    national = "20000000-0000-0000-0000-000000000002",
    personal = "20000000-0000-0000-0000-000000000003",
    archived = "20000000-0000-0000-0000-000000000004",
    documentary = "20000000-0000-0000-0000-000000000005",
    email = "camille@example.invalid";
  const query = async (q, p = []) => (await db.query(q, p)).rows;
  const scalar = async (q, p = []) => Object.values((await query(q, p))[0])[0];
  const auth = async (id, claims = {}) => {
    await db.exec("reset role; set role authenticated");
    await query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: id, email, ...claims }),
    ]);
  };
  const migrationDir = new URL("../supabase/migrations/", import.meta.url);
  const migration = async (suffix) => {
    const files = (await readdir(migrationDir)).filter((n) => n.endsWith(suffix));
    assert.equal(files.length, 1);
    return readFile(new URL(files[0], migrationDir), "utf8");
  };
  try {
    await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
      is_anonymous boolean,deleted_at timestamptz,banned_until timestamptz);
    create table public.users(id uuid primary key, email text,role text default 'user');
    create table public.instances(id uuid primary key,deployment_kind text,subject_kind text,
      status text, metadata jsonb default '{}',principal_id uuid,canonical_slug text,
      subject_root_ref text,subject_ref text);
    create table public.instance_config(instance_id uuid,key text,value text,is_public boolean,is_secret boolean);
    grant select on public.instances to authenticated,anon,service_role;
    insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
      ('${a}','${email}',now(),false),('${b}','b@example.invalid',null,false),
      ('${guest}','anonymous@lepp.com',now(),false);
    insert into public.users(id,email) select id,email from auth.users;
    insert into public.instances(id,deployment_kind,subject_kind,status,metadata) values
      ('${local}','civic','collective','provisional','{}'),
      ('${national}','civic','collective','provisional','{}'),
      ('${personal}','personal','living_person','autonomous','{}'),
      ('${archived}','civic','collective','archived','{}'),
      ('${documentary}','civic','collective','provisional','{"documentary_only":true}');
  `);
    for (const migration of [
      "20261229220305_civic_situated_memberships.sql",
      "20261229220818_civic_personal_twin_link.sql",
      "20261229225119_exclude_shared_guest_from_civic_memberships.sql",
    ])
      await db.exec(
        await readFile(new URL("../supabase/migrations/" + migration, import.meta.url), "utf8")
      );

    await db.exec(await migration("_civic_public_participation.sql"));
    // PGlite provides gen_random_uuid and sha256 natively. Reuse the existing
    // log/immutability/append SQL, excluding only the optional pgcrypto extension.
    await db.exec(
      (await migration("_cop_append_only_event_log.sql")).replace(
        "CREATE EXTENSION IF NOT EXISTS pgcrypto;",
        ""
      )
    );
    await db.exec(await migration("_cop_event_log_envelope_columns.sql"));
    const rootInstance = "00000000-0000-0000-0000-000000000001";
    await query(
      "insert into public.instances(id,deployment_kind,subject_kind,status) values($1,'personal','living_person','autonomous')",
      [rootInstance]
    );
    // Start with a genuine historical row under the old append RPC.
    const historical = await scalar(
      "select to_jsonb(public.cop_event_append('fixture:history',p_payload=>$1::jsonb))",
      [{ note: "historical" }]
    );
    await db.exec(await migration("_add_cop_event_on_behalf_instance.sql"));
    const historicalAfter = await scalar(
      "select to_jsonb(e)-'on_behalf_of_instance_id' from public.cop_event_log e where id=$1",
      [historical.id]
    );
    assert.deepEqual(historicalAfter, historical);
    assert.equal(
      await scalar("select on_behalf_of_instance_id from public.cop_event_log where id=$1", [
        historical.id,
      ]),
      null
    );
    const legacy = await scalar("select to_jsonb(public.cop_event_append('fixture:legacy'))");
    assert.equal(legacy.on_behalf_of_instance_id, rootInstance);
    await assert.rejects(
      scalar("select public.cop_event_append('fixture:null',p_on_behalf_of_instance_id=>null)"),
      /check constraint/
    );
    await assert.rejects(
      scalar(
        "select public.cop_event_append('fixture:foreign',p_on_behalf_of_instance_id=>'ffffffff-ffff-ffff-ffff-ffffffffffff')"
      ),
      /foreign key/
    );
    await assert.rejects(
      query("update public.cop_event_log set on_behalf_of_instance_id=$1 where id=$2", [
        rootInstance,
        historical.id,
      ]),
      /strictly append-only/
    );
    await db.exec("set role authenticated");
    await assert.rejects(
      scalar("select public.cop_event_append('fixture:unauthorized')"),
      /permission denied/
    );
    await db.exec("reset role");
    await db.exec(await migration("_civic_scoped_kudocracy_history.sql"));
    await db.exec(await migration("_civic_kudocracy_public_read.sql"));
    await db.exec(await migration("_civic_kudocracy_proposal_creation.sql"));
    const body = { title: "Fixture", description: "Texte", tags: ["mobilité"], petition_url: null };
    const fixed = "30000000-0000-4000-8000-000000000001";
    const create = (instance, id, data) =>
      scalar("select public.civic_kudocracy_create_proposal($1,$2,$3)", [instance, id, data]);
    await auth(a);
    await assert.rejects(create(local, fixed, body), /situated_membership_required/);
    await query(
      "select public.civic_set_public_participation($1,'publish','Camille Test',$2,'platform-public-v1')",
      [local, email]
    );
    await assert.rejects(create(national, fixed, body), /situated_membership_required/);
    await assert.rejects(create(local, fixed, { ...body, author_id: b }), /invalid_proposal/);
    await db.exec("reset role; set role anon");
    await assert.rejects(create(local, fixed, body), /permission denied/);
    await db.exec("reset role");
    const bundle = await esbuild.build({
      stdin: {
        contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {BrowserRouter,Routes,Route,useParams} from "react-router-dom";
    import {initSupabaseWithInstance} from "@inseme/cop-host/client/supabase.js";
    import HistoricalPropositions from "../../packages/brique-kudocracy/src/components/kudocracy/HistoricalPropositions.jsx";
    initSupabaseWithInstance({instanceId:"${local}",source:"civic-origin",subdomain:"fixture",supabaseUrl:"https://fixture.invalid",supabaseAnonKey:"sb_publishable_fixture"});
    function Detail(){const {id}=useParams();return <HistoricalPropositions id={id}/>;}
    createRoot(document.getElementById("root")).render(<BrowserRouter><Routes><Route path="/kudocracy" element={<HistoricalPropositions/>}/><Route path="/propositions" element={<HistoricalPropositions/>}/><Route path="/propositions/:id" element={<Detail/>}/></Routes></BrowserRouter>);
  `,
        resolveDir: root + "/apps/platform",
        sourcefile: "kudocracy-fixture.jsx",
        loader: "jsx",
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    });
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const page = await browser.newPage();
    const errors = [],
      writes = [];
    let loseFirstResponse = true;
    await page.addInitScript(
      ({ account, email }) => {
        const token =
          btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })) +
          "." +
          btoa(JSON.stringify({ sub: account, exp: 4102444800, role: "authenticated" })) +
          ".fixture";
        localStorage.setItem(
          "sb-fixture-auth",
          JSON.stringify({
            access_token: token,
            refresh_token: "fixture",
            expires_at: 4102444800,
            expires_in: 3600,
            token_type: "bearer",
            user: { id: account, email, aud: "authenticated" },
          })
        );
      },
      { account: a, email }
    );
    page.on("pageerror", (error) => errors.push(error.message));
    // Serialize the intercepted REST-shaped transport onto the real database.
    let pending = Promise.resolve();
    await page.route("**/*", (route) => {
      pending = pending
        .then(async () => {
          const req = route.request(),
            url = new URL(req.url());
          if (url.origin !== "https://fixture.invalid") return route.abort();
          if (url.pathname === "/bundle.js")
            return route.fulfill({
              contentType: "application/javascript",
              body: bundle.outputFiles[0].text,
            });
          if (url.pathname.startsWith("/api/propositions")) {
            await db.exec("reset role; set role service_role");
            const response = await handleCivicKudocracy(
              new Request(url),
              { instanceId: local },
              (i, p) => scalar("select public.kudocracy_public_propositions($1,$2)", [i, p])
            );
            await db.exec("reset role");
            return route.fulfill({
              status: response.status,
              contentType: "application/json",
              body: await response.text(),
            });
          }
          if (url.pathname === "/rest/v1/rpc/civic_kudocracy_create_proposal") {
            const data = req.postDataJSON();
            assert.match(req.headers().authorization, /^Bearer .*\.fixture$/);
            writes.push(data);
            await auth(a);
            try {
              const result = await create(data.p_instance, data.p_id, data.p_data);
              if (loseFirstResponse) {
                loseFirstResponse = false;
                return route.fulfill({
                  status: 503,
                  json: { message: "connection_lost_after_commit" },
                });
              }
              return route.fulfill({ json: result });
            } catch (e) {
              return route.fulfill({ status: 400, json: { message: e.message } });
            } finally {
              await db.exec("reset role");
            }
          }
          if (url.pathname.startsWith("/rest/") || url.pathname.startsWith("/auth/"))
            return route.abort();
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="root"></div><script type="module" src="/bundle.js"></script>',
          });
        })
        .catch(async (error) => {
          errors.push(error.message);
          await route.abort().catch(() => {});
        });
      return pending;
    });
    await page.goto("https://fixture.invalid/kudocracy");
    await page.getByRole("button", { name: "Formuler une proposition" }).click();
    await page.getByLabel("Titre de la proposition").fill("Une proposition éphémère");
    await page
      .getByLabel("Description détaillée")
      .fill("Texte de test, aucune publication réelle.");
    await page.getByPlaceholder("Créer un nouveau tag...").fill("Mobilité");
    await page.getByRole("button", { name: "Créer", exact: true }).click();
    await page.getByRole("button", { name: "Créer la proposition" }).click();
    await page.getByRole("alert").filter({ hasText: "Création non confirmée" }).waitFor();
    assert.equal(
      await page.getByLabel("Titre de la proposition").inputValue(),
      "Une proposition éphémère"
    );
    await page.getByRole("button", { name: "Créer la proposition" }).click();
    await page.getByText("Proposition créée. Reçu COP :", { exact: false }).waitFor();
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], writes[1]);
    await page.getByRole("link", { name: "Consulter la proposition créée" }).click();
    await page.getByRole("heading", { name: "Une proposition éphémère" }).waitFor();
    await page.getByText("Proposition de Camille Test. Vote non ouvert.").waitFor();
    await page.getByRole("link", { name: "Toutes les propositions" }).click();
    await page.getByRole("link", { name: "Une proposition éphémère" }).waitFor();
    await pending;
    await db.exec("reset role");
    const [event] = await query(
      "select * from public.cop_event_log where event_type='kudocracy/proposal-version'"
    );
    assert.ok(event);
    assert.equal(
      await scalar(
        "select count(*)::int from public.cop_event_log where event_type='kudocracy/proposal-version'"
      ),
      1
    );
    assert.equal(await scalar("select count(*)::int from public.propositions"), 1);
    assert.equal(await scalar("select count(*)::int from public.proposition_tags"), 1);
    assert.equal(event.on_behalf_of_instance_id, local);
    assert.equal(event.payload_hash, hashPayload(event.payload));
    assert.equal(event.payload.version_ref, hashPayload(event.payload.version));
    assert.equal(
      validateCopEventEnvelope(createCopEventEnvelope(event), { requirePositiveSeq: true }).ok,
      true
    );
    assert.equal(
      (await scalar("select public.kudocracy_public_propositions($1,null)", [national])).length,
      0
    );
    await auth(a);
    await assert.rejects(
      create(local, writes[0].p_id, { ...writes[0].p_data, title: "Different" }),
      /creation_conflict/
    );
    await query("select public.civic_set_public_participation($1,'withdraw')", [local]);
    await assert.rejects(create(local, fixed, body), /situated_membership_required/);
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    await db.close();
  }
});
