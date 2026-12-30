import test from "node:test";
import assert from "node:assert/strict";
import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";
import {
  bindCivicProfileSession,
  changeCivicTwinLink,
  readCivicTwinLink,
} from "../src/lib/civicProfile.js";

const account = "account-fixture";
const id = "a0000000-0000-0000-0000-000000000001";
const foreign = "a0000000-0000-0000-0000-000000000002";
const candidate = {
  personal_instance_id: id,
  canonical_slug: "personal-fixture",
  canonical_url: "https://twin.example.invalid",
  twin_root_ref: "twin:fixture",
  email: "not-exposed@example.invalid",
};
const verified = {
  ...candidate,
  status: "verified",
  verification_method: "same_confirmed_auth_account",
  link_id: "b0000000-0000-0000-0000-000000000001",
};
const origins = Object.entries(CIVIC_ORIGINS).map(([host, binding]) => ({
  source: "civic-origin",
  instanceId: binding.instanceId,
  subdomain: binding.slug,
  metadata: {
    canonical_url: "https://" + host,
    instance_id: binding.instanceId,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  },
  supabaseUrl: "https://example.invalid",
  supabaseAnonKey: "fixture",
}));
function fixture({
  user = { id: account },
  options = {},
  initial = {},
  candidates = [candidate],
} = {}) {
  const links = new Map(Object.entries(initial));
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async (method, args) => {
      assert.equal(method, "civic_personal_twin_link");
      assert.deepEqual(Object.keys(args).sort(), [
        "p_action",
        "p_instance_id",
        "p_personal_instance_id",
      ]);
      const { p_instance_id: instance, p_action: action, p_personal_instance_id: target } = args;
      assert.ok(origins.some((o) => o.instanceId === instance));
      calls.push({ instance, action, target });
      if (options.unavailable) return { error: { message: "unavailable" } };
      if (action === "get") return { data: links.get(instance) || { status: "unlinked" } };
      if (action === "candidates") {
        return { data: { status: "candidates", instances: candidates } };
      }
      if (action === "associate" && target === id) {
        links.set(instance, verified);
        if (options.transport) throw new Error("interrupted after write");
        return { data: verified };
      }
      if (action === "revoke") {
        if (links.get(instance)?.status !== "membership_required") links.delete(instance);
        if (options.transport) throw new Error("interrupted after write");
        return { data: { status: "unlinked" } };
      }
      return { data: { status: "verification_required" } };
    },
  };
  return { client, calls, links };
}

test("discover private controlled candidates without writing or leaking email", async () => {
  const { client, calls } = fixture();
  for (const origin of origins) {
    const result = await readCivicTwinLink(client, origin, account);
    assert.deepEqual(result, {
      status: "unlinked",
      candidates: [
        {
          personalInstanceId: id,
          canonicalSlug: "personal-fixture",
          canonicalUrl: "https://twin.example.invalid/",
          twinRootRef: "twin:fixture",
        },
      ],
    });
  }
  assert.equal(calls.length, 2 * origins.length);
  assert.ok(
    calls.every(({ action, target }) => ["get", "candidates"].includes(action) && target === null)
  );
});

test("associate and revoke only on the current civic instance, with readback", async () => {
  const { client, calls } = fixture();
  const linked = await changeCivicTwinLink(client, origins[0], account, "associate", id);
  assert.equal(linked.status, "verified");
  assert.equal(linked.twin.personalInstanceId, id);
  assert.deepEqual(
    calls.map((c) => c.action),
    ["associate", "get"]
  );
  assert.equal((await readCivicTwinLink(client, origins[1], account)).status, "unlinked");
  await changeCivicTwinLink(client, origins[1], account, "associate", id);
  const revoked = await changeCivicTwinLink(client, origins[0], account, "revoke");
  assert.equal(revoked.status, "unlinked");
  assert.equal(revoked.revoked, true);
  assert.equal((await readCivicTwinLink(client, origins[1], account)).status, "verified");
});

test("an ambiguous response is resolved by observed state, without repeating a write", async () => {
  const { client, calls } = fixture({ options: { transport: true } });
  assert.equal(
    (await changeCivicTwinLink(client, origins[0], account, "associate", id)).status,
    "verified"
  );
  assert.equal(
    (await changeCivicTwinLink(client, origins[0], account, "revoke")).status,
    "unlinked"
  );
  assert.equal(calls.filter((c) => c.action === "associate").length, 1);
  assert.equal(calls.filter((c) => c.action === "revoke").length, 1);
});

