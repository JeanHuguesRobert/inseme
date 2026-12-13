/** Shared SQLite read kernel. Indexes are optional on an existing read-only
 * journal; creation belongs exclusively to the writable store.
 */
export function createSqliteCopEventLookup(db, { createIndexes = false } = {}) {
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
  if (createIndexes) {
    for (const [index, field] of mandateFields)
      db.exec(`CREATE INDEX IF NOT EXISTS ${index}
        ON cop_events(json_extract(envelope,'${field}')) WHERE ${mandatePredicate}`);
  }
  const names = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='index'")
      .all()
      .map((row) => row.name)
  );
  const mandateRows = db.prepare(`WITH candidates AS (
    ${mandateFields
      .map(
        ([index, field]) => `SELECT event_id FROM cop_events
      ${names.has(index) ? "INDEXED BY " + index : ""}
      WHERE ${mandatePredicate} AND json_extract(envelope,'${field}') IN (?,?)`
      )
      .join(" UNION ")}
  ) SELECT e.envelope FROM candidates JOIN cop_events e USING(event_id)
    ORDER BY e.topic,e.seq`);
  const byId = db.prepare("SELECT envelope FROM cop_events WHERE event_id=?");
  return {
    listMandateEvents(ref, alternate = ref) {
      return mandateRows
        .all(...mandateFields.flatMap(() => [ref, alternate]))
        .map((row) => JSON.parse(row.envelope));
    },
    eventById(id) {
      const row = byId.get(id);
      return row ? JSON.parse(row.envelope) : null;
    },
  };
}
