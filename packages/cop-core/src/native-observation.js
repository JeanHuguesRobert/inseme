/** Native resource accounting under an explicitly issued observation-mode grant.
 * One durable engagement, no quantitative reservation. The provider is the
 * enforcing resource authority; an observed overrun is a fact, not a grant.
 * The same transition is used by replay, the SQLite projection and the cache.
 */
import { parseNativeBudgetDimension } from "./native-budget-dimension.js";
export const OBSERVED_SERIAL = "observed-serial/v1";
export function isObservationGrant(mode, limits) {
  const keys = Object.keys(limits || {});
  return mode === OBSERVED_SERIAL && keys.length === 1 && !!parseNativeBudgetDimension(keys[0]);
}
export function applyNativeObservation(snapshot, event) {
  if (
    !["ExecutionBudgetObservationStarted", "ExecutionBudgetObservationRecorded"].includes(
      event.event_type
    )
  )
    return false;
  if (!isObservationGrant(snapshot.accounting_mode, snapshot.limits))
    throw Error("native_observation_grant_required");
  const d = Object.keys(snapshot.limits)[0],
    p = event.payload;
  if (event.event_type === "ExecutionBudgetObservationStarted") {
    if (
      snapshot.pending_observation ||
      snapshot.reserved[d] !== 0 ||
      snapshot.limits[d] <= snapshot.settled[d]
    )
      throw Error("native_observation_not_admissible");
    if (
      typeof p.observation_id !== "string" ||
      !p.observation_id ||
      typeof p.request_hash !== "string" ||
      !/^sha256:[a-f0-9]{64}$/.test(p.request_hash)
    )
      throw Error("invalid_native_observation");
    snapshot.pending_observation = {
      observation_id: p.observation_id,
      request_hash: p.request_hash,
    };
  } else {
    if (snapshot.pending_observation?.observation_id !== p.observation_id || !p.observation_id)
      throw Error("native_observation_not_pending");
    if (
      Object.keys(p.usage || {}).length !== 1 ||
      !Number.isSafeInteger(p.usage[d]) ||
      p.usage[d] < 0 ||
      !Number.isSafeInteger(snapshot.settled[d] + p.usage[d]) ||
      typeof p.evidence?.evidence_ref !== "string" ||
      !p.evidence.evidence_ref
    )
      throw Error("invalid_native_observation_evidence");
    snapshot.settled[d] += p.usage[d];
    snapshot.pending_observation = null;
  }
  snapshot.available = { [d]: snapshot.limits[d] - snapshot.reserved[d] - snapshot.settled[d] };
  return true;
}
