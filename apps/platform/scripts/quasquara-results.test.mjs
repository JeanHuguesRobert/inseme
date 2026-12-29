import test from "node:test";
import assert from "node:assert/strict";
import { projectQuasquaraResults } from "../src/lib/quasquaraResults.js";

const field = (values) => ({ values });

test("historical aggregate contract restores exact Quasquara chart counts", () => {
  const stats = projectQuasquaraResults({
    totalResponses: 4,
    byField: {
      connaissanceQuasquara: field({ Oui: 3, Non: 1 }),
      positionQuasquara: field({ Maintien: 1, Retrait: 1, Sans: 1, NoAnswer: 1 }),
      quiDecide: field({ "Référendum des habitants": 2, Justice: 1, Autre: 1 }),
      satisfactionDemocratie: field({ 1: 1, 3: 2, 5: 1 }),
      declinVille: field({ 2: 1, 5: 1 }), // only two respondents answered
      favorableReferendum: field({ Oui: 1, Non: 1, Selon: 2 }),
      sujetsReferendum: field({ culture: 3, patrimoine: 2 }),
      email: field({ "fixture@example.invalid": 1 }),
    },
  });
  assert.equal(stats.totalResponses, 4);
  assert.deepEqual(stats.connaissanceData, [{ name: "Oui", value: 3 }, { name: "Non", value: 1 }]);
  assert.deepEqual(stats.positionData.map(({ value }) => value), [1, 1, 1, 1]);
  assert.equal(stats.decisionData.find(({ name }) => name === "Référendum").value, 2);
  assert.equal(stats.satisfactionMoyenne, 3);
  assert.equal(stats.declinMoyen, 3.5);
  assert.deepEqual(stats.sujetsData, [{ name: "culture", value: 3 }, { name: "patrimoine", value: 2 }]);
  assert.ok(!JSON.stringify(stats).includes("fixture@example.invalid"));
});

test("no invented response, score or chart when data is missing", () => {
  assert.equal(projectQuasquaraResults(null), null);
  assert.equal(projectQuasquaraResults({ totalResponses: 0 }), null);
  const stats = projectQuasquaraResults({ totalResponses: 1, byField: {} });
  assert.equal(stats.satisfactionMoyenne, null);
  assert.equal(stats.declinMoyen, null);
  assert.deepEqual(stats.sujetsData, []);
  assert.ok(stats.connaissanceData.every(({ value }) => value === 0));
});
