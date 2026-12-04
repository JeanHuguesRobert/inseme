import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createNodeSqliteConnection } from "../../sqlite/node-sqlite.js";
import { createNodeSqliteStorage } from "../../../sqliteStorage.js";

test("native connection: bindings, results, commit and rollback", async () => {
  const c = await createNodeSqliteConnection({ uri: ":memory:" });
  try {
    await c.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
    assert.deepEqual(await c.run("INSERT INTO t(name) VALUES (?)", ["one"]), {
      rowsAffected: 1,
      lastInsertId: 1,
    });
    assert.deepEqual(await c.get("SELECT * FROM t WHERE id=?", 1), { id: 1, name: "one" });
    assert.equal(await c.get("SELECT * FROM t WHERE id=?", 2), undefined);
    await c.transaction(async (t) => {
      await t.run("INSERT INTO t(name) VALUES (:name)", { name: "two" });
    });
    await assert.rejects(
      c.transaction(async (t) => {
        await t.run("INSERT INTO t(name) VALUES (?)", ["three"]);
        throw Error("abort");
      }),
      /abort/
    );
    assert.deepEqual(await c.all("SELECT name FROM t ORDER BY id"), [
      { name: "one" },
      { name: "two" },
    ]);
  } finally {
    await c.close();
  }
});

test("native storage initializes synchronously and reopens existing file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cop-native-sqlite-"));
  const filename = join(dir, "cop_kernel.db");
  const options = {
    filename,
    ERROR_CODES: { DB_ERROR: "db", NOT_FOUND: "missing", OPTIMISTIC_LOCK_FAIL: "lock" },
  };
  let s;
  try {
    s = createNodeSqliteStorage(options);
    assert.equal(
      (
        await s.logicalAgents.upsert({
          logical_agent_id: "a",
          logical_agent_name: "agent",
          status: "ready",
        })
      ).ok,
      true
    );
    assert.equal((await s.tasks.upsert({ id: "t", status: "ready" })).ok, true);
    assert.equal((await s.tasks.update("t", { version: 1, status: "done" })).ok, true);
    assert.equal((await s.tasks.update("t", { version: 1, status: "wrong" })).code, "lock");
    assert.equal(
      (await s.steps.upsert({ id: "s", task_id: "t", status: "done", output: "ok" })).ok,
      true
    );
    assert.equal((await s.events.insert({ type: "test", payload: { ok: true } })).ok, true);
    await s.close();
    s = null;
    const old = new DatabaseSync(filename);
    assert.equal(old.prepare("SELECT version FROM schema_version").get().version, 1);
    old.close();
    s = createNodeSqliteStorage(options);
    assert.equal((await s.logicalAgents.getById("a")).identity.logical_agent_name, "agent");
    assert.equal((await s.tasks.get("t")).task.status, "done");
    assert.equal((await s.steps.listByTask("t")).steps.length, 1);
    await s.clearCache();
    assert.equal((await s.tasks.get("t")).ok, false);
  } finally {
    if (s) await s.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
