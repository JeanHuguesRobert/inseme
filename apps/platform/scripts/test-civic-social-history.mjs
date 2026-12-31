import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");

test("historical social import preserves facts, public reads, existing Tasks and isolation", async () => {
  const db = new PGlite();
  const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const a = id(1),
    b = id(2),
    g = id(3),
    p = id(4),
    c = id(5),
    u = id(6);
  const date = "2025-11-01T10:00:00Z";
  const common = { created_at: date, updated_at: date };
  const entry = (source, visibility) => ({ source, ...(visibility ? { visibility } : {}) });
  const source = {
    groups: [
      entry(
        { id: g, name: "Historic", created_by: u, metadata: { groupType: "mission" }, ...common },
        "public"
      ),
    ],
    posts: [
      entry(
        { id: p, author_id: u, content: "Historic post", metadata: { groupId: g }, ...common },
        "public"
      ),
    ],
    group_members: [
      entry({
        group_id: g,
        user_id: u,
        metadata: { role: "admin", status: "confirmed" },
        ...common,
      }),
    ],
    comments: [
      entry({
        id: c,
        post_id: p,
        user_id: u,
        content: "Historic comment",
        metadata: {},
        ...common,
      }),
    ],
    reactions: [
      entry({
        id: id(7),
        user_id: u,
        target_type: "comment",
        target_id: c,
        emoji: "👍",
        metadata: {},
        created_at: date,
      }),
    ],
    content_subscriptions: [
      entry({ id: id(8), user_id: u, content_type: "post", content_id: p, created_at: date }),
    ],
  };
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const imp = async (scope, data = source) =>
    (
      await q("select public.civic_social_import($1,'survey-fixture',$2) as result", [scope, data])
    )[0].result;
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
      grant select on public.instances to authenticated,anon,service_role;
      insert into public.instances values ('${a}','civic','collective','active','{}'),('${b}','civic','collective','active','{}');
    `);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const suffix of [
      "_civic_situated_memberships.sql",
      "_exclude_shared_guest_from_civic_memberships.sql",
      "_civic_scoped_groups_posts.sql",
      "_civic_tasks_creation.sql",
      "_civic_social_history.sql",
    ]) {
      const files = (await readdir(dir)).filter((n) => n.endsWith(suffix));
      assert.equal(files.length, 1);
      await db.exec(await readFile(new URL(files[0], dir), "utf8"));
    }
    await db.exec("set role service_role");
    const counts = Object.fromEntries(Object.keys(source).map((k) => [k, 1]));
    assert.deepEqual(await imp(a), counts);
    assert.deepEqual(await imp(a), counts);
    assert.deepEqual(
      (await q("select source_row from groups"))[0].source_row,
      source.groups[0].source
    );
    assert.deepEqual((await q("select source_row,metadata,user_id from group_members"))[0], {
      source_row: source.group_members[0].source,
      metadata: { status: "historical" },
      user_id: null,
    });
    assert.equal((await q("select created_by from groups"))[0].created_by, null);
    assert.equal((await q("select author_id from posts"))[0].author_id, null);
    await assert.rejects(imp(b), /social_source_conflict/);
    await assert.rejects(
      imp(a, {
        ...source,
        groups: [entry({ ...source.groups[0].source, name: "Changed" }, "public")],
      }),
      /social_source_conflict/
    );
    await assert.rejects(
      imp(b, {
        ...Object.fromEntries(Object.keys(source).map((k) => [k, []])),
        comments: [entry({ ...source.comments[0].source, id: id(9) })],
      }),
      /foreign key/
    );
    await q("update posts set content='Edited' where id=$1", [p]);
    assert.deepEqual(await imp(a), counts);
    assert.equal((await q("select content from posts"))[0].content, "Edited");
    await db.exec("reset role; set role anon");
    assert.equal(
      (await q("select content from posts where instance_id=$1", [a]))[0].content,
      "Edited"
    );
    assert.equal(
      (await q("select content from comments where instance_id=$1", [a]))[0].content,
      "Historic comment"
    );
    assert.equal((await q("select emoji from reactions where instance_id=$1", [a]))[0].emoji, "👍");
    assert.equal((await q("select id from posts where instance_id=$1", [b])).length, 0);
    await assert.rejects(q("select source_row from groups"), /permission denied/);
    await assert.rejects(q("select user_id from comments"), /permission denied/);
    await assert.rejects(q("select id from content_subscriptions"), /permission denied/);
    await assert.rejects(imp(a), /permission denied/);
    await db.exec("reset role; set role service_role");
    await q("update groups set visibility='private' where id=$1", [g]);
    await db.exec("reset role; set role anon");
    assert.equal((await q("select id from posts")).length, 0);
    assert.equal((await q("select id from comments")).length, 0);
    assert.equal((await q("select id from reactions")).length, 0);
  } finally {
    await db.close();
  }
});
