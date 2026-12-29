// Test the actual baseline + scoped migration on an isolated PostgreSQL engine.
// PGLITE_MODULE may point to an existing PGlite dist/index.js.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-0000-0000-000000000001";
const b = "10000000-0000-0000-0000-000000000002";
const query = async (q,p=[]) => (await db.query(q,p)).rows;
const migration = name => readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8");
async function auth(id, extra={}) {
  await db.exec("reset role; set role authenticated");
  await query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,...extra})]);
}
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$
     select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    grant usage on schema auth to anon,authenticated;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
  `);
  // gen_random_uuid() is built into PostgreSQL; PGlite does not need pgcrypto.
  await db.exec((await migration("20260720040000_baseline_personal_instance.sql")).replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;",""));
  await db.exec(`
    grant all on public.users to anon,authenticated,service_role;
    grant update(role) on public.users to authenticated;
    grant select(email) on public.users to anon;
    create policy cogentia_direct_session_only on public.users as restrictive for all to authenticated
      using ((auth.jwt()->>'client_id') is null) with check ((auth.jwt()->>'client_id') is null);
    insert into auth.users values ('${a}','a@example.invalid','{"display_name":"Alpha","role":"admin"}'),
      ('${b}','b@example.invalid','{"display_name":"Beta"}');
  `);
  await db.exec(await migration("20261229224850_restrict_legacy_user_profiles.sql"));
  await db.exec("set role anon");
  await assert.rejects(query("select email from public.users"),/permission denied/);
  await auth(a);
  assert.deepEqual(await query("select id,email,display_name,role from public.users"),[
    {id:a,email:"a@example.invalid",display_name:"Alpha",role:"user"}
  ]);
  assert.deepEqual(await query("select * from public.users where id=$1",[b]),[]);
  await assert.rejects(query("update public.users set role='admin' where id=$1",[a]),/permission denied/);
  await assert.rejects(query("update public.users set email='spoof@example.invalid' where id=$1",[a]),/permission denied/);
  await assert.rejects(query("insert into public.users(id,role) values($1,'admin') on conflict(id) do update set role=excluded.role",[a]),/permission denied/);
  await assert.rejects(query("update public.users set id=$1 where id=$2",[b,a]),/row-level security/);
  assert.deepEqual(await query("update public.users set display_name='Other' where id=$1 returning id",[b]),[]);
  const rows=await query("insert into public.users(id,display_name,metadata) values($1,'Alpha Updated','{\"bio\":\"test\"}') on conflict(id) do update set id=excluded.id,display_name=excluded.display_name,metadata=excluded.metadata returning display_name,role,email",[a]);
  assert.deepEqual(rows,[{display_name:"Alpha Updated",role:"user",email:"a@example.invalid"}]);
  await auth(a,{client_id:"delegated"});
  assert.deepEqual(await query("select * from public.users"),[]);
  await db.exec("reset role; set role service_role");
  assert.equal((await query("update public.users set role='admin' where id=$1 returning role",[a]))[0].role,"admin");
  assert.equal((await query("select count(*)::int as n from public.users"))[0].n,2);
  console.log("PASS private profiles, public denial, own read/upsert, role/email spoof denial, cross-account denial, delegated denial, trusted admin and signup trigger");
} finally { await db.close(); }
