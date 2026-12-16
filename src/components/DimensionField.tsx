"use client";

import { useState } from 'react';

/**
 * Pole wymiaru (cm): wpisywanie z klawiatury zatwierdzane po wyjściu z pola lub Enter
 * (bez „skakania” otworu przy każdej cyfrze) oraz suwak do szybkiej zmiany.
 */
export default function DimensionField({ label, value, min, max, step = 1, disabled = false, onCommit }: {
  label: string; value: number; min: number; max: number; step?: number; disabled?: boolean; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const safeMax = Math.max(min, max);
  const commit = () => {
    if (draft === null) return;
    const parsed = Math.round(Number(draft.replace(',', '.')));
    setDraft(null);
    if (Number.isFinite(parsed) && parsed > 0) onCommit(Math.min(safeMax, Math.max(min, parsed)));
  };
  return <div>
    <div className="mb-1 flex items-center justify-between gap-2">
      <label className="truncate pr-1 text-[10px] font-bold uppercase text-zinc-500">{label}</label>
      <input type="number" inputMode="numeric" disabled={disabled} min={min} max={safeMax} step={step}
        value={draft ?? value}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } if (event.key === 'Escape') setDraft(null); }}
        className="w-20 rounded border border-zinc-300 bg-zinc-50 p-1 text-right text-xs font-bold text-zinc-900 outline-none focus:border-[var(--theme)] focus:bg-white disabled:cursor-not-allowed disabled:opacity-80" />
    </div>
    {!disabled && <input type="range" min={min} max={safeMax} step={step} value={Math.min(safeMax, Math.max(min, value))}
      onChange={event => onCommit(Number(event.target.value))} className="w-full" style={{ accentColor: 'var(--theme)' }} aria-label={label} />}
    <p className="mt-0.5 text-[10px] text-zinc-500">{min}–{safeMax} cm</p>
  </div>;
}
