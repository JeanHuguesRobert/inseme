/**
 * Read-only view of the serving FractaNode's local ONA observer.
 * Only the JHN Principal endpoint may call this module after authentication.
 * Explicit loopback pinning prevents a Vault/environment URL from becoming SSRF.
 */
const LOCAL_OBSERVER = "http://127.0.0.1:8794";
const timeoutMs = 7000; // Fleet observation can take several seconds across the mesh.

const bounded = (value, max = 160) => (typeof value === "string" ? value.slice(0, max) : null);
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const flag = (value) => (typeof value === "boolean" ? value : null);

/**
 * A discovered peer is a time-bounded local observation, never a route grant.
 * Keep all network addresses and private attractor metadata server-side.
 */
export function projectNasaNeighbors(peers, node, fleet, now = new Date()) {
  if (!node || !peers || peers.schema !== "operium.node.peers.v1" || peers.node_id !== node.node_id)
    return null;
  const nodeList = Array.isArray(peers.peers) ? peers.peers : [];
  const fleetList = Array.isArray(fleet?.nodes) ? fleet.nodes : [];
  const nowMs = now.getTime();
  const neighbors = nodeList.slice(0, 32).map((p) => {
    const lastSeenMs = Date.parse(String(p.last_seen || ""));
    const ttlSeconds = Number(p.ttl_seconds);
    const ageMs = nowMs - lastSeenMs;
    const fresh =
      p.fresh === true &&
      Number.isFinite(ageMs) &&
      ageMs >= 0 &&
      Number.isFinite(ttlSeconds) &&
      ttlSeconds > 0 &&
      ageMs <= ttlSeconds * 1000;
    const pathObservation = fleetList.find((f) => f.host === p.hostname) || null;
    const capabilities = (Array.isArray(p.capabilities) ? p.capabilities : [])
      .filter((v) => typeof v === "string")
      .slice(0, 16)
      .map((v) => bounded(v, 80));
    return {
      node_id: bounded(p.node_id, 120),
      hostname: bounded(p.hostname, 120),
      last_seen: bounded(p.last_seen, 40),
      expires_at:
        Number.isFinite(lastSeenMs) && Number.isFinite(ttlSeconds) && ttlSeconds > 0
          ? new Date(lastSeenMs + ttlSeconds * 1000).toISOString()
          : null,
      fresh,
      claimed_status: bounded(p.status, 40),
      capabilities,
      // The old fleet's direct mesh probe, if any, is separate evidence.
      // Neither ONA reachability nor the transport path is inferred from TTL.
      direct_mesh_reachable: pathObservation ? flag(pathObservation.mesh_reachable) : null,
      direct_mesh_observed_at: pathObservation ? bounded(fleet?.generated_at, 40) : null,
      // Informational Gravity is packet-relative: mandate, compute slots, path,
      // latency, privacy and budget are NOT established by this view.
      routing_admissible: null,
    };
  });
  return {
    schema: "inseme.nasa.local_neighbors.v1",
    observer_node_id: bounded(peers.node_id, 120),
    source: "operium.node.peers.v1/local-ONA-registrar",
    observed_at: bounded(peers.generated_at, 40),
    last_blackboard_sync_at: bounded(peers.last_blackboard_sync_at, 40),
    known_count: nodeList.length,
    displayed_count: neighbors.length,
    fresh_count: neighbors.filter((n) => n.fresh).length,
    nodes: neighbors,
  };
}

