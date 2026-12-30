import test from "node:test";
import assert from "node:assert/strict";
import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";
import {
  bindCivicProfileSession,
  readCivicProfile,
  declareCivicProfile,
  PUBLIC_PARTICIPATION_TERMS_VERSION,
  withdrawCivicProfile,
  readCivicPublicUsers,
} from "../src/lib/civicProfile.js";

const account = "10000000-0000-0000-0000-000000000001";
const email = "fixture@example.invalid";
const choice = { email, termsVersion: PUBLIC_PARTICIPATION_TERMS_VERSION };
const confirmedUser = { id: account, email, email_confirmed_at: "2026-12-30T00:00:00Z" };
const origins = Object.entries(CIVIC_ORIGINS).map(([host, e]) => ({
  source: "civic-origin",
  instanceId: e.instanceId,
  subdomain: e.slug,
  metadata: {
    canonical_url: "https://" + host,
    instance_id: e.instanceId,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  },
}));
function fixture({
  user = confirmedUser,
  foreign = false,
  inactive = false,
  insertError = false,
  insertThrow = false,
} = {}) {
  const memberships = new Map();
  const writes = [];
  if (inactive) memberships.set(origins[0].instanceId, { status: "revoked" });
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async (method, args) => {
      if (method === "civic_set_public_participation") {
        const { p_action, p_instance_id, p_declared_name, p_email, p_terms_version } = args;
        writes.push(args);
        if (p_action === "withdraw") {
          const member = memberships.get(p_instance_id);
          if (member) member.public_email = null;
        } else {
          assert.equal(p_action, "publish");
          assert.equal(p_terms_version, choice.termsVersion);
          assert.equal(p_email, email);
          memberships.set(p_instance_id, {
            status: "registered_member",
            name: p_declared_name,
            public_email: p_email,
          });
        }
        if (insertThrow) throw new Error("transport interrupted after write");
        return { error: insertError ? { message: "ambiguous" } : null };
      }
      if (method === "civic_public_users") {
        const member = memberships.get(args.p_instance_id);
        return {
          data: member?.public_email
            ? [
                {
                  instance_id: args.p_instance_id,
                  user_id: account,
                  membership_ref: "membership:" + args.p_instance_id,
                  subject_ref: "subject:declared:" + args.p_instance_id,
                  declared_name: member.name,
                  email: member.public_email,
                },
              ]
            : [],
        };
      }
      assert.equal(method, "civic_contribution_attribution");
      assert.deepEqual(Object.keys(args), ["p_instance_id"]);
      const instance = args.p_instance_id;
      const member = memberships.get(instance);
      if (foreign) return { data: [{ instance_id: "foreign" }] };
      if (!member || member.status !== "registered_member" || !member.public_email)
        return { data: [] };
      return {
        data: [
          {
            instance_id: instance,
            membership_ref: "membership:" + instance,
            subject_ref: "subject:declared:" + instance,
            declared_name: member.name,
            attribution_basis: "authenticated_account_self_declaration",
            email: "not-a-public-field",
            role: "admin",
          },
        ],
      };
    },
    from: (table) => {
      assert.equal(table, "civic_memberships");
      return {
        select: (columns) => {
          assert.equal(columns, "status,public_email");
          return {
            eq: (key, id) => {
              assert.equal(key, "instance_id");
              return { maybeSingle: async () => ({ data: memberships.get(id) || null }) };
            },
          };
        },
      };
    },
  };
  return { client, writes };
}
test("a declaration in Corte does not create a national profile; projection returns the explicitly published profile", async () => {
  const { client, writes } = fixture();
  for (const origin of origins)
    assert.equal((await readCivicProfile(client, origin, account)).status, "unregistered");
  const result = await declareCivicProfile(client, origins[0], account, " Citoyen test ", choice);
  assert.equal(result.status, "registered");
  assert.equal(result.declaredName, "Citoyen test");
  assert.equal(result.instanceId, origins[0].instanceId);
  assert.equal(result.email, email);
  assert.equal("role" in result, false);
  for (const other of origins.slice(1)) {
    assert.equal((await readCivicProfile(client, other, account)).status, "unregistered");
  }
  assert.equal(
    (await declareCivicProfile(client, origins[0], account, "Citoyen test", choice)).membershipRef,
    result.membershipRef
  );
  assert.equal(writes.length, 1);
});
test("rejects foreign origin, forged account, anonymous session, incoherent attribution and inactive membership", async () => {
  const { client } = fixture();
  await assert.rejects(
    readCivicProfile(client, { ...origins[0], instanceId: origins[1].instanceId }, account),
    /non résolue/
  );
  await assert.rejects(readCivicProfile(client, origins[0], "another-account"), /personnel/);
  await assert.rejects(
    readCivicProfile(
      fixture({ user: { id: account, is_anonymous: true } }).client,
      origins[0],
      account
    ),
    /personnel/
  );
  await assert.rejects(
    readCivicProfile(
      fixture({ user: { id: account, email: "anonymous@lepp.com" } }).client,
      origins[0],
      account
    ),
    /personnel/
  );
  await assert.rejects(
    readCivicProfile(fixture({ foreign: true }).client, origins[0], account),
    /incohérente/
  );
  const inactive = fixture({ inactive: true });
  assert.equal((await readCivicProfile(inactive.client, origins[0], account)).status, "inactive");
  await assert.rejects(
    declareCivicProfile(inactive.client, origins[0], account, "Citoyen", choice),
    /non active/
  );
  assert.equal(inactive.writes.length, 0);
});
test("readback recognizes a concurrent or ambiguous successful declaration", async () => {
  const { client } = fixture({ insertError: true });
  const result = await declareCivicProfile(client, origins[1], account, "Citoyen", choice);
  assert.equal(result.status, "registered");
});

