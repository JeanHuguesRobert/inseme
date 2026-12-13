/** Operational head verification under the trusted SQLite append-only writer
 * contract. Not an independent full audit, nor protection from a DB owner
 * who bypasses the schema. Qualify the old prefix once, atomically with guards.
 */
const migration = "budget-append-only-v1";
const prefix = "LIKE 'execution-budget:%'";
const guards = {
  cop_budget_events_no_update_v1: `BEFORE UPDATE ON cop_events
 WHEN OLD.topic ${prefix} OR NEW.topic ${prefix}
 BEGIN SELECT RAISE(ABORT,'budget_append_only_update'); END`,
  cop_budget_events_no_delete_v1: `BEFORE DELETE ON cop_events
 WHEN OLD.topic ${prefix}
 BEGIN SELECT RAISE(ABORT,'budget_append_only_delete'); END`,
  // INSERT OR REPLACE can otherwise delete a conflicting row even when
  // recursive_triggers is OFF. Also prevent out-of-order budget inserts.
  cop_budget_events_no_replace_v1: `BEFORE INSERT ON cop_events
 WHEN EXISTS(SELECT 1 FROM cop_events WHERE event_id=NEW.event_id AND topic ${prefix})
 OR EXISTS(SELECT 1 FROM cop_events WHERE idem=NEW.idem AND topic ${prefix})
 OR (NEW.topic ${prefix} AND (
   NEW.seq <> COALESCE((SELECT MAX(seq) FROM cop_events WHERE topic=NEW.topic),0)+1
   OR NEW.seq <> COALESCE((SELECT seq FROM cop_topic_commitments WHERE topic=NEW.topic),0)+1))
 BEGIN SELECT RAISE(ABORT,'budget_append_only_insert'); END`,
  cop_budget_heads_no_delete_v1: `BEFORE DELETE ON cop_topic_commitments
 WHEN OLD.topic ${prefix}
 BEGIN SELECT RAISE(ABORT,'budget_append_only_head_delete'); END`,
  cop_budget_heads_advance_v1: `BEFORE UPDATE ON cop_topic_commitments
 WHEN (OLD.topic ${prefix} OR NEW.topic ${prefix}) AND (
 OLD.topic<>NEW.topic OR NEW.seq<>OLD.seq+1
 OR NEW.seq<>COALESCE((SELECT MAX(seq) FROM cop_events WHERE topic=NEW.topic),0)
 OR length(NEW.head)<>71 OR substr(NEW.head,1,7)<>'sha256:'
 OR substr(NEW.head,8) GLOB '*[^0-9a-f]*')
 BEGIN SELECT RAISE(ABORT,'budget_append_only_head_advance'); END`,
  cop_budget_heads_insert_v1: `BEFORE INSERT ON cop_topic_commitments
 WHEN NEW.topic ${prefix} AND (
 NEW.seq<>COALESCE((SELECT seq FROM cop_topic_commitments WHERE topic=NEW.topic),0)+1
 OR NEW.seq<>COALESCE((SELECT MAX(seq) FROM cop_events WHERE topic=NEW.topic),0)
 OR length(NEW.head)<>71 OR substr(NEW.head,1,7)<>'sha256:'
 OR substr(NEW.head,8) GLOB '*[^0-9a-f]*')
 BEGIN SELECT RAISE(ABORT,'budget_append_only_head_insert'); END`,
};
export function createAppendOnlyBudgetVerifier(db, auditTopic) {
  const marker = db.prepare("SELECT 1 FROM cop_store_migrations WHERE key=?");
  const schema = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'");
  const expected = Object.entries(guards).map(([name, body]) => [
    name,
    `CREATE TRIGGER ${name} ${body}`,
  ]);
  const guardsPresent = () => {
    const found = new Map(schema.all().map((r) => [r.name, r.sql]));
    return expected.every(([name, sql]) => found.get(name) === sql);
  };
  // Migration and full audit happen under the same writer lock. A failed
  // qualification creates neither the marker nor a partially trusted prefix.
  if (!marker.get(migration)) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!marker.get(migration)) {
        const topics = db
          .prepare(
            `SELECT topic FROM cop_topic_commitments WHERE topic ${prefix}
      UNION SELECT DISTINCT topic FROM cop_events WHERE topic ${prefix}`
          )
          .all();
        for (const { topic } of topics)
          if (auditTopic(topic).ok !== true) throw Error("budget_history_unverified");
        for (const [, sql] of expected) db.exec(sql);
        db.exec(
          "CREATE INDEX IF NOT EXISTS cop_budget_grant_topic_seq ON cop_events(topic,seq DESC) WHERE json_extract(envelope,'$.event_type')='ExecutionBudgetGrant'"
        );
        db.prepare("INSERT INTO cop_store_migrations(key) VALUES(?)").run(migration);
      }
      if (!guardsPresent()) throw Error("budget_history_guards_missing");
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (!guardsPresent()) throw Error("budget_history_guards_missing");
  const read = db.prepare(`SELECT c.seq,c.head,
   (SELECT MAX(seq) FROM cop_events WHERE topic=c.topic) AS tail
   FROM cop_topic_commitments c WHERE c.topic=?`);
  const grant = db.prepare(`SELECT envelope FROM cop_events WHERE topic=?
   AND json_extract(envelope,'$.event_type')='ExecutionBudgetGrant' ORDER BY seq DESC LIMIT 1`);
  return {
    verifyAppendOnlyBudgetHead(topic) {
      if (typeof topic !== "string" || !topic.startsWith("execution-budget:"))
        return { ok: false, code: "not_budget_topic" };
      // A read transaction gives the head and schema checks one snapshot.
      db.exec("BEGIN");
      try {
        if (!marker.get(migration) || !guardsPresent())
          return { ok: false, code: "budget_history_guards_missing" };
        const row = read.get(topic);
        const ok =
          !!row &&
          Number.isSafeInteger(row.seq) &&
          row.seq > 0 &&
          row.seq === row.tail &&
          /^sha256:[0-9a-f]{64}$/.test(row.head);
        return {
          ok,
          mode: "trusted_append_only_head",
          topic,
          seq: row?.seq ?? null,
          head: row?.head ?? null,
        };
      } finally {
        db.exec("ROLLBACK");
      }
    },
    lastBudgetGrant(topic) {
      const row = grant.get(topic);
      return row ? JSON.parse(row.envelope) : null;
    },
  };
}