export function projectNasaComputeEvidence(soma, node) {
  if (!node || !soma || soma.id !== node.node_id || soma.schema !== "soma.object.v0") return null;
  const attrs = soma.attributes || {};
  function metric(key) {
    const a = attrs[key];
    if (
      !a ||
      a.source !== node.node_id ||
      a.quality !== "measured" ||
      typeof a.value !== "number" ||
      !Number.isFinite(a.value) ||
      a.value < 0
    )
      return null;
    return { value: a.value, unit: bounded(a.unit, 20), observed_at: bounded(a.observed_at, 40) };
  }
  return {
    schema: "inseme.nasa.local_compute_evidence.v1",
    observer_node_id: bounded(node.node_id, 120),
    // Raw load averages and memory observations are NOT an estimate
    // of queue delay, inference throughput or packet-specific capacity.
    cpu_load_1m: metric("system.cpu.load1"),
    cpu_load_5m: metric("system.cpu.load5"),
    memory_total: metric("system.memory.total"),
    memory_free: metric("system.memory.free"),
    memory_used_percent: metric("system.memory.used_percent"),
    compute_slots: null,
    packet_service_rate: null,
    predicted_queue_delay_ms: null,
  };
}

function projectNasaCapabilities(v) {
  if (
    v?.schema !== "operium.fbf-capability-view/v1" ||
    !["observed", "not_observed", "projection_unavailable"].includes(v.state)
  )
    return null;
  const iso = (x) =>
    typeof x === "string" && Number.isFinite(Date.parse(x)) ? bounded(x, 40) : null;
  const token = (x) => (typeof x === "string" && /^[a-zA-Z0-9._:/@-]{1,160}$/.test(x) ? x : null);
  const scope = (x) =>
    Object.fromEntries(
      ["node", "service", "profile", "capability", "policy"].map((k) => [k, token(x?.[k])])
    );
  const id = (x) =>
    typeof x === "string" && /^capability-episode:[a-f0-9]{64}$/.test(x) ? x : null;
  return {
    state: v.state,
    coverage: ["partial", "unknown", "complete"].includes(v.coverage) ? v.coverage : "unknown",
    observer_at: iso(v.observer_at),
    observer_ok: flag(v.observer_ok),
    ...Object.fromEntries(
      [
        "observation_count",
        "open_count",
        "review_count",
        "recovered_count",
        "matched_expected_tests",
        "scope_count",
        "episode_count",
      ].map((k) => [k, count(v[k])])
    ),
    scopes: (Array.isArray(v.scopes) ? v.scopes : [])
      .slice(0, 50)
      .filter(
        (x) =>
          x &&
          [
            "open",
            "review_evidence",
            "recovery_observed",
            "positive_observed",
            "not_attested",
          ].includes(x.operational_state)
      )
      .map((x) => ({
        scope: scope(x.scope),
        operational_state: x.operational_state,
        latest_fact_at: iso(x.latest_fact_at),
        latest_positive_at: iso(x.latest_positive_at),
        open_count: count(x.open_count),
        review_count: count(x.review_count),
        matched_expected_tests: count(x.matched_expected_tests),
      })),
    episodes: (Array.isArray(v.episodes) ? v.episodes : [])
      .slice(0, 50)
      .filter((x) => x && id(x.id) && ["open", "recovered"].includes(x.state))
      .map((x) => ({
        id: id(x.id),
        scope: scope(x.scope),
        state: x.state,
        previous_episode_id: id(x.previous_episode_id),
        opened_at: iso(x.opened_at),
        last_failure_at: iso(x.last_failure_at),
        last_reason: token(x.last_reason),
        occurrences: count(x.occurrences),
        recovered_at: iso(x.recovered_at),
        cause_resolution: x.cause_resolution === "not_attested" ? "not_attested" : null,
      })),
  };
}

