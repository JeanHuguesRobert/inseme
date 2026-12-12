// Pure, bounded simulation on an explicit snapshot. No vote is recorded,
// no delegation is created and no election result or authority is certified.
const ORIENTATIONS = new Set(["approve", "disapprove", "neutral", "false_choice"]);
const isRef = (v) => typeof v === "string" && Boolean(v.trim());

export function exploreDelegation({
  instance_id,
  version_ref,
  tags,
  eligible_humans,
  votes,
  delegations,
  subject_id,
  neutral_policy,
}) {
  if (
    ![instance_id, version_ref, subject_id].every((v) => typeof v === "string" && v.trim()) ||
    !["direct", "delegate"].includes(neutral_policy) ||
    ![tags, eligible_humans, votes, delegations].every(Array.isArray)
  )
    throw new TypeError("Explicit scope, eligibility, snapshot and neutral policy required");
  if (eligible_humans.length > 1000 || votes.length > 10000 || delegations.length > 10000)
    throw new RangeError("Snapshot exceeds exploration bounds");

  if (![...tags, ...eligible_humans].every(isRef))
    throw new TypeError("Invalid tag or subject reference");
  const eligible = new Set(eligible_humans);
  const topicTags = new Set(tags);
  const orientations = new Map();
  const outgoing = new Map();
  for (const vote of votes) {
    if (!vote || ![vote.instance_id, vote.version_ref, vote.subject_id].every(isRef))
      throw new TypeError("Vote scope and subject required");
    if (vote.instance_id !== instance_id || vote.version_ref !== version_ref) continue;
    if (!eligible.has(vote.subject_id) || !ORIENTATIONS.has(vote.orientation))
      throw new Error("Invalid direct vote in selected snapshot");
    if (orientations.has(vote.subject_id)) throw new Error("Duplicate direct votes in snapshot");
    orientations.set(vote.subject_id, vote.orientation);
  }
  const grants = new Set();
  for (const d of delegations) {
    if (!d || ![d.instance_id, d.delegator_id, d.delegate_id].every(isRef))
      throw new TypeError("Delegation scope and subject references required");
    if (d.instance_id !== instance_id) continue;
    if (!["active", "revoked", "paused"].includes(d.status))
      throw new Error("Explicit delegation status required");
    if (d.tag_id !== null && !isRef(d.tag_id))
      throw new TypeError("Delegation tag required; null means unsupported global scope");
    // Inputs are current snapshots, not unordered historical events.
    const grantKey = JSON.stringify([d.delegator_id, d.delegate_id, d.tag_id]);
    if (grants.has(grantKey)) throw new Error("Duplicate grant in snapshot");
    grants.add(grantKey);
    // This profile deliberately supports topical grants only.
    if (d.status !== "active" || !topicTags.has(d.tag_id)) continue;
    if (!eligible.has(d.delegator_id)) throw new Error("Ineligible delegator");
    if (!outgoing.has(d.delegator_id)) outgoing.set(d.delegator_id, new Set());
    outgoing.get(d.delegator_id).add(d.delegate_id);
  }

  const values = new Set();
  const terminals = new Set();
  const obstacles = new Set();
  const seen = new Set();
  const active = new Set();
  const traversed = [];

  function walk(id) {
    if (!eligible.has(id)) {
      obstacles.add("ineligible_delegate");
      return;
    }
    if (active.has(id)) {
      obstacles.add("cycle");
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    const vote = orientations.get(id);
    if (vote !== undefined && (vote !== "neutral" || neutral_policy === "direct")) {
      values.add(vote);
      terminals.add(id);
      return;
    }
    const next = outgoing.get(id);
    if (!next?.size) {
      obstacles.add("no_applicable_vote");
      return;
    }
    active.add(id);
    for (const target of [...next].sort()) {
      traversed.push(Object.freeze({ from: id, to: target }));
      walk(target);
    }
    active.delete(id);
  }

  walk(subject_id);
  const direct = terminals.has(subject_id);
  const status =
    values.size > 1
      ? "conflict"
      : obstacles.size
        ? "unresolved"
        : values.size === 1
          ? direct
            ? "direct_observed"
            : "convergent_candidate"
          : "unresolved";
  return Object.freeze({
    status,
    instance_id,
    version_ref,
    subject_id,
    orientations: Object.freeze([...values].sort()),
    terminal_subjects: Object.freeze([...terminals].sort()),
    obstacles: Object.freeze([...obstacles].sort()),
    traversed: Object.freeze(traversed),
    effect: "none",
    authoritative: false,
  });
}