test("an unverified target or unavailable service never yields a success", async () => {
  const { client, links } = fixture({ initial: { [origins[0].instanceId]: verified } });
  await assert.rejects(
    changeCivicTwinLink(client, origins[0], account, "associate", foreign),
    /non confirmée/
  );
  assert.equal(links.get(origins[0].instanceId), verified);
  await assert.rejects(
    readCivicTwinLink(fixture({ options: { unavailable: true } }).client, origins[0], account),
    /indisponible/
  );
});

test("no membership, no candidates, outdated evidence and inactive revocation are distinct", async () => {
  const instance = origins[0];
  const inactive = fixture({
    initial: { [instance.instanceId]: { status: "membership_required" } },
  });
  assert.deepEqual(await readCivicTwinLink(inactive.client, instance, account), {
    status: "membership_required",
    candidates: [],
  });
  assert.deepEqual(
    inactive.calls.map((c) => c.action),
    ["get"]
  );
  assert.equal(
    (await changeCivicTwinLink(inactive.client, instance, account, "revoke")).revoked,
    true
  );
  const stale = fixture({
    initial: {
      [instance.instanceId]: { status: "verification_required", personal_instance_id: id },
    },
    candidates: [],
  });
  assert.deepEqual(await readCivicTwinLink(stale.client, instance, account), {
    status: "verification_required",
    candidates: [],
  });
  const empty = fixture({ candidates: [] });
  assert.deepEqual(await readCivicTwinLink(empty.client, instance, account), {
    status: "unlinked",
    candidates: [],
  });
});

test("reject forged instance, wrong account, guest, and malformed write before RPC", async () => {
  const { client, calls } = fixture();
  await assert.rejects(
    readCivicTwinLink(client, { ...origins[0], instanceId: origins[1].instanceId }, account),
    /non résolue/
  );
  await assert.rejects(readCivicTwinLink(client, origins[0], "wrong"), /personnel/);
  await assert.rejects(
    changeCivicTwinLink(client, origins[0], account, "associate", "bad"),
    /invalide/
  );
  assert.equal(calls.length, 0);
  for (const user of [
    { id: account, is_anonymous: true },
    { id: account, email: "anonymous@lepp.com" },
  ]) {
    const guest = fixture({ user });
    await assert.rejects(readCivicTwinLink(guest.client, origins[0], account), /personnel/);
    assert.equal(guest.calls.length, 0);
  }
});

test("refuse malformed proof, duplicate candidates, and unsafe URL", async () => {
  const instance = origins[0];
  const bad = fixture({
    initial: { [instance.instanceId]: { ...verified, verification_method: "self_asserted" } },
  });
  await assert.rejects(readCivicTwinLink(bad.client, instance, account), /incohérente/);
  await assert.rejects(
    readCivicTwinLink(fixture({ candidates: [candidate, candidate] }).client, instance, account),
    /incohérente/
  );
  const unsafe = fixture({ candidates: [{ ...candidate, canonical_url: "javascript:alert(1)" }] });
  assert.equal(
    (await readCivicTwinLink(unsafe.client, instance, account)).candidates[0].canonicalUrl,
    null
  );
});

test("a session switch cannot reattribute an in-flight association", async () => {
  const { client } = fixture();
  const session = { access_token: "jwt-original", user: { id: account } };
  const tokens = [];
  const bound = bindCivicProfileSession(
    {
      auth: {
        getUser: async (jwt) => {
          tokens.push(jwt);
          return { data: { user: { id: account } } };
        },
      },
    },
    origins[0],
    session,
    (_, __, options) => ({
      rpc: async (...args) => {
        tokens.push(await options.accessToken());
        return client.rpc(...args);
      },
    })
  );
  session.access_token = "jwt-replacement";
  assert.equal(
    (await changeCivicTwinLink(bound, origins[0], account, "associate", id)).status,
    "verified"
  );
  assert.ok(tokens.length >= 4);
  assert.ok(tokens.every((token) => token === "jwt-original"));
});
