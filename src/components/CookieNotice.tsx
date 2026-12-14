'use client';

import { useEffect, useState } from 'react';
import { Cookie, X } from 'lucide-react';
import { legalUrls } from '@/lib/legalLinks';

const NOTICE_KEY = 'staleuro:cookie-notice:v1';

/**
 * Informacja o pamięci lokalnej konfiguratora i odnośniki do polityk na stronie WordPress.
 * Sam konfigurator zapisuje tylko to, co niezbędne (szkic i zapisane projekty), dlatego jest to
 * komunikat informacyjny – zgody na pliki cookies strony obsługuje WordPress.
 */
export default function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Na stronie WordPress zgody na cookies obsługuje jej własny baner – w osadzonym konfiguratorze nie dublujemy go.
    let embedded = true;
    try { embedded = window.self !== window.top; } catch { /* ramka z innej domeny */ }
    if (embedded) return;
    let seen = false;
    try { seen = window.localStorage.getItem(NOTICE_KEY) === '1'; } catch { /* brak dostępu do pamięci */ }
    if (!seen) {
      const timer = window.setTimeout(() => setVisible(true), 1200);
      return () => window.clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;
  const links = legalUrls();
  const close = () => {
    setVisible(false);
    try { window.localStorage.setItem(NOTICE_KEY, '1'); } catch { /* brak dostępu do pamięci */ }
  };

  return <div role="region" aria-label="Informacja o plikach cookies" className="pointer-events-none fixed inset-x-2 bottom-2 z-[10000] flex justify-center md:inset-x-auto md:bottom-4 md:left-4 md:max-w-md">
    <div className="pointer-events-auto flex w-full items-start gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-3 text-xs text-zinc-600 shadow-2xl backdrop-blur md:p-4">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700"><Cookie size={16} /></span>
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed">
          Konfigurator zapamiętuje w Twojej przeglądarce projekt i zapisane warianty (pamięć lokalna). O plikach cookies na naszej stronie przeczytasz w{' '}
          <a href={links.cookies} target="_blank" rel="noopener" className="font-bold text-[var(--theme,#dc2626)] underline">polityce cookies</a>, a o danych osobowych w{' '}
          <a href={links.privacy} target="_blank" rel="noopener" className="font-bold text-[var(--theme,#dc2626)] underline">polityce prywatności</a>.
        </p>
        <button type="button" onClick={close} className="mt-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-black uppercase tracking-wide text-white hover:bg-zinc-700">Rozumiem</button>
      </div>
      <button type="button" aria-label="Zamknij informację o cookies" onClick={close} className="-mr-1 -mt-1 rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"><X size={16} /></button>
    </div>
  </div>;
}
