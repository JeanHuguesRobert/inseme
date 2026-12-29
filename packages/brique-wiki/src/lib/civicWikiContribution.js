// #32/#30/#207: trusted server-side orchestration, not a public write route.
// Reuse the situated identity RPC and the existing governed COP dispatch.
import { hashPayload } from "../../../cop-core/src/cop-event-envelope.js";
import { invokeGovernedCapability } from "../../../cop-core/src/governed-act.js";
import { CIVIC_ORIGINS } from "../../../cop-host/src/lib/instanceResolver.js";

const key = (value) => hashPayload(value).slice(7);
const validText = (value) => typeof value === "string" && value.trim().length > 0;
const sha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const capabilityFor = (proposal) =>
  proposal.expectedRevision === null ? "wiki.page.create" : "wiki.page.revise";

function assertBinding(host, binding) {
  const expected = Object.hasOwn(CIVIC_ORIGINS, host) && CIVIC_ORIGINS[host];
  if (
    !expected ||
    binding?.instanceId !== expected.instanceId ||
    binding.metadata?.canonical_url !== "https://" + host ||
    binding.metadata?.subject_ref !== expected.subject ||
    binding.metadata?.deployment_kind !== "civic" ||
    binding.metadata?.application_profile !== "civic-platform"
  ) {
    throw new Error("Wiki instance binding unavailable");
  }
  return expected.instanceId;
}

