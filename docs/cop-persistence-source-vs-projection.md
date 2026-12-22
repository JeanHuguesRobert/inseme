---
title: COP persistence — source, artifact, projection
date: '2026-08-07'
document_role: operational
document_kind: method
visibility: public
related_issue: https://github.com/JeanHuguesRobert/inseme/issues/28
license: CC BY-SA 4.0
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
language: en
update_policy: UP-DEFAULT-REVIEWED
status: working-paper
review:
  status: unreviewed
  reviewed_by: []
provenance:
  origin_type: unknown
  origin_repository: unknown
  origin_ref: unknown
  origin_date: unknown
  derived_from: []
---


# COP persistence — source vs artifact vs projection

Short implementation note for #28 (append-only event profile).

| Kind                 | Role                                           | Mutability                                             | Examples                                                          |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| **Source (event)**   | Durable fact of an accountable act             | Append-only; corrections = new events                  | `cop.event/v1` envelope in `cop_event_log` or memory/NDJSON store |
| **Inbound delivery** | Provider-native receipt before/while normalize | Append-only delivery row; processing state may advance | `github_webhook_deliveries`                                       |
| **Artifact**         | Heavy/raw bytes by reference                   | Immutable blob; event keeps hash + ref                 | Raw webhook body in object store; `artifact_ref` + `payload_hash` |
| **Spool**            | Local degraded durability                      | Append NDJSON; replay into durable store               | `createNdjsonCopEventSpool`                                       |
| **Projection**       | Rebuildable view                               | Disposable / rebuild anytime                           | Activity feed, search index, embeddings                           |
| **Cache**            | Performance only                               | Disposable                                             | Edge CDN, in-process maps                                         |

**Rules**

1. Projections never become the source of truth.
2. Hiding content (`visibility`) must not erase causal existence of the event row.
3. Receipt ≠ acceptance: delivery can be `received` without an authorized act.
4. Identity/mandate policy is #30; this profile only stores evidence.

## Runtime pieces (2026-08-07)

| Component                                             | Role                                                      |
| ----------------------------------------------------- | --------------------------------------------------------- |
| `createMemoryCopEventStore` / NDJSON spool            | Local / test / degraded Node paths                        |
| `createMemoryArtifactStore` / `createFsArtifactStore` | Immutable raw bodies by hash                              |
| `projectEventForViewer`                               | Restricted visibility without erasing event rows          |
| `createCopEventPersistPipeline`                       | delivery → artifact → store; store fail → spool           |
| `cop_event_append` (SQL)                              | Atomic `topic_seq` on Supabase                            |
| Edge `github-webhook.js`                              | HMAC → delivery → optional storage artifact → RPC → spool |

See `docs/cop-append-only-mvp-status.md` for #28 closeout evidence.

## Verified filesystem bindings (2026-12-22)

The existing `createFsArtifactStore` publishes complete content-addressed files without replacement and checks the logical byte digest on every read and repeated put. The default sharded `.bin` layout, reference syntax and metadata remain compatible. Optional flat layout, gzip encoding, suffix and sidecar settings are physical bindings, not additional identity systems. Existing flat `.json.gz` objects and `.json` manifests can be mounted in place with `sidecars: false`; `readOnly: true` performs no directory or metadata creation. On Android, where a real Termux probe rejected hard links (`EACCES`), atomic rename uses an exclusive per-object publication lock shared by cooperating writers; an absent object with a stranded lock fails closed. Linux and Windows retain no-replace hard-link publication. Missing metadata is not evidence of a creation date. A corrupted object is an explicit error, never a successful duplicate or an automatic replacement.

`packages/cop-core/bin/artifact-store.js` exposes the same store to non-JS local handlers in batches (`put`/`get`, explicit JSON binding, base64 transport of exact bytes). Compression is transparent to the content identity: the digest of a gzip-backed logical artifact is over its decoded bytes. An existing backup whose artifact is the compressed byte sequence itself (e.g. the journal snapshot protocol below) retains that distinct identity; do not silently rehash or rename it. These are storage bindings, not a second event ledger or authority grant. See Operium #21 for the observed Issue archive reality test.

## Off-node journal recovery — Lean Mode (2026-12-19, #179)

Principal decision: for John's trusted Supabase JHN locality, do not add application-layer encryption or a separate recovery-key lifecycle. Use the existing private storage and access boundary. This placement decision does not require the same storage policy for independently governed localities. TLS and the provider's ordinary storage protections remain unchanged.

`scripts/cop-journal-backup.mjs` uses SQLite's online backup API (including committed WAL state), checks integrity and every topic commitment against the original serialized envelopes, and uploads a gzip snapshot to the private `cop-journal-backups` Storage bucket. The object name is content-addressed by SHA-256 of the compressed bytes; upload is non-overwriting, and readback verifies the digest. The whole SQLite file retains the event log, commitments, seals, migration metadata and accounting projections. No event is re-appended or re-sequenced. A restore test downloads and checks the object, decompresses to an isolated temporary database, checks SQLite integrity, recomputes all topic commitments and returns aggregate counts and digests, then removes that temporary database. It never activates a restored authority.

Usage with an already authorized server-side environment for the explicitly selected project:

```sh
node scripts/cop-journal-backup.mjs self-test
node --env-file=.env scripts/cop-journal-backup.mjs backup "$EXPECTED_SUPABASE_URL" STORE_ID=/path/to/journal.sqlite
node --env-file=.env scripts/cop-journal-backup.mjs restore-test "$EXPECTED_SUPABASE_URL" STORE_ID/OBJECT_SHA256.sqlite.gz
```

