/**
 * Statystyki konfiguratora bez cookies: zdarzenia trafiają przez stronę WordPress do zbiorczych liczników
 * (bez danych osobowych). Działa tylko w konfiguratorze osadzonym na stronie i nie w panelu wycen.
 */
import { getTrustedParentOrigin } from './wordpressBridge';

export type StatEvent = 'open' | 'step' | 'quote_open' | 'quote_sent' | 'visualization' | 'share' | 'ar' | 'product' | 'size' | 'roof' | 'color' | 'gates';

let target: string | null = null;
const queue: { name: StatEvent; label: string }[] = [];
const sentOnce = new Set<string>();
let timer: number | undefined;

export function initAnalytics(options: { enabled: boolean; storeUrl?: string }) {
  if (typeof window === 'undefined' || !options.enabled || window.parent === window) { target = null; return; }
  target = getTrustedParentOrigin(options.storeUrl);
  if (target) window.addEventListener('pagehide', flushAnalytics);
}

export function flushAnalytics() {
  if (timer) { window.clearTimeout(timer); timer = undefined; }
  if (!target || !queue.length) return;
  const events = queue.splice(0, 20);
  try { window.parent.postMessage({ action: 'konfigurator_events', version: 2, events }, target); } catch { /* strona nadrzędna niedostępna */ }
  if (queue.length) flushAnalytics();
}

/** Zapisuje zdarzenie; `once` – tylko raz na otwarcie konfiguratora (np. dotarcie do kroku). */
export function track(name: StatEvent, label = '', once = false) {
  if (!target) return;
  const key = `${name}|${label}`;
  if (once && sentOnce.has(key)) return;
  sentOnce.add(key);
  queue.push({ name, label: label.slice(0, 100) });
  if (!timer) timer = window.setTimeout(flushAnalytics, 1500);
}
