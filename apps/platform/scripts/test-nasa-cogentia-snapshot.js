import test from "node:test";
import assert from "node:assert/strict";
import {
  projectCogentiaSnapshot,
  readLocalCogentiaSnapshot,
} from "../netlify/edge-functions/nasa-cogentia-snapshot.js";

const raw = {
  ok: true,
  protocol: "cogentia.views_snapshot.v1",
  generated_at: "2026-11-18T07:00:00Z",
  load: {
    level: "crisis",
    mode_recommendation: "crisis",
    demand_score: 100,
    capacity_score: 100,
    inventory: { embedding_coverage_pct: 27.9, index_built: true },
  },
  continuations: {
    alive_count: 412,
    alive: [
      {
        id: "ctn_alpha",
        title: "Safe title",
        status: "active",
        kind: "judgment",
        priority: "P2",
        subject: { repo: "cogentia", path: "/private/path" },
        resume: { api_key: "cannot-disclose" },
        updated_at: "2026-11-18",
      },
    ],
  },
  issues: { total_open: 377, generated_at: "2026-11-18" },
  next_actions: [
    {
      type: "continuation",
      id: "ctn_alpha",
      title: "Safe title",
      priority: "P2",
      hint: "cannot-disclose",
    },
  ],
  key_views: { private: "cannot-disclose" },
  corpus: { secret: "cannot-disclose" },
};

test("Cogentia projection preserves counts and discloses no raw registry internals", () => {
  const v = projectCogentiaSnapshot(raw);
  assert.equal(v.schema, "inseme.nasa.cogentia_cockpit.v1");
  assert.equal(v.continuations.alive_count, 412);
  assert.equal(v.issues.open_count, 377);
  assert.equal(v.load.level, "crisis");
  assert.equal(v.continuations.recent[0].repo, "cogentia");
  const value = JSON.stringify(v);
  for (const forbidden of [
    "cannot-disclose",
    "/private/path",
    "key_views",
    "resume",
    "private",
    "api_key",
    "secret",
  ]) {
    assert.ok(!value.includes(forbidden), forbidden);
  }
});

test("Cogentia snapshot origin cannot be overridden", async () => {
  let calls = 0;
  const fetchImpl = () => {
    calls++;
    throw new Error("unexpected network");
  };
  assert.equal((await readLocalCogentiaSnapshot("")).status, "not_configured");
  assert.equal(
    (await readLocalCogentiaSnapshot("http://untrusted:8790", fetchImpl)).status,
    "refused"
  );
  assert.equal(calls, 0);
});

test("Only the canonical read-only snapshot route can be requested", async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, method: options.method });
    return { ok: true, json: async () => raw };
  };
  const r = await readLocalCogentiaSnapshot("http://127.0.0.1:8790", fetchImpl);
  assert.equal(r.status, "available");
  assert.deepEqual(requests, [
    { url: "http://127.0.0.1:8790/api/views/snapshot?limit=8&no_store_probe=1", method: "GET" },
  ]);
});

test("Daemon unavailable or malformed snapshot fails closed and degrades gracefully", async () => {
  assert.equal(
    (await readLocalCogentiaSnapshot("http://127.0.0.1:8790", async () => ({ ok: false }))).status,
    "unavailable"
  );
  assert.equal(
    (
      await readLocalCogentiaSnapshot("http://127.0.0.1:8790", async () => ({
        ok: true,
        json: async () => ({ ok: true }),
      }))
    ).status,
    "unavailable"
  );
  assert.throws(() => projectCogentiaSnapshot({ ok: true }), /unexpected_cogentia_snapshot/);
});

test("transient transport or server failure retries at most once with a bounded signal", async () => {
  for (const first of [
    () => {
      throw new TypeError("private detail");
    },
    () => ({ ok: false, status: 503 }),
    () => {
      throw new DOMException("private detail", "TimeoutError");
    },
  ]) {
    let calls = 0;
    const result = await readLocalCogentiaSnapshot("http://127.0.0.1:8790", async (url, opts) => {
      assert.ok(opts.signal instanceof AbortSignal);
      return ++calls === 1 ? first() : { ok: true, json: async () => raw };
    });
    assert.equal(result.status, "available");
    assert.equal(result.attempts, 2);
    assert.equal(calls, 2);
  }
});

test("persistent timeout and protocol errors retain bounded reasons without leaking exceptions", async () => {
  const origin = "http://127.0.0.1:8790";
  let calls = 0;
  const timeout = await readLocalCogentiaSnapshot(origin, async () => {
    calls++;
    throw new DOMException("private detail", "TimeoutError");
  });
  assert.equal(timeout.error, "snapshot_timeout");
  assert.equal(timeout.attempts, 2);
  assert.equal(calls, 2);
  assert.ok(!JSON.stringify(timeout).includes("private detail"));
  const invalid = await readLocalCogentiaSnapshot(origin, async () => ({
    ok: true,
    json: async () => ({ ok: true }),
  }));
  assert.equal(invalid.error, "snapshot_invalid_protocol");
  assert.equal(invalid.attempts, 1);
  const decode = await readLocalCogentiaSnapshot(origin, async () => ({
    ok: true,
    json: async () => {
      throw Error("secret");
    },
  }));
  assert.equal(decode.error, "snapshot_invalid_json");
  assert.equal(decode.attempts, 1);
  const refused = await readLocalCogentiaSnapshot(origin, async () => ({ ok: false, status: 403 }));
  assert.equal(refused.error, "snapshot_http_error");
  assert.equal(refused.http_status, 403);
  assert.equal(refused.attempts, 1);
});

test("displayed sample count matches the bounded projection", () => {
  const view = projectCogentiaSnapshot({
    ...raw,
    continuations: { alive_count: 716, alive: Array(12).fill(raw.continuations.alive[0]) },
  });
  assert.equal(view.continuations.alive_count, 716);
  assert.equal(view.continuations.displayed_count, 10);
  assert.equal(view.continuations.recent.length, 10);
});
