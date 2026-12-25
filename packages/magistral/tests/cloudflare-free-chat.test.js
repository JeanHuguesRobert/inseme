import test from "node:test";
import assert from "node:assert/strict";
import {
  runCloudflareFreeChat,
  CF_FREE_CHAT_MODEL,
  CF_FREE_CHAT_NODE,
  cloudflareFreeJudgmentOffer,
} from "../src/cloudflare-free-chat.js";
const token = "fixture-token-not-for-disclosure",
  account = "0123456789abcdef0123456789abcdef";
const request = {
  messages: [{ role: "user", content: "Select a public read." }],
  tools: [
    {
      type: "function",
      function: {
        name: "read",
        description: "Read a public source",
        parameters: { type: "object" },
      },
    },
  ],
  tool_choice: "auto",
  max_tokens: 512,
};
const answer = {
  choices: [
    {
      finish_reason: "tool_calls",
      message: {
        content: null,
        tool_calls: [
          {
            id: "call1",
            type: "function",
            function: { name: "read", arguments: "{}" },
          },
        ],
      },
    },
  ],
  usage: { total_tokens: 44, prompt_tokens: 32, completion_tokens: 12, neurons: 0.25 },
};
function fixture({
  subs = [],
  status = 200,
  data = answer,
  failBefore = false,
  failAfter = false,
  onFetch = () => {},
} = {}) {
  const calls = [];
  const payloads = [];
  const vault = {
    async withSecret(ref, fn) {
      return fn(ref.endsWith("api_key") ? token : account);
    },
  };
  const fetchImpl = async (url, options) => {
    assert.ok(url.startsWith("https://api.cloudflare.com/client/v4/accounts/" + account + "/"));
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer " + token);
    calls.push(options.method);
    await onFetch(options);
    if (options.method === "GET") {
      if (failBefore) throw Error(token);
      const result = url.endsWith("/tokens/verify")
        ? { status: "active" }
        : url.endsWith("/subscriptions")
          ? subs
          : { configured: true };
      return new Response(JSON.stringify({ success: true, result }));
    }
    payloads.push(JSON.parse(options.body));
    assert.equal(JSON.parse(options.body).model, CF_FREE_CHAT_MODEL);
    assert.equal(JSON.parse(options.body).stream, false);
    if (failAfter) throw Error(token);
    return new Response(JSON.stringify(data), { status, headers: { "Retry-After": "120" } });
  };
  return {
    calls,
    payloads,
    run: (input = request, signal) =>
      runCloudflareFreeChat({ vault, request: input, fetchImpl, signal }),
  };
}
test("live-plan preflight precedes the single native tool-call POST; usage is preserved", async () => {
  const f = fixture(),
    r = await f.run();
  assert.equal(r.ok, true);
  assert.deepEqual(r.choice.message.tool_calls, answer.choices[0].message.tool_calls);
  assert.deepEqual(r.usage, answer.usage);
  assert.deepEqual(f.calls, ["GET", "GET", "GET", "POST"]);
  assert.equal(JSON.stringify(r).includes(token), false);
  assert.equal(JSON.stringify(r).includes(account), false);
});
test("invalid input, paid plan and unavailable preflight cannot dispatch inference", async () => {
  let f = fixture();
  assert.equal((await f.run({ ...request, model: "paid" })).code, "invalid_chat_request");
  assert.equal(f.calls.length, 0);
  f = fixture({ subs: [{ id: "paid" }] });
  assert.equal((await f.run()).code, "free_plan_unverified");
  assert.equal(f.calls.includes("POST"), false);
  f = fixture({ failBefore: true });
  assert.equal((await f.run()).outcome, "provider_unavailable");
  assert.equal(f.calls.includes("POST"), false);
});
test("quota, capacity and uncertain execution are distinct, never retried", async () => {
  for (const [code, outcome] of [
    [3036, "daily_quota_exhausted"],
    [3040, "capacity_unavailable"],
    [1, "rate_limited"],
  ]) {
    const f = fixture({ status: 429, data: { errors: [{ code, message: token }] } });
    const r = await f.run();
    assert.equal(r.outcome, outcome);
    assert.equal(r.retry_after_seconds, 120);
    assert.equal(f.calls.filter((x) => x === "POST").length, 1);
    assert.ok(!JSON.stringify(r).includes(token));
  }
  const f = fixture({ failAfter: true });
  assert.equal((await f.run()).outcome, "uncertain");
  assert.equal(f.calls.filter((x) => x === "POST").length, 1);
});
test("missing usage and echoed credentials cannot produce success", async () => {
  const f = fixture({ data: { ...answer, usage: { total_tokens: 2 } } });
  assert.equal((await f.run()).code, "usage_unconfirmed");
  const unsafe = fixture({
    data: { ...answer, choices: [{ finish_reason: "stop", message: { content: token } }] },
  });
  const r = await unsafe.run();
  assert.equal(r.code, "unsafe_provider_result");
  assert.ok(!JSON.stringify(r).includes(token));
});

