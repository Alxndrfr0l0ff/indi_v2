import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, ChevronDown, Loader2, ChevronsUpDown, ChevronUp } from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8001";
const PAGE_SIZE = 100;

const SUMMARY_COLS = [
  { key: "code",        label: "Відділ",     w: 90,  num: false },
  { key: "cnt",         label: "Платників",  w: 75,  num: true  },
  { key: "borg",        label: "Борг заг.",  w: 85,  num: true  },
  { key: "borg_pp",     label: "Борг ПП",    w: 80,  num: true  },
  { key: "borg_vat",    label: "Борг ПДВ",   w: 80,  num: true  },
  { key: "f_db",        label: "Факт ДБ",    w: 80,  num: true  },
  { key: "f_pp",        label: "Факт ПП",    w: 75,  num: true  },
  { key: "f_vat",       label: "Факт ПДВ",   w: 75,  num: true  },
  { key: "exp_db",      label: "Очік. ДБ",   w: 80,  num: true  },
  { key: "exp_pp",      label: "Очік. ПП",   w: 75,  num: true  },
  { key: "exp_vat",     label: "Очік. ПДВ",  w: 75,  num: true  },
  { key: "rev_rem_db",  label: "Залиш. ДБ",  w: 80,  num: true  },
  { key: "rev_rem_pp",  label: "Залиш. ПП",  w: 75,  num: true  },
  { key: "rev_rem_vat", label: "Залиш. ПДВ", w: 75,  num: true  },
];

const DETAIL_COLS = [
  { key: "name",        label: "Платник",    w: 220, num: false },
  { key: "tin",         label: "ІПН",        w: 90,  num: false },
  { key: "stan",        label: "Стан",       w: 50,  num: false },
  { key: "ea",          label: "ЕА",         w: 55,  num: true  },
  { key: "pk",          label: "Кер.",       w: 80,  num: false },
  { key: "borg",        label: "Борг заг.",  w: 80,  num: true  },
  { key: "borg_pp",     label: "Борг ПП",    w: 75,  num: true  },
  { key: "borg_vat",    label: "Борг ПДВ",   w: 75,  num: true  },
  { key: "f_db",        label: "Факт ДБ",    w: 75,  num: true  },
  { key: "exp_db",      label: "Очік. ДБ",   w: 80,  num: true, editable: true },
  { key: "exp_pp",      label: "Очік. ПП",   w: 80,  num: true, editable: true, warnHint: "Лише частка держбюджету (90%) від податку на прибуток" },
  { key: "exp_vat",     label: "Очік. ПДВ",  w: 80,  num: true, editable: true },
  { key: "rev_rem_db",  label: "Залиш. ДБ",  w: 80,  num: true  },
  { key: "rev_rem_pp",  label: "Залиш. ПП",  w: 75,  num: true  },
  { key: "rev_rem_vat", label: "Залиш. ПДВ", w: 75,  num: true  },
];

