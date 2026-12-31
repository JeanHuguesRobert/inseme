// Situated transport for the existing Ophélia Brique. Cogentia owns retrieval,
// Magistral owns synthesis, and COP owns admission. This bridge owns none of
// those decisions; it passes only the question and the validated host profile.
const paths = new Set(["/api/chat-stream", "/api/ophelia"]);
export const isOpheliaPath = path => paths.has(path);
const headers = { "Cache-Control": "no-store" };
const error = (status, code) => Response.json({ success: false, error: code }, { status, headers });

async function readQuestion(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("missing_question");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 65536) {
        await reader.cancel();
        throw Error("request_body_too_large");
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally { reader.releaseLock(); }
  const input = JSON.parse(body);
  const question = typeof input?.question === "string" ? input.question.trim() : "";
  if (!question) throw Error("missing_question");
  if (question.length > 1200) throw Error("question_too_large");
  return { question, disclosureConfirmed: input.cloudflare_disclosure_confirmed === true };
}

export function createCivicOpheliaClient({ fetchImpl = fetch } = {}) {
  return async ({ question, profile, disclosureConfirmed }) => {
    const response = await fetchImpl("http://127.0.0.1:8791/guide/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ question, profile, locale: "fr", ...(disclosureConfirmed ? { cloudflare_disclosure_confirmed: true } : {}) }),
      redirect: "error",
      signal: AbortSignal.timeout(disclosureConfirmed ? 100000 : 20000),
    });
    if (!response.ok) throw Error("ophelia_documentary_unavailable");
    return response.json();
  };
}

export async function handleCivicOphelia(request, binding, client) {
  if (request.method !== "POST") return error(405, "method_not_allowed");
  const profile = binding?.subdomain;
  // Only Corte currently has a qualified documentary manifest. Other civic
  // hosts do not inherit its corpus, the old Survey SQL, or John’s identity.
  if (profile !== "pertitellu-corte" || typeof client !== "function")
    return error(503, "ophelia_profile_unavailable");
  let input;
  try { input = await readQuestion(request); }
  catch (e) {
    const code = ["missing_question", "request_body_too_large", "question_too_large"].includes(e.message)
      ? e.message : "invalid_json";
    return error(code.endsWith("too_large") ? 413 : 400, code);
  }
  let result;
  try { result = await client({ ...input, profile }); }
  catch { return error(503, "ophelia_documentary_unavailable"); }
  // The trusted upstream checks the actual accounting receipt before projecting
  // a candidate. Keep the receipt and epistemic status through both old APIs.
  const synthesized = input.disclosureConfirmed && result?.mode === "cloudflare_resident" &&
    result.synthesis_available === true && result.epistemic_status === "candidate" &&
    /^cop:event:[a-f0-9-]{36}$/.test(result.inference?.receipt_ref || "") &&
    result.inference?.provider === "cloudflare_workers_free" &&
    typeof result.inference?.model === "string" &&
    ["neurons","prompt_tokens","completion_tokens","total_tokens"].every(k=>
      Number.isFinite(result.inference?.usage?.[k]) && result.inference.usage[k] >= 0);
  const documentary = result?.mode === "documentary_fallback" && result.synthesis_available === false;
  if (result?.ok !== true || result.service !== "ophelia" || (!documentary && !synthesized) ||
      typeof result.answer !== "string" || !Array.isArray(result.sources))
    return error(503, "ophelia_documentary_unavailable");
  if (new URL(request.url).pathname === "/api/chat-stream") {
    const links = synthesized ? "\n\nSources :\n" + result.sources.map(s=>`- [${s.source_id}](${s.url})`).join("\n") : "";
    return new Response(result.answer + links, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  return Response.json({ success: true, answer: result.answer, sources: result.sources,
    mode: result.mode, synthesis_available: synthesized, epistemic_status: result.epistemic_status,
    metadata: synthesized ? {provider:result.inference.provider,model:result.inference.model} : { provider: "documentary", model: null },
    ...(synthesized ? {inference:result.inference} : {}) }, { headers });
}
