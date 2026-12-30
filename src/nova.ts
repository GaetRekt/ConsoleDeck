// the options of the BC250 Nova theme that the Appearance page shows, and CSS Loader's backend that reads and
// writes them. No React and no Decky import here: Node runs this file as it is in the tests.
//
// CSS Loader (2.1.3, DeckThemes/SDH-CssLoader) is a legacy Decky plugin: its methods are reached through Decky's own
// `loader/call_legacy_plugin_method` (plugin name, method, keyword arguments), which answers { success, result }.
// Its methods used here, from its main.py (class Plugin):
//   get_themes() -> list of Theme.to_dict()            (css_theme.py: name, enabled, flags, dependencies, patches…)
//   set_patch_of_theme(themeName, patchName, value)   -> { success, message }   (css_loader.py: saves, re-injects)
//   generate_preset_theme_from_theme_names(name, themeNames) -> { success, message }
// After a patch changes, CSS Loader's own panel regenerates the selected profile when the theme belongs to it
// (src/components/ThemePatch.tsx): without it, turning the profile on again would bring the old value back. The
// selected profile is the enabled theme flagged PRESET (src/index.tsx). The same is done here.

export const NOVA = 'BC250 Nova';
export const CSS_LOADER = 'CSS Loader';
export const SOUND_TOASTS = 'Decky Sound Toasts';
export const AUDIO_LOADER = 'Audio Loader';

export type Choice = { value: string; fr: string; en: string };
export type NovaOption = { id: string; patch: string; fr: string; en: string; choices: Choice[] };
export type Patch = { name: string; value: string; options: string[]; default?: string; type?: string };
export type Theme = { name: string; enabled: boolean; version?: string; flags?: string[]; dependencies?: string[]; patches?: Patch[] };

