import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

export default function DebtorsTable({ code }) {
  const [debtors, setDebtors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 12;

  


  useEffect(() => {
    setLoading(true);
    fetch(`http://10.9.17.137:5009/api/debtors/${code}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        setDebtors(Array.isArray(data.data) ? data.data : []);
        setLoading(false);
      });
  }, [code]);

  const exportToExcel = () => {
    const worksheet = XLSX.utils.json_to_sheet(debtors);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, `Debtors`);
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const dataBlob = new Blob([buffer], { type: 'application/octet-stream' });
    saveAs(dataBlob, `Debtors_${code}.xlsx`);
  };

  // pagination logic (тільки якщо боржників більше 12)
  const indexOfLastRow = currentPage * rowsPerPage;
  const indexOfFirstRow = indexOfLastRow - rowsPerPage;
  const currentDebtors =
    debtors.length <= rowsPerPage ? debtors : debtors.slice(indexOfFirstRow, indexOfLastRow);

  return (
    <div className="p-2 border rounded bg-white shadow min-w-[340px] max-w-xl">
      <div className="flex justify-between items-center mb-2">
        <span className="font-semibold text-base text-brand">Деталізація по боржниках</span>
        <button
          className="bg-brand hover:bg-brandDark text-white px-2 py-1 rounded text-xs"
          onClick={exportToExcel}
        >
          📥 Excel
        </button>
      </div>
      {loading ? (
        <p className="text-sm text-center text-gray-500 py-6">Завантаження...</p>
      ) : (
        <table className="min-w-full border-collapse text-xs">
          <thead>
            <tr className="bg-brand text-white">
              <th className="border px-2 py-1">Код</th>
              <th className="border px-2 py-1">Назва/ПІБ</th>
              <th className="border px-2 py-1">Платіж</th>
              <th className="border px-2 py-1">Сума</th>
            </tr>
          </thead>
          <tbody>
            {currentDebtors.map((debtor, idx) => (
              <tr key={debtor.tin + idx} className={idx % 2 ? 'bg-gray-50' : ''}>
                <td className="border px-2 py-1">{debtor.tin}</td>
                <td className="border px-2 py-1 whitespace-nowrap max-w-[180px] truncate" title={debtor.name}>{debtor.name}</td>
                <td className="border px-2 py-1">{debtor.shot}</td>
                <td className="border px-2 py-1 text-right">{debtor.revenue_total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* pagination (якщо треба) */}
      {debtors.length > rowsPerPage && (
        <div className="flex justify-center gap-1 mt-2">
          {[...Array(Math.ceil(debtors.length / rowsPerPage))].map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentPage(i + 1)}
              className={`px-2 py-1 rounded text-xs ${
                currentPage === i + 1
                  ? 'bg-brand text-white'
                  : 'bg-gray-200 text-gray-600 hover:bg-brand hover:text-white'
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
