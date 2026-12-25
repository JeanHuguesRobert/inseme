import test from "node:test";
import assert from "node:assert/strict";
import {
  codexAcpCapabilityOffer,
  createCapabilityCatalog,
  openCodeMagistralCapabilityOffer,
} from "../src/capabilities.js";

test("Codex ACP is declared as a situated capability without leaking a local command", () => {
  const catalog = createCapabilityCatalog({
    offers: [
      codexAcpCapabilityOffer({ host_ref: "host:thinkpad-jhr", attraction: 80 }),
      {
        id: "capability:remote:coding",
        runtime_id: "runtime:remote:coding",
        host_ref: "host:remote",
        handler_instance_ref: "handler:remote:coding",
        capability: "coding.assist.read",
        execution_surface: "http",
        context_inheritance: "none",
        attraction: 20,
      },
    ],
  });

  const selected = catalog.resolve({ capability: "coding.assist.read", execution_surface: "acp" });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].host_ref, "host:thinkpad-jhr");
  assert.equal(selected[0].context_inheritance, "ambient-host");
  assert.deepEqual(selected[0].dependencies, [
    "codex-acp",
    "principal-codex-account",
    "host-local-working-context",
  ]);
  assert.equal(selected[0].command, undefined);
});

test("portable requirements can reject situated offers while retaining an alternative", () => {
  const catalog = createCapabilityCatalog({
    offers: [
      codexAcpCapabilityOffer(),
      {
        id: "capability:remote:coding",
        runtime_id: "runtime:remote:coding",
        host_ref: "host:remote",
        handler_instance_ref: "handler:remote:coding",
        capability: "coding.assist.read",
        execution_surface: "http",
        context_inheritance: "none",
      },
    ],
  });
  assert.deepEqual(
    catalog
      .resolve({ capability: "coding.assist.read", allow_situated: false })
      .map((offer) => offer.id),
    ["capability:remote:coding"]
  );
});

test("coding handler selection supports policy preference and explicit runtime pinning", () => {
  const catalog = createCapabilityCatalog({
    offers: [
      codexAcpCapabilityOffer({ attraction: 80 }),
      openCodeMagistralCapabilityOffer({ attraction: 100 }),
    ],
  });

  assert.equal(
    catalog.resolve({ capability: "coding.assist.read" })[0].runtime_id,
    "runtime:local:opencode-magistral"
  );
  assert.equal(
    catalog.resolve({ capability: "coding.assist.read", execution_surface: "acp" })[0].runtime_id,
    "runtime:local:codex-acp"
  );
  assert.equal(
    catalog.resolve({
      capability: "coding.assist.read",
      runtime_id: "runtime:local:codex-acp",
    })[0].runtime_id,
    "runtime:local:codex-acp"
  );
});

test("Judgment offers resolve independently by intelligence, interface, delivery and timing", () => {
  const base = {
    runtime_id: "runtime:conversation",
    host_ref: "host:local",
    handler_instance_ref: "handler:conversation",
    provider_ref: "provider:conversation",
    intelligence_ref: "agent:conversation",
    capability: "judgment",
    execution_surface: "browser",
    result_timing: "deferred",
  };
  const manual = { ...base, id: "manual", delivery_mode: "manual", attraction: 100 };
  const automatic = { ...base, id: "automatic", delivery_mode: "automatic", attraction: 50 };
  const local = {
    ...base,
    id: "local",
    runtime_id: "runtime:local",
    provider_ref: "provider:local",
    intelligence_ref: "model:local",
    execution_surface: "http",
    delivery_mode: "automatic",
    result_timing: "synchronous",
  };
  const catalog = createCapabilityCatalog({
    offers: [manual, automatic, local, codexAcpCapabilityOffer()],
  });
  const pick = (requirement) =>
    catalog.resolve({ capability: "judgment", ...requirement }).map((o) => o.id);
  assert.deepEqual(pick({ delivery_mode: "manual" }), ["manual"]);
  assert.deepEqual(pick({ intelligence_ref: "agent:conversation" }), ["manual", "automatic"]);
  assert.deepEqual(pick({ intelligence_ref: "model:local" }), ["local"]);
  assert.deepEqual(pick({ delivery_mode: "automatic", result_timing: "deferred" }), ["automatic"]);
  assert.deepEqual(pick({ provider_ref: "provider:local", result_timing: "synchronous" }), [
    "local",
  ]);
  assert.deepEqual(pick({ execution_surface: "browser", result_timing: "synchronous" }), []);
  assert.deepEqual(pick({ provider_ref: "provider:unknown" }), []);
  assert.throws(() => pick({ delivery_mode: "unknown" }), /invalid_delivery_mode/);
  assert.throws(
    () => createCapabilityCatalog({ offers: [manual, manual] }),
    /duplicate_capability_offer/
  );
  assert.throws(
    () => createCapabilityCatalog({ offers: [{ ...manual, result_timing: "unknown" }] }),
    /invalid_result_timing/
  );
  assert.deepEqual(
    catalog.resolve({ capability: "coding.assist.read", delivery_mode: "automatic" }),
    []
  );
});
