/** Transitional HTTP adapter of the generic Inseme Platform.
 * One runtime for hosted civic instances; converge with Platform's common handlers.
 * This is not a separate civic application or a new tenancy authority.
 */
import { createServer } from "node:http";
import { Readable } from "node:stream";
import {
  createConsultationStore,
  handleCivicConsultations,
  isConsultationPath,
} from "./pertitellu-consultations.mjs";
import { observeCivicStartup } from "./civic-source-observation.mjs";
export { observeCivicStartup } from "./civic-source-observation.mjs";
import { handlePublicCorteWiki } from "./pertitellu-wiki.mjs";
import { createCivicOpheliaClient, handleCivicOphelia, isOpheliaPath } from "./civic-ophelia.mjs";
import { createKudocracyStore, handleCivicKudocracy, isKudocracyPath } from "./civic-kudocracy.mjs";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { CIVIC_ORIGINS } from "../../../packages/cop-host/src/lib/instanceResolver.js";

export function validatePublicDatabase(database) {
  const url = new URL(database.supabaseUrl);
  const key = database.supabaseAnonKey;
  if (url.protocol !== "https:" || url.pathname !== "/" || url.username || url.password) {
    throw new Error("invalid_public_database_url");
  }
  if (key.startsWith("sb_publishable_")) return;
  const jwt = JSON.parse(Buffer.from(key.split(".")[1] || "", "base64url").toString("utf8"));
  if (jwt.role !== "anon") throw new Error("public_anon_key_required");
}

