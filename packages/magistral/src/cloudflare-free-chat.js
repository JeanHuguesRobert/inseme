/**
 * Cloudflare Workers Free native chat/function calling transport.
 * Execute only inside an independently admitted host operation. The host
 * owns work identity, disclosure, reservation, receipt and settlement.
 * No generic API key export, model selection, fallback, or retries.
 */
import { createCapabilityCatalog } from "./capabilities.js";

export const CF_FREE_CHAT_MODEL = "@cf/zai-org/glm-4.7-flash";
// Provider capacity and prices (Cloudflare Workers AI model/pricing docs,
// observed 2026-12-21). This is a conservative accounting envelope, NOT a
// generation limit: assume a full context window for input AND for output.
// A request without an explicit cap is passed through unchanged.
export const CF_FREE_CHAT_CONTEXT_TOKENS = 131072;
export const CF_FREE_CHAT_NEURONS_PER_M_INPUT = 5500;
export const CF_FREE_CHAT_NEURONS_PER_M_OUTPUT = 36400;
export const CF_FREE_CHAT_UNCAPPED_RESERVE_NEURONS = Math.ceil(
  (CF_FREE_CHAT_CONTEXT_TOKENS *
    (CF_FREE_CHAT_NEURONS_PER_M_INPUT + CF_FREE_CHAT_NEURONS_PER_M_OUTPUT)) /
    1e6
);
const API = "https://api.cloudflare.com/client/v4";
const obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const keys = (x, allowed) => obj(x) && Object.keys(x).every((k) => allowed.includes(k));
const text = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const fail = (outcome, code, extra = {}) => ({ ok: false, outcome, code, ...extra });
const usageOf = (u) =>
  Object.fromEntries(
    Object.entries(u ?? {}).filter(
      ([k, v]) =>
        ["prompt_tokens", "completion_tokens", "total_tokens", "neurons"].includes(k) &&
        typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 0
    )
  );

// A complete tool-call batch must be followed by exactly one result per
// call, in any order, before another conversational turn or inference.
function validHistory(messages, names) {
  const seen = new Set(),
    pending = new Set();
  for (const m of messages) {
    if (!obj(m)) return false;
    if (m.role === "tool") {
      if (
        !keys(m, ["role", "tool_call_id", "content"]) ||
        !pending.has(m.tool_call_id) ||
        !text(m.content, 12000)
      )
        return false;
      pending.delete(m.tool_call_id);
      continue;
    }
    if (pending.size) return false;
    if (m.role === "assistant" && m.tool_calls !== undefined) {
      if (
        !keys(m, ["role", "content", "tool_calls"]) ||
        !(m.content === null || m.content === undefined || text(m.content, 12000)) ||
        !Array.isArray(m.tool_calls) ||
        !m.tool_calls.length ||
        m.tool_calls.length > 8
      )
        return false;
      for (const call of m.tool_calls) {
        if (
          !keys(call, ["id", "type", "function"]) ||
          call.type !== "function" ||
          !text(call.id, 200) ||
          seen.has(call.id) ||
          !keys(call.function, ["name", "arguments"]) ||
          !names.has(call.function.name) ||
          !text(call.function.arguments, 12000)
        )
          return false;
        try {
          if (!obj(JSON.parse(call.function.arguments))) return false;
        } catch {
          return false;
        }
        seen.add(call.id);
        pending.add(call.id);
      }
    } else if (
      !keys(m, ["role", "content"]) ||
      !["system", "user", "assistant"].includes(m.role) ||
      !text(m.content, 12000)
    )
      return false;
  }
  return pending.size === 0;
}

/** Only the bounded, non-streaming native tool-choice contract needed by
 * a mediator. All input originates from an approved host projection. */
export function isCloudflareFreeChatRequest(request) {
  if (
    !keys(request, ["messages", "tools", "tool_choice", "max_tokens"]) ||
    request.tool_choice !== "auto" ||
    (Object.hasOwn(request, "max_tokens") &&
      (!Number.isSafeInteger(request.max_tokens) || request.max_tokens < 1)) ||
    !Array.isArray(request.messages) ||
    request.messages.length < 1 ||
    request.messages.length > 12 ||
    !Array.isArray(request.tools) ||
    request.tools.length < 1 ||
    request.tools.length > 8 ||
    !request.tools.every(
      (t) =>
        keys(t, ["type", "function"]) &&
        t.type === "function" &&
        keys(t.function, ["name", "description", "parameters"]) &&
        /^[a-zA-Z0-9_-]{1,64}$/.test(t.function.name || "") &&
        text(t.function.description, 4000) &&
        obj(t.function.parameters)
    ) ||
    new Set(request.tools.map((t) => t.function.name)).size !== request.tools.length
  )
    return false;
  if (!validHistory(request.messages, new Set(request.tools.map((t) => t.function.name))))
    return false;
  try {
    return JSON.stringify(request).length <= 24000;
  } catch {
    return false;
  }
}

