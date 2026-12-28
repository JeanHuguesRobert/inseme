// The generic HTTP router is not a COP admission. A native Cloudflare
// Judgment must use the existing governed port with an independently
// admitted host operation, never the default fetch/ACP fallback.
import {
  CF_FREE_CHAT_MODEL,
  CF_FREE_CHAT_NODE,
  CF_FREE_CHAT_TIER,
  createCloudflareFreeChatInvoker,
  createCloudflareFreeJudgmentPort,
  isCloudflareFreeChatRequest,
} from "../../../src/cloudflare-free-chat.js";

export function isCloudflareChatNode(node) {
  if (!node) return false;
  if (
    node.adapter === CF_FREE_CHAT_NODE.adapter ||
    node.tier === CF_FREE_CHAT_TIER ||
    node.id === CF_FREE_CHAT_NODE.id ||
    String(node.model || "").startsWith("@cf/")
  )
    return true;
  try {
    return new URL(node.url).hostname.toLowerCase() === "api.cloudflare.com";
  } catch {
    return false;
  }
}

export function requestsCloudflareChat(payload, map = []) {
  const model = String(payload?.model || "");
  return (
    model === CF_FREE_CHAT_MODEL ||
    model === CF_FREE_CHAT_TIER ||
    model === CF_FREE_CHAT_NODE.id ||
    model.startsWith("@cf/") ||
    map.some(
      (node) =>
        isCloudflareChatNode(node) &&
        (node.model === model || node.tier === model || node.id === model)
    )
  );
}

export function unavailableNativeChat() {
  return Response.json(
    { ok: false, outcome: "refused", code: "cloudflare_governed_service_route_not_bound" },
    { status: 503 }
  );
}

// A closure carried only in the trusted router invocation context. Neither
// the incoming JSON nor the map can manufacture this local association.
// The admitted operation still owns canonical durable COP replay protection.
const nativeBinding = Symbol("native-judgment-binding");

export function guardReferenceChatInvocation(otherwise) {
  if (typeof otherwise !== "function") throw TypeError("reference_chat_invoker_required");
  return async (input) => {
    if (!isCloudflareChatNode(input?.node)) return otherwise(input);
    const binding = input.invocationContext;
    if (binding?.[nativeBinding] !== true) return unavailableNativeChat();
    return createCloudflareFreeChatInvoker({ invokeAdmitted: binding.invoke })(input);
  };
}

const fail = (status, code, outcome = "refused") =>
  Response.json({ ok: false, outcome, code }, { status });

export async function routeReferenceChat(
  router,
  payload,
  tier,
  { resolveNativeOperation, httpRequest } = {}
) {
  if (!requestsCloudflareChat(payload, router.getMap())) return router.route(payload, tier);
  if (typeof resolveNativeOperation !== "function") return unavailableNativeChat();
  // Only the canonical native tier/model/id is a supported contract.
  // Never reinterpret a legacy/raw Cloudflare alias as a granted effect.
  if (![CF_FREE_CHAT_TIER, CF_FREE_CHAT_MODEL, CF_FREE_CHAT_NODE.id].includes(payload?.model))
    return fail(400, "native_model_not_supported");
  const allowed = new Set([
    "model",
    "stream",
    "messages",
    "tools",
    "tool_choice",
    "max_tokens",
    "_client_request_id",
  ]);
  if (payload.stream === true || Object.keys(payload).some((k) => !allowed.has(k)))
    return fail(400, "invalid_native_chat_request");
  const request = {
    messages: payload.messages,
    tools: payload.tools,
    tool_choice: payload.tool_choice,
    ...(payload.max_tokens === undefined ? {} : { max_tokens: payload.max_tokens }),
  };
  if (!isCloudflareFreeChatRequest(request)) return fail(400, "invalid_native_chat_request");
  // Binding is local to this invocation; never accept a function, mandate,
  // receipt or authority claim embedded in a client body. Resolution of a
  // request-bound operation is the responsibility of trusted composition.
  let admitted;
  const exact = JSON.stringify(request);
  let used = false;
  const binding = Object.freeze({
    [nativeBinding]: true,
    async invoke(input) {
      if (used || JSON.stringify(input) !== exact)
        return { ok: false, outcome: "refused", code: "native_dispatch_mismatch" };
      used = true;
      try {
        admitted = await resolveNativeOperation({ request: structuredClone(request), httpRequest });
        if (typeof admitted !== "function")
          return { ok: false, outcome: "refused", code: "native_admission_unavailable" };
        return await admitted(input);
      } catch {
        return { ok: false, outcome: "uncertain", code: "native_admitted_outcome_unknown" };
      }
    },
  });
  // Reuse the one existing resident router and its strict native port.
  const result = await createCloudflareFreeJudgmentPort(router)(request, binding);
  if (!result.ok) {
    const status = ["daily_quota_exhausted", "rate_limited", "capacity_unavailable"].includes(
      result.outcome
    )
      ? 429
      : result.outcome === "refused"
        ? 403
        : result.outcome === "uncertain"
          ? 502
          : 503;
    const r = fail(status, result.code, result.outcome);
    if (Number.isSafeInteger(result.retry_after_seconds))
      r.headers.set("Retry-After", String(result.retry_after_seconds));
    return r;
  }
  return Response.json(
    {
      model: CF_FREE_CHAT_MODEL,
      choices: [result.choice],
      usage: result.usage,
      _cloudflare_receipt_ref: result.receipt_ref,
    },
    { headers: { "X-COP-Accounting-Receipt": result.receipt_ref } }
  );
}
