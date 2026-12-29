// #207. Read-only projection of existing Git and COP evidence. No new ledger,
// identity registry, contribution or public listing. The host supplies the
// authoritative instance binding, repository and COP store.
import {
  readWikiAttribution,
  verifiedCivicWikiTrace,
} from "../../../packages/brique-wiki/src/lib/civicWikiContribution.js";
import { createHash } from "node:crypto";

const sha = (s) => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
const own = (a, b) =>
  Boolean(b) &&
  a?.instance_id === b.instance_id &&
  a?.membership_ref === b.membership_ref &&
  a?.subject_ref === b.subject_ref &&
  a?.attribution_basis === "authenticated_account_self_declaration";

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
      const trace = verifiedCivicWikiTrace(store, page);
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