// Separate allowlisted projection: never expose raw logs, credentials or grants.
export function projectNasaFbf(value) {
  if (
    value?.schema !== "operium.fbf-ci-view/v1" ||
    !Array.isArray(value.anomalies) ||
    !Array.isArray(value.scans) ||
    !Array.isArray(value.jobs)
  )
    return null;
  const repos = new Set(["JeanHuguesRobert/inseme", "JeanHuguesRobert/operium"]);
  const codes = new Set([
    "ONNX_CUDA_DOWNLOAD_404",
    "workflow_failure_needs_diagnosis",
    "semantic_ci_failure",
    "receipt_unverified",
    "workflow_non_success_needs_review",
  ]);
  const states = new Set(["needs_review", "historically_corrected", "recurrence_needs_review"]);
  const iso = (x) =>
    typeof x === "string" && Number.isFinite(Date.parse(x)) ? bounded(x, 40) : null;
  const validId = (x) => Number.isSafeInteger(x) && x > 0;
  const anomalies = value.anomalies
    .slice(0, 50)
    .filter(
      (a) =>
        a &&
        repos.has(a.repository) &&
        codes.has(a.code) &&
        states.has(a.state) &&
        typeof a.anomaly_id === "string" &&
        /^[a-f0-9]{64}$/.test(a.anomaly_id) &&
        validId(a.run_id)
    )
    .map((a) => ({
      id: a.anomaly_id,
      repository: a.repository,
      code: a.code,
      state: a.state,
      run_id: a.run_id,
      attempt: count(a.attempt),
      occurrences: count(a.occurrences),
      first_observed_at: iso(a.first_observed_at),
      last_evidence_at: iso(a.last_evidence_at),
      packet:
        a.repository === "JeanHuguesRobert/inseme" &&
        a.code === "ONNX_CUDA_DOWNLOAD_404" &&
        a.packet === "https://github.com/JeanHuguesRobert/inseme/issues/199"
          ? a.packet
          : null,
      verification_run: validId(a.verification_run) ? a.verification_run : null,
    }));
  return {
    schema: "inseme.nasa.fbf.v1",
    generated_at: iso(value.generated_at),
    total: count(value.total),
    needs_review: count(value.needs_review),
    corrected: count(value.corrected),
    commissioned: null,
    capabilities: projectNasaCapabilities(value.capabilities),
    anomalies,
    jobs: value.jobs
      .slice(0, 2)
      .filter((j) => j && ["fbf:ci:inseme", "fbf:ci:operium"].includes(j.job_id))
      .map((j) => ({
        job_id: j.job_id,
        enabled: flag(j.enabled),
        last_ok: flag(j.last_ok),
        last_run_at: iso(j.last_run_at),
        next_run_at: iso(j.next_run_at),
      })),
    scans: value.scans
      .slice(0, 2)
      .filter(
        (s) =>
          s &&
          repos.has(s.repository) &&
          ["not_observed", "observed", "incomplete"].includes(s.status)
      )
      .map((s) => ({
        repository: s.repository,
        status: s.status,
        changed_at: iso(s.changed_at),
        run_count: count(s.run_count),
        verified_count: count(s.verified_count),
        pending_count: count(s.pending_count),
      })),
  };
}

// The private page reprojects the local observer; no raw receipts, host
// endpoints, arbitrary error strings, or dispatch authority cross this boundary.
export function projectNasaCollection(value, now = new Date()) {
  if (value?.schema !== "operium.mcp-collection-view.v1") return null;
  const time = (v) =>
    typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
  const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const bytes = (v) => (Number.isSafeInteger(v) ? v : null);
  const states = new Set([
    "current",
    "verified",
    "already_observed",
    "busy",
    "preparation_present",
    "blocked",
    "collection_failed",
    "attention_required",
    "observation_failed",
    "deferred_busy",
    "not_observed",
  ]);
  const observed_at = time(value.observed_at);
  const age = now.getTime() - Date.parse(observed_at || "");
  const fresh = value.fresh === true && age >= 0 && age <= 600000;
  const last = states.has(value.last_state) ? value.last_state : "not_observed";
  return {
    observed_at,
    fresh,
    state: !observed_at ? "unconfirmed" : fresh ? last : "stale",
    complete:
      fresh && value.complete === true && ["current", "verified", "already_observed"].includes(last)
        ? true
        : fresh && value.complete === false
          ? false
          : null,
    active_revision:
      typeof value.active_revision === "string" && /^[a-f0-9]{40}$/.test(value.active_revision)
        ? value.active_revision
        : null,
    remaining: count(value.remaining),
    unqualified: count(value.unqualified),
    verified_batches: count(value.verified_batches),
    verified_removed: count(value.verified_removed),
    verified_reclaimed_bytes: bytes(value.verified_reclaimed_bytes),
    last_batch_at: time(value.last_batch_at),
    last_batch_removed: count(value.last_batch_removed),
    last_batch_reclaimed_bytes: bytes(value.last_batch_reclaimed_bytes),
    history_partial: value.history_partial !== false,
  };
}

