import test from "node:test";
import assert from "node:assert/strict";
import {
  GOVERNANCE_MODELS,
  getGovernanceModel,
  calculateResults,
  toPrologFacts,
  parseTaskCommand,
  normalizeStatusArg,
  validatePetitionUrl,
  extractPetitionsFromConsultation,
  LEGAL_PATHS,
} from "../src/index.js";

test("governance and task logic are usable without UI or COP runtime", () => {
  assert.ok(GOVERNANCE_MODELS.length > 0);
  assert.equal(getGovernanceModel("unknown"), GOVERNANCE_MODELS[0]);
  assert.deepEqual(calculateResults({ a: { type: "yes" }, b: { type: "parole" } }, "unknown"), {
    yes: 1,
  });
  assert.ok(toPrologFacts().includes("governance_model"));
  assert.deepEqual(parseTaskCommand("/status done"), {
    type: "/status",
    args: ["done"],
    raw: "/status done",
  });
  assert.equal(normalizeStatusArg("en cours"), "in_progress");
  assert.ok(LEGAL_PATHS.TERMS_OF_USE.endsWith("terms-of-use.md"));
});

test("petition validation and both catalogue formats remain available", () => {
  assert.equal(validatePetitionUrl("").valid, true);
  assert.equal(validatePetitionUrl("https://www.change.org/p/example").valid, true);
  assert.equal(validatePetitionUrl("not a url").valid, false);
  assert.equal(validatePetitionUrl("ftp://example.org").valid, false);
  const url = "https://petitions.senat.fr/example";
  assert.deepEqual(
    extractPetitionsFromConsultation({ petitions: { national: { url } } }),
    extractPetitionsFromConsultation({ petition_national: url })
  );
});
