import { validateResponses } from "../../../packages/brique-communes/src/lib/consultationValidation.js";

import { readCivicAttribution } from "../../../packages/cop-host/src/lib/civicAttribution.js";

const prefix = "/api/consultations";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slug = /^[a-z0-9][a-z0-9-]{0,127}$/;
const maxBody = 64 * 1024;
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (code, status) => json({ error: code }, status);
export const isConsultationPath = (path) => path === prefix || path.startsWith(prefix + "/");

export function createConsultationStore(database, serviceKey, fetcher = fetch) {
  if (!serviceKey) return null;
  // A separate server-only credential; never expose it through /api/instance.
  if (!serviceKey.startsWith("sb_secret_")) {
    let role;
    try { role = JSON.parse(Buffer.from(serviceKey.split(".")[1], "base64url")).role; } catch {}
    if (role !== "service_role") throw new Error("invalid_consultation_service_key");
  }
  const headers = { apikey: serviceKey, Accept: "application/json" };
  if (serviceKey.startsWith("eyJ")) headers.Authorization = "Bearer " + serviceKey;
  async function call(path, params, body) {
    const url = new URL("/rest/v1/" + path, database.supabaseUrl);
    if (params) url.search = new URLSearchParams(params).toString();
    const response = await fetcher(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      let detail;
      try { detail = await response.json(); } catch {}
      const failure = new Error("consultation_store_unavailable");
      if (detail?.code === "42501" && detail.message === "situated_membership_required") failure.code = detail.message;
      if (detail?.code === "23505" && detail.message === "response_conflict") failure.code = "response_conflict";
      if (detail?.code === "22023" && ["consultation_not_available","consultation_not_open"].includes(detail.message)) failure.code = detail.message;
      throw failure;
    }
    return response.json();
  }
  const rpc = (name, body) => call("rpc/" + name, null, body);
  return {
    // Trusted publisher-side operations only. The public HTTP handler does not
    // grant publication rights from a membership or the host service key.
    manage: (instance, id, action, revision = null, definition = null) =>
      rpc("consultation_manage", { p_instance:instance,p_id:id,p_action:action,p_revision:revision,p_definition:definition }),
    list: (instance) => call("consultations", {
      select: "id,slug,title,description,scope,participation,status,starts_at,ends_at,schema_version",
      instance_id: "eq." + instance, status: "in.(active,closed)", order: "created_at.desc",
    }),
    get: (instance, name) => rpc("consultation_scoped_get", { p_instance: instance, p_slug: name }),
    results: (instance, id) => rpc("consultation_scoped_results", { p_instance: instance, p_consultation: id }),
    federatedResults: (instance,id) => rpc("consultation_federated_results", {p_instance:instance,p_consultation:id}),
    shareAggregates: (sourceInstance,source,localInstance,local,status) =>
      rpc("consultation_share_aggregates",{p_source_instance:sourceInstance,p_source:source,
        p_local_instance:localInstance,p_local:local,p_status:status}),
    own: (instance, id, token) => rpc("consultation_open_response", { p_instance: instance, p_consultation: id, p_session: token }),
    accountResponse: (instance,id,account) => rpc("consultation_account_response", { p_instance:instance,p_consultation:id,p_account:account }),
    memberSubmit: (instance,id,version,account,attribution,responses) => rpc("consultation_member_submit", { p_instance:instance,p_consultation:id,p_version:version,p_account:account,p_attribution:attribution,p_responses:responses }),
    submit: (instance, id, version, token, responses) => rpc("consultation_open_submit", {
      p_instance: instance, p_consultation: id, p_version: version, p_session: token, p_responses: responses,
    }),
  };
}

