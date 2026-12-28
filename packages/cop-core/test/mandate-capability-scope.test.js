import { describe, it, expect } from "vitest";
import { capabilityScopeViolation } from "../src/mandate-capability-scope.js";
import { evaluateMandate } from "../src/governed-act.js";
import { evaluateMeasuredRisk } from "../src/measured-risk.js";

const mandate = {
  mandate_id: "mandate:scope-fixture",
  version: "v1",
  principal_ref: "principal:fixture",
  logical_agent_ref: "agent:fixture",
  status: "active",
};
const profile = {
  objective: { kind: "routine", expected_value: "fixture" },
  risk: { class: "routine", uncertainty: "low", tail: "bounded" },
  exposure: { scope: "sandbox", external_effects: "none", max_cost: 1 },
  recovery: { state_reversal: "full", repairability: "high" },
  responsibility: { loss_bearer_principal_ref: mandate.principal_ref },
};
const decision = (result, key) => (result[key] ? null : result.error);

describe("Shared capability membership, without changing existing mandate semantics", () => {
  it.each([
    ["named allowed", ["fixture.read"], [], null],
    ["unlisted", ["fixture.other"], [], "capability_out_of_scope"],
    ["explicit prohibition wins", ["fixture.read"], ["fixture.read"], "capability_forbidden"],
    [
      "historical wildcard still excludes prohibitions",
      ["*"],
      ["fixture.read"],
      "capability_forbidden",
    ],
    ["historical wildcard", ["*"], [], null],
    ["historical empty list", [], [], null],
    ["historical absent list", undefined, [], null],
  ])("%s", (_label, allowed_actions, forbidden_actions, expected) => {
    const m = { ...mandate, scope: { allowed_actions, forbidden_actions } };
    expect(capabilityScopeViolation("fixture.read", allowed_actions, forbidden_actions)).toBe(
      expected
    );
    expect(
      decision(evaluateMandate(null, { mandate: m, capability: "fixture.read" }), "granted")
    ).toBe(expected);
    expect(
      decision(
        evaluateMeasuredRisk({ mandate: m, measured_risk: profile, capability: "fixture.read" }),
        "admissible"
      )
    ).toBe(expected);
    expect(
      decision(
        evaluateMandate(null, { mandate: m, capability: "fixture.read", measured_risk: profile }),
        "granted"
      )
    ).toBe(expected);
  });

  // These historical projections are not equivalent. Preserve their current
  // outcomes until an explicit schema migration decides how to reconcile them.
  it.each([
    [
      "scope.capabilities",
      { scope: { capabilities: ["fixture.other"] } },
      "capability_out_of_scope",
      "capability_out_of_scope",
    ],
    [
      "top-level authorized_capabilities",
      { authorized_capabilities: ["fixture.other"] },
      "capability_out_of_scope",
      null,
    ],
    [
      "nested authorized_capabilities",
      { scope: { authorized_capabilities: ["fixture.other"] } },
      null,
      "capability_out_of_scope",
    ],
    [
      "top-level forbidden_capabilities",
      { forbidden_capabilities: ["fixture.read"] },
      "capability_forbidden",
      null,
    ],
  ])("preserves %s projection", (_label, fields, authorityError, riskError) => {
    const m = { ...mandate, ...fields };
    expect(
      decision(evaluateMandate(null, { mandate: m, capability: "fixture.read" }), "granted")
    ).toBe(authorityError);
    expect(
      decision(
        evaluateMeasuredRisk({ mandate: m, measured_risk: profile, capability: "fixture.read" }),
        "admissible"
      )
    ).toBe(riskError);
    expect(
      decision(
        evaluateMandate(null, { mandate: m, capability: "fixture.read", measured_risk: profile }),
        "granted"
      )
    ).toBe(authorityError || riskError);
  });
});
