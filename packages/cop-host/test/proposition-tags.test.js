import test from "node:test";
import assert from "node:assert/strict";
import { splitPropositionTags } from "../src/lib/proposition-tags.js";
test("civic UUIDs, chat names and explicit objects survive normalization without duplicates", () => {
  const uuid = "e77ce708-0a6d-4c36-a99c-c4a982e4251b";
  assert.deepEqual(
    splitPropositionTags([
      uuid,
      uuid.toUpperCase(),
      { id: uuid },
      "Transport",
      { id: "new-1", name: "Transport" },
      7,
    ]),
    {
      existingTagIds: [uuid, 7],
      tagsToCreate: [{ name: "Transport", description: "" }],
    }
  );
});
test("malformed tags are not silently discarded", () => {
  for (const tag of [null, "", { id: "bad" }, { id: "new-1" }])
    assert.throws(() => splitPropositionTags([tag]));
});

import { createObservedProposition } from "../src/lib/propositions.js";

const tag = "e77ce708-0a6d-4c36-a99c-c4a982e4251b";
const input = { userId: "u", title: "T", description: "D", selectedTags: [tag] };
const proposal = { id: "p", instance_id: "i", author_id: "u" };
function fixture(results) {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        calls.push(["from", table]);
        const q = {
          then(resolve, reject) {
            return Promise.resolve(results.shift()).then(resolve, reject);
          },
        };
        for (const method of ["select", "eq", "in", "insert", "single"])
          q[method] = (...args) => {
            calls.push([method, ...args]);
            return q;
          };
        return q;
      },
    },
  };
}
test("creation retains UUID linkage and observed instance/author", async () => {
  const f = fixture([
    { data: [{ id: tag }] },
    { data: proposal },
    { data: [{ proposition_id: "p", tag_id: tag }] },
  ]);
  assert.equal(await createObservedProposition(f.client, "i", input), proposal);
  assert.ok(f.calls.some((c) => c[0] === "eq" && c[1] === "instance_id" && c[2] === "i"));
  assert.ok(
    f.calls.some((c) => c[0] === "insert" && Array.isArray(c[1]) && c[1][0].tag_id === tag)
  );
});
test("missing tag prevents creation, and partial link failure identifies existing proposal", async () => {
  const absent = fixture([{ data: [] }]);
  await assert.rejects(createObservedProposition(absent.client, "i", input), /introuvable/);
  assert.equal(
    absent.calls.some((c) => c[0] === "insert"),
    false
  );
  const partial = fixture([{ data: [{ id: tag }] }, { data: proposal }, { data: [] }]);
  await assert.rejects(
    createObservedProposition(partial.client, "i", input),
    (e) => e.propositionId === "p"
  );
});
