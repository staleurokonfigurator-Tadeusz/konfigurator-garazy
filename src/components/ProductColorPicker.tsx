"use client";

import type { ColorOption } from '@/types';
import { groupColors } from '@/lib/colorGroups';

/** Wybór koloru z cennika WordPressa, pogrupowany jak w konfiguratorze garażu. */
export default function ProductColorPicker({ colors, order, onSelect, onClose }: {
  colors: ColorOption[];
  order?: unknown;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const groups = groupColors(colors, order);
  return <div className="mt-4 rounded-xl border-2 border-zinc-200 bg-white p-4 shadow-inner">
    <div className="mb-4 flex items-center justify-between border-b pb-2">
      <h4 className="font-bold text-zinc-900">Wybierz kolor</h4>
      <button type="button" onClick={onClose} className="font-bold text-zinc-400 hover:text-red-500">✕ Zamknij</button>
    </div>
    {groups.length === 0 && <p className="text-sm text-zinc-500">Brak kolorów w cenniku.</p>}
    <div className="space-y-5">
      {groups.map(([name, items]) => <div key={name}>
        <h5 className="mb-2 text-sm font-bold text-zinc-800">{name}</h5>
        <div className="grid grid-cols-2 gap-2">
          {items.map(color => <button key={color.id} type="button" onClick={() => onSelect(color.id)}
            className="flex items-center gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-zinc-100">
            <span className="h-8 w-8 shrink-0 rounded border bg-cover bg-center shadow-sm"
              style={color.texture ? { backgroundImage: `url(${color.texture})` } : { backgroundColor: color.hex }} />
            <span className="text-xs font-medium">{color.label}</span>
          </button>)}
        </div>
      </div>)}
    </div>
  </div>;
}
