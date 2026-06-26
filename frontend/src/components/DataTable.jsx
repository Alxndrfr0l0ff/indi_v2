import React, { useState, useRef } from "react";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import { Download, ChevronRight, ChevronDown } from "lucide-react";
import DebtorsTable from "./DebtorsTable";

// ── Конфіг колонок ────────────────────────────────────────────────────────────
// Дата-колонки: DD.MM.YYYY — решта фіксовані (sticky)
const FROZEN_W = 115;  // px кожна frozen колонка
const DATE_W   = 72;   // px кожна date колонка

// Назви для заголовків (якщо Oracle повертає великим регістром)
const COL_LABELS = {
  CODE:                    "Код",
  "План":                  "План",
  "Реал.факт":             "Реал. факт",
  "Матриця":               "Матриця",
  "Разом":                 "Разом",
  "Абсолютне відхилення":  "Абс. відхилення",
  "Рівень виконання, %":   "Рівень вик., %",
  "Очікувані":             "Очікувані",
  "Очікувані за місяць":   "Очік. за місяць",
  "Очік. рівень вик,%":    "Очік. рівень, %",
};

function isDateCol(col) {
  // Формат DD.MM.YYYY
  return /^\d{2}\.\d{2}\.\d{4}$/.test(col);
}

function isNegative(val) {
  return val !== null && val !== undefined && val !== "" && Number(val) < 0;
}

function isTotal(row) {
  return String(row.CODE ?? "").startsWith("Σ");
}

function fmtNum(val) {
  if (val === null || val === undefined || val === "") return "";
  const n = Number(val);
  if (isNaN(n)) return val;
  return n.toLocaleString("uk-UA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

// ── DataTable ─────────────────────────────────────────────────────────────────
export default function DataTable({ columns, rows, title, debtorsUrl }) {
  const [expanded, setExpanded] = useState(null);
  const tableRef = useRef(null);

  if (!columns?.length) return null;

  const frozenCols = columns.filter(c => !isDateCol(c));
  const dateCols   = columns.filter(c => isDateCol(c));

  // ── Експорт ──
  const exportXlsx = () => {
    const ws = XLSX.utils.json_to_sheet(
      rows.map(r => {
        const out = {};
        columns.forEach(c => (out[COL_LABELS[c] ?? c] = r[c]));
        return out;
      }),
      { header: columns.map(c => COL_LABELS[c] ?? c) }
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31));
    saveAs(
      new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })],
        { type: "application/octet-stream" }),
      `${title.slice(0, 40)}.xlsx`
    );
  };

  return (
    <div className="flex flex-col gap-0 rounded-lg border border-border shadow-sm bg-white overflow-hidden">

      {/* Toolbar */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-surface flex-shrink-0">
        <span className="text-[11px] font-bold uppercase tracking-wide text-muted">
          {rows.length > 0 && `${rows.length - 1} рядків`}
        </span>
        <button
          onClick={exportXlsx}
          className="flex items-center gap-1.5 px-3 py-1 bg-navy text-white rounded
                     text-[11px] font-bold hover:bg-navy2 transition"
        >
          <Download size={12} /> Експорт в Excel
        </button>
      </div>

      {/* Table wrapper */}
      <div
        ref={tableRef}
        className="overflow-auto scrollbar-thin"
        style={{ maxHeight: "calc(100vh - 160px)" }}
      >
        <table
          className="border-collapse text-[11.5px]"
          style={{ tableLayout: "fixed", minWidth: frozenCols.length * FROZEN_W + dateCols.length * DATE_W }}
        >
          {/* ── THEAD ── */}
          <thead className="sticky top-0 z-20">
            <tr>
              {/* expand toggle col */}
              <th
                className="sticky left-0 z-30 bg-navy border-r border-white/10"
                style={{ width: 32, minWidth: 32 }}
              />
              {/* frozen cols */}
              {frozenCols.map((col, i) => (
                <th
                  key={col}
                  className="bg-navy text-white font-bold text-[9px] tracking-widest uppercase
                             px-2 py-2 text-center whitespace-pre-wrap border-r border-white/10"
                  style={{
                    position:  "sticky",
                    left:      32 + i * FROZEN_W,
                    zIndex:    25,
                    width:     FROZEN_W,
                    minWidth:  FROZEN_W,
                    maxWidth:  FROZEN_W,
                  }}
                >
                  {COL_LABELS[col] ?? col}
                </th>
              ))}
              {/* date cols */}
              {dateCols.map(col => (
                <th
                  key={col}
                  className="bg-navy2 text-white/70 font-mono font-medium text-[9px]
                             px-1 py-2 text-center whitespace-nowrap border-r border-white/10"
                  style={{ width: DATE_W, minWidth: DATE_W }}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>

          {/* ── TBODY ── */}
          <tbody>
            {rows.map((row, ridx) => {
              const tot  = isTotal(row);
              const code = row.CODE ?? row.code;
              const open = expanded === code;

              const rowBase = tot
                ? "bg-green text-white font-bold"
                : ridx % 2 === 1
                  ? "bg-zebra hover:bg-border2"
                  : "bg-white hover:bg-border2";

              return (
                <React.Fragment key={ridx}>
                  <tr className={`${rowBase} transition-colors`}>
                    {/* Expand button */}
                    <td
                      className="sticky left-0 z-10 border-r border-border text-center bg-inherit"
                      style={{ width: 32, minWidth: 32 }}
                    >
                      <button
                        onClick={() => setExpanded(prev => prev === code ? null : code)}
                        className={[
                          "w-5 h-5 rounded flex items-center justify-center mx-auto transition",
                          tot ? "text-white/70 hover:text-white" : "text-muted hover:text-navy",
                        ].join(" ")}
                        title="Деталізація боржників"
                      >
                        {open
                          ? <ChevronDown size={13} />
                          : <ChevronRight size={13} />}
                      </button>
                    </td>

                    {/* Frozen cells */}
                    {frozenCols.map((col, i) => {
                      const val = row[col];
                      const neg = !tot && isNegative(val);
                      return (
                        <td
                          key={col}
                          className={[
                            "px-2 py-1.5 border-r border-b border-border bg-inherit",
                            i === 0
                              ? "font-bold text-left"
                              : "text-right font-mono",
                            neg ? "text-red" : "",
                          ].join(" ")}
                          style={{
                            position: "sticky",
                            left:     32 + i * FROZEN_W,
                            zIndex:   10,
                            width:    FROZEN_W,
                            minWidth: FROZEN_W,
                            maxWidth: FROZEN_W,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {i === 0 ? (val ?? "") : fmtNum(val)}
                        </td>
                      );
                    })}

                    {/* Date cells */}
                    {dateCols.map(col => {
                      const val = row[col];
                      return (
                        <td
                          key={col}
                          className={[
                            "px-1 py-1.5 border-r border-b border-border text-right font-mono",
                            isNegative(val) && !tot ? "text-red" : "",
                          ].join(" ")}
                          style={{ width: DATE_W, minWidth: DATE_W }}
                        >
                          {fmtNum(val)}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Expandable debtors row */}
                  {open && (
                    <tr>
                      <td
                        colSpan={columns.length + 1}
                        className="px-4 py-2 bg-surface border-b border-border"
                      >
                        <DebtorsTable code={code} baseUrl={debtorsUrl} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
