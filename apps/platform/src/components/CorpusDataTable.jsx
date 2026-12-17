import DataTable from "datatables.net-react";
import DataTablesCore from "datatables.net-dt";
import "datatables.net-dt/css/dataTables.dataTables.css";

// eslint-disable-next-line react-hooks/rules-of-hooks -- DataTables registration, not a React hook.
DataTable.use(DataTablesCore);
const textRenderer = DataTablesCore.render.text();

export default function CorpusDataTable({ data, columns, slots, caption, order = [] }) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <DataTable
        className="display w-full"
        data={data}
        columns={columns.map((column, index) =>
          column.render || slots?.[index] || (column.name && slots?.[column.name])
            ? column
            : { ...column, render: textRenderer }
        )}
        slots={slots}
        options={{
          order,
          autoWidth: false,
          lengthChange: false,
          pageLength: 10,
          language: {
            search: "Rechercher",
            emptyTable: "Aucune ligne",
            zeroRecords: "Aucun résultat",
            info: "_START_–_END_ sur _TOTAL_",
            infoEmpty: "0 résultat",
            infoFiltered: " (sur _MAX_ lignes)",
          },
        }}
      >
        <caption className="sr-only">{caption}</caption>
      </DataTable>
    </div>
  );
}
