import test from "node:test";
import assert from "node:assert/strict";
import { createProposalLineage } from "../src/lib/proposal-lineage.js";
import { exploreDelegation } from "../src/lib/delegation-exploration.js";

const source = {
  instance_id: "community",
  proposition_id: "p1",
  title: "Services",
  description: "A ou B",
  tags: ["work", "local"],
};
async function family() {
  const graph = createProposalLineage();
  const p1 = await graph.append({ ...source, operation: "instantiate" });
  const p2 = await graph.append({
    ...source,
    proposition_id: "p2",
    operation: "fork",
    parents: [p1.version_ref],
    description: "C",
  });
  return { graph, p1, p2 };
}
test("instantiation is content-addressed, deterministic and idempotent", async () => {
  const { graph, p1 } = await family();
  const duplicate = await graph.append({
    ...source,
    tags: ["local", "work", "local"],
    operation: "instantiate",
  });
  assert.equal(duplicate, p1);
  assert.match(p1.version_ref, /^sha256:[a-f0-9]{64}$/);
  assert.equal(p1.effect, "none");
  assert.ok(Object.isFrozen(p1.tags));
  await assert.rejects(graph.append({ ...source, operation: "instantiate", title: "Different" }));
});
test("revision, fork and merge preserve distinct lineages without votes", async () => {
  const { graph, p1, p2 } = await family();
  const revision = await graph.append({
    ...source,
    operation: "revise",
    parents: [p1.version_ref],
    description: "Revised",
  });
  const merged = await graph.append({
    ...source,
    proposition_id: "p3",
    operation: "merge",
    parents: [revision.version_ref, p2.version_ref],
    description: "Composite",
  });
  assert.equal(revision.proposition_id, p1.proposition_id);
  assert.notEqual(revision.version_ref, p1.version_ref);
  assert.notEqual(p2.proposition_id, p1.proposition_id);
  assert.equal(p1.description, "A ou B");
  assert.equal(merged.parents.length, 2);
  assert.ok(!("votes" in merged));
  assert.equal(graph.list().length, 4);
});
test("unknown parents, cross-instance ancestry and invalid identity transitions rejected", async () => {
  const { graph, p1 } = await family();
  for (const overrides of [
    { operation: "fork", parents: ["unknown"] },
    { operation: "fork", parents: [p1.version_ref], instance_id: "elsewhere" },
    { operation: "fork", parents: [p1.version_ref], proposition_id: "p1" },
    { operation: "merge", parents: [p1.version_ref, p1.version_ref] },
    { operation: "revise", parents: [p1.version_ref], proposition_id: "p9" },
  ])
    await assert.rejects(
      graph.append({
        ...source,
        proposition_id: "p9",
        ...overrides,
        ...(overrides.operation === "revise" ? { proposition_id: "p9" } : {}),
      })
    );
});
test("concurrent conflicting roots cannot both instantiate", async () => {
  const graph = createProposalLineage();
  const results = await Promise.allSettled([
    graph.append({ ...source, operation: "instantiate" }),
    graph.append({ ...source, title: "Different", operation: "instantiate" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

const v = (subject_id, orientation, version_ref = "v1", instance_id = "community") => ({
  subject_id,
  orientation,
  version_ref,
  instance_id,
});
const d = (
  delegator_id,
  delegate_id,
  tag_id = "local",
  status = "active",
  instance_id = "community"
) => ({ delegator_id, delegate_id, tag_id, status, instance_id });
const explore = (votes, delegations, overrides = {}) =>
  exploreDelegation({
    instance_id: "community",
    version_ref: "v1",
    tags: ["local", "work"],
    eligible_humans: ["a", "b", "c", "d"],
    subject_id: "a",
    neutral_policy: "direct",
    votes,
    delegations,
    ...overrides,
  });
test("direct vote takes precedence over delegation and preserves refusal", () => {
  const result = explore([v("a", "false_choice"), v("b", "approve")], [d("a", "b")]);
  assert.equal(result.status, "direct_observed");
  assert.deepEqual(result.orientations, ["false_choice"]);
});
test("neutral convention is explicit, including historical fallback", () => {
  const votes = [v("a", "neutral"), v("b", "approve")],
    grants = [d("a", "b")];
  assert.deepEqual(explore(votes, grants).orientations, ["neutral"]);
  assert.deepEqual(explore(votes, grants, { neutral_policy: "delegate" }).orientations, [
    "approve",
  ]);
  assert.throws(() => explore(votes, grants, { neutral_policy: undefined }));
});
test("transitive thematic paths converge without double-counting terminal", () => {
  const result = explore(
    [v("d", "approve")],
    [d("a", "b"), d("a", "c", "work"), d("b", "d"), d("c", "d")]
  );
  assert.equal(result.status, "convergent_candidate");
  assert.deepEqual(result.terminal_subjects, ["d"]);
  assert.equal(result.authoritative, false);
  assert.equal(result.effect, "none");
});
test("conflicting delegates remain conflicting regardless of insertion order", () => {
  const votes = [v("b", "approve"), v("c", "disapprove")],
    grants = [d("a", "b"), d("a", "c", "work")];
  assert.equal(explore(votes, grants).status, "conflict");
  assert.deepEqual(explore(votes, grants), explore([...votes].reverse(), [...grants].reverse()));
});
test("cycle with no direct terminal stays unresolved; direct vote breaks traversal", () => {
  const grants = [d("a", "b"), d("b", "a")];
  assert.deepEqual(explore([], grants).obstacles, ["cycle"]);
  assert.equal(explore([v("b", "approve")], grants).status, "convergent_candidate");
});
test("revoked, paused, off-topic and cross-instance grants cannot propagate", () => {
  for (const grant of [
    d("a", "b", "local", "revoked"),
    d("a", "b", "local", "paused"),
    d("a", "b", "energy"),
    d("a", "b", "local", "active", "elsewhere"),
  ]) {
    assert.equal(explore([v("b", "approve")], [grant]).status, "unresolved");
  }
});
test("different versions and instances never inherit votes", () => {
  const votes = [
    v("a", "approve", "v1"),
    v("b", "approve", "v1"),
    v("a", "disapprove", "v2", "elsewhere"),
  ];
  assert.equal(explore(votes, [d("a", "b")], { version_ref: "v2" }).status, "unresolved");
});
test("ineligible delegate and incomplete branch do not imply convergence", () => {
  const result = explore([v("b", "approve")], [d("a", "b"), d("a", "ai", "work")]);
  assert.equal(result.status, "unresolved");
  assert.deepEqual(result.obstacles, ["ineligible_delegate"]);
  assert.equal(
    explore([v("b", "approve")], [d("a", "b"), d("a", "c", "work")]).status,
    "unresolved"
  );
});
test("ambiguous votes and invalid statuses fail rather than inventing a winner", () => {
  assert.throws(() => explore([v("a", "approve"), v("a", "disapprove")], []));
  assert.throws(() => explore([v("ai", "approve")], []));
  assert.throws(() => explore([], [d("a", "b", "local", "unknown")]));
});

test("revoked and active snapshots of the same grant cannot be mixed", () => {
  assert.throws(() => explore([v("b", "approve")], [d("a", "b"), d("a", "b", "local", "revoked")]));
  assert.throws(() => explore([], [{ delegator_id: "a", delegate_id: "b" }]));
  assert.throws(() => explore([{ subject_id: "a", orientation: "approve" }], []));
});
test("actual lineage digests separate votes even within the same proposition", async () => {
  const { graph, p1, p2 } = await family();
  const revised = await graph.append({
    ...source,
    operation: "revise",
    parents: [p1.version_ref],
    description: "New text",
  });
  const votes = [v("a", "approve", p1.version_ref)];
  assert.equal(explore(votes, [], { version_ref: p1.version_ref }).status, "direct_observed");
  for (const version of [p2, revised]) {
    assert.equal(explore(votes, [], { version_ref: version.version_ref }).status, "unresolved");
  }
});
test("cycle plus terminal is not silently resolved and traversal is inspectable", () => {
  const result = explore([v("c", "approve")], [d("a", "b"), d("b", "a"), d("a", "c", "work")]);
  assert.equal(result.status, "unresolved");
  assert.deepEqual(result.obstacles, ["cycle"]);
  assert.deepEqual(result.traversed, [
    { from: "a", to: "b" },
    { from: "b", to: "a" },
    { from: "a", to: "c" },
  ]);
});
