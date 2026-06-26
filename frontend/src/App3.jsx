import React, { useState, useEffect } from "react";
import DataTable from "./components/DataTable";
import { Menu, Loader2 } from "lucide-react";

const TABLES = [
  { key: "plan",   title: "Надходження до ДБ в рахунок погашення податкового боргу",   url: "http://10.9.16.27:5009/api/rows" },
  { key: "matrix", title: "Надходження ЄВ в рахунок погашення заборгованості", url: "http://10.9.16.27:5009/api/rows" },
];

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState(TABLES[0].key);
  const [rows, setRows] = useState({});
  const [busy, setBusy] = useState(false);

  async function fetchTab(tab) {
    setBusy(true);
    try {
      const r   = await fetch(tab.url);
      const j   = await r.json();
      const cols = j.columns ?? [];
      const arr  = Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : [];
      setRows((p) => ({ ...p, [tab.key]: { cols, arr } }));
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const tab = TABLES.find((t) => t.key === active);
    if (tab && !rows[tab.key]) fetchTab(tab);
  }, [active]);

  const cur = rows[active] ?? { cols: [], arr: [] };

  return (
    <div className="min-h-screen font-sans bg-brandLight flex flex-col">
      {/* HEADER */}
      <header className="bg-brandDark shadow flex items-center justify-between px-4 py-3 sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <img src="/logo.svg" className="h-9" />
          <span className="font-semibold text-xl text-white">        Виконання індикативів в поточному місяці</span>
        </div>
        {/* Desktop nav */}
        <nav className="flex gap-2">
          {TABLES.map((t) => (
            <button
              key={t.key}
              onClick={() => setActive(t.key)}
              className={
                "px-4 py-2 rounded-t-md font-medium transition " +
                (active === t.key
                  ? "bg-brand text-white shadow"
                  : "bg-brandDark hover:bg-brandLight")
              }
            >
              {t.title}
            </button>
          ))}
        </nav>
        {/* Burger menu */}
        <button className="md:hidden" onClick={() => setMenuOpen(v=>!v)}>
          <Menu size={28} className="text-brand" />
        </button>
      </header>
      {/* Drawer menu */}
      <div
        className={`fixed top-0 left-0 h-full w-60 bg-white shadow-lg z-40 transition-transform duration-300 ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        } md:flex`}
        style={{willChange:'transform'}}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center gap-2 px-4 py-3">
            <img src="/logo.svg" alt="logo" className="h-8" />
            <span className="font-semibold text-lg text-brandDark">Dashboard</span>
          </div>
          {TABLES.map((t) => (
            <button
              key={t.key}
              onClick={() => { setActive(t.key); setMenuOpen(false); }}
              className={
                "text-left px-6 py-3 border-b border-brandLight font-medium " +
                (active === t.key
                  ? "bg-brand text-brandDark"
                  : "hover:bg-brand text-brandDark")
              }
            >
              {t.title}
            </button>
          ))}
        </div>
      </div>
      {/* OVERLAY для Drawer */}
      {menuOpen && <div className="fixed inset-0 bg-black/10 z-30" onClick={()=>setMenuOpen(false)} />}
      {/* MAIN */}
      <main className="flex-1 p-4">
        <h1 className="text-2xl font-semibold text-brandDark mb-4">{TABLES.find(t=>t.key===active).title}</h1>
        {busy && !cur.arr.length ? (
          <div className="flex items-center justify-center h-48 text-slate-500">
            <Loader2 className="animate-spin size-8" />
          </div>
        ) : cur.arr.length ? (
          <DataTable columns={cur.cols} rows={cur.arr} title={TABLES.find(t=>t.key===active).title} />
        ) : (
          <p className="text-center text-slate-500">Дані відсутні.</p>
        )}
      </main>
      {/* FOOTER */}
      <footer className="text-center text-xs py-2 text-slate-600 bg-white border-t">
        © 2025 13-01 unit • Dev: d13-frolov@sts.local (IP2194)
      </footer>
    </div>
  );
}
