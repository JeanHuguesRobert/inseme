import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { projectQuasquaraResults } from "../src/lib/quasquaraResults.js";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const c = "10000000-0000-4000-8000-000000000003";
const token = "20000000-0000-4000-8000-000000000001";
const token2 = "20000000-0000-4000-8000-000000000002";
const token3 = "20000000-0000-4000-8000-000000000003";
const scalar = async (q, p = []) => Object.values((await db.query(q, p)).rows[0])[0];
const migrationDir = new URL("../supabase/migrations/", import.meta.url);

try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  // Minimal fixture of the already deployed instance registry, not a second registry.
  await db.exec("create table public.instances (id uuid primary key);");
  await db.query("insert into public.instances values ($1),($2),($3)", [a,b,c]);
  const migrations = (await readdir(migrationDir)).filter((name) =>
    name.endsWith("_civic_scoped_consultations.sql"));
  assert.equal(migrations.length, 1);
  await db.exec(await readFile(new URL(migrations[0], migrationDir), "utf8"));

  // Reuse the two historical questionnaires from the preserved Survey SQL.
  const legacy = await readFile(new URL(
    "../supabase/migrations_legacy/old_applied/20251204_consolidated_schema.sql", import.meta.url
  ), "utf8");
  const schemas = [...legacy.matchAll(/'\{\s*"version"\s*:\s*1[\s\S]*?\}'::jsonb/g)]
    .map(([value]) => JSON.parse(value.slice(1, -8).replaceAll("''", "'")));
  assert.equal(schemas.length, 2);
  assert.equal(schemas[0].sections[0].id, "quasquara");
  assert.equal(schemas[1].sections[0].id, "connaissance");
  await db.exec("set role service_role");
  const create = (instance, slug, schema, status, participation = "open") =>
    scalar("insert into public.consultations(instance_id,slug,title,schema,status,participation) values ($1,$2,$2,$3,$4,$5) returning id",
      [instance,slug,schema,status,participation]);
  const qa = await create(a,"quasquara-2024",schemas[0],"active");
  const qb = await create(b,"quasquara-2024",schemas[0],"active"); // deliberate collision fixture
  const draft = await create(a,"draft",schemas[1],"draft");
  const qualified = await create(c,"democratie-locale-2024",schemas[1],"active","qualified");
  const get = (i,s) => scalar("select public.consultation_scoped_get($1,$2)",[i,s]);
  const submit = (i,q,t,body,version=1) => scalar(
    "select public.consultation_open_submit($1,$2,$3,$4,$5)",[i,q,version,t,body]);
  const own = (i,q,t) => scalar("select public.consultation_open_response($1,$2,$3)",[i,q,t]);
  const results = (i,q) => scalar("select public.consultation_scoped_results($1,$2)",[i,q]);
  assert.equal((await get(a,"quasquara-2024")).id,qa);
  assert.equal((await get(b,"quasquara-2024")).id,qb);
  assert.equal(await get(c,"quasquara-2024"),null);
  assert.equal(await get(a,"draft"),null);

  const first = {
    connaissanceQuasquara:"Oui", positionQuasquara:"Maintien",
    quiDecide:"Référendum des habitants", satisfactionDemocratie:"4", declinVille:2,
    favorableReferendum:"Oui", horaireConseil:"Non", sujetsReferendum:["culture","culture","budget"],
    email:"private-fixture@example.invalid", commentaire:"private fixture", unknown:{ preserved:true }
  };
  const id = await submit(a,qa,token,first);
  assert.equal(await submit(a,qa,token,first),id);
  await assert.rejects(submit(a,qa,token,{...first,positionQuasquara:"Retrait"}), /response_conflict/);
  await assert.rejects(submit(b,qa,token,first), /consultation_not_available/);
  await assert.rejects(submit(a,draft,token,first), /consultation_not_open/);
  await assert.rejects(submit(c,qualified,token,first), /consultation_not_available/);
  await assert.rejects(submit(a,qa,token2,first,2), /consultation_not_available/);
  await assert.rejects(db.query(
    "insert into public.consultation_responses(instance_id,consultation_id,schema_version,session_hash,responses) values ($1,$2,1,sha256('wrong'::bytea),'{}')",
    [b,qa]), /foreign key/);
  assert.deepEqual((await own(a,qa,token)).responses,first);
  assert.equal(await own(b,qa,token),null);
  assert.equal(await own(a,qa,token2),null);

  await submit(a,qa,token2,{...first,connaissanceQuasquara:"Non",positionQuasquara:"NoAnswer",
    satisfactionDemocratie:2,declinVille:"5",sujetsReferendum:["culture"]});
  await submit(b,qb,token,{...first,satisfactionDemocratie:5});
  const aggregate = await results(a,qa);
  const projected = projectQuasquaraResults(aggregate);
  assert.equal(aggregate.totalResponses,2);
  assert.equal((await get(a,"quasquara-2024")).response_count,2);
  assert.equal((await results(b,qb)).totalResponses,1);
  assert.equal(await results(b,qa),null);
  assert.equal(projected.satisfactionMoyenne,3);
  assert.equal(projected.declinMoyen,3.5);
  assert.deepEqual(projected.connaissanceData,[{name:"Oui",value:1},{name:"Non",value:1}]);
  assert.deepEqual(projected.sujetsData,[{name:"culture",value:2},{name:"budget",value:1}]);
  assert.equal(aggregate.byField.email,undefined);
  assert.equal(aggregate.byField.commentaire,undefined);
  assert.equal(aggregate.byField.unknown,undefined);
  assert.ok(!JSON.stringify(aggregate).includes("private-fixture"));
  await assert.rejects(db.query("update public.consultations set schema=$2 where id=$1",[qa,schemas[1]]),
    /published_consultation_immutable/);
  await assert.rejects(db.query("update public.consultations set scope='national' where id=$1",[qa]),
    /published_consultation_immutable/);
  await db.query("update public.consultations set status='closed' where id=$1",[qa]);
  assert.equal(await submit(a,qa,token,first),id); // retry after closure
  await assert.rejects(submit(a,qa,token3,first), /consultation_not_open/);

  await db.exec("reset role");
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.query("select * from public.consultation_responses"), /permission denied/);
    await assert.rejects(db.query("select public.consultation_scoped_results($1,$2)",[a,qa]), /permission denied/);
    await db.exec("reset role");
  }
  console.log("PASS historical schemas; scoped lookup, open submit, receipt, exact chart results; replay, conflicting replay, closure, qualified refusal, version, composite FK and role isolation");
} catch (error) {
  console.error(error.message, error.code || "", error.where || "");
  process.exitCode = 1;
} finally {
  await db.close();
}
