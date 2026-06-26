import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

export default function DebtorsTable({ code }) {
  const [debtors, setDebtors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 10;

  useEffect(() => {
    setLoading(true);
    fetch(`http://10.9.17.137:5009/api/debtors/${code}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        setDebtors(data.data);
        setLoading(false);
      });
  }, [code]);

  const exportToExcel = () => {
    const worksheet = XLSX.utils.json_to_sheet(debtors);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, `Debtors_${code}`);
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const data = new Blob([buffer], { type: 'application/octet-stream' });
    saveAs(data, `Debtors_${code}.xlsx`);
  };

  // pagination logic
  const indexOfLastRow = currentPage * rowsPerPage;
  const indexOfFirstRow = indexOfLastRow - rowsPerPage;
  const currentDebtors = debtors.slice(indexOfFirstRow, indexOfLastRow);

  return (
    <div className="p-2 border rounded bg-gray-50">
      <button
        className="mb-2 bg-brandGreen text-white px-2 py-1 rounded"
        onClick={exportToExcel}
      >
        📥 Експорт в Excel
      </button>

      {loading ? <p>Loading...</p> : (
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-brand text-white">
              <th className="border px-2 py-1">Код ЄДРПОУ/РНОКПП</th>
              <th className="border px-2 py-1">Назва/ПІБ</th>
              <th className="border px-2 py-1">Платіж</th>
              <th className="border px-2 py-1">Сума надходжень</th>
            </tr>
          </thead>
          <tbody>
            {currentDebtors.map((debtor, idx) => (
              <tr key={idx} className={idx % 2 ? 'bg-gray-100' : ''}>
                <td className="border px-2 py-1">{debtor.tin}</td>
                <td className="border px-2 py-1">{debtor.name}</td>
                <td className="border px-2 py-1">{debtor.shot}</td>
                <td className="border px-2 py-1">{debtor.revenue_total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* pagination */}
      <div className="mt-2">
        {[...Array(Math.ceil(debtors.length / rowsPerPage))].map((_, i) => (
          <button
            key={i}
            onClick={() => setCurrentPage(i + 1)}
            className={`mx-1 px-2 py-1 rounded ${currentPage === i + 1 ? 'bg-brand text-white' : 'bg-gray-300'}`}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
