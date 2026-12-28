// The generic HTTP router is not a COP admission. A native Cloudflare
// Judgment must use the existing governed port with an independently
// admitted host operation, never the default fetch/ACP fallback.
import {
  CF_FREE_CHAT_MODEL,
  CF_FREE_CHAT_NODE,
  CF_FREE_CHAT_TIER,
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

// Keep the actual resident service on the existing router instance. The
// native port is intentionally not exposed until the trusted service
// composition supplies its independently verified admission.
export function guardReferenceChatInvocation(otherwise) {
  if (typeof otherwise !== "function") throw TypeError("reference_chat_invoker_required");
  return async (input) =>
    isCloudflareChatNode(input?.node) ? unavailableNativeChat() : otherwise(input);
}

export async function routeReferenceChat(router, payload, tier) {
  if (requestsCloudflareChat(payload, router.getMap())) return unavailableNativeChat();
  return router.route(payload, tier);
}
