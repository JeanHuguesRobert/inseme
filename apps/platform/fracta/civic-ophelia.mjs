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
  return question;
}

export function createCivicOpheliaClient({ fetchImpl = fetch } = {}) {
  return async ({ question, profile }) => {
    const response = await fetchImpl("http://127.0.0.1:8791/guide/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ question, profile, locale: "fr" }),
      redirect: "error",
      signal: AbortSignal.timeout(20000),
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
  let question;
  try { question = await readQuestion(request); }
  catch (e) {
    const code = ["missing_question", "request_body_too_large", "question_too_large"].includes(e.message)
      ? e.message : "invalid_json";
    return error(code.endsWith("too_large") ? 413 : 400, code);
  }
  let result;
  try { result = await client({ question, profile }); }
  catch { return error(503, "ophelia_documentary_unavailable"); }
  // No assertion of synthesis based on an HTTP success. The initial route is
  // documentary only; native inference will preserve its own receipt contract.
  if (result?.ok !== true || result.service !== "ophelia" ||
      result.mode !== "documentary_fallback" || result.synthesis_available !== false ||
      typeof result.answer !== "string" || !Array.isArray(result.sources))
    return error(503, "ophelia_documentary_unavailable");
  if (new URL(request.url).pathname === "/api/chat-stream")
    return new Response(result.answer, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  return Response.json({ success: true, answer: result.answer, sources: result.sources,
    mode: result.mode, synthesis_available: false, epistemic_status: result.epistemic_status,
    metadata: { provider: "documentary", model: null } }, { headers });
}
