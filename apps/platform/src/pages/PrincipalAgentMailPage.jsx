import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AuthModal from "../components/common/AuthModal";
import { useSupabase } from "../contexts/SupabaseContext";

async function mailRequest(route, token, body, signal) {
  const response = await fetch("https://cogentia.fractavolta.com/cop/agent/mail-api/" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: "Bearer " + token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
    signal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) {
    const error = new Error(result.error || "mail_unavailable");
    error.requestId = response.headers.get("x-request-id");
    throw error;
  }
  return result;
}

function describe(error) {
  const message =
    {
      principal_denied: "Cette session ne donne pas accès aux boîtes de John.",
      session_required: "Votre session a expiré. Reconnectez-vous à John.",
      origin_denied: "Cette page ne peut pas accéder au service.",
    }[error.message] || "La messagerie est temporairement indisponible.";
  return message + (error.requestId ? " Référence " + error.requestId + "." : "");
}

export default function PrincipalAgentMailPage() {
  const { session, loading } = useSupabase();
  const isJhn =
    typeof window !== "undefined" && window.location.origin === "https://jhn.baronsmariani.org";
  const token = isJhn ? session?.access_token : null;
  const [showAuth, setShowAuth] = useState(false);
  const [boxes, setBoxes] = useState([]);
  const [address, setAddress] = useState("");
  const [messages, setMessages] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requests = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    setBoxes([]);
    setAddress("");
    setMessages(null);
    setError("");
    setBusy(false);
    if (token) {
      setBusy(true);
      mailRequest("boxes", token, undefined, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setBoxes(result.boxes || []);
          setAddress(result.boxes?.[0]?.address || "");
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(describe(e));
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    }
    return () => controller.abort();
  }, [token]);

  async function read(event) {
    event.preventDefault();
    if (!token || !address || busy) return;
    const controller = requests.current;
    setBusy(true);
    setError("");
    setMessages(null);
    try {
      const result = await mailRequest("receive", token, { address }, controller.signal);
      if (!controller.signal.aborted) setMessages(result.messages || []);
    } catch (e) {
      if (!controller.signal.aborted) setError(describe(e));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!isJhn)
    return (
      <p>
        Cette messagerie est disponible sur{" "}
        <a href="https://jhn.baronsmariani.org/cop/agent/mail">John</a>.
      </p>
    );

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-slate-100">
      <Link to="/" className="text-emerald-400 hover:underline">
        Retour à John
      </Link>
      <h1 className="text-3xl font-semibold">Messagerie de John</h1>
      <p className="text-slate-300">
        Consultez les boîtes privées de John et de ses agents autorisés.
      </p>
      {loading ? (
        <p role="status">Vérification de la session…</p>
      ) : !token ? (
        <button
          type="button"
          className="rounded-lg bg-emerald-600 px-4 py-2 text-white"
          onClick={() => setShowAuth(true)}
        >
          Se connecter à John
        </button>
      ) : (
        <section className="space-y-4">
          <p className="text-sm text-slate-300">Session ouverte · {session.user?.email}</p>
          <form onSubmit={read} className="space-y-3">
            <label className="block">
              Boîte
              <select
                className="mt-1 block w-full rounded border border-slate-600 bg-slate-900 p-2"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setMessages(null);
                }}
              >
                {boxes.map((box) => (
                  <option key={box.address} value={box.address}>
                    {box.label} · {box.address}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={busy || !address}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-white disabled:opacity-50"
            >
              {busy ? "Chargement…" : "Lire les messages"}
            </button>
          </form>
          {!busy && !error && !boxes.length ? <p>Aucune boîte disponible.</p> : null}
          {messages?.length === 0 ? <p>La boîte est vide.</p> : null}
          {messages?.map((message, i) => (
            <article key={message.id || i} className="space-y-2 border-t border-slate-700 py-4">
              <h2 className="text-lg font-semibold">{message.subject || "(Sans objet)"}</h2>
              <p className="text-sm text-slate-300">
                {(message.from || [])
                  .map((x) => (x.name ? x.name + " <" + x.email + ">" : x.email))
                  .join(", ")}
                {message.receivedAt ? " · " + message.receivedAt : ""}
              </p>
              <pre className="whitespace-pre-wrap break-words font-sans">{message.text || ""}</pre>
            </article>
          ))}
        </section>
      )}
      {error ? (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      ) : null}
      {showAuth && !token ? (
        <AuthModal
          showAnonymous={false}
          onClose={() => setShowAuth(false)}
          onSuccess={() => setShowAuth(false)}
        />
      ) : null}
    </main>
  );
}
