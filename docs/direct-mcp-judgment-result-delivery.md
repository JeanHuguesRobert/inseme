---
title: "Direct MCP Judgment Result Delivery — COP continuation integration profile"
date: "2026-11-13"
status: "working-paper — implementation contract"
document_role: operational
author: unknown
affiliation: unknown
language: en
last_modified_at: '2026-12-31'
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/inseme
  origin_ref: unknown
  origin_date: '2026-11-13'
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
update_policy: UP-DEFAULT-REVIEWED
document_kind: "integration-profile"
visibility: "public"
lifecycle_state: "active"
license: "CC BY-SA 4.0"
---

# Direct MCP Judgment Result Delivery — implementation profile

**Canonical ownership:** Inseme #113 owns recognition and acceptance; #85 owns ExecutionBinding/ExecutionReceipt; #121 owns parallel claims; #165 owns generic consumption; #161–164 own accounting; Cogentia #330 owns conversational-browser integration; Cogentia #291 owns navigation.

## Current reading contract — 2026-12-31

The proposed interface in §2 became the existing `cogentia_continuation_result_submit` handler, using the same normalized receipt commit for admitted legacy and OAuth callers ([current source](https://github.com/JeanHuguesRobert/cogentia/blob/main/scripts/lib/cogentia-mcp-core.js)). Inseme [b975813](https://github.com/JeanHuguesRobert/inseme/commit/b97581301b4504a9eee2de9d3db1e770bbe93a36) adds a trusted synchronous authority recheck inside the existing receipt transaction. This is not an alternate authority or second store. The [24 December #305 checkpoint](https://github.com/JeanHuguesRobert/cogentia/issues/305#issuecomment-8030469071) records governed returns through the existing placement, claims, and COPScheduler. Real connected multi-resolver delivery and availability remain open there, not the November implementation checklist. A receipt, acceptance, resolution and consumer delivery remain distinct.

On 31 December, the existing isolated tests for SQLite result receipts, logical agent composition and hosted conversational bootstrap passed 16/16; the Cogentia MCP result/host/runtime, OAuth context and ACP process-loss suites passed 20 with one opt-in webhook test skipped. They do not prove an external provider connection or actual user enrollment. See [FBF #400](https://github.com/JeanHuguesRobert/cogentia/issues/400).

## 1. FBF finding: don't mint a second result protocol

The existing #113 semantics already specify:
`observed ≠ correlated ≠ attributed ≠ schema-valid ≠ accepted ≠ returned ≠ resolved ≠ assimilated`.

The direct MCP delivery path must be another **normalized COP event/trace ingress**, not a privileged `continuation.resolve` shortcut. The `cogentia.continuation.v2` schema currently says `Resolution is not proof of delivery`. A direct `continuation_resolve(id, decision)` call alone does not demonstrate a durable, independently correlated receipt. Do not widen that tool's semantics silently.

Only the *transport* differs from the existing GitHub-comment ingestion/reconciliation proof. The same generic recognizer should consume resulting COP events.

## 2. Original proposed interface (historical shape)

An authorized MCP tool for a conversational processor may expose a discoverable descriptive name such as `continuation.result.submit`. The name is provisional, not a new normative COP entity or a promise of live exposure. In the implementation, prefer existing result-ingress and Event primitives.

Minimal submission JSON:

```json
{
  "protocol": "cop.continuation-result-submit/v0",
  "continuation_id": "ctn_example",
  "attempt_id": "attempt_example",
  "execution_binding_ref": "binding_example",
  "continuation_version": "version-observed-on-claim",
  "idempotency_key": "attempt_example:result:0",
  "result_digest": "sha256:<canonical-payload-hash>",
  "step_result": {
    "protocol": "cogentia.step_result/v1",
    "continuation_id": "ctn_example",
    "challenge": "original-correlation-challenge",
    "status": "answered",
    "result": {"answer": "The selected classification"}
  },
  "evidence_refs": [],
  "usage_observation": {
    "source": "agent_self_report",
    "estimated": true,
    "unit": "unknown",
    "quantity": null
  }
}
```

The authenticated MCP transport identity is server-observed metadata, **not** a field accepted on trust from the model. An optional correlation challenge is not a mandate. An execution binding is not authority. Do not send untrusted effect commands in the result.

**Return on durable write, not merely receipt of HTTP bytes:**

```json
{
  "accepted_for_processing": true,
  "receipt_ref": "opaque-durable-event-reference",
  "duplicate": false,
  "candidate_status": "observed",
  "continuation_status": "not-yet-resolved"
}
```

If server persistence cannot be confirmed, return an uncertain/transient error; caller retries **same submission with same idempotency key and digest**. Repeated identical submissions return the same logical receipt. Reuse of the same key with a different digest is a conflict. Store the key scoped to the relevant continuation/attempt/actor, not as a global unbounded claim.

## 3. Distinct phases and responsibilities

1. **Admission:** COP checks current Principal/actor, delegated read/result-return capability, privacy disclosure, reservation/quota, and active claim. This is not implied by a valid MCP session.
2. **Dispatch:** scheduler chooses a reachable provider/channel explicitly permitted for automation; creates/reuses durable ExecutionBinding and bounded claim lease, emits a packet projection with expected_result and return instructions.
3. **Model processing:** conversational JudgmentHandler reasons. Browser extension, if used, transmits the job only; it is not the result parser.
4. **Submission:** agent invokes the authorized MCP tool to submit its candidate result and receives a durable acknowledgement.
5. **Recognition:** normalized COP Event -> correlate continuation/attempt/binding/version -> check result schema/provenance/mandate/effects -> propose acceptance/rejection Events.
6. **Commit:** canonical state transition under optimistic locking/CAS; accepted candidate may return to original continuation slot; resolving/assimilating is a separate lifecycle decision.
7. **Accounting:** record provider/channel, observed or estimated unit, reservation and settlement/release under existing COP Accounting. Never infer exact tokens from web-visible text.
8. **Redispatch:** an accepted final state or an explicit new runnable continuation signals the existing generic consumer (#165/#166); no local conversational loop is required.

## 4. Exceptional states

| Situation | Required behavior |
| --- | --- |
| Ack lost after durable submission | Exact idempotent replay yields same receipt, no double accounting |
| Two workers claim same continuation | #121 claim/CAS winner only; loser may report progress but cannot commit stale resolution |
| Late response after changed continuation version | Persist observation as evidence, reject or re-evaluate candidate; never overwrite newer work |
| Active browser but no MCP delivery | Browser heartbeat indicates connectivity only; do not infer useful progress |
| MCP unavailable | Retry boundedly; if necessary route through separately authorized observable channel (e.g. existing GitHub #113), not blind DOM extraction |
| Provider quota, retry-after, lockout | Stop submissions on this channel, settle consumed resources, cool down, reroute if mandate permits |
| Agent blocked by judgment or authorisation gate | Structured `needs_acceptance` or new continuation, no fake success |
| Invalid or contradictory result | Store rejection trace; preserve original continuation and associated evidence |
| Job exceeded deadline/budget | Release/settle valid reservations; cancel lease and quarantine late outcomes |
| Provider channel disallows automated access | No automated dispatch on that channel, regardless of available account/quota |

Distinguish `session_alive`, `claim_lease_alive`, `progress_observed`, `result_persisted`, `result_accepted`. A lease renewal must be bounded by its mandate, maximum runtime and budget; repeated heartbeats cannot extend the maximum indefinitely.

## 5. Fair Usage and evidence schema

The companion [provider analysis](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/integration/conversational_agents_fair_usage_cop_2026-11-13.md) governs the channel permission test.

At minimum, record: `provider`, `channel`, `plan_class`, `channel_permission_basis`, `policy_source_version`, `request_count`, observed quota/error/reset information, actual usage if provider supplies it, estimate method otherwise, `budget_reservation_ref`, `accounting_event_ref`, `receipt_ref`, `time_range`, `evidence_quality`. Keep secret credentials and private content out of public source/traces. Balanced journal entries do not alone authenticate provider-side consumption.

Policy gate: `channel_permitted && mandate_valid && budget_reserved && claim_valid`. The *fairness* budget is a further constraint, not an override for provider restrictions.

## 6. Minimal executable acceptance tests to implement in existing owners

- Same candidate twice -> one durable logical receipt and one accepted transition.
- Same idempotency key, changed digest -> explicit conflict.
- Submission stored but acknowledgment lost -> retry yields original receipt.
- Wrong continuation ID, wrong binding, stale version, absent mandate -> rejected or quarantined with evidence, not resolved.
- Multiple processors race -> CAS claim arbitration; late result archived without unauthorized overwrite.
- Agent returns `needs_acceptance` -> remains nonterminal until legitimate approval.
- Browser reports alive but no progress/result -> timeout/reassignment after lease and budget policy.
- Quota/circuit-breaker and provider policy denial -> no new dispatch.
- Three harmless continuations -> sequential and parallel progress on at least two simulated handlers; accounting debit/credit balanced and replay consistent.
- A *live* test on an externally authorized provider channel separately proves MCP visibility, durable ack and second dispatch. Unit simulations are not live evidence.

## 7. Source check and next implementation boundary

Source inspected: `packages/cop-kernel/src/continuation.js` contains continuation descriptors, retry behavior, message attachment and resumption. `packages/cop-core/src/github-delivery-replay.js` is GitHub-specific ingress replay, **not** a generic MCP delivery tool. Inseme #113 already forbids notification -> direct mutation.

Implement first the smallest provider-neutral **normalized result ingestion** adapter against the existing COP event store and recognizer, with unit tests; only add an MCP callable tool after its mandate and accounting hooks are known. Avoid a second database, scheduler, inbox, ontology, or browser-side response scraper.

**Current status (2026-11-13): specification drafted; no implementation/live Reality Test is claimed here.**

## 8. Initial source implementation (13 November 2026)

A pure MCP normalization/admission prototype now exists at `packages/cop-core/src/mcp-continuation-result.js` with `packages/cop-core/test/mcp-continuation-result.test.js`. It reuses `observeContinuationResult` in `continuation-result.js` and `hashPayload` in `cop-event-envelope.js`, performs fail-closed preflight checks, and emits a single normalized candidate observation. It **does not** implement a connected MCP endpoint, storage commit, durable receipt issuance, policy-source verification, accounting posting, or live browser automation. Its admission object MUST come from the independently authenticated COP host, never from the model submission. A host needs atomic uniqueness/CAS, persisted receipt lookup, explicit receipt read authority and crash-safe accounting before returning a durable ACK.

Test suite is committed but execution has not been verified in this conversational environment. A commit-workflow query returned no PR-triggered runs; that is not equivalent to a test failure or success.

## 9. SQLite Reality Test checkpoint — 2026-11-13

Source on `main` now includes:
- `packages/cop-core/src/mcp-continuation-result-commit.js` — admit via trusted host; append candidate observation through an injected transactional store; return ACK only after durable receipt readback; typed uncertainty on write failure;
- `packages/cop-core/src/sqlite-mcp-result-receipt-store.js` — **reuses** `createSqliteCopEventStore()` and its WAL, `synchronous=FULL`, transactional append, and unique idempotency key; receipt is a view of the stored COP event, not a second table;
- `packages/cop-core/test/sqlite-mcp-result-receipt.node-test.mjs` — real temporary SQLite database, reopen/replay, conflict and concurrent duplicate submissions;
- existing Vitest coverage of normalized receipt results, lost ACK, read authorization, expired claims, malformed result and typed storage uncertainty.

**Verification on Fracta2:** Node v22.23.4; full Vitest `cop-core` suite **171 passed / 22 files**, plus **2/2** real SQLite receipt tests using `node --test`, on commit `d67dcda`. This is a local source Reality Test, **not a production MCP endpoint**. The temporary test databases were cleaned up; source checkout is clean.

**Unresolved FBF blocker:** the current `createSqliteCopEventStore.append()` transaction ensures event uniqueness but does not atomically validate the **continuation claim/version** in the same transaction. The admission result is a prior snapshot: an intervening claim change could make a just-written observation stale. The result is only an **observed candidate**, never an automatic resolution, so this does not itself grant act authority. Before permitting automated continuation advancement, integrate #121's claim/CAS with the event commit, and connect canonical COP Accounting #161–164 with a durable reservation/settlement. Do not misrepresent append-only uniqueness as exactly-once execution.

No connected MCP tool, browser automation, external provider account or sustained autonomous worker was activated.

## 10. FBF — atomic SQLite claim/version/event commit (2026-11-13)

**Implemented and source-tested.** This supersedes the unresolved *isolated SQLite pilot* limitation stated in §9 for this SQLite profile only.

- `createSqliteCopEventStore.transaction(fn)` exposes a **synchronous** `BEGIN IMMEDIATE` transaction with `tx.listTopic`, `tx.eventByIdempotency` and `tx.append`. It rejects async callbacks and rolls back on failure. The existing COP Event Store remains the single storage substrate; no extra mutex, table, scheduler, or database.
- The existing `EventStorePacketClaimCoordinator` (Inseme #121) now works with this store, projecting claims from `packet-coordination:<packet_ref>`.
- The MCP receipt adapter requires a **trusted, explicitly provided** `control.claim` witness: `packet_ref`, `claim_id`, `handler_ref`, fencing `epoch`, and `expected_generation`. The trusted continuation supplies its own canonical `packet_ref`, which may differ from `continuation_id`. No claim metadata is trusted from the model.
- Inside that single transaction, check for an existing idempotent receipt; otherwise re-project current claim Events, compare the expected packet generation, verify active claimant, epoch and lease expiration, then append the COP event. A stale generation, old epoch, expired claim, different packet, or missing claim is rejected **before** the result observation is committed.
- An already persisted result receipt remains independently replayable with receipt-read authorization after the claim is released/expired; no new effect or Accounting settlement may be inferred from replay. `observed` remains distinct from `accepted` and `resolved`.
- The commit adapter returns explicit errors `stale_claim`, `stale_packet_generation`, `claim_fence_required` or `claim_packet_mismatch`; uncertain IO outcome never receives a fabricated durable ACK.

**Real tests:** Fracta2, isolated worktree, source SHA `d507a285` (or successor). Full cop-core Vitest **171/171**, SQLite receipt Node tests **5/5**, and relevant COP SQLite batch/delegated budget + kernel coordination tests **15/15** at intermediate SHA `12184bf`; full Vitest + receipt tests rerun green at `d507a285`. Tests cover actual SQLite reopen, duplicate concurrent submission, lost ACK replay, takeover fencing, stale generation, missing claim and asynchronous transaction misuse.

**Boundaries not tested:** multi-node production DB/CAS, provider-side execution authorization/quotas, full transactional financial settlement, an MCP tool surfaced to conversational providers, and autonomous CPS redispatch. The SQLite profile is still a pilot; do not automatically apply its tested claim-append guarantee to PostgreSQL/Supabase or to external effects.