test("real Magistral router retains native choice and usage, and never invokes paid fallback", async () => {
  const { createRouter } = await import("../src/router.js");
  const { CF_FREE_CHAT_NODE, createCloudflareFreeChatInvoker, createCloudflareFreeJudgmentPort } =
    await import("../src/cloudflare-free-chat.js");
  const paid = { id: "paid", model: "paid-model", tier: "fallback", url: "https://paid.invalid" };
  for (const variant of ["success", "quota", "missing", "unconfirmed"]) {
    let paidCalls = 0,
      admittedCalls = 0;
    const f = fixture(
      variant === "quota" ? { status: 429, data: { errors: [{ code: 3036 }] } } : {}
    );
    const map = variant === "missing" ? [paid] : [{ ...CF_FREE_CHAT_NODE }, paid];
    const router = createRouter({
      map,
      log: () => {},
      invokeNode: createCloudflareFreeChatInvoker({
        otherwise: async () => {
          paidCalls++;
          throw Error("paid route must not be used");
        },
        invokeAdmitted: async (input) => {
          admittedCalls++;
          const result = await f.run(input);
          // Isolated fixture receipt, NOT a production COP admission.
          return {
            ...result,
            ...(variant === "unconfirmed"
              ? {}
              : { receipt_ref: "cop:event:fixture-observed-usage" }),
          };
        },
      }),
    });
    const port = createCloudflareFreeJudgmentPort(router);
    const r = await port(request);
    if (variant === "success") {
      assert.equal(r.ok, true);
      assert.equal(r.receipt_ref, "cop:event:fixture-observed-usage");
      assert.equal(r.usage.neurons, 0.25);
      assert.deepEqual(r.choice.message.tool_calls, answer.choices[0].message.tool_calls);
    } else {
      assert.equal(r.ok, false);
      assert.equal(
        r.outcome,
        variant === "quota"
          ? "daily_quota_exhausted"
          : variant === "missing"
            ? "provider_unavailable"
            : "uncertain"
      );
    }
    assert.equal(paidCalls, 0);
    assert.equal(admittedCalls, variant === "missing" ? 0 : 1);
    if (variant === "quota") {
      assert.equal((await port(request)).ok, false);
      assert.equal(admittedCalls, 1);
      assert.equal(paidCalls, 0);
    }
  }
});

test("native tool history preserves parallel calls and correlated results", async () => {
  const calls = [
    { id: "a", type: "function", function: { name: "read", arguments: "{}" } },
    { id: "b", type: "function", function: { name: "read", arguments: "{}" } },
  ];
  const assistant = { role: "assistant", content: null, tool_calls: calls };
  const a = { role: "tool", tool_call_id: "a", content: "public result A" };
  const b = { role: "tool", tool_call_id: "b", content: "public result B" };
  const history = [...request.messages, assistant, b, a];
  const f = fixture({
    data: { ...answer, choices: [{ finish_reason: "stop", message: { content: "A and B" } }] },
  });
  assert.equal((await f.run({ ...request, messages: history })).ok, true);
  for (const messages of [
    [...request.messages, a],
    [...request.messages, assistant, a],
    [...request.messages, assistant, a, a],
    [...request.messages, assistant, a, { ...b, tool_call_id: "unknown" }],
    [...request.messages, assistant, { role: "user", content: "interrupt" }, a, b],
    [...history, assistant, a, b],
    [
      ...request.messages,
      {
        ...assistant,
        tool_calls: [{ ...calls[0], function: { name: "unknown", arguments: "{}" } }],
      },
      a,
    ],
    [
      ...request.messages,
      {
        ...assistant,
        tool_calls: [{ ...calls[0], function: { name: "read", arguments: "not JSON" } }],
      },
      a,
    ],
  ]) {
    const rejected = fixture();
    assert.equal((await rejected.run({ ...request, messages })).code, "invalid_chat_request");
    assert.equal(rejected.calls.length, 0);
  }
});

