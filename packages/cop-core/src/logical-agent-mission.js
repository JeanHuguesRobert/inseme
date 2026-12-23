/**
 * Dispatch one packet to a durable member of a composite Twin.
 *
 * The member's identity and assignment NEVER manufacture authority. In the
 * supervised phase John stays the responsible COP LogicalAgent and the member
 * is a named specialization of a replaceable execution handler. Once the
 * member has its own independently valid Mandate, the same route may use that
 * member as the responsible LogicalAgent.
 */
import { projectLogicalAgent } from "./logical-agent-composition.js";
import { assignPacketWork, projectPacketWorkAssignment } from "./packet-work-assignment.js";
import { evaluateMandate, invokeGovernedCapability } from "./governed-act.js";
import { hashPayload } from "./cop-event-envelope.js";

const ref = (x) => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:/@-]{2,255}$/.test(x);
const fail = (status, extra = {}) => ({ ok: false, status, called_provider: false, ...extra });

/** Resolve one explicit successor to the reconciled legacy proposal. The
 * original mission and its consumed Step remain unchanged. The trusted host
 * supplies the exact settlement witness, not a freely chosen attempt ID.
 * This narrow migration case is not automatic retry or a grant of authority.
 * Future failure dispositions need their own evidence contract. */
export function resolveLogicalMissionAttempt({
  store,
  packet_ref,
  mission_id,
  budget_id,
  prior_settlement_ref = null,
} = {}) {
  const base = "twin-member:" + packet_ref + ":" + mission_id;
  if (prior_settlement_ref === null) return { ok: true, idempotency_key: base, attempt: null };
  const denied = () => ({ ok: false, error: "member_attempt_predecessor_unverified" });
  if (
    !ref(packet_ref) ||
    !ref(mission_id) ||
    !ref(budget_id) ||
    !ref(prior_settlement_ref) ||
    typeof store?.eventById !== "function" ||
    store.auditTopicCommitment?.(packet_ref)?.ok !== true ||
    store.auditTopicCommitment?.("execution-budget:" + budget_id)?.ok !== true
  )
    return denied();
  const reservation_id = "reservation:" + budget_id + ":" + base + ":reserve";
  const settlement = store.eventById(prior_settlement_ref);
  const evidence = settlement?.payload?.evidence;
  const reservation =
    typeof evidence?.reservation_event_ref === "string"
      ? store.eventById(evidence.reservation_event_ref)
      : null;
  const digest = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
  if (
    reservation?.event_type !== "ExecutionBudgetReservation" ||
    reservation.topic.id !== "execution-budget:" + budget_id ||
    reservation.idempotency_key !==
      "execution-budget:reserve:" + budget_id + ":" + base + ":reserve" ||
    reservation.payload?.reservation?.reservation_id !== reservation_id ||
    hashPayload(reservation.payload.reservation.demand) !== hashPayload({ max_steps: 1 }) ||
    settlement?.event_type !== "ExecutionBudgetSettlement" ||
    settlement.event_id !== prior_settlement_ref ||
    settlement.topic.id !== "execution-budget:" + budget_id ||
    settlement.idempotency_key !==
      "execution-budget:settle:" + budget_id + ":" + base + ":settle" ||
    settlement.topic.seq <= reservation.topic.seq ||
    settlement.payload?.reservation_id !== reservation_id ||
    hashPayload(settlement.payload.usage) !== hashPayload({ max_steps: 1 }) ||
    evidence?.kind !== "historical_provider_consumption_reconciliation" ||
    evidence.proposal_outcome !== "text_only_not_native_tool_proposal" ||
    evidence.reservation_event_ref !== reservation.event_id ||
    typeof evidence.evidence_ref !== "string" ||
    !evidence.evidence_ref.startsWith("sha256:") ||
    !digest(evidence.evidence_ref.slice(7)) ||
    !digest(evidence.provider_log_sha256) ||
    !ref(evidence.request_ref) ||
    hashPayload(evidence.observed_usage) !== hashPayload({ max_steps: 1 })
  )
    return denied();
  const attempt = {
    attempt_ref:
      "attempt:" + hashPayload({ packet_ref, mission_id, prior_settlement_ref }).slice(7),
    prior_settlement_ref,
    prior_reservation_ref: reservation.event_id,
  };
  // An existing successful or incompatible invocation is not a reason to
  // start this successor. Only its own exact replay is admissible.
  const invocations = store
    .listTopic(packet_ref)
    .filter(
      (e) =>
        e.payload?.kind === "CapabilityInvocation" && e.payload.input?.mission_id === mission_id
    );
  if (
    invocations.length > 1 ||
    invocations.some((e) => hashPayload(e.payload.input?.mission_attempt) !== hashPayload(attempt))
  )
    return denied();
  return { ok: true, attempt, idempotency_key: base + ":" + attempt.attempt_ref };
}

