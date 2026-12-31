import test from "node:test";
import assert from "node:assert/strict";
import {
  projectLocalNasaStatus,
  projectNasaAudience,
  projectNasaFbf,
  projectNasaConvergence,
  projectNasaCollection,
  projectNasaNeighbors,
  projectNasaComputeEvidence,
  readLocalNasaObserver,
} from "../netlify/edge-functions/nasa-observer.js";

const node = {
  node_id: "resource://fracta2",
  hostname: "fracta2",
  ok: true,
  generated_at: "2026-11-17T18:00:00Z",
  health_score: 4,
  uptime_seconds: 12345,
  peer_count_fresh: 2,
  probes: {
    applicable_count: 3,
    failed_count: 0,
    items: [
      { probe_kind: "http", target: "local-health", ok: true, result: { secret: "private" } },
    ],
  },
  jobs: {
    total: 1,
    enabled: 1,
    failed_last_run: 0,
    items: [
      {
        job_id: "probe",
        kind: "schedule",
        enabled: true,
        last_ok: true,
        private_params: "private",
      },
    ],
  },
  sqlite_stats: { cop_outbox_pending: 0, private_paths: "private" },
  tokens: { admin: "secret" },
};
const fleet = {
  generated_at: "2026-11-17T18:00:00Z",
  nodes: [
    {
      host: "fracta2",
      online: true,
      health_score: 4,
      endpoint: "http://10.0.0.1",
      label: "Fracta 2",
    },
    { host: "unknown", online: null, health_score: null, label: "Unknown" },
  ],
};

const at = new Date("2026-11-17T18:02:00Z");
const peerCache = {
  schema: "operium.node.peers.v1",
  node_id: "resource://fracta2",
  generated_at: "2026-11-17T18:02:00Z",
  last_blackboard_sync_at: "2026-11-17T18:00:00Z",
  peers: [
    {
      node_id: "resource://thinkpad",
      hostname: "thinkpad",
      status: "online",
      last_seen: "2026-11-17T18:00:00Z",
      ttl_seconds: 300,
      fresh: true,
      endpoint: "http://10.0.0.2:8794",
      capabilities: ["operium.node.v1"],
      metadata: { secret: "must_not_disclose" },
    },
  ],
};
const soma = {
  schema: "soma.object.v0",
  id: "resource://fracta2",
  attributes: {
    "system.cpu.load1": {
      value: 1.25,
      quality: "measured",
      source: "resource://fracta2",
      observed_at: "2026-11-17T18:01:00Z",
    },
    "system.memory.free": {
      value: 100000,
      quality: "measured",
      unit: "byte",
      source: "resource://fracta2",
      observed_at: "2026-11-17T18:01:00Z",
    },
    "system.memory.total": {
      value: 200000,
      quality: "measured",
      unit: "byte",
      source: "resource://fracta2",
      observed_at: "2026-11-17T18:01:00Z",
    },
    "system.cpu.load5": { value: -1, quality: "measured", source: "resource://fracta2" },
    "system.memory.used_percent": {
      value: 50,
      quality: "measured",
      unit: "percent",
      source: "resource://fracta2",
      observed_at: "2026-11-17T18:01:00Z",
    },
    "unauthorized.private_field": { value: "must_not_disclose" },
  },
};

test("Principal observer projector emits only explicit fields, preserving unknown states", () => {
  const view = projectLocalNasaStatus(node, fleet, peerCache, soma, at);
  assert.equal(view.node.hostname, "fracta2");
  assert.equal(view.node.probes.failed_count, 0);
  assert.equal(view.node.pending_cop_outbox, 0);
  assert.equal(view.fleet.nodes[1].online, null);
  assert.equal(view.neighbors.fresh_count, 1);
  assert.equal(view.neighbors.nodes[0].routing_admissible, null);
  assert.equal(view.compute.cpu_load_1m.value, 1.25);
  assert.equal(view.compute.cpu_load_5m, null);
  assert.equal(view.compute.packet_service_rate, null);

  const text = JSON.stringify(view);
  for (const disallowed of [
    "secret",
    "must_not_disclose",
    "private",
    "10.0.0.1",
    "10.0.0.2",
    "tokens",
    "endpoint",
    "private_paths",
  ]) {
    assert.equal(text.includes(disallowed), false, disallowed);
  }
});

