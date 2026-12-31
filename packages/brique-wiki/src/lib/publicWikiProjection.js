// Public current projection, shared by Wiki readers and RAG. No service-role
// credential, GitHub archive or write path. The existing projection writer
// owns commit/provenance validation; the reader checks row scope and bytes.
import { createHash } from "node:crypto";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slug = /^[a-z0-9][a-z0-9-]*$/;
const sha = /^[a-f0-9]{40}$/;
const digest = (value) => createHash("sha256").update(value, "utf8").digest("hex");
export async function readPublicWikiProjection(binding, { fetcher = fetch } = {}) {
  const id = binding?.instanceId,
    metadata = binding?.metadata;
  if (
    !uuid.test(id || "") ||
    metadata?.instance_id !== id ||
    metadata.deployment_kind !== "civic" ||
    metadata.application_profile !== "civic-platform"
  )
    throw Error("wiki_binding_unavailable");
  const origin = new URL(metadata.canonical_url),
    db = new URL(binding.supabaseUrl);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== metadata.canonical_url ||
    db.protocol !== "https:" ||
    db.origin + "/" !== db.href
  )
    throw Error("wiki_binding_unavailable");
  const key = binding.supabaseAnonKey;
  if (typeof key !== "string") throw Error("wiki_public_key_required");
  if (!key.startsWith("sb_publishable_")) {
    let role;
    try {
      role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role;
    } catch {}
    if (role !== "anon") throw Error("wiki_public_key_required");
  }
  const url = new URL("/rest/v1/wiki_pages", db);
  url.search = new URLSearchParams({
    select:
      "instance_id,slug,title,content,git_repository,git_path,git_head_sha,content_sha256,projection_status",
    instance_id: "eq." + id,
    projection_status: "eq.projected",
    order: "slug.asc",
    limit: "41",
  }).toString();
  const headers = { apikey: key, Accept: "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  const response = await fetcher(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error("wiki_public_projection_unavailable");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 40) throw Error("wiki_public_projection_bound");
  const seen = new Set();
  return rows.map((row) => {
    if (
      row.instance_id !== id ||
      row.projection_status !== "projected" ||
      !slug.test(row.slug || "") ||
      seen.has(row.slug) ||
      row.git_repository !== id ||
      row.git_path !== "pages/" + row.slug + ".md" ||
      !sha.test(row.git_head_sha || "") ||
      typeof row.title !== "string" ||
      !row.title.trim() ||
      typeof row.content !== "string" ||
      Buffer.byteLength(row.content, "utf8") > 256000 ||
      digest(row.content) !== row.content_sha256
    )
      throw Error("wiki_public_projection_mismatch");
    seen.add(row.slug);
    // The link is the current Wiki page, not a purported immutable archive.
    return {
      slug: row.slug,
      title: row.title,
      content: row.content,
      revision: row.git_head_sha,
      content_sha256: row.content_sha256,
      url: origin.origin + "/wiki/" + row.slug,
    };
  });
}
