import test from "node:test";
import assert from "node:assert/strict";
import {
  validateWorkCommissionReceipt,
  staleWorkPlan,
  describeWorkCommissionError,
  workStatusLabel,
} from "./workCommissionReceipt.js";
const old = "sha256:" + "a".repeat(64),
  actual = "sha256:" + "b".repeat(64);
const receipt = {
  ok: true,
  grants_authority: false,
  already_commissioned: true,
  duplicate: true,
  plan_hash: old,
  commissioned_plan_hash: actual,
  packet_ref: "pkt-mcp-c37a9bed-624e-54a5-8f6a-a34e20bcfc75",
  status: "completed",
};
test("historical link accepts an explicitly correlated read-only receipt, not a new funding grant", () => {
  assert.deepEqual(validateWorkCommissionReceipt(receipt, old), receipt);
  assert.throws(() => validateWorkCommissionReceipt(receipt, actual), /mismatch/);
  assert.throws(
    () => validateWorkCommissionReceipt({ ...receipt, commissioned_plan_hash: "unknown" }, old),
    /mismatch/
  );
  assert.throws(
    () => validateWorkCommissionReceipt({ ...receipt, grants_authority: true }, old),
    /unavailable/
  );
  assert.equal(workStatusLabel("completed"), "Terminé");
});
test("new funding requires exact presented hash; stale and unknown links do not invite a retry", () => {
  assert.throws(
    () =>
      validateWorkCommissionReceipt(
        { ok: true, grants_authority: false, funded: true, plan_hash: actual },
        old
      ),
    /mismatch/
  );
  assert.equal(
    validateWorkCommissionReceipt(
      { ok: true, grants_authority: false, funded: true, plan_hash: old },
      old
    ).funded,
    true
  );
  assert.equal(staleWorkPlan("work_plan_hash_mismatch"), true);
  assert.equal(staleWorkPlan("work_plan_superseded"), true);
  assert.equal(staleWorkPlan("work_plan_catalog_unavailable"), false);
  assert.match(describeWorkCommissionError("work_plan_superseded"), /Aucun nouveau travail/);
});
