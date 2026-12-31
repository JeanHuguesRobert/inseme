import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import CreateProposition from "./CreateProposition.jsx";
import { PetitionLinkSimple } from "../common/PetitionLink.jsx";
import { validatePetitionUrl } from "@inseme/kudocracy";
import { getInstance } from "@inseme/cop-host";

export function isCivicKudocracy() {
  return getInstance()?.source === "civic-origin";
}

export default function HistoricalPropositions({ id = null }) {
  const instanceId = getInstance()?.instanceId;
  const [activeTab, setActiveTab] = useState("browse");
  const [state, setState] = useState(null);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([instanceId, id, retry]);
  const observed = state?.key === key ? state : null;
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(
          "/api/propositions" + (id ? "/" + encodeURIComponent(id) : ""),
          { cache: "no-store", signal: controller.signal }
        );
        if (response.status === 404 && id) {
          if (!controller.signal.aborted) setState({ key, missing: true });
          return;
        }
        if (!response.ok) throw new Error("unavailable");
        const data = await response.json();
        const rows = id ? [data] : data;
        if (
          !Array.isArray(rows) ||
          rows.some((p) => p.instance_id !== instanceId || p.tally?.authoritative !== false)
        )
          throw new Error("invalid projection");
        if (!controller.signal.aborted) setState({ key, rows });
      } catch {
        if (!controller.signal.aborted) setState({ key, error: true });
      }
    })();
    return () => controller.abort();
  }, [key, id, instanceId]);
  const rows = observed?.rows;
  const tags = [
    ...new Map((rows || []).flatMap((p) => p.tags.map((t) => [t.id, t.name]))).entries(),
  ];
  const needle = query.trim().toLocaleLowerCase("fr");
  const filtered = (rows || []).filter(
    (p) =>
      (!tag || p.tags.some((t) => t.id === tag)) &&
      (!needle || (p.title + " " + p.description).toLocaleLowerCase("fr").includes(needle))
  );
  return (
    <main className="container mx-auto p-4 space-y-4">
      <h1 className="text-2xl font-bold">Kudocracy — Propositions</h1>
      <p>
        Les propositions et votes historiques de Survey sont conservés. Les nouveaux votes et les
        délégations ne sont pas encore ouverts.
      </p>
      {!id && (
        <nav aria-label="Kudocracy" className="flex flex-wrap gap-4">
          {[
            ["browse", "Propositions"],
            ["create", "Formuler une proposition"],
            ["delegations", "Vos délégations"],
            ["activity", "Votre activité"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={activeTab === value}
              className={activeTab === value ? "font-bold underline" : "underline"}
              onClick={() => {
                setActiveTab(value);
                if (value === "browse") setRetry((r) => r + 1);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {!id && activeTab === "create" ? (
        <CreateProposition />
      ) : !id && activeTab === "delegations" ? (
        <p role="status">Création et révocation des délégations en cours de rétablissement.</p>
      ) : !id && activeTab === "activity" ? (
        <p role="status">Le tableau de bord des actes actuels est en cours de rétablissement.</p>
      ) : (
        <>
          {id && (
            <Link className="underline" to="/propositions">
              Toutes les propositions
            </Link>
          )}
          {!observed ? (
            <p role="status">Chargement…</p>
          ) : observed.error ? (
            <div role="alert">
              Consultation des propositions indisponible.{" "}
              <button className="underline" onClick={() => setRetry((r) => r + 1)}>
                Réessayer
              </button>
            </div>
          ) : observed.missing ? (
            <p>Proposition introuvable dans cette instance.</p>
          ) : (
            <>
              {!id && (
                <div className="flex flex-wrap gap-3">
                  <label>
                    Rechercher{" "}
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className="border p-2"
                    />
                  </label>
                  <label>
                    Sujet{" "}
                    <select
                      value={tag}
                      onChange={(e) => setTag(e.target.value)}
                      className="border p-2"
                    >
                      <option value="">Tous</option>
                      {tags.map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {filtered.length === 0 && (
                <p>
                  {rows.length
                    ? "Aucun résultat."
                    : "Aucune proposition publique dans cette instance."}
                </p>
              )}
              {filtered.map((p) => (
                <article key={p.id} className="border rounded p-4 space-y-2">
                  <h2 className="text-xl font-semibold">
                    {id ? (
                      p.title
                    ) : (
                      <Link className="underline" to={"/propositions/" + p.id}>
                        {p.title}
                      </Link>
                    )}
                  </h2>
                  <p className="whitespace-pre-wrap">{p.description}</p>
                  <p>{p.tags.map((t) => t.name).join(" · ")}</p>
                  {p.petition_url && validatePetitionUrl(p.petition_url).valid && (
                    <PetitionLinkSimple url={p.petition_url} />
                  )}
                  {p.tally.basis === "historical_direct_rows" ? (
                    <>
                      <p>
                        Décompte historique direct : {p.tally.approve} pour, {p.tally.disapprove}{" "}
                        contre, {p.tally.blank} neutre, {p.tally.falseChoice} faux dilemme.
                      </p>
                      <p className="text-sm">
                        Délégations non évaluées. Ce décompte n’est pas un nouveau scrutin.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>Proposition de {p.author_name}. Vote non ouvert.</p>
                      <p className="break-all text-sm">Version : {p.version_ref}</p>
                    </>
                  )}
                  {id && <p className="text-sm break-all">Source : {p.source_ref}</p>}
                </article>
              ))}
            </>
          )}
        </>
      )}
    </main>
  );
}