test("Observer cannot be made into SSRF by supplying another origin", async () => {
  let calls = 0;
  const result = await readLocalNasaObserver("http://other-host:8794", () => {
    calls++;
  });
  assert.equal(result.status, "refused");
  assert.equal(calls, 0);
  assert.equal((await readLocalNasaObserver("")).status, "not_configured");
});

test("read-only ONA fetches six fixed local GET endpoints", async () => {
  const paths = [];
  const localFetch = async (url, init) => {
    paths.push([url, init.method, init.headers.Accept]);
    const payload = url.endsWith("/node/status")
      ? node
      : url.endsWith("/cgi-bin/fleet")
        ? fleet
        : url.endsWith("/node/peers?fresh=0")
          ? peerCache
          : soma;
    return { ok: true, json: async () => payload };
  };
  const result = await readLocalNasaObserver("http://127.0.0.1:8794", localFetch);
  assert.equal(result.status, "available");
  assert.equal(result.view.fleet.nodes.length, 2);
  assert.equal(result.view.neighbors.known_count, 1);
  assert.equal(result.view.compute.cpu_load_1m.value, 1.25);
  assert.deepEqual(paths.map((v) => v[0]).sort(), [
    "http://127.0.0.1:8794/cgi-bin/fleet",
    "http://127.0.0.1:8794/nasa/traffic.json",
    "http://127.0.0.1:8794/node/fbf",
    "http://127.0.0.1:8794/node/peers?fresh=0",
    "http://127.0.0.1:8794/node/status",
    "http://127.0.0.1:8794/soma/object",
  ]);
  assert.ok(paths.every((v) => v[1] === "GET" && v[2] === "application/json"));
});

test("Partial failures remain explicitly degraded and never report healthy by default", async () => {
  const result = await readLocalNasaObserver("http://127.0.0.1:8794", async (url) =>
    url.endsWith("/node/status") ? { ok: true, json: async () => node } : { ok: false }
  );
  assert.equal(result.status, "degraded");
  assert.equal(result.view.fleet, null);
  assert.equal(result.view.node.hostname, "fracta2");
});

test("Expired or inconsistent peer reports cannot masquerade as fresh routes", () => {
  const expired = projectNasaNeighbors(peerCache, node, fleet, new Date("2026-11-17T18:07:00Z"));
  assert.equal(expired.known_count, 1);
  assert.equal(expired.fresh_count, 0);
  assert.equal(expired.nodes[0].fresh, false);
  assert.equal(expired.nodes[0].routing_admissible, null);
  assert.equal(
    projectNasaNeighbors({ ...peerCache, node_id: "resource://other" }, node, fleet, at),
    null
  );
  const future = {
    ...peerCache,
    peers: [
      {
        ...peerCache.peers[0],
        last_seen: "2026-11-17T19:00:00Z",
      },
    ],
  };
  assert.equal(projectNasaNeighbors(future, node, fleet, at).fresh_count, 0);
  const raw = JSON.stringify(expired);
  assert.ok(!raw.includes("10.0.0.2"));
  assert.ok(!raw.includes("must_not_disclose"));
});

test("SOMA evidence is source-matched and never manufactures compute capacity", () => {
  assert.equal(projectNasaComputeEvidence(soma, node).memory_free.value, 100000);
  assert.equal(projectNasaComputeEvidence(soma, node).compute_slots, null);
  assert.equal(projectNasaComputeEvidence({ ...soma, id: "resource://other" }, node), null);
  const mismatched = {
    ...soma,
    attributes: {
      "system.memory.free": { value: 234, quality: "measured", source: "resource://other" },
    },
  };
  assert.equal(projectNasaComputeEvidence(mismatched, node).memory_free, null);
});

