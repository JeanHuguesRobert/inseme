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