export function projectNasaConvergence(value, now = new Date()) {
  if (value?.schema !== "operium.node.convergence.v1" || !Array.isArray(value.items)) return null;
  const states = new Set([
    "current",
    "verified",
    "stale",
    "unconfirmed",
    "failed",
    "run_in_progress",
    "receipt_missing",
    "files_update_required",
    "gateway_unavailable",
    "awaiting_browser_connection",
    "version_observation_unavailable",
    "awaiting_reload_verification",
    "downgrade_not_automatic",
    "reload_mismatch_requires_reconciliation",
    "bootstrap_required",
    "deferred_busy",
    "reload_requested",
    "forward_repair_completed",
    "source_sync_blocked",
    "source_advanced",
    "observation_failed",
  ]);
  const revision = (x) => (typeof x === "string" && /^[a-f0-9]{40}$/.test(x) ? x : null);
  const version = (x) =>
    typeof x === "string" && /^[0-9]{1,5}(?:\.[0-9]{1,5}){0,3}$/.test(x) ? x : null;
  return {
    collection: projectNasaCollection(value.collection, now),
    items: value.items
      .slice(0, 32)
      .filter(
        (c) =>
          c &&
          ["navigation-extension", "mcp-cogentia"].includes(c.component) &&
          ["systemd-journal", "windows-owner-receipt", "ona-job-journal"].includes(c.source)
      )
      .map((c) => {
        const ms = Date.parse(typeof c.observed_at === "string" ? c.observed_at : "");
        const fresh =
          c.fresh === true &&
          Number.isFinite(ms) &&
          now.getTime() >= ms &&
          now.getTime() - ms <= 600000;
        const desired_revision = revision(c.desired_revision);
        const installed_revision = revision(c.installed_revision);
        const active_revision = revision(c.active_revision);
        const desired_version = version(c.desired_version);
        const installed_version = version(c.installed_version);
        const loaded_version = version(c.loaded_version);
        const matched =
          c.component === "mcp-cogentia"
            ? Boolean(
                desired_revision &&
                desired_revision === active_revision &&
                ["current", "verified"].includes(c.state)
              )
            : Boolean(
                desired_revision &&
                desired_revision === installed_revision &&
                desired_version &&
                desired_version === installed_version &&
                desired_version === loaded_version &&
                c.state === "current"
              );
        return {
          component: c.component,
          source: c.source,
          observed_at: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
          fresh,
          state: !Number.isFinite(ms)
            ? "unconfirmed"
            : !fresh
              ? "stale"
              : states.has(c.state)
                ? c.state
                : "unconfirmed",
          converged: fresh && c.state !== "deferred_busy" ? c.converged === true && matched : null,
          desired_revision,
          installed_revision,
          active_revision,
          desired_version,
          installed_version,
          loaded_version,
        };
      }),
  };
}

