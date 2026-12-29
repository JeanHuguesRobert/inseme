import { useEffect, useRef, useState } from "react";
import {
  bindCivicProfileSession,
  changeCivicTwinLink,
  readCivicTwinLink,
} from "../../lib/civicProfile.js";

function TwinAddress({ twin }) {
  return (
    <div>
      <span className="font-medium">{twin.canonicalSlug}</span>
      {twin.canonicalUrl && (
        <a className="ml-2 break-all underline" href={twin.canonicalUrl}>
          {twin.canonicalUrl}
        </a>
      )}
    </div>
  );
}

export default function CivicTwinLink({ instance, supabase, session, inactive = false }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const operation = useRef(0);
  const writing = useRef(false);

  useEffect(() => {
    if (writing.current) return;
    const sequence = ++operation.current;
    let active = true;
    Promise.resolve()
      .then(() =>
        readCivicTwinLink(
          bindCivicProfileSession(supabase, instance, session),
          instance,
          session.user.id
        )
      )
      .then(
        (value) => {
          if (active && sequence === operation.current) {
            setResult(value);
            setError(null);
          }
        },
        (failure) => {
          if (active && sequence === operation.current) {
            setResult(null);
            setError(failure.message);
          }
        }
      );
    return () => {
      active = false;
    };
  }, [instance, supabase, session]);

  async function change(action, target = null) {
    if (writing.current) return;
    writing.current = true;
    const sequence = ++operation.current;
    setBusy(true);
    setError(null);
    try {
      const bound = bindCivicProfileSession(supabase, instance, session);
      const value = await changeCivicTwinLink(bound, instance, session.user.id, action, target);
      if (sequence === operation.current) setResult(value);
    } catch (failure) {
      if (sequence === operation.current) {
        setResult(null);
        setError(failure.message);
      }
    } finally {
      writing.current = false;
      if (sequence === operation.current) setBusy(false);
    }
  }

  async function refresh() {
    if (writing.current) return;
    const sequence = ++operation.current;
    setResult(null);
    setError(null);
    try {
      const bound = bindCivicProfileSession(supabase, instance, session);
      const value = await readCivicTwinLink(bound, instance, session.user.id);
      if (sequence === operation.current) setResult(value);
    } catch (failure) {
      if (sequence === operation.current) setError(failure.message);
    }
  }

  return (
    <section className="space-y-3 rounded border p-4" aria-busy={busy}>
      <h2 className="text-xl font-semibold">Votre Jumeau Numérique</h2>
      <p>Cette association est facultative, privée et propre à cette instance citoyenne.</p>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button type="button" className="underline" onClick={refresh} disabled={busy}>
            Actualiser
          </button>
        </>
      ) : !result ? (
        <p>Vérification de votre association…</p>
      ) : inactive ? (
        result.revoked ? (
          <p role="status">Aucune association active.</p>
        ) : (
          <button
            type="button"
            className="rounded border px-4 py-2"
            disabled={busy}
            onClick={() => change("revoke")}
          >
            Retirer une éventuelle association
          </button>
        )
      ) : result.status === "membership_required" ? (
        <p>Votre participation doit être active pour associer un Jumeau Numérique.</p>
      ) : result.status === "verified" ? (
        <>
          <TwinAddress twin={result.twin} />
          <p role="status">Association vérifiée.</p>
          <button
            type="button"
            className="rounded border px-4 py-2"
            disabled={busy}
            onClick={() => change("revoke")}
          >
            Retirer cette association
          </button>
        </>
      ) : (
        <>
          <p>
            {result.status === "verification_required"
              ? "Le contrôle de votre Jumeau Numérique associé n’est plus confirmé."
              : "Aucun Jumeau Numérique associé."}
          </p>
          {result.candidates.length === 0 ? (
            <p>Aucun Jumeau Numérique personnel vérifié n’a été trouvé pour votre compte.</p>
          ) : (
            result.candidates.map((twin) => (
              <div key={twin.personalInstanceId} className="space-y-2 rounded border p-3">
                <TwinAddress twin={twin} />
                <button
                  type="button"
                  className="rounded border px-4 py-2 font-semibold"
                  disabled={busy}
                  onClick={() => change("associate", twin.personalInstanceId)}
                >
                  Associer {twin.canonicalSlug}
                </button>
              </div>
            ))
          )}
          {result.status === "verification_required" && (
            <button
              type="button"
              className="rounded border px-4 py-2"
              disabled={busy}
              onClick={() => change("revoke")}
            >
              Retirer cette association
            </button>
          )}
        </>
      )}
    </section>
  );
}
