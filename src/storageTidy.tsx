/* The upkeep of the page Stockage:
 *  - « Caches des jeux absents »: Steam's shader caches of games no longer installed (shaders.py: an installed
 *    game's cache is never listed, nor a cache of a disk not plugged in). A searches, then « Vider » asks first.
 *  - « Contrôle de la bibliothèque » (« cacher, jamais supprimer »): the
 *    shortcuts whose program is gone, named after a program not there, listed twice, or tools (tidy.review, read from
 *    shortcuts.vdf), and the collections « [Plugin] … » of a plugin Decky no longer loads. « Cacher » asks first, then the
 *    backend keeps the state before (library-before.json, the collections' content, a dated copy of shortcuts.vdf), and
 *    only then Steam HIDES the tiles (« Masqués ») and retires the collections; « Rendre visibles » brings the last ones
 *    back. Nothing is removed. A shortcut on a disk not plugged in is kept unless it is only named after its program.
 * Nothing is looked for before A: the page opens as fast as before. */
import { useEffect, useState, type ComponentType, type CSSProperties } from 'react';
import { Focusable } from '@decky/ui';
import { callable } from '@decky/api';
import { FaChevronRight } from 'react-icons/fa';
import { size, tr } from './i18n';
import { CxStatus, confirmDestructive, cx, cxLegend, cxPage, type CxTone } from './ui/console';

const shaderCaches = callable<[], any>('shader_caches');
const shaderClear = callable<[number[]], any>('shader_caches_clear');
const steamLogs = callable<[], any>('steam_logs');
const steamLogsClear = callable<[], any>('steam_logs_clear');
const libraryReview = callable<[number[]], any>('library_review');
const librarySave = callable<[any], any>('library_save');
const libraryLast = callable<[], any>('library_last');
const libraryShown = callable<[number], any>('library_shown');

const card: CSSProperties = { border: `1px solid ${cx.line}`, borderRadius: cx.radius, background: cx.surface, boxSizing: 'border-box' };
const scroll = (e: any) => (e.currentTarget as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
type Said = { tone: CxTone; text: string } | null;

function Tile({ icon: Icon, title, hint, verb, run, said, busy }: { icon: ComponentType<{ style?: CSSProperties }>; title: string; hint: string; verb: string;
  run: () => void; said: Said; busy: boolean }) {
  return <Focusable className="cx-item" focusClassName="cx-focus" noFocusRing onActivate={() => { if (!busy) run(); }} onGamepadFocus={scroll}
    {...cxLegend({ ok: busy ? '' : verb })} style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: '14px 18px', minHeight: 84 }}>
    <Icon aria-hidden="true" style={{ fontSize: cxPage(24), color: cx.accent, flex: '0 0 auto' }} />
    <span style={{ minWidth: 0, flex: 1 }}>
      <div style={{ fontSize: cxPage(19), fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 2 }}>{hint}</div>
      {said && <div style={{ fontSize: cxPage(16), marginTop: 6 }}><CxStatus tone={said.tone} label={said.text} /></div>}
    </span>
    <FaChevronRight aria-hidden="true" style={{ fontSize: cxPage(16), color: cx.dim, flex: '0 0 auto' }} />
  </Focusable>;
}

/** The caches a search found, as the question and the tile say them: « 12 caches · 1,4 Go ». */
export const cachesLine = (count: number, total: number) =>
  tr(`${count} cache${count > 1 ? 's' : ''} de jeux désinstallés · ${size(total)}`, `${count} cache${count === 1 ? '' : 's'} of uninstalled games · ${size(total)}`);

/** « Journaux de Steam » in words: « 35,3 Go · le journal de l’interface, 157 Mo d’anciens journaux ». */
export function logsLine(r: { interface?: number; old?: number; total?: number }): string {
  const ui = Number(r?.interface) || 0, old = Number(r?.old) || 0, total = Number(r?.total) || ui + old;
  const parts = [ui ? tr(`journal de l’interface : ${size(ui)}`, `interface log: ${size(ui)}`) : '',
    old ? tr(`anciens journaux : ${size(old)}`, `old logs: ${size(old)}`) : ''].filter(Boolean);
  return `${size(total)}${parts.length ? ` · ${parts.join(', ')}` : ''}`;
}