The first real recovery test on 2026-12-19 used Fracta2 as producer and the ThinkPad as an independent consumer of Supabase Storage. It preserved 5,399 canonical events (197 topics) and 628 work events (44 topics), about 2.23 MB compressed. Both restored snapshot SHA-256 values, per-store commitment digests and accounting table counts matched. The bucket is private; no new public access policy or credential was created. Original journals remained active and unchanged by the backup operation. The two captures were independently consistent, not a simultaneous cross-store atomic snapshot. A successful restore test establishes recoverability at that point, not permission to start a second writer or assurance that later acts are covered. Before activation after actual loss, reconcile newer commitments, any unforwarded effects and budget reservations with independent evidence; never recreate available budget from an old snapshot alone.

Next: #179, qualify incremental Store & Forward using original envelopes and per-topic acknowledged prefix/head rather than re-sequencing through the existing public event ingress. Reuse existing scheduling and forwarding components. No new daemon or periodic job is activated by this snapshot test; choose the smallest sufficient recovery cadence and measure it before adding complexity. The snapshot itself remains useful even without the incremental implementation.

### Incremental Store & Forward (2026-12-19, #179)

The local committed SQLite journal doubles as the outbox. The remote anchor is a previously verified content-addressed SQLite snapshot. Incremental segments are gzip JSON objects in the same private bucket, under `STORE/deltas/BASE_SHA256/PARENT_SHA256-SEGMENT_SHA256.json.gz`. The segment contains original event rows (including the exact serialized envelope), complete per-topic heads, schema fingerprint, and changed auxiliary accounting/commitment tables with digests. Source reads use one read transaction; the previously acknowledged prefix is verified against the local journal before a suffix is sent. No event ID, sequence, timestamp or envelope is regenerated. No second queue, new database schema, cursor service, key or encryption layer.

The next forward derives the acknowledged head from the immutable remote chain. Uploads do not overwrite, and the returned bytes and chain tip are checked. Retry after an ambiguous acknowledgement reconciles the already stored segment; a no-change run creates no object. Old or divergent local prefixes, forks, missing intermediate segments and schema changes are rejected. A schema change requires a new qualified base. The first empty checkpoint avoids repeated downloads of the full base. There is one producer per store: do not run competing forwarders for the same store. Storage is private, not WORM; an independently retained expected head is needed to detect removal of a remote tail. The local scan is currently linear in journal size; the segment listing is bounded at 10,000, at which point compact with a new verified snapshot rather than grow without limit. No automatic deletion or retention policy is introduced.

```sh
node scripts/cop-journal-backup.mjs self-test
node --env-file=.env scripts/cop-journal-backup.mjs forward "$EXPECTED_SUPABASE_URL" STORE/BASE_SHA256.sqlite.gz=/path/to/journal.sqlite
node --env-file=.env scripts/cop-journal-backup.mjs restore-chain-test "$EXPECTED_SUPABASE_URL" STORE/BASE_SHA256.sqlite.gz=EXPECTED_HEAD_SHA256
```

Restore reads the base and segments, reconstructs the original rows in an isolated SQLite file, and checks the resulting complete auxiliary state, topic commitments and prefix after each segment. It removes the temporary file without activating it. The expected head is optional for exploratory recovery but should be supplied for a known checkpoint. An acknowledged prefix is not a guarantee of no later unsent effects, a new spending entitlement, or a permit to activate a second writer. Reconcile mandates, reservations, external effects and the single-writer handover before actual recovery.

Tests: base snapshot, offline accumulation, lost ACK, retry without new object, exact reconstruction including reserved budget, old local history refusal, missing expected tail, damaged segment and fork detection. On Fracta2 the two actual base snapshots from the previous section now have initial remote checkpoints, respectively 11,037 and 2,852 bytes; 5,399 + 628 events are already covered by the bases. The ThinkPad reconstructed both chains and checked all 241 commitments, with no production journal activated. A second forward found both chains up to date (zero new objects). No additional real event had appeared during that probe; new-event transmission was qualified on synthetic journals.

The existing ONA script-job interface can import `runScheduledHeartbeat({env,args})`, using the existing authorized project environment and explicit base/source pairs. The intended first cadence is 60 seconds, subject to measured load and existing job scheduling. No new daemon or scheduler. A successful manual run through the deployed runner is distinct from an observed resident scheduled execution. Changes to ONA startup configuration require its existing owner-controlled restart path.

First resident new-event delivery (2026-12-19, 18:50 UTC): three new canonical events, one new topic, a 24,086-byte segment, 5,402 canonical and 628 work events with identical local/remote topic heads at observation. The subsequent independent ThinkPad restore exposed a real regression: replacing the commitments table conflicts with the production append-only budget triggers. Corrected by advancing each topic head from the exact serialized event after each insert, and comparing the resulting commitments with the transmitted state instead of deleting/replacing them. All guards remain installed and active. The synthetic regression now uses `guardBudgetHistory:true` and two consecutive budget reservations in one segment; all nine test groups pass. Both real chains were restored successfully on ThinkPad after the correction (198 + 44 commitments). The original journals and remote objects were not altered; no authority activated. The producer's wire format and scheduled forwarding code are unchanged, so this restore-only correction needs no ONA restart.
