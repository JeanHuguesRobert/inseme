import test from "node:test";
import assert from "node:assert/strict";
import { createRouter, assessCloudflareUsage } from "../src/router.js";
const model = "@cf/zai-org/glm-4.7-flash";
const map = [
  {
    id: "cf",
    url: "https://api.cloudflare.com/client/v4/accounts/fixture/ai/v1/chat/completions",
    model,
    tier: "cloudflare-free",
    no_fallback_on_error: true,
  },
  { id: "paid", url: "https://example.invalid", model: "paid", tier: "fallback" },
];
const payload = { model, messages: [{ role: "user", content: "public fixture" }] };
const measured = (coefficient, scale) => ({ coefficient, scale, unit: "neurons" });
test("native decimal, zero, and exponent are measured", () => {
  assert.deepEqual(assessCloudflareUsage({ neurons: 2.8493 }).quantity, measured("28493", 4));
  assert.deepEqual(assessCloudflareUsage({ neurons: 0 }).quantity, measured("0", 0));
  assert.deepEqual(assessCloudflareUsage({ neurons: 1e-7 }).quantity, measured("1", 7));
});
test("absent and invalid observations do not become zero", () => {
  for (const n of [undefined, null, -1, NaN, Infinity, "2", 1e-19])
    assert.equal(assessCloudflareUsage({ neurons: n }).status, "not_estimated");
});
test("route exposes assessment and keeps tool call", async () => {
  const router = createRouter({
    map,
    log: () => {},
    invokeNode: async ({ node }) => {
      assert.equal(node.id, "cf");
      return Response.json({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: "t", type: "function", function: { name: "read_fixture", arguments: "{}" } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 207, completion_tokens: 47, neurons: 2.8493 },
      });
    },
  });
  const response = await router.route(payload, "cloudflare-free");
  const data = await response.json();
  assert.equal(data.choices[0].message.tool_calls[0].function.name, "read_fixture");
  assert.deepEqual(data._cop_resource_assessments[0].quantity, measured("28493", 4));
  assert.deepEqual(
    router.trafficLog.getEntries()[0].resource_assessments,
    data._cop_resource_assessments
  );
});
test("429 and 503 remain pinned and leave unknown usage evidence", async () => {
  for (const status of [429, 503]) {
    const calls = [];
    const router = createRouter({
      map,
      log: () => {},
      invokeNode: async ({ node }) => {
        calls.push(node.id);
        return Response.json({}, { status });
      },
    });
    assert.equal((await router.route(payload, "cloudflare-free")).status, status);
    assert.deepEqual(calls, ["cf"]);
    assert.equal(router.trafficLog.getEntries()[0].resource_assessments[0].status, "not_estimated");
  }
});
test("stream retains measured usage", async () => {
  const body =
    "data: " +
    JSON.stringify({ usage: { prompt_tokens: 207, completion_tokens: 47, neurons: 2.8493 } }) +
    "\n\ndata: [DONE]\n\n";
  const router = createRouter({
    map,
    log: () => {},
    invokeNode: async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
  });
  const response = await router.route({ ...payload, stream: true }, "cloudflare-free");
  await response.text();
  assert.deepEqual(
    router.trafficLog.getEntries()[0].resource_assessments[0].quantity,
    measured("28493", 4)
  );
});