test("a thrown transport error is reconciled by reading attribution", async () => {
  const { client } = fixture({ insertThrow: true });
  assert.equal(
    (await declareCivicProfile(client, origins[0], account, "Citoyen", choice)).status,
    "registered"
  );
});

test("in-flight profile calls use the JWT of the initiating session even if the global session changes", async () => {
  const origin = {
    ...origins[0],
    supabaseUrl: "https://example.invalid",
    supabaseAnonKey: "fixture",
  };
  const session = { access_token: "jwt-original", user: { id: account } };
  const seen = [];
  const { client } = fixture();
  const auth = {
    getUser: async (jwt) => {
      seen.push(jwt);
      return { data: { user: { id: account } } };
    },
  };
  const bound = bindCivicProfileSession({ auth }, origin, session, (url, key, options) => {
    assert.equal(url, origin.supabaseUrl);
    assert.equal(key, origin.supabaseAnonKey);
    return {
      rpc: async (...args) => {
        seen.push(await options.accessToken());
        return client.rpc(...args);
      },
      from: (...args) => client.from(...args),
    };
  });
  session.access_token = "jwt-replacement";
  await readCivicProfile(bound, origin, account);
  assert.deepEqual(seen, ["jwt-original", "jwt-original"]);
});

test("a new configured instance needs no application-specific binding; choice and withdrawal are observed", async () => {
  const instanceId = "20000000-0000-0000-0000-000000000099";
  const origin = {
    source: "civic-origin",
    instanceId,
    subdomain: "new-collective",
    metadata: {
      instance_id: instanceId,
      canonical_url: "https://new.example.invalid",
      deployment_kind: "civic",
      application_profile: "civic-platform",
    },
  };
  const { client, writes } = fixture();
  await assert.rejects(declareCivicProfile(client, origin, account, "Camille"), /explicitement/);
  assert.equal(writes.length, 0);
  await declareCivicProfile(client, origin, account, "Camille", choice);
  const [user] = await readCivicPublicUsers(client, origin);
  assert.equal(user.email, email);
  assert.equal(user.userId, account);
  assert.equal(user.instanceId, instanceId);
  assert.equal((await withdrawCivicProfile(client, origin, account)).status, "consent_required");
  assert.deepEqual(await readCivicPublicUsers(client, origin), []);
  assert.equal(writes.length, 2);
});
