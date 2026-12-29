// #207. Read-only projection of existing Git and COP evidence. No new ledger,
// identity registry, contribution or public listing. The host supplies the
// authoritative instance binding, repository and COP store.
import { readWikiAttribution } from "../../../packages/brique-wiki/src/lib/civicWikiContribution.js";
import { hashPayload } from "../../../packages/cop-core/src/cop-event-envelope.js";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";
import { createHash } from "node:crypto";

const sha = (s) => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
const own = (a, b) =>
  Boolean(b) &&
  a?.instance_id === b.instance_id &&
  a?.membership_ref === b.membership_ref &&
  a?.subject_ref === b.subject_ref &&
  a?.attribution_basis === "authenticated_account_self_declaration";

function matchingEvidence(store, page) {
  const proposal = store.eventByIdempotency(page.proposalRef);
  if (!proposal || proposal.event_type !== "WikiRevisionProposed") return null;
  const p = proposal.payload?.proposal;
  if (
    !p ||
    proposal.topic.id !== "wiki:" + page.proposalRef ||
    p.proposalRef !== page.proposalRef ||
    p.instanceId !== page.instanceId ||
    p.slug !== page.slug ||
    p.title !== page.title ||
    p.content !== page.content ||
    p.subjectRef !== page.subjectRef ||
    p.authorName !== page.authorName ||
    p.expectedRevision !== page.expectedRevision ||
    !own(p.attribution, page.attribution)
  )
    return null;
  const accepted = store.eventByIdempotency(page.proposalRef + ":accepted");
  if (
    !accepted ||
    accepted.event_type !== "WikiRevisionAccepted" ||
    accepted.topic.id !== proposal.topic.id ||
    accepted.causation_id !== proposal.event_id ||
    accepted.payload?.proposal_event_id !== proposal.event_id ||
    accepted.payload?.proposal_hash !== hashPayload(proposal.payload) ||
    accepted.payload?.act_id !== page.actRef ||
    accepted.actor_ref !== page.actorRef ||
    accepted.mandate_ref !== page.mandateRef
  )
    return null;
  if (store.auditTopicCommitment(proposal.topic.id)?.ok !== true) {
    throw new Error("Wiki COP evidence cannot be verified");
  }
  const prefix = "governed-act:" + page.actRef;
  const inv = store.eventByIdempotency(prefix + ":invocation");
  const act = store.eventByIdempotency(prefix + ":act");
  const trace = store.eventByIdempotency(prefix + ":trace");
  const imputation = store.eventByIdempotency(prefix + ":imputation");
  const expectedPrincipal = Object.values(CIVIC_ORIGINS).find(
    (v) => v.instanceId === page.instanceId
  )?.subject;
  const expectedCapability = p.expectedRevision === null ? "wiki.page.create" : "wiki.page.revise";
  if (
    !expectedPrincipal ||
    !inv ||
    !act ||
    !trace ||
    !imputation ||
    inv.topic.id !== proposal.topic.id ||
    imputation.topic.id !== proposal.topic.id ||
    inv.payload?.kind !== "CapabilityInvocation" ||
    inv.payload.act_id !== page.actRef ||
    inv.payload.capability !== expectedCapability ||
    inv.payload.principal_ref !== expectedPrincipal ||
    inv.payload.mandate_ref !== page.mandateRef ||
    inv.payload.logical_agent_ref !== page.actorRef ||
    inv.payload.input?.proposal_event_id !== proposal.event_id ||
    inv.payload.input?.proposal_hash !== proposal.payload_hash ||
    inv.payload.input?.instance_id !== page.instanceId ||
    act.causation_id !== inv.event_id ||
    imputation.causation_id !== act.event_id ||
    imputation.payload?.kind !== "Imputation" ||
    imputation.payload.act_id !== page.actRef ||
    imputation.payload.principal_ref !== expectedPrincipal ||
    imputation.payload.logical_agent_ref !== page.actorRef ||
    act.topic.id !== proposal.topic.id ||
    trace.topic.id !== proposal.topic.id ||
    act.payload?.kind !== "Act" ||
    act.payload.act_id !== page.actRef ||
    act.payload.outcome !== "ok" ||
    act.payload.mandate_ref !== page.mandateRef ||
    act.payload.logical_agent_ref !== page.actorRef ||
    act.payload.principal_ref !== expectedPrincipal ||
    act.payload.capability !== expectedCapability ||
    trace.payload?.kind !== "Trace" ||
    trace.payload.act_id !== page.actRef ||
    trace.causation_id !== act.event_id ||
    trace.payload.outcome !== "ok" ||
    trace.payload.effect?.revision !== page.revision ||
    trace.payload.effect?.proposal_ref !== page.proposalRef ||
    trace.payload.effect?.instance_id !== page.instanceId
  )
    return null;
  return trace;
}

