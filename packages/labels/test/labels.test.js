import test from "node:test";
import assert from "node:assert/strict";
import {
  createLabel,
  compileLabelSelector,
  normalizeLabelSelector,
  formatLabelSelector,
  matchesLabels,
  normalizeLabelId,
  parseLabelSelector,
} from "../index.js";

test("a label is an entity with stable identity independent of display name", () => {
  const label = createLabel({ id: "#Corse", name: "La Corse", description: "Territoire" });
  assert.deepEqual(label, { id: "corse", name: "La Corse", description: "Territoire" });
  assert.equal(Object.isFrozen(label), true);
  assert.equal(normalizeLabelId(label), "corse");
  assert.equal(normalizeLabelId("#ÉNERGIE"), "énergie");
});

test("historical conjunction: all selected tags are required", () => {
  const labels = [createLabel({ id: "corse" }), "#energie", "simulation"];
  assert.equal(matchesLabels(labels, "#corse #energie"), true);
  assert.equal(matchesLabels(labels, "#corse #histoire"), false);
  assert.equal(matchesLabels(labels, { all: ["energie", "#simulation"] }), true);
  assert.equal(matchesLabels(labels, { all: [] }), true);
  assert.equal(matchesLabels([], "#corse"), false);
});

test("selector parsing preserves canonical identities and eliminates duplicates", () => {
  assert.deepEqual(parseLabelSelector(" #Corse  #ÉNERGIE #corse "), {
    all: ["corse", "énergie"],
  });
  assert.deepEqual(parseLabelSelector(""), { all: [] });
});

test("invalid identities and unsupported expressions fail instead of silently matching", () => {
  assert.throws(() => createLabel({ id: "invalid!" }), TypeError);
  assert.throws(() => normalizeLabelId({ name: "corse" }), TypeError);
  assert.throws(() => parseLabelSelector("corse #energie"), TypeError);
  assert.throws(() => matchesLabels(["corse"], { all: "corse" }), TypeError);
  assert.throws(() => matchesLabels(["corse"], { none: ["corse"] }), TypeError);
  assert.throws(() => parseLabelSelector("#corse #but #energie"), TypeError);
  assert.throws(() => matchesLabels("corse", "#corse"), TypeError);
});

test("Boolean precedence, parentheses and implicit conjunction", () => {
  const match = compileLabelSelector("#corse OR #sardaigne #energie NOT #archive");
  assert.equal(match(["corse", "archive"]), true);
  assert.equal(match(["sardaigne", "energie"]), true);
  assert.equal(match(["sardaigne", "energie", "archive"]), false);
  assert.equal(match(["sardaigne"]), false);
  const situated = compileLabelSelector("(#corse OR #sardaigne) AND #energie NOT #archive");
  assert.equal(situated(["corse"]), false);
  assert.equal(situated(["sardaigne", "energie"]), true);
  assert.equal(situated(["corse", "energie", "archive"]), false);
  assert.equal(matchesLabels([], "NOT #archive"), true);
  assert.equal(matchesLabels([], "FALSE"), false);
  assert.equal(matchesLabels([], "TRUE"), true);
});
test("structurally canonical, serialization and round trips", () => {
  const source = "(#sardaigne OR #corse) #energie NOT #archive";
  const tree = parseLabelSelector(source);
  assert.deepEqual(tree, { all: ["energie", { any: ["corse", "sardaigne"] }, { not: "archive" }] });
  assert.deepEqual(
    tree,
    parseLabelSelector("NOT #archive AND #energie AND (#corse OR #sardaigne OR #corse)")
  );
  assert.deepEqual(tree, normalizeLabelSelector(JSON.parse(JSON.stringify(tree))));
  assert.deepEqual(tree, parseLabelSelector(formatLabelSelector(tree)));
  assert.deepEqual(parseLabelSelector("NOT NOT #corse"), { all: ["corse"] });
  assert.deepEqual(parseLabelSelector("TRUE AND #corse"), { all: ["corse"] });
  assert.deepEqual(parseLabelSelector("#corse OR FALSE"), { all: ["corse"] });
  assert.equal(formatLabelSelector({ not: { any: ["a", "b"] } }), "NOT (#a OR #b)");
  for (const a of [false, true])
    for (const b of [false, true])
      for (const c of [false, true]) {
        const labels = [
          ["a", a],
          ["b", b],
          ["c", c],
        ]
          .filter(([, v]) => v)
          .map(([k]) => k);
        assert.equal(matchesLabels(labels, "NOT (#a OR #b) OR #c"), (!a && !b) || c);
      }
});
test("malformed, incomplete and oversized input is rejected", () => {
  for (const text of [
    "#a OR",
    "AND #b",
    "NOT",
    "()",
    "(#a",
    "#a)",
    "#a AND OR #b",
    "#a #b#c",
    "#all",
    "#not",
    "NOT ".repeat(40) + "#a",
    "#a ".repeat(300),
  ])
    assert.throws(() => parseLabelSelector(text), TypeError, text);
  for (const tree of [
    { all: ["a"], any: ["b"] },
    { not: null },
    { all: [null] },
    { any: new Array(300).fill("a") },
  ])
    assert.throws(() => normalizeLabelSelector(tree), TypeError);
  const cycle = { not: null };
  cycle.not = cycle;
  assert.throws(() => normalizeLabelSelector(cycle), TypeError);
});

test("quoted multiword IDs and literal historical reserved labels round-trip", () => {
  const tree = parseLabelSelector('#"Autonomie de capacité" NOT #"but"');
  assert.deepEqual(tree, { all: ["autonomie de capacité", { not: "but" }] });
  assert.deepEqual(parseLabelSelector(formatLabelSelector(tree)), tree);
  assert.equal(matchesLabels(["Autonomie de capacité"], tree), true);
  assert.equal(matchesLabels(["autonomie-de-capacité"], tree), false);
  assert.equal(matchesLabels(["autonomie de capacité", "but"], tree), false);
  assert.throws(() => parseLabelSelector('#"missing quote'), TypeError);
  assert.throws(() => parseLabelSelector('#"a!"'), TypeError);
});

test("French apostrophes are supported without silently merging spellings", () => {
  const a = "état d’urgence",
    b = "état d'urgence";
  const tree = parseLabelSelector('#"état d’urgence" OR #"état d\'urgence"');
  assert.equal(matchesLabels([a], tree), true);
  assert.equal(matchesLabels([b], tree), true);
  assert.equal(matchesLabels([a], { all: [b] }), false);
  assert.deepEqual(parseLabelSelector(formatLabelSelector(tree)), tree);
});