test("fleet projection preserves independent Tailscale presence, last seen and bounded probe cause", () => {
  const v = projectLocalNasaStatus(node, {
    nodes: [
      {
        host: "rpi3-view",
        online: null,
        mesh_control_online: false,
        mesh_control_last_seen: "2026-11-07T17:58:12.1Z",
        error: "probe_deadline",
        http_status: 0,
      },
      { host: "other", online: false, error: "private https://internal/path", http_status: 503 },
    ],
  });
  assert.equal(v.fleet.nodes[0].online, null);
  assert.equal(v.fleet.nodes[0].mesh_control_online, false);
  assert.equal(v.fleet.nodes[0].mesh_control_last_seen, "2026-11-07T17:58:12.1Z");
  assert.equal(v.fleet.nodes[0].observation_error, "probe_deadline");
  assert.equal(v.fleet.nodes[1].observation_error, "probe_failed");
  assert.equal(v.fleet.nodes[1].http_status, 503);
  assert.ok(!JSON.stringify(v).includes("https://internal/path"));
});

test("FBF projection preserves unavailable and not-observed states and only reviewed fields", () => {
  assert.equal(projectNasaFbf(null), null);
  const value = {
    schema: "operium.fbf-ci-view/v1",
    generated_at: "2026-11-29T04:00:00Z",
    total: 1,
    needs_review: 1,
    corrected: 0,
    commissioned: 99,
    jobs: [{ job_id: "fbf:ci:inseme", enabled: true, last_ok: true, secret: "do-not-disclose" }],
    scans: [
      { repository: "JeanHuguesRobert/inseme", status: "not_observed", private: "do-not-disclose" },
    ],
    anomalies: [
      {
        anomaly_id: "a".repeat(64),
        repository: "JeanHuguesRobert/inseme",
        code: "workflow_failure_needs_diagnosis",
        state: "needs_review",
        run_id: 42,
        occurrences: 1,
        packet: "https://evil.example/",
        raw_logs: "do-not-disclose",
      },
    ],
  };
  const view = projectNasaFbf(value);
  assert.equal(view.commissioned, null);
  assert.equal(view.scans[0].status, "not_observed");
  assert.equal(view.anomalies[0].packet, null);
  assert.equal(JSON.stringify(view).includes("do-not-disclose"), false);
  assert.equal(JSON.stringify(view).includes("evil.example"), false);
});

test("convergence projection bounds fields, preserves failures and rejects stale or inconsistent success", () => {
  const item = {
    component: "navigation-extension",
    source: "windows-owner-receipt",
    fresh: true,
    observed_at: at.toISOString(),
    state: "current",
    converged: true,
    desired_revision: "a".repeat(40),
    installed_revision: "a".repeat(40),
    desired_version: "1.0.22",
    installed_version: "1.0.22",
    loaded_version: "1.0.22",
    error: "secret-path",
    endpoint: "secret-address",
  };
  const make = (x) => ({ schema: "operium.node.convergence.v1", items: [x] });
  const result = projectNasaConvergence(make(item), at).items[0];
  assert.equal(result.converged, true);
  assert.doesNotMatch(JSON.stringify(result), /secret-/);
  assert.equal(
    projectNasaConvergence(make({ ...item, loaded_version: "1.0.21" }), at).items[0].converged,
    false
  );
  assert.equal(
    projectNasaConvergence(make({ ...item, state: "failed", converged: false }), at).items[0].state,
    "failed"
  );
  assert.equal(
    projectNasaConvergence(make(item), new Date(at.getTime() + 600001)).items[0].converged,
    null
  );
  assert.equal(
    projectLocalNasaStatus(
      node,
      { nodes: [{ ...fleet.nodes[0], convergence: make(item) }] },
      null,
      null,
      at
    ).fleet.nodes[0].convergence.items[0].converged,
    true
  );
  assert.equal(
    projectLocalNasaStatus(
      node,
      { nodes: [{ ...fleet.nodes[0], online: false, convergence: make(item) }] },
      null,
      null,
      at
    ).fleet.nodes[0].convergence,
    null
  );
});

