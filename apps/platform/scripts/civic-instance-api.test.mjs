import test from "node:test";
import assert from "node:assert/strict";
import {
  CIVIC_ORIGINS,
  resolveCivicOrigin,
} from "../../../packages/cop-host/src/lib/instanceResolver.js";
import { handlePertitelluRequest, validatePublicDatabase } from "../fracta/pertitellu-server.ts";

const db = { supabaseUrl: "https://example.invalid", supabaseAnonKey: "sb_publishable_fixture" };
function fixture(host, overrides = {}) {
  const e = CIVIC_ORIGINS[host];
  const canonical = "https://" + host;
  const config = {
    community_name: e.displayName,
    app_url: canonical,
    canonical_url: canonical,
    subdomain: e.slug,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  return async (url, options) => {
    assert.equal(options.headers.apikey, db.supabaseAnonKey);
    const table = url.pathname.split("/").pop();
    const data =
      table === "instances"
        ? [
            {
              id: e.instanceId,
              canonical_slug: e.slug,
              display_name: e.displayName,
              bot_name: "Ophélia",
              subject_ref: e.subject,
              subject_root_ref: "twin:" + e.slug,
              subject_kind: "collective",
              deployment_kind: "civic",
              metadata: { canonical_url: canonical },
            },
          ]
        : table === "instance_aliases"
          ? [{ instance_id: e.instanceId }]
          : Object.entries(config).map(([key, value]) => ({ key, value }));
    return Response.json(overrides[table] ?? data);
  };
}
test("both real civic origin contracts round-trip through the same HTTP handler and client", async () => {
  for (const [host, e] of Object.entries(CIVIC_ORIGINS)) {
    const value = await resolveCivicOrigin(host, (path) =>
      handlePertitelluRequest(new Request("https://" + host + path), db, fixture(host))
    );
    assert.equal(value.instanceId, e.instanceId);
    assert.equal(value.displayName, e.displayName);
    const health = await handlePertitelluRequest(
      new Request("https://" + host + "/health"),
      db,
      fixture(host)
    );
    assert.deepEqual(await health.json(), {
      ok: true,
      service: e.slug,
      mode: "identity-preview",
      identity_ready: true,
      backend_ready: false,
    });
  }
});
test("alias collision, missing identity, unrecognized host and write fail closed", async () => {
  const host = "lepp.baronsmariani.org";
  const request = new Request("https://" + host + "/api/instance");
  assert.equal(
    (
      await handlePertitelluRequest(
        request,
        db,
        fixture(host, {
          instance_aliases: [
            { instance_id: CIVIC_ORIGINS["pertitellu.baronsmariani.org"].instanceId },
          ],
        })
      )
    ).status,
    503
  );
  assert.equal(
    (await handlePertitelluRequest(request, db, fixture(host, { instances: [] }))).status,
    503
  );
  assert.equal(
    (
      await handlePertitelluRequest(
        new Request("https://jhn.baronsmariani.org/api/instance"),
        db,
        fixture(host)
      )
    ).status,
    404
  );
  assert.equal(
    (
      await handlePertitelluRequest(
        new Request("https://" + host + "/api/instance", { method: "POST" }),
        db,
        fixture(host)
      )
    ).status,
    405
  );
  assert.throws(() => validatePublicDatabase({ ...db, supabaseAnonKey: "sb_secret_fixture" }));
});
