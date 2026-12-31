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

// Social history is a graph, not six independent imports. Keep the original
// row intact; resolve roots explicitly and inherit scope through references.
// No account creation, public-profile consent, or historical authority inferred.
export function prepareSocialImport(source, destinations, actors, visibility) {
  const tables = [
    "groups",
    "posts",
    "group_members",
    "comments",
    "reactions",
    "content_subscriptions",
  ];
  if (![destinations, actors, visibility].every((map) => map instanceof Map))
    throw new TypeError("Explicit destination, actor and publication mappings required");
  const records = new Map();
  const idOf = (table, row) =>
    table === "group_members" ? row.group_id + ":" + row.user_id : row.id;
  const keyOf = (table, id) => table + ":" + id;
  const actorColumn = { groups: "created_by", posts: "author_id" };
  for (const table of tables) {
    if (!Array.isArray(source?.[table])) throw new Error("Missing historical table " + table);
    for (const row of source[table]) {
      const id = idOf(table, row);
      const key = keyOf(table, id);
      if (!id || records.has(key) || (table === "group_members" && (!row.group_id || !row.user_id)))
        throw new Error("Missing or duplicate historical identity: " + table);
      records.set(key, {
        key,
        table,
        source: structuredClone(row),
        instance_id: null,
        target: null,
        issues: [],
      });
    }
  }
  function prepare(record) {
    const { table, source: row, key, issues } = record;
    let parentKey = null;
    if (table === "posts") {
      const group = row.metadata?.groupId ?? null;
      if (group !== null) parentKey = keyOf("groups", group);
    } else if (table === "group_members") parentKey = keyOf("groups", row.group_id);
    else if (table === "comments") parentKey = keyOf("posts", row.post_id);
    else if (table === "reactions") {
      const parent = { post: "posts", comment: "comments" }[row.target_type];
      if (parent) parentKey = keyOf(parent, row.target_id);
      else issues.push("unsupported_target_type");
    } else if (table === "content_subscriptions") {
      const parent = { post: "posts", group: "groups" }[row.content_type];
      if (parent) parentKey = keyOf(parent, row.content_id);
      else issues.push("unsupported_target_type");
    }
    const explicit = destinations.get(key);
    if (explicit !== undefined) requireDestination(explicit);
    const parent = parentKey && records.get(parentKey);
    if (parentKey) {
      if (!parent) issues.push("missing_historical_target");
      else {
        record.instance_id = parent.instance_id;
        if (!parent.target) issues.push("unresolved_parent");
        if (explicit !== undefined && explicit !== record.instance_id)
          issues.push("conflicting_destination");
      }
    } else if (table === "groups" || table === "posts") {
      record.instance_id = explicit ?? null;
    }
    if (!record.instance_id) issues.push("unresolved_destination");
    const column = actorColumn[table] || "user_id";
    const actor = actors.get(row[column]);
    if (!actors.has(row[column]) || (actor !== null && (typeof actor !== "string" || !actor)))
      issues.push("unresolved_actor");
    let published;
    if (table === "groups" || table === "posts") {
      published = visibility.get(key);
      if (!["public", "private"].includes(published)) issues.push("unresolved_publication");
      if (parent?.target?.visibility === "private" && published === "public")
        issues.push("private_parent");
      if (!row.created_at || !row.updated_at) issues.push("missing_historical_timestamp");
      if (!row.metadata || typeof row.metadata !== "object" || Array.isArray(row.metadata))
        issues.push("invalid_metadata");
    }
    if (issues.length) return;
    const target = { ...structuredClone(row), instance_id: record.instance_id, [column]: actor };
    if (table === "group_members") {
      target.metadata = target.metadata || {};
      // Preserve source role/status verbatim in source; never activate them
      // simply because the historical actor and group have been reconciled.
      delete target.metadata.role;
      target.metadata.status = "historical";
    }
    if (table === "groups" || table === "posts") {
      target.visibility = published;
      if (table === "groups" && target.metadata.groupType === "mission" && !target.metadata.type)
        target.metadata.type = "mission";
      if (table === "posts") target.group_id = parent?.source.id ?? null;
    }
    record.target = target;
  }
  // Parents have already been evaluated when a dependant is visited.
  for (const table of tables) {
    for (const record of records.values()) if (record.table === table) prepare(record);
  }
  return [...records.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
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