// Allowlisted, bounded projection of the existing ONA aggregate. No raw edge records.
// Keep only the finite aggregate vocabulary emitted by ONA. Old snapshots have no traffic field.
function projectAudienceTraffic(v) {
  const activities = ["get_complete", "get_partial", "get_not_modified", "head", "other"];
  const agents = [
    "synthetic_probe",
    "claimed_oai_searchbot",
    "claimed_chatgpt_user",
    "claimed_gptbot",
    "claimed_googlebot",
    "claimed_bingbot",
    "claimed_other_crawler",
    "unclassified",
    "historical_unknown",
  ];
  if (!v || count(v.requests) === null) return null;
  const clean = (x, keys) =>
    x && keys.every((k) => count(x[k]) !== null)
      ? Object.fromEntries(keys.map((k) => [k, x[k]]))
      : null;
  const a = clean(v.activities, activities),
    g = clean(v.agents, agents),
    t = clean(v.synthetic_activities, activities);
  const sum = (x) => Object.values(x).reduce((a, b) => a + b, 0);
  if (
    !a ||
    !g ||
    !t ||
    sum(a) !== v.requests ||
    sum(g) !== v.requests ||
    sum(t) !== g.synthetic_probe ||
    activities.some((k) => t[k] > a[k])
  )
    return null;
  return { requests: v.requests, activities: a, agents: g, synthetic_activities: t };
}