function fmtNum(val) {
  if (val === null || val === undefined || val === "") return "";
  const n = Number(val);
  if (isNaN(n)) return val;
  return n.toLocaleString("uk-UA", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

function isTotal(row) {
  return String(row.code ?? "").startsWith("Σ");
}

// ── Іконка сортування ─────────────────────────────────────────────────────────
function SortIcon({ col, sortBy, sortDir }) {
  if (sortBy !== col) return <ChevronsUpDown size={10} className="opacity-30 ml-0.5" />;
  return sortDir === "asc"
    ? <ChevronUp size={10} className="ml-0.5" />
    : <ChevronDown size={10} className="ml-0.5" />;
}

// ── Редагована клітинка для exp_db / exp_pp / exp_vat ─────────────────────────
function EditableCell({ tin, field, value, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft,   setDraft]   = useState("");
  const [saving,  setSaving]  = useState(false);
  const [err,     setErr]     = useState(null);
  const [pos,     setPos]     = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);

  const startEdit = () => {
    if (triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      // Розташовуємо попап під клітинкою, але не за межами екрану
      const popupWidth = 220;
      let left = r.left;
      if (left + popupWidth > window.innerWidth - 16) {
        left = window.innerWidth - popupWidth - 16;
      }
      setPos({ top: r.bottom + 6, left: Math.max(8, left) });
    }
    setDraft(value != null ? String(value).replace(",", ".") : "");
    setErr(null);
    setEditing(true);
  };

  const save = () => {
    const normalized = draft.trim().replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(normalized)) {
      setErr("Тільки цифри (наприклад 12.5)");
      return;
    }
    const num = Number(normalized);
    setSaving(true);
    setErr(null);
    fetch(`${API_BASE}/api/exp_month/manual`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tin, field, value: num }),
    })
      .then(r => {
        if (!r.ok) return r.json().then(j => Promise.reject(j.detail || "Помилка"));
        return r.json();
      })
      .then(() => {
        setEditing(false);
        onSaved();
      })
      .catch(e => setErr(String(e)))
      .finally(() => setSaving(false));
  };

  const cancel = () => { setEditing(false); setErr(null); };

  const popup = editing ? createPortal(
    <>
      {/* Затемнення фону — клік поза попапом закриває редагування */}
      <div className="fixed inset-0 z-[9998]" onClick={cancel} />

      <div
        className="fixed z-[9999] bg-white border-2 border-accent rounded-lg shadow-2xl
                   p-3 flex flex-col gap-2"
        style={{ top: pos.top, left: pos.left, width: 220 }}
        onClick={e => e.stopPropagation()}
      >
        <input
          autoFocus
          type="text"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") cancel();
          }}
          placeholder="0.00"
          className={[
            "w-full border-2 rounded px-2 py-1.5 text-[13px] font-mono text-right",
            err ? "border-red bg-red-50" : "border-border focus:border-accent",
          ].join(" ")}
          disabled={saving}
        />

        {err && (
          <div className="text-red text-[10px] font-medium">⚠ {err}</div>
        )}

        {field === "exp_pp" && (
          <div className="bg-amber-50 border border-amber-300 text-amber-800
                           text-[9.5px] rounded px-2 py-1.5 leading-snug">
            ⚠ Вказуйте лише частку <b>Державного бюджету (90%)</b> від податку
            на прибуток, а не повну суму.
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={save}
            disabled={saving}
            className="flex-1 bg-green text-white font-bold text-[12px] rounded
                       px-3 py-2 hover:bg-green/85 disabled:opacity-50 transition"
          >
            {saving ? "Збереження…" : "✓ Зберегти"}
          </button>
          <button
            onClick={cancel}
            disabled={saving}
            className="bg-surface border border-border text-muted font-bold text-[12px]
                       rounded px-3 py-2 hover:bg-border2 disabled:opacity-50 transition"
          >
            Відмінити
          </button>
        </div>
      </div>
    </>,
    document.body
  ) : null;

  return (
    <>
      <span
        ref={triggerRef}
        onClick={startEdit}
        className="cursor-pointer hover:bg-accent/15 hover:underline rounded px-1 -mx-1
                   inline-block w-full text-right transition"
        title="Клік щоб редагувати вручну"
      >
        {fmtNum(value)}
      </span>
      {popup}
    </>
  );
}

