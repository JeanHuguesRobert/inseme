import assert from "node:assert/strict";
import test from "node:test";
import { createCapabilityCatalog, codexAcpCapabilityOffer } from "@inseme/magistral/capabilities";
import { createContinuationDescriptor } from "../../../../packages/cop-kernel/src/continuation.js";
import { COPScheduler } from "../../../../packages/cop-kernel/src/scheduler.js";
import { COPBus } from "../../../../packages/cop-kernel/src/bus.js";
import { InMemoryPacketClaimCoordinator } from "../../../../packages/cop-kernel/src/packetCoordination.js";
import { createPrimaryPlacementPacketClaimResolver } from "../../../../packages/cop-kernel/src/packetClaimLocality.js";
import { createHostRuntimeClient, codexAcpRuntime } from "../cop/hostRuntimeClient.js";
import {
  createMagistralCapabilityResolver,
  createMagistralAcpContinuationHandler,
  MAGISTRAL_CAPABILITY_RESOLUTION,
} from "../cop/magistralCapabilityResolver.js";

function capabilityContinuation(overrides = {}) {
  return {
    continuationId: "cont-capability-1",
    resumeTo: MAGISTRAL_CAPABILITY_RESOLUTION,
    state: {
      capability_request: {
        requirement: { capability: "coding.assist.read", execution_surface: "acp" },
        prompt: "Review the supplied code without making changes.",
        working_directory: process.cwd(),
      },
    },
    ...overrides,
  };
}

test("a designated continuation resolves and invokes the matching ACP runtime", async () => {
  const catalog = createCapabilityCatalog({
    offers: [codexAcpCapabilityOffer({ host_ref: "host:thinkpad-jhr" })],
  });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd", host_ref: "host:thinkpad-jhr" })],
  });
  const invoked = [];
  runtimeClient.invoke = async (input) => {
    invoked.push(input);
    return { text: "analysis", elapsed_ms: 12, runtime_id: input.runtime_id };
  };
  const resolver = createMagistralCapabilityResolver({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
  });

  const handler = await resolver(MAGISTRAL_CAPABILITY_RESOLUTION, capabilityContinuation());
  const result = await handler.execute();

  assert.deepEqual(invoked, [
    {
      runtime_id: "runtime:local:codex-acp",
      prompt: "Review the supplied code without making changes.",
      working_directory: process.cwd(),
    },
  ]);
  assert.equal(result.capability_resolution.offer_id, "capability:local:codex-acp");
  assert.equal(result.capability_resolution.provider_ref, "provider:codex-acp");
  assert.equal(result.capability_resolution.context_inheritance, "ambient-host");
  assert.equal(result.execution_binding.schema, "magistral.execution-binding/v1");
  assert.equal(
    result.execution_binding.requirement_ref,
    "continuation:cont-capability-1:capability_request"
  );
  assert.equal(result.execution_binding.provider_ref, "provider:codex-acp");
  assert.equal(result.execution_binding.provider_execution_id, null);
  assert.equal(result.execution_receipt.schema, "magistral.execution-receipt/v1");
  assert.equal(result.execution_receipt.status, "completed");
  assert.equal(result.execution_receipt.terminal, true);
  assert.deepEqual(result.continuations, []);
});

test("the resolver refuses an undeclared target and mismatched runtime binding", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd", host_ref: "host:other" })],
  });
  const resolver = createMagistralCapabilityResolver({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
  });

  assert.equal(await resolver("capability:direct-agent", capabilityContinuation()), null);
  await assert.rejects(
    () => resolver(MAGISTRAL_CAPABILITY_RESOLUTION, capabilityContinuation()),
    /capability_runtime_binding_mismatch:host_ref/
  );
});

test("COPScheduler crosses the continuation boundary before invoking ACP", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({ text: "scheduled analysis", elapsed_ms: 5 });
  const scheduledContinuation = createContinuationDescriptor({
    resumeTo: MAGISTRAL_CAPABILITY_RESOLUTION,
    state: capabilityContinuation().state,
  });
  const scheduler = new COPScheduler(new COPBus({ name: "magistral-capability-bridge" }), {
    handlerResolver: createMagistralCapabilityResolver({
      capabilityCatalog: catalog,
      hostRuntimeClient: runtimeClient,
    }),
  });

  const receipt = await scheduler.execute(scheduledContinuation);

  assert.equal(receipt.execution.handler, MAGISTRAL_CAPABILITY_RESOLUTION);
  assert.equal(receipt.execution.result.output.text, "scheduled analysis");
  assert.equal(
    receipt.execution.result.capability_resolution.runtime_id,
    "runtime:local:codex-acp"
  );
  assert.equal(
    receipt.execution.result.execution_receipt.binding.requirement_ref,
    `continuation:${scheduledContinuation.continuationId}:capability_request`
  );
  assert.equal(receipt.execution.result.execution_receipt.status, "completed");
});