export async function dispatchLogicalAgentMission({
  store,
  agent_ref,
  packet_ref,
  mission_id,
  commissioned_by_agent_ref,
  identity,
  capability,
  handler,
  ledger,
  demand,
  input = {},
  source_ref = null,
  prior_settlement_ref = null,
} = {}) {
  if (
    !store ||
    typeof store.transaction !== "function" ||
    !ref(agent_ref) ||
    !ref(packet_ref) ||
    !packet_ref.startsWith("packet:") ||
    !ref(mission_id) ||
    !ref(commissioned_by_agent_ref) ||
    !ref(identity?.principal_ref) ||
    !ref(identity?.logical_agent_ref) ||
    !ref(identity?.mandate_ref) ||
    !ref(capability) ||
    !ref(handler?.id) ||
    typeof handler?.invoke !== "function" ||
    !ledger ||
    typeof ledger.reserve !== "function" ||
    !demand ||
    typeof demand !== "object" ||
    (source_ref !== null && !ref(source_ref))
  )
    return fail("invalid_mission");
  const actor = projectLogicalAgent(store, { agent_ref });
  if (!actor.ok) return fail(actor.status);
  if (!actor.exists) return fail("agent_not_declared");
  if (actor.status !== "available")
    return fail("agent_not_available", { agent_status: actor.status });
  const autonomous = identity.logical_agent_ref === agent_ref;
  const supervised =
    identity.logical_agent_ref === commissioned_by_agent_ref &&
    agent_ref !== identity.logical_agent_ref;
  if (!autonomous && !supervised) return fail("agent_authority_mismatch");
  // Group membership and reportsTo are descriptive, never a grant.
  if (!autonomous && actor.reports_to !== commissioned_by_agent_ref)
    return fail("supervision_not_declared");
  if (autonomous && commissioned_by_agent_ref === agent_ref)
    return fail("self_commission_forbidden");
  const granted = evaluateMandate(store, {
    mandate_ref: identity.mandate_ref,
    version_pin: identity.version_pin ?? null,
    expected_principal_ref: identity.principal_ref,
    expected_actor_ref: identity.logical_agent_ref,
    capability,
    demand,
  });
  if (!granted.granted) return fail("mandate_refused", { error: granted.error });
  if (prior_settlement_ref !== null && handler.durableDispatch !== true)
    return fail("member_attempt_durable_dispatch_required");
  const execution = resolveLogicalMissionAttempt({
    store,
    packet_ref,
    mission_id,
    budget_id: ledger.snapshot().budget_id,
    prior_settlement_ref,
  });
  if (!execution.ok) return fail(execution.error, { error: execution.error });
  const prior = projectPacketWorkAssignment(store, { packet_ref });
  if (!prior.ok) return fail(prior.status);
  if (prior.status === "assigned") {
    if (
      prior.responsible_agent_ref !== agent_ref ||
      prior.commissioned_by_agent_ref !== commissioned_by_agent_ref
    )
      return fail("assignment_conflict");
  } else {
    const assignment = assignPacketWork(store, {
      packet_ref,
      assignment_id: mission_id,
      responsible_agent_ref: agent_ref,
      commissioned_by_agent_ref,
      source_ref,
      expected_revision: prior.revision,
    });
    if (!assignment.ok) return fail(assignment.status);
  }
  const result = await invokeGovernedCapability({
    store,
    ledger,
    handler,
    identity: { ...identity, topic_id: packet_ref },
    capability,
    demand,
    input: {
      ...input,
      ...(execution.attempt ? { mission_id, mission_attempt: execution.attempt } : {}),
      assigned_agent_ref: agent_ref,
      authority_agent_ref: identity.logical_agent_ref,
      agent_profile_ref: actor.profile_ref,
    },
    packet_id: packet_ref,
    idempotency_key: execution.idempotency_key,
  });
  return {
    ...result,
    agent_ref,
    packet_ref,
    mission_id,
    ...(execution.attempt ? { mission_attempt: execution.attempt } : {}),
    authority_agent_ref: identity.logical_agent_ref,
    execution_relation: autonomous ? "mandated_logical_agent" : "supervised_member_handler",
    status: result.ok ? "completed" : result.called_provider ? "execution_failed" : "refused",
  };
}