test("collection view preserves historical measurements and separates completion from stale or deferred observation", () => {
  const c = {
    schema: "operium.mcp-collection-view.v1",
    observed_at: at.toISOString(),
    fresh: true,
    last_state: "already_observed",
    complete: true,
    remaining: 42,
    unqualified: 22,
    verified_batches: 7,
    verified_removed: 68,
    verified_reclaimed_bytes: 2158469120,
    history_partial: false,
    secret: "private-path",
    last_batch_removed: 1,
    last_batch_reclaimed_bytes: 28688384,
  };
  const r = projectNasaCollection(c, at);
  assert.equal(r.complete, true);
  assert.equal(r.verified_removed, 68);
  assert.equal(r.history_partial, false);
  assert.doesNotMatch(JSON.stringify(r), /private-path/);
  assert.equal(projectNasaCollection(c, new Date(at.getTime() + 600001)).complete, null);
  assert.equal(projectNasaCollection({ ...c, last_state: "deferred_busy" }, at).complete, null);
  assert.equal(
    projectNasaConvergence({ schema: "operium.node.convergence.v1", items: [], collection: c }, at)
      .collection.verified_removed,
    68
  );
});

test("Audience projection retains bounded aggregates, never raw request records", () => {
  const raw = {
    schema: "operium.nasa.corpus-traffic.v1",
    origin: "https://corpus.fractavolta.com",
    source_node: "fracta2",
    state: "observed",
    source_updated_at: "2026-12-26T11:00:00Z",
    totals: { requests: 3, agents: { claimed_gptbot: 3, SECRET: 4 } },
    days: [
      { date: "2026-12-25", requests: null },
      { date: "2026-12-26", requests: 3 },
    ],
    document_summary: {
      observed_days: 1,
      distinct_tracked: 1,
      other_requests: 0,
      top_tracked: [
        { path: "/repo/a.md", requests: 3, ip: "SECRET" },
        { path: "/repo/b.md?q=SECRET", requests: 4 },
      ],
    },
    public_surfaces: {
      state: "observed",
      items: [
        {
          id: "nasa-public",
          kind: "surface",
          canonical_url: "https://cogentia.fractavolta.com/ops/dashboard",
          state: "observed",
          counts: { pages: 2, pdf: 0, epub: 0 },
          traffic: {
            requests: 2,
            activities: { get_complete: 1, get_partial: 0, get_not_modified: 0, head: 1, other: 0 },
            agents: {
              synthetic_probe: 1,
              claimed_oai_searchbot: 0,
              claimed_chatgpt_user: 0,
              claimed_gptbot: 0,
              claimed_googlebot: 0,
              claimed_bingbot: 0,
              claimed_other_crawler: 0,
              unclassified: 0,
              historical_unknown: 1,
              SECRET: 4,
            },
            synthetic_activities: {
              get_complete: 0,
              get_partial: 0,
              get_not_modified: 0,
              head: 1,
              other: 0,
            },
          },
          raw_records: ["SECRET"],
        },
        {
          id: "oleole-public",
          kind: "surface",
          canonical_url: "https://oleole.acorsica.org/",
          state: "observed",
          counts: { pages: 1, pdf: 0, epub: 0 },
          traffic: { requests: 3 },
        },
        {
          id: "bad",
          kind: "surface",
          canonical_url: "javascript:SECRET",
          state: "observed",
          counts: { pages: 1, pdf: 0, epub: 0 },
        },
      ],
    },
    raw_records: ["SECRET"],
  };
  const view = projectNasaAudience(raw);
  assert.equal(view.totals.requests, 3);
  assert.equal(view.public_surfaces.items.length, 2);
  assert.equal(view.public_surfaces.items[0].traffic.activities.head, 1);
  assert.equal(view.public_surfaces.items[0].traffic.agents.historical_unknown, 1);
  assert.equal(view.public_surfaces.items[1].traffic, null);
  assert.equal(view.public_surfaces.items[0].counts.pages, 2);
  assert.equal(view.public_surfaces.items[0].id, "nasa-public");
  assert.equal(view.days[0].requests, null);
  assert.deepEqual(view.document_summary.top_tracked, [{ path: "/repo/a.md", requests: 3 }]);
  assert.doesNotMatch(JSON.stringify(view), /SECRET/);
  assert.equal(projectNasaAudience({ ...raw, source_node: "other" }), null);
  assert.equal(
    projectLocalNasaStatus(node, fleet, null, null, at, null, raw).audience.totals.requests,
    3
  );
});

