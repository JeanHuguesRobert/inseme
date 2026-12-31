import { validateResponses } from "./consultationValidation.js";
export { validateResponses };

// Same-origin transport only. No direct access to the shared Supabase tables.
const base = "/api/consultations";
const consultations = new Map();
async function request(path = "", body, bearer) {
  const result = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined
      ? {}
      : {
          headers: {
            "Content-Type": "application/json",
            ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
          },
          body: JSON.stringify(body),
        }),
    cache: "no-store",
  });
  const value = await result.json();
  if (!result.ok) {
    const failure = new Error(value?.error || "consultations_unavailable");
    failure.status = result.status;
    throw failure;
  }
  return value;
}
const remember = (c) => (consultations.set(c.id, c), c);
const pathOf = (id) => {
  const c = consultations.get(id);
  if (!c) throw new Error("consultation_not_loaded");
  return "/" + encodeURIComponent(c.slug);
};
function tokenOf(id, create = true) {
  const key = "civic_consultation_token:" + id;
  let value = localStorage.getItem(key);
  if (!value && create) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}
export async function getConsultationBySlug(slug) {
  try {
    return remember(await request("/" + encodeURIComponent(slug)));
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
export async function getActiveConsultations() {
  const rows = await request();
  return rows.map(remember);
}
export function isConsultationOpen(c) {
  const now = Date.now();
  return (
    !!c &&
    c.status === "active" &&
    Date.parse(c.starts_at) <= now &&
    (!c.ends_at || Date.parse(c.ends_at) >= now)
  );
}
export async function submitConsultationResponse(id, responses, { bearer } = {}) {
  try {
    const c = consultations.get(id);
    const receipt = await request(
      pathOf(id) + "/submit",
      {
        ...(c.participation === "qualified" ? {} : { token: tokenOf(id) }),
        schemaVersion: c.schema_version,
        responses,
      },
      bearer
    );
    return { success: true, data: receipt };
  } catch (e) {
    return { success: false, error: e.message === "response_conflict" ? "duplicate" : e.message };
  }
}
export function personalConsultationBearer(session) {
  return session?.access_token &&
    session.user?.id &&
    !session.user.is_anonymous &&
    session.user.email?.toLowerCase() !== "anonymous@lepp.com"
    ? session.access_token
    : null;
}
export async function getOwnConsultationResponse(id, { bearer } = {}) {
  const c = consultations.get(id);
  if (c?.participation === "qualified" && !bearer) return null;
  const token = c?.participation === "qualified" ? null : tokenOf(id, false);
  if (!token && c?.participation !== "qualified") return null;
  try {
    return await request(
      pathOf(id) + "/response",
      c?.participation === "qualified" ? {} : { token },
      bearer
    );
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
export async function hasAlreadyResponded(id, options) {
  return !!(await getOwnConsultationResponse(id, options));
}
export async function getConsultationStats(id) {
  return request(pathOf(id) + "/results");
}
export async function getFederatedConsultationStats(id) {
  try {
    return await request(pathOf(id) + "/federated-results");
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
export const calculateResponseStats = getConsultationStats;
