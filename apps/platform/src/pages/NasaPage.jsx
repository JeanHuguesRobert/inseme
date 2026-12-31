import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import NasaWorkBrowser from "./NasaWorkBrowser.jsx";
import {
  NasaAnomalyTable,
  NasaContinuationTable,
  NasaJobTable,
  NasaProbeTable,
} from "./NasaOperationalTables.jsx";
import { describeFleetNode } from "./nasaFleetPresentation.js";
import AuthModal from "../components/common/AuthModal";
import { useSupabase } from "../contexts/SupabaseContext";

const PUBLIC_NASA_URL = "https://cogentia.fractavolta.com/ops/dashboard";
const CONTROL_ENDPOINT = "/api/nasa/control";

function Metric({ label, value }) {
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value ?? "—"}</div>
    </div>
  );
}

const CONVERGENCE_LABELS = {
  current: "Convergence observée",
  verified: "Déploiement vérifié",
  failed: "Dernière exécution en échec",
  run_in_progress: "Vérification en cours",
  receipt_missing: "Reçu manquant",
  stale: "Observation périmée",
  unconfirmed: "Non confirmé",
  reload_requested: "Rechargement demandé",
  awaiting_browser_connection: "Navigateur non connecté",
  deferred_busy: "Cycle différé : ressource occupée",
  source_sync_blocked: "Synchronisation bloquée",
};
function NasaCollectionPanel({ host, collection: c }) {
  const formatBytes = (n) =>
    Number.isSafeInteger(n)
      ? (n / 1073741824).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " Gio"
      : "—";
  const labels = {
    current: "Scan terminé",
    verified: "Lot vérifié, nouveau scan nécessaire",
    already_observed: "Dernier scan confirmé",
    busy: "Collecte différée : verrou occupé",
    deferred_busy: "Cycle différé : verrou occupé",
    preparation_present: "Préparation présente",
    blocked: "Collecte bloquée",
    collection_failed: "Échec de collecte",
    attention_required: "Réconciliation nécessaire",
    observation_failed: "Observation indisponible",
    stale: "Observation périmée",
    not_observed: "Collecte non observée",
    unconfirmed: "Non confirmé",
  };
  return (
    <section className="mt-4 rounded-lg border border-slate-700 p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <h4 className="font-medium">{host} · Collecte des releases MCP</h4>
        <span className={c.complete === true ? "text-emerald-400" : "text-slate-300"}>
          {c.complete === true
            ? "Collecte terminée pour cette révision"
            : labels[c.state] || "Non confirmé"}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Releases restantes" value={c.remaining} />
        <Metric label="Non qualifiées (dernier scan)" value={c.unqualified} />
        <Metric label="Suppressions vérifiées" value={c.verified_removed} />
        <Metric label="Gain cumulé mesuré" value={formatBytes(c.verified_reclaimed_bytes)} />
      </div>
      <p className="mt-3 text-xs text-slate-400">
        {c.verified_batches ?? "—"} lots vérifiés ·{" "}
        {c.history_partial ? "Historique partiel" : "Historique des reçus disponible"}. Dernier lot
        : {c.last_batch_removed ?? "—"} releases, {formatBytes(c.last_batch_reclaimed_bytes)}
        {" · "}
        {c.last_batch_at ? new Date(c.last_batch_at).toLocaleString() : "Sans date"}. Observation :{" "}
        {c.observed_at ? new Date(c.observed_at).toLocaleString() : "Sans date"}.{" "}
        <a className="underline" href="https://github.com/JeanHuguesRobert/operium/issues/82">
          Operium #82
        </a>
      </p>
    </section>
  );
}

