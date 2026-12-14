import type { ColorOption } from '@/types';

/**
 * Grupuje kolory według ich typu z WordPressa („Mat”, „Połysk”, „Drewnopodobne”…),
 * w kolejności ustawionej we wtyczce (colorGroupsOrder), a pozostałe grupy na końcu.
 */
/** Kolejność grup z WordPressa: lista, tekst „A, B” lub obiekt – inne wartości są pomijane. */
function normalizeOrder(order: unknown): string[] {
  const list = Array.isArray(order) ? order : typeof order === 'string' ? order.split(',') : order && typeof order === 'object' ? Object.values(order) : [];
  return list.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

export function groupColors<T extends ColorOption>(colors: T[], rawOrder?: unknown): [string, T[]][] {
  const order = normalizeOrder(rawOrder);
  const groups = new Map<string, T[]>();
  colors.forEach(color => {
    const name = color.type?.trim() || 'Inne';
    groups.set(name, [...(groups.get(name) || []), color]);
  });
  const rank = (name: string) => {
    const index = order.findIndex(item => item.trim().toLocaleLowerCase('pl-PL') === name.toLocaleLowerCase('pl-PL'));
    return index === -1 ? order.length : index;
  };
  return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
}