// ── Деталізація по відділу ────────────────────────────────────────────────────
function DetailRows({ vid }) {
  const [rows,    setRows]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [pages,   setPages]   = useState(1);
  const [page,    setPage]    = useState(0);
  const [busy,    setBusy]    = useState(false);
  const [sortBy,  setSortBy]  = useState("exp_db");
  const [sortDir, setSortDir] = useState("desc");
  // Локальні фільтри
  const [eaMin,   setEaMin]   = useState("");
  const [eaMax,   setEaMax]   = useState("");
  const [stan,    setStan]    = useState("");
  // Пошук по назві/ІПН (фронтенд-фільтр по завантаженій сторінці)
  const [search,  setSearch]  = useState("");

  const load = useCallback(() => {
    setBusy(true);
    const params = new URLSearchParams({
      page, page_size: PAGE_SIZE,
      sort_by: sortBy, sort_dir: sortDir,
    });
    if (eaMin !== "") params.set("ea_min", eaMin);
    if (eaMax !== "") params.set("ea_max", eaMax);
    if (stan  !== "") params.set("stan",   stan);

    fetch(`${API_BASE}/api/exp_month/${encodeURIComponent(vid)}?${params}`)
      .then(r => r.json())
      .then(j => {
        setRows(j.data ?? []);
        setTotal(j.total ?? 0);
        setPages(j.pages ?? 1);
      })
      .finally(() => setBusy(false));
  }, [vid, page, sortBy, sortDir, eaMin, eaMax, stan]);

  useEffect(() => { setPage(0); }, [sortBy, sortDir, eaMin, eaMax, stan]);
  useEffect(() => { load(); }, [load]);

  const handleSort = (key) => {
    if (!DETAIL_COLS.find(c => c.key === key)?.num) return;
    if (sortBy === key) {
      setSortDir(d => d === "desc" ? "asc" : "desc");
    } else {
      setSortBy(key);
      setSortDir("desc");
    }
  };

  // Фронтенд-пошук по поточній сторінці
  const visible = search.trim()
    ? rows.filter(r =>
        String(r.name ?? "").toLowerCase().includes(search.toLowerCase()) ||
        String(r.tin  ?? "").includes(search.trim()))
    : rows;

  return (
    <div className="border border-border rounded">
      {/* Фільтри */}
      <div className="flex items-center gap-3 px-3 py-2 bg-surface border-b border-border flex-wrap">
        <span className="text-[10px] font-bold text-muted uppercase tracking-wide">Фільтри:</span>
        <div className="flex items-center gap-1">
          <span className="text-[9px] text-muted">ЕА від</span>
          <input type="number" value={eaMin} onChange={e => setEaMin(e.target.value)}
            placeholder="—" className="w-14 border border-border rounded px-1.5 py-0.5 text-[10px] font-mono" />
          <span className="text-[9px] text-muted">до</span>
          <input type="number" value={eaMax} onChange={e => setEaMax(e.target.value)}
            placeholder="—" className="w-14 border border-border rounded px-1.5 py-0.5 text-[10px] font-mono" />
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[9px] text-muted">Стан</span>
          <input type="text" value={stan} onChange={e => setStan(e.target.value)}
            placeholder="0,7,17…" title="Через кому"
            className="w-20 border border-border rounded px-1.5 py-0.5 text-[10px] font-mono" />
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[9px] text-muted">Пошук</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="назва або ІПН…"
            className="w-36 border border-border rounded px-1.5 py-0.5 text-[10px]" />
        </div>
        {busy && <Loader2 className="animate-spin size-3 text-muted" />}
        <span className="text-[10px] text-muted ml-auto">
          {total.toLocaleString("uk-UA")} записів · стор. {page + 1}/{pages}
        </span>
      </div>

      {/* Таблиця */}
      <div className="overflow-auto scrollbar-thin" style={{ maxHeight: "50vh", width: "100%" }}>
        <div style={{ minWidth: DETAIL_COLS.reduce((s,c) => s+c.w, 0) }}>
        <table className="border-collapse text-[10.5px] w-full"
               style={{ tableLayout: "fixed", width: DETAIL_COLS.reduce((s,c) => s+c.w, 0) }}>
          <thead className="sticky top-0 z-10">
            <tr>
              {DETAIL_COLS.map(c => (
                <th key={c.key}
                  onClick={() => handleSort(c.key)}
                  className={[
                    "bg-navy2 text-white/80 font-bold text-[9px] tracking-wide",
                    "px-1.5 py-1.5 border-r border-white/10 whitespace-nowrap",
                    c.num ? "text-right cursor-pointer hover:bg-navy select-none" : "text-left",
                  ].join(" ")}
                  style={{ width: c.w, minWidth: c.w }}
                >
                  <span className="inline-flex items-center justify-end gap-0.5">
                    {c.label}
                    {c.editable && <span title="Можна редагувати вручну" className="opacity-70">✎</span>}
                    {c.warnHint && <span title={c.warnHint} className="text-amber-300">⚠</span>}
                    {c.num && <SortIcon col={c.key} sortBy={sortBy} sortDir={sortDir} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && !busy && (
              <tr>
                <td colSpan={DETAIL_COLS.length} className="py-4 text-center text-muted text-[11px]">
                  Немає даних
                </td>
              </tr>
            )}
            {visible.map((row, i) => (
              <tr key={i} className={i % 2 === 0 ? "bg-white hover:bg-border2" : "bg-zebra hover:bg-border2"}>
                {DETAIL_COLS.map(c => {
                  const val = row[c.key];
                  const neg = c.num && Number(val) < 0;
                  return (
                    <td key={c.key}
                      className={[
                        "px-1.5 py-1 border-r border-b border-border relative",
                        c.num ? "text-right font-mono" : "text-left",
                        neg ? "text-red" : "",
                      ].join(" ")}
                      style={c.key === "name" ? {
                        width: c.w, minWidth: c.w,
                        whiteSpace: "normal", wordBreak: "break-word",
                        fontSize: "9.5px", lineHeight: "1.3",
                      } : {
                        width: c.w, minWidth: c.w,
                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      }}
                      title={c.key !== "name" ? String(val ?? "") : undefined}
                    >
                      {c.editable
                        ? <EditableCell tin={row.tin} field={c.key} value={val} onSaved={load} />
                        : (c.num ? fmtNum(val) : (val ?? "—"))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>

      {/* Пагінація */}
      <div className="flex items-center gap-2 px-3 py-2 border-t border-border bg-surface">
        <button disabled={page === 0} onClick={() => setPage(0)}
          className="px-2 py-0.5 text-[10px] border border-border rounded disabled:opacity-30 hover:bg-border2">
          ««
        </button>
        <button disabled={page === 0} onClick={() => setPage(p => p - 1)}
          className="px-2 py-0.5 text-[10px] border border-border rounded disabled:opacity-30 hover:bg-border2">
          ‹ Попередня
        </button>
        <span className="text-[10px] text-muted mx-1">
          {page + 1} / {pages}
        </span>
        <button disabled={page >= pages - 1} onClick={() => setPage(p => p + 1)}
          className="px-2 py-0.5 text-[10px] border border-border rounded disabled:opacity-30 hover:bg-border2">
          Наступна ›
        </button>
        <button disabled={page >= pages - 1} onClick={() => setPage(pages - 1)}
          className="px-2 py-0.5 text-[10px] border border-border rounded disabled:opacity-30 hover:bg-border2">
          »»
        </button>
      </div>
    </div>
  );
}

// ── ExpTable — зведена таблиця по відділах ────────────────────────────────────
export default function ExpTable() {
  const [rows,     setRows]     = useState([]);
  const [busy,     setBusy]     = useState(false);
  const [error,    setError]    = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [sortBy,   setSortBy]   = useState(null);
  const [sortDir,  setSortDir]  = useState("desc");

  const load = useCallback(() => {
    setBusy(true);
    setError(null);
    fetch(`${API_BASE}/api/exp_month`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(j => setRows(j.data ?? []))
      .catch(e => setError(e.message))
      .finally(() => setBusy(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleSort = (key) => {
    if (!SUMMARY_COLS.find(c => c.key === key)?.num) return;
    if (sortBy === key) setSortDir(d => d === "desc" ? "asc" : "desc");
    else { setSortBy(key); setSortDir("desc"); }
  };

  // Сортуємо на фронті (рядків відділів лише 6-7)
  const sorted = [...rows].sort((a, b) => {
    if (!sortBy) return 0;
    if (isTotal(a)) return 1;
    if (isTotal(b)) return -1;
    const va = Number(a[sortBy] ?? 0);
    const vb = Number(b[sortBy] ?? 0);
    return sortDir === "asc" ? va - vb : vb - va;
  });

  return (
    <div className="rounded-lg border border-border shadow-sm bg-white overflow-hidden mt-3">
      {/* Заголовок */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-surface">
        <span className="text-[11px] font-bold uppercase tracking-wide text-muted">
          Очікувані надходження в рахунок погашення боргу — поточний місяць
        </span>
        {busy && <Loader2 className="animate-spin size-3 text-muted" />}
      </div>

      {error && <div className="px-4 py-3 text-red text-[11px] font-mono">⚠ {error}</div>}

      {/* Зведена таблиця */}
      <div className="overflow-auto scrollbar-thin">
        <table className="border-collapse text-[11px]"
               style={{ tableLayout: "fixed", minWidth: SUMMARY_COLS.reduce((s,c) => s+c.w, 32) }}>
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 bg-navy border-r border-white/10"
                  style={{ width: 32, minWidth: 32 }} />
              {SUMMARY_COLS.map(c => (
                <th key={c.key}
                  onClick={() => handleSort(c.key)}
                  className={[
                    "bg-navy text-white font-bold text-[9px] tracking-widest uppercase",
                    "px-2 py-2 border-r border-white/10 whitespace-nowrap",
                    c.num ? "text-right cursor-pointer hover:bg-navy2 select-none" : "text-left",
                  ].join(" ")}
                  style={{ width: c.w, minWidth: c.w }}
                >
                  <span className="inline-flex items-center justify-end gap-0.5">
                    {c.label}
                    {c.num && <SortIcon col={c.key} sortBy={sortBy} sortDir={sortDir} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, ridx) => {
              const tot  = isTotal(row);
              const code = row.code;
              const open = expanded === code;
              const rowBase = tot
                ? "bg-green text-white font-bold"
                : ridx % 2 === 0 ? "bg-white hover:bg-border2" : "bg-zebra hover:bg-border2";

              return (
                <React.Fragment key={ridx}>
                  <tr className={`${rowBase} transition-colors`}>
                    <td className="sticky left-0 z-10 border-r border-border text-center bg-inherit"
                        style={{ width: 32, minWidth: 32 }}>
                      {!tot && (
                        <button
                          onClick={() => setExpanded(p => p === code ? null : code)}
                          className="w-5 h-5 rounded flex items-center justify-center mx-auto text-muted hover:text-navy transition"
                        >
                          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        </button>
                      )}
                    </td>
                    {SUMMARY_COLS.map((c, i) => {
                      const val = row[c.key];
                      return (
                        <td key={c.key}
                          className={[
                            "px-2 py-1.5 border-r border-b border-border bg-inherit",
                            i === 0 ? "font-bold text-left" : "text-right font-mono",
                            !tot && c.num && Number(val) < 0 ? "text-red" : "",
                          ].join(" ")}
                          style={{ width: c.w, minWidth: c.w, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                        >
                          {i === 0 ? (val ?? "") : (c.key === "cnt" ? val : fmtNum(val))}
                        </td>
                      );
                    })}
                  </tr>

                  {open && (
                    <tr>
                      <td colSpan={SUMMARY_COLS.length + 1}
                          className="bg-surface border-b border-border"
                          style={{ padding: 0 }}>
                        <div style={{ width: "100vw", maxWidth: "calc(100vw - 48px)", overflowX: "auto", padding: "12px 16px" }}>
                          <DetailRows vid={code} />
                        </div>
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
