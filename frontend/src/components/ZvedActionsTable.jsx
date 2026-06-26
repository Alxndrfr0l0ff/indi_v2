import React, { useEffect, useState } from "react";
import ZvedActionsDetailTable from "./ZvedActionsDetailTable";

export default function ZvedActionsTable() {
  const [data, setData] = useState([]);
  const [expandedVid, setExpandedVid] = useState(null);
  const [columns, setColumns] = useState([
    "vid", "pk", "cnt_debtors", "sum_debt", "cnt_pog_curm", "sum_pog_curm", "cnt_new",
    "sum_new", "cnt_oprac", "level_opr_cnt", "level_opr_cnt_old", "sum_oprac", "level_opr_sum",
    "level_opr_sum_old", "cnt_neopr", "cnt_sz"
  ]);

  

  useEffect(() => {
    fetch("http://10.9.17.137:5009/api/actions_summary")
      .then(r => r.json())
      .then(j => setData(j.data ?? []));
  }, []);

  
  return (
    <div className="overflow-auto rounded-xl border bg-white mt-6">
      <div className="font-semibold text-lg px-4 py-2 text-brand-dark">Стан позовної роботи по боржниках - фізособах</div>
      <table className="min-w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr className="bg-brand text-white">
            <th></th>
            {columns.map(col => (
              <th key={col} className="px-2 py-1 border border-slate-200 font-semibold whitespace-pre-line text-center">
                {col === "vid" ? "Код відділу" :
                 col === "pk" ? "ПІБ Податкового керуючого" :
                 col === "cnt_debtors" ? "Клк. боржників" :
                 col === "sum_debt" ? "Сума боргу" :
                 col === "cnt_pog_curm" ? "Погашено в поточному місяці (к-сть)" :
                 col === "sum_pog_curm" ? "Погашено в поточному місяці (сума)" :
                 col === "cnt_new" ? "Новостворені (2 ост місяці) (к-сть)" :
                 col === "sum_new" ? "Новостворені (2 ост місяці)  (сума)" :
                 col === "cnt_oprac" ? "Опрацьовано (Ріш. та/або с/з)" :
                 col === "level_opr_cnt" ? "Рівень опрац., % (к-сть)" :
                 col === "level_opr_cnt_old" ? "Рівень опрац.(без нових), %" :
                 col === "sum_oprac" ? "Опрацьовано (сума)" :
                 col === "level_opr_sum" ? "Рівень опрац. (сума), %" :
                 col === "level_opr_sum_old" ? "Рівень опрац. (сума, без нових), %" :
                 col === "cnt_neopr" ? "Неопрацьовано" :
                 col === "cnt_sz" ? "Передано мат. на стягнення в поточному місяці" : col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
  {data.map((row, idx) => {
    const isTotalRow = idx === data.length - 1; // останній рядок
    let cntSzValue = row["cnt_sz"];

    // Якщо це останній рядок, рахуємо підсумок по стовпчику cnt_sz вручну
    if (isTotalRow) {
      cntSzValue = data
        .slice(0, -1) // усі крім останнього
        .reduce((sum, r) => sum + (Number(r["cnt_sz"]) || 0), 0);
    }

    return (
      <React.Fragment key={idx}>
        <tr className="even:bg-slate-50">
          <td className="text-center align-middle">
            {row.pk === "ВСЬОГО по відділу" && (
              <button
                className="text-lg text-brand hover:text-brand-dark"
                onClick={() => setExpandedVid(expandedVid === row.vid ? null : row.vid)}
                title="Деталізувати по керуючих"
              >
                {expandedVid === row.vid ? "−" : "+"}
              </button>
            )}
          </td>
          {columns.map(col => (
            <td
              key={col}
              className="px-2 py-1 border border-slate-200 text-center whitespace-nowrap"
              style={col === "name" ? { textAlign: "left" } : {}}
            >
              {/* В останньому рядку для cnt_sz показуємо вручну підрахований підсумок */}
              {isTotalRow && col === "cnt_sz" ? cntSzValue : row[col]}
            </td>
          ))}
        </tr>
        {expandedVid === row.vid && (
          <tr>
            <td colSpan={columns.length + 1} className="bg-slate-100 px-4">
              <ZvedActionsDetailTable vid={row.vid} />
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  })}
</tbody>
      </table>
    </div>
  );
}
