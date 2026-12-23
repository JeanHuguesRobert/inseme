import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleGithubWebhook } from "../apps/platform/netlify/profiles/jhn/edge-functions/github-webhook.js";

const secret = "test-only-fixture";
const payload = JSON.stringify({
  action: "completed",
  repository: { full_name: "example/repo" },
  workflow_run: {
    id: 1234,
    run_attempt: 2,
    name: "CI",
    status: "completed",
    conclusion: "failure",
    head_sha: "a".repeat(40),
    head_branch: "main",
    html_url: "https://github.com/example/repo/actions/runs/1234",
  },
});
function request(signature = createHmac("sha256", secret).update(payload).digest("hex")) {
  return new Request("https://example.org/api/webhooks/github", {
    method: "POST",
    body: payload,
    headers: {
      "x-github-delivery": "test-delivery",
      "x-github-event": "workflow_run",
      "x-hub-signature-256": "sha256=" + signature,
    },
  });
}
function store({ deliveryFails = false, appendFails = false, spoolFails = false } = {}) {
  const events = [];
  const calls = [];
  const supabase = {
    from(name) {
      calls.push(name);
      return {
        upsert: async () => ({ error: deliveryFails ? { message: "delivery" } : null }),
        insert: async () => ({ error: spoolFails ? { message: "spool" } : null }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    },
    rpc: async (name, args) => {
      events.push(args);
      return { error: appendFails ? { message: "append" } : null };
    },
  };
  const load = async () => ({
    table: {
      github_webhook_secret: { value: secret },
      github_repo_allowlist: { value_json: ["example/repo"] },
    },
    config: { newSupabase: () => supabase },
  });
  return { load, events, calls };
}
test("signed workflow completion persists exact run identity and failure; replay keeps stable idempotency key", async () => {
  const db = store();
  for (let i = 0; i < 2; i++) {
    const response = await handleGithubWebhook(request(), db.load);
    assert.equal(response.status, 202);
    assert.equal((await response.json()).durable, "appended");
  }
  assert.equal(db.events[0].p_idempotency_key, db.events[1].p_idempotency_key);
  assert.equal(db.events[0].p_payload_hash, db.events[1].p_payload_hash);
  assert.equal(db.events[0].p_payload.details.workflow_run_id, 1234);
  assert.equal(db.events[0].p_payload.details.run_attempt, 2);
  assert.equal(db.events[0].p_payload.details.conclusion, "failure");
  assert.equal(db.events[0].p_visibility, "restricted");
});
test("invalid signature has no storage effect", async () => {
  const db = store();
  assert.equal((await handleGithubWebhook(request("0".repeat(64)), db.load)).status, 401);
  assert.deepEqual(db.calls, []);
});
test("positive acknowledgement requires append or durable spool", async () => {
  for (const [options, status, durable] of [
    [{ deliveryFails: true }, 503, "delivery_failed"],
    [{ appendFails: true }, 202, "spooled"],
    [{ appendFails: true, spoolFails: true }, 503, "append_and_spool_failed"],
  ]) {
    const response = await handleGithubWebhook(request(), store(options).load);
    assert.equal(response.status, status);
    assert.equal((await response.json()).durable, durable);
  }
});

test("webhook policy reads current JHN Vault keys without permanent cache", async () => {
  const { readWebhookConfig } =
    await import("../apps/platform/netlify/profiles/jhn/edge-functions/github-webhook.js");
  let allowlist = ["example/old"],
    unavailable = false,
    reads = 0;
  const config = {
    newSupabase(admin) {
      assert.equal(admin, true);
      return {
        from(name) {
          assert.equal(name, "instance_config");
          return {
            select(columns) {
              assert.equal(columns, "key,value_json,value");
              return {
                eq(field, id) {
                  assert.equal(field, "instance_id");
                  assert.equal(id, "00000000-0000-0000-0000-000000000001");
                  return {
                    async in(field, keys) {
                      assert.equal(field, "key");
                      assert.deepEqual(keys, [
                        "github_webhook_secret",
                        "github_repo_allowlist",
                        "cop_artifact_bucket",
                      ]);
                      reads++;
                      return unavailable
                        ? { error: { message: "fixture failure" } }
                        : {
                            data: [
                              { key: "github_webhook_secret", value: secret },
                              { key: "github_repo_allowlist", value_json: [...allowlist] },
                            ],
                          };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const first = await readWebhookConfig(config);
  assert.deepEqual(first.table.github_repo_allowlist.value_json, ["example/old"]);
  allowlist = ["example/repo"];
  const second = await readWebhookConfig(config);
  assert.deepEqual(second.table.github_repo_allowlist.value_json, ["example/repo"]);
  unavailable = true;
  await assert.rejects(readWebhookConfig(config), /webhook_vault_read_failed/);
  assert.equal(reads, 3);
});
