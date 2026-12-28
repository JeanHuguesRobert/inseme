import test from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/router.js";
import { CF_FREE_CHAT_NODE, CF_FREE_CHAT_MODEL } from "../src/cloudflare-free-chat.js";
import {
  guardReferenceChatInvocation,
  routeReferenceChat,
} from "../pilots/reference-js/src/native-chat-boundary.js";

const paid = { id: "paid", tier: "fast", model: "paid-model", url: "https://example.invalid" };
const raw = {
  id: "raw-cloudflare",
  tier: "legacy-cf",
  model: "other",
  url: "https://api.cloudflare.com/client/v4/accounts/fixture/ai/v1/chat/completions",
};
const payload = (model) => ({ model, messages: [{ role: "user", content: "public fixture" }] });
test("resident explicit Cloudflare Judgment never falls through to a paid model or a direct HTTP provider", async () => {
  let calls = 0;
  for (const map of [[paid], [paid, { ...CF_FREE_CHAT_NODE }], [paid, raw]]) {
    const router = createRouter({
      map,
      log: () => {},
      invokeNode: guardReferenceChatInvocation(async () => {
        calls++;
        throw Error("unexpected provider");
      }),
    });
    for (const name of ["cloudflare-free", CF_FREE_CHAT_MODEL, CF_FREE_CHAT_NODE.id]) {
      const r = await routeReferenceChat(router, payload(name), name);
      assert.equal(r.status, 503);
      assert.equal((await r.json()).code, "cloudflare_governed_service_route_not_bound");
    }
    if (map.includes(raw)) {
      for (const name of [raw.id, raw.tier, raw.model])
        assert.equal((await routeReferenceChat(router, payload(name), name)).status, 503);
    }
  }
  assert.equal(calls, 0);
});
test("generic map dispatch cannot call an unbound Cloudflare node, including an alias or fallback", async () => {
  const called = [];
  const invoke = guardReferenceChatInvocation(async (input) => {
    called.push(input.node.id);
    return Response.json({ choices: [{ message: { content: "ordinary fixture" } }] });
  });
  for (const node of [
    { ...CF_FREE_CHAT_NODE },
    raw,
    { ...raw, url: "https://example.invalid", model: CF_FREE_CHAT_MODEL },
  ]) {
    const r = await invoke({ node, payload: payload("fast"), headers: {} });
    assert.equal(r.status, 503);
  }
  const router = createRouter({ map: [paid], log: () => {}, invokeNode: invoke });
  const r = await routeReferenceChat(router, payload("fast"), "fast");
  assert.equal(r.status, 200);
  assert.deepEqual(called, ["paid"]);
});

const request = {
  model: "cloudflare-free",
  stream: false,
  messages: [{ role: "user", content: "A public fixture" }],
  tools: [
    {
      type: "function",
      function: { name: "answer", description: "Return an answer", parameters: { type: "object" } },
    },
  ],
  tool_choice: "auto",
  max_tokens: 512,
};

test("resident native route binds exactly one trusted operation per request, isolates callers, and retains COP receipt", async () => {
  const calls = [];
  let ordinary = 0;
  const router = createRouter({
    map: [paid, { ...CF_FREE_CHAT_NODE }],
    log: () => {},
    invokeNode: guardReferenceChatInvocation(async () => {
      ordinary++;
      throw Error("unexpected fallback");
    }),
  });
  const resolveNativeOperation = async ({ request: exact, httpRequest }) => {
    const id = httpRequest?.headers.get("x-fixture-admission");
    if (!["a", "b", "no-receipt"].includes(id)) return null;
    return async (input) => {
      assert.deepEqual(input, exact);
      calls.push({ id, text: input.messages[0].content });
      await new Promise((r) => setTimeout(r, id === "a" ? 30 : 5));
      return {
        ok: true,
        provider: "cloudflare_workers_free",
        model: CF_FREE_CHAT_MODEL,
        free_plan_verified: true,
        choice: {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              { id: "fixture", type: "function", function: { name: "answer", arguments: "{}" } },
            ],
          },
        },
        usage: { neurons: 1.5, prompt_tokens: 22, completion_tokens: 10, total_tokens: 32 },
        ...(id === "no-receipt" ? {} : { receipt_ref: "cop:event:fixture-" + id }),
      };
    };
  };
  const submit = (id, text, extra = {}) =>
    routeReferenceChat(
      router,
      { ...request, messages: [{ role: "user", content: text }], ...extra },
      "cloudflare-free",
      {
        resolveNativeOperation,
        httpRequest: new Request("http://fixture.invalid", {
          headers: { "x-fixture-admission": id },
        }),
      }
    );
  assert.equal((await submit("denied", "denied")).status, 403);
  assert.equal(router.registry.get(CF_FREE_CHAT_NODE.id).status, "active");
  const [a, b] = await Promise.all([submit("a", "first"), submit("b", "second")]);
  for (const [response, id] of [
    [a, "a"],
    [b, "b"],
  ]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-COP-Accounting-Receipt"), "cop:event:fixture-" + id);
    const body = await response.json();
    assert.equal(body._cloudflare_receipt_ref, "cop:event:fixture-" + id);
    assert.equal(body.usage.neurons, 1.5);
  }
  assert.deepEqual(
    calls.slice(0, 2).sort((a, b) => a.id.localeCompare(b.id)),
    [
      { id: "a", text: "first" },
      { id: "b", text: "second" },
    ]
  );
  assert.equal((await submit("a", "forged", { receipt_ref: "cop:event:forged" })).status, 400);
  assert.equal((await submit("a", "stream", { stream: true })).status, 400);
  assert.equal((await submit("no-receipt", "missing")).status, 502);
  assert.equal(calls.length, 3);
  assert.equal(ordinary, 0);
  assert.equal(
    router.trafficLog.getEntries().filter((e) => e.accountingStatus === "recorded_externally")
      .length,
    2
  );
});

test("local service quota refusal stays local and preserves the exact admission diagnostic", async () => {
  const router = createRouter({
    map: [paid, { ...CF_FREE_CHAT_NODE }],
    log: () => {},
    invokeNode: guardReferenceChatInvocation(async () => {
      throw Error("unexpected fallback");
    }),
  });
  const submit = (outcome) =>
    routeReferenceChat(router, request, "cloudflare-free", {
      resolveNativeOperation: async () => async () => outcome,
    });
  const quota = await submit({
    ok: false,
    outcome: "daily_quota_exhausted",
    code: "service_daily_ceiling",
    failure_scope: "admission",
  });
  assert.equal(quota.status, 429);
  assert.equal((await quota.json()).code, "service_daily_ceiling");
  assert.equal(router.registry.get(CF_FREE_CHAT_NODE.id).status, "active");
  const actual = await submit({
    ok: false,
    outcome: "daily_quota_exhausted",
    code: "provider_http_429",
  });
  assert.equal(actual.status, 429);
  assert.equal((await actual.json()).code, "magistral_http_429");
  assert.equal(router.registry.get(CF_FREE_CHAT_NODE.id).status, "exhausted");
});
