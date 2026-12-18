const base = "/api/cop/principal-consent/work-observation";
const packetPattern =
  /^packet:pkt-mcp-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export async function readNasaWorkObservation({
  token,
  packetRef = null,
  notebook = null,
  signal,
  fetchImpl = fetch,
} = {}) {
  if (!token) throw Error("principal_session_required");
  const suffix = packetRef ? packetPattern.exec(packetRef)?.[1] : null;
  if (packetRef && !suffix) throw Error("invalid_packet_reference");
  if (
    notebook !== null &&
    (packetRef || !["orders", "work", "results", "judgment"].includes(notebook))
  )
    throw Error("invalid_work_notebook");
  const response = await fetchImpl(
    base + (suffix ? "-" + suffix : "") + (notebook ? "?notebook=" + notebook : ""),
    {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      signal,
      cache: "no-store",
    }
  );
  if (!response.ok) throw Error("work_observation_http_" + response.status);
  const view = await response.json();
  if (view?.schema !== "cogentia.nasa.work/v1" || !Array.isArray(view.items))
    throw Error("work_observation_invalid");
  if (notebook && view.notebook !== notebook) throw Error("work_observation_notebook_mismatch");
  if (packetRef && (view.items.length > 1 || view.items.some((x) => x.packet_ref !== packetRef)))
    throw Error("work_observation_reference_mismatch");
  return view;
}

export async function submitNasaJudgment({
  token,
  continuation_id,
  revision,
  decision,
  reason,
  fetchImpl = fetch,
} = {}) {
  if (!token) throw Error("principal_session_required");
  if (
    !/^ctn_[A-Za-z0-9_-]{4,150}$/.test(continuation_id || "") ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof decision !== "string" ||
    !decision.trim() ||
    typeof reason !== "string" ||
    !reason.trim()
  )
    throw Error("invalid_judgment_response");
  const response = await fetchImpl("/api/cop/principal-consent/judgment-response", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ continuation_id, revision, decision, reason }),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok || result?.ok !== true)
    throw Error(result?.status || result?.error || "judgment_response_http_" + response.status);
  if (
    result.continuation_id !== continuation_id ||
    result.result_ref !== "continuation:" + continuation_id + "/resolution"
  )
    throw Error("judgment_response_reference_mismatch");
  return result;
}