/** « Journaux de Steam » (steamlogs.py): what Steam's own logs take — its interface's log is never
 * trimmed by Steam (36 Gio on the BC-250). The sizes are read as the tile appears (A reads them again); « Vider » asks
 * first, and only the player's answer empties them. Nothing is emptied by itself. */
export function SteamLogs({ icon }: { icon: ComponentType<{ style?: CSSProperties }> }) {
  const [found, setFound] = useState<{ total: number; interface: number; old: number; big: boolean } | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true); setSaid({ tone: 'busy', text: tr('Lecture des journaux…', 'Reading the logs…') });
    try {
      const r = await steamLogs();
      if (!r?.ok) throw new Error('no answer');
      const f = { total: Number(r.total) || 0, interface: Number(r.interface) || 0, old: Number(r.old) || 0, big: !!r.big };
      setFound(f);
      setSaid(f.total ? { tone: f.big ? 'warn' : 'info', text: logsLine(f) } : { tone: 'ok', text: tr('Les journaux de Steam sont vides.', 'Steam’s logs are empty.') });
    } catch { setSaid({ tone: 'error', text: tr('Les journaux n’ont pas pu être lus.', 'The logs could not be read.') }); }
    finally { setBusy(false); }
  };
  const clear = async () => {
    if (!found?.total) return;
    const yes = await confirmDestructive({ title: tr('Vider les journaux de Steam ?', 'Empty Steam’s logs?'),
      loss: [tr(`${size(found.total)} libérés.`, `${size(found.total)} freed.`)],
      body: tr('Ils ne servent qu’à chercher la cause d’une panne. Steam en commence de nouveaux ; les jeux, les réglages et les sauvegardes ne sont pas touchés.',
        'They’re only used to track down a fault. Steam starts new ones; games, settings and saves aren’t touched.'),
      confirm: tr('Vider', 'Empty') });
    if (!yes) return;
    setBusy(true); setSaid({ tone: 'busy', text: tr('Vidage…', 'Emptying…') });
    try {
      const r = await steamLogsClear();
      if (!r?.ok) { setSaid({ tone: 'error', text: String(r?.error || tr('Refusé.', 'Refused.')) }); return; }
      setFound(null);
      setSaid({ tone: r.failed ? 'warn' : 'ok', text: tr(`${size(Number(r.freed) || 0)} libérés.`, `${size(Number(r.freed) || 0)} freed.`) });
    } catch { setSaid({ tone: 'error', text: tr('Le vidage n’a pas abouti.', 'Emptying didn’t finish.') }); }
    finally { setBusy(false); }
  };
  // a few file sizes (no walk of a folder): read as the tile appears, so the page shows them at once
  useEffect(() => { void look(); }, []);
  const ready = !!found?.total;
  return <Tile icon={icon} busy={busy} said={said} title={tr('Journaux de Steam', 'Steam’s logs')}
    hint={tr('Ce que Steam note pour le dépannage. Son journal de l’interface n’est jamais raccourci.', 'What Steam writes down for troubleshooting. Its interface log is never trimmed.')}
    verb={ready ? tr('Vider', 'Empty') : tr('Relire', 'Refresh')} run={() => void (ready ? clear() : look())} />;
}

