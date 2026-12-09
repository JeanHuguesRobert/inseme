import { fixtureDirectClaims } from "./lib/jhn-auth-test-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createJhnAuthSessionVerifier } from "./lib/jhn-auth-session-verifier.js";
import { createVaultPrincipalPreflight } from "./lib/vault-principal-preflight.js";
import { JHN_VAULT_INSTANCE_ID } from "./lib/vault-catalog.js";
const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const client = {
  from(n) {
    assert.equal(n, "instances");
    return {
      select() {
        return {
          eq() {
            return {
              single: async () => ({
                data: {
                  id: JHN_VAULT_INSTANCE_ID,
                  canonical_slug: "jhn",
                  status: "autonomous",
                  principal_id: owner,
                },
                error: null,
              }),
            };
          },
        };
      },
    };
  },
};
const session = { accessToken: "FAKE_AUTH_TOKEN_NOT_FOR_LOGS" };
const authClient = {
  auth: {
    getClaims: fixtureDirectClaims(owner),
    getUser: async (token) => {
      assert.equal(token, session.accessToken);
      return {
        data: {
          user: { id: owner, email_confirmed_at: "2026-11-09T00:00:00Z", is_anonymous: false },
        },
      };
    },
  },
};
test("verified live Auth user matches bound instance, but grants no issuance", async () => {
  const verifier = createJhnAuthSessionVerifier({ authClient });
  const r = await createVaultPrincipalPreflight({ client, authenticateHuman: verifier }).inspect({
    session,
  });
  assert.equal(r.ok, true);
  assert.equal(r.may_issue, false);
  assert.equal(JSON.stringify(r).includes(session.accessToken), false);
});
test("unverified, missing and wrong user sessions are refused", async () => {
  for (const a of [
    undefined,
    {
      auth: {
        getClaims: fixtureDirectClaims(owner),
        getUser: async () => ({ data: { user: { id: "other", email_confirmed_at: "now" } } }),
      },
    },
    {
      auth: {
        getClaims: fixtureDirectClaims(owner),
        getUser: async () => ({ error: { message: "bad bearer" } }),
      },
    },
    {
      auth: {
        getClaims: fixtureDirectClaims(owner),
        getUser: async () => ({ data: { user: { id: owner, email_confirmed_at: null } } }),
      },
    },
  ]) {
    const r = await createVaultPrincipalPreflight({
      client,
      authenticateHuman: createJhnAuthSessionVerifier({ authClient: a }),
    }).inspect({ session });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "principal_authentication_failed");
  }
  const r = await createJhnAuthSessionVerifier({ authClient })({ session: null });
  assert.equal(r.verified, false);
});

test("same subject can have direct and delegated credentials; only the direct intent surface admits the former", async () => {
  const { createJhnCredentialVerifier } = await import("./lib/jhn-auth-session-verifier.js");
  for (const client_id of [
    undefined,
    "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  ]) {
    const a = {
      auth: { ...authClient.auth, getClaims: fixtureDirectClaims(owner, { client_id }) },
    };
    const c = await createJhnCredentialVerifier({ authClient: a })({ session });
    assert.equal(c.verified, true);
    assert.equal(c.user_id, owner);
    assert.equal(c.credential_kind, client_id ? "delegated_oauth" : "direct_session");
    assert.equal(
      (await createJhnAuthSessionVerifier({ authClient: a })({ session })).verified,
      !client_id
    );
    assert.equal(JSON.stringify(c).includes(session.accessToken), false);
  }
});
test("unverified, expired, wrong-subject, anonymous and malformed claims fail closed", async () => {
  const { createJhnCredentialVerifier } = await import("./lib/jhn-auth-session-verifier.js");
  for (const overrides of [
    { sub: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    { exp: 0 },
    { is_anonymous: true },
    { session_id: null },
    { client_id: "" },
    { aud: "other-resource" },
    { role: "service_role" },
  ]) {
    const a = { auth: { ...authClient.auth, getClaims: fixtureDirectClaims(owner, overrides) } };
    assert.equal(
      (await createJhnCredentialVerifier({ authClient: a })({ session })).verified,
      false
    );
  }
  for (const getClaims of [undefined, async () => ({ error: { message: "unverified" } })]) {
    assert.equal(
      (
        await createJhnCredentialVerifier({
          authClient: { auth: { ...authClient.auth, getClaims } },
        })({ session })
      ).verified,
      false
    );
  }
});
