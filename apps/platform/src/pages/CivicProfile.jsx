import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AuthModal from "../components/common/AuthModal.jsx";
import CivicPortfolio from "../components/user/CivicPortfolio.jsx";
import CivicTwinLink from "../components/user/CivicTwinLink.jsx";
import { useSupabase } from "../contexts/SupabaseContext.jsx";
import {
  bindCivicProfileSession,
  declareCivicProfile,
  isPersonalCivicAccount,
  readCivicProfile,
} from "../lib/civicProfile.js";

/** Private SPA slice; the public civic facade is activated separately by #93. */
export default function CivicProfile({ instance }) {
  const { supabase, session, loading } = useSupabase();
  const accountId = isPersonalCivicAccount(session?.user) ? session.user.id : null;
  const [showAuth, setShowAuth] = useState(false);
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <Link to="/" className="underline">
        Retour à l’accueil
      </Link>
      <h1 className="text-3xl font-bold">Votre profil citoyen</h1>
      <p className="text-lg">{instance?.displayName}</p>
      {loading ? (
        <p>Chargement de votre session…</p>
      ) : !accountId ? (
        <section className="space-y-3">
          <p>Connectez-vous avec votre compte pour consulter votre participation.</p>
          <button
            type="button"
            className="rounded border px-4 py-2 font-semibold"
            onClick={() => setShowAuth(true)}
          >
            Se connecter avec son compte personnel
          </button>
          {showAuth && (
            <AuthModal
              showAnonymous={false}
              onClose={() => setShowAuth(false)}
              onSuccess={() => setShowAuth(false)}
            />
          )}
        </section>
      ) : (
        <SituatedProfile
          key={instance?.instanceId + ":" + accountId}
          instance={instance}
          supabase={supabase}
          session={session}
        />
      )}
    </main>
  );
}

function SituatedProfile({ instance, supabase, session }) {
  const accountId = session.user.id;
  const [result, setResult] = useState(null);
  const [declaration, setDeclaration] = useState({ busy: false });
  const [name, setName] = useState("");
  const profile = result?.profile;
  const error = result?.error;
  const busy = declaration.busy;

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() =>
        readCivicProfile(bindCivicProfileSession(supabase, instance, session), instance, accountId)
      )
      .then(
        (value) => {
          if (active) setResult({ profile: value });
        },
        (err) => {
          if (active) setResult({ error: err.message });
        }
      );
    return () => {
      active = false;
    };
  }, [accountId, instance, supabase, session]);

  async function declare(event) {
    event.preventDefault();
    if (busy || profile?.status !== "unregistered") return;
    setDeclaration({ busy: true });
    try {
      const bound = bindCivicProfileSession(supabase, instance, session);
      const value = await declareCivicProfile(bound, instance, accountId, name);
      setResult({ profile: value });
      setDeclaration({ busy: false });
      setName("");
    } catch (err) {
      setDeclaration({ busy: false, error: err.message });
    }
  }

  return (
    <>
      {error ? (
        <p role="alert">{error}</p>
      ) : !profile ? (
        <p>Vérification de votre participation…</p>
      ) : profile.status === "registered" ? (
        <section className="space-y-2 rounded border p-4">
          <h2 className="text-xl font-semibold">{profile.declaredName}</h2>
          <p>Participation déclarée sur cette instance.</p>
          <p>
            Votre nom est déclaré par vous ; votre identité civile n’est pas vérifiée par cette
            déclaration.
          </p>
        </section>
      ) : profile.status === "inactive" ? (
        <p>Votre participation n’est pas active.</p>
      ) : (
        <form onSubmit={declare} className="space-y-3 rounded border p-4">
          <h2 className="text-xl font-semibold">Déclarez votre participation</h2>
          <p>
            Cette déclaration concerne cette instance numérique. Elle ne constitue pas une adhésion
            politique.
          </p>
          <label htmlFor="civic-declared-name" className="block font-medium">
            Nom de participation
          </label>
          <input
            id="civic-declared-name"
            className="w-full rounded border p-2"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={160}
          />
          <button type="submit" className="rounded border px-4 py-2 font-semibold" disabled={busy}>
            {busy ? "Enregistrement…" : "Déclarer votre participation"}
          </button>
          {declaration.error && <p role="alert">{declaration.error}</p>}
        </form>
      )}
      {!error && (profile?.status === "registered" || profile?.status === "inactive") && (
        <CivicTwinLink
          instance={instance}
          supabase={supabase}
          session={session}
          inactive={profile.status === "inactive"}
        />
      )}
      {profile?.status === "registered" && !error && (
        <CivicPortfolio
          situatedInstanceId={instance.instanceId}
          accessToken={session.access_token}
        />
      )}
    </>
  );
}
