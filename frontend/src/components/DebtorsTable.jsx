import React, { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import { ChevronUp, ChevronDown, ChevronsUpDown, Download } from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8001";
const PAGE_SIZE = 12;
const NUMERIC = ["revenue_total", "tin", "shot"];

const COL_LABELS = {
  tin:           "ЄДРПОУ",
  name:          "Назва платника",
  shot:          "Код платежу",
  revenue_total: "Сума надходжень",
};

export default function DebtorsTable({ code, baseUrl }) {
  const [cols,      setCols]      = useState([]);
  const [data,      setData]      = useState([]);
  const [sortField, setSortField] = useState("revenue_total");
  const [sortDir,   setSortDir]   = useState("desc");
  const [page,      setPage]      = useState(1);
  const [loading,   setLoading]   = useState(false);

  const isAll = !code || code === "Σ (усього)" || code?.startsWith("Σ");
  const base = baseUrl ?? `${API_BASE}/api/debtors`;
  const url = isAll
    ? base
    : `${base}/${encodeURIComponent(code)}`;

  useEffect(() => {
    if (!code) return;
    setLoading(true);
    fetch(url)
      .then(r => r.json())
      .then(j => { setCols(j.columns ?? []); setData(j.data ?? []); setPage(1); })
      .finally(() => setLoading(false));
  }, [url, code]);

  const handleSort = col => {
    if (sortField === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortField(col); setSortDir(NUMERIC.includes(col) ? "desc" : "asc"); }
  };

  const sorted = [...data].sort((a, b) => {
    let av = a[sortField], bv = b[sortField];
    if (NUMERIC.includes(sortField)) { av = Number(av); bv = Number(bv); }
    if (av < bv) return sortDir === "asc" ? -1 : 1;
    if (av > bv) return sortDir === "asc" ?  1 : -1;
    return 0;
  });

  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const pageData   = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const exportXlsx = () => {
    if (!data.length) return;
    const ws = XLSX.utils.json_to_sheet(data.map(r => {
      const out = {};
      cols.forEach(c => (out[COL_LABELS[c] ?? c] = r[c]));
      return out;
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Боржники");
    saveAs(
      new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })],
        { type: "application/octet-stream" }),
      `Боржники_${code}.xlsx`
    );
  };

  const SortIcon = ({ col }) => {
    if (sortField !== col) return <ChevronsUpDown size={10} className="opacity-30" />;
    return sortDir === "asc"
      ? <ChevronUp size={10} />
      : <ChevronDown size={10} />;
  };

  return (
    <div className="mt-1 border border-border rounded-lg bg-white shadow-sm overflow-hidden"
         style={{ maxWidth: 860 }}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-surface">
        <span className="font-bold text-[11px] uppercase tracking-wide text-navy2">
          Деталізація боржників
          {code && !isAll && (
            <span className="ml-2 font-mono text-accent">[{code}]</span>
          )}
        </span>
        <button
          onClick={exportXlsx}
          className="flex items-center gap-1.5 px-3 py-1 bg-navy text-white rounded
                     text-[11px] font-bold hover:bg-navy2 transition"
        >
          <Download size={12} /> Експорт
        </button>
      </div>

      {loading ? (
        <div className="text-center text-muted py-6 text-sm">Завантаження...</div>
      ) : sorted.length === 0 ? (
        <div className="text-center text-muted2 py-6 text-sm">Немає даних</div>
      ) : (
        <>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full border-collapse text-[11.5px]">
              <thead>
                <tr className="bg-navy2 text-white">
                  {cols.map(col => (
                    <th
                      key={col}
                      onClick={() => handleSort(col)}
                      className={[
                        "px-3 py-2 font-bold text-[9px] tracking-widest uppercase",
                        "cursor-pointer select-none whitespace-nowrap",
                        col === "name" ? "text-left" : "text-right",
                      ].join(" ")}
                    >
                      <span className="inline-flex items-center gap-1">
                        {COL_LABELS[col] ?? col}
                        <SortIcon col={col} />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageData.map((row, i) => (
                  <tr
                    key={i}
                    className="border-b border-border2 hover:bg-surface transition-colors"
                  >
                    {cols.map(col => (
                      <td
                        key={col}
                        className={[
                          "px-3 py-1.5",
                          col === "name"
                            ? "text-left whitespace-normal align-top text-navy2 font-medium"
                            : "text-right font-mono whitespace-nowrap text-navy",
                        ].join(" ")}
                      >
                        {col === "revenue_total" && row[col] != null
                          ? Number(row[col]).toLocaleString("uk-UA", { minimumFractionDigits: 1 })
                          : row[col]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Пагінація */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-3 py-2
                            border-t border-border bg-surface text-[11px] text-muted">
              <span>
                {sorted.length} записів · стор. {page} з {totalPages}
              </span>
              <div className="flex gap-1">
                <button
                  onClick={() => setPage(1)}
                  disabled={page === 1}
                  className="px-2 py-0.5 rounded border border-border disabled:opacity-40
                             hover:bg-border2 transition font-mono"
                >«</button>
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-2 py-0.5 rounded border border-border disabled:opacity-40
                             hover:bg-border2 transition font-mono"
                >‹</button>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-2 py-0.5 rounded border border-border disabled:opacity-40
                             hover:bg-border2 transition font-mono"
                >›</button>
                <button
                  onClick={() => setPage(totalPages)}
                  disabled={page === totalPages}
                  className="px-2 py-0.5 rounded border border-border disabled:opacity-40
                             hover:bg-border2 transition font-mono"
                >»</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
