import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthModal from "../components/common/AuthModal";
import { useSupabase } from "../contexts/SupabaseContext";

export default function AgentMailConsentPanel({ kind, statusOnly }) {
  const provision = kind === "agent-mail-provision";
  const { session, loading } = useSupabase();
  const token = session?.access_token;
  const navigate = useNavigate();
  const attempted = useRef(false);
  const [auth, setAuth] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [failedAction, setFailedAction] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(action) {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    setFailedAction(null);
    try {
      const response = await fetch("/api/cop/principal-consent/" + kind + "-" + action, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw Error(data.error || "HTTP " + response.status);
      if (action === "decommission") {
        navigate("/cop/consent/" + kind + "-status", { replace: true });
        return;
      }
      if (
        action === "apply" &&
        !data.already_authorized_in_scope &&
        !data.mandate_amendment_applied
      )
        throw Error("mandat_non_confirme");
      setResult(data);
    } catch (e) {
      setFailedAction(action);
      setError(e.message || "service_indisponible");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (loading || !token || attempted.current) return;
    attempted.current = true;
    void submit(statusOnly ? "status" : "apply");
  }, [loading, token]);
  const enabled = result && (statusOnly ? result.enabled : true);
  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", padding: "1rem" }}>
      <h1>{provision ? "Provisionnement des boîtes privées" : "Messagerie interne du Twin"}</h1>
      <p>
        {provision
          ? "Ce droit permet à John de provisionner les boîtes privées des agents du Twin."
          : "Ces droits permettent les échanges de courriels internes entre agents du Twin."}
      </p>
      {!loading && !token && (
        <button type="button" onClick={() => setAuth(true)}>
          Se connecter à John
        </button>
      )}
      {auth && <AuthModal onClose={() => setAuth(false)} onSuccess={() => setAuth(false)} />}
      {token && busy && <p role="status">Vérification de la session en cours…</p>}
      {token && error && (
        <p role="alert">
          Opération non confirmée. {error}{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => submit(failedAction || (statusOnly ? "status" : "apply"))}
          >
            Réessayer
          </button>
        </p>
      )}
      {token && result && !busy && (
        <section>
          <p role="status">
            {enabled ? "Droit actif. Connexion du Principal vérifiée." : "Droit inactif."}
          </p>
          {enabled ? (
            <>
              <p>
                Le décommissionnement retire uniquement ce droit du mandat de John. Les boîtes sont
                conservées.
              </p>
              <button type="button" disabled={busy} onClick={() => submit("decommission")}>
                Décommissionner ce droit
              </button>
            </>
          ) : (
            <Link to={"/cop/consent/" + kind}>Activer ce droit avec ma session</Link>
          )}
        </section>
      )}
    </main>
  );
}