function NasaConvergencePanel({ fleet }) {
  const nodes = fleet?.nodes || [];
  const rows = nodes.flatMap((node) =>
    (node.convergence?.items || []).map((item) => ({ node, item }))
  );
  return (
    <article id="convergence" className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
      <h3 className="text-lg font-semibold">Convergence opérationnelle</h3>
      <p className="mt-1 text-xs text-slate-400">
        Dernières observations des nœuds, non un état instantané. Une observation périmée ou une
        exécution sans reçu ne clôture pas un travail.{" "}
        <a className="underline" href="https://github.com/JeanHuguesRobert/operium/issues/87">
          Paquet directeur Operium #87
        </a>
        .
      </p>
      {nodes
        .filter((node) => node.convergence?.collection)
        .map((node) => (
          <NasaCollectionPanel
            key={node.host}
            host={node.host}
            collection={node.convergence.collection}
          />
        ))}
      {!rows.length ? (
        <p className="mt-4 text-sm text-slate-400">Aucune preuve de convergence disponible.</p>
      ) : null}
      <div className="mt-4 divide-y divide-slate-800">
        {rows.map(({ node, item }) => {
          const isExtension = item.component === "navigation-extension";
          const short = (v) => v?.slice(0, 8) || "—";
          const values = isExtension
            ? [item.desired_version, item.installed_version, item.loaded_version]
            : [short(item.desired_revision), null, short(item.active_revision)];
          return (
            <section key={node.host + ":" + item.component} className="py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="font-medium">
                  {node.host} · {isExtension ? "Extension de navigation" : "MCP Cogentia"}
                </h4>
                <span
                  className={
                    item.converged === true
                      ? "text-emerald-400"
                      : item.converged === false
                        ? "text-amber-300"
                        : "text-slate-400"
                  }
                >
                  {item.converged === true
                    ? "Convergé"
                    : CONVERGENCE_LABELS[item.state] || item.state}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2">
                {["Désiré", "Installé", "Exécuté"].map((label, i) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-400">{label}</dt>
                    <dd className="font-mono">{values[i] || "—"}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-slate-400">
                {item.source} ·{" "}
                {item.observed_at ? new Date(item.observed_at).toLocaleString() : "Sans date"}
                {isExtension ? (
                  <>
                    {" "}
                    ·{" "}
                    <a
                      className="underline"
                      href="https://github.com/JeanHuguesRobert/cogentia/issues/349"
                    >
                      Cogentia #349
                    </a>
                  </>
                ) : null}
              </p>
            </section>
          );
        })}
      </div>
    </article>
  );
}

function NasaCapabilityEpisodes({ view }) {
  const labels = {
    open: "Incident ouvert",
    review_evidence: "Preuves à examiner",
    recovery_observed: "Rétablissement observé",
    positive_observed: "Effectivité observée",
    not_attested: "Non attesté",
  };
  return (
    <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5 space-y-4">
      <h3 className="font-semibold">Effectivité des capacités — épisodes opérationnels</h3>
      {!view || view.state === "projection_unavailable" ? (
        <p className="text-amber-200">Projection indisponible.</p>
      ) : (
        <>
          <p className="text-sm text-slate-400">
            Couverture :{" "}
            {view.coverage === "partial"
              ? "partielle"
              : view.coverage === "complete"
                ? "complète"
                : "inconnue"}{" "}
            · Dernier cycle observateur : {view.observer_at || "inconnu"}
            {view.observer_ok === false ? " · lecture en échec" : ""}.{" "}
            {view.state === "not_observed" ? "Aucune preuve durable." : ""}
          </p>
          <div className="grid gap-3 sm:grid-cols-5">
            <Metric label="Preuves" value={view.observation_count} />
            <Metric label="Épisodes ouverts" value={view.open_count} />
            <Metric label="Rétablis" value={view.recovered_count} />
            <Metric label="Faits à examiner" value={view.review_count} />
            <Metric label="Tests conformes" value={view.matched_expected_tests} />
          </div>
          <div className="divide-y divide-slate-800">
            {view.scopes.map((g) => (
              <div className="py-2 text-sm" key={JSON.stringify(g.scope)}>
                <p>
                  {g.scope.service} · {g.scope.profile} · {g.scope.capability} · {g.scope.policy} —{" "}
                  {labels[g.operational_state]}
                </p>
                <p className="text-slate-400">
                  Dernière preuve : {g.latest_fact_at || "inconnue"} · Dernière preuve positive :{" "}
                  {g.latest_positive_at || "non attestée"}
                </p>
              </div>
            ))}
          </div>
          {view.scope_count > view.scopes.length && (
            <p className="text-sm">
              Périmètres affichés : {view.scopes.length}/{view.scope_count}
            </p>
          )}
          <div className="divide-y divide-slate-800">
            {view.episodes.map((e) => (
              <div className="py-2 text-sm" key={e.id}>
                <p>
                  {e.scope.profile} · {e.scope.capability} ·{" "}
                  {e.state === "open" ? "Ouvert" : "Rétabli"} · {e.occurrences} occurrences
                </p>
                <p className="text-slate-400">
                  {e.last_reason || "Motif inconnu"} · Dernier échec :{" "}
                  {e.last_failure_at || "inconnu"}
                  {e.recovered_at ? " · Rétablissement : " + e.recovered_at : ""} · Cause :
                  résolution non attestée
                </p>
                <p className="break-all text-xs text-slate-400">
                  {e.id}
                  {e.previous_episode_id ? " · Récidive de " + e.previous_episode_id : ""}
                </p>
              </div>
            ))}
          </div>
          {view.episode_count > view.episodes.length && (
            <p className="text-sm">
              Épisodes affichés : {view.episodes.length}/{view.episode_count}
            </p>
          )}
        </>
      )}
    </article>
  );
}

function NasaFbfPanel({ view }) {
  return (
    <section id="fbf" className="mt-8 scroll-mt-32 space-y-4" aria-label="Fix Bugs First">
      <h2 className="text-2xl font-semibold">Fix Bugs First</h2>
      <NasaCapabilityEpisodes view={view?.capabilities} />
      <h3 className="text-xl font-semibold">Anomalies CI</h3>
      {!view ? (
        <p role="status" className="rounded-xl border border-amber-700/50 p-5 text-amber-200">
          Registre FBF indisponible ou non déployé. Aucun état de santé ne peut en être déduit.
        </p>
      ) : (
        <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
          <p className="text-sm text-slate-400">
            Journal COP local d’ONA · {view.generated_at || "date inconnue"}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <Metric label="Anomalies enregistrées" value={view.total} />
            <Metric label="À qualifier" value={view.needs_review} />
            <Metric label="Correction vérifiée" value={view.corrected} />
            <Metric label="Commissionnement (non raccordé)" value={view.commissioned} />
          </div>
          <h3 className="mt-6 font-semibold">Observateurs</h3>
          <div className="divide-y divide-slate-800">
            {view.scans.map((scan) => {
              const job = view.jobs.find(
                (j) => j.job_id === "fbf:ci:" + scan.repository.split("/").at(-1)
              );
              return (
                <div className="py-3 text-sm" key={scan.repository}>
                  <p className="font-medium">{scan.repository}</p>
                  <p className="text-slate-400">
                    {scan.status === "not_observed"
                      ? "Aucune observation durable"
                      : scan.status === "incomplete"
                        ? "Observation incomplète"
                        : `${scan.verified_count} / ${scan.run_count} exécutions vérifiées · ${scan.pending_count} en cours`}
                    {" · "}
                    {job?.enabled === true
                      ? "Activé"
                      : job?.enabled === false
                        ? "Désactivé"
                        : "État inconnu"}
                    {" · "}
                    {job?.last_ok === true
                      ? "Dernier cycle réussi"
                      : job?.last_ok === false
                        ? "Dernier cycle en échec"
                        : "Aucun cycle vérifié"}
                  </p>
                  <p className="text-xs text-slate-400">
                    Dernier cycle : {job?.last_run_at || "—"} · Prochain : {job?.next_run_at || "—"}
                  </p>
                </div>
              );
            })}
          </div>
          <h3 className="mt-6 font-semibold">
            Registre durable ({view.anomalies.length} affichées / {view.total ?? "?"})
          </h3>
          {view.anomalies.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">
              Aucune anomalie enregistrée dans ce registre. Périmètre : CI Inseme et Operium.
            </p>
          ) : (
            <NasaAnomalyTable items={view.anomalies} />
          )}
          <p className="mt-4 text-xs text-slate-400">
            Observation en lecture seule. Une disparition de la fenêtre CI ne clôt pas une anomalie.
            Le commissionnement reste distinct.
          </p>
        </article>
      )}
    </section>
  );
}

const audienceLabels = {
  claimed_googlebot: "Googlebot",
  claimed_bingbot: "Bingbot",
  claimed_oai_searchbot: "OAI-SearchBot",
  claimed_chatgpt_user: "ChatGPT-User",
  claimed_gptbot: "GPTBot",
  claimed_other_crawler: "Autres robots déclarés",
  synthetic_probe: "Sondes de contrôle",
  unclassified: "Non classés",
};
const audienceNumber = (v) => (v == null ? "—" : v.toLocaleString("fr-FR"));
function NasaAudiencePanel({ view }) {
  const totals = view?.totals;
  const days = view?.days || [];
  const max = Math.max(1, ...days.map((d) => d.requests ?? 0));
  const docs = view?.document_summary;
  return (
    <section id="audience" className="mt-8 scroll-mt-32 space-y-4" aria-label="Audience du Corpus">
      <h2 className="text-2xl font-semibold">Audience du Corpus</h2>
      {!totals ? (
        <p className="text-slate-400">Observation indisponible.</p>
      ) : (
        <>
          <p className="text-sm text-slate-400">
            Fracta2 · 30 jours UTC ·{" "}
            {view.state === "stale" ? "Observation ancienne" : "Observation"} ·{" "}
            {view.source_updated_at || "heure inconnue"}. Requêtes, non visiteurs uniques. Journée
            actuelle partielle ; jours absents inconnus.
          </p>
          <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
            <Metric label="Requêtes observées" value={audienceNumber(totals.requests)} />
            <h3 className="mt-4 font-semibold">Évolution quotidienne</h3>
            <div className="mt-2 space-y-1">
              {days.map((d) => (
                <div
                  key={d.date}
                  className="grid grid-cols-[6rem_5rem_1fr] items-center gap-2 text-xs"
                >
                  <span>{d.date}</span>
                  <span className="text-right tabular-nums">{audienceNumber(d.requests)}</span>
                  <div className="h-2 rounded bg-slate-800">
                    {d.requests !== null && (
                      <div
                        className="h-2 rounded bg-emerald-500"
                        style={{ width: `${(100 * d.requests) / max}%` }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </article>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              ["Clients auto-déclarés", totals.agents],
              ["Formats", totals.representations],
              ["Réponses HTTP", totals.responses],
              ["Provenances", totals.referrals],
              ["Routes", totals.routes],
            ].map(([label, group]) => (
              <article
                key={label}
                className="rounded-xl border border-slate-700 bg-slate-900/60 p-4"
              >
                <h3 className="font-semibold">{label}</h3>
                <dl className="mt-2 space-y-1 text-sm">
                  {Object.entries(group || {})
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <dt>{audienceLabels[k] || k}</dt>
                        <dd className="tabular-nums">{audienceNumber(v)}</dd>
                      </div>
                    ))}
                </dl>
              </article>
            ))}
          </div>
          <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
            <h3 className="font-semibold">Documents consultés</h3>
            {docs ? (
              <>
                <p className="mt-2 text-xs text-slate-400">
                  {docs.observed_days} jour(s) d'observation documentaire ·{" "}
                  {docs.distinct_tracked ?? "—"} chemins suivis ·{" "}
                  {audienceNumber(docs.other_requests)} requêtes hors capacité. Classement des
                  chemins suivis, non nécessairement exhaustif. Sondes comprises.
                </p>
                <div className="mt-3 divide-y divide-slate-800">
                  {docs.top_tracked.map((d) => (
                    <div className="flex gap-3 justify-between py-2 text-sm" key={d.path}>
                      <a
                        className="break-all text-emerald-300 underline"
                        href={"https://corpus.fractavolta.com" + d.path}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {d.path}
                      </a>
                      <span className="tabular-nums">{audienceNumber(d.requests)}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-2 text-slate-400">Pas encore de données documentaires.</p>
            )}
          </article>
        </>
      )}
      <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
        <h3 className="font-semibold">Audience des surfaces publiques</h3>
        <p className="mt-2 text-sm text-slate-400">
          Livres Vivants et autres surfaces inscrites, dont La NASA publique. Les périodes observées
          peuvent différer ; ces requêtes ne sont pas des visiteurs uniques. Les pages incluent les
          sondes ; les anciens journaux sans catégorie restent non classés.
        </p>
        {view?.public_surfaces?.items?.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>Surface</th>
                  <th>Pages</th>
                  <th>PDF</th>
                  <th>EPUB</th>
                  <th>GET 200</th>
                  <th>206</th>
                  <th>304</th>
                  <th>HEAD</th>
                  <th>Sondes</th>
                  <th>Historique non classé</th>
                  <th>État / période UTC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {view.public_surfaces.items.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2 pr-3">
                      <a
                        className="text-emerald-300 underline"
                        href={x.canonical_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {x.id === "nasa-public" ? "La NASA publique" : x.id}
                      </a>
                    </td>
                    <td className="tabular-nums pr-3">{audienceNumber(x.counts?.pages)}</td>
                    <td className="tabular-nums pr-3">
                      {x.kind === "book" ? audienceNumber(x.counts?.pdf) : "—"}
                    </td>
                    <td className="tabular-nums pr-3">
                      {x.kind === "book" ? audienceNumber(x.counts?.epub) : "—"}
                    </td>
                    {[
                      x.traffic?.activities.get_complete,
                      x.traffic?.activities.get_partial,
                      x.traffic?.activities.get_not_modified,
                      x.traffic?.activities.head,
                      x.traffic?.agents.synthetic_probe,
                      x.traffic?.agents.historical_unknown,
                    ].map((v, i) => (
                      <td key={i} className="tabular-nums pr-3">
                        {audienceNumber(v)}
                      </td>
                    ))}
                    <td className="text-xs text-slate-400">
                      {x.state}
                      {x.observed_from ? ` · ${x.observed_from} — ${x.observed_until}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {view.public_surfaces.items
              .filter((x) => x.traffic)
              .map((x) => (
                <details key={x.id} className="mt-3">
                  <summary>{x.id} — clients déclarés</summary>
                  <dl className="grid grid-cols-2 gap-1 mt-2">
                    {Object.entries(x.traffic.agents).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <dt>{k === "historical_unknown" ? "Historique non classé" : k}</dt>
                        <dd>{audienceNumber(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ))}
          </div>
        ) : (
          <p className="mt-2 text-slate-400">Observation des surfaces non disponible.</p>
        )}
      </article>
      <p className="text-sm">
        <a href="http://fracta2:8794/nasa/traffic" className="text-emerald-300 underline">
          Observation native (Tailnet)
        </a>
      </p>
    </section>
  );
}

export default function NasaPage() {
  const { session, loading } = useSupabase();
  const { hash, search } = useLocation();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [control, setControl] = useState(null);
  const [error, setError] = useState(null);

  const refreshControl = useCallback(async () => {
    const token = session?.access_token;
    if (!token) {
      setControl(null);
      setError(null);
      return;
    }
    setError(null);
    try {
      const response = await fetch(CONTROL_ENDPOINT, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
      setControl(body);
    } catch (requestError) {
      setControl(null);
      setError(requestError.message || "nasa_control_unavailable");
    }
  }, [session?.access_token]);

  useEffect(() => {
    refreshControl();
  }, [refreshControl]);

  const connected = Boolean(session?.access_token);
  const accessClass = control?.access_class || null;
  const sections = [
    ["overview", "Vue générale"],
    ...(accessClass === "principal"
      ? [
          ...(control?.observer ? [["infrastructure", "Infrastructure"]] : []),
          ["audience", "Audience"],
          ["fbf", "FBF — Anomalies"],
          ["commissioned-work", "Travaux COP"],
          ...(control?.cockpit ? [["continuations", "Continuations"]] : []),
        ]
      : []),
    ["boundary", "Périmètre"],
  ];
  useEffect(() => {
    if (!hash) return;
    const id = hash.slice(1);
    if (sections.some(([key]) => key === id))
      document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [hash, accessClass, Boolean(control?.observer), Boolean(control?.cockpit)]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      <main className="mx-auto max-w-4xl px-4 py-12">
        <header className="border-b border-slate-800 pb-8">
          <p className="text-sm font-medium text-emerald-400">John · jhn.baronsmariani.org</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">La Nasa</h1>
          <p className="mt-3 max-w-2xl text-slate-300">
            Principal workspace for the FractaNode serving this site. Local node status and fleet
            observations are read-only. Operational acts remain governed separately.
          </p>
        </header>

        <nav aria-label="Sections de La Nasa" className="mt-5 flex flex-wrap gap-2 text-sm">
          {sections.map(([id, label]) => (
            <Link
              key={id}
              to={{ hash: "#" + id, search }}
              className="rounded border border-slate-700 px-3 py-2 text-emerald-300 hover:bg-slate-800"
            >
              {label}
            </Link>
          ))}
        </nav>
        <section id="overview" className="mt-8 scroll-mt-32 grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300">Public</p>
            <h2 className="mt-2 text-xl font-semibold">Read-only Fractanet</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              This public dashboard provides a read-only summary. Detailed observations from the
              serving FractaNode are available only after Principal authorization.
            </p>
            <a
              className="mt-5 inline-flex rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
              href={PUBLIC_NASA_URL}
            >
              Open Fractanet public overview
            </a>
          </article>

          <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Private work
            </p>
            <h2 className="mt-2 text-xl font-semibold">Operator workspace</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              {loading
                ? "Checking the John session…"
                : !connected
                  ? "Sign in with your John account to request operator access."
                  : accessClass === "principal"
                    ? "Principal verified. Local FractaNode observations are available below; actions are not enabled here."
                    : accessClass === "delegate"
                      ? "Your session is recognized as a mandated delegate. The action bridge is intentionally not deployed yet."
                      : "You are signed in, but this identity is neither the Principal nor an approved delegate."}
            </p>
            {!connected && !loading ? (
              <button
                className="mt-5 rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
                onClick={() => setShowAuthModal(true)}
              >
                Sign in to John
              </button>
            ) : null}
            {connected ? (
              <button
                className="mt-5 rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
                onClick={refreshControl}
              >
                Refresh access
              </button>
            ) : null}
            {error ? (
              <p className="mt-3 text-xs text-amber-300">Private boundary: {error}</p>
            ) : null}
          </article>
        </section>

        {accessClass === "principal" && control?.observer ? (
          <section
            id="infrastructure"
            className="mt-8 scroll-mt-32 space-y-5"
            aria-label="Fracta2 observations"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-semibold">Serving FractaNode — Fracta2</h2>
              <span className="text-sm text-slate-400">Observer: {control.observer.status}</span>
            </div>
            {control.observer.view?.node ? (
              <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
                <p className="text-sm text-slate-400">
                  {control.observer.view.node.node_id} · observed{" "}
                  {control.observer.view.generated_at || "unknown"}
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-4">
                  <Metric label="Health score" value={control.observer.view.node.health_score} />
                  <Metric
                    label="Probes failed"
                    value={control.observer.view.node.probes.failed_count}
                  />
                  <Metric label="Jobs enabled" value={control.observer.view.node.jobs.enabled} />
                  <Metric
                    label="COP outbox pending"
                    value={control.observer.view.node.pending_cop_outbox}
                  />
                </div>
                <h3 className="mt-6 font-semibold">Local probes</h3>
                <NasaProbeTable items={control.observer.view.node.probes.items} />
                <h3 className="mt-6 font-semibold">Local scheduled jobs</h3>
                <NasaJobTable items={control.observer.view.node.jobs.items} />
              </article>
            ) : (
              <p className="rounded-xl border border-amber-700/50 p-5 text-amber-200">
                The Fracta2 local observer is not available from this runtime.
              </p>
            )}
            {control.observer.view?.compute ? (
              <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
                <h3 className="text-lg font-semibold">Local compute evidence</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Direct SOMA measurements from the serving node. Raw CPU load is not normalized by
                  processor count and is not packet throughput.
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <Metric
                    label="CPU load — 1 min"
                    value={control.observer.view.compute.cpu_load_1m?.value}
                  />
                  <Metric
                    label="Memory free — GiB"
                    value={
                      control.observer.view.compute.memory_free?.value == null
                        ? null
                        : (control.observer.view.compute.memory_free.value / 1024 ** 3).toFixed(2)
                    }
                  />
                  <Metric
                    label="Memory used — %"
                    value={control.observer.view.compute.memory_used_percent?.value}
                  />
                </div>
                <p className="mt-4 text-sm text-slate-400">
                  Measured compute availability, packet-specific processing rate, queue delay,
                  reservations and accelerator inventory are not yet exposed by this projection.
                </p>
              </article>
            ) : null}
            {control.observer.view?.neighbors ? (
              <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
                <h3 className="text-lg font-semibold">Known neighbors — Fracta2 locality</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Local ONA registry: {control.observer.view.neighbors.known_count} known,{" "}
                  {control.observer.view.neighbors.fresh_count} fresh. Last blackboard sync:{" "}
                  {control.observer.view.neighbors.last_blackboard_sync_at || "unknown"}. Expired
                  attractors remain historical evidence, not live routes.
                </p>
                <div className="mt-4 divide-y divide-slate-800">
                  {control.observer.view.neighbors.nodes.length === 0 ? (
                    <p className="py-3 text-sm text-slate-400">
                      No currently known neighbor records.
                    </p>
                  ) : (
                    control.observer.view.neighbors.nodes.map((neighbor, i) => (
                      <div className="py-3 text-sm" key={neighbor.node_id || i}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            {neighbor.hostname || neighbor.node_id}
                          </span>
                          <span className={neighbor.fresh ? "text-emerald-400" : "text-amber-300"}>
                            {neighbor.fresh ? "attractor fresh" : "stale / unconfirmed"}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          Capabilities: {neighbor.capabilities.join(", ") || "not declared"}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Last advertisement: {neighbor.last_seen || "unknown"} · Expires:{" "}
                          {neighbor.expires_at || "unknown"} · Direct mesh observation:{" "}
                          {neighbor.direct_mesh_reachable === true
                            ? "reachable"
                            : neighbor.direct_mesh_reachable === false
                              ? "unreachable when probed"
                              : "not measured"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Routing eligibility: not evaluated (no packet, path assessment or COP
                          admission).
                        </p>
                      </div>
                    ))
                  )}
                </div>
                <p className="mt-4 text-xs text-slate-400">
                  FractaRouting must compare packet-specific destination capacity, queueing, cost,
                  path observations and stigmergic traces. This view makes no automatic dispatch and
                  creates no routing decision.
                </p>
              </article>
            ) : null}
            <NasaConvergencePanel fleet={control.observer.view?.fleet} />
            {control.observer.view?.fleet ? (
              <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
                <h3 className="text-lg font-semibold">Legacy fleet probe (fixed inventory)</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Fixed inventory, separate from the local routing registry. Tailscale presence and
                  the ONA response are independent observations. Snapshot:{" "}
                  {control.observer.view.fleet.generated_at || "unknown"}.
                </p>
                <div className="mt-4 divide-y divide-slate-800">
                  {control.observer.view.fleet.nodes.map((node, i) => {
                    const evidence = describeFleetNode(node);
                    const tone = (state) =>
                      state === "positive"
                        ? "text-emerald-400"
                        : state === "negative"
                          ? "text-amber-300"
                          : "text-slate-400";
                    return (
                      <article className="py-3 text-sm" key={node.host || i}>
                        <h4 className="font-medium">
                          {node.label || node.host}
                          {node.label && node.label !== node.host && (
                            <span className="ml-2 font-normal text-slate-400">({node.host})</span>
                          )}
                        </h4>
                        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                          <div>
                            <dt className="text-xs text-slate-400">Tailscale presence</dt>
                            <dd className={tone(evidence.mesh.tone)}>{evidence.mesh.label}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-400">ONA service</dt>
                            <dd className={tone(evidence.ona.tone)}>{evidence.ona.label}</dd>
                          </div>
                        </dl>
                        {evidence.reason && (
                          <p className="mt-1 text-xs text-slate-400">{evidence.reason}</p>
                        )}
                        {evidence.lastSeen && (
                          <p className="mt-1 text-xs text-slate-400">
                            Last seen by Tailscale:{" "}
                            <time dateTime={evidence.lastSeen}>
                              {new Date(evidence.lastSeen).toLocaleString()}
                            </time>
                          </p>
                        )}
                        {evidence.meshObservedAt && (
                          <p className="mt-1 text-xs text-slate-500">
                            Tailscale observed:{" "}
                            <time dateTime={evidence.meshObservedAt}>
                              {new Date(evidence.meshObservedAt).toLocaleString()}
                            </time>
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </article>
            ) : null}
            <p className="text-sm text-slate-400">
              Read-only projection via John’s authenticated API. The ONA action API is not exposed.
              On the private Fractanet mesh you can also inspect the{" "}
              <a
                className="text-emerald-400 underline"
                href="http://fracta2:8794/"
                target="_blank"
                rel="noreferrer"
              >
                native La Nasa observer
              </a>
              .
            </p>
          </section>
        ) : null}

        {accessClass === "principal" ? (
          <NasaAudiencePanel view={control?.observer?.view?.audience} />
        ) : null}

        {accessClass === "principal" ? <NasaFbfPanel view={control?.observer?.view?.fbf} /> : null}

        {accessClass === "principal" && session?.access_token ? (
          <NasaWorkBrowser key={session.user?.id} token={session.access_token} />
        ) : null}

        {accessClass === "principal" && control?.cockpit ? (
          <section
            id="continuations"
            className="mt-8 scroll-mt-32 space-y-4"
            aria-label="Cogentia work overview"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-semibold">Cogentia — Work and continuations</h2>
              <span className="text-sm text-slate-400">
                Snapshot observation: {control.cockpit.status}
              </span>
            </div>
            {control.cockpit.view ? (
              <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-5">
                <p className="text-sm text-slate-400">
                  Live corpus projection · {control.cockpit.view.generated_at || "unknown time"} ·
                  source: Cogentia daemon on Fracta2
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-4">
                  <Metric
                    label="Alive continuations"
                    value={control.cockpit.view.continuations.alive_count}
                  />
                  <Metric label="Open issues" value={control.cockpit.view.issues.open_count} />
                  <Metric
                    label="Load estimate"
                    value={control.cockpit.view.load.level || "unknown"}
                  />
                  <Metric
                    label="Retrieval embedding coverage"
                    value={
                      control.cockpit.view.load.embedding_coverage_pct == null
                        ? null
                        : `${control.cockpit.view.load.embedding_coverage_pct}%`
                    }
                  />
                </div>
                <p className="mt-4 text-xs text-slate-400">
                  Load is an advisory scheduling indicator, not a node outage. The external Views
                  Store is not probed by this panel.
                </p>
                <h3 className="mt-6 font-semibold">
                  Active continuations — sample of{" "}
                  {control.cockpit.view.continuations.displayed_count}
                </h3>
                <NasaContinuationTable items={control.cockpit.view.continuations.recent} />
                <p className="mt-4 text-sm text-slate-400">
                  This is a bounded read-only sample of the existing corpus registry, not an
                  independent task list. Mandate decisions and COP actions remain on their
                  separately authenticated pathways.
                </p>
                <Link
                  to="/cop/consent/continuation"
                  className="mt-3 inline-block text-sm font-medium text-emerald-400 underline"
                >
                  Open John mandate and consent
                </Link>
              </article>
            ) : (
              <div
                role="status"
                className="rounded-xl border border-amber-700/50 p-5 text-amber-200"
              >
                <p>
                  Cogentia snapshot observation failed. The daemon's actual health is not
                  established by this result.
                </p>
                <p className="mt-2 text-sm">
                  {{
                    snapshot_timeout: "Observation deadline exceeded",
                    snapshot_http_error: "Daemon HTTP response rejected",
                    snapshot_transport_error: "Transport request failed",
                    snapshot_invalid_json: "Invalid JSON response",
                    snapshot_invalid_protocol: "Unexpected snapshot protocol",
                    cogentia_origin_not_permitted: "Configured origin refused",
                  }[control.cockpit.error] || control.cockpit.status}
                  {control.cockpit.http_status ? ` · HTTP ${control.cockpit.http_status}` : ""}
                  {Number.isInteger(control.cockpit.attempts)
                    ? ` · ${control.cockpit.attempts} attempt(s)`
                    : ""}
                  {Number.isInteger(control.cockpit.elapsed_ms)
                    ? ` · ${control.cockpit.elapsed_ms} ms`
                    : ""}
                </p>
                <button
                  type="button"
                  className="mt-3 rounded border border-slate-600 px-3 py-2 text-sm"
                  onClick={refreshControl}
                >
                  Retry observation
                </button>
              </div>
            )}
          </section>
        ) : null}

        <section
          id="boundary"
          className="mt-8 scroll-mt-32 rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-sm text-slate-300"
        >
          <h2 className="font-semibold text-slate-100">Boundary in this increment</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>
              The browser sends only the current Supabase access token to John’s same-origin control
              endpoint.
            </li>
            <li>
              The server verifies that token, recognizes one Principal subject, then admits only
              explicitly listed delegates.
            </li>
            <li>
              No Fracta credential, service-role key, or write capability is included in the public
              site or this page.
            </li>
          </ul>
        </section>

        <p className="mt-8 text-sm text-slate-400">
          <Link className="text-emerald-400 hover:underline" to="/">
            Back to John
          </Link>
        </p>
      </main>
      {showAuthModal ? (
        <AuthModal onClose={() => setShowAuthModal(false)} onSuccess={refreshControl} />
      ) : null}
    </div>
  );
}