export function ShaderCaches({ icon }: { icon: ComponentType<{ style?: CSSProperties }> }) {
  const [found, setFound] = useState<{ caches: any[]; total: number } | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    setBusy(true); setSaid({ tone: 'busy', text: tr('Recherche des caches…', 'Looking for caches…') });
    try {
      const r = await shaderCaches();
      if (!r?.ok) throw new Error('no answer');
      setFound({ caches: r.caches || [], total: Number(r.total) || 0 });
      setSaid(r.caches?.length ? { tone: 'info', text: cachesLine(r.caches.length, Number(r.total) || 0) } : { tone: 'ok', text: tr('Aucun cache de jeu absent.', 'No caches left by removed games.') });
    } catch { setSaid({ tone: 'error', text: tr('La recherche n’a pas abouti.', 'The search didn’t finish.') }); }
    finally { setBusy(false); }
  };
  const clear = async () => {
    if (!found?.caches.length) return;
    const yes = await confirmDestructive({ title: tr('Vider les caches des jeux absents ?', 'Clear the caches of removed games?'),
      loss: [cachesLine(found.caches.length, found.total) + '.'],
      body: tr('Les jeux installés gardent les leurs. Un jeu réinstallé refait son cache en jouant.', 'Installed games keep theirs. A reinstalled game rebuilds its cache as it runs.'),
      confirm: tr('Vider', 'Empty') });
    if (!yes) return;
    setBusy(true); setSaid({ tone: 'busy', text: tr('Suppression…', 'Removing…') });
    try {
      const r = await shaderClear(found.caches.map((c) => Number(c.appid)));
      if (!r?.ok) { setSaid({ tone: 'error', text: String(r?.error || tr('Refusé.', 'Refused.')) }); return; }
      setFound(null);
      setSaid({ tone: 'ok', text: tr(`${size(Number(r.freed) || 0)} libérés.`, `${size(Number(r.freed) || 0)} freed.`) });
    } catch { setSaid({ tone: 'error', text: tr('La suppression n’a pas abouti.', 'The removal didn’t finish.') }); }
    finally { setBusy(false); }
  };
  const ready = !!found?.caches.length;
  return <Tile icon={icon} busy={busy} said={said} title={tr('Caches des jeux absents', 'Caches of removed games')}
    hint={tr('Les caches de shaders que Steam garde pour des jeux désinstallés.', 'The shader caches Steam keeps for uninstalled games.')}
    verb={ready ? tr('Vider', 'Empty') : tr('Rechercher', 'Look')} run={() => void (ready ? clear() : search())} />;
}

/** The collections « [Plugin] … » whose plugin Decky does not load (GameDeck's, while GameDeck runs, are kept). */
export function orphanCollections(collections: any[], loaded: string[]): { id: string; name: string }[] {
  const names = new Set(loaded.map((n) => n.toLowerCase()));
  const out: { id: string; name: string }[] = [];
  for (const c of collections || []) {
    const m = /^\[([^\]]+)\]/.exec(String(c?.displayName || ''));
    if (m && !names.has(m[1].trim().toLowerCase()) && c?.id) out.push({ id: String(c.id), name: String(c.displayName) });
  }
  return out;
}

const loadedNames = () => { try { return ((window as any).DeckyPluginLoader?.plugins || []).map((p: any) => String(p?.name || '')); } catch { return []; } };
const userCollections = () => { try { return Array.from((globalThis as any).collectionStore?.userCollections || []); } catch { return []; } };
const hiddenIds = (): number[] => { try { return ((globalThis as any).collectionStore?.GetCollection?.('hidden')?.allApps || []).map((a: any) => Number(a?.appid)).filter((n: number) => n > 0); } catch { return []; } };
const appsOf = (id: string): number[] => { try { return ((globalThis as any).collectionStore?.GetCollection?.(id)?.allApps || []).map((a: any) => Number(a?.appid)).filter((n: number) => n > 0); } catch { return []; } };

export type Hide = { appid: number; name: string; why: 'gone' | 'exe-name' | 'duplicate' | 'tool'; of?: number };
export type LibraryFound = { hide: Hide[]; total: number; collections: { id: string; name: string }[]; unplugged?: number };

const plural = (n: number, fr: string, frs: string, en: string, ens: string) => tr(`${n} ${n > 1 ? frs : fr}`, `${n} ${n === 1 ? en : ens}`);
/** What « Cacher » does, in words (the question's lines and the tile): — hidden, never
 * removed; the collections of a plugin Decky no longer loads are retired, their content kept. */
