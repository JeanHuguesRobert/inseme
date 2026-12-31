const prefix = "/api/propositions";
const tallyPrefix = "/api/tally/";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const isKudocracyPath = (path) =>
  path === prefix || path.startsWith(prefix + "/") || path.startsWith(tallyPrefix);
export function createKudocracyStore(database, serviceKey, fetcher = fetch) {
  if (!serviceKey) return null;
  if (!serviceKey.startsWith("sb_secret_")) {
    let role;
    try {
      role = JSON.parse(Buffer.from(serviceKey.split(".")[1], "base64url")).role;
    } catch {}
    if (role !== "service_role") throw new Error("invalid_kudocracy_service_key");
  }
  const headers = {
    apikey: serviceKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (serviceKey.startsWith("eyJ")) headers.Authorization = "Bearer " + serviceKey;
  return async (instance, id = null) => {
    const response = await fetcher(
      new URL("/rest/v1/rpc/kudocracy_public_propositions", database.supabaseUrl),
      {
        method: "POST",
        headers,
        body: JSON.stringify({ p_instance: instance, p_proposition: id }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!response.ok) throw new Error("kudocracy_unavailable");
    return response.json();
  };
}
export async function handleCivicKudocracy(request, binding, store) {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const path = new URL(request.url).pathname;
  const tally = path.startsWith(tallyPrefix);
  const rawId = tally
    ? path.slice(tallyPrefix.length)
    : path === prefix
      ? null
      : path.slice(prefix.length + 1);
  if (rawId !== null && !uuid.test(rawId)) return json({ error: "not_found" }, 404);
  if (!store) return json({ error: "kudocracy_unavailable" }, 503);
  try {
    const rows = await store(binding.instanceId, rawId);
    if (
      !Array.isArray(rows) ||
      rows.some(
        (row) =>
          row.instance_id !== binding.instanceId ||
          row.tally?.instance_id !== binding.instanceId ||
          row.tally?.proposition_id !== row.id ||
          row.tally?.authoritative !== false ||
          (row.status ?? row.historical_status) !== "active"
      )
    )
      throw new Error("invalid_kudocracy_projection");
    if (rawId === null) return json(rows);
    if (rows.length === 0) return json({ error: "not_found" }, 404);
    if (rows.length !== 1 || rows[0].id.toLowerCase() !== rawId.toLowerCase())
      throw new Error("invalid_kudocracy_projection");
    return json(tally ? rows[0].tally : rows[0]);
  } catch {
    return json({ error: "kudocracy_unavailable" }, 503);
  }
}
