// The console's emblem: two sails over a short bar, the stroke of the boot video. Drawn with the charter's tokens (the sails
// in the text colour, the bar in the hue of the place — --cx-place, the mark of where one is, ui/palettes.ts), never another
// colour, never a glow. Readable from 24 px.
import { cx } from './console';

export function ConsoleMark({ size = 32, title }: { size?: number | string; title?: string }) {
  // the size goes in the style, not in width/height: cxPage() gives a CSS expression (clamp, calc) that an SVG attribute refuses
  return <svg viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}
    style={{ flex: '0 0 auto', display: 'block', width: size, height: size }}>
    {title && <title>{title}</title>}
    <path d="M32.5 11.5C41.5 15.5 50.5 24.5 50.5 37.5H32.5ZM25 18.5V37.5H13.5C19 32.5 23 26.5 25 18.5Z" fill={cx.text} stroke={cx.text} strokeWidth={3} strokeLinejoin="round" />
    <rect x="9" y="45" width="46" height="7" rx="3.5" fill={cx.place} />
  </svg>;
}

/** The brand motif: the short stroke under a page's title (one per screen), in the hue of the place (charter 4.0). */
export function ConsoleStroke() {
  return <span aria-hidden="true" style={{ display: 'inline-block', width: 26, height: 3, borderRadius: 2, background: cx.place, flex: '0 0 auto' }} />;
}