export function libraryWords(f: LibraryFound): string[] {
  const n = (why: Hide['why'][]) => f.hide.filter((h) => why.includes(h.why)).length;
  const dead = n(['gone', 'exe-name']), twice = n(['duplicate']), tools = n(['tool']);
  return [
    dead ? plural(dead, 'raccourci qui ne lance plus rien', 'raccourcis qui ne lancent plus rien', 'shortcut that no longer starts anything', 'shortcuts that no longer start anything') : '',
    twice ? plural(twice, 'jeu en double', 'jeux en double', 'game listed twice', 'games listed twice') : '',
    tools ? plural(tools, 'outil rangé avec les jeux', 'outils rangés avec les jeux', 'tool shown as a game', 'tools shown as games') : '',
    f.collections.length ? plural(f.collections.length, 'collection d’un plugin retiré', 'collections d’un plugin retiré', 'collection of a removed plugin', 'collections of a removed plugin') : '',
  ].filter(Boolean);
}

/** The tile's line after a check: what can be hidden, and apart the shortcuts kept because their disk is not plugged in. */
export function librarySaid(f: LibraryFound): { tone: CxTone; text: string } {
  const w = libraryWords(f);
  const n = Number(f.unplugged) || 0;
  const away = n ? tr(`${n} raccourci${n > 1 ? 's' : ''} sur un disque non branché, gardé${n > 1 ? 's' : ''}`,
    `${n} shortcut${n === 1 ? '' : 's'} on a disk not plugged in, kept`) : '';
  if (w.length) return { tone: 'warn', text: [...w, away].filter(Boolean).join(' · ') };
  return { tone: n ? 'info' : 'ok', text: n ? `${tr('Rien à cacher.', 'Nothing to hide.')} ${away[0].toUpperCase()}${away.slice(1)}.` : tr('Rien à cacher.', 'Nothing to hide.') };
}

export type LibrarySteam = { hide: (ids: number[], on: boolean) => unknown; retire: (id: string) => Promise<unknown> };
const steamLibrary: LibrarySteam = {
  hide: (ids, on) => (globalThis as any).collectionStore?.SetAppsAsHidden?.(ids, on),
  retire: async (id) => { await (globalThis as any).collectionStore?.GetCollection?.(id)?.Delete?.(); },
};

/** « Cacher »: the way back saved first (the backend: library-before.json and the shortcuts' copy), then Steam hides the
 * tiles and retires the collections; nothing is removed when the save failed. What was done, in words. */
export async function hideFound(f: LibraryFound, save: (before: any) => Promise<any>, steam: LibrarySteam = steamLibrary): Promise<{ tone: CxTone; text: string }> {
  const before = { hidden: f.hide, collections: f.collections.map((c) => ({ ...c, apps: appsOf(c.id) })) };
  const b = await save(before).catch(() => null);
  if (!b?.ok) return { tone: 'error', text: tr('La sauvegarde de l’état d’avant n’a pas pu être faite : rien n’a été caché.', 'The previous state couldn’t be saved, so nothing was hidden.') };
  let hidden = 0, cols = 0, refused = 0;
  const ids = f.hide.map((h) => h.appid);
  if (ids.length) { try { await Promise.resolve(steam.hide(ids, true)); hidden = ids.length; } catch { refused += ids.length; } }
  for (const c of f.collections) { try { await steam.retire(c.id); cols++; } catch { refused++; } }
  return { tone: refused ? 'warn' : 'ok', text: tr(`${hidden} tuile${hidden > 1 ? 's' : ''} cachée${hidden > 1 ? 's' : ''} et ${cols} collection${cols > 1 ? 's' : ''} retirée${cols > 1 ? 's' : ''}${refused ? ` ; ${refused} refusé${refused > 1 ? 's' : ''} par Steam` : ''}. Rien n’a été supprimé.`,
    `${hidden} tile${hidden === 1 ? '' : 's'} hidden and ${cols} collection${cols === 1 ? '' : 's'} removed${refused ? `; ${refused} refused by Steam` : ''}. Nothing was deleted.`) };
}

