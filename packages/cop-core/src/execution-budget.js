import { parseNativeBudgetDimension, nativeWindowOpen } from "./native-budget-dimension.js";
import { isObservationGrant, applyNativeObservation } from "./native-observation.js";
/**
 * Reference execution-budget reservation ledger.
 *
 * A grant names the active hard dimensions. Omitted dimensions are outside
 * that budget: they are not zero usage and they are not materialized as zero.
 * Demand and settlement for one ledger use exactly the active set.
 *
 * Production stores must offer the same reserve/settle/release atomicity over
 * durable COP events before consequential handlers are connected.
 */

const DIMENSIONS = Object.freeze([
  "max_steps",
  "max_tool_calls",
  "max_subagents",
  "max_elapsed_ms",
  "max_external_effects",
]);

const knownDimension = (d) => DIMENSIONS.includes(d) || Boolean(parseNativeBudgetDimension(d));
const nativeActive = (limits) =>
  activeHardDimensions(limits).some((d) => parseNativeBudgetDimension(d));
const sameVector = (a, b) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

function normalizeForecasts(value = []) {
  if (!Array.isArray(value)) throw new TypeError("forecasts must be an array");
  return structuredClone(value);
}

function requireText(value, name) {
  if (typeof value !== "string" || value.length === 0) throw new TypeError(`${name} is required`);
  return value;
}

export function activeHardDimensions(limits) {
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) return [];
  return [
    ...DIMENSIONS.filter((dimension) => Object.hasOwn(limits, dimension)),
    ...Object.keys(limits)
      .filter((d) => parseNativeBudgetDimension(d))
      .sort(),
  ];
}

function denseZero() {
  return Object.fromEntries(DIMENSIONS.map((dimension) => [dimension, 0]));
}

function zeros(active) {
  return Object.fromEntries(active.map((dimension) => [dimension, 0]));
}

function add(left, right, active) {
  return Object.fromEntries(
    active.map((dimension) => [dimension, left[dimension] + right[dimension]])
  );
}

function subtract(left, right, active) {
  return Object.fromEntries(
    active.map((dimension) => [dimension, left[dimension] - right[dimension]])
  );
}

function exceeds(left, right, active) {
  return active.find((dimension) => left[dimension] > right[dimension]) || null;
}

/**
 * Accept a non-empty subset of the known hard dimensions.
 * An omitted dimension is not part of the grant.
 */
