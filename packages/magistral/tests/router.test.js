import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  buildRoutingSequence,
  createMetricsSnapshot,
  createRouter,
  NodeRegistry,
} from "../src/router.js";

async function withMockServer(handler, run) {
  const server = http.createServer(handler);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("routes to the next node when a provider is exhausted", async () => {
  await withMockServer(
    (req, res) => {
      if (req.url === "/rate-limited") {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "rate limited" }));
        return;
      }

      if (req.url === "/ok") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          const parsed = JSON.parse(body);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [{ message: { content: `served by ${parsed.model}` } }],
              usage: { prompt_tokens: 2, completion_tokens: 3 },
            })
          );
        });
        return;
      }

      res.writeHead(404);
      res.end();
    },
    async (baseUrl) => {
      const map = [
        {
          id: "primary",
          url: `${baseUrl}/rate-limited`,
          model: "primary-model",
          tier: "fast",
          weight: 10,
        },
        {
          id: "secondary",
          url: `${baseUrl}/ok`,
          model: "secondary-model",
          tier: "fast",
          weight: 1,
        },
      ];

      const router = createRouter({ map, log: () => {} });
      const response = await router.route({
        model: "fast",
        messages: [{ role: "user", content: "hello" }],
        stream: false,
      });

      const data = await response.json();
      assert.equal(data.choices[0].message.content, "served by secondary-model");
      assert.equal(router.registry.get("primary").status, "exhausted");
      assert.equal(router.registry.get("secondary").successes, 1);

      const logs = router.trafficLog.getEntries();
      assert.deepEqual(
        logs.map((entry) => entry.status),
        [429, 200]
      );
    }
  );
});

test("does not duplicate fallback nodes when fallback tier is requested", () => {
  const registry = new NodeRegistry();
  const map = [{ id: "local", url: "http://127.0.0.1", model: "local", tier: "fallback" }];

  const sequence = buildRoutingSequence(map, "fallback", registry);

  assert.equal(sequence.length, 1);
  assert.equal(sequence[0].id, "local");
});

test("uses max_completion_tokens for GPT-5 Chat Completions nodes", async () => {
  await withMockServer(
    (req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const parsed = JSON.parse(body);
        assert.equal(parsed.model, "gpt-5.4-nano");
        assert.equal(parsed.max_tokens, undefined);
        assert.equal(parsed.max_completion_tokens, 42);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
      });
    },
    async (baseUrl) => {
      const router = createRouter({
        map: [{ id: "gpt-5", url: baseUrl, model: "gpt-5.4-nano", tier: "fast" }],
        log: () => {},
      });

      const response = await router.route({
        model: "magistral",
        messages: [{ role: "user", content: "hello" }],
        max_tokens: 42,
      });
      assert.equal(response.status, 200);
    }
  );
});

test("serializes metrics with map metadata", () => {
  const registry = new NodeRegistry();
  const start = registry.recordStart("node-a");
  registry.recordSuccess("node-a", start - 20);

  const map = [
    {
      id: "node-a",
      url: "https://user:secret@example.test/v1/chat/completions",
      model: "test-model",
      tier: "fast",
      weight: 7,
    },
  ];

  const snapshot = createMetricsSnapshot(map, registry);

  assert.equal(snapshot.protocol, "MAGISTRAL-v1");
  assert.equal(snapshot.nodes[0].id, "node-a");
  assert.equal(snapshot.nodes[0].url, "https://***:***@example.test/v1/chat/completions");
  assert.equal(snapshot.nodes[0].requests, 1);
  assert.equal(snapshot.nodes[0].successes, 1);
  assert.equal(snapshot.nodes[0].tier, "fast");
});

test("routes a declared local adapter without requiring an HTTP URL", async () => {
  const router = createRouter({
    map: [{ id: "codex-acp", adapter: "acp_stdio", model: "codex", tier: "fast" }],
    log: () => {},
    invokeNode: async ({ node, payload }) => {
      assert.equal(node.adapter, "acp_stdio");
      assert.equal(payload.model, "codex");
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "ACP synthesis" } }] }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    },
  });
  const response = await router.route({
    model: "magistral",
    messages: [{ role: "user", content: "public packet" }],
  });
  const body = await response.json();
  assert.equal(body.choices[0].message.content, "ACP synthesis");
});

