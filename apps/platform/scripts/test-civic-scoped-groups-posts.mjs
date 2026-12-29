import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const u = "20000000-0000-4000-8000-000000000001";
const g = "30000000-0000-4000-8000-000000000001";
const gb = "30000000-0000-4000-8000-000000000002";
const privateGroup = "30000000-0000-4000-8000-000000000003";
const mission = "30000000-0000-4000-8000-000000000004";
const deletedGroup = "30000000-0000-4000-8000-000000000005";
const ordinaryGroup = "30000000-0000-4000-8000-000000000006";
try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(
    "create table public.instances (id uuid primary key); create table public.users (id uuid primary key);"
  );
  await db.query("insert into public.instances values ($1),($2)", [a, b]);
  await db.query("insert into public.users values ($1)", [u]);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((n) => n.endsWith("_civic_scoped_groups_posts.sql"));
  assert.equal(files.length, 1);
  await db.exec(await readFile(new URL(files[0], dir), "utf8"));
  await db.exec("set role service_role");
  async function addGroup(id, instance, metadata, visibility = "public") {
    await db.query(
      "insert into public.groups(id,instance_id,name,created_by,metadata,visibility) values($1,$2,'Fixture',$3,$4,$5)",
      [id, instance, u, metadata, visibility]
    );
  }
  async function addTask(
    instance,
    group,
    content,
    visibility = "public",
    metadata = { type: "task", group_id: group }
  ) {
    await db.query(
      "insert into public.posts(instance_id,group_id,author_id,content,metadata,visibility) values($1,$2,$3,$4,$5,$6)",
      [instance, group, u, content, metadata, visibility]
    );
  }
  await addGroup(g, a, {
    type: "task_project",
    linked_mission_id: mission,
    extra: { preserved: true },
  });
  await addGroup(gb, b, { type: "task_project" });
  await addGroup(privateGroup, a, { type: "task_project" }, "private");
  await addGroup(mission, a, { type: "mission" });
  await addGroup(deletedGroup, a, { type: "task_project", isDeleted: true });
  await addGroup(ordinaryGroup, a, { type: "group" });
  await addTask(a, g, "Visible");
  await addTask(a, g, "Private task", "private");
  await addTask(a, privateGroup, "Private parent");
  await addTask(a, deletedGroup, "Deleted parent");
  await addTask(a, g, "Deleted task", "public", { type: "task", group_id: g, isDeleted: true });
  await addTask(b, gb, "Other collective");
  await assert.rejects(addTask(b, g, "Cross collective"), /foreign key/);
  await assert.rejects(
    addTask(a, g, "Inconsistent group", "public", { type: "task", group_id: gb }),
    /check constraint/
  );
  await assert.rejects(
    addTask(a, null, "Missing group", "public", { type: "task" }),
    /check constraint/
  );
  await db.exec("reset role");
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    const groups = await db.query(
      "select id,metadata from public.groups where instance_id=$1 order by id",
      [a]
    );
    assert.deepEqual(
      groups.rows.map((x) => x.id),
      [g, mission]
    );
    assert.deepEqual(groups.rows[0].metadata.extra, { preserved: true });
    const tasks = await db.query(
      "select content from public.posts where instance_id=$1 order by content",
      [a]
    );
    assert.deepEqual(
      tasks.rows.map((x) => x.content),
      ["Visible"]
    );
    const other = await db.query("select content from public.posts where instance_id=$1", [b]);
    assert.deepEqual(
      other.rows.map((x) => x.content),
      ["Other collective"]
    );
    await assert.rejects(db.query("select author_id from public.posts"), /permission denied/);
    await assert.rejects(db.query("select created_by from public.groups"), /permission denied/);
    await assert.rejects(
      db.query("update public.groups set visibility='public' where id=$1", [privateGroup]),
      /permission denied/
    );
    await assert.rejects(
      db.query(
        "insert into public.posts(instance_id,group_id,author_id,content) values($1,$2,$3,'unauthorized')",
        [a, g, u]
      ),
      /permission denied/
    );
    await db.exec("reset role");
  }
  console.log(
    "PASS PostgreSQL fixture: public situated reads, private/deleted parents and tasks, foreign-key isolation, metadata fidelity, author column and write denial"
  );
} finally {
  await db.close();
}
