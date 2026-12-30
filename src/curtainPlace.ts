/*Where the launch curtain puts the game's picture and logo, and how dark its shade is. One placement for every
 * game (`curtain_place`), and optionally one of its own for a game (`curtain_place_games`, by app id). The same limits and
 * defaults as the backend (py_modules/consoledeck/overlay.py), the same formulas as the curtain's page there. Nothing here
 * imports Steam or Decky: Node runs this file as it is in the tests.
 *  - the picture (`hero`): it covers the screen; x and y shift it (% of the screen), `size` zooms it (100 to 200 %);
 *  - the logo: x and y are its centre (% of the screen), `size` its width (% of the screen), its box 0.6 of that high;
 *  - the shade: black over the picture, 0 to 90 %. */
export type Layer = { x: number; y: number; size: number };
export type Place = { hero: Layer; logo: Layer; shade: number };
export type Target = 'hero' | 'logo';
export type Direction = 'up' | 'down' | 'left' | 'right';

export const LIMITS: Record<Target, Record<keyof Layer, [number, number]>> = {
  hero: { x: [-30, 30], y: [-30, 30], size: [100, 200] },
  logo: { x: [5, 95], y: [5, 95], size: [10, 80] },
};
export const SHADE: [number, number] = [0, 90];
export const SHADES = [0, 20, 40, 60, 80];
export const STEP = { move: 2, hero: 5, logo: 4 };
export const DEFAULT_PLACE: Place = { hero: { x: 0, y: 0, size: 100 }, logo: { x: 50, y: 46, size: 36 }, shade: 40 };

const clamp = (n: number, [lo, hi]: [number, number]) => Math.max(lo, Math.min(hi, n));
const num = (v: any, lim: [number, number], fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? clamp(Math.round(n), lim) : fallback;
};

/** Every number within its limits; what is missing or wrong comes from `base` (the default). */
export function cleanPlace(raw: any, base: Place = DEFAULT_PLACE): Place {
  const layer = (t: Target): Layer => {
    const g = raw && typeof raw[t] === 'object' ? raw[t] : {};
    return { x: num(g?.x, LIMITS[t].x, base[t].x), y: num(g?.y, LIMITS[t].y, base[t].y), size: num(g?.size, LIMITS[t].size, base[t].size) };
  };
  return { hero: layer('hero'), logo: layer('logo'), shade: num(raw?.shade, SHADE, base.shade) };
}

const set = (p: Place, t: Target, l: Partial<Layer>): Place => cleanPlace({ ...p, [t]: { ...p[t], ...l } });

/** One press of Haut, Bas, Gauche or Droite: what is chosen moves that way on the screen. */
export function nudge(p: Place, t: Target, d: Direction): Place {
  const dx = d === 'left' ? -STEP.move : d === 'right' ? STEP.move : 0, dy = d === 'up' ? -STEP.move : d === 'down' ? STEP.move : 0;
  return set(p, t, { x: p[t].x + dx, y: p[t].y + dy });
}
/** Plus grand (+1) or Plus petit (-1). */
export function resize(p: Place, t: Target, dir: 1 | -1): Place {
  return set(p, t, { size: p[t].size + dir * STEP[t] });
}
/** Réinitialiser: what is chosen goes back to its default; the other one and the shade stay. */
export function reset(p: Place, t: Target): Place {
  return { ...p, [t]: { ...DEFAULT_PLACE[t] } };
}
export function withShade(p: Place, shade: number): Place {
  return cleanPlace({ ...p, shade });
}
/** Whether a press would change anything (a button at its limit says so instead of doing nothing silently). */
export const same = (a: Place, b: Place) => JSON.stringify(a) === JSON.stringify(b);

// ---- the settings ------------------------------------------------------------------------------------------------------
export const key = (appid: number) => String(appid);
/** The placement a game gets: its own, else the one of every game. */
export function placeFor(settings: any, appid?: number): Place {
  const own = appid ? settings?.curtain_place_games?.[key(appid)] : undefined;
  return cleanPlace(own ?? settings?.curtain_place);
}
export const hasOwn = (settings: any, appid?: number) => !!(appid && settings?.curtain_place_games?.[key(appid)]);
/** The patch that saves `p` for every game (no app id) or for one game. */
export function savePatch(settings: any, p: Place, appid?: number): Record<string, any> {
  if (!appid) return { curtain_place: cleanPlace(p) };
  return { curtain_place_games: { ...(settings?.curtain_place_games || {}), [key(appid)]: cleanPlace(p) } };
}
/** « Revenir au réglage commun »: the game's own placement goes. */
export function dropPatch(settings: any, appid: number): Record<string, any> {
  const games = { ...(settings?.curtain_place_games || {}) };
  delete games[key(appid)];
  return { curtain_place_games: games };
}
export const skipped = (settings: any, appid: number) => Array.isArray(settings?.curtain_skip) && settings.curtain_skip.map(Number).includes(Number(appid));
/** « Rideau pour ce jeu : Oui | Non ». */
export function skipPatch(settings: any, appid: number, skip: boolean): Record<string, any> {
  const list: number[] = (Array.isArray(settings?.curtain_skip) ? settings.curtain_skip : []).map(Number).filter((n: number) => n !== Number(appid));
  return { curtain_skip: skip ? [...list, Number(appid)] : list };
}

// ---- the formulas (the same in the curtain's page, overlay.py) ---------------------------------------------------------
export const heroTransform = (h: Layer) => `translate(${h.x}%, ${h.y}%) scale(${h.size / 100})`;
export const logoBox = (l: Layer) => ({ left: `${l.x}%`, top: `${l.y}%`, width: `${l.size}%`, height: `${l.size * 0.6}%` });