export function projectNasaAudience(value) {
  if (
    value?.schema !== "operium.nasa.corpus-traffic.v1" ||
    value.source_node !== "fracta2" ||
    value.origin !== "https://corpus.fractavolta.com"
  )
    return null;
  if (!["observed", "stale", "unavailable"].includes(value.state)) return null;
  const timestamp = (v) =>
    typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
  const categories = {
    agents: [
      "claimed_googlebot",
      "claimed_bingbot",
      "claimed_oai_searchbot",
      "claimed_chatgpt_user",
      "claimed_gptbot",
      "claimed_other_crawler",
      "synthetic_probe",
      "unclassified",
    ],
    representations: ["html", "markdown", "json", "raw", "llm", "xml", "text", "binary", "other"],
    responses: ["success", "not_modified", "redirect", "client_error", "server_error", "other"],
    referrals: ["none", "same_origin", "github", "search_engine", "other"],
    routes: [
      "home",
      "concepts",
      "books",
      "contribution",
      "search",
      "llms",
      "llms_full",
      "robots",
      "sitemap",
      "corpus_resource",
      "other",
    ],
  };
  const totals =
    value.totals && count(value.totals.requests) !== null
      ? {
          requests: value.totals.requests,
          ...Object.fromEntries(
            Object.entries(categories).map(([group, keys]) => [
              group,
              Object.fromEntries(
                keys.flatMap((key) =>
                  count(value.totals[group]?.[key]) === null
                    ? []
                    : [[key, value.totals[group][key]]]
                )
              ),
            ])
          ),
        }
      : null;
  const days = (Array.isArray(value.days) ? value.days : [])
    .slice(-30)
    .filter((d) => typeof d?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .map((d) => ({
      date: d.date,
      requests: count(d.requests),
      document_observed: d.document_observed === true,
    }));
  const d = value.document_summary;
  const documents =
    d && count(d.observed_days) !== null && d.observed_days <= 30 && Array.isArray(d.top_tracked)
      ? {
          observed_days: d.observed_days,
          distinct_tracked: count(d.distinct_tracked),
          other_requests: count(d.other_requests),
          top_tracked: d.top_tracked
            .slice(0, 50)
            .filter(
              (x) =>
                typeof x?.path === "string" &&
                x.path.length <= 180 &&
                /^\/[A-Za-z0-9._-]+\/[^?#]+$/.test(x.path) &&
                !Array.from(x.path).some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127) &&
                !x.path.split("/").some((p) => p === "." || p === "..") &&
                count(x.requests) !== null
            )
            .map((x) => ({ path: x.path, requests: x.requests })),
        }
      : null;
  const surfaceView = value.public_surfaces;
  const publicSurfaces =
    surfaceView &&
    ["observed", "partial", "not_enrolled", "unavailable"].includes(surfaceView.state) &&
    Array.isArray(surfaceView.items)
      ? {
          state: surfaceView.state,
          items: surfaceView.items.slice(0, 64).flatMap((x) => {
            if (
              !x ||
              !/^[a-z0-9][a-z0-9-]{0,80}$/.test(x.id || "") ||
              !["book", "surface"].includes(x.kind) ||
              !["observed", "partial", "stale", "unavailable"].includes(x.state) ||
              typeof x.canonical_url !== "string"
            )
              return [];
            try {
              const u = new URL(x.canonical_url);
              if (
                u.protocol !== "https:" ||
                u.username ||
                u.password ||
                u.port ||
                u.search ||
                u.hash ||
                !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(u.hostname) ||
                (x.kind === "book"
                  ? u.pathname !== "/"
                  : u.pathname !== "/" &&
                    !/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(u.pathname))
              )
                return [];
              const keys = ["pages", "pdf", "epub"];
              const counts =
                x.counts && keys.every((k) => count(x.counts[k]) !== null)
                  ? Object.fromEntries(keys.map((k) => [k, x.counts[k]]))
                  : null;
              return [
                {
                  id: x.id,
                  kind: x.kind,
                  canonical_url: u.href,
                  state: x.state,
                  counts: x.state === "unavailable" ? null : counts,
                  generated_at: timestamp(x.generated_at),
                  observed_from: timestamp(x.observed_from),
                  observed_until: timestamp(x.observed_until),
                  history_durable: x.history_durable === true,
                  traffic: x.state === "unavailable" ? null : projectAudienceTraffic(x.traffic),
                },
              ];
            } catch {
              return [];
            }
          }),
        }
      : null;
  return {
    public_surfaces: publicSurfaces,
    state: value.state,
    source_updated_at: timestamp(value.source_updated_at),
    observed_at: timestamp(value.observed_at),
    totals,
    days,
    document_summary: documents,
  };
}

export function projectLocalNasaStatus(
  node,
  fleet,
  peers = null,
  soma = null,
  now = new Date(),
  fbf = null,
  audience = null
) {
  return {
    schema: "inseme.nasa.fractanode_view.v1",
    observer: "fracta2-local-ona",
    generated_at: bounded(node?.generated_at || fleet?.generated_at, 40),
    node: node
      ? {
          node_id: bounded(node.node_id),
          hostname: bounded(node.hostname),
          ok: flag(node.ok),
          health_score: count(node.health_score),
          uptime_seconds: count(node.uptime_seconds),
          peer_count_fresh: count(node.peer_count_fresh),
          probes: {
            applicable_count: count(node.probes?.applicable_count),
            failed_count: count(node.probes?.failed_count),
            last_at: bounded(node.probes?.last_at, 40),
            items: (Array.isArray(node.probes?.items) ? node.probes.items : [])
              .slice(0, 16)
              .map((p) => ({
                kind: bounded(p.probe_kind),
                target: bounded(p.target),
                ok: flag(p.ok),
                skipped: flag(p.skipped),
                ...(p.probe_kind === "guide_semantic"
                  ? {
                      semantic_retrieval: bounded(p.result?.semantic_retrieval, 40),
                    }
                  : {}),
                ...(p.probe_kind === "guide_effectiveness"
                  ? {
                      effectiveness: {
                        state: bounded(p.result?.state, 40),
                        history_state: bounded(p.result?.history_state, 40),
                        matched_expected_tests: count(p.result?.matched_expected_tests),
                        unqualified: count(p.result?.unqualified),
                        latest_at: bounded(p.result?.latest_at, 40),
                        completed: count(p.result?.completed),
                        synthesis_candidates: count(p.result?.synthesis_candidates),
                        documentary_leads: count(p.result?.documentary_leads),
                        documentary_orientation: count(p.result?.documentary_orientation),
                        interrupted: count(p.result?.interrupted),
                        measured_native_receipts: count(p.result?.measured_native_receipts),
                        measured_native_neurons:
                          typeof p.result?.measured_native_neurons === "number" &&
                          Number.isFinite(p.result.measured_native_neurons) &&
                          p.result.measured_native_neurons >= 0
                            ? p.result.measured_native_neurons
                            : null,
                        observed_at: bounded(p.result?.observed_at, 40),
                        coverage: bounded(p.result?.coverage, 40),
                        latest_reason: bounded(p.result?.latest_reason, 96),
                      },
                    }
                  : {}),
              })),
          },
          jobs: {
            total: count(node.jobs?.total),
            enabled: count(node.jobs?.enabled),
            failed_last_run: count(node.jobs?.failed_last_run),
            items: (Array.isArray(node.jobs?.items) ? node.jobs.items : [])
              .slice(0, 20)
              .map((j) => ({
                id: bounded(j.job_id),
                kind: bounded(j.kind),
                enabled: flag(j.enabled),
                last_ok: flag(j.last_ok),
                last_run_at: bounded(j.last_run_at, 40),
                next_run_at: bounded(j.next_run_at, 40),
              })),
          },
          pending_cop_outbox: count(node.sqlite_stats?.cop_outbox_pending),
        }
      : null,
    fbf: projectNasaFbf(fbf),
    audience: projectNasaAudience(audience),
    neighbors: projectNasaNeighbors(peers, node, fleet, now),
    compute: projectNasaComputeEvidence(soma, node),
    fleet: fleet
      ? {
          generated_at: bounded(fleet.generated_at, 40),
          nodes: (Array.isArray(fleet.nodes) ? fleet.nodes : []).slice(0, 25).map((n) => ({
            host: bounded(n.host),
            label: bounded(n.label),
            online: flag(n.online),
            health_score: count(n.health_score),
            observation_state: bounded(n.observation_state),
            mesh_control_online: flag(n.mesh_control_online),
            mesh_control_observed_at: bounded(n.mesh_control_observed_at, 40),
            mesh_control_last_seen: bounded(n.mesh_control_last_seen, 40),
            // Never disclose arbitrary exception strings (may include private URLs).
            observation_error:
              n.error === "probe_deadline"
                ? "probe_deadline"
                : typeof n.error === "string" && n.error
                  ? "probe_failed"
                  : null,
            http_status: count(n.http_status),
            convergence: n.online === true ? projectNasaConvergence(n.convergence, now) : null,
          })),
        }
      : null,
  };
}

export async function readLocalNasaObserver(origin, fetchImpl = fetch) {
  if (!origin) return { status: "not_configured", view: null };
  if (origin !== LOCAL_OBSERVER)
    return { status: "refused", error: "observer_origin_not_permitted", view: null };
  const readJson = async (path) => {
    const response = await fetchImpl(LOCAL_OBSERVER + path, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("observer_response_unavailable");
    const json = await response.json();
    if (!json || typeof json !== "object") throw new Error("observer_response_invalid");
    return json;
  };
  const [nodeResult, fleetResult, peerResult, somaResult, fbfResult, audienceResult] =
    await Promise.allSettled([
      readJson("/node/status"),
      readJson("/cgi-bin/fleet"),
      readJson("/node/peers?fresh=0"),
      readJson("/soma/object"),
      readJson("/node/fbf"),
      readJson("/nasa/traffic.json"),
    ]);
  const node = nodeResult.status === "fulfilled" ? nodeResult.value : null;
  const fleet = fleetResult.status === "fulfilled" ? fleetResult.value : null;
  const peers = peerResult.status === "fulfilled" ? peerResult.value : null;
  const soma = somaResult.status === "fulfilled" ? somaResult.value : null;
  const full = node && fleet && peers?.node_id === node.node_id && soma?.id === node.node_id;
  return {
    status: full ? "available" : node || fleet ? "degraded" : "unavailable",
    view: projectLocalNasaStatus(
      node,
      fleet,
      peers,
      soma,
      new Date(),
      fbfResult.status === "fulfilled" ? fbfResult.value : null,
      audienceResult.status === "fulfilled" ? audienceResult.value : null
    ),
  };
}
