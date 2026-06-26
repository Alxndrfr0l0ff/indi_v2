import React, { useState, useEffect, useCallback } from "react";
import logoUrl from "../logo.svg";
import { Loader2 } from "lucide-react";
import DataTable from "./components/DataTable";
import ExpTable from "./components/ExpTable";

// ── Конфіг вкладок ────────────────────────────────────────────────────────────
const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8001";

const TABS = [
  {
    key:         "db",
    title:       "Надходження до ДБ в рахунок погашення податкового боргу",
    url:         `${API_BASE}/api/rows`,
    debtorsUrl:  `${API_BASE}/api/debtors`,
  },
  {
    key:         "esv",
    title:       "Надходження ЄВ в рахунок погашення заборгованості",
    url:         `${API_BASE}/api/esv_rows`,
    debtorsUrl:  `${API_BASE}/api/esv_debtors`,
  },
];

// ── Хелпери дат ───────────────────────────────────────────────────────────────
function toApiDate(iso) {
  // "2026-05-01" → "01.05.2026"
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function firstOfMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [active,    setActive]    = useState(TABS[0].key);
  const [startDate, setStartDate] = useState(firstOfMonthIso());
  const [endDate,   setEndDate]   = useState(todayIso());
  const [data,      setData]      = useState({});   // { db: {cols,rows}, esv: ... }
  const [busy,      setBusy]      = useState(false);
  const [error,     setError]     = useState(null);

  const fetchTab = useCallback(async (tabKey, start, end) => {
    const tab = TABS.find(t => t.key === tabKey);
    setBusy(true);
    setError(null);
    try {
      const url = `${tab.url}?start_date=${toApiDate(start)}&end_date=${toApiDate(end)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setData(prev => ({
        ...prev,
        [tabKey]: { cols: j.columns ?? [], rows: j.data ?? [] },
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);

  // Завантаження при зміні вкладки або дат
  useEffect(() => {
    fetchTab(active, startDate, endDate);
  }, [active, startDate, endDate, fetchTab]);

  const cur = data[active] ?? { cols: [], rows: [] };

  return (
    <div className="min-h-screen flex flex-col bg-[#f0f2f5]">

      {/* ── HEADER ── */}
      <header className="bg-navy flex items-center justify-between px-4 h-[46px] flex-shrink-0">
        <div className="flex items-center gap-3">
          <img src={logoUrl} className="h-7 opacity-90" alt="logo" />
          <div className="w-px h-5 bg-white/10" />
          <span className="text-white/90 font-bold text-[11.5px] tracking-[.05em] uppercase">
            Індикативи та пріоритетні напрямки роботи
          </span>
        </div>
        {/* Вибір діапазону дат */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-white/40 font-mono text-[9px] uppercase tracking-widest">З</span>
            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={e => setStartDate(e.target.value)}
              className="bg-white/10 border border-white/15 text-white font-mono text-[11px]
                         rounded px-2 py-[3px] focus:outline-none focus:border-accent
                         [color-scheme:dark]"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-white/40 font-mono text-[9px] uppercase tracking-widest">По</span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={e => setEndDate(e.target.value)}
              className="bg-white/10 border border-white/15 text-white font-mono text-[11px]
                         rounded px-2 py-[3px] focus:outline-none focus:border-accent
                         [color-scheme:dark]"
            />
          </div>
        </div>
      </header>

      {/* ── TABS ── */}
      <div className="bg-navy2 px-4 flex gap-1 border-b border-white/10">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setActive(t.key)}
            className={[
              "px-4 py-2 text-[11px] font-bold tracking-wide uppercase transition-all",
              active === t.key
                ? "text-white border-b-2 border-accent"
                : "text-white/40 hover:text-white/70 border-b-2 border-transparent",
            ].join(" ")}
          >
            {t.title}
          </button>
        ))}
      </div>

      {/* ── MAIN ── */}
      <main className="flex-1 p-3 overflow-hidden">
        {busy ? (
          <div className="flex items-center justify-center h-48 text-muted gap-2">
            <Loader2 className="animate-spin size-5" />
            <span className="text-sm">Завантаження даних...</span>
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-48">
            <div className="bg-red-bg border border-red/20 rounded-lg px-6 py-4 text-red text-sm font-mono">
              ⚠ {error}
            </div>
          </div>
        ) : cur.rows.length ? (
          <>
            <DataTable
              columns={cur.cols}
              rows={cur.rows}
              title={TABS.find(t => t.key === active).title}
              debtorsUrl={TABS.find(t => t.key === active).debtorsUrl}
            />
            {active === "db" && <ExpTable />}
          </>
        ) : (
          <div className="flex items-center justify-center h-48 text-muted text-sm">
            Немає даних за вибраний період
          </div>
        )}
      </main>

    </div>
  );
}
