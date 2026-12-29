/** Shared civic HTTP adapter: verified identity, Wiki and scoped consultations. */
import { createServer } from "node:http";
import { Readable } from "node:stream";
import {
  createConsultationStore,
  handleCivicConsultations,
  isConsultationPath,
} from "./pertitellu-consultations.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { handlePublicCorteWiki } from "./pertitellu-wiki.mjs";
import { readFile } from "node:fs/promises";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";

type PublicDatabase = { supabaseUrl: string; supabaseAnonKey: string };
type CivicDatabase = PublicDatabase & {
  consultations?: ReturnType<typeof createConsultationStore>;
};

export function validatePublicDatabase(database: PublicDatabase) {
  const url = new URL(database.supabaseUrl);
  const key = database.supabaseAnonKey;
  if (url.protocol !== "https:" || url.pathname !== "/" || url.username || url.password) {
    throw new Error("invalid_public_database_url");
  }
  if (key.startsWith("sb_publishable_")) return;
  const jwt = JSON.parse(Buffer.from(key.split(".")[1] || "", "base64url").toString("utf8"));
  if (jwt.role !== "anon") throw new Error("public_anon_key_required");
}

export async function readCivicBinding(host: string, database: PublicDatabase, fetcher = fetch) {
  const expected = Object.hasOwn(CIVIC_ORIGINS, host) ? CIVIC_ORIGINS[host] : null;
  if (!expected) return null;
  validatePublicDatabase(database);
  const headers: Record<string, string> = {
    apikey: database.supabaseAnonKey,
    Accept: "application/json",
  };
  if (database.supabaseAnonKey.startsWith("eyJ")) {
    headers.Authorization = "Bearer " + database.supabaseAnonKey;
  }
  async function rows(table: string, params: Record<string, string>) {
    const url = new URL("/rest/v1/" + table, database.supabaseUrl);
    url.search = new URLSearchParams(params).toString();
    const response = await fetcher(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("registry_unavailable");
    const result = await response.json();
    if (!Array.isArray(result)) throw new Error("registry_unavailable");
    return result;
  }
  const [instances, aliases, config] = await Promise.all([
    rows("instances", {
      select:
        "id,canonical_slug,display_name,bot_name,subject_ref,subject_root_ref,subject_kind,deployment_kind,metadata",
      id: "eq." + expected.instanceId,
    }),
    rows("instance_aliases", { select: "instance_id", alias: "eq." + host }),
    rows("instance_config", {
      select: "key,value",
      instance_id: "eq." + expected.instanceId,
      key: "in.(community_name,app_url,canonical_url,subdomain,deployment_kind,application_profile)",
      is_public: "eq.true",
      is_secret: "eq.false",
    }),
  ]);
  const row = instances[0];
  const canonicalUrl = "https://" + host;
  const wanted = {
    community_name: expected.displayName,
    app_url: canonicalUrl,
    canonical_url: canonicalUrl,
    subdomain: expected.slug,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  const observed = Object.fromEntries(config.map((item) => [item.key, item.value]));
  if (
    instances.length !== 1 ||
    aliases.length !== 1 ||
    row.id !== expected.instanceId ||
    aliases[0].instance_id !== row.id ||
    row.canonical_slug !== expected.slug ||
    row.display_name !== expected.displayName ||
    row.subject_ref !== expected.subject ||
    row.subject_kind !== "collective" ||
    row.deployment_kind !== "civic" ||
    row.metadata?.canonical_url !== canonicalUrl ||
    row.metadata?.documentary_only === true ||
    Object.entries(wanted).some(([key, value]) => observed[key] !== value)
  )
    throw new Error("civic_binding_mismatch");
  return {
    isConfigured: true,
    isDefault: false,
    subdomain: row.canonical_slug,
    displayName: row.display_name,
    botName: row.bot_name,
    instanceId: row.id,
    supabaseUrl: database.supabaseUrl,
    supabaseAnonKey: database.supabaseAnonKey,
    metadata: {
      instance_id: row.id,
      subject_ref: row.subject_ref,
      subject_root_ref: row.subject_root_ref,
      deployment_kind: "civic",
      application_profile: "civic-platform",
      canonical_url: canonicalUrl,
    },
  };
}

// Observation only: do not advertise an unpublished or dirty source as loaded.
export function observeCivicStartup(root = fileURLToPath(new URL("../../..", import.meta.url))) {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 5000,
    }).trim();
  try {
    const revision = git("rev-parse", "HEAD");
    if (
      !/^[a-f0-9]{40}$/.test(revision) ||
      git("branch", "--show-current") !== "main" ||
      git("rev-parse", "refs/remotes/origin/main") !== revision ||
      git("status", "--porcelain=v1", "--untracked-files=all") ||
      git("rev-parse", "HEAD") !== revision
    )
      return null;
    return { inseme: { branch: "main", revision, dirty: false } };
  } catch {
    return null;
  }
}

