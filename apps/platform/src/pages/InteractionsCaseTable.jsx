import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CorpusDataTable from "../components/CorpusDataTable.jsx";

const columns = [
  { title: "Dossier", data: "title" },
  { title: "Correspondant", data: "counterparty" },
  { title: "État", data: "status" },
  { title: "Ouvert", data: "open" },
  { title: "Visibilité", data: "disclosure" },
  { title: "Points de veille", data: "watchCount", type: "num", defaultContent: "—" },
];

function CaseLink({ id, title }) {
  const [params] = useSearchParams();
  if (!id) return <span>{title}</span>;
  const selected = params.get("id") === id;
  const next = new URLSearchParams(params);
  next.set("id", id);
  return (
    <Link
      to={{ search: next.toString() }}
      aria-current={selected ? "true" : undefined}
      className="text-emerald-300 underline aria-current:font-semibold"
    >
      {title}
    </Link>
  );
}

const slots = {
  0: (title, type, row) => {
    if (type === "display") return <CaseLink id={row.id} title={title} />;
    return type === "filter" && row.id ? `${title} ${row.id}` : title;
  },
};

export default function InteractionsCaseTable({ cases }) {
  const data = useMemo(
    () =>
      cases.map((row) => ({
        id: row.packet_id,
        title: row.subject || row.packet_id || "—",
        counterparty: row.counterparty_label || "—",
        status: row.status_display || "—",
        open: row.is_open === true ? "Oui" : row.is_open === false ? "Non" : "—",
        disclosure: row.disclosure || "—",
        watchCount: row.next_watch_count ?? null,
      })),
    [cases]
  );

  return (
    <CorpusDataTable caption="Dossiers d’interaction" columns={columns} data={data} slots={slots} />
  );
}
