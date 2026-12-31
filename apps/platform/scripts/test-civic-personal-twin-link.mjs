import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-0000-0000-000000000001";
const b = "10000000-0000-0000-0000-000000000002";
const c = "10000000-0000-0000-0000-000000000003";
const local = "20000000-0000-0000-0000-000000000001";
const national = "20000000-0000-0000-0000-000000000002";
const twin = "20000000-0000-0000-0000-000000000003";
const other = "20000000-0000-0000-0000-000000000004";
const documentary = "20000000-0000-0000-0000-000000000005";
const provisional = "20000000-0000-0000-0000-000000000006";
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const auth = async (id, claims = {}) => {
  await db.exec("reset role; set role authenticated");
  await q("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, ...claims }),
  ]);
};
const link = async (instance, action = "get", target = null) =>
  (
    await q("select public.civic_personal_twin_link($1,$2,$3) as result", [
      instance,
      action,
      target,
    ])
  )[0].result;
const publish = (instance, email = "a@example.invalid") =>
  q(
    "select public.civic_set_public_participation($1,'publish','Camille Test',$2,'platform-public-v1')",
    [instance, email]
  );
const withdraw = (instance) =>
  q("select public.civic_set_public_participation($1,'withdraw')", [instance]);
const attribution = (instance) =>
  q("select * from public.civic_contribution_attribution($1)", [instance]);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
      is_anonymous boolean default false,deleted_at timestamptz,banned_until timestamptz);
    create table public.users(id uuid primary key,email text,role text default 'user');
    create table public.instances(id uuid primary key, deployment_kind text,subject_kind text,status text,
      metadata jsonb default '{}',principal_id uuid,subject_ref text,subject_root_ref text,canonical_slug text);
    create table public.instance_config(instance_id uuid,key text,value text,is_public boolean,is_secret boolean);
    grant select on public.instances to authenticated,anon;
    insert into auth.users(id,email,email_confirmed_at,is_anonymous) values ('${a}','a@example.invalid',now(),false),
      ('${b}','b@example.invalid',now(),false),('${c}','c@example.invalid',null,false);
    insert into public.users(id,email) select id,email from auth.users;
    insert into public.instances values
      ('${local}','civic','collective','provisional','{}',null,'subject:local','twin:local','local'),
      ('${national}','civic','collective','provisional','{}',null,'subject:national','twin:national','national'),
      ('${twin}','personal','living_person','autonomous','{}','${a}','subject:a','twin:a','a'),
      ('${other}','personal','living_person','claimed','{}','${b}','subject:b','twin:b','b'),
      ('${documentary}','personal','living_person','claimed','{"documentary_only":true}','${a}','subject:d','twin:d','d'),
      ('${provisional}','personal','living_person','provisional','{}','${a}','subject:p','twin:p','p');
    insert into public.instance_config values ('${twin}','app_url','https://a.example.invalid',true,false),
      ('${other}','app_url','https://private.example.invalid',false,true);
  `);
  for (const migration of [
    "20261229220305_civic_situated_memberships.sql",
    "20261229220818_civic_personal_twin_link.sql",
    "20261229225119_exclude_shared_guest_from_civic_memberships.sql",
  ]) {
    await db.exec(
      await readFile(new URL("../supabase/migrations/" + migration, import.meta.url), "utf8")
    );
  }
  await auth(a);
  assert.equal((await link(local)).status, "membership_required");
  // An old declaration and link are not evidence of acceptance of public participation.
  await q(
    "insert into public.civic_memberships(instance_id,declared_name) values($1,'Camille Test')",
    [local]
  );
  const legacy = await link(local, "associate", twin);
  assert.equal(legacy.status, "verified");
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
  await auth(a);
  for (const action of ["get", "candidates", "associate"]) {
    assert.equal(
      (await link(local, action, action === "associate" ? twin : null)).status,
      "membership_required"
    );
  }
  assert.deepEqual(await attribution(local), []);
  assert.equal((await link(local, "revoke")).status, "unlinked");
  await publish(local);
  await publish(national);
  const before = await attribution(local);
  assert.equal((await link(local)).status, "unlinked");
  assert.deepEqual(await link(local, "candidates"), {
    status: "candidates",
    instances: [
      {
        personal_instance_id: twin,
        canonical_slug: "a",
        twin_root_ref: "twin:a",
        canonical_url: "https://a.example.invalid",
      },
    ],
  });
  for (const target of [
    other,
    documentary,
    provisional,
    local,
    "20000000-0000-0000-0000-000000000099",
  ]) {
    assert.equal((await link(local, "associate", target)).status, "verification_required");
    assert.equal((await link(local)).status, "unlinked");
  }
  const first = await link(local, "associate", twin);
  assert.equal(first.status, "verified");
  assert.equal(first.verification_method, "same_confirmed_auth_account");
  assert.equal(first.twin_root_ref, "twin:a");
  assert.equal(first.canonical_url, "https://a.example.invalid");
  assert.deepEqual(await link(local, "associate", twin), first);
  assert.deepEqual(await link(local), first);
  assert.equal((await link(national)).status, "unlinked");
  const second = await link(national, "associate", twin);
  assert.notEqual(first.link_id, second.link_id);
  assert.deepEqual(await attribution(local), before);
  // Withdrawal gates link access but does not silently delete the declaration
  // or make a separate political/identity decision on behalf of the member.
  await withdraw(local);
  assert.deepEqual(await attribution(local), []);
  for (const action of ["get", "candidates", "associate"]) {
    assert.equal(
      (await link(local, action, action === "associate" ? twin : null)).status,
      "membership_required"
    );
  }
  assert.deepEqual(await link(national), second);
  await publish(local);
  assert.deepEqual(await link(local), first);
  await withdraw(local);
  assert.equal((await link(local, "revoke")).status, "unlinked");
  await publish(local);
  assert.equal((await link(local)).status, "unlinked");
  const current = await link(local, "associate", twin);
  assert.notEqual(current.link_id, first.link_id);
  await assert.rejects(q("select * from civic_identity.personal_twin_links"), /permission denied/);
  await assert.rejects(q("select email from auth.users"), /permission denied/);
  await auth(b);
  await publish(local, "b@example.invalid");
  assert.equal((await link(local)).status, "unlinked");
  assert.equal((await link(local, "associate", twin)).status, "verification_required");
  assert.deepEqual(
    (await link(local, "candidates")).instances.map((i) => i.personal_instance_id),
    [other]
  );
  assert.equal((await link(local, "associate", other)).canonical_url, null);
  await auth(a, { client_id: "delegated" });
  await assert.rejects(link(local), /human_session_required/);
  await auth(a, { is_anonymous: true });
  await assert.rejects(link(local), /human_session_required/);
  await db.exec("reset role; set role anon");
  await assert.rejects(link(local), /permission denied/);
  await db.exec("reset role; set role service_role");
  await assert.rejects(link(local), /permission denied/);
  await db.exec("reset role");
  await q("update public.instances set principal_id=$1 where id=$2", [b, twin]);
  await auth(a);
  assert.equal((await link(local)).status, "verification_required");
  assert.equal((await link(local, "associate", twin)).status, "verification_required");
  await db.exec("reset role");
  await q("update public.instances set principal_id=$1 where id=$2", [a, twin]);
  await q("update auth.users set email_confirmed_at=null where id=$1", [a]);
  await auth(a);
  assert.equal((await link(local)).status, "membership_required");
  assert.equal((await link(local, "associate", twin)).status, "membership_required");
  assert.equal((await link(local, "candidates")).status, "membership_required");
  await db.exec("reset role");
  await q(
    "update auth.users set email_confirmed_at=now(),email='new@example.invalid' where id=$1",
    [a]
  );
  await auth(a);
  assert.equal((await link(local)).status, "membership_required");
  assert.equal((await link(national)).status, "membership_required");
  await publish(local, "new@example.invalid");
  assert.deepEqual(await link(local), current);
  assert.equal((await link(national)).status, "membership_required");
  await publish(national, "new@example.invalid");
  assert.deepEqual(await link(national), second);
  assert.deepEqual(await attribution(local), before);
  assert.equal((await link(local, "revoke")).status, "unlinked");
  assert.equal((await link(local, "revoke")).status, "unlinked");
  assert.deepEqual(await link(national), second);
  const replacement = await link(local, "associate", twin);
  assert.notEqual(replacement.link_id, first.link_id);
  await db.exec("reset role");
  await q(
    "update public.civic_memberships set status='revoked' where instance_id=$1 and account_id=$2",
    [local, a]
  );
  await auth(a);
  assert.equal((await link(local)).status, "membership_required");
  assert.equal((await link(local, "revoke")).status, "unlinked");
  assert.deepEqual(await link(national), second);
  await db.exec("reset role");
  const history = await q(
    "select id,revoked_at from civic_identity.personal_twin_links where id=any($1::uuid[])",
    [[legacy.link_id, first.link_id, current.link_id, replacement.link_id]]
  );
  assert.equal(history.length, 4);
  assert.ok(history.every((row) => row.revoked_at));
  console.log(
    "PASS association facultative, deux adhésions indépendantes, contrôle du compte confirmé, refus des autres Twins et des documentaires, confidentialité, idempotence, dérive de preuve, révocation et historique, attribution inchangée, participation publique requise, retrait/réinscription et changement d’adresse confirmée par instance"
  );
} finally {
  await db.close();
}