test("does not fall back after a CPS browser result times out", async () => {
  let fallbackCalls = 0;
  const router = createRouter({
    map: [
      {
        id: "browser",
        model: "chatgpt-browser",
        tier: "chatgpt-browser",
        no_fallback_on_error: true,
      },
      { id: "fallback", model: "fallback-model", tier: "fallback" },
    ],
    log: () => {},
    invokeNode: async ({ node }) => {
      if (node.id === "browser") {
        return new Response(JSON.stringify({ error: { code: "cps_result_pending" } }), {
          status: 504,
          headers: { "Content-Type": "application/json" },
        });
      }
      fallbackCalls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "fallback" } }] }), {
        status: 200,
      });
    },
  });
  const response = await router.route(
    { model: "chatgpt-browser", messages: [{ role: "user", content: "long task" }] },
    "chatgpt-browser"
  );
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, "cps_result_pending");
  assert.equal(fallbackCalls, 0);
});

test("does not fall back on an unknown browser provider transport outcome", async () => {
  let fallbackCalls = 0;
  const router = createRouter({
    map: [
      {
        id: "browser",
        model: "chatgpt-browser",
        tier: "chatgpt-browser",
        no_fallback_on_error: true,
      },
      { id: "fallback", model: "fallback-model", tier: "fallback" },
    ],
    log: () => {},
    invokeNode: async ({ node }) => {
      if (node.id === "browser") throw new Error("connection closed after dispatch");
      fallbackCalls++;
      return new Response("fallback");
    },
  });
  const response = await router.route(
    { model: "chatgpt-browser", messages: [{ role: "user", content: "long task" }] },
    "chatgpt-browser"
  );
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "provider_outcome_unknown");
  assert.equal(fallbackCalls, 0);
});

test("keeps explicitly pinned browser provider from falling back after exhaustion", async () => {
  let fallbackCalls = 0;
  const router = createRouter({
    map: [
      {
        id: "browser",
        model: "chatgpt-browser",
        tier: "chatgpt-browser",
        no_fallback_on_error: true,
      },
      { id: "fallback", model: "other", tier: "fallback" },
    ],
    log: () => {},
    invokeNode: async () => {
      fallbackCalls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "wrong model" } }] }), {
        status: 200,
      });
    },
  });
  router.registry.markExhausted("browser", "provider temporarily unavailable");
  await assert.rejects(
    router.route(
      { model: "chatgpt-browser", messages: [{ role: "user", content: "hello" }] },
      "chatgpt-browser"
    ),
    /All magistral nodes exhausted or unavailable/
  );
  assert.equal(fallbackCalls, 0);
});

