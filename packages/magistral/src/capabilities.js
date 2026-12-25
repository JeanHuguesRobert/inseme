/**
 * Capability catalog for heterogeneous execution surfaces, including models,
 * conversational agents and human handlers.
 *
 * Offers describe availability and dependency posture. They never contain a
 * command, credential, or other host-local secret. A selected offer must still
 * be bound to a governed COP invocation before it can execute.
 */
// A concrete offer names one access path. Neither an interface nor a
// delivery mode determines when the result becomes available.
export function executionProfile(value = {}) {
  const profile = {};
  for (const [field, allowed] of [
    ["delivery_mode", ["manual", "automatic"]],
    ["result_timing", ["synchronous", "deferred"]],
  ]) {
    if (value[field] === undefined) continue;
    if (!allowed.includes(value[field])) throw new TypeError(`invalid_${field}`);
    profile[field] = value[field];
  }
  if (value.intelligence_ref !== undefined) {
    if (typeof value.intelligence_ref !== "string" || !value.intelligence_ref.trim())
      throw new TypeError("invalid_intelligence_ref");
    profile.intelligence_ref = value.intelligence_ref;
  }
  return profile;
}

export function createCapabilityCatalog({ offers = [] } = {}) {
  const catalog = new Map();
  for (const value of offers) {
    const offer = normalizeOffer(value);
    if (catalog.has(offer.id)) throw new TypeError("duplicate_capability_offer");
    catalog.set(offer.id, offer);
  }

  return {
    list() {
      return [...catalog.values()].map(publicOffer);
    },

    get(id) {
      const offer = catalog.get(id);
      return offer ? publicOffer(offer) : null;
    },

    resolve(requirement = {}) {
      if (!requirement.capability) throw new TypeError("requirement.capability is required");
      const profile = executionProfile(requirement);
      return [...catalog.values()]
        .filter((offer) => offer.enabled)
        .filter(
          (offer) => !requirement.provider_ref || offer.provider_ref === requirement.provider_ref
        )
        .filter((offer) => Object.entries(profile).every(([key, value]) => offer[key] === value))
        .filter((offer) => !requirement.offer_id || offer.id === requirement.offer_id)
        .filter((offer) => !requirement.runtime_id || offer.runtime_id === requirement.runtime_id)
        .filter((offer) => offer.capabilities.includes(requirement.capability))
        .filter(
          (offer) =>
            !requirement.execution_surface ||
            offer.execution_surface === requirement.execution_surface
        )
        .filter((offer) => !requirement.host_ref || offer.host_ref === requirement.host_ref)
        .filter(
          (offer) => requirement.allow_situated !== false || offer.context_inheritance === "none"
        )
        .sort(
          (left, right) => right.attraction - left.attraction || left.id.localeCompare(right.id)
        )
        .map(publicOffer);
    },
  };
}

/** A safe, declared offer corresponding to a host-local Codex ACP runtime. */
export function codexAcpCapabilityOffer({
  id = "capability:local:codex-acp",
  runtime_id = "runtime:local:codex-acp",
  host_ref = "host:local",
  handler_instance_ref = "handler:local:codex-acp",
  provider_ref = "provider:codex-acp",
  context_inheritance = "ambient-host",
  attraction = 100,
  enabled = true,
  dependencies = ["codex-acp", "principal-codex-account", "host-local-working-context"],
  recovery = "portable-cop-continuation",
} = {}) {
  return normalizeOffer({
    id,
    runtime_id,
    host_ref,
    handler_instance_ref,
    provider_ref,
    capability: "coding.assist.read",
    execution_surface: "acp",
    context_inheritance,
    attraction,
    enabled,
    dependencies,
    recovery,
  });
}

export function openCodeMagistralCapabilityOffer({
  id = "capability:local:opencode-magistral",
  runtime_id = "runtime:local:opencode-magistral",
  host_ref = "host:local",
  handler_instance_ref = "handler:local:opencode-magistral",
  provider_ref = "provider:opencode-magistral",
  attraction = 60,
  enabled = true,
} = {}) {
  return normalizeOffer({
    id,
    runtime_id,
    host_ref,
    handler_instance_ref,
    provider_ref,
    capability: "coding.assist.read",
    execution_surface: "cli",
    context_inheritance: "cop-artifact",
    attraction,
    enabled,
    dependencies: ["opencode", "magistral-gateway", "cop-continuation"],
    recovery: "terminal-continuation-after-timeout",
  });
}

function normalizeOffer(value) {
  if (!value?.id || !value?.runtime_id || !value?.host_ref || !value?.handler_instance_ref) {
    throw new TypeError("offer id, runtime_id, host_ref, and handler_instance_ref are required");
  }
  const capabilities = [...new Set(value.capabilities || [value.capability].filter(Boolean))];
  if (capabilities.length === 0) throw new TypeError("offer capability is required");
  const contextInheritance = value.context_inheritance || "none";
  if (!new Set(["none", "ambient-host", "cop-artifact"]).has(contextInheritance)) {
    throw new TypeError("context_inheritance must be none, ambient-host, or cop-artifact");
  }
  return {
    id: value.id,
    runtime_id: value.runtime_id,
    host_ref: value.host_ref,
    handler_instance_ref: value.handler_instance_ref,
    provider_ref: value.provider_ref || value.runtime_id,
    capabilities,
    execution_surface: value.execution_surface || "unknown",
    ...executionProfile(value),
    context_inheritance: contextInheritance,
    attraction: Number.isFinite(Number(value.attraction)) ? Number(value.attraction) : 0,
    enabled: value.enabled !== false,
    dependencies: [...new Set(value.dependencies || [])],
    recovery: value.recovery || "unknown",
  };
}

function publicOffer(offer) {
  return { ...offer, capabilities: [...offer.capabilities], dependencies: [...offer.dependencies] };
}
