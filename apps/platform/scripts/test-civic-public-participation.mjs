/** Public participation on the existing membership, using real PostgreSQL in PGlite. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-0000-0000-000000000001";
const b = "10000000-0000-0000-0000-000000000002";
const guest = "10000000-0000-0000-0000-000000000003";
const local = "20000000-0000-0000-0000-000000000001";
const national = "20000000-0000-0000-0000-000000000002";
const personal = "20000000-0000-0000-0000-000000000003";
const archived = "20000000-0000-0000-0000-000000000004";
const documentary = "20000000-0000-0000-0000-000000000005";
const version = "platform-public-v1";
const email = "camille@example.invalid";
const nextEmail = "camille-new@example.invalid";
const query = async (q, p = []) => (await db.query(q, p)).rows;
const auth = async (id, claims = {}) => {
  await db.exec("reset role; set role authenticated");
  await query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, ...claims }),
  ]);
};
const publish = (instance, address = email, terms = version, name = "Camille Test") =>
  query("select public.civic_set_public_participation($1,'publish',$2,$3,$4)", [
    instance,
    name,
    address,
    terms,
  ]);
const withdraw = (instance) =>
  query("select public.civic_set_public_participation($1,'withdraw')", [instance]);
const directory = (instance) => query("select * from public.civic_public_users($1)", [instance]);
const attribution = (instance) =>
  query("select * from public.civic_contribution_attribution($1)", [instance]);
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
    grant select on public.instances to authenticated,anon;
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
  // Existing membership precedes the public terms and is not automatically public.
  await auth(a, { email });
  await query(
    "insert into public.civic_memberships(instance_id,declared_name) values($1,'Historic')",
    [local]
  );
  const [before] = await query("select id from public.civic_memberships");
  await db.exec("reset role");
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261230224537_civic_public_participation.sql",
        import.meta.url
      ),
      "utf8"
    )
  );
  await auth(a, { email });
  assert.deepEqual(await attribution(local), []);
  assert.deepEqual(await directory(local), []);
  await assert.rejects(
    query("insert into public.civic_memberships(instance_id,declared_name) values($1,'Bypass')", [
      national,
    ]),
    /permission denied/
  );
  await assert.rejects(publish(local, email, null), /explicit_public_participation_required/);
  await assert.rejects(publish(local, "other@example.invalid"), /confirmed_email_required/);
  await assert.rejects(publish(personal), /civic_instance_required/);
  await assert.rejects(publish(archived), /civic_instance_required/);
  await assert.rejects(publish(documentary), /civic_instance_required/);
  await publish(local);
  const [member] = await query("select * from public.civic_memberships where instance_id=$1", [
    local,
  ]);
  assert.equal(member.id, before.id);
  const first = await directory(local);
  assert.deepEqual(first, [
    {
      instance_id: local,
      user_id: a,
      membership_ref: "membership:" + member.id,
      subject_ref: member.subject_ref,
      declared_name: "Camille Test",
      email,
    },
  ]);
  assert.equal((await attribution(local)).length, 1);
  assert.deepEqual(await directory(national), []);
  await publish(local);
  assert.equal(
    (
      await query("select public_terms_accepted_at from public.civic_memberships")
    )[0].public_terms_accepted_at.toISOString(),
    member.public_terms_accepted_at.toISOString()
  );
  await db.exec("reset role; set role anon");
  assert.deepEqual(await directory(local), first);
  await assert.rejects(query("select * from public.users"), /permission denied/);
  await assert.rejects(query("select * from public.civic_memberships"), /permission denied/);
  await assert.rejects(publish(national), /permission denied/);
  await auth(b, { email: "b@example.invalid" });
  assert.deepEqual(await directory(local), first);
  assert.deepEqual(await attribution(local), []);
  await assert.rejects(publish(local, "b@example.invalid"), /confirmed_email_required/);
  await withdraw(local);
  assert.deepEqual(await directory(local), first);
  await auth(guest, { email: "anonymous@lepp.com" });
  await assert.rejects(publish(local, "anonymous@lepp.com"), /human_session_required/);
  await auth(a, { email, client_id: "delegated" });
  assert.deepEqual(await attribution(local), []);
  await assert.rejects(publish(national), /human_session_required/);
  await auth(a, { email, is_anonymous: true });
  assert.deepEqual(await attribution(local), []);
  await assert.rejects(publish(national), /human_session_required/);
  await auth(a, { email });
  await publish(national);
  assert.equal((await directory(national)).length, 1);
  await withdraw(local);
  assert.deepEqual(await directory(local), []);
  assert.deepEqual(await attribution(local), []);
  assert.equal((await attribution(national)).length, 1);
  const [inactive] = await query("select * from public.civic_memberships where instance_id=$1", [
    local,
  ]);
  assert.equal(inactive.public_email, null);
  assert.ok(inactive.public_terms_withdrawn_at);
  assert.deepEqual(
    (await query("select public.civic_personal_twin_link($1) as link", [local]))[0].link,
    { status: "membership_required" }
  );
  await publish(local);
  assert.equal((await directory(local))[0].membership_ref, first[0].membership_ref);
  await db.exec("reset role");
  await query("update auth.users set email=$2 where id=$1", [a, nextEmail]);
  await auth(a, { email: nextEmail });
  assert.deepEqual(await directory(local), []);
  assert.deepEqual(await directory(national), []);
  await publish(local, nextEmail);
  assert.equal((await directory(local))[0].email, nextEmail);
  await db.exec("reset role");
  await query(
    "update public.civic_memberships set status='suspended' where instance_id=$1 and account_id=$2",
    [local, a]
  );
  await auth(a, { email: nextEmail });
  assert.deepEqual(await directory(local), []);
  await assert.rejects(publish(local, nextEmail), /membership_inactive/);
  await withdraw(local);
  console.log(
    "PASS public terms, actual confirmed email, public directory, preserved membership, no bypass, anonymous/delegated rejection, withdrawal, address change, suspension, instance isolation"
  );
} finally {
  await db.close();
}