test("forwards a stable retry key only to the pinned browser provider", async () => {
  const router = createRouter({
    map: [
      {
        id: "browser",
        url: "http://127.0.0.1:8798/v1/chat/completions",
        model: "chatgpt-browser",
        tier: "chatgpt-browser",
        no_fallback_on_error: true,
      },
    ],
    log: () => {},
    invokeNode: async ({ headers }) => {
      assert.equal(headers["X-Client-Request-Id"], "client-123");
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  const response = await router.route(
    {
      model: "chatgpt-browser",
      _client_request_id: "client-123",
      messages: [{ role: "user", content: "test" }],
    },
    "chatgpt-browser"
  );
  assert.equal(response.status, 200);
});

test("forwards generic continuation lineage without an MCP Cogentia dependency", async () => {
  let observed = {};
  await withMockServer(
    (req, res) => {
      observed.chain = req.headers["x-continuation-call-chain"];
      observed.legacy = req.headers["x-cogentia-call-chain"];
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => {
        observed.body = JSON.parse(data);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
      });
    },
    async (url) => {
      const router = createRouter({
        map: [
          { id: "browser", url, model: "claude-browser", tier: "fast", no_fallback_on_error: true },
        ],
        log: () => {},
      });
      const response = await router.route({
        model: "fast",
        messages: [{ role: "user", content: "Q" }],
        _continuation_call_chain: "caller,claude-browser",
        _client_request_id: "req-generic",
      });
      assert.equal(response.status, 200);
      assert.equal(observed.chain, "caller,claude-browser");
      assert.equal(observed.legacy, undefined);
      assert.equal(observed.body._continuation_call_chain, undefined);
      assert.equal(observed.body._client_request_id, undefined);
    }
  );
});

test("strict tier never invokes a fallback when the required tier is absent or exhausted", async () => {
  const calls = [];
  const map = [
    { id: "paid", model: "paid-fixture", tier: "fallback", url: "https://example.invalid" },
  ];
  const router = createRouter({
    map,
    log: () => {},
    invokeNode: async ({ node }) => {
      calls.push(node.id);
      return new Response(JSON.stringify({ choices: [{ message: { content: "fixture" } }] }), {
        status: 200,
      });
    },
  });
  const payload = { model: "free-fixture", messages: [{ role: "user", content: "fixture" }] };
  await assert.rejects(
    router.route(payload, "free-only", { strictTier: true }),
    /All magistral nodes exhausted or unavailable/
  );
  assert.deepEqual(calls, []);
  router.addNode({
    id: "free",
    model: "free-fixture",
    tier: "free-only",
    adapter: "fixture",
    no_fallback_on_error: true,
  });
  router.registry.markExhausted("free", "fixture exhausted");
  await assert.rejects(
    router.route(payload, "free-only", { strictTier: true }),
    /All magistral nodes exhausted or unavailable/
  );
  assert.deepEqual(calls, []);
  router.registry.enable("free");
  const res = await router.route(payload, "free-only", { strictTier: true });
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ["free"]);
});

test("strict tier preserves a pinned provider error rather than calling a different tier", async () => {
  const calls = [];
  const router = createRouter({
    map: [
      {
        id: "free",
        model: "free-fixture",
        tier: "free-only",
        adapter: "fixture",
        no_fallback_on_error: true,
      },
      { id: "paid", model: "paid-fixture", tier: "fallback", url: "https://example.invalid" },
    ],
    log: () => {},
    invokeNode: async ({ node }) => {
      calls.push(node.id);
      return new Response(JSON.stringify({ error: { code: "daily_quota_exhausted" } }), {
        status: 429,
      });
    },
  });
  const response = await router.route({ model: "free-fixture" }, "free-only", { strictTier: true });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, "daily_quota_exhausted");
  assert.deepEqual(calls, ["free"]);
});

test("host-owned accounting receipt replaces provisional fiat estimate", async () => {
  let calls = 0;
  const router = createRouter({
    map: [
      {
        id: "governed",
        tier: "free-only",
        model: "fixture",
        adapter: "fixture",
        no_fallback_on_error: true,
      },
    ],
    log: () => {},
    invokeNode: async () => {
      calls++;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          usage: { prompt_tokens: 166, completion_tokens: 107, neurons: 4.8078 },
          receipt_ref: "cop:event:fixture",
        })
      );
    },
  });
  const receiptAccounting = ({ data }) => data.receipt_ref;
  const response = await router.route({ model: "fixture" }, "free-only", {
    strictTier: true,
    receiptAccounting,
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-COP-Accounting-Receipt"), "cop:event:fixture");
  assert.equal(body._cop_provisional_cost_usd, undefined);
  assert.equal(router.trafficLog.getEntries()[0].accountingStatus, "recorded_externally");
  assert.equal(router.trafficLog.getEntries()[0].provisionalCostUsd, undefined);
  const denied = await router.route({ model: "fixture" }, "free-only", {
    strictTier: true,
    receiptAccounting: () => null,
  });
  assert.equal(denied.status, 502);
  assert.equal(calls, 2);
  await assert.rejects(
    router.route({ stream: true }, "free-only", { strictTier: true, receiptAccounting })
  );
  assert.equal(calls, 2);
});

