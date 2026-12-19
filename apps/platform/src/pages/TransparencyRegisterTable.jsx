import CorpusDataTable from "../components/CorpusDataTable.jsx";

const populationFormat = new Intl.NumberFormat("fr-FR");
const fixedColumns = [
  { title: "Commune", data: "name" },
  {
    title: "Population",
    data: "population",
    type: "num",
    render(value, type) {
      if (type === "sort" || type === "type") return value ?? 0;
      return value === null ? "—" : populationFormat.format(value);
    },
  },
  { title: "Score", data: "score", type: "num" },
];

export default function TransparencyRegisterTable({ communes, criteria, formatScore, scoreColor }) {
  // Index criterion values so their keys are never read as DataTables property paths.
  const columns = [
    ...fixedColumns,
    ...criteria.map(({ label }, index) => ({ title: label, data: `criteria.${index}` })),
  ];
  const slots = {
    2: (score, type, _row) => {
      if (type === "display") {
        return <span className={`font-semibold ${scoreColor(score)}`}>{formatScore(score)}</span>;
      }
      return type === "filter" ? formatScore(score) : score;
    },
  };

  return (
    <CorpusDataTable
      key={JSON.stringify(criteria.map(({ key, label }) => [key, label]))}
      caption="Communes référencées"
      columns={columns}
      slots={slots}
      data={communes.map((commune) => ({
        name: commune.commune_name || "—",
        population: commune.population ? Number(commune.population) : null,
        score: commune.score,
        criteria: criteria.map(({ key }) => (commune[key] ? "Oui" : "Non")),
      }))}
    />
  );
}