function normalizeGrantLimits(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name} is required`);
  }
  for (const key of Object.keys(value)) {
    if (!knownDimension(key)) {
      throw new TypeError(`${name}.${key} is not a known execution-budget dimension`);
    }
  }
  const out = {};
  for (const dimension of activeHardDimensions(value)) {
    if (!Object.hasOwn(value, dimension)) continue;
    const amount = value[dimension];
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new TypeError(`${name}.${dimension} must be a non-negative integer`);
    }
    out[dimension] = amount;
  }
  if (Object.keys(out).length === 0) {
    throw new TypeError(`${name} must name at least one hard dimension`);
  }
  return out;
}

/**
 * Demand and usage must name exactly the active hard dimensions.
 * Missing is not zero, and an extra dimension does not extend the grant.
 */
export function matchHardUsage(usage, template) {
  return normalizeExactVector(usage, "usage", template);
}

function normalizeExactVector(value, name, template) {
  const active = activeHardDimensions(template);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      error: "invalid_hard_budget_vector",
      dimension: null,
      reason: `${name} is required`,
    };
  }
  for (const key of Object.keys(value)) {
    if (!knownDimension(key)) {
      return {
        ok: false,
        error: "unknown_hard_dimension",
        dimension: key,
        reason: `${name}.${key} is not a known execution-budget dimension`,
      };
    }
    if (!active.includes(key)) {
      return {
        ok: false,
        error: "inactive_hard_dimension",
        dimension: key,
        reason: `${name}.${key} is not an active hard dimension`,
      };
    }
  }
  const vector = {};
  for (const dimension of active) {
    if (!Object.hasOwn(value, dimension)) {
      return {
        ok: false,
        error: "missing_active_hard_dimension",
        dimension,
        reason: `${name}.${dimension} must be a non-negative integer`,
      };
    }
    const amount = value[dimension];
    if (!Number.isSafeInteger(amount) || amount < 0) {
      return {
        ok: false,
        error: "invalid_hard_dimension",
        dimension,
        reason: `${name}.${dimension} must be a non-negative integer`,
      };
    }
    vector[dimension] = amount;
  }
  return { ok: true, vector };
}

function readActive(value, template, name) {
  const parsed = normalizeExactVector(value, name, template);
  if (!parsed.ok)
    throw new TypeError(parsed.reason || `${name} does not match the active hard dimensions`);
  return parsed.vector;
}

function rejectedVector(parsed, snapshot) {
  return {
    ok: false,
    error: parsed.error,
    dimension: parsed.dimension,
    reason: parsed.reason,
    snapshot,
  };
}

/**
 * Create one budget ledger. Calls are synchronous so reserve is atomic within
 * this reference process; a persistent adapter must preserve that invariant.
 */
export function createMemoryExecutionBudgetLedger({ budget_id, limits, now = Date.now } = {}) {
  requireText(budget_id, "budget_id");
  const maximum = normalizeGrantLimits(limits, "limits");
  const active = activeHardDimensions(maximum);
  const reservations = new Map();
  const idempotency = new Map();
  let reserved = zeros(active);
  let settled = zeros(active);
  let version = 1;

  function snapshot() {
    return {
      budget_id,
      version,
      limits: { ...maximum },
      reserved: { ...reserved },
      settled: { ...settled },
      available: subtract(maximum, add(reserved, settled, active), active),
    };
  }

  return {
    reserve({ idempotency_key, expected_version, demand, forecasts = [] } = {}) {
      requireText(idempotency_key, "idempotency_key");
      const parsed = normalizeExactVector(demand, "demand", maximum);
      if (!parsed.ok) return rejectedVector(parsed, snapshot());
      const requested = parsed.vector;
      const existingId = idempotency.get(idempotency_key);
      if (existingId) {
        if (nativeActive(maximum) && !sameVector(reservations.get(existingId).demand, requested))
          return { ok: false, error: "native_reservation_retry_mismatch", snapshot: snapshot() };
        return {
          ok: true,
          duplicate: true,
          reservation: structuredClone(reservations.get(existingId)),
          snapshot: snapshot(),
        };
      }
      if (!Number.isInteger(expected_version) || expected_version !== version) {
        return { ok: false, error: "budget_version_conflict", snapshot: snapshot() };
      }

      if (active.some((d) => !nativeWindowOpen(d, now())))
        return { ok: false, error: "native_budget_window_closed", snapshot: snapshot() };
      const next = add(add(reserved, settled, active), requested, active);
      const exceeded = exceeds(next, maximum, active);
      if (exceeded) {
        return { ok: false, error: "budget_exhausted", dimension: exceeded, snapshot: snapshot() };
      }
      const reservation = {
        reservation_id: `reservation:${budget_id}:${reservations.size + 1}`,
        budget_id,
        idempotency_key,
        demand: requested,
        forecasts: normalizeForecasts(forecasts),
        status: "reserved",
        settled: zeros(active),
      };
      reservations.set(reservation.reservation_id, reservation);
      idempotency.set(idempotency_key, reservation.reservation_id);
      reserved = add(reserved, requested, active);
      version += 1;
      return {
        ok: true,
        duplicate: false,
        reservation: structuredClone(reservation),
        snapshot: snapshot(),
      };
    },

    settle({ reservation_id, expected_version, usage } = {}) {
      requireText(reservation_id, "reservation_id");
      const reservation = reservations.get(reservation_id);
      if (!reservation) return { ok: false, error: "unknown_reservation", snapshot: snapshot() };
      const parsed = normalizeExactVector(usage, "usage", reservation.demand);
      if (!parsed.ok) return rejectedVector(parsed, snapshot());
      const observed = parsed.vector;
      if (reservation.status !== "reserved") {
        return { ok: false, error: "reservation_not_active", snapshot: snapshot() };
      }
      if (!Number.isInteger(expected_version) || expected_version !== version) {
        return { ok: false, error: "budget_version_conflict", snapshot: snapshot() };
      }
      const exceeded = exceeds(observed, reservation.demand, active);
      if (exceeded) {
        return {
          ok: false,
          error: "usage_exceeds_reservation",
          dimension: exceeded,
          snapshot: snapshot(),
        };
      }
      reservation.status = "settled";
      reservation.settled = observed;
      reserved = subtract(reserved, reservation.demand, active);
      settled = add(settled, observed, active);
      version += 1;
      return {
        ok: true,
        reservation: structuredClone(reservation),
        released: subtract(reservation.demand, observed, active),
        snapshot: snapshot(),
      };
    },

    release({ reservation_id, expected_version } = {}) {
      requireText(reservation_id, "reservation_id");
      const reservation = reservations.get(reservation_id);
      if (!reservation) return { ok: false, error: "unknown_reservation", snapshot: snapshot() };
      if (reservation.status !== "reserved") {
        return { ok: false, error: "reservation_not_active", snapshot: snapshot() };
      }
      if (!Number.isInteger(expected_version) || expected_version !== version) {
        return { ok: false, error: "budget_version_conflict", snapshot: snapshot() };
      }
      reservation.status = "released";
      reserved = subtract(reserved, reservation.demand, active);
      version += 1;
      return { ok: true, reservation: structuredClone(reservation), snapshot: snapshot() };
    },

    snapshot,
  };
}

function executionBudgetTopic(budgetId) {
  return `execution-budget:${budgetId}`;
}

function listTopicEvents(store, topic) {
  if (typeof store?.listTopic === "function") return store.listTopic(topic);
  if (typeof store?.replay === "function") {
    return store.replay().filter((event) => event?.topic?.id === topic);
  }
  throw new TypeError("COP event store must provide listTopic() or replay()");
}

function zeroLike(template) {
  const active = activeHardDimensions(template);
  return zeros(active.length > 0 ? active : DIMENSIONS);
}

function projectEventLedger({ budget_id, limits, events, require_authority_grant = false }) {
  const relevant = [];
  let version = 0;
  let authority_version = 0;
  let mandate_ref = null;
  let authoritative_limits = null;
  let accounting_mode;
  let has_grant = false;

  for (const event of events) {
    version = Math.max(version, event.topic?.seq || 0);
    const payload = event.payload || {};
    if (payload.budget_id !== budget_id) continue;
    relevant.push(event);
    if (event.event_type === "ExecutionBudgetGrant" || payload.kind === "ExecutionBudgetGrant") {
      has_grant = true;
      mandate_ref = payload.mandate_ref || mandate_ref;
      authority_version = Math.max(authority_version, payload.authority_version || 1);
      authoritative_limits = normalizeGrantLimits(payload.limits, "grant.limits");
      accounting_mode = payload.accounting_mode;
    }
  }

  // No grant under require_authority_grant is absence of authority, so every
  // dimension of the supplied fallback has zero capacity. That is not an
  // omitted dimension of a sparse grant.
  const effectiveLimits = authoritative_limits
    ? { ...authoritative_limits }
    : require_authority_grant
      ? zeroLike(limits)
      : limits
        ? { ...limits }
        : denseZero();
  const active = activeHardDimensions(effectiveLimits);
  const reservations = new Map();
  let reserved = zeros(active);
  let settled = zeros(active);
  const observation = {
    accounting_mode,
    limits: effectiveLimits,
    reserved,
    settled,
    pending_observation: null,
  };

  for (const event of relevant) {
    const payload = event.payload || {};
    if (event.event_type === "ExecutionBudgetGrant" || payload.kind === "ExecutionBudgetGrant") {
      continue;
    }
    observation.reserved = reserved;
    observation.settled = settled;
    if (applyNativeObservation(observation, event)) {
      settled = observation.settled;
      continue;
    }
    if (event.event_type === "ExecutionBudgetReservation") {
      if (observation.pending_observation) throw Error("native_observation_pending");
      if (reservations.has(payload.reservation?.reservation_id)) continue;
      const reservation = structuredClone(payload.reservation);
      reservations.set(reservation.reservation_id, reservation);
      reserved = add(
        reserved,
        readActive(reservation.demand, effectiveLimits, "reservation.demand"),
        active
      );
      continue;
    }
    const reservation = reservations.get(payload.reservation_id);
    if (!reservation || reservation.status !== "reserved") continue;
    if (event.event_type === "ExecutionBudgetUsageUnknown") {
      reservation.usage_unknown = payload.evidence_ref;
    } else if (event.event_type === "ExecutionBudgetSettlement") {
      const usage = readActive(payload.usage, effectiveLimits, "settlement.usage");
      reservation.status = "settled";
      reservation.settled = usage;
      reserved = subtract(
        reserved,
        readActive(reservation.demand, effectiveLimits, "reservation.demand"),
        active
      );
      settled = add(settled, usage, active);
    } else if (event.event_type === "ExecutionBudgetRelease") {
      reservation.status = "released";
      reserved = subtract(
        reserved,
        readActive(reservation.demand, effectiveLimits, "reservation.demand"),
        active
      );
    }
  }

  return {
    reservations,
    snapshot: {
      budget_id,
      version,
      authority_version,
      mandate_ref,
      has_grant,
      ...(accounting_mode
        ? { accounting_mode, pending_observation: observation.pending_observation }
        : {}),
      limits: { ...effectiveLimits },
      reserved,
      settled,
      available: subtract(effectiveLimits, add(reserved, settled, active), active),
    },
  };
}

/**
 * Record an authoritative execution-budget grant into the durable event store.
 *
 * @param {object} store - COP store with .append()
 * @param {object} input
 * @param {string} input.budget_id
 * @param {string} input.mandate_ref
 * @param {string} input.principal_ref
 * @param {object} input.limits
 * @param {number} [input.authority_version]
 * @param {string} [input.topic_id]
 * @param {string} [input.reason]
 */
export function recordExecutionBudgetGrant(store, input) {
  if (!store || typeof store.append !== "function") {
    throw new TypeError("COP event store must provide append()");
  }
  requireText(input?.budget_id, "budget_id");
  requireText(input?.mandate_ref, "mandate_ref");
  requireText(input?.principal_ref, "principal_ref");
  const normalizedLimits = normalizeGrantLimits(input.limits, "limits");
  const topic = input.topic_id || executionBudgetTopic(input.budget_id);
  const mode = input.accounting_mode;
  if (mode !== undefined && !isObservationGrant(mode, normalizedLimits))
    throw TypeError("invalid_native_observation_grant");
  // Accounting mode is immutable within one budget identity. No refill or
  // reinterpretation of legacy reservations when the daily policy changes.
  const earlier =
    typeof store.lastBudgetGrant === "function"
      ? store.lastBudgetGrant(topic)
      : typeof store.listTopic === "function" || typeof store.replay === "function"
        ? listTopicEvents(store, topic).find((e) => e.event_type === "ExecutionBudgetGrant")
        : null;
  if (earlier && earlier.payload.accounting_mode !== mode)
    throw Error("budget_accounting_mode_conflict");
  const version =
    Number.isInteger(input.authority_version) && input.authority_version > 0
      ? input.authority_version
      : 1;

  const result = store.append({
    event_type: "ExecutionBudgetGrant",
    topic_id: topic,
    epistemic_status: "normative",
    actor_ref: input.principal_ref,
    subject_ref: input.mandate_ref,
    mandate_ref: input.mandate_ref,
    visibility: "restricted",
    payload: {
      kind: "ExecutionBudgetGrant",
      budget_id: input.budget_id,
      mandate_ref: input.mandate_ref,
      principal_ref: input.principal_ref,
      limits: normalizedLimits,
      ...(mode ? { accounting_mode: mode } : {}),
      authority_version: version,
      reason: input.reason || null,
      granted_at: new Date().toISOString(),
    },
    idempotency_key: `execution-budget:grant:${input.budget_id}:v${version}`,
  });

  if (!result.ok) {
    throw new Error(`execution_budget_grant_append_failed:${result.error}`);
  }

  return {
    ok: true,
    budget_id: input.budget_id,
    mandate_ref: input.mandate_ref,
    authority_version: version,
    limits: normalizedLimits,
    event: result.event,
  };
}

/**
 * Project an execution-budget ledger from append-only COP events.
 *
 * The event store's topic sequence is the optimistic-lock version. A stale
 * writer therefore records nothing and receives the current snapshot; an
 * uncertain forecast stays evidence on a reservation, never a capacity claim.
 * The supplied store must durably make `append()` and the expected topic
 * sequence atomic before this adapter is used for consequential work.
 */
export function createEventSourcedExecutionBudgetLedger({
  store,
  budget_id,
  limits,
  event_context = {},
  require_authority_grant = false,
  now = Date.now,
} = {}) {
  requireText(budget_id, "budget_id");
  const fallbackLimits = limits ? normalizeGrantLimits(limits, "limits") : denseZero();
  if (!store || typeof store.append !== "function") {
    throw new TypeError("COP event store must provide append()");
  }
  const topic = executionBudgetTopic(budget_id);

  // Fast path for repeated reads/checkpoints on a stable SQLite topic.
  // The store's transactional topic commitment is the invalidation token.
  let cached = null;
  let cachedVersion = -1;
  function current() {
    const version = store.topicCommitment?.(topic)?.seq ?? 0;
    if (cached && version === cachedVersion) return cached;
    const projection = store.budgetProjection?.(topic);
    if (projection && projection.snapshot.version === version) {
      cached = projection;
      cachedVersion = version;
      return projection;
    }
    const state = projectEventLedger({
      budget_id,
      limits: fallbackLimits,
      events: listTopicEvents(store, topic),
      require_authority_grant,
    });
    if (typeof store.topicCommitment === "function") {
      if (state.snapshot.has_grant) store.seedBudgetProjection?.(topic, state);
      cached = store.budgetProjection?.(topic) || state;
      cachedVersion = state.snapshot.version;
    }
    return state;
  }

  function applyLocal(event) {
    if (!cached || cachedVersion !== event.topic.seq - 1) return;
    const snap = cached.snapshot,
      active = activeHardDimensions(snap.limits);
    const payload = event.payload;
    if (applyNativeObservation(snap, event)) {
      // Shared transition above updates the cached balance.
    } else if (event.event_type === "ExecutionBudgetReservation") {
      const reservation = structuredClone(payload.reservation);
      cached.reservations.set(reservation.reservation_id, reservation);
      snap.reserved = add(snap.reserved, reservation.demand, active);
    } else if (event.event_type === "ExecutionBudgetUsageUnknown") {
      const reservation = cached.reservations.get(payload.reservation_id);
      if (!reservation || reservation.status !== "reserved") {
        cached = null;
        return;
      }
      reservation.usage_unknown = payload.evidence_ref;
    } else if (
      event.event_type === "ExecutionBudgetSettlement" ||
      event.event_type === "ExecutionBudgetRelease"
    ) {
      const reservation = cached.reservations.get(payload.reservation_id);
      if (!reservation || reservation.status !== "reserved") {
        cached = null;
        return;
      }
      snap.reserved = subtract(snap.reserved, reservation.demand, active);
      if (event.event_type === "ExecutionBudgetSettlement") {
        reservation.status = "settled";
        reservation.settled = structuredClone(payload.usage);
        snap.settled = add(snap.settled, payload.usage, active);
      } else reservation.status = "released";
    } else {
      cached = null;
      return;
    }
    snap.version = event.topic.seq;
    snap.available = subtract(snap.limits, add(snap.reserved, snap.settled, active), active);
    cachedVersion = snap.version;
  }
  function append(event_type, expected_version, idempotency_key, payload) {
    const result = store.append({
      ...event_context,
      event_type,
      topic: { id: topic, seq: expected_version + 1 },
      idempotency_key,
      epistemic_status: "observed",
      visibility: "restricted",
      payload: { budget_id, ...payload },
    });
    if (result.ok && !result.duplicate && result.event) {
      const persisted = store.budgetProjection?.(topic);
      if (persisted && persisted.snapshot.version === result.event.topic.seq) {
        cached = persisted;
        cachedVersion = persisted.snapshot.version;
      } else applyLocal(result.event);
    }
    return result;
  }

  function conflict(snapshot) {
    return { ok: false, error: "budget_version_conflict", snapshot };
  }

  return {
    reserve({ idempotency_key, expected_version, demand, forecasts = [] } = {}) {
      requireText(idempotency_key, "idempotency_key");
      const state = current();
      if (require_authority_grant && !state.snapshot.has_grant) {
        return { ok: false, error: "budget_not_authorized", snapshot: state.snapshot };
      }
      if (state.snapshot.pending_observation)
        return { ok: false, error: "native_observation_pending", snapshot: state.snapshot };
      const parsed = normalizeExactVector(demand, "demand", state.snapshot.limits);
      if (!parsed.ok) return rejectedVector(parsed, state.snapshot);
      const requested = parsed.vector;
      const existing = state.reservations.get(`reservation:${budget_id}:${idempotency_key}`);
      if (existing) {
        if (nativeActive(state.snapshot.limits) && !sameVector(existing.demand, requested))
          return {
            ok: false,
            error: "native_reservation_retry_mismatch",
            snapshot: state.snapshot,
          };
        return {
          ok: true,
          duplicate: true,
          reservation: structuredClone(existing),
          snapshot: state.snapshot,
        };
      }
      if (!Number.isInteger(expected_version) || expected_version !== state.snapshot.version) {
        return conflict(state.snapshot);
      }
      const active = activeHardDimensions(state.snapshot.limits);
      if (active.some((d) => !nativeWindowOpen(d, now())))
        return { ok: false, error: "native_budget_window_closed", snapshot: state.snapshot };
      const next = add(
        add(state.snapshot.reserved, state.snapshot.settled, active),
        requested,
        active
      );
      const dimension = exceeds(next, state.snapshot.limits, active);
      if (dimension) {
        return { ok: false, error: "budget_exhausted", dimension, snapshot: state.snapshot };
      }

      const reservation = {
        reservation_id: `reservation:${budget_id}:${idempotency_key}`,
        budget_id,
        idempotency_key,
        demand: requested,
        forecasts: normalizeForecasts(forecasts),
        status: "reserved",
        settled: zeros(active),
      };
      const result = append(
        "ExecutionBudgetReservation",
        expected_version,
        `execution-budget:reserve:${budget_id}:${idempotency_key}`,
        { reservation }
      );
      if (!result.ok) return conflict(current().snapshot);
      const after = current();
      return {
        ok: true,
        duplicate: Boolean(result.duplicate),
        reservation: structuredClone(after.reservations.get(reservation.reservation_id)),
        snapshot: after.snapshot,
      };
    },

    settle({ reservation_id, expected_version, usage, idempotency_key, evidence = null } = {}) {
      requireText(reservation_id, "reservation_id");
      const key = idempotency_key || `settle:${reservation_id}`;
      const appendKey = `execution-budget:settle:${budget_id}:${key}`;
      const state = current();
      const reservation = state.reservations.get(reservation_id);
      if (!reservation)
        return { ok: false, error: "unknown_reservation", snapshot: state.snapshot };
      const parsed = normalizeExactVector(usage, "usage", reservation.demand);
      if (!parsed.ok) return rejectedVector(parsed, state.snapshot);
      const observed = parsed.vector;
      const active = activeHardDimensions(state.snapshot.limits);
      const prior =
        store.eventByIdempotency?.(appendKey) ??
        (store.eventByIdempotency
          ? null
          : listTopicEvents(store, topic).find((event) => event.idempotency_key === appendKey));
      if (prior) {
        const priorUsage = readActive(
          prior.payload.usage,
          state.snapshot.limits,
          "settlement.usage"
        );
        const demand = readActive(reservation.demand, state.snapshot.limits, "reservation.demand");
        if (
          nativeActive(demand) &&
          (prior.payload.reservation_id !== reservation_id || !sameVector(priorUsage, observed))
        )
          return { ok: false, error: "native_settlement_retry_mismatch", snapshot: state.snapshot };
        return {
          ok: true,
          duplicate: true,
          reservation: structuredClone(reservation),
          released: subtract(demand, priorUsage, active),
          snapshot: state.snapshot,
        };
      }
      if (reservation.status !== "reserved") {
        return { ok: false, error: "reservation_not_active", snapshot: state.snapshot };
      }
      if (!Number.isInteger(expected_version) || expected_version !== state.snapshot.version) {
        return conflict(state.snapshot);
      }
      const demand = readActive(reservation.demand, state.snapshot.limits, "reservation.demand");
      const dimension = exceeds(observed, demand, active);
      if (dimension) {
        return {
          ok: false,
          error: "usage_exceeds_reservation",
          dimension,
          snapshot: state.snapshot,
        };
      }
      if (
        reservation.usage_unknown &&
        (typeof evidence?.evidence_ref !== "string" || !evidence.evidence_ref)
      )
        return {
          ok: false,
          error: "native_reconciliation_evidence_required",
          snapshot: state.snapshot,
        };
      const result = append("ExecutionBudgetSettlement", expected_version, appendKey, {
        reservation_id,
        usage: observed,
        ...(evidence ? { evidence: structuredClone(evidence) } : {}),
      });
      if (!result.ok) return conflict(current().snapshot);
      const after = current();
      const settledReservation = after.reservations.get(reservation_id);
      return {
        ok: true,
        duplicate: Boolean(result.duplicate),
        reservation: structuredClone(settledReservation),
        released: subtract(
          readActive(reservation.demand, state.snapshot.limits, "reservation.demand"),
          observed,
          active
        ),
        snapshot: after.snapshot,
      };
    },

    /** Durable admission with no quantity. Caller must have independently
     * verified the issued policy and provider enforcement before invoking. */
    startObservation({ idempotency_key, expected_version, request_hash } = {}) {
      requireText(idempotency_key, "idempotency_key");
      const state = current(),
        snap = state.snapshot;
      if (!snap.has_grant || !isObservationGrant(snap.accounting_mode, snap.limits))
        return { ok: false, error: "native_observation_grant_required", snapshot: snap };
      if (typeof request_hash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(request_hash))
        return { ok: false, error: "invalid_observation_request_hash", snapshot: snap };
      const key = `execution-budget:observe-start:${budget_id}:${idempotency_key}`;
      const observation_id = `observation:${budget_id}:${idempotency_key}`;
      const prior = store.eventByIdempotency
        ? store.eventByIdempotency(key)
        : listTopicEvents(store, topic).find((e) => e.idempotency_key === key);
      if (prior)
        return prior.payload.request_hash === request_hash
          ? { ok: true, duplicate: true, observation_id, event: prior, snapshot: snap }
          : { ok: false, error: "native_observation_retry_mismatch", snapshot: snap };
      if (expected_version !== snap.version) return conflict(snap);
      const d = Object.keys(snap.limits)[0];
      if (!nativeWindowOpen(d, now()))
        return { ok: false, error: "native_budget_window_closed", snapshot: snap };
      if (snap.pending_observation)
        return { ok: false, error: "native_observation_pending", snapshot: snap };
      if (snap.reserved[d] !== 0 || snap.available[d] <= 0)
        return { ok: false, error: "budget_exhausted", snapshot: snap };
      const result = append("ExecutionBudgetObservationStarted", expected_version, key, {
        observation_id,
        request_hash,
      });
      if (!result.ok) return conflict(current().snapshot);
      return {
        ok: true,
        duplicate: !!result.duplicate,
        observation_id,
        event: result.event,
        snapshot: current().snapshot,
      };
    },
    /** Record actual usage even if it exceeds the grant. Do not authorize
     * further work from a depleted/negative balance. Unknown stays pending. */
    recordObservation({ observation_id, expected_version, usage, evidence } = {}) {
      requireText(observation_id, "observation_id");
      const state = current(),
        snap = state.snapshot;
      if (!snap.has_grant || !isObservationGrant(snap.accounting_mode, snap.limits))
        return { ok: false, error: "native_observation_grant_required", snapshot: snap };
      const parsed = normalizeExactVector(usage, "usage", snap.limits);
      if (!parsed.ok) return rejectedVector(parsed, snap);
      const key = `execution-budget:observe-record:${budget_id}:${observation_id}`;
      const prior = store.eventByIdempotency
        ? store.eventByIdempotency(key)
        : listTopicEvents(store, topic).find((e) => e.idempotency_key === key);
      if (prior)
        return sameVector(prior.payload.usage, parsed.vector)
          ? { ok: true, duplicate: true, event: prior, snapshot: snap }
          : { ok: false, error: "native_observation_retry_mismatch", snapshot: snap };
      if (expected_version !== snap.version) return conflict(snap);
      if (snap.pending_observation?.observation_id !== observation_id)
        return { ok: false, error: "native_observation_not_pending", snapshot: snap };
      if (typeof evidence?.evidence_ref !== "string" || !evidence.evidence_ref)
        return { ok: false, error: "native_reconciliation_evidence_required", snapshot: snap };
      const d = Object.keys(snap.limits)[0];
      if (!Number.isSafeInteger(snap.settled[d] + parsed.vector[d]))
        return { ok: false, error: "native_observation_overflow", snapshot: snap };
      const result = append("ExecutionBudgetObservationRecorded", expected_version, key, {
        observation_id,
        usage: parsed.vector,
        evidence: structuredClone(evidence),
      });
      if (!result.ok) return conflict(current().snapshot);
      return {
        ok: true,
        duplicate: !!result.duplicate,
        event: result.event,
        snapshot: current().snapshot,
      };
    },

    markUsageUnknown({ reservation_id, expected_version, evidence_ref } = {}) {
      requireText(evidence_ref, "evidence_ref");
      const state = current(),
        r = state.reservations.get(reservation_id);
      if (!r || r.status !== "reserved" || !nativeActive(r.demand))
        return { ok: false, error: "native_reservation_not_active", snapshot: state.snapshot };
      if (r.usage_unknown)
        return r.usage_unknown === evidence_ref
          ? { ok: true, duplicate: true, snapshot: state.snapshot }
          : { ok: false, error: "native_unknown_retry_mismatch", snapshot: state.snapshot };
      if (expected_version !== state.snapshot.version) return conflict(state.snapshot);
      const result = append(
        "ExecutionBudgetUsageUnknown",
        expected_version,
        "execution-budget:unknown:" + budget_id + ":" + reservation_id,
        { reservation_id, evidence_ref }
      );
      if (!result.ok) return conflict(current().snapshot);
      return { ok: true, duplicate: !!result.duplicate, snapshot: current().snapshot };
    },

    release({ reservation_id, expected_version, idempotency_key } = {}) {
      requireText(reservation_id, "reservation_id");
      const key = idempotency_key || `release:${reservation_id}`;
      const appendKey = `execution-budget:release:${budget_id}:${key}`;
      const state = current();
      const reservation = state.reservations.get(reservation_id);
      if (!reservation)
        return { ok: false, error: "unknown_reservation", snapshot: state.snapshot };
      if (
        store.eventByIdempotency
          ? store.eventByIdempotency(appendKey)
          : listTopicEvents(store, topic).some((event) => event.idempotency_key === appendKey)
      ) {
        return {
          ok: true,
          duplicate: true,
          reservation: structuredClone(reservation),
          snapshot: state.snapshot,
        };
      }
      if (reservation.status !== "reserved") {
        return { ok: false, error: "reservation_not_active", snapshot: state.snapshot };
      }
      if (!Number.isInteger(expected_version) || expected_version !== state.snapshot.version) {
        return conflict(state.snapshot);
      }
      if (reservation.usage_unknown)
        return {
          ok: false,
          error: "native_usage_requires_reconciliation",
          snapshot: state.snapshot,
        };
      const result = append("ExecutionBudgetRelease", expected_version, appendKey, {
        reservation_id,
      });
      if (!result.ok) return conflict(current().snapshot);
      const after = current();
      return {
        ok: true,
        duplicate: Boolean(result.duplicate),
        reservation: structuredClone(after.reservations.get(reservation_id)),
        snapshot: after.snapshot,
      };
    },

    snapshot() {
      return structuredClone(current().snapshot);
    },
  };
}

export { DIMENSIONS };
