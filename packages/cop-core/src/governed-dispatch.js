/** Durable facts surrounding one governed provider invocation. No authority,
 * execution budget, transport or retry is issued here. The caller must use
 * the existing governed admission and settlement path. */
import { randomUUID } from "node:crypto";
import { hashPayload } from "./cop-event-envelope.js";

const PROFILE = "cop.governed-dispatch/v1";
const fail = (error) => ({ ok: false, error });
export function createGovernedDispatchJournal({ store, topic_id, idempotency_key, binding }) {
  if (
    typeof store?.transaction !== "function" ||
    typeof store?.eventByIdempotency !== "function" ||
    typeof store?.auditTopicCommitment !== "function" ||
    !topic_id ||
    !idempotency_key ||
    !binding?.budget_id ||
    !binding?.reservation_key ||
    !binding?.principal_ref ||
    !binding?.mandate_ref ||
    !binding?.logical_agent_ref ||
    !binding?.handler_id ||
    !binding?.capability
  )
    throw Error("durable_dispatch_binding_required");
  const key = "cop:governed-dispatch:" + hashPayload({ topic_id, idempotency_key });
  const binding_hash = hashPayload(binding);
  const keys = { prepared: key + ":prepared", intent: key + ":intent", result: key + ":result" };
  const expectedReservation = "reservation:" + binding.budget_id + ":" + binding.reservation_key;
  const budgetKey = "execution-budget:reserve:" + binding.budget_id + ":" + binding.reservation_key;
  function matches(event, phase) {
    return (
      event?.topic?.id === topic_id &&
      event.payload?.profile === PROFILE &&
      event.payload.phase === phase &&
      event.payload.binding_hash === binding_hash &&
      event.payload.reservation_id === expectedReservation
    );
  }
  function read(s) {
    const prepared = s.eventByIdempotency(keys.prepared),
      intent = s.eventByIdempotency(keys.intent),
      result = s.eventByIdempotency(keys.result);
    if (
      (prepared && !matches(prepared, "prepared")) ||
      (intent &&
        (!matches(intent, "dispatch_intent") ||
          !prepared ||
          intent.causation_id !== prepared.event_id)) ||
      (result &&
        (!matches(result, "provider_observed") ||
          !intent ||
          result.causation_id !== intent.event_id))
    )
      return fail("governed_dispatch_binding_conflict");
    if (!prepared && s.eventByIdempotency(budgetKey))
      return fail("legacy_reservation_requires_reconciliation");
    return {
      ok: true,
      status: result
        ? "provider_observed"
        : intent
          ? "outcome_unknown"
          : prepared
            ? "prepared"
            : "new",
      prepared,
      intent,
      result,
    };
  }
  function fact(tx, phase, id, parent, data = {}) {
    const r = tx.append({
      topic_id,
      event_type: "cop.event/v1",
      visibility: "restricted",
      epistemic_status: phase === "provider_observed" ? "observed" : "declared",
      actor_ref: binding.logical_agent_ref,
      subject_ref: binding.logical_agent_ref,
      mandate_ref: binding.mandate_ref,
      correlation_id: key,
      causation_id: parent?.event_id ?? null,
      idempotency_key: id,
      payload: {
        profile: PROFILE,
        phase,
        binding_hash,
        reservation_id: expectedReservation,
        ...data,
      },
    });
    if (!r.ok || r.duplicate) throw Error(r.error || "governed_dispatch_append_conflict");
    return r.event;
  }
  const transaction = (fn) => {
    const r = store.transaction(fn);
    return r.ok ? r.value : fail(r.error || "governed_dispatch_transaction_failed");
  };
  return {
    inspect() {
      const state = read(store);
      if (!state.ok) return state;
      if (state.prepared && store.auditTopicCommitment(topic_id)?.ok !== true)
        return fail("governed_dispatch_commitment_invalid");
      return state;
    },
    prepare() {
      return transaction((tx) => {
        const s = read(tx);
        if (!s.ok || s.prepared) return s;
        const prepared = fact(tx, "prepared", keys.prepared, null, {
          governed_act_id: randomUUID(),
        });
        return { ok: true, status: "prepared", prepared, intent: null, result: null };
      });
    },
    begin(reservation_id) {
      return transaction((tx) => {
        const s = read(tx);
        if (!s.ok) return s;
        if (!s.prepared || reservation_id !== expectedReservation)
          return fail("governed_dispatch_reservation_mismatch");
        if (s.intent) return fail("governed_dispatch_already_started");
        const reserve = tx.eventByIdempotency(budgetKey);
        if (reserve?.payload?.reservation?.reservation_id !== reservation_id)
          return fail("governed_dispatch_reservation_missing");
        // Prefer the existing sequence-bound SQLite projection under this
        // transaction's write lock; avoid materializing a large root budget.
        const budgetTopic = "execution-budget:" + binding.budget_id;
        const projection = store.budgetProjection?.(budgetTopic);
        if (
          projection &&
          projection.snapshot.version === store.topicCommitment?.(budgetTopic)?.seq
        ) {
          const current = projection.reservations.get(reservation_id);
          if (current?.status !== "reserved" || current.usage_unknown)
            return fail("governed_dispatch_reservation_not_active");
        } else if (
          tx
            .listTopic(budgetTopic)
            .some(
              (e) =>
                [
                  "ExecutionBudgetSettlement",
                  "ExecutionBudgetRelease",
                  "ExecutionBudgetUsageUnknown",
                ].includes(e.event_type) && e.payload?.reservation_id === reservation_id
            )
        )
          return fail("governed_dispatch_reservation_not_active");
        const intent = fact(tx, "dispatch_intent", keys.intent, s.prepared);
        return { ok: true, status: "dispatch_intent", intent };
      });
    },
    observe(intent_event_id, { outcome, effect, error = null }) {
      return transaction((tx) => {
        const s = read(tx);
        if (!s.ok) return s;
        if (
          !s.intent ||
          s.intent.event_id !== intent_event_id ||
          !["ok", "failed"].includes(outcome)
        )
          return fail("governed_dispatch_observation_mismatch");
        const observation = { outcome, effect, error };
        if (s.result)
          return hashPayload(s.result.payload.observation) === hashPayload(observation)
            ? { ok: true, duplicate: true, result: s.result }
            : fail("governed_dispatch_observation_conflict");
        const result = fact(tx, "provider_observed", keys.result, s.intent, { observation });
        return { ok: true, result };
      });
    },
  };
}
