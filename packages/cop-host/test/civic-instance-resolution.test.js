import test from "node:test";
import assert from "node:assert/strict";
import { resolveCivicOrigin, assertCivicConfig } from "../src/lib/instanceResolver.js";

const corte = "00000000-0000-0000-0000-000000000010";
const national = "56cc64dd-56a9-452d-8bac-d0fdd8b179e7";
const corse = "b12f1d34-b180-4088-8e87-85386a6ab125";
const host = "lepp.baronsmariani.org";
function binding(hostname, slug, id) {
  return {
    isConfigured: true,
    isDefault: false,
    subdomain: slug,
    displayName: {
      "lepp-national": "Le Petit Parti",
      "pertitellu-corte": "U Pertitellu",
      corsica2038: "Corsica2038",
    }[slug],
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
test("the three civic hosts resolve distinct exact bindings without cross-tenant substitution", async () => {
  const fixtures = [
    [host, binding(host, "lepp-national", national)],
    [
      "pertitellu.baronsmariani.org",
      binding("pertitellu.baronsmariani.org", "pertitellu-corte", corte),
    ],
    ["2038.baronsmariani.org", binding("2038.baronsmariani.org", "corsica2038", corse)],
  ];
  for (const [hostname, own] of fixtures) {
    assert.equal((await resolveCivicOrigin(hostname, respond(own))).instanceId, own.instanceId);
    for (const [, other] of fixtures) {
      if (own !== other)
        await assert.rejects(resolveCivicOrigin(hostname, respond(other)), /non configurée/);
    }
  }
});
test("unavailable or wrong civic identity never falls back to default, Corte or John", async () => {
  await assert.rejects(
    resolveCivicOrigin(host, async () => ({ ok: false })),
    /non configurée/
  );
  for (const id of [
    corte,
    corse,
    "00000000-0000-0000-0000-000000000001",
    "8d6ea21e-d6a7-42c8-9bf1-0cedc6fa246c",
    "invalid",
  ]) {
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

test("civic client checks that runtime config matches its resolved identity", () => {
  const value = binding(host, "lepp-national", national);
  const conf = {
    community_name: value.displayName,
    app_url: value.metadata.canonical_url,
    canonical_url: value.metadata.canonical_url,
    subdomain: value.subdomain,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  assert.doesNotThrow(() => assertCivicConfig(value, (key) => conf[key]));
  assert.throws(
    () => assertCivicConfig(value, (key) => (key === "community_name" ? "John" : conf[key])),
    /community_name/
  );
  assert.throws(
    () => assertCivicConfig(value, (key) => (key === "app_url" ? "https://lepp.fr" : conf[key])),
    /app_url/
  );
});

test("the generic civic profile resolves a fourth origin and never falls back to local configuration", async () => {
  const hostname = "fourth.example.invalid";
  const value = binding(hostname, "fourth", "18500000-0000-4000-8000-000000000044");
  value.displayName = "Fourth collective";
  value.metadata.subject_root_ref = "twin:fourth";
  const opts = { required: true };
  assert.equal(
    (await resolveCivicOrigin(hostname, respond(value), opts)).instanceId,
    value.instanceId
  );
  await assert.rejects(
    resolveCivicOrigin(hostname, async () => ({ ok: false }), opts),
    /non configurée/
  );
  for (const bad of [
    { ...value, isDefault: true },
    { ...value, metadata: { ...value.metadata, canonical_url: "https://another.example.invalid" } },
    { ...value, metadata: { ...value.metadata, instance_id: corte } },
    { ...value, metadata: { ...value.metadata, deployment_kind: "personal" } },
    { ...value, metadata: { ...value.metadata, subject_root_ref: null } },
  ])
    await assert.rejects(resolveCivicOrigin(hostname, respond(bad), opts), /non configurée/);
  const conf = {
    community_name: value.displayName,
    app_url: value.metadata.canonical_url,
    canonical_url: value.metadata.canonical_url,
    subdomain: value.subdomain,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  assert.doesNotThrow(() => assertCivicConfig(value, (key) => conf[key]));
  assert.throws(() =>
    assertCivicConfig(value, (key) =>
      key === "canonical_url" ? "https://another.example.invalid" : conf[key]
    )
  );
});