test("HTTP 202 is a continuation acknowledgement, not a completed or accounted inference", async () => {
  let calls = 0;
  let fallbackCalls = 0;
  let accountingCalls = 0;
  const pending = { object: "magistral.pending", request_id: "fixture-pending", state: "queued" };
  const router = createRouter({
    map: [
      {
        id: "browser",
        model: "fixture-browser",
        tier: "fixture-browser",
        no_fallback_on_error: true,
      },
      { id: "fallback", model: "fallback", tier: "fallback" },
    ],
    log: () => {},
    invokeNode: async ({ node, headers }) => {
      if (node.id !== "browser") {
        fallbackCalls++;
        throw new Error("unexpected fallback");
      }
      assert.equal(headers["X-Client-Request-Id"], "stable-fixture");
      calls++;
      if (calls <= 2)
        return new Response(JSON.stringify(pending), {
          status: 202,
          headers: { "Content-Type": "application/json", "Retry-After": "2" },
        });
      return new Response(JSON.stringify({ choices: [{ message: { content: "verified" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  const payload = {
    model: "fixture-browser",
    messages: [{ role: "user", content: "fixture" }],
    _client_request_id: "stable-fixture",
  };
  const opts = {
    strictTier: true,
    receiptAccounting: () => {
      accountingCalls++;
      return "cop:event:fixture";
    },
  };
  for (const options of [{}, opts]) {
    const r = await router.route(payload, "fixture-browser", options);
    assert.equal(r.status, 202);
    assert.deepEqual(await r.json(), pending);
    assert.equal(r.headers.get("Retry-After"), "2");
    assert.equal(r.headers.get("X-COP-Packet-ID"), null);
    assert.equal(r.headers.get("X-COP-Provisional-Cost-USD"), null);
    assert.equal(r.headers.get("X-COP-Accounting-Receipt"), null);
  }
  assert.equal(accountingCalls, 0);
  assert.equal(router.registry.get("browser").successes, 0);
  for (const e of router.trafficLog.getEntries()) {
    assert.equal(e.accountingStatus, "pending");
    assert.equal(e.provisionalCostUsd, undefined);
  }
  const done = await router.route(payload, "fixture-browser", opts);
  assert.equal(done.status, 200);
  assert.equal(done.headers.get("X-COP-Accounting-Receipt"), "cop:event:fixture");
  assert.equal(accountingCalls, 1);
  assert.equal(router.registry.get("browser").successes, 1);
  assert.equal(fallbackCalls, 0);
});

test("quota deadline survives persistence and eligibility does not assert recovery", () => {
  const registry = new NodeRegistry();
  const map = [{ id: "quota", tier: "fast" }];
  const now = Date.now();
  registry.markExhausted("quota", "quota", now + 60000);
  const loaded = new NodeRegistry();
  loaded.loadFrom(JSON.parse(JSON.stringify(registry.serialize())));
  assert.equal(buildRoutingSequence(map, "fast", loaded, { now: now + 59999 }).length, 0);
  assert.equal(buildRoutingSequence(map, "fast", loaded, { now: now + 60000 }).length, 1);
  assert.equal(loaded.get("quota").status, "exhausted");
  loaded.recordSuccess("quota", now);
  assert.equal(loaded.get("quota").retryAt, null);
  loaded.disable("quota");
  assert.equal(buildRoutingSequence(map, "fast", loaded, { now: now + 999999999 }).length, 0);
});

test("ACP text-only route refuses native tools before invoking the provider", async () => {
  let calls = 0;
  const router = createRouter({
    map: [{ id: "acp", model: "codex-local", tier: "guide", adapter: "acp_stdio" }],
    log: () => {},
    invokeNode: async () => {
      calls++;
      throw Error("unexpected provider invocation");
    },
  });
  await assert.rejects(
    router.route(
      {
        model: "guide",
        messages: [{ role: "user", content: "fixture" }],
        tools: [
          { type: "function", function: { name: "observe", parameters: { type: "object" } } },
        ],
      },
      "guide"
    ),
    /native_tool_route_unavailable/
  );
  assert.equal(calls, 0);
});

test("records client correlation without leaking it into model payload", async () => {
  const router = createRouter({
    map: [{ id: "native", model: "fixture", tier: "fast", url: "http://localhost" }],
    log: () => {},
    invokeNode: async ({ payload }) => {
      assert.equal(payload._client_request_id, undefined);
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
        status: 200,
      });
    },
  });
  const res = await router.route({
    model: "fast",
    _client_request_id: "dispatch-fixture",
    messages: [{ role: "user", content: "fixture" }],
  });
  assert.equal(res.status, 200);
  assert.equal(router.trafficLog.getEntries()[0].clientRequestId, "dispatch-fixture");
});
