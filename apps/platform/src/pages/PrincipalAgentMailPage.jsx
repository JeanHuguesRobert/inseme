import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { mailDispatchPresentation, mailThreadLink } from "./principalAgentMailPresentation";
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

function MailMessageBody({ text }) {
  const dispatch = mailDispatchPresentation(text);
  if (!dispatch)
    return <pre className="whitespace-pre-wrap break-words font-sans">{text || ""}</pre>;
  return (
    <div className="space-y-2">
      <p>John demande à son worker de lire le courrier associé à ce travail.</p>
      <ul className="space-y-1 break-words text-sm">
        <li>
          <Link className="text-emerald-400 hover:underline" to={mailThreadLink(dispatch.thread)}>
            Voir le travail
          </Link>
        </li>
        <li>
          <Link
            className="text-emerald-400 hover:underline"
            to={mailThreadLink(dispatch.thread, "route")}
          >
            Voir le trajet
          </Link>
        </li>
        <li>
          <Link
            className="text-emerald-400 hover:underline"
            to={mailThreadLink(dispatch.thread, "receipt")}
          >
            Voir le reçu attendu
          </Link>
        </li>
      </ul>
      <details className="text-sm text-slate-300">
        <summary>Message machine</summary>
        <pre className="whitespace-pre-wrap break-words">{text}</pre>
      </details>
    </div>
  );
}

function ThreadObservation({ thread, token, onOpenMailbox, canOpenMailbox, busy }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const location = useLocation();
  const valid = /^[0-9a-f]{64}$/.test(thread || "");
  useEffect(() => {
    setView(null);
    setError("");
    if (!token || !valid) return;
    const controller = new AbortController();
    mailRequest("thread/" + thread, token, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setView(result.view);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e.message === "thread_not_found" ? "Ce travail n’a pas été retrouvé." : describe(e)
          );
      });
    return () => controller.abort();
  }, [thread, token, valid, revision]);
  useEffect(() => {
    if (view && ["#thread", "#route", "#receipt"].includes(location.hash))
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "nearest" });
  }, [view, location.hash]);
  if (!thread) return null;
  if (!valid) return <p role="alert">Référence de travail invalide.</p>;
  if (!token) return null;
  if (error) return <p role="alert">{error}</p>;
  if (!view) return <p role="status">Recherche du travail…</p>;
  return (
    <section
      className="space-y-4 rounded-lg border border-slate-600 p-4"
      aria-label="Suivi du travail"
    >
      <div id="thread" className="space-y-1">
        <h2 className="text-xl font-semibold">Demande de lecture du courrier</h2>
        <p>
          État du suivi{" "}
          {view.join_status === "delivery_verified"
            ? "livraison vérifiée"
            : "en attente de vérification finale"}
          .
        </p>
        <p className="break-all text-sm text-slate-300">
          Fil <code>{view.thread}</code>
        </p>
      </div>
      <div id="route" className="space-y-1">
        <h3 className="font-semibold">Trajet du message</h3>
        <p className="break-all text-sm">
          {view.from} → {view.to}
        </p>
        <p className="break-all text-sm text-slate-300">
          Trajet <code>{view.route}</code>
        </p>
      </div>
      <div id="receipt" className="space-y-1">
        <h3 className="font-semibold">Reçu de lecture attendu</h3>
        <p className="break-all text-sm">
          <code>{view.receipt}</code>
        </p>
        <p>
          {view.receipt_status === "recorded"
            ? "Résultat de lecture enregistré."
            : "Aucun résultat de lecture enregistré pour le moment."}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="text-emerald-400 hover:underline"
          onClick={() => setRevision((n) => n + 1)}
        >
          Actualiser le suivi
        </button>
        {canOpenMailbox(view.to) && (
          <button
            type="button"
            disabled={busy}
            className="text-emerald-400 hover:underline disabled:opacity-50"
            onClick={() => onOpenMailbox(view.to)}
          >
            Consulter la boîte du worker
          </button>
        )}
      </div>
    </section>
  );
}

export default function PrincipalAgentMailPage() {
  const { session, loading } = useSupabase();
  const [search] = useSearchParams();
  const thread = search.get("thread");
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

  async function loadMessages(selected) {
    if (!token || !selected || busy) return;
    const controller = requests.current;
    setBusy(true);
    setError("");
    setMessages(null);
    try {
      const result = await mailRequest("receive", token, { address: selected }, controller.signal);
      if (!controller.signal.aborted) setMessages(result.messages || []);
    } catch (e) {
      if (!controller.signal.aborted) setError(describe(e));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function read(event) {
    event.preventDefault();
    void loadMessages(address);
  }

  function openMailbox(selected) {
    if (!boxes.some((box) => box.address === selected) || busy) return;
    setAddress(selected);
    void loadMessages(selected);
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
          <ThreadObservation
            thread={thread}
            token={token}
            onOpenMailbox={openMailbox}
            canOpenMailbox={(selected) => boxes.some((box) => box.address === selected)}
            busy={busy}
          />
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
              <MailMessageBody text={message.text} />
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