async function bodyOf(request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

// Verify the human account using the existing Auth project, then use the
// existing #30 attribution contract for submission. Never trust body identity.
async function personalAccount(request, binding, fetcher) {
  const bearer = /^Bearer ([^\s]+)$/.exec(request.headers.get("Authorization") || "")?.[1];
  if (!bearer) return null;
  const response = await fetcher(new URL("/auth/v1/user", binding.supabaseUrl), {
    headers: { apikey: binding.supabaseAnonKey, Authorization: "Bearer " + bearer },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("account_unavailable");
  const user = await response.json();
  // Auth has verified the JWT. Its signed claims, not user_metadata, determine delegation.
  let claims;
  try { claims = JSON.parse(Buffer.from(bearer.split(".")[1],"base64url").toString("utf8")); }
  catch { return null; }
  if (!uuid.test(user.id ?? "") || claims.sub !== user.id || claims.client_id != null ||
      user.is_anonymous || String(claims.is_anonymous ?? false) !== "false" ||
      (user.email?.toLowerCase() === "anonymous@lepp.com" || claims.email?.toLowerCase() === "anonymous@lepp.com")) return null;
  return { id:user.id,bearer };
}

// The instance comes only from the verified host binding, never from a body,
// query parameter, arbitrary header or the browser's Supabase configuration.
export async function handleCivicConsultations(request, binding, store, identityFetch = fetch) {
  if (!store) return error("consultations_unavailable", 503);
  const instance = binding.instanceId;
  const path = new URL(request.url).pathname;
  const parts = path.slice(prefix.length).split("/").filter(Boolean);
  try {
    if (!parts.length) {
      if (request.method !== "GET") return error("method_not_allowed", 405);
      const rows = await store.list(instance);
      if (!Array.isArray(rows)) throw new Error("invalid_catalogue");
      return json(rows);
    }
    if (!slug.test(parts[0]) || parts.length > 2) return error("not_found", 404);
    const consultation = await store.get(instance, parts[0]);
    if (!consultation || consultation.instance_id !== instance) return error("not_found", 404);
    if (parts.length === 1) return request.method === "GET" ? json(consultation) : error("method_not_allowed", 405);
    if (parts[1] === "results" && request.method === "GET") {
      const results = await store.results(instance, consultation.id);
      return results ? json(results) : error("not_found", 404);
    }
    if (parts[1] === "federated-results" && request.method === "GET") {
      const results = await store.federatedResults(instance,consultation.id);
      return results ? json(results) : error("federation_not_configured",404);
    }
    if (!["response","submit"].includes(parts[1])) return error("not_found", 404);
    if (request.method !== "POST") return error("method_not_allowed", 405);
    const body = await bodyOf(request);
    if (!body) return error("invalid_request", 400);
    const qualified = consultation.participation === "qualified";
    if (qualified && consultation.schema?.qualification !== "active_situated_membership")
      return error("qualification_required", 403);
    let account = null;
    if (qualified) {
      account = await personalAccount(request,binding,identityFetch);
      if (!account) return error("personal_session_required",401);
    } else if (!uuid.test(body.token ?? "")) return error("invalid_request",400);
    if (parts[1] === "response") {
      const response = qualified
        ? await store.accountResponse(instance,consultation.id,account.id)
        : await store.own(instance, consultation.id, body.token);
      return response ? json(response) : error("response_not_found",404);
    }
    if (body.schemaVersion !== consultation.schema_version) return error("schema_version_mismatch",409);
    const validation = validateResponses(body.responses,consultation.schema);
    if (!validation.valid) return json({error:"invalid_response",fields:validation.errors},422);
    let id;
    if (qualified) {
      let attribution;
      try {
        attribution = await readCivicAttribution({ host:new URL(request.url).hostname,binding,bearer:account.bearer,fetcher:identityFetch });
      } catch (e) {
        if (e.message === "Active situated membership required") return error("situated_membership_required",403);
        throw e;
      }
      id = await store.memberSubmit(instance,consultation.id,body.schemaVersion,account.id,attribution,body.responses);
    } else {
      id = await store.submit(instance,consultation.id,body.schemaVersion,body.token,body.responses);
    }
    if (!uuid.test(id ?? "")) throw new Error("invalid_receipt");
    return json({ id });
  } catch (e) {
    if (e.code === "situated_membership_required") return error(e.code,403);
    if (e.code === "response_conflict") return error("response_conflict", 409);
    if (e.code === "consultation_not_open" || e.code === "consultation_not_available") return error(e.code, 409);
    return error("consultations_unavailable", 503);
  }
}