test("uncapped generation is passed through without an infrastructure token ceiling", async () => {
  const { max_tokens, ...uncapped } = request;
  const f = fixture();
  assert.equal((await f.run(uncapped)).ok, true);
  assert.equal(Object.hasOwn(f.payloads[0], "max_tokens"), false);
  assert.equal(Object.hasOwn(f.payloads[0], "max_completion_tokens"), false);
  const explicit = fixture();
  assert.equal((await explicit.run({ ...uncapped, max_tokens: 8192 })).ok, true);
  assert.equal(explicit.payloads[0].max_tokens, 8192);
  for (const invalid of [0, -1, 1.5, "512", null]) {
    const rejected = fixture();
    assert.equal((await rejected.run({ ...uncapped, max_tokens: invalid })).ok, false);
    assert.equal(rejected.calls.length, 0);
  }
});

test("uncapped request survives the actual Magistral route and large output is not rejected by size", async () => {
  const { createRouter } = await import("../src/router.js");
  const {
    CF_FREE_CHAT_NODE,
    createCloudflareFreeChatInvoker,
    createCloudflareFreeJudgmentPort,
    CF_FREE_CHAT_UNCAPPED_RESERVE_NEURONS,
  } = await import("../src/cloudflare-free-chat.js");
  assert.equal(CF_FREE_CHAT_UNCAPPED_RESERVE_NEURONS, 5492);
  const { max_tokens, ...uncapped } = request;
  const args = JSON.stringify({ content: "x".repeat(50000) });
  const choice = {
    finish_reason: "tool_calls",
    message: {
      content: null,
      tool_calls: [{ id: "large", type: "function", function: { name: "read", arguments: args } }],
    },
  };
  const f = fixture({ data: { ...answer, choices: [choice] } });
  const router = createRouter({
    map: [{ ...CF_FREE_CHAT_NODE }],
    log: () => {},
    invokeNode: createCloudflareFreeChatInvoker({
      invokeAdmitted: async (input) => {
        assert.deepEqual(input, uncapped);
        return { ...(await f.run(input)), receipt_ref: "cop:event:fixture" };
      },
    }),
  });
  const result = await createCloudflareFreeJudgmentPort(router)(uncapped);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(Object.hasOwn(f.payloads[0], "max_tokens"), false);
  assert.equal(result.choice.message.tool_calls[0].function.arguments, args);
});

test("Cloudflare uses the exact admitted work signal for every GET and POST, never a local timeout", async () => {
  const controller = new AbortController();
  const f = fixture({ onFetch: (options) => assert.equal(options.signal, controller.signal) });
  assert.equal((await f.run(request, controller.signal)).ok, true);
  assert.deepEqual(f.calls, ["GET", "GET", "GET", "POST"]);
  const noDeadline = fixture({ onFetch: (options) => assert.equal(options.signal, undefined) });
  assert.equal((await noDeadline.run()).ok, true);
});

test("expired work never dispatches, including expiration between preflight and POST", async () => {
  const expired = new AbortController();
  expired.abort();
  const f = fixture();
  assert.equal((await f.run(request, expired.signal)).code, "work_deadline_expired");
  assert.equal(f.calls.length, 0);
  assert.equal((await f.run(request, {})).code, "invalid_work_deadline");
  const during = new AbortController();
  const before = fixture({
    onFetch: (options) => {
      if (options.method === "GET") during.abort();
    },
  });
  assert.equal((await before.run(request, during.signal)).code, "work_deadline_expired");
  assert.equal(before.calls.includes("POST"), false);
});

test("deadline during inference leaves an unknown outcome and never repeats the POST", async () => {
  const c = new AbortController();
  const f = fixture({
    onFetch: (options) => {
      if (options.method === "POST") {
        c.abort();
        options.signal.throwIfAborted();
      }
    },
  });
  const r = await f.run(request, c.signal);
  assert.equal(r.outcome, "uncertain");
  assert.equal(r.code, "provider_outcome_unknown");
  assert.equal(f.calls.filter((x) => x === "POST").length, 1);
});

test("native Judgment offer derives from exact router node and does not imply authority", () => {
  const offer = cloudflareFreeJudgmentOffer(CF_FREE_CHAT_NODE);
  assert.equal(offer.delivery_mode, "automatic");
  assert.equal(offer.result_timing, "synchronous");
  assert.equal(offer.capability, "judgment");
  assert.equal(offer.mandate_ref, undefined);
  assert.equal(cloudflareFreeJudgmentOffer({ ...CF_FREE_CHAT_NODE, model: "other" }), null);
  assert.equal(
    cloudflareFreeJudgmentOffer({ ...CF_FREE_CHAT_NODE, enabled: false }).enabled,
    false
  );
});
