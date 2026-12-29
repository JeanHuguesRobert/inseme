import test from "node:test";
import assert from "node:assert/strict";
import {
  changeObservedVote,
  observeDelegateVote,
  parseObservedTally,
} from "../src/lib/vote-observation.js";

const scope = { instanceId: "i", propositionId: "p", userId: "u" };
const row = { id: "v", instance_id: "i", proposition_id: "p", user_id: "u", vote_value: "approve" };
function fixture(responses) {
  const calls = [];
  const client = {
    from(table) {
      calls.push(["from", table]);
      const result = responses.shift();
      const q = {
        then(resolve, reject) {
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      for (const method of ["select", "single", "insert", "update", "delete", "eq", "in", "is"])
        q[method] = (...args) => {
          calls.push([method, ...args]);
          return q;
        };
      return q;
    },
  };
  return { client, calls };
}
test("a legacy insert observes an exact scoped row, not a COP receipt", async () => {
  const { client, calls } = fixture([{ data: row, error: null }]);
  const result = await changeObservedVote(client, { ...scope, voteValue: "approve" });
  assert.equal(result.status, "row_observed");
  assert.equal(result.operation, "insert");
  assert.equal(result.receipt, undefined);
  assert.deepEqual(calls.find((c) => c[0] === "insert")[1], {
    instance_id: "i",
    proposition_id: "p",
    user_id: "u",
    vote_value: "approve",
    metadata: {},
  });
});
test("failed, empty and mismatched responses cannot confirm a vote", async () => {
  for (const response of [
    { error: new Error("missing table") },
    { data: null },
    { data: { ...row, instance_id: "other" } },
  ]) {
    const { client } = fixture([response]);
    await assert.rejects(changeObservedVote(client, { ...scope, voteValue: "approve" }));
  }
});
test("stale scope is rejected before any query", async () => {
  const { client, calls } = fixture([]);
  await assert.rejects(
    changeObservedVote(client, {
      ...scope,
      currentVote: { ...row, user_id: "other" },
      voteValue: "approve",
    })
  );
  assert.deepEqual(calls, []);
});
test("withdrawal and replacement observe a single scoped row with old orientation predicate", async () => {
  for (const voteValue of ["approve", "false_choice"]) {
    const { client, calls } = fixture([{ data: { ...row, vote_value: voteValue } }]);
    const result = await changeObservedVote(client, { ...scope, currentVote: row, voteValue });
    assert.equal(result.operation, voteValue === "approve" ? "remove" : "update");
    for (const [k, v] of Object.entries(row))
      assert.ok(calls.some((c) => c[0] === "eq" && c[1] === k && c[2] === v));
  }
});
const grant = { delegate_id: "d", tag_id: "t", tag: { name: "Topic" } };
test("one active scoped delegate's direct vote is an observation only", async () => {
  const { client, calls } = fixture([
    { data: [grant] },
    { data: [{ user_id: "d", vote_value: "false_choice" }] },
  ]);
  const observation = await observeDelegateVote(client, { ...scope, tagIds: ["t"] });
  assert.equal(observation.voteValue, "false_choice");
  assert.equal(observation.delegateId, "d");
  assert.ok(calls.some((c) => c[0] === "eq" && c[1] === "status" && c[2] === "active"));
  assert.equal(
    calls.filter((c) => c[0] === "eq" && c[1] === "instance_id" && c[2] === "i").length,
    2
  );
  assert.ok(calls.some((c) => c[0] === "is" && c[1] === "delegated_from_user_id" && c[2] === null));
});
test("multiple delegates or no observed vote cannot select a recommendation", async () => {
  for (const grants of [
    [grant, { ...grant, delegate_id: "d2" }],
    [],
    [{ ...grant, delegate_id: "u" }],
  ]) {
    const { client, calls } = fixture([{ data: grants }]);
    assert.equal(await observeDelegateVote(client, { ...scope, tagIds: ["t"] }), null);
    assert.equal(calls.filter((c) => c[0] === "from").length, 1);
  }
  const { client } = fixture([{ data: [grant] }, { data: [] }]);
  assert.equal(await observeDelegateVote(client, { ...scope, tagIds: ["t"] }), null);
});
test("a missing or malformed tally is distinct from an observed zero", () => {
  const zero = { approve: 0, disapprove: 0, blank: 0, falseChoice: 0, proxyCount: 0 };
  assert.deepEqual(parseObservedTally(zero), zero);
  for (const bad of [null, {}, { ...zero, approve: -1 }, { ...zero, blank: "0" }])
    assert.throws(() => parseObservedTally(bad));
});

test("dashboard counts legacy and current orientations, never converts an unknown value to neutral", async () => {
  const { countVoteOrientations } = await import("../src/lib/vote-observation.js");
  assert.deepEqual(
    countVoteOrientations(
      [true, false, "approve", "disapprove", "neutral", "false_choice"].map((vote_value) => ({
        vote_value,
      }))
    ),
    { approve: 2, disapprove: 2, blank: 1, falseChoice: 1, total: 6 }
  );
  assert.throws(() => countVoteOrientations([{ vote_value: "unexpected" }]));
});
