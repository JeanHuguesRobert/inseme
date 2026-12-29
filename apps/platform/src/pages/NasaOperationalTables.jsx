import CorpusDataTable from "../components/CorpusDataTable.jsx";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });

function dateColumn(title, data) {
  return {
    title,
    data,
    type: "num",
    render(value, type) {
      const time = Date.parse(value ?? "");
      if (type === "sort" || type === "type") return Number.isFinite(time) ? time : 0;
      return Number.isFinite(time) ? dateFormat.format(time) : "—";
    },
  };
}

const fbfStates = {
  needs_review: "À qualifier",
  recurrence_needs_review: "Récidive — à qualifier",
  historically_corrected: "Correction historique vérifiée",
};
const anomalyColumns = [
  { title: "Anomalie", data: "code" },
  { title: "Dépôt", data: "repository" },
  { title: "État", data: "status" },
  { title: "Exécutions", data: "occurrences", type: "num" },
  dateColumn("Dernière preuve", "last_evidence_at"),
  { title: "Sources", data: null, orderable: false, searchable: false },
];
const anomalySlots = {
  5: (_value, type, row) => {
    if (type !== "display") return "";
    const runs = `https://github.com/${row.repository}/actions/runs/`;
    return (
      <div className="flex flex-col gap-1">
        <a className="text-emerald-300 underline" href={runs + row.run_id}>
          CI observée
        </a>
        {row.packet && (
          <a className="text-emerald-300 underline" href={row.packet}>
            Paquet cognitif
          </a>
        )}
        {row.verification_run && (
          <a className="text-emerald-300 underline" href={runs + row.verification_run}>
            Preuve de correction
          </a>
        )}
      </div>
    );
  },
};

export function NasaAnomalyTable({ items }) {
  return (
    <CorpusDataTable
      caption="Anomalies CI"
      columns={anomalyColumns}
      slots={anomalySlots}
      order={[[4, "desc"]]}
      data={items.map((item) => ({
        ...item,
        status: fbfStates[item.state] || "État inconnu",
      }))}
    />
  );
}

const probeColumns = [
  { title: "Type", data: "kind" },
  { title: "Cible", data: "target" },
  { title: "Résultat", data: "status" },
  { title: "Observation (24 h)", data: "detail" },
];

export function NasaProbeTable({ items }) {
  return (
    <CorpusDataTable
      caption="Sondes locales"
      columns={probeColumns}
      data={items.map((probe) => ({
        kind: probe.kind || "—",
        target: probe.target || "—",
        status: probe.effectiveness
          ? {
              degraded_observed: "Dégradation observée",
              attention_required: "À examiner",
              synthesis_observed: "Synthèse observée",
              expected_test_only: "Test de dégradation conforme",
              unknown: "Non attesté",
            }[probe.effectiveness.state] || "Non attesté"
          : probe.kind === "guide_semantic" && probe.semantic_retrieval === "unknown"
            ? "Non attesté"
            : probe.ok === true
              ? "Réussie"
              : probe.skipped
                ? "Ignorée"
                : "Échec ou état inconnu",
        detail:
          probe.effectiveness && probe.effectiveness.completed != null
            ? `${probe.effectiveness.completed} traitements · ${probe.effectiveness.synthesis_candidates ?? "?"} synthèses candidates · ${probe.effectiveness.documentary_leads ?? "?"} pistes · ${probe.effectiveness.documentary_orientation ?? "?"} orientations · ${probe.effectiveness.coverage || "couverture inconnue"}${probe.effectiveness.matched_expected_tests != null ? " · " + probe.effectiveness.matched_expected_tests + " tests conformes" : ""}${probe.effectiveness.latest_reason ? " · " + probe.effectiveness.latest_reason : ""}${probe.effectiveness.latest_at ? " · preuve " + probe.effectiveness.latest_at : ""}${probe.effectiveness.measured_native_neurons != null ? " · " + probe.effectiveness.measured_native_neurons + " Neurons mesurés" : " · coût natif non attesté"}`
            : "—",
      }))}
    />
  );
}

const jobColumns = [
  { title: "Tâche", data: "id" },
  { title: "Type", data: "kind" },
  { title: "État", data: "status" },
  dateColumn("Dernière exécution", "last_run_at"),
  dateColumn("Prochaine exécution", "next_run_at"),
];

export function NasaJobTable({ items }) {
  return (
    <CorpusDataTable
      caption="Tâches planifiées locales"
      columns={jobColumns}
      data={items.map((job) => ({
        ...job,
        id: job.id || "—",
        kind: job.kind || "—",
        status:
          job.enabled === false
            ? "Désactivée"
            : job.last_ok === false
              ? "Dernière exécution en échec"
              : job.enabled === true
                ? "Activée"
                : "État inconnu",
      }))}
    />
  );
}

const continuationColumns = [
  { title: "Continuation", data: "title" },
  { title: "Dépôt", data: "repo" },
  { title: "Priorité", data: "priority" },
  { title: "État", data: "status" },
  dateColumn("Mise à jour", "updated_at"),
];

export function NasaContinuationTable({ items }) {
  return (
    <CorpusDataTable
      caption="Continuations actives"
      columns={continuationColumns}
      order={[[4, "desc"]]}
      data={items.map((entry) => ({
        ...entry,
        title:
          entry.title && entry.id ? `${entry.title} · ${entry.id}` : entry.title || entry.id || "—",
        repo: entry.repo || "Corpus",
        priority: entry.priority || "—",
        status: entry.status || "État inconnu",
      }))}
    />
  );
}
