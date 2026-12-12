// Experimental, local candidate graph, not an authoritative COP registry.
// A digest establishes content identity, not authorship, eligibility or mandate.
function nonempty(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(label);
  return value;
}

function canonicalSet(values, label) {
  if (!Array.isArray(values)) throw new TypeError(label);
  return Object.freeze([...new Set(values.map((v) => nonempty(v, label)))].sort());
}

export function createProposalLineage() {
  const versions = new Map();

  async function append({
    instance_id,
    proposition_id,
    operation,
    parents = [],
    title,
    description,
    tags = [],
  }) {
    nonempty(instance_id, "instance_id required");
    nonempty(proposition_id, "proposition_id required");
    nonempty(title, "title required");
    if (typeof description !== "string") throw new TypeError("description required");
    const parentRefs = canonicalSet(parents, "parent refs required");
    const tagRefs = canonicalSet(tags, "tag refs required");
    const ancestors = parentRefs.map((id) => {
      const parent = versions.get(id);
      if (!parent || parent.instance_id !== instance_id)
        throw new Error("Unknown or cross-instance parent");
      return parent;
    });
    if (operation === "instantiate") {
      if (ancestors.length) throw new Error("Instantiation has no parents");
    } else if (operation === "revise") {
      if (ancestors.length !== 1 || ancestors[0].proposition_id !== proposition_id)
        throw new Error("Revision must preserve logical proposition identity");
    } else if (operation === "fork" || operation === "merge") {
      if (
        (operation === "fork" ? ancestors.length !== 1 : ancestors.length < 2) ||
        ancestors.some((p) => p.proposition_id === proposition_id)
      )
        throw new Error("Fork/merge must create a distinct logical proposition");
    } else {
      throw new Error("Unknown lineage operation");
    }

    const content = {
      schema: "kudocracy.proposal-version-draft/v0",
      instance_id,
      proposition_id,
      operation,
      parents: parentRefs,
      title,
      description,
      tags: tagRefs,
    };
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(content))
    );
    const version_ref =
      "sha256:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (versions.has(version_ref)) return versions.get(version_ref);
    // Recheck identity after awaiting digest; concurrent local appends may race.
    if (
      operation !== "revise" &&
      [...versions.values()].some(
        (v) => v.instance_id === instance_id && v.proposition_id === proposition_id
      )
    )
      throw new Error("Logical proposition already instantiated");
    const version = Object.freeze({ ...content, version_ref, status: "draft", effect: "none" });
    versions.set(version_ref, version);
    return version;
  }

  return Object.freeze({
    append,
    get: (ref) => versions.get(ref),
    list: () => Object.freeze([...versions.values()]),
  });
}