type CivicStartup = ReturnType<typeof observeCivicStartup>;

export async function handlePertitelluRequest(
  request: Request,
  database: CivicDatabase,
  fetcher = fetch,
  startup?: CivicStartup,
  portfolio?: (request: Request) => Promise<Response>
): Promise<Response> {
  const url = new URL(request.url);
  const host = url.hostname;
  const expected = Object.hasOwn(CIVIC_ORIGINS, host) ? CIVIC_ORIGINS[host] : null;
  if (!expected) return Response.json({ error: "unknown_civic_host" }, { status: 404 });
  if (url.pathname === "/api/civic/portfolio") {
    // No implicit storage or credentials from the host. #32/#207 supply
    // the same situated COP/Git sources when the actual host binds them.
    if (request.method !== "GET")
      return Response.json({ error: "method_not_allowed" }, { status: 405 });
    return portfolio
      ? portfolio(request)
      : Response.json(
          { error: "portfolio_source_unavailable" },
          { status: 503, headers: { "Cache-Control": "private, no-store" } }
        );
  }
  if (isConsultationPath(url.pathname)) {
    try {
      const binding = await readCivicBinding(host, database, fetcher);
      if (!binding) throw new Error("unknown_civic_host");
      return handleCivicConsultations(request, binding, database.consultations);
    } catch {
      return Response.json(
        { error: "civic_binding_unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
  }
  if (request.method !== "GET")
    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  if (url.pathname === "/wiki" || url.pathname.startsWith("/wiki/")) {
    if (expected.slug !== "pertitellu-corte")
      return Response.json({ error: "not_found" }, { status: 404 });
    return handlePublicCorteWiki(url);
  }
  const health = ["/health", "/api/health", "/api/pertitellu/health"].includes(url.pathname);
  if (!health && url.pathname !== "/api/instance") {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  try {
    const binding = await readCivicBinding(host, database, fetcher);
    if (!binding) throw new Error("unknown_civic_host");
    if (health)
      return Response.json({
        ok: true,
        service: expected.slug,
        mode: "identity-preview",
        identity_ready: true,
        backend_ready: false,
        ...(startup !== undefined ? { source_at_startup: startup } : {}),
      });
    return Response.json(binding, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      {
        error: "civic_binding_unavailable",
        identity_ready: false,
        backend_ready: false,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export const pertitelluHttpService = {
  id: "pertitellu-corte",
  mounts: ["/api/pertitellu", "/api/health", "/api/instance", "/api/civic/portfolio", "/wiki", "/api/consultations"],
  handle: handlePertitelluRequest,
};

export async function publicCivicDatabase() {
  // Read only the published URL and anon key of the shared host; no instance
  // identity or service-role credentials are inherited from this source.
  const source = JSON.parse(
    await readFile(new URL("../instances/pertitellu-corte.json", import.meta.url), "utf8")
  );
  const database = {
    supabaseUrl: source.supabase_url,
    supabaseAnonKey: source.supabase_anon_key,
  };
  validatePublicDatabase(database);
  return database;
}

if (import.meta.main) {
  const startup = observeCivicStartup();
  const database: CivicDatabase = await publicCivicDatabase();
  try {
    database.consultations = createConsultationStore(
      database,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
  } catch {
    console.error("Consultation store configuration unavailable");
  }
  const port = Number(process.env.PERTITELLU_PORT || "8893");
  createServer(async (req, res) => {
    try {
      // The loopback server accepts the exact Host preserved by Caddy only.
      const method = req.method || "GET";
      const headers = new Headers();
      if (req.headers["content-type"]) headers.set("Content-Type", req.headers["content-type"]);
      if (req.url?.split("?")[0] === "/api/civic/portfolio" && req.headers.authorization) headers.set("Authorization", req.headers.authorization);
      const request = new Request("http://" + req.headers.host + req.url, {
        method,
        headers,
        ...(["GET", "HEAD"].includes(method) ? {} : { body: Readable.toWeb(req), duplex: "half" }),
      } as RequestInit);
      const response = await handlePertitelluRequest(request, database, fetch, startup);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(400).end();
    }
  }).listen(port, "127.0.0.1");
}