// Only the trusted host supplies a work deadline. Do not start a second
// timeout at each transport stage or infer a deadline from the model request.
export async function runCloudflareFreeChat({ vault, request, fetchImpl = fetch, signal } = {}) {
  if (!isCloudflareFreeChatRequest(request)) return fail("refused", "invalid_chat_request");
  if (typeof vault?.withSecret !== "function" || typeof fetchImpl !== "function")
    return fail("refused", "provider_unconfigured");
  if (signal !== undefined && !(signal instanceof AbortSignal))
    return fail("refused", "invalid_work_deadline");
  if (signal?.aborted) return fail("refused", "work_deadline_expired");
  let attempted = false;
  try {
    return await vault.withSecret("jhn-vault:cloudflare_api_key", async (secret) => {
      if (!text(secret, 4096)) return fail("refused", "credential_unavailable");
      return vault.withSecret("jhn-vault:cloudflare_account_id", async (account) => {
        if (typeof account !== "string" || !/^[a-f0-9]{32}$/i.test(account))
          return fail("refused", "account_unconfigured");
        const base = API + "/accounts/" + account;
        const headers = { Authorization: "Bearer " + secret, Accept: "application/json" };
        const get = async (path) => {
          signal?.throwIfAborted();
          const res = await fetchImpl(base + path, {
            method: "GET",
            headers,
            redirect: "error",
            signal,
          });
          if (!res.ok) return { ok: false };
          const b = await res.json().catch(() => null);
          return { ok: b?.success === true, result: b?.result };
        };
        // Same live entitlement criterion as the existing Free embedding
        // recipe: no successful complete account-level evidence, no POST.
        const [token, subs, settings] = await Promise.all([
          get("/tokens/verify"),
          get("/subscriptions"),
          get("/workers/account-settings"),
        ]);
        if (
          !token.ok ||
          token.result?.status !== "active" ||
          !subs.ok ||
          !Array.isArray(subs.result) ||
          subs.result.length !== 0 ||
          !settings.ok ||
          !settings.result
        )
          return fail("refused", "free_plan_unverified");
        signal?.throwIfAborted();
        attempted = true;
        const res = await fetchImpl(base + "/ai/v1/chat/completions", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          redirect: "error",
          signal,
          body: JSON.stringify({
            ...request,
            model: CF_FREE_CHAT_MODEL,
            temperature: 0,
            stream: false,
          }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          const codes = Array.isArray(body?.errors) ? body.errors.map((e) => e?.code) : [];
          const retry = res.headers?.get("Retry-After");
          const outcome =
            res.status === 429
              ? codes.includes(3036)
                ? "daily_quota_exhausted"
                : codes.includes(3040)
                  ? "capacity_unavailable"
                  : "rate_limited"
              : res.status >= 500
                ? "uncertain"
                : "refused";
          return fail(outcome, "provider_http_" + res.status, {
            ...(/^\d{1,6}$/.test(retry || "")
              ? { retry_after_seconds: Math.min(86400, Number(retry)) }
              : {}),
          });
        }
        const data = body?.choices ? body : body?.result;
        const usage = usageOf(data?.usage);
        // Do not invent usage, even when inference has returned successfully.
        if (!Number.isFinite(usage.neurons) || !Number.isFinite(usage.total_tokens))
          return fail("uncertain", "usage_unconfirmed", { usage });
        const c = data?.choices?.[0],
          m = c?.message;
        if (
          data?.choices?.length !== 1 ||
          !obj(m) ||
          !["stop", "tool_calls", "length"].includes(c.finish_reason)
        )
          return fail("invalid_provider_result", "invalid_choice", { usage });
        const choice = { finish_reason: c.finish_reason, message: { role: "assistant" } };
        if (typeof m.content === "string") choice.message.content = m.content;
        else if (m.content === null) choice.message.content = null;
        if (m.tool_calls !== undefined) {
          if (
            !Array.isArray(m.tool_calls) ||
            m.tool_calls.length > 8 ||
            !m.tool_calls.every(
              (t) =>
                t?.type === "function" &&
                text(t.id, 200) &&
                text(t.function?.name, 64) &&
                typeof t.function?.arguments === "string" &&
                t.function.arguments.trim().length > 0
            )
          )
            return fail("invalid_provider_result", "invalid_tool_calls", { usage });
          choice.message.tool_calls = m.tool_calls.map((t) => ({
            id: t.id,
            type: "function",
            function: { name: t.function.name, arguments: t.function.arguments },
          }));
        }
        // Provider result is untrusted data. Do not return arbitrary provider
        // fields, credentials, account identifiers or hidden reasoning.
        const projected = JSON.stringify(choice);
        if (projected.includes(secret) || projected.includes(account))
          return fail("invalid_provider_result", "unsafe_provider_result", { usage });
        return {
          ok: true,
          provider: "cloudflare_workers_free",
          model: CF_FREE_CHAT_MODEL,
          free_plan_verified: true,
          choice,
          usage,
        };
      });
    });
  } catch (error) {
    if (error?.code === "COP_NATIVE_POOL_EXHAUSTED")
      return fail("daily_quota_exhausted", "native_pool_exhausted");
    if (error?.code === "COP_NATIVE_POOL_REFUSED") return fail("refused", "native_pool_refused");
    if (!attempted && signal?.aborted) return fail("refused", "work_deadline_expired");
    return attempted
      ? fail("uncertain", "provider_outcome_unknown")
      : fail("provider_unavailable", "provider_preflight_unavailable");
  }
}

export const CF_FREE_CHAT_TIER = "cloudflare-free";
export const CF_FREE_CHAT_NODE = Object.freeze({
  id: "cloudflare-free-glm",
  model: CF_FREE_CHAT_MODEL,
  tier: CF_FREE_CHAT_TIER,
  adapter: "cloudflare_free_chat",
  url: "https://api.cloudflare.com",
  no_fallback_on_error: true,
});
const nodeMatches = (node) => Object.entries(CF_FREE_CHAT_NODE).every(([k, v]) => node?.[k] === v);

/** An offer derived from an exact existing router node, not a new route,
 * credential, or provider authorization. */
export function cloudflareFreeJudgmentOffer(node, host_ref = "host:local") {
  if (!nodeMatches(node)) return null;
  return {
    id: `capability:${node.id}:judgment`,
    runtime_id: `runtime:${node.id}`,
    host_ref,
    handler_instance_ref: "handler:magistral:cloudflare-workers-free",
    provider_ref: "provider:cloudflare-workers-free",
    intelligence_ref: `model:${CF_FREE_CHAT_MODEL}`,
    capability: "judgment",
    execution_surface: "http",
    delivery_mode: "automatic",
    result_timing: "synchronous",
    context_inheritance: "none",
    enabled: node.enabled !== false,
    recovery: "portable-cop-continuation",
  };
}

const reply = (body, status) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const knownOutcomes = new Set([
  "daily_quota_exhausted",
  "capacity_unavailable",
  "rate_limited",
  "uncertain",
  "refused",
  "provider_unavailable",
  "invalid_provider_result",
]);

/** Adapter at Magistral's existing invokeNode port. The caller of the
 * supplied operation is the trusted COP host, not an HTTP model client.
 * It must return a durably recorded usage receipt before any successful
 * proposal can escape this boundary. */
export function createCloudflareFreeChatInvoker({ invokeAdmitted, otherwise } = {}) {
  return async function invokeNode(input) {
    if (input.node?.adapter !== "cloudflare_free_chat") {
      if (typeof otherwise === "function") return otherwise(input);
      return reply(fail("provider_unavailable", "provider_not_configured"), 503);
    }
    if (!nodeMatches(input.node) || typeof invokeAdmitted !== "function")
      return reply(fail("refused", "free_route_unconfigured"), 403);
    const { messages, tools, tool_choice, max_tokens } = input.payload || {};
    const request = {
      messages,
      tools,
      tool_choice,
      ...(max_tokens === undefined ? {} : { max_tokens }),
    };
    if (!isCloudflareFreeChatRequest(request) || input.payload?.stream === true)
      return reply(fail("refused", "invalid_chat_request"), 400);
    let result;
    try {
      result = await invokeAdmitted(request);
    } catch {
      return reply(fail("uncertain", "admitted_outcome_unknown"), 502);
    }
    if (result?.ok !== true) {
      const outcome = knownOutcomes.has(result?.outcome) ? result.outcome : "provider_unavailable";
      // Only a trusted admitted operation can classify a refusal as
      // request-local. Never derive it from a provider response or caller body.
      const admissionFailure =
        result?.failure_scope === "admission" &&
        ["refused", "daily_quota_exhausted", "uncertain"].includes(outcome) &&
        /^[a-z][a-z0-9_]{0,95}$/.test(result?.code || "");
      const response = reply(
        {
          ok: false,
          outcome,
          ...(admissionFailure ? { failure_scope: "admission", code: result.code } : {}),
          ...(Number.isSafeInteger(result?.retry_after_seconds) && result.retry_after_seconds >= 0
            ? { retry_after_seconds: Math.min(86400, result.retry_after_seconds) }
            : {}),
        },
        ["daily_quota_exhausted", "capacity_unavailable", "rate_limited"].includes(outcome)
          ? 429
          : outcome === "uncertain"
            ? 502
            : outcome === "refused"
              ? 403
              : 503
      );
      if (admissionFailure) response.headers.set("X-COP-Failure-Scope", "admission");
      return response;
    }
    // This is an attestation from a trusted injected host operation, never a
    // field accepted from the external model or the Cloudflare response.
    if (
      result.provider !== "cloudflare_workers_free" ||
      result.model !== CF_FREE_CHAT_MODEL ||
      result.free_plan_verified !== true ||
      !text(result.receipt_ref, 300) ||
      !Number.isFinite(result.usage?.neurons) ||
      result.usage.neurons < 0 ||
      !obj(result.choice)
    )
      return reply(fail("uncertain", "admitted_receipt_unconfirmed"), 502);
    return reply(
      {
        model: CF_FREE_CHAT_MODEL,
        choices: [result.choice],
        usage: usageOf(result.usage),
        _cloudflare_receipt_ref: result.receipt_ref,
      },
      200
    );
  };
}

/** Host-side Judgment port. No general fallback, even when the node is
 * missing, disabled or misconfigured. Reuse the existing router and its
 * registry; do not introduce a second selection or quota mechanism. */
export function createCloudflareFreeJudgmentPort(router) {
  if (typeof router?.route !== "function" || typeof router?.getMap !== "function")
    throw TypeError("magistral_router_required");
  return async (request, invocationContext) => {
    if (!isCloudflareFreeChatRequest(request)) return fail("refused", "invalid_chat_request");
    const nodes = router.getMap().filter((n) => n.tier === CF_FREE_CHAT_TIER);
    const offer = nodes.length === 1 ? cloudflareFreeJudgmentOffer(nodes[0]) : null;
    const catalog = createCapabilityCatalog({ offers: offer ? [offer] : [] });
    const [selected] = catalog.resolve({
      capability: "judgment",
      provider_ref: "provider:cloudflare-workers-free",
      execution_surface: "http",
      delivery_mode: "automatic",
      result_timing: "synchronous",
    });
    if (!selected) return fail("provider_unavailable", "free_route_unconfigured");
    let response;
    try {
      response = await router.route(
        { ...request, model: CF_FREE_CHAT_MODEL, stream: false },
        CF_FREE_CHAT_TIER,
        {
          strictTier: true,
          ...(invocationContext === undefined ? {} : { invocationContext }),
          receiptAccounting: ({ node, data }) =>
            nodeMatches(node) && data?.model === CF_FREE_CHAT_MODEL
              ? data._cloudflare_receipt_ref
              : null,
        }
      );
    } catch {
      return fail("provider_unavailable", "free_route_unavailable");
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const outcome = knownOutcomes.has(body?.outcome)
        ? body.outcome
        : response.status >= 500
          ? "uncertain"
          : "refused";
      const admissionFailure =
        response.headers.get("X-COP-Failure-Scope") === "admission" &&
        body?.failure_scope === "admission" &&
        /^[a-z][a-z0-9_]{0,95}$/.test(body?.code || "");
      return fail(
        outcome,
        admissionFailure ? body.code : "magistral_http_" + response.status,
        Number.isSafeInteger(body?.retry_after_seconds) && body.retry_after_seconds >= 0
          ? { retry_after_seconds: Math.min(86400, body.retry_after_seconds) }
          : {}
      );
    }
    if (
      body?.model !== CF_FREE_CHAT_MODEL ||
      body.choices?.length !== 1 ||
      !Number.isFinite(body.usage?.neurons) ||
      body.usage.neurons < 0 ||
      !text(body._cloudflare_receipt_ref, 300) ||
      response.headers.get("X-COP-Accounting-Receipt") !== body._cloudflare_receipt_ref
    )
      return fail("uncertain", "admitted_receipt_unconfirmed");
    return {
      ok: true,
      choice: body.choices[0],
      usage: usageOf(body.usage),
      receipt_ref: body._cloudflare_receipt_ref,
    };
  };
}