test("Guide degradation survives NASA observation projection without visitor content", () => {
  const view = projectLocalNasaStatus(
    {
      ...node,
      probes: {
        ...node.probes,
        items: [
          {
            probe_kind: "guide_effectiveness",
            target: "loopback",
            ok: false,
            skipped: false,
            result: {
              state: "degraded_observed",
              completed: 3,
              synthesis_candidates: 1,
              documentary_leads: 2,
              latest_reason: "guide_daily_ceiling",
              coverage: "retained_journal_only",
              question: "MUST_NOT_LEAK",
            },
          },
        ],
      },
    },
    fleet,
    null,
    null,
    at
  );
  const item = view.node.probes.items[0];
  assert.equal(item.effectiveness.state, "degraded_observed");
  assert.equal(item.effectiveness.documentary_leads, 2);
  assert.equal(item.effectiveness.latest_reason, "guide_daily_ceiling");
  assert.doesNotMatch(JSON.stringify(view), /MUST_NOT_LEAK/);
});

test("NASA preserves expected-test attribution and unknown semantic observation", () => {
  const view = projectLocalNasaStatus(
    {
      ...node,
      probes: {
        ...node.probes,
        items: [
          {
            probe_kind: "guide_semantic",
            target: "loopback",
            ok: null,
            skipped: true,
            result: { semantic_retrieval: "unknown" },
          },
          {
            probe_kind: "guide_effectiveness",
            target: "loopback",
            ok: null,
            skipped: true,
            result: {
              state: "expected_test_only",
              history_state: "degraded_observed",
              completed: 1,
              synthesis_candidates: 0,
              documentary_leads: 1,
              matched_expected_tests: 1,
              unqualified: 0,
              latest_at: "2026-12-28T15:05:27.294Z",
              latest_reason: "guide_resident_not_enabled",
            },
          },
        ],
      },
    },
    fleet,
    null,
    null,
    at
  );
  const [semantic, effect] = view.node.probes.items;
  assert.equal(semantic.semantic_retrieval, "unknown");
  assert.equal(semantic.skipped, true);
  assert.equal(effect.effectiveness.state, "expected_test_only");
  assert.equal(effect.effectiveness.history_state, "degraded_observed");
  assert.equal(effect.effectiveness.matched_expected_tests, 1);
  assert.equal(effect.effectiveness.synthesis_candidates, 0);
  assert.equal(effect.effectiveness.latest_at, "2026-12-28T15:05:27.294Z");
  assert.equal(effect.effectiveness.measured_native_neurons, null);
});

test("FBF capability episodes retain partial coverage, proof dates and separate recovery", () => {
  const value = {
    schema: "operium.fbf-ci-view/v1",
    anomalies: [],
    scans: [],
    jobs: [],
    capabilities: {
      schema: "operium.fbf-capability-view/v1",
      state: "observed",
      coverage: "partial",
      observer_ok: true,
      observer_at: "2026-12-31T21:15:00Z",
      observation_count: 3,
      open_count: 0,
      recovered_count: 1,
      scope_count: 1,
      episode_count: 1,
      scopes: [
        {
          scope: {
            node: "resource://fracta2",
            service: "guide",
            profile: "fractavolta",
            capability: "synthesis",
            policy: "legacy-guide",
          },
          operational_state: "recovery_observed",
          latest_fact_at: "2026-12-31T21:13:00Z",
          secret: "do-not-disclose",
        },
      ],
      episodes: [
        {
          id: "capability-episode:" + "a".repeat(64),
          state: "recovered",
          scope: { profile: "fractavolta" },
          occurrences: 2,
          last_failure_at: "2026-12-31T21:12:00Z",
          recovered_at: "2026-12-31T21:13:00Z",
          cause_resolution: "not_attested",
          raw: "do-not-disclose",
        },
      ],
    },
  };
  const p = projectNasaFbf(value).capabilities;
  assert.equal(p.coverage, "partial");
  assert.equal(p.open_count, 0);
  assert.equal(p.episodes[0].cause_resolution, "not_attested");
  assert.equal(p.episodes[0].recovered_at, "2026-12-31T21:13:00Z");
  assert.equal(JSON.stringify(p).includes("do-not-disclose"), false);
  assert.equal(projectNasaFbf({ ...value, capabilities: null }).capabilities, null);
  assert.equal(
    projectNasaFbf({
      ...value,
      capabilities: { schema: "operium.fbf-capability-view/v1", state: "projection_unavailable" },
    }).capabilities.open_count,
    null
  );
});
