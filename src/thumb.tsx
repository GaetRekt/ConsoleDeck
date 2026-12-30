/* A game's small picture (artwork.ts): the next address when one fails, a quiet tile with the first letter when none
 * loads. 16:9, the charter's radius; never focusable itself (the row around it is). */
import { useState, type CSSProperties } from 'react';
import { artUrls } from './artwork';
import { cx, cxMix } from './ui/console';

export function Thumb({ appid, name, width = 120, style, urls: given }: { appid: number; name: string; width?: number; style?: CSSProperties; urls?: string[] }) {
  const [urls] = useState(() => [...(given || []), ...artUrls(appid)].filter((u, i, all) => all.indexOf(u) === i));
  const [n, setN] = useState(0);
  const box: CSSProperties = { width, aspectRatio: '460 / 215', flex: '0 0 auto', borderRadius: cx.radius, overflow: 'hidden', background: cxMix(cx.text, 8), ...style };
  if (n >= urls.length) {
    return <span aria-hidden="true" data-cx-thumb="none" style={{ ...box, display: 'grid', placeItems: 'center', color: cx.dim, fontWeight: 800, fontSize: Math.round(width / 4) }}>
      {(name.trim()[0] || '?').toUpperCase()}</span>;
  }
  return <span aria-hidden="true" data-cx-thumb="art" style={box}>
    <img src={urls[n]} alt="" onError={() => setN(n + 1)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /></span>;
}