// The values are the theme's own (its theme.json, in French); the labels are what the page shows.
export const POSITION: NovaOption = { id: 'position', patch: 'Position des notifications', fr: 'Position', en: 'Position', choices: [
  { value: 'Haut à gauche', fr: 'Haut à gauche', en: 'Top left' },
  { value: 'Haut au centre', fr: 'Haut au centre', en: 'Top center' },
  { value: 'Haut à droite', fr: 'Haut à droite', en: 'Top right' },
  { value: 'Bas à gauche', fr: 'Bas à gauche', en: 'Bottom left' },
  { value: 'Bas au centre', fr: 'Bas au centre', en: 'Bottom center' },
  { value: 'Bas à droite', fr: 'Bas à droite', en: 'Bottom right' },
] };
export const SIZE: NovaOption = { id: 'size', patch: 'Taille des notifications', fr: 'Taille', en: 'Size', choices: [
  { value: 'Compacte', fr: 'Compacte', en: 'Compact' },
  { value: 'Normale', fr: 'Normale', en: 'Normal' },
  { value: 'Grande', fr: 'Grande', en: 'Large' },
] };
export const STYLE: NovaOption = { id: 'style', patch: 'Style des notifications', fr: 'Style', en: 'Style', choices: [
  // « Encre » is the theme's value; on the screen « Sombre » since kit 4.1 (a player's word in Appearance, not a painter's)
  { value: 'Encre', fr: 'Sombre', en: 'Dark' },
  // « Verre sans flou » is the theme's value, kept so that a choice made stays; the toasts window of Steam's client of
  // December 2026 is transparent, so the page or the game shows a little through it
  { value: 'Verre sans flou', fr: 'Translucide', en: 'Translucent' },
  // the edge in the accent of the place (the palette's): called « Menthe » by Nova 2, « Accent » from Nova 3 on
  { value: 'Menthe', fr: 'Accent', en: 'Accent' },
  { value: 'Accent', fr: 'Accent', en: 'Accent' },
  { value: 'Sobre', fr: 'Sobre', en: 'Plain' },
] };
// The console's colours are a palette chosen in Apparence (the kit's section, ui/palettes.ts), the same in every plugin;
// the theme's own option only counts without any plugin (the plugins' tag wins over it). Nova 3 calls it « Palette »
// (its values: the presets' French names); Nova 2 had « Couleur d'accent », read once to take a choice over (lookSync.ts).
export const PALETTE: NovaOption = { id: 'palette', patch: 'Palette', fr: 'Palette du thème', en: 'Theme palette', choices: [
  { value: 'Escales', fr: 'Escales', en: 'Waypoints' },
  { value: 'Veillée', fr: 'Veillée', en: 'Lamplight' },
  { value: 'Craie', fr: 'Craie', en: 'Chalk' },
  { value: 'Ardoise', fr: 'Ardoise', en: 'Slate' },
  { value: 'Menthe 2026', fr: 'Menthe 2026', en: 'Mint 2026' },
] };
export const LEGACY_ACCENT: NovaOption = { id: 'accent', patch: "Couleur d'accent", fr: 'Couleur d’accent', en: 'Accent color', choices: [
  { value: 'Menthe', fr: 'Menthe', en: 'Mint' },
  { value: 'Ciel', fr: 'Ciel', en: 'Sky' },
  { value: 'Lavande', fr: 'Lavande', en: 'Lavender' },
  { value: 'Corail', fr: 'Corail', en: 'Coral' },
  { value: 'Ambre', fr: 'Ambre', en: 'Amber' },
  { value: 'Rose', fr: 'Rose', en: 'Pink' },
] };
export const GLYPHS: NovaOption = { id: 'glyphs', patch: 'Pictogrammes', fr: 'Pictogrammes des boutons', en: 'Button prompts', choices: [
  { value: 'Steam', fr: 'Steam', en: 'Steam' },
  { value: 'PlayStation', fr: 'PlayStation', en: 'PlayStation' },
] };
export const RADIOS: NovaOption = { id: 'radios', patch: 'Masquer Wi-Fi, Bluetooth et mode avion', fr: 'Wi-Fi, Bluetooth et mode avion', en: 'Wi-Fi, Bluetooth and airplane mode', choices: [
  { value: 'No', fr: 'Afficher', en: 'Show' },
  { value: 'Yes', fr: 'Masquer', en: 'Hide' },
] };
export const NOTIFICATION_OPTIONS = [POSITION, SIZE, STYLE];
export const CONSOLE_OPTIONS = [GLYPHS, RADIOS];
export const ALL_OPTIONS = [...NOTIFICATION_OPTIONS, ...CONSOLE_OPTIONS];
/** Every option the page reads or writes, the theme's palette included (never shown: the kit's section sets the palette). */
export const THEME_OPTIONS = [...ALL_OPTIONS, PALETTE, LEGACY_ACCENT];

export type Call = (method: string, args?: Record<string, any>) => Promise<any>;

/** CSS Loader's backend, through Decky's legacy call. Throws when Decky or CSS Loader does not answer. */
export function cssLoader(backend: any = (globalThis as any).DeckyBackend): Call {
  return async (method, args = {}) => {
    if (typeof backend?.call !== 'function') throw new Error('decky_backend_unavailable');
    const r = await backend.call('loader/call_legacy_plugin_method', CSS_LOADER, method, args);
    if (!r || r.success !== true) throw new Error(String(r?.result || 'css_loader_failed'));
    return r.result;
  };
}

export type NovaState =
  | { kind: 'no-loader'; error: string }                  // CSS Loader is not there or does not answer
  | { kind: 'no-theme'; themes: Theme[] }                 // CSS Loader, without BC250 Nova
  | { kind: 'ready'; themes: Theme[]; theme: Theme };     // BC250 Nova, enabled or not

/** Reads CSS Loader's themes once (the page asks when it opens, never again by itself). */
export async function readNova(call: Call): Promise<NovaState> {
  let themes: Theme[];
  try { themes = await call('get_themes'); } catch (e) { return { kind: 'no-loader', error: String((e as any)?.message || e) }; }
  if (!Array.isArray(themes)) return { kind: 'no-loader', error: 'unexpected_answer' };
  const theme = themes.find((t) => t?.name === NOVA);
  return theme ? { kind: 'ready', themes, theme } : { kind: 'no-theme', themes };
}

/** The patch of an option in this version of the theme: missing when an older Nova does not have it yet. */
export function patchOf(theme: Theme | undefined, option: NovaOption): Patch | undefined {
  const p = theme?.patches?.find((x) => x?.name === option.patch);
  return p && Array.isArray(p.options) && option.choices.some((c) => p.options.includes(c.value)) ? p : undefined;
}