export function projectCivicWikiPortfolio({ repository, store, attribution }) {
  if (
    !attribution?.membership_ref ||
    !attribution?.subject_ref ||
    attribution.attribution_basis !== "authenticated_account_self_declaration" ||
    repository?.instanceId !== attribution.instance_id ||
    !store?.eventByIdempotency ||
    !store?.auditTopicCommitment
  ) {
    throw new Error("Situated portfolio source unavailable");
  }
  const head = repository.snapshot();
  const items = [];
  let unconfirmed = 0;
  if (head) {
    // All historical accepted Acts, not only the current projection of pages.
    // Pin one reachable Git snapshot. Read no other repository or global log.
    const paths = repository
      .git(["ls-tree", "-r", "--name-only", head, ".wiki/acts"])
      .trim()
      .split("\n");
    for (const path of paths) {
      if (!/^\.wiki\/acts\/[a-f0-9]{64}\.json$/.test(path)) continue;
      const record = JSON.parse(repository.fileAt(head, path));
      if (!own(record.attribution, attribution)) continue;
      if (
        typeof record.actRef !== "string" ||
        path !==
          ".wiki/acts/" + createHash("sha256").update(record.actRef, "utf8").digest("hex") + ".json"
      ) {
        throw new Error("Wiki Act identity inconsistent");
      }
      const revision = repository.lastChange(head, path);
      if (!sha(revision)) throw new Error("Wiki evidence revision unavailable");
      const page = repository.readPage(record.slug, revision);
      if (
        !page ||
        page.revision !== revision ||
        page.actRef !== record.actRef ||
        !own(page.attribution, attribution) ||
        page.subjectRef !== attribution.subject_ref
      ) {
        throw new Error("Wiki evidence inconsistent");
      }
      const trace = matchingEvidence(store, page);
      if (!trace) {
        unconfirmed++;
        continue;
      }
      items.push({
        id: page.actRef,
        title: page.title,
        content_text: "Révision Wiki inscrite et vérifiée",
        date_published: trace.time.observed_at || trace.time.occurred_at || trace.time.recorded_at,
        _meta: { item_type: "wiki_revision", revision, act_ref: page.actRef },
      });
    }
  }
  items.sort(
    (a, b) => b.date_published.localeCompare(a.date_published) || a.id.localeCompare(b.id)
  );
  return {
    version: "https://jsonfeed.org/version/1.1",
    title: "Portefeuille Citoyen",
    items,
    _stats: { wiki_revisions: items.length },
    _meta: {
      instance_id: attribution.instance_id,
      repository_head: head,
      unconfirmed_wiki_revisions: unconfirmed,
    },
  };
}

/** Internal HTTP composition point, mounted by the civic host only when its
 * actual repository/store are bound. The caller cannot select a Subject,
 * instance or storage path. Uses the same existing attribution RPC as Wiki. */
export function createCivicPortfolioHandler({ resolveBinding, resolveSources, fetcher = fetch }) {
  return async (request) => {
    const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
    const error = (status, message) => Response.json({ error: message }, { status, headers });
    const url = new URL(request.url);
    if (url.pathname !== "/api/civic/portfolio" || url.search) return error(404, "not_found");
    if (request.method !== "GET") return error(405, "method_not_allowed");
    const bearer = /^Bearer ([^\s]+)$/.exec(request.headers.get("Authorization") || "")?.[1];
    if (!bearer) return error(401, "personal_session_required");
    let binding;
    try {
      binding = await resolveBinding(url.hostname);
    } catch {
      return error(503, "instance_unavailable");
    }
    if (!binding) return error(404, "unknown_civic_host");
    let attribution;
    try {
      attribution = await readWikiAttribution({ host: url.hostname, binding, bearer, fetcher });
    } catch (failure) {
      return failure.message === "Active situated membership required"
        ? error(403, "situated_membership_required")
        : error(503, "situated_attribution_unavailable");
    }
    try {
      const sources = await resolveSources(attribution.instance_id);
      if (!sources) throw new Error("Unavailable");
      return Response.json(projectCivicWikiPortfolio({ ...sources, attribution }), { headers });
    } catch {
      return error(503, "portfolio_source_unavailable");
    }
  };
}