test("JHN can receive ACP assistance only through a continuation-backed handler", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({ text: "review receipt", elapsed_ms: 4 });
  const handler = createMagistralAcpContinuationHandler({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
    working_directory: process.cwd(),
  });

  const effect = await handler.invoke({ message: "Review this implementation." });

  assert.equal(handler.id, "handler:local:codex-acp");
  assert.equal(effect.text, "review receipt");
  assert.equal(effect.context_inheritance, "ambient-host");
  assert.equal(effect.execution_receipt.status, "completed");
  assert.equal(effect.execution_receipt.binding.provider_ref, "provider:codex-acp");
  assert.match(effect.continuation_id, /^[0-9a-f-]{36}$/);
});

test("provider-native execution identity from a runtime is normalized into the receipt", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({
    text: "async-like result",
    status: "completed",
    provider_execution_id: "native-execution-77",
    result_refs: ["artifact:result:77"],
    log_refs: ["artifact:log:77"],
  });

  const resolver = createMagistralCapabilityResolver({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
  });
  const handler = await resolver(MAGISTRAL_CAPABILITY_RESOLUTION, capabilityContinuation());
  const result = await handler.execute();

  assert.equal(result.execution_binding.provider_execution_id, "native-execution-77");
  assert.equal(result.execution_receipt.binding.provider_execution_id, "native-execution-77");
  assert.deepEqual(result.execution_receipt.result_refs, ["artifact:result:77"]);
  assert.deepEqual(result.execution_receipt.log_refs, ["artifact:log:77"]);
});

test("C1: unavailable capability returns a no-route failure without invoking any runtime", async () => {
  const catalog = createCapabilityCatalog({ offers: [] });
  let invocations = 0;
  const runtimeClient = {
    list: () => [],
    invoke: async () => {
      invocations += 1;
      throw new Error("unexpected runtime invocation");
    },
  };
  const scheduler = new COPScheduler(new COPBus({ name: "c1-no-route" }), {
    handlerResolver: createMagistralCapabilityResolver({
      capabilityCatalog: catalog,
      hostRuntimeClient: runtimeClient,
    }),
  });
  const continuation = createContinuationDescriptor({
    resumeTo: MAGISTRAL_CAPABILITY_RESOLUTION,
    state: {
      capability_request: {
        requirement: { capability: "validate.frontmatter" },
        prompt: "Validate frontmatter of research/fractaxxxx.md (read-only probe).",
        working_directory: process.cwd(),
      },
    },
  });
  await assert.rejects(
    () => scheduler.execute(continuation),
    /executeContinuation: no executable handler for magistral:capability-resolution/
  );
  assert.equal(invocations, 0);
});

test("FBF: runtime error without explicit status yields failed receipt", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({
    error: "provider_timeout",
    provider_execution_id: "run-timeout-1",
  });
  const resolver = createMagistralCapabilityResolver({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
  });
  const handler = await resolver(MAGISTRAL_CAPABILITY_RESOLUTION, capabilityContinuation());
  const result = await handler.execute();
  assert.equal(result.execution_receipt.status, "failed");
  assert.equal(result.execution_receipt.error, "provider_timeout");
  assert.equal(result.execution_receipt.binding.provider_execution_id, "run-timeout-1");
});

