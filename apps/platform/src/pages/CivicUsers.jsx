import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSupabase } from "../contexts/SupabaseContext.jsx";
import { readCivicPublicUsers } from "../lib/civicProfile.js";

/** Public documentary view of the Users of the resolved civic instance. */
export default function CivicUsers({ instance }) {
  const { supabase } = useSupabase();
  const { id } = useParams();
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    setResult(null);
    if (!supabase)
      return () => {
        active = false;
      };
    readCivicPublicUsers(supabase, instance).then(
      (users) => {
        if (active) setResult({ users });
      },
      (error) => {
        if (active) setResult({ error: error.message });
      }
    );
    return () => {
      active = false;
    };
  }, [supabase, instance]);
  const users = result?.users?.filter((user) => !id || user.userId === id);
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      <Link to={id ? "/users" : "/"} className="underline">
        {id ? "Annuaire" : "Accueil"}
      </Link>
      <h1 className="text-3xl font-bold">{id ? "Profil public" : "Annuaire public des usagers"}</h1>
      <p>{instance?.displayName}</p>
      <Link to="/profile" className="underline">
        Votre participation
      </Link>
      {result?.error ? (
        <p role="alert">{result.error}</p>
      ) : !users ? (
        <p>Chargement…</p>
      ) : users.length === 0 ? (
        <p>{id ? "Ce profil public n’est pas disponible." : "Aucun usager public."}</p>
      ) : (
        <ul className="space-y-3">
          {users.map((user) => (
            <li key={user.userId} className="rounded border p-3">
              <Link to={"/users/" + user.userId} className="font-semibold underline">
                {user.declaredName}
              </Link>
              <p>{user.email}</p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
