#!/usr/bin/env node

/**
 * Historical Survey transformation candidates, not a live importer.
 * #30/#59: the caller must explicitly reconcile the destination and provenance.
 * Do not turn missing/unknown historical values into new civic facts.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";
import { normalizeSlug } from "../../../packages/brique-wiki/src/lib/wikiLinks.js";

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

// Prepare historical pages without asserting a historical COP Act.
// Destination is explicitly reconciled per source page, never a default.
export function prepareWikiImport(rows, syncRows, destinations) {
  if (!Array.isArray(rows) || !Array.isArray(syncRows) || !(destinations instanceof Map))
    throw new TypeError("Wiki rows, sync history and explicit destinations required");
  const pages = new Map();
  const slugs = new Set();
  for (const row of rows) {
    if (typeof row.id !== "string" || !row.id || pages.has(row.id))
      throw new Error("Missing or duplicate historical Wiki identity");
    if (
      typeof row.slug !== "string" ||
      !row.slug ||
      typeof row.content !== "string" ||
      typeof row.title !== "string" ||
      !row.title.trim()
    )
      throw new Error("Invalid historical Wiki page");
    const page = transformWikiRow(row, destinations.get(row.id));
    const canonicalSlug = normalizeSlug(page.slug).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(canonicalSlug))
      throw new Error("Invalid normalized Wiki slug");
    const key = page.instance_id + ":" + canonicalSlug;
    if (slugs.has(key)) throw new Error("Historical Wiki slug collision: " + key);
    slugs.add(key);
    pages.set(row.id, {
      ...page,
      canonical_slug: canonicalSlug,
      content_sha256: createHash("sha256").update(page.content, "utf8").digest("hex"),
      sync_history: [],
    });
  }
  for (const sync of syncRows) {
    const page = pages.get(sync.page_id);
    if (!page) throw new Error("Orphan historical Wiki sync reference");
    if (typeof sync.commit_sha !== "string" || !/^[a-f0-9]{40}$/.test(sync.commit_sha))
      throw new Error("Invalid historical Wiki sync SHA");
    page.sync_history.push({
      page_id: sync.page_id,
      commit_sha: sync.commit_sha,
      last_sync_date: sync.last_sync_date ?? null,
      created_at: sync.created_at ?? null,
    });
  }
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (const page of pages.values()) {
    page.sync_history.sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
  }
  return [...pages.values()].sort((a, b) => compare(a.id, b.id));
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
