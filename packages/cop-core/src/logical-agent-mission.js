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

/** Resolve an evidence-bound attempt of the same logical mission. The initial
 * legacy settlement and its one native successor are immutable. A further
 * attempt is admitted after an accounted rejected proposal or a valid abstention
 * with materially revised semantic input, with an
 * independent trusted provider-specific receipt verifier. No general retry,
 * arbitrary attempt identifier, or extra authority is supplied by this API. */
export function resolveLogicalMissionAttempt({
  store,
  packet_ref,
  mission_id,
  budget_id,
  prior_settlement_ref = null,
  verifyRejectedProposal = null,
} = {}) {
  const base = "twin-member:" + packet_ref + ":" + mission_id;
  if (prior_settlement_ref === null) return { ok: true, idempotency_key: base, attempt: null };
  const denied = () => ({ ok: false, error: "member_attempt_predecessor_unverified" });
  const budgetTopic = "execution-budget:" + budget_id;
  if (
    !ref(packet_ref) ||
    !ref(mission_id) ||
    !ref(budget_id) ||
    !ref(prior_settlement_ref) ||
    typeof store?.eventById !== "function" ||
    typeof store?.eventByIdempotency !== "function" ||
    store.auditTopicCommitment?.(packet_ref)?.ok !== true ||
    store.auditTopicCommitment?.(budgetTopic)?.ok !== true
  )
    return denied();
  const oneStep = (x) => hashPayload(x) === hashPayload({ max_steps: 1 });
  const reserve = (key) =>
    store.eventByIdempotency("execution-budget:reserve:" + budget_id + ":" + key + ":reserve");
  const settle = (key) =>
    store.eventByIdempotency("execution-budget:settle:" + budget_id + ":" + key + ":settle");
  const accounted = (r, s, key) => {
    const rid = "reservation:" + budget_id + ":" + key + ":reserve";
    return (
      r?.event_type === "ExecutionBudgetReservation" &&
      r.topic.id === budgetTopic &&
      r.payload?.reservation?.reservation_id === rid &&
      oneStep(r.payload.reservation.demand) &&
      s?.event_type === "ExecutionBudgetSettlement" &&
      s.topic.id === budgetTopic &&
      s.topic.seq > r.topic.seq &&
      s.payload?.reservation_id === rid &&
      oneStep(s.payload.usage)
    );
  };
  const reservation = reserve(base),
    settlement = settle(base),
    evidence = settlement?.payload?.evidence;
  const digest = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
  if (
    !accounted(reservation, settlement, base) ||
    evidence?.kind !== "historical_provider_consumption_reconciliation" ||
    evidence.proposal_outcome !== "text_only_not_native_tool_proposal" ||
    evidence.reservation_event_ref !== reservation.event_id ||
    typeof evidence.evidence_ref !== "string" ||
    !evidence.evidence_ref.startsWith("sha256:") ||
    !digest(evidence.evidence_ref.slice(7)) ||
    !digest(evidence.provider_log_sha256) ||
    !ref(evidence.request_ref) ||
    !oneStep(evidence.observed_usage)
  )
    return denied();
  const makeAttempt = (r, s) => ({
    attempt_ref:
      "attempt:" +
      hashPayload({ packet_ref, mission_id, prior_settlement_ref: s.event_id }).slice(7),
    prior_settlement_ref: s.event_id,
    prior_reservation_ref: r.event_id,
  });
  let attempt = makeAttempt(reservation, settlement);
  const events = store.listTopic(packet_ref);
  const invocations = events.filter(
    (e) => e.payload?.kind === "CapabilityInvocation" && e.payload.input?.mission_id === mission_id
  );
  const matches = (e, a) => hashPayload(e.payload.input?.mission_attempt) === hashPayload(a);
  let index = 0;
  // Walk the actual settled chain. The migration retry of an invalid choice
  // remains bounded; a valid abstention is a different disposition and may
  // be reconsidered only on a trusted materially revised semantic projection.
  while (attempt.prior_settlement_ref !== prior_settlement_ref) {
    const key = base + ":" + attempt.attempt_ref;
    const r = reserve(key),
      s = settle(key);
    const invocation = invocations[index],
      inv = invocation?.payload;
    if (
      typeof verifyRejectedProposal !== "function" ||
      !accounted(r, s, key) ||
      !invocation ||
      !matches(invocation, attempt)
    )
      return denied();
    const chain = events.filter((e) => e.payload?.act_id === inv.act_id);
    const trace = chain[2]?.payload;
    if (
      inv.input?.purpose !== "bounded_capability_proposal" ||
      !Array.isArray(inv.input?.model_request?.tools) ||
      !inv.input.model_request.tools.length ||
      chain.map((e) => e.payload.kind).join(",") !== "CapabilityInvocation,Act,Trace,Imputation"
    )
      return denied();
    const failed =
      index === 0 &&
      chain[1].payload.outcome === "failed" &&
      trace?.outcome === "failed" &&
      typeof trace.effect?.error === "string";
    const choice = trace?.effect?.choice;
    const abstained =
      chain[1].payload.outcome === "ok" &&
      trace?.outcome === "ok" &&
      choice?.finish_reason === "stop" &&
      !choice.message?.tool_calls?.length &&
      typeof choice.message?.content === "string" &&
      !!choice.message.content.trim();
    if (!failed && !abstained) return denied();
    const journalKey =
      "cop:governed-dispatch:" + hashPayload({ topic_id: packet_ref, idempotency_key: key });
    const prepared = store.eventByIdempotency(journalKey + ":prepared"),
      intent = store.eventByIdempotency(journalKey + ":intent"),
      observed = store.eventByIdempotency(journalKey + ":result");
    const bound = (e, phase) =>
      e?.topic.id === packet_ref &&
      e.payload?.profile === "cop.governed-dispatch/v1" &&
      e.payload.phase === phase &&
      e.payload.binding_hash === prepared?.payload?.binding_hash &&
      e.payload.reservation_id === r.payload.reservation.reservation_id;
    if (
      !bound(prepared, "prepared") ||
      !bound(intent, "dispatch_intent") ||
      !bound(observed, "provider_observed") ||
      prepared.payload.governed_act_id !== inv.act_id ||
      intent.causation_id !== prepared.event_id ||
      observed.causation_id !== intent.event_id ||
      observed.topic.seq >= invocation.topic.seq ||
      observed.payload.observation?.outcome !== trace.outcome
    )
      return denied();
    const observation = observed.payload.observation;
    if (
      failed
        ? observation.error !== trace.effect.error ||
          observation.effect?.error !== trace.effect.error
        : hashPayload(observation.effect?.choice) !== hashPayload(choice) ||
          observation.effect?.native_receipt_ref !== trace.effect.native_receipt_ref
    )
      return denied();
    let proof;
    try {
      proof = verifyRejectedProposal({
        packet_ref,
        mission_id,
        invocation,
        trace: chain[2],
        observation: observed,
      });
    } catch {
      return denied();
    }
    if (
      proof?.ok !== true ||
      typeof proof.receipt_ref !== "string" ||
      !proof.receipt_ref.startsWith("cop:event:") ||
      !store.eventById(proof.receipt_ref.slice(10))
    )
      return denied();
    if (
      abstained &&
      (proof.disposition !== "semantic_reconsideration" ||
        typeof proof.reviewed_effect_hash !== "string" ||
        !/^sha256:[a-f0-9]{64}$/.test(proof.reviewed_effect_hash) ||
        proof.receipt_ref !== trace.effect.native_receipt_ref ||
        attempt.reviewed_effect_hash === proof.reviewed_effect_hash)
    )
      return denied();
    attempt = {
      ...makeAttempt(r, s),
      ...(failed
        ? { prior_rejected_act_ref: inv.act_id }
        : {
            prior_abstained_act_ref: inv.act_id,
            reviewed_effect_hash: proof.reviewed_effect_hash,
          }),
      prior_native_receipt_ref: proof.receipt_ref,
    };
    index++;
  }
  if (invocations.length > index + 1 || invocations.slice(index).some((e) => !matches(e, attempt)))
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
  verifyRejectedProposal = null,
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
    verifyRejectedProposal,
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