/** The current value of an option, or its default, or its first choice. */
export function valueOf(theme: Theme | undefined, option: NovaOption): string {
  const p = patchOf(theme, option);
  return p?.value || p?.default || option.choices[0].value;
}

/** The choices this version of the theme offers, in the page's order. */
export const choicesOf = (theme: Theme | undefined, option: NovaOption) => {
  const p = patchOf(theme, option);
  return p ? option.choices.filter((c) => p.options.includes(c.value)) : [];
};

/** The profile CSS Loader treats as selected: the enabled theme flagged PRESET. */
export const selectedPreset = (themes: Theme[]) => themes.find((t) => t?.enabled && (t.flags || []).includes('PRESET'));

/** Sets one option: CSS Loader saves it and re-injects the theme if it is on; the selected profile follows, as with
 * CSS Loader's own panel. Returns the error code, or '' when it went through. */
export async function setOption(call: Call, themes: Theme[], option: NovaOption, value: string): Promise<string> {
  if (!option.choices.some((c) => c.value === value)) return 'unknown_value';
  try {
    const r = await call('set_patch_of_theme', { themeName: NOVA, patchName: option.patch, value });
    if (r && r.success === false) return String(r.message || 'set_patch_failed');
    const preset = selectedPreset(themes);
    if (preset && (preset.dependencies || []).includes(NOVA)) {
      const p = await call('generate_preset_theme_from_theme_names', { name: preset.name, themeNames: preset.dependencies });
      if (p && p.success === false) return String(p.message || 'preset_failed');
    }
    return '';
  } catch (e) {
    return String((e as any)?.message || e || 'css_loader_failed');
  }
}

// ---- the preview: where and how the toast shows on a 16:9 screen, as BC250 Nova draws it -------------------------------
// Measured on a BC-250 (1500 × 844 CSS px in Big Picture): 45 px from the top, 56 px from the bottom, 24 px from a side;
// scale 1, 1.25 or 1.5 of Steam's own toast.
export type Preview = {
  x: 'left' | 'center' | 'right'; y: 'top' | 'bottom';
  inset: { top: string; bottom: string; side: string };
  scale: number; look: 'ink' | 'glass' | 'accent' | 'plain'; icon: boolean;
};
const pct = (n: number, of: number) => `${Math.round((n / of) * 10000) / 100}%`;
export function previewOf(position: string, size: string, style: string): Preview {
  const x = /gauche/.test(position) ? 'left' : /droite/.test(position) ? 'right' : 'center';
  const y = /^Bas/.test(position) ? 'bottom' : 'top';
  const scale = size === 'Compacte' ? 1 : size === 'Grande' ? 1.5 : 1.25;
  const look = style === 'Verre sans flou' ? 'glass' : style === 'Menthe' || style === 'Accent' ? 'accent' : style === 'Sobre' ? 'plain' : 'ink';
  return { x, y, inset: { top: pct(45, 844), bottom: pct(56, 844), side: pct(24, 1500) }, scale, look, icon: look !== 'plain' };
}

// ---- the theme's palette, kept on the console's ----------------------------------------------------------------------------
/** The value of the theme's « Palette » for a preset of the console (ui/palettes.ts id), among those this version of the
 * theme offers: '' when it has no such option or no such value (Personnalisée has none: the theme keeps its own). */
export function themePaletteOf(theme: Theme | undefined, palette: string): string {
  const names: Record<string, string> = { escales: 'Escales', veillee: 'Veillée', craie: 'Craie', ardoise: 'Ardoise', menthe: 'Menthe 2026' };
  const p = patchOf(theme, PALETTE);
  const want = names[palette];
  return p && want && p.options.includes(want) ? want : '';
}
/** An option of the theme as a choice of the player: its value when it differs from the theme's own default, '' else (a
 * default is no choice — the mint was Nova 2's default accent). */
export function chosenOf(theme: Theme | undefined, option: NovaOption): string {
  const p = patchOf(theme, option);
  return p && p.value && p.default && p.value !== p.default ? p.value : '';
}
