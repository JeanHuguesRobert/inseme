import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");

test("historical mission, project and task creation: situated attribution, exact replay and membership", async () => {
  const db = new PGlite();
  const a = "10000000-0000-4000-8000-000000000001",
    b = "10000000-0000-4000-8000-000000000002";
  const u = "20000000-0000-4000-8000-000000000001",
    v = "20000000-0000-4000-8000-000000000002";
  const id = (n) => "30000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const rows = async (q, p = []) => (await db.query(q, p)).rows;
  const as = async (account, claims = {}) => {
    await db.exec("reset role; set role authenticated");
    await rows("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: account, ...claims }),
    ]);
  };
  const declare = (i, name) =>
    rows("insert into public.civic_memberships(instance_id,declared_name) values($1,$2)", [
      i,
      name,
    ]);
  const create = async (i, k, n, parent, data) =>
    Object.values(
      (
        await rows("select public.civic_tasks_create($1,$2,$3,$4,$5)", [i, id(n), k, parent, data])
      )[0]
    )[0];
  const mission = { title: "Mission fixture", description: "Description", tags: ["terrain"] };
  const project = { title: "Projet fixture", workflow_states: ["todo", "done"] };
  const task = {
    title: "Tâche fixture",
    description: "Corps",
    status: "todo",
    priority: "medium",
    labels: ["terrain"],
  };
  try {
    await db.exec(`
     create role anon; create role authenticated; create role service_role bypassrls;
     create schema auth;
     create function auth.jwt() returns jsonb language sql stable as
       $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
     create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
     grant usage on schema auth to authenticated,anon;
     create table auth.users(id uuid primary key);
     create table public.users(id uuid primary key references auth.users);
     create table public.instances(id uuid primary key,deployment_kind text,subject_kind text,status text,metadata jsonb default '{}');
     grant select on public.instances to authenticated,anon;
     insert into auth.users values ('${u}'),('${v}');
     insert into public.users values ('${u}'),('${v}');
     insert into public.instances values ('${a}','civic','collective','provisional','{}'),('${b}','civic','collective','provisional','{}');
   `);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const suffix of [
      "_civic_situated_memberships.sql",
      "_exclude_shared_guest_from_civic_memberships.sql",
      "_civic_scoped_groups_posts.sql",
      "_civic_tasks_creation.sql",
    ]) {
      const files = (await readdir(dir)).filter((n) => n.endsWith(suffix));
      assert.equal(files.length, 1);
      await db.exec(await readFile(new URL(files[0], dir), "utf8"));
    }
    await as(u);
    await assert.rejects(create(a, "mission", 1, null, mission), /situated_membership_required/);
    await declare(a, "Camille fixture");
    await declare(b, "Camille autre instance");
    const m = await create(a, "mission", 1, null, mission);
    assert.equal(m.id, id(1));
    assert.deepEqual(await create(a, "mission", 1, null, mission), m);
    await assert.rejects(
      create(a, "mission", 1, null, { ...mission, title: "Changed" }),
      /creation_conflict/
    );
    await assert.rejects(create(b, "mission", 1, null, mission), /creation_conflict/);
    await assert.rejects(create(b, "task_project", 2, id(1), project), /parent_unavailable/);
    const p = await create(a, "task_project", 2, id(1), project);
    assert.equal(p.id, id(2));
    await assert.rejects(
      create(a, "task", 3, id(2), { ...task, status: "review" }),
      /invalid_task_state/
    );
    const t = await create(a, "task", 3, id(2), task);
    assert.deepEqual(await create(a, "task", 3, id(2), task), t);
    await assert.rejects(create(a, "task", 4, id(1), task), /parent_unavailable/);
    await assert.rejects(
      create(a, "task", 4, id(2), { ...task, author_id: v }),
      /invalid_creation_fields/
    );
    await assert.rejects(
      create(a, "mission", 4, null, { ...mission, tags: { bad: true } }),
      /invalid_creation_values/
    );
    const g = await rows("select id,metadata from public.groups where instance_id=$1 order by id", [
      a,
    ]);
    assert.equal(g.length, 2);
    assert.equal(g[0].metadata.creation_attribution.declared_name, "Camille fixture");
    assert.equal(g[1].metadata.linked_mission_id, id(1));
    const post = (
      await rows("select id,metadata,content from public.posts where instance_id=$1", [a])
    )[0];
    assert.equal(post.content, "# Tâche fixture\n\nCorps");
    assert.equal(post.metadata.group_id, id(2));
    await assert.rejects(rows("select created_by from public.groups"), /permission denied/);
    await assert.rejects(rows("select * from public.group_members"), /permission denied/);
    await as(v, { user_metadata: { role: "admin" } });
    await declare(a, "Autre fixture");
    await assert.rejects(create(a, "task", 5, id(2), task), /project_membership_required/);
    await assert.rejects(create(a, "mission", 1, null, mission), /creation_conflict/);
    await as(u, { is_anonymous: true });
    await assert.rejects(create(a, "mission", 5, null, mission), /situated_membership_required/);
    await as(u, { email: "anonymous@lepp.com" });
    await assert.rejects(create(a, "mission", 5, null, mission), /situated_membership_required/);
    await as(u, { client_id: "delegated" });
    await assert.rejects(create(a, "mission", 5, null, mission), /situated_membership_required/);
    await db.exec("reset role; set role anon");
    await assert.rejects(create(a, "mission", 5, null, mission), /permission denied/);
    await db.exec("reset role");
    assert.deepEqual(
      (
        await rows("select metadata->>'role' as role from public.group_members order by group_id")
      ).map((r) => r.role),
      ["organizer", "admin"]
    );
    // A replay never restores old content or membership.
    await rows("update public.groups set name='Revised' where id=$1", [id(1)]);
    await as(u);
    assert.deepEqual(await create(a, "mission", 1, null, mission), m);
    assert.equal(
      (await rows("select name from public.groups where id=$1", [id(1)]))[0].name,
      "Revised"
    );
    await db.exec("reset role");
    await rows(
      "update public.civic_memberships set status='revoked' where instance_id=$1 and account_id=$2",
      [a, u]
    );
    await as(u);
    await assert.rejects(create(a, "mission", 5, null, mission), /situated_membership_required/);
    assert.equal((await create(b, "mission", 6, null, mission)).instance_id, b);
  } finally {
    await db.close();
  }
});
