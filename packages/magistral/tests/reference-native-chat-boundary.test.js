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