export function LibraryCheck({ icon }: { icon: ComponentType<{ style?: CSSProperties }> }) {
  const [found, setFound] = useState<LibraryFound | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<any>(null);
  useEffect(() => { void libraryLast().then((r) => setLast(r?.last && !r.last.shown_again && r.last.hidden?.length ? r.last : null)).catch(() => undefined); }, []);
  const check = async () => {
    setBusy(true); setSaid({ tone: 'busy', text: tr('Contrôle…', 'Checking…') });
    try {
      const r = await libraryReview(hiddenIds());
      if (!r?.ok) throw new Error('no answer');
      const f: LibraryFound = { hide: Array.isArray(r.hide) ? r.hide : [], total: Number(r.total) || 0, collections: orphanCollections(userCollections(), loadedNames()),
        unplugged: Number(r.unplugged) || 0 };
      setFound(f);
      setSaid(librarySaid(f));
    } catch { setSaid({ tone: 'error', text: tr('Le contrôle n’a pas abouti.', 'The check didn’t finish.') }); }
    finally { setBusy(false); }
  };
  const hide = async () => {
    if (!found) return;
    const examples = found.hide.slice(0, 3).map((s) => s.name).filter(Boolean).join(', ');
    const yes = await confirmDestructive({ title: tr('Cacher dans la bibliothèque ?', 'Hide in the library?'),
      loss: [...libraryWords(found).map((w) => w + '.'), ...(examples ? [tr(`Par exemple : ${examples}.`, `For instance: ${examples}.`)] : [])],
      body: tr('Rien n’est supprimé : les tuiles passent dans « Masqués » de Steam, et « Rendre visibles » les ramène. L’état d’avant est gardé dans les paramètres de la console.',
        'Nothing is deleted: the tiles move to Steam’s “Hidden” collection, and “Show again” brings them back. The previous state is kept in the console settings.'),
      confirm: tr('Cacher', 'Hide') });
    if (!yes) return;
    setBusy(true); setSaid({ tone: 'busy', text: tr('Sauvegarde de l’état d’avant…', 'Saving the previous state…') });
    try {
      const r = await hideFound(found, (b) => librarySave(b));
      setSaid(r);
      if (r.tone !== 'error') { setFound(null); setLast({ hidden: found.hide, at: Math.floor(Date.now() / 1000) }); }
    } finally { setBusy(false); }
  };
  const showAgain = async () => {
    if (!last?.hidden?.length) return;
    setBusy(true);
    try {
      await Promise.resolve(steamLibrary.hide(last.hidden.map((h: any) => Number(h.appid)), false));
      void libraryShown(last.at).catch(() => undefined);
      setSaid({ tone: 'ok', text: tr(`${last.hidden.length} tuile${last.hidden.length > 1 ? 's' : ''} de nouveau visible${last.hidden.length > 1 ? 's' : ''}.`, `${last.hidden.length} tile${last.hidden.length === 1 ? '' : 's'} shown again.`) });
      setLast(null);
    } catch { setSaid({ tone: 'error', text: tr('Steam n’a pas rendu les tuiles visibles.', 'Steam didn’t show the tiles again.') }); }
    finally { setBusy(false); }
  };
  const ready = !!found && (found.hide.length > 0 || found.collections.length > 0);
  return <>
    <Tile icon={icon} busy={busy} said={said} title={tr('Contrôle de la bibliothèque', 'Library check')}
      hint={tr('Les tuiles qui ne lancent plus rien, les jeux en double, les outils rangés avec les jeux : cachés, jamais supprimés.', 'Tiles that no longer launch anything, duplicate games, and tools shown as games: hidden, never deleted.')}
      verb={ready ? tr('Cacher', 'Hide') : tr('Contrôler', 'Check')} run={() => void (ready ? hide() : check())} />
    {last && <Tile icon={icon} busy={busy} said={null} title={tr('Tuiles cachées par le contrôle', 'Tiles hidden by the check')}
      hint={tr(`${last.hidden.length} tuile${last.hidden.length > 1 ? 's' : ''}, dans « Masqués » de Steam.`, `${last.hidden.length} tile${last.hidden.length === 1 ? '' : 's'}, in Steam’s “Hidden”.`)}
      verb={tr('Rendre visibles', 'Show again')} run={() => void showAgain()} />}
  </>;
}