// Use the original human bearer token, not a service-role identity.
// The existing RPC enforces active membership, non-delegated non-anonymous
// account, and the instance from the verified server-side origin.
export async function readWikiAttribution({ host, binding, bearer, fetcher = fetch }) {
  const instanceId = assertBinding(host, binding);
  if (!validText(bearer)) throw new Error("Personal session required");
  const response = await fetcher(
    new URL("/rest/v1/rpc/civic_contribution_attribution", binding.supabaseUrl),
    {
      method: "POST",
      headers: {
        apikey: binding.supabaseAnonKey,
        Authorization: "Bearer " + bearer,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_instance_id: instanceId }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) throw new Error("Wiki attribution unavailable");
  const rows = await response.json();
  const a = Array.isArray(rows) && rows.length === 1 && rows[0];
  if (
    !a ||
    a.instance_id !== instanceId ||
    !validText(a.membership_ref) ||
    !validText(a.subject_ref) ||
    !validText(a.declared_name) ||
    a.attribution_basis !== "authenticated_account_self_declaration"
  ) {
    throw new Error("Active situated membership required");
  }
  // Snapshot only the published RPC contract, not account id, email or JWT.
  return {
    instance_id: instanceId,
    membership_ref: a.membership_ref,
    subject_ref: a.subject_ref,
    declared_name: a.declared_name,
    subject_kind: a.subject_kind,
    attribution_basis: a.attribution_basis,
  };
}

function appendExact(store, input) {
  const result = store.append(input);
  if (
    !result.ok ||
    result.event?.topic?.id !== input.topic_id ||
    result.event?.payload_hash !== hashPayload(input.payload)
  ) {
    throw new Error("COP event conflict or unavailable");
  }
  return result.event;
}

export function createCivicWikiContributionService({
  store,
  repository,
  resolveBinding,
  fetcher = fetch,
  projection,
}) {
  if (
    !store?.append ||
    !store?.eventById ||
    !store?.eventByIdempotency ||
    !store?.auditTopicCommitment ||
    !repository ||
    !resolveBinding
  ) {
    throw new TypeError("Existing COP store, Wiki repository and origin resolver required");
  }

  async function propose({ host, bearer, requestId, change }) {
    const binding = await resolveBinding(host);
    const attribution = await readWikiAttribution({ host, binding, bearer, fetcher });
    if (repository.instanceId !== attribution.instance_id) throw new Error("Wrong Wiki repository");
    if (!validText(requestId) || requestId.length > 200)
      throw new Error("Request identity required");
    const proposalRef =
      "wiki-proposal:" +
      key({
        instance: attribution.instance_id,
        subject: attribution.subject_ref,
        requestId,
      });
    const topic = "wiki:" + proposalRef;
    const proposal = repository.proposeRevision(
      {
        slug: change.slug,
        title: change.title,
        content: change.content,
        proposalRef,
        subjectRef: attribution.subject_ref,
        authorName: attribution.declared_name,
        attribution,
      },
      change.expectedRevision
    );
    const event = appendExact(store, {
      topic_id: topic,
      event_type: "WikiRevisionProposed",
      epistemic_status: "proposed",
      visibility: "restricted",
      subject_ref: attribution.subject_ref,
      actor_ref: attribution.subject_ref,
      idempotency_key: proposalRef,
      payload: { proposal },
    });
    return { proposalRef, proposalEventId: event.event_id, status: "proposed" };
  }

  // This method is an INTERNAL editor capability: authority/ledger are bound
  // by the trusted caller, not by a proposal form or the member's global role.
  // invokeGovernedCapability checks the existing effective mandate and budget.
  async function accept({ proposalRef, identity, ledger, handlerId }) {
    const event = store.eventByIdempotency(proposalRef);
    if (
      !event ||
      event.event_type !== "WikiRevisionProposed" ||
      event.topic.id !== "wiki:" + proposalRef ||
      store.auditTopicCommitment(event.topic.id)?.ok !== true
    )
      throw new Error("Unknown Wiki proposal");
    const proposal = event.payload.proposal;
    if (
      proposal.instanceId !== repository.instanceId ||
      proposal.proposalRef !== proposalRef ||
      !identity ||
      !validText(handlerId) ||
      !ledger
    )
      throw new Error("Situated editor binding required");
    // Match the collective Principal and the repository, not the host John.
    const expected = Object.values(CIVIC_ORIGINS).find(
      (v) => v.instanceId === repository.instanceId
    );
    if (!expected || identity.principal_ref !== expected.subject)
      throw new Error("Wrong Wiki Principal");
    const topic = event.topic.id;
    const result = await invokeGovernedCapability({
      store,
      ledger,
      identity: { ...identity, topic_id: topic },
      capability: capabilityFor(proposal),
      input: {
        proposal_event_id: event.event_id,
        proposal_hash: event.payload_hash,
        instance_id: proposal.instanceId,
      },
      idempotency_key: proposalRef + ":accept",
      demand: { max_steps: 1 },
      handler: {
        id: handlerId,
        durableDispatch: true,
        async invoke(_input, context) {
          // The existing dispatch journal assigns the stable Act ID BEFORE
          // the effect. Do not invent a second Act identity for Git.
          const intent = store.eventById(context.dispatch_ref);
          const prepared = intent && store.eventById(intent.causation_id);
          const actId = prepared?.payload?.governed_act_id;
          if (
            !actId ||
            intent.topic.id !== topic ||
            prepared.topic.id !== topic ||
            intent.payload?.phase !== "dispatch_intent" ||
            prepared.payload?.phase !== "prepared"
          ) {
            throw new Error("COP dispatch not bound to Wiki proposal");
          }
          appendExact(store, {
            topic_id: topic,
            event_type: "WikiRevisionAccepted",
            epistemic_status: "decided",
            visibility: "restricted",
            actor_ref: identity.logical_agent_ref,
            subject_ref: proposal.subjectRef,
            mandate_ref: identity.mandate_ref,
            causation_id: event.event_id,
            idempotency_key: proposalRef + ":accepted",
            payload: {
              act_id: actId,
              proposal_event_id: event.event_id,
              proposal_hash: event.payload_hash,
            },
          });
          const commit = repository.commitRevision(proposal, {
            actRef: actId,
            proposalRef,
            mandateRef: identity.mandate_ref,
            actorRef: identity.logical_agent_ref,
          });
          // One bounded dispatch step, not a monetary valuation or Kudos award.
          return {
            revision: commit.revision,
            proposal_ref: proposalRef,
            instance_id: proposal.instanceId,
            execution_usage: { max_steps: 1 },
          };
        },
      },
    });
    if (!result.ok) return { status: "not_confirmed", result };
    const revision = result.effect?.revision;
    const page = sha(revision) && repository.readPage(proposal.slug, revision);
    if (!page || page.actRef !== result.act_id || page.proposalRef !== proposalRef) {
      throw new Error("COP receipt and Git revision do not match");
    }
    const receipt = {
      status: "committed",
      instanceId: proposal.instanceId,
      proposalRef,
      subjectRef: proposal.subjectRef,
      actRef: result.act_id,
      revision,
    };
    if (!projection) return receipt;
    try {
      await projection.rebuild(repository, store);
      return { ...receipt, status: "projected" };
    } catch {
      return { ...receipt, status: "committed_not_projected" };
    }
  }
  return { propose, accept };
}

// Replace only a whole, current, instance-local snapshot. The SQL sink
// performs the atomic compare-and-swap; Git proves ancestry before the call.
export function createWikiProjection({ readHead, replace }) {
  return {
    async rebuild(repository, store) {
      const expected = await readHead(repository.instanceId);
      if (expected !== null && !sha(expected)) throw new Error("Invalid projected head");
      if (expected !== null) repository.snapshot(expected); // reachable ancestor
      return repository.rebuildProjection(async ({ instanceId, repositoryHead, rows }) => {
        if (repositoryHead === null && expected !== null)
          throw new Error("Wiki projection would regress");
        for (const row of rows) {
          const page = repository.readPage(row.slug, repositoryHead);
          if (!verifiedCivicWikiTrace(store, page)) {
            throw new Error("Wiki projection contains an unconfirmed COP revision");
          }
        }
        await replace({ instanceId, expected, repositoryHead, rows });
      });
    },
  };
}

// Shared evidence predicate for the current projection and #207 portfolio.
// A Git commit alone is not a successful governed civic contribution.
export function verifiedCivicWikiTrace(store, page) {
  if (
    !page?.proposalRef ||
    !page.actRef ||
    !store?.eventByIdempotency ||
    !store?.auditTopicCommitment
  )
    return null;
  const event = store.eventByIdempotency(page.proposalRef);
  const p = event?.payload?.proposal;
  if (
    event?.event_type !== "WikiRevisionProposed" ||
    event.topic.id !== "wiki:" + page.proposalRef ||
    !p ||
    p.instanceId !== page.instanceId ||
    p.proposalRef !== page.proposalRef ||
    p.slug !== page.slug ||
    p.title !== page.title ||
    p.content !== page.content ||
    p.subjectRef !== page.subjectRef ||
    p.authorName !== page.authorName ||
    p.expectedRevision !== page.expectedRevision ||
    hashPayload(p.attribution) !== hashPayload(page.attribution) ||
    p.attribution?.attribution_basis !== "authenticated_account_self_declaration" ||
    p.attribution?.instance_id !== page.instanceId ||
    p.attribution?.subject_ref !== page.subjectRef
  )
    return null;
  const accepted = store.eventByIdempotency(page.proposalRef + ":accepted");
  const prefix = "governed-act:" + page.actRef;
  const inv = store.eventByIdempotency(prefix + ":invocation");
  const act = store.eventByIdempotency(prefix + ":act");
  const trace = store.eventByIdempotency(prefix + ":trace");
  const imputation = store.eventByIdempotency(prefix + ":imputation");
  const principal = Object.values(CIVIC_ORIGINS).find(
    (v) => v.instanceId === page.instanceId
  )?.subject;
  if (
    !principal ||
    inv?.topic?.id !== event.topic.id ||
    inv.payload?.kind !== "CapabilityInvocation" ||
    inv.payload.act_id !== page.actRef ||
    inv.payload.principal_ref !== principal ||
    inv.payload.mandate_ref !== page.mandateRef ||
    inv.payload.logical_agent_ref !== page.actorRef ||
    inv.payload.capability !== capabilityFor(p) ||
    inv.payload.input?.proposal_event_id !== event.event_id ||
    inv.payload.input?.proposal_hash !== event.payload_hash ||
    inv.payload.input?.instance_id !== page.instanceId ||
    act?.causation_id !== inv.event_id ||
    imputation?.topic?.id !== event.topic.id ||
    imputation.causation_id !== act.event_id ||
    imputation.payload?.kind !== "Imputation" ||
    imputation.payload.act_id !== page.actRef ||
    imputation.payload.principal_ref !== principal ||
    imputation.payload.logical_agent_ref !== page.actorRef ||
    accepted?.event_type !== "WikiRevisionAccepted" ||
    accepted.topic.id !== event.topic.id ||
    accepted.causation_id !== event.event_id ||
    accepted.payload?.proposal_event_id !== event.event_id ||
    accepted.payload?.proposal_hash !== hashPayload(event.payload) ||
    accepted.payload?.act_id !== page.actRef ||
    accepted.actor_ref !== page.actorRef ||
    accepted.mandate_ref !== page.mandateRef ||
    act?.topic?.id !== event.topic.id ||
    act.payload?.kind !== "Act" ||
    act.payload?.act_id !== page.actRef ||
    act.payload?.outcome !== "ok" ||
    act.payload?.principal_ref !== principal ||
    act.payload?.mandate_ref !== page.mandateRef ||
    act.payload?.logical_agent_ref !== page.actorRef ||
    act.payload?.capability !== capabilityFor(p) ||
    trace?.topic?.id !== event.topic.id ||
    trace.payload?.kind !== "Trace" ||
    trace.causation_id !== act.event_id ||
    trace.payload?.outcome !== "ok" ||
    trace.payload?.act_id !== page.actRef ||
    trace.payload?.effect?.revision !== page.revision ||
    trace.payload?.effect?.proposal_ref !== page.proposalRef ||
    trace.payload?.effect?.instance_id !== page.instanceId ||
    store.auditTopicCommitment(event.topic.id)?.ok !== true
  )
    return null;
  return trace;
}

// Concrete transport for an existing server-side Supabase service client;
// no credential is created here or passed to the human attribution path.
export function createSupabaseWikiProjection(client) {
  if (!client?.from || !client?.rpc)
    throw new TypeError("Existing Supabase service client required");
  return createWikiProjection({
    async readHead(instanceId) {
      const { data, error } = await client
        .from("wiki_projection_heads")
        .select("repository_head")
        .eq("instance_id", instanceId)
        .maybeSingle();
      if (error) throw new Error("Wiki projection head unavailable");
      return data?.repository_head ?? null;
    },
    async replace({ instanceId, expected, repositoryHead, rows }) {
      const { data, error } = await client.rpc("wiki_replace_projection", {
        p_instance: instanceId,
        p_expected: expected,
        p_head: repositoryHead,
        p_rows: rows,
      });
      if (error || data !== rows.length) throw new Error("Wiki projection not confirmed");
    },
  });
}
