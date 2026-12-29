import test from "node:test";
import assert from "node:assert/strict";
import { resolveCivicOrigin } from "../src/lib/instanceResolver.js";

const corte = "00000000-0000-0000-0000-000000000010";
const national = "8d6ea21e-d6a7-42c8-9bf1-0cedc6fa246c"; // synthetic fixture, not a provisioned ID
const host = "lepp.baronsmariani.org";
function binding(hostname, slug, id) {
  return {
    isConfigured: true,
    isDefault: false,
    subdomain: slug,
    instanceId: id,
    supabaseUrl: "https://example.invalid",
    supabaseAnonKey: "fixture",
    metadata: {
      instance_id: id,
      deployment_kind: "civic",
      application_profile: "civic-platform",
      canonical_url: "https://" + hostname,
      subject_ref: "collective:" + slug,
    },
  };
}
const respond = (value) => async (path) => {
  assert.equal(path, "/api/instance");
  return { ok: true, json: async () => value };
};
test("the two civic hosts resolve distinct exact bindings", async () => {
  const a = binding(host, "lepp-national", national);
  const b = binding("pertitellu.baronsmariani.org", "pertitellu-corte", corte);
  assert.equal((await resolveCivicOrigin(host, respond(a))).instanceId, national);
  assert.equal(
    (await resolveCivicOrigin("pertitellu.baronsmariani.org", respond(b))).instanceId,
    corte
  );
  await assert.rejects(resolveCivicOrigin(host, respond(b)), /non configurée/);
  await assert.rejects(
    resolveCivicOrigin("pertitellu.baronsmariani.org", respond(a)),
    /non configurée/
  );
});
test("unavailable or wrong civic identity never falls back to default, Corte or John", async () => {
  await assert.rejects(
    resolveCivicOrigin(host, async () => ({ ok: false })),
    /non configurée/
  );
  for (const id of [corte, "00000000-0000-0000-0000-000000000001", "invalid"]) {
    await assert.rejects(
      resolveCivicOrigin(host, respond(binding(host, "lepp-national", id))),
      /non configurée/
    );
  }
  await assert.rejects(
    resolveCivicOrigin(
      host,
      respond({ ...binding(host, "lepp-national", national), isDefault: true })
    ),
    /non configurée/
  );
  assert.equal(
    await resolveCivicOrigin("jhn.baronsmariani.org", () => {
      throw Error("not called");
    }),
    null
  );
});
