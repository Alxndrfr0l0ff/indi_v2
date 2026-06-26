import React, { useEffect, useState } from "react";

export default function ZvedActionsDetailTable({ vid }) {
  const [data, setData] = useState([]);
  const [columns, setColumns] = useState([
    "pk", "cnt_debtors", "sum_debt", "cnt_pog_curm", "sum_pog_curm", "cnt_new",
    "sum_new", "cnt_oprac", "level_opr_cnt", "level_opr_cnt_old", "sum_oprac", "level_opr_sum",
    "level_opr_sum_old", "cnt_neopr", "cnt_sz"
  ]);
  useEffect(() => {
    fetch(`http://10.9.17.137:5009/api/actions_detail/${encodeURIComponent(vid)}`)
      .then(r => r.json())
      .then(j => setData(j.data ?? []));
  }, [vid]);
  return (
    <div className="overflow-x-auto">
      <div className="font-semibold text-brand-dark py-2">Деталізація по керуючих ({vid})</div>
      <table className="min-w-full text-xs border-separate border-spacing-0">
        <thead>
          <tr className="bg-brand-light text-brand-dark">
            {columns.map(col => (
              <th key={col} className="px-2 py-1 border border-slate-200 font-semibold text-center">
                {col === "pk" ? "ПІБ Податкового керуючого" :
                 col === "cnt_debtors" ? "Клк. боржників" :
                 col === "sum_debt" ? "Сума боргу" :
                 col === "cnt_pog_curm" ? "Погашено в поточному місяці (к-сть)" :
                 col === "sum_pog_curm" ? "Погашенов поточному місяці (сума)" :
                 col === "cnt_new" ? "Новостворені (2 ост місяці) (к-сть)" :
                 col === "sum_new" ? "Новостворені (2 ост місяці) (сума)" :
                 col === "cnt_oprac" ? "Клк. опрацьованих (Ріш. та/або с/з)" :
                 col === "level_opr_cnt" ? "Рівень опрац., %" :
                 col === "level_opr_cnt_old" ? "Рівень опрац. (без нових), %" :
                 col === "sum_oprac" ? "Опрацьовано (сума)" :
                 col === "level_opr_sum" ? "Рівень опрац., % (по сумі)" :
                 col === "level_opr_sum_old" ? "Рівень опрац.,% (по сумі, без нових)" :
                 col === "cnt_neopr" ? "Неопрацьовано" :
                 col === "cnt_sz" ? "Передано мат. на стягнення в поточному місяці" : col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, idx) => (
            <tr key={idx} className="even:bg-slate-50">
              {columns.map(col => (
                <td key={col} className="px-2 py-1 border border-slate-200 text-center whitespace-nowrap">
                  {row[col]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
