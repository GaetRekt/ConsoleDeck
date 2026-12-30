import { useContext, useRef, type ReactNode } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { tr } from '../i18n';
import { CxAccessStyle, accessClass, pageZoom, usePrefs } from '../prefs';
import { ConsoleMark, ConsoleStroke } from './emblem';
import { CX_SCROLL_TOP, CxStyle, cx, cxLegend, cxPage, useCxTopBar } from './console';
import { InHub } from '../shown';
import { useConsoleLook } from '../look';

// the page's title carries the console's brand motif under it, and its place's product as a
// subtitle (« Paramètres de la console · ConsoleDeck »); the console's own hub page shows the emblem before its title.
export function SettingsPage({ title, sub, brand, children }: { title: string; sub?: string; brand?: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const look = useConsoleLook();   // the console's look on the page's root (look.tsx), with or without a theme
  const set = usePrefs();
  // inside the hub « Paramètres », only the content — the hub's rail names the place and B is the hub's
  if (useContext(InHub)) return <>{children}</>;
  return <Focusable ref={root} className={`cx-scroll ${accessClass(set, true)}`} onCancelButton={() => Navigation.NavigateBack()}
    {...cxLegend({ cancel: tr('Retour', 'Back') })}
    style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP,
      scrollPaddingBottom: 140, background: cx.ink, color: cx.text, padding: 'clamp(20px, 3vh, 36px) clamp(24px, 5vw, 80px) 160px', boxSizing: 'border-box' }}>
    <CxStyle /><CxAccessStyle />
    <div style={{ ...pageZoom(set), maxWidth: 1340, margin: '0 auto' }}>
      <h1 style={{ fontSize: cxPage(30), fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 14 }}>
        {brand && <ConsoleMark size={cxPage(36)} title={tr('Emblème de la console', 'Console emblem')} />}{title}</h1>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '10px 0 20px' }}>
        <ConsoleStroke />{sub && <span style={{ color: cx.dim, fontSize: cxPage(16) }}>{sub}</span>}
      </div>
      {children}
    </div>
  </Focusable>;
}