export async function readCivicBinding(host, database, fetcher = fetch) {
  // The exact canonical FQDN is a registry alias, not a compiled tenant ID.
  // Caddy still controls which domains reach the public service.
  if (typeof host !== "string" || !/^[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/.test(host)) return null;
  validatePublicDatabase(database);
  const headers = {
    apikey: database.supabaseAnonKey,
    Accept: "application/json",
  };
  if (database.supabaseAnonKey.startsWith("eyJ")) {
    headers.Authorization = "Bearer " + database.supabaseAnonKey;
  }
  async function rows(table, params) {
    const url = new URL("/rest/v1/" + table, database.supabaseUrl);
    url.search = new URLSearchParams(params).toString();
    const response = await fetcher(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("registry_unavailable");
    const result = await response.json();
    if (!Array.isArray(result)) throw new Error("registry_unavailable");
    return result;
  }
  const aliases = await rows("instance_aliases", { select: "instance_id", alias: "eq." + host });
  if (aliases.length === 0) return null;
  const id = aliases[0]?.instance_id;
  if (aliases.length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || ""))
    throw new Error("civic_binding_mismatch");
  const [instances, config] = await Promise.all([
    rows("instances", {
      select:
        "id,canonical_slug,display_name,bot_name,subject_ref,subject_root_ref,subject_kind,deployment_kind,status,metadata",
      id: "eq." + id,
    }),
    rows("instance_config", {
      select: "key,value",
      instance_id: "eq." + id,
      key: "in.(community_name,app_url,canonical_url,subdomain,deployment_kind,application_profile)",
      is_public: "eq.true",
      is_secret: "eq.false",
    }),
  ]);
  const row = instances[0];
  const canonicalUrl = "https://" + host;
  if (instances.length !== 1 || row.id !== id) throw new Error("civic_binding_mismatch");
  // A personal/documentary/archived row or a historical alias cannot mount a
  // civic application. A canonical URL is also verified against instance_config.
  if (
    row.subject_kind !== "collective" || row.deployment_kind !== "civic" ||
    row.metadata?.documentary_only === true || row.status === "archived" ||
    row.metadata?.canonical_url !== canonicalUrl
  ) return null;
  const wanted = {
    community_name: row.display_name,
    app_url: canonicalUrl,
    canonical_url: canonicalUrl,
    subdomain: row.canonical_slug,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  };
  const observed = Object.fromEntries(config.map((item) => [item.key, item.value]));
  const nonempty = value => typeof value === "string" && value.trim().length > 0;
  if (
    ![row.canonical_slug,row.display_name,row.subject_ref,row.subject_root_ref].every(nonempty) ||
    !["provisional","claimed","autonomous","active"].includes(row.status) ||
    config.length !== Object.keys(wanted).length ||
    Object.entries(wanted).some(([key, value]) => observed[key] !== value)
  ) throw new Error("civic_binding_mismatch");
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

export async function handleCivicPlatformRequest(
  request,
  database,
  fetcher = fetch,
  startup,
  portfolio
) {
  const url = new URL(request.url);
  const host = url.hostname;
  const expected = Object.hasOwn(CIVIC_ORIGINS, host) ? CIVIC_ORIGINS[host] : null;
  const health = ["/health", "/api/health", "/api/pertitellu/health"].includes(url.pathname);
  // Only legacy feature routing still depends on the currently enrolled
  // public sites. Identity and health are already generic registry lookups.
  if (!expected && !health && url.pathname !== "/api/instance" && !isConsultationPath(url.pathname) && !isKudocracyPath(url.pathname))
    return Response.json({ error: "unknown_civic_host" }, { status: 404 });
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
  if (isOpheliaPath(url.pathname)) {
    if (request.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    try {
      const binding = await readCivicBinding(host, database, fetcher);
      if (!binding) throw new Error("unknown_civic_host");
      return handleCivicOphelia(request, binding, database.ophelia);
    } catch {
      return Response.json({ success: false, error: "civic_binding_unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  if (isKudocracyPath(url.pathname)) {
    try {
      const binding = await readCivicBinding(host, database, fetcher);
      if (!binding) return Response.json({ error: "unknown_civic_host" }, { status: 404 });
      return handleCivicKudocracy(request, binding, database.kudocracy);
    } catch {
      return Response.json({ error: "civic_binding_unavailable" }, { status: 503 });
    }
  }
  if (isConsultationPath(url.pathname)) {
    try {
      const binding = await readCivicBinding(host, database, fetcher);
      if (!binding) return Response.json({error:"unknown_civic_host"},{status:404});
      return handleCivicConsultations(request, binding, database.consultations, fetcher);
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
  if (!health && url.pathname !== "/api/instance") {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  try {
    const binding = await readCivicBinding(host, database, fetcher);
    if (!binding) {
      if (!expected) return Response.json({ error: "unknown_civic_host" }, { status: 404 });
      throw new Error("civic_binding_unavailable");
    }
    if (health)
      return Response.json({
        ok: true,
        service: binding.subdomain,
        identity_ready: true,
        ...(startup !== undefined ? { source_at_startup: startup } : {}),
      });
    return Response.json(binding, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      {
        error: "civic_binding_unavailable",
        identity_ready: false,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export const civicPlatformHttpService = {
  id: "civic-platform",
  mounts: [
    "/api/pertitellu",
    "/api/health",
    "/api/instance",
    "/api/civic/portfolio",
    "/wiki",
    "/api/consultations",
    "/api/propositions",
    "/api/tally",
    "/api/ophelia",
    "/api/chat-stream",
  ],
  handle: handleCivicPlatformRequest,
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

// The hosted runtime already has a private dotenv authority on Fracta2.
// Read just the matched project's service credential at startup, without
// sourcing the file, exporting its other entries, or changing the unit.
export async function readCivicServiceKey(database, {
  env = process.env,
  readAuthority = () => readFile(new URL("../../../.env", import.meta.url), "utf8"),
} = {}) {
  const expected = new URL(database.supabaseUrl).origin;
  if (env.SUPABASE_SERVICE_ROLE_KEY) {
    if (env.SUPABASE_URL && new URL(env.SUPABASE_URL).origin !== expected)
      throw new Error("civic_service_project_mismatch");
    return env.SUPABASE_SERVICE_ROLE_KEY;
  }
  let source;
  try { source = parseEnv(await readAuthority()); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error("civic_service_authority_unavailable");
  }
  if (!source.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (!source.SUPABASE_URL || new URL(source.SUPABASE_URL).origin !== expected)
    throw new Error("civic_service_project_mismatch");
  return source.SUPABASE_SERVICE_ROLE_KEY;
}

export async function startCivicPlatformServer() {
  const startup = observeCivicStartup();
  const database = await publicCivicDatabase();
  database.ophelia = createCivicOpheliaClient();
  let serviceKey;
  try { serviceKey = await readCivicServiceKey(database); }
  catch { console.error("Civic database service authority unavailable"); }
  try {
    database.consultations = createConsultationStore(
      database,
      serviceKey
    );
  } catch {
    console.error("Consultation store configuration unavailable");
  }
  try {
    database.kudocracy = createKudocracyStore(database, serviceKey);
  } catch {
    console.error("Kudocracy store configuration unavailable");
  }
  const port = Number(process.env.PERTITELLU_PORT || "8893");
  return createServer(async (req, res) => {
    try {
      // The loopback server accepts the exact Host preserved by Caddy only.
      const method = req.method || "GET";
      const headers = new Headers();
      if (req.headers["content-type"]) headers.set("Content-Type", req.headers["content-type"]);
      if ((req.url?.split("?")[0] === "/api/civic/portfolio" || isConsultationPath(req.url?.split("?")[0] || "")) && req.headers.authorization)
        headers.set("Authorization", req.headers.authorization);
      const request = new Request("http://" + req.headers.host + req.url, {
        method,
        headers,
        ...(["GET", "HEAD"].includes(method) ? {} : { body: Readable.toWeb(req), duplex: "half" }),
      });
      const response = await handleCivicPlatformRequest(request, database, fetch, startup);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(400).end();
    }
  }).listen(port, "127.0.0.1");
}

if (import.meta.main) await startCivicPlatformServer();
