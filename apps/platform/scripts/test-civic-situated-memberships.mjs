// Isolated Postgres fixture. PGLITE_MODULE can point to an existing PGlite dist/index.js.
// No production connection, no real accounts or memberships.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-0000-0000-000000000001";
const b = "10000000-0000-0000-0000-000000000002";
const local = "20000000-0000-0000-0000-000000000001";
const national = "20000000-0000-0000-0000-000000000002";
const personal = "20000000-0000-0000-0000-000000000003";
const archived = "20000000-0000-0000-0000-000000000004";
const documentary = "20000000-0000-0000-0000-000000000005";
const query = async (q, p = []) => (await db.query(q, p)).rows;
const auth = async (id, claims = {}) => {
  await db.exec("reset role; set role authenticated");
  await query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id, ...claims })]);
};
const declare = (instance, name = "Camille Test") =>
  query("insert into public.civic_memberships(instance_id,declared_name) values($1,$2) returning id", [instance, name]);
const attribution = instance => query("select * from public.civic_contribution_attribution($1)", [instance]);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    create table auth.users(id uuid primary key);
    create table public.instances(id uuid primary key, deployment_kind text, subject_kind text,
      status text, metadata jsonb default '{}');
    grant select on public.instances to authenticated,anon;
    insert into auth.users values ('${a}'), ('${b}');
    insert into public.instances values
      ('${local}','civic','collective','provisional','{}'),
      ('${national}','civic','collective','provisional','{}'),
      ('${personal}','personal','living_person','autonomous','{}'),
      ('${archived}','civic','collective','archived','{}'),
      ('${documentary}','civic','collective','provisional','{"documentary_only":true}');
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261229220305_civic_situated_memberships.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261229225119_exclude_shared_guest_from_civic_memberships.sql", import.meta.url), "utf8"));
  await auth(a, {user_metadata:{role:"admin",candidate:true},app_metadata:{role:"admin"}});
  assert.deepEqual(await attribution(local), []);
  await declare(local);
  const [first] = await attribution(local);
  assert.equal(first.declared_name,"Camille Test");
  assert.equal(first.subject_kind,"unknown_or_unverified");
  assert.equal(first.attribution_basis,"authenticated_account_self_declaration");
  assert.deepEqual(Object.keys(first).sort(), ["instance_id","membership_ref","subject_ref","declared_name","subject_kind","attribution_basis"].sort());
  assert.deepEqual(await attribution(national), []);
  await assert.rejects(declare(local), /duplicate/);
  await assert.rejects(declare(personal), /row-level security/);
  await assert.rejects(declare(archived), /row-level security/);
  await assert.rejects(declare(documentary), /row-level security/);
  await assert.rejects(declare(national,"test@example.invalid"), /check constraint/);
  await assert.rejects(query("insert into public.civic_memberships(instance_id,declared_name,account_id) values($1,'Spoof',$2)",[national,b]), /permission denied/);
  await assert.rejects(query("insert into public.civic_memberships(instance_id,declared_name,status) values($1,'Spoof','revoked')",[national]), /permission denied/);
  await assert.rejects(query("update public.civic_memberships set declared_name='Other'"), /permission denied/);
  await declare(national);
  const [second] = await attribution(national);
  assert.notEqual(first.subject_ref,second.subject_ref);
  assert.notEqual(first.membership_ref,second.membership_ref);
  await auth(b);
  assert.deepEqual(await attribution(local), []);
  assert.equal((await query("select * from public.civic_memberships")).length,0);
  await declare(local);
  const [third] = await attribution(local);
  assert.notEqual(third.subject_ref,first.subject_ref);
  await auth(a,{client_id:"delegated"});
  assert.deepEqual(await attribution(local), []);
  await assert.rejects(declare(local), /row-level security/);
  await auth(a,{is_anonymous:true});
  assert.deepEqual(await attribution(local), []);
  await auth(a,{email:"ANONYMOUS@LEPP.COM",user_metadata:{email:"personal@example.invalid"}});
  assert.deepEqual(await attribution(local), []);
  await auth(b,{email:"anonymous@lepp.com"});
  assert.deepEqual(await attribution(local), []);
  await assert.rejects(declare(national), /row-level security/);
  await auth(b,{email:"personal@example.invalid",user_metadata:{email:"anonymous@lepp.com"}});
  assert.equal((await attribution(local)).length,1);
  await db.exec("reset role; set role anon");
  await assert.rejects(attribution(local), /permission denied/);
  await assert.rejects(query("select * from public.civic_memberships"), /permission denied/);
  await db.exec("reset role");
  await query("update public.civic_memberships set status='revoked' where instance_id=$1 and account_id=$2",[local,a]);
  await auth(a);
  assert.deepEqual(await attribution(local), []);
  assert.deepEqual(await attribution(national), [second]);
  console.log("PASS explicit declaration, scoped attribution, two accounts and instances, no candidate/admin privilege, spoof denial, anonymous/shared guest/delegated denial, revocation and no cross-instance inheritance");
} finally { await db.close(); }
