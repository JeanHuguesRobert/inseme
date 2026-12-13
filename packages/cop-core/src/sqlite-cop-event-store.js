/** Local synchronous COP event store for Node 22+; uses experimental node:sqlite.
 * Each append is a SQLite transaction with unique topic/sequence and idempotency.
 * Intended for isolated pilot tests; do not deploy as a production service without review.
 */
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { createSqliteBudgetProjection } from "./sqlite-budget-projection.js";
import { createCopEventEnvelope, validateCopEventEnvelope } from "./cop-event-envelope.js";
import { validateFractalogActRecord, FRACTALOG_ACT_RECORD_SCHEMA } from "./fractalog.js";

export function createSqliteCopEventStore(filename) {
  const db = new DatabaseSync(filename, { timeout: 5000 });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS cop_events (
      event_id TEXT PRIMARY KEY, topic TEXT NOT NULL, seq INTEGER NOT NULL,
      idem TEXT UNIQUE, envelope TEXT NOT NULL,
      UNIQUE(topic, seq)
    );`);
  db.exec(`CREATE TABLE IF NOT EXISTS cop_topic_commitments (
    topic TEXT PRIMARY KEY, seq INTEGER NOT NULL, head TEXT NOT NULL,
    recorded_at TEXT NOT NULL
  );`);
  const readHead = db.prepare(
    "SELECT seq,head,recorded_at FROM cop_topic_commitments WHERE topic=?"
  );
  const upsertHead = db.prepare(
    "INSERT INTO cop_topic_commitments(topic,seq,head,recorded_at) VALUES (?,?,?,?) ON CONFLICT(topic) DO UPDATE SET seq=excluded.seq,head=excluded.head,recorded_at=excluded.recorded_at"
  );
  db.exec(`CREATE TABLE IF NOT EXISTS cop_store_migrations (key TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS cop_sealed_budget_topics (topic TEXT PRIMARY KEY);`);
  const migrated = db.prepare("SELECT 1 FROM cop_store_migrations WHERE key=?");
  const markMigrated = db.prepare("INSERT INTO cop_store_migrations(key) VALUES(?)");
  if (!migrated.get("topic-commitments-and-seals-v1")) {
    const missingTopics = db
      .prepare(
        `SELECT DISTINCT e.topic FROM cop_events e
      LEFT JOIN cop_topic_commitments c ON c.topic=e.topic WHERE c.topic IS NULL`
      )
      .all();
    const migrationRows = db.prepare("SELECT envelope FROM cop_events WHERE topic=? ORDER BY seq");
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const { topic } of missingTopics) {
        let head = "",
          seq = 0,
          recordedAt = "";
        for (const { envelope } of migrationRows.all(topic)) {
          const event = JSON.parse(envelope);
          head = `sha256:${createHash("sha256").update(head).update(envelope).digest("hex")}`;
          seq = event.topic.seq;
          recordedAt = event.time?.recorded_at || event.time?.occurred_at || "";
        }
        upsertHead.run(topic, seq, head, recordedAt);
      }
      db.exec(`INSERT OR IGNORE INTO cop_sealed_budget_topics(topic)
        SELECT DISTINCT topic FROM cop_events WHERE topic LIKE 'execution-budget:%'
        AND json_extract(envelope,'$.event_type')='ExecutionBudgetSeal'`);
      markMigrated.run("topic-commitments-and-seals-v1");
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const budgetProjection = createSqliteBudgetProjection(db, (topic) => readHead.get(topic));
  const byIdem = db.prepare("SELECT envelope FROM cop_events WHERE idem=?");
  const nextSeq = db.prepare("SELECT COALESCE(MAX(seq),0)+1 AS n FROM cop_events WHERE topic=?");
  const insert = db.prepare(
    "INSERT INTO cop_events(event_id,topic,seq,idem,envelope) VALUES (?,?,?,?,?)"
  );
  const topicRows = db.prepare("SELECT envelope FROM cop_events WHERE topic=? ORDER BY seq");
  const allRows = db.prepare("SELECT envelope FROM cop_events ORDER BY topic,seq");
  // Index only authority-bearing envelopes. Do not infer identity from topic
  // names: legacy declarations and controls may use arbitrary topics.
  // These are SQLite-derived indexes, not a second authority projection.
  const mandatePredicate = `(json_extract(envelope,'$.payload.kind') IN
    ('MandateDeclaration','MandateControl','MandateGranted')
    OR json_extract(envelope,'$.payload.artifactType')='identity/mandate'
    OR json_extract(envelope,'$.event_type')='MandateGranted')`;
  const mandateFields = [
    ["cop_mandate_payload_id", "$.payload.mandate_id"],
    ["cop_mandate_payload_ref", "$.payload.mandate_ref"],
    ["cop_mandate_envelope_ref", "$.mandate_ref"],
  ];
  for (const [index, field] of mandateFields)
    db.exec(`CREATE INDEX IF NOT EXISTS ${index}
      ON cop_events(json_extract(envelope,'${field}')) WHERE ${mandatePredicate}`);
  const mandateRows = db.prepare(`WITH candidates AS (
    ${mandateFields
      .map(
        ([index, field]) => `SELECT event_id FROM cop_events INDEXED BY ${index}
      WHERE ${mandatePredicate} AND json_extract(envelope,'${field}') IN (?,?)`
      )
      .join(" UNION ")}
  ) SELECT e.envelope FROM candidates JOIN cop_events e USING(event_id)
    ORDER BY e.topic,e.seq`);
  function listMandateEvents(ref, alternate = ref) {
    return mandateRows
      .all(...mandateFields.flatMap(() => [ref, alternate]))
      .map((row) => JSON.parse(row.envelope));
  }
  const auditTopics = db.prepare(
    "SELECT topic FROM cop_topic_commitments UNION SELECT DISTINCT topic FROM cop_events ORDER BY topic"
  );
  const auditTopicRows = db.prepare(
    "SELECT seq,envelope FROM cop_events WHERE topic=? ORDER BY seq"
  );
  function auditTopic(id) {
    const head = readHead.get(id);
    const errors = [];
    let seq = 0,
      hash = "";
    for (const row of auditTopicRows.all(id)) {
      seq++;
      if (row.seq !== seq) errors.push("sequence_gap_or_reordering_at:" + seq);
      let event;
      try {
        event = JSON.parse(row.envelope);
      } catch {
        errors.push("malformed_envelope_at:" + seq);
        continue;
      }
      if (event.topic?.id !== id || event.topic?.seq !== row.seq)
        errors.push("topic_binding_mismatch_at:" + seq);
      const validation = validateCopEventEnvelope(event, { requirePositiveSeq: true });
      if (!validation.ok) errors.push("invalid_envelope_at:" + seq);
      if (
        event.payload?.schema === FRACTALOG_ACT_RECORD_SCHEMA &&
        !validateFractalogActRecord(event.payload).ok
      )
        errors.push("fractalog_document_hash_mismatch_at:" + seq);
      hash = `sha256:${createHash("sha256").update(hash).update(row.envelope).digest("hex")}`;
    }
    if (!head) errors.push("commitment_missing");
    else if (head.seq !== seq || head.head !== hash) errors.push("commitment_mismatch");
    return {
      topic: id,
      ok: errors.length === 0,
      events: seq,
      head: hash || null,
      committed_head: head?.head || null,
      errors,
    };
  }
  function auditCommitments() {
    const topics = auditTopics.all().map((row) => auditTopic(row.topic));
    return {
      ok: topics.every((t) => t.ok),
      topics_checked: topics.length,
      events_checked: topics.reduce((n, t) => n + t.events, 0),
      failures: topics.filter((t) => !t.ok),
    };
  }
  const sealLookup = db.prepare("SELECT 1 FROM cop_sealed_budget_topics WHERE topic=?");
  const markSealed = db.prepare("INSERT OR IGNORE INTO cop_sealed_budget_topics(topic) VALUES(?)");
  // Transactional kernel shared by single writes and atomic batches.
  // It never opens or commits a transaction itself.
  function appendWithinTransaction(partial) {
    const event = createCopEventEnvelope(partial);
    if (event.idempotency_key) {
      const previous = byIdem.get(event.idempotency_key);
      if (previous) return { ok: true, duplicate: true, event: JSON.parse(previous.envelope) };
    }
    if (event.topic.id.startsWith("execution-budget:") && sealLookup.get(event.topic.id))
      return { ok: false, error: "budget_topic_sealed" };
    const seq = nextSeq.get(event.topic.id).n;
    if (event.topic.seq > 0 && event.topic.seq !== seq)
      return { ok: false, error: "topic_seq_conflict" };
    event.topic.seq = seq;
    const verdict = validateCopEventEnvelope(event, { requirePositiveSeq: true });
    if (!verdict.ok) return { ok: false, error: "invalid_envelope", errors: verdict.errors };
    const envelope = JSON.stringify(event);
    insert.run(event.event_id, event.topic.id, seq, event.idempotency_key || null, envelope);
    const previousHead = readHead.get(event.topic.id);
    if ((previousHead?.seq || 0) !== seq - 1) throw Error("topic_commitment_sequence_mismatch");
    const head = createHash("sha256")
      .update(previousHead?.head || "")
      .update(envelope)
      .digest("hex");
    upsertHead.run(
      event.topic.id,
      seq,
      `sha256:${head}`,
      event.time?.recorded_at || event.time?.occurred_at || ""
    );
    budgetProjection.apply(event);
    if (
      event.event_type === "ExecutionBudgetSeal" &&
      event.topic.id.startsWith("execution-budget:")
    )
      markSealed.run(event.topic.id);
    return { ok: true, duplicate: false, event };
  }
  // Shared serialized read/verify/append boundary for packet claim fencing.
  // The callback must be synchronous: awaiting would escape BEGIN IMMEDIATE.
  function transaction(fn) {
    if (typeof fn !== "function") throw new TypeError("transaction callback required");
    db.exec("BEGIN IMMEDIATE");
    try {
      const tx = {
        // Existing canonical events under the same BEGIN IMMEDIATE lock:
        // needed for atomic hierarchical barriers versus concurrent forks.
        replay() {
          return allRows.all().map((r) => JSON.parse(r.envelope));
        },
        listTopic(id) {
          return topicRows.all(id).map((r) => JSON.parse(r.envelope));
        },
        eventByIdempotency(key) {
          const row = byIdem.get(key);
          return row ? JSON.parse(row.envelope) : null;
        },
        append: appendWithinTransaction,
      };
      const value = fn(tx);
      if (value && typeof value.then === "function")
        throw new TypeError("async_transaction_callback_forbidden");
      db.exec("COMMIT");
      return { ok: true, value };
    } catch (error) {
      db.exec("ROLLBACK");
      return { ok: false, error: error?.message || "transaction_failed" };
    }
  }
  function appendBatch(partials, { maxBatchSize = 100 } = {}) {
    if (
      !Array.isArray(partials) ||
      partials.length < 1 ||
      !Number.isSafeInteger(maxBatchSize) ||
      maxBatchSize < 1 ||
      maxBatchSize > 1000 ||
      partials.length > maxBatchSize
    )
      throw new RangeError("invalid atomic batch size");
    db.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (let index = 0; index < partials.length; index++) {
        const result = appendWithinTransaction(partials[index]);
        if (!result.ok) {
          db.exec("ROLLBACK");
          return { ok: false, error: result.error, index, results: [] };
        }
        results.push(result);
      }
      db.exec("COMMIT");
      return { ok: true, results };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    kind: "sqlite",
    append(partial) {
      const batch = appendBatch([partial], { maxBatchSize: 1 });
      return batch.ok ? batch.results[0] : { ok: false, error: batch.error };
    },
    appendBatch,
    transaction,
    topicCommitment(id) {
      return readHead.get(id) || null;
    },
    auditTopicCommitment(id) {
      return auditTopic(id);
    },
    auditCommitments,
    listMandateEvents,
    budgetProjection(topic) {
      return budgetProjection.get(topic);
    },
    seedBudgetProjection(topic, state) {
      return budgetProjection.seed(topic, state);
    },
    eventByIdempotency(key) {
      const row = byIdem.get(key);
      return row ? JSON.parse(row.envelope) : null;
    },
    listTopic(id) {
      return topicRows.all(id).map((r) => JSON.parse(r.envelope));
    },
    replay() {
      return allRows.all().map((r) => JSON.parse(r.envelope));
    },
    close() {
      db.close();
    },
  };
}
