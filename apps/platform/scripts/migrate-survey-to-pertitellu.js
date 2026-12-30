#!/usr/bin/env node

/**
 * Historical Survey transformation candidates, not a live importer.
 * #30/#59: the caller must explicitly reconcile the destination and provenance.
 * Do not turn missing/unknown historical values into new civic facts.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";

const CIVIC_DESTINATIONS = new Set(Object.values(CIVIC_ORIGINS).map((origin) => origin.instanceId));

function requireDestination(instanceId) {
  if (!CIVIC_DESTINATIONS.has(instanceId)) {
    throw new Error("Explicit reconciled civic destination required");
  }
  return instanceId;
}

export function transformWikiRow(row, instanceId) {
  return {
    id: row.id,
    instance_id: requireDestination(instanceId),
    slug: row.slug,
    title: row.title,
    content: row.content,
    summary: row.summary ?? null,
    author_id: row.author_id ?? null,
    metadata: row.metadata ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function transformPropositionRow(row, instanceId) {
  return {
    id: row.id,
    instance_id: requireDestination(instanceId),
    title: row.title,
    description: row.description,
    author_id: row.author_id ?? null,
    status: row.status ?? null,
    metadata: row.metadata ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function transformVoteRow(row, instanceId) {
  let voteValue = row.vote_value;
  if (voteValue === true || voteValue === "true" || voteValue === "for" || voteValue === "pour") {
    voteValue = "approve";
  } else if (
    voteValue === false ||
    voteValue === "false" ||
    voteValue === "against" ||
    voteValue === "contre"
  ) {
    voteValue = "disapprove";
  } else if (![null, "approve", "disapprove", "neutral", "false_choice"].includes(voteValue)) {
    throw new Error("Unrecognized historical vote value");
  }

  return {
    id: row.id,
    instance_id: requireDestination(instanceId),
    user_id: row.user_id,
    proposition_id: row.proposition_id,
    vote_value: voteValue,
    delegated_from_user_id: row.delegated_from_user_id ?? null,
    metadata: row.metadata ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function transformDelegationRow(row, instanceId) {
  return {
    id: row.id,
    instance_id: requireDestination(instanceId),
    delegator_id: row.delegator_id,
    delegate_id: row.delegate_id,
    tag_id: row.tag_id ?? null,
    status: row.status ?? null,
    metadata: row.metadata ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).join(" ") !== "--dry-run") {
    console.error(
      "Transformation candidates only; no export or import implemented. Use --dry-run."
    );
    process.exitCode = 2;
  } else {
    console.log(
      "Historical Survey transformation candidates loaded; no source read or target write."
    );
  }
}
