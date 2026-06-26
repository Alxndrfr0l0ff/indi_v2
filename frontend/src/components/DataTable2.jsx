import React, { useState } from "react";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import DebtorsTable from './DebtorsTable';

const PINNED_COUNT = 10; 
const PINNED_W = 120;
const DATE_W = 90;

function getPinnedLeft(idx) {
  return idx * PINNED_W;
}

export default function DataTable({ columns, rows, title }) {
  const [expandedCode, setExpandedCode] = useState(null);

  const toggleRow = (code) => {
    setExpandedCode(prev => (prev === code ? null : code));
  };

  const exportToExcel = () => {
    console.log("exportToExcel викликано!");

    if (!rows.length || !columns.length) {
      console.warn("Немає даних для експорту!");
      alert("Немає даних для експорту!");
      return;
    }

    const exportRows = rows.map(row => {
      const newRow = {};
      columns.forEach(col => {
        newRow[col] = row[col] ?? '';
      });
      return newRow;
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows, { header: columns });
    const workbook = XLSX.utils.book_new();
    
    const safeSheetName = title.substring(0, 31);
    XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);

    const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const data = new Blob([excelBuffer], { type: "application/octet-stream" });
    saveAs(data, `${safeSheetName}.xlsx`);

    console.log("Експорт завершено!");
  };

  if (!columns?.length) return null;

  return (
    <div className="w-full overflow-x-auto border border-border rounded-lg shadow bg-white">
      <div className="flex justify-end p-2">
        <button
          onClick={exportToExcel}
          className="px-4 py-1 bg-brand text-white rounded shadow hover:bg-brandDark transition"
        >
          📥 Експорт в Excel
        </button>
      </div>
      <table className="min-w-full border-collapse table-fixed text-base font-sans">
        <thead>
          <tr>
            <th></th>
            {columns.map((col, idx) => (
              <th
                key={col}
                className={
                  "px-2 py-2 border-b border-border font-semibold text-sm whitespace-pre-wrap break-words text-center bg-brand text-white " +
                  (idx < PINNED_COUNT ? "sticky left-0 z-20 shadow-right" : "")
                }
                style={
                  idx < PINNED_COUNT
                    ? { left: getPinnedLeft(idx), minWidth: PINNED_W, maxWidth: PINNED_W, borderRight: 'none' }
                    : { minWidth: DATE_W }
                }
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ridx) => {
            const isTotal = row.CODE?.toString().startsWith("Σ");
            return (
              <React.Fragment key={ridx}>
                <tr className={
                  isTotal
                    ? "bg-brandGreen text-white font-bold"
                    : ridx % 2 === 1 ? "bg-zebra" : "bg-white"
                }>
                  <td>
                    <button
                      className="px-2 py-1 bg-gray-200 rounded"
                      onClick={() => toggleRow(row.CODE)}
                    >
                      {expandedCode === row.CODE ? '−' : '+'}
                    </button>
                  </td>
                  {columns.map((col, idx) => (
                    <td key={col}
                      className={
                        "px-2 py-1 border-b border-border align-middle text-right " +
                        (idx < PINNED_COUNT ? "sticky left-0 z-10 bg-inherit shadow-right" : "") +
                        (idx === 0 ? "font-bold text-left" : "")
                      }
                      style={
                        idx < PINNED_COUNT
                          ? { left: getPinnedLeft(idx), minWidth: PINNED_W, maxWidth: PINNED_W, borderRight: 'none' }
                          : { minWidth: DATE_W }
                      }
                    >
                      {(row[col] === null || row[col] === undefined) ? "" : row[col]}
                    </td>
                  ))}
                </tr>
                {expandedCode === row.CODE && (
                  <tr>
                    <td colSpan={columns.length + 1}>
                      <DebtorsTable code={row.CODE} />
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