test("PacketClaim acquired by COP is traced into the Magistral ExecutionBinding", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({
    text: "mutating result",
    status: "completed",
    provider_execution_id: "native-packet-claim-1",
  });

  const continuation = createContinuationDescriptor({
    resumeTo: MAGISTRAL_CAPABILITY_RESOLUTION,
    state: capabilityContinuation().state,
  });
  const coordinator = new InMemoryPacketClaimCoordinator();
  const scheduler = new COPScheduler(new COPBus({ name: "magistral-packet-claim" }), {
    handlerResolver: createMagistralCapabilityResolver({
      capabilityCatalog: catalog,
      hostRuntimeClient: runtimeClient,
    }),
    packetClaimCoordinator: coordinator,
    coordinationResolver: async () => ({
      mode: "MUTATE",
      packetRef: "packet:magistral-binding-test",
      handlerRef: "handler:scheduler:test",
      ttlMs: 60_000,
    }),
  });

  const receipt = await scheduler.execute(continuation);
  const binding = receipt.execution.result.execution_binding;

  assert.equal(binding.packet_claim_ref, "packet:magistral-binding-test:claim:1");
  assert.equal(binding.claim_epoch, 1);
  assert.equal(binding.provider_execution_id, "native-packet-claim-1");
  assert.equal(coordinator.inspect("packet:magistral-binding-test").active_claim, null);
});

test("packetized JHN ACP delegation preserves Packet locality through Continuation and ExecutionBinding", async () => {
  const catalog = createCapabilityCatalog({ offers: [codexAcpCapabilityOffer()] });
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  runtimeClient.invoke = async () => ({
    text: "packet-bound mutation",
    status: "completed",
    provider_execution_id: "native-packetized-jhn-1",
  });

  const coordinator = new InMemoryPacketClaimCoordinator();
  const packet = {
    packet_id: "packet:jhn-acp-locality",
    placements: [
      {
        store_id: "sqlite:jhn-local",
        store_kind: "sqlite",
        locator: "sqlite:jhn-local#packet:jhn-acp-locality",
        is_primary: true,
      },
    ],
  };

  const packetClaimCoordinatorResolver = createPrimaryPlacementPacketClaimResolver({
    async resolveCoordinator({ storeId }) {
      return storeId === "sqlite:jhn-local" ? coordinator : null;
    },
  });

  const handler = createMagistralAcpContinuationHandler({
    capabilityCatalog: catalog,
    hostRuntimeClient: runtimeClient,
    working_directory: process.cwd(),
    packetClaimCoordinatorResolver,
    coordinationResolver: async (continuation) => ({
      mode: "MUTATE",
      packetRef: continuation.packetRef,
      handlerRef: "handler:jhn-acp-locality",
      ttlMs: 60_000,
    }),
  });

  const effect = await handler.invoke({
    message: "Apply a bounded packet-governed mutation.",
    packet,
  });

  assert.equal(effect.text, "packet-bound mutation");
  assert.equal(effect.execution_binding.packet_claim_ref, "packet:jhn-acp-locality:claim:1");
  assert.equal(effect.execution_binding.claim_epoch, 1);
  assert.equal(effect.execution_binding.provider_execution_id, "native-packetized-jhn-1");
  assert.equal(coordinator.inspect(packet.packet_id).active_claim, null);
});

test("automatic host resolver cannot select a manual offer", async () => {
  const base = codexAcpCapabilityOffer();
  const manual = { ...base, id: "manual", delivery_mode: "manual", attraction: 1000 };
  const automatic = {
    ...base,
    id: "automatic",
    delivery_mode: "automatic",
    result_timing: "deferred",
    intelligence_ref: "agent:codex",
  };
  const runtimeClient = createHostRuntimeClient({
    runtimes: [codexAcpRuntime({ command: "codex-acp.cmd" })],
  });
  let calls = 0;
  runtimeClient.invoke = async () => {
    calls++;
    return { status: "accepted", provider_execution_id: "fixture:1" };
  };
  const resolver = createMagistralCapabilityResolver({
    capabilityCatalog: createCapabilityCatalog({ offers: [manual, automatic] }),
    hostRuntimeClient: runtimeClient,
  });
  const manualRequest = capabilityContinuation();
  manualRequest.state.capability_request.requirement.delivery_mode = "manual";
  assert.equal(await resolver(MAGISTRAL_CAPABILITY_RESOLUTION, manualRequest), null);
  assert.equal(calls, 0);
  const handler = await resolver(MAGISTRAL_CAPABILITY_RESOLUTION, capabilityContinuation());
  const result = await handler.execute();
  assert.equal(calls, 1);
  assert.equal(result.execution_binding.offer_id, "automatic");
  assert.equal(result.execution_receipt.terminal, false);
  assert.equal(result.execution_binding.intelligence_ref, "agent:codex");
});
