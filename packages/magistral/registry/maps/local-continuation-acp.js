import path from "node:path";
import process from "node:process";

/**
 * Host-local ACP map for the continuation-backed "Super ACP" fallback node
 * (inseme#107, part of the umbrella inseme#112).
 *
 * Unlike every other local ACP map, this node is not backed by any vendor
 * LLM SDK at all -- it resolves session/prompt by emitting a
 * cogentia.continuation.v2 object and waiting for any capable agent
 * (human or AI, any vendor) to resolve it via `cogentia continuation
 * resolve`. It exists specifically for the case where every vendor-backed
 * node (Codex, Claude, OpenCode) is simultaneously unavailable -- see
 * operium#45 / inseme#105 / inseme#106 for the incident chain that
 * motivated it.
 *
 * Default tier is "fallback", and it should be given the lowest weight of
 * any fallback node so vendor-backed providers are always preferred when
 * they work (per jhrobert's explicit instruction: "privilegier l'ACP
 * officiel quand il fonctionne").
 *
 * Historical qualification: #107's later September 26–27 correction
 * verified a real Guide response under temporary Fracta2 routing, then
 * restored Codex. The December 30 resident service-info did not advertise
 * this node. Current residual integration belongs to #112, #111 and
 * cogentia#305; see their latest checkpoints, not the September plan.
 *
 * Current client constraint (source inspected 2026-12-30):
 * pilots/reference-js/src/acp-executor.js boundedTimeout() clamps
 * prompt_timeout_ms to 240_000ms even when this map requests 900_000ms.
 * session/update progress does NOT reset the request timer. #108 added
 * optional progress, not durable waiting across a closed request. Do not
 * interpret the map's timeout as the effective end-to-end wait or claim
 * that streaming alone resolves this mismatch. Reconcile deferred work
 * with the existing CPS/PCM and governed return path (#112, cogentia#336)
 * before qualifying longer waits; do not simply increase the ceiling.
 * Documentary reconciliation: cogentia#400.
 */
export function createLocalContinuationAcpMap(env = process.env, platform = process.platform) {
  const configuredCommand = String(env.CONTINUATION_ACP_COMMAND || "").trim();
  const cwd = String(env.MAGISTRAL_CONTINUATION_ACP_WORKSPACE || "").trim();
  const tier = String(env.MAGISTRAL_CONTINUATION_ACP_TIER || "fallback").trim();
  const pathApi = pathFor(platform);
  if (!configuredCommand)
    throw new Error("CONTINUATION_ACP_COMMAND is required for map local-continuation-acp");
  if (!pathApi.isAbsolute(configuredCommand))
    throw new Error("CONTINUATION_ACP_COMMAND must be an absolute path");
  if (!cwd || !pathApi.isAbsolute(cwd)) {
    throw new Error(
      "MAGISTRAL_CONTINUATION_ACP_WORKSPACE must be an absolute path to an isolated public directory"
    );
  }
  if (!tier) throw new Error("MAGISTRAL_CONTINUATION_ACP_TIER must not be empty");

  return [
    {
      id: "local-continuation-acp",
      adapter: "acp_stdio",
      command: configuredCommand,
      args: [],
      cwd,
      model: "continuation-any-resolver",
      tier,
      blueprint_id: "public-guide",
      // Always the last resort: lowest weight among fallback nodes so
      // vendor-backed providers are tried first whenever they work.
      weight: 0,
      prompt_timeout_ms: boundedTimeout(env.MAGISTRAL_CONTINUATION_ACP_TIMEOUT_MS, 900_000),
      env: createAcpEnvironment(env),
    },
  ];
}

function createAcpEnvironment(env) {
  const passthrough = {};
  if (env.CONTINUATION_ACP_POLL_MS)
    passthrough.CONTINUATION_ACP_POLL_MS = env.CONTINUATION_ACP_POLL_MS;
  if (env.CONTINUATION_ACP_TIMEOUT_MS)
    passthrough.CONTINUATION_ACP_TIMEOUT_MS = env.CONTINUATION_ACP_TIMEOUT_MS;
  if (env.CONTINUATION_ACP_KIND) passthrough.CONTINUATION_ACP_KIND = env.CONTINUATION_ACP_KIND;
  // The server shells out to `cogentia continuation ...`, which needs to
  // find a .cogentia.json registry -- without this, every emit/inspect
  // call fails with "No .cogentia.json found" (a real gap found live on
  // fracta2, not just a test wrinkle: production has no default registry
  // location for a non-interactive process with no HOME-based lookup hit).
  if (env.COGENTIA_REGISTRY) passthrough.COGENTIA_REGISTRY = env.COGENTIA_REGISTRY;
  if (String(env.MAGISTRAL_CONTINUATION_ACP_INHERIT_PROXY || "") === "1") return passthrough;
  return {
    ...passthrough,
    HTTP_PROXY: "",
    HTTPS_PROXY: "",
    ALL_PROXY: "",
    http_proxy: "",
    https_proxy: "",
    all_proxy: "",
    NO_PROXY: "*",
    no_proxy: "*",
  };
}

function pathFor(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function boundedTimeout(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(5_000, Math.min(24 * 60 * 60_000, numeric)) : fallback;
}

// Named export stays testable without requiring a local cogentia checkout.
export default process.env.CONTINUATION_ACP_COMMAND ? createLocalContinuationAcpMap() : [];
