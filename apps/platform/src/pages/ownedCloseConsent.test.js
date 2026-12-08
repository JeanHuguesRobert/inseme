import test from "node:test";
import assert from "node:assert/strict";
import { shouldApplyOwnedClose } from "./ownedCloseConsent.js";
const hash = "sha256:" + "a".repeat(64),
  challengeId = "test-id";
const request = {
  challenge_id: challengeId,
  payload_hash: hash,
  status: "pending",
  proposal: {
    kind: "cop.mandate-amendment.proposal/v1",
    scope: { chatgpt_turn_policy: { operations: ["submit_prompt", "close_owned_tab"] } },
  },
};
const input = { hash, challengeId, request, authenticated: true };
test("explicit matching link only, including recovery of recorded approval", () => {
  assert.equal(shouldApplyOwnedClose(input), true);
  assert.equal(
    shouldApplyOwnedClose({ ...input, request: { ...request, status: "approved" } }),
    true
  );
  for (const delta of [
    { hash: "" },
    { hash: "sha256:" + "b".repeat(64) },
    { authenticated: false },
    { busy: true },
    { challengeId: "other" },
    { request: { ...request, status: "consumed" } },
    { request: { ...request, status: "expired" } },
    { request: { ...request, proposal: { kind: "cop.mandate-ratification.proposal/v1" } } },
  ])
    assert.equal(shouldApplyOwnedClose({ ...input, ...delta }), false);
});
