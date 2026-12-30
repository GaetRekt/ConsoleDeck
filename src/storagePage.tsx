/* Each big game shows its picture and the state of its saves (« Sauvegarde : le
 * 3 décembre » / « aucune », Ludusavi's newest copy —), said again first in the uninstall question; a Btrfs disk says
 * its unallocated room; « Caches des jeux absents » lists Steam's shader caches of games gone and empties them
 * after a question; « Contrôle de la bibliothèque » lists the shortcuts whose program is gone and the collections of
 * a plugin no longer loaded, and removes them through Steam after a copy of shortcuts.vdf.
 * The page « Stockage », in the charter: one card per disk (« 201 Go libres sur 3,7 To » in large, a bar
 * in the accent colour, the warning colour under 10 % free) instead of Steam's blue bar, then what can be done — make
 * room, the saves, sending files, Steam's own page — and the biggest games, Steam's and GameDeck's together (GameDeck's
 * were missing, though they are the ones filling the disk). A opens a game's page in the library, X its uninstall: Steam's
 * own wizard, or GameDeck's after a question. ConsoleDeck never deletes a file itself. Read once when the page opens. */
import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { addEventListener, callable, removeEventListener } from '@decky/api';
import { FaBroom, FaChevronRight, FaFileAlt, FaCompressArrowsAlt, FaCopy, FaExchangeAlt, FaHdd, FaSave, FaSteam, FaStethoscope, FaTrashAlt } from 'react-icons/fa';
import { size, tr } from './i18n';
import { usePrefs } from './prefs';
import { OnPage } from './shown';
import { SpaceBody, diskLow, diskName, gameDeckLibrary, uninstallGameDeckGame, uninstallSteam } from './cards';
import { openPluginPanel } from './appearance';
import { deckyPlugins } from './shortcuts';
import { biggestGames, copyLine, saveSay, savesWanted, type BigGame, type SavesOverview } from './space';
import { CxStatus, CxStyle, cx, cxFmt, cxLegend, cxMix, cxPage, type CxTone , cxPageWidth } from './ui/console';
import { Thumb } from './thumb';
import { LibraryCheck, ShaderCaches, SteamLogs } from './storageTidy';
import { DiskUpkeepTile } from './systemUpkeep';
import { SettingsPage } from './ui/settingsPage';
import { SteamLinks } from './hubPages';
import { openRestore } from './restorePage';

const getStorage = callable<[], any>('get_storage');

/** The last reading of the disks and the biggest games, kept while the plugin runs: the rubric shows it at once when it
 * opens again, and reads anew only past STORAGE_FRESH_MS. A rubric passed through on the rail (opened, then left at once)
 * reads nothing: the reading starts STORAGE_SETTLE_MS after it opens. */
export const STORAGE_FRESH_MS = 2 * 60 * 1000;
export const STORAGE_SETTLE_MS = 400;
export const storageKept: { at: number; s: any; games: BigGame[] | null } = { at: 0, s: null, games: null };
/** Whether the kept reading may be shown without reading again (`round` 0: the page's first reading, not « Relire »). */
export function storageFresh(round: number, now = Date.now(), kept = storageKept): boolean {
  return round === 0 && !!kept.s?.ok && !!kept.games && now - kept.at < STORAGE_FRESH_MS;
}
const gameDeckSizes = callable<[any[]], any>('gamedeck_sizes');
const savesOverview = callable<[any[]?], any>('saves_overview');
const savesNow = callable<[], any>('saves_now');
const savesEvidence = callable<[any[]], any>('saves_evidence');
type Saves = SavesOverview | null;
/** Ludusavi's last answer for the games shown (its copies, the games it knows, what is really there), kept with the
 * disks' reading: a rubric opened again within STORAGE_FRESH_MS asks Ludusavi nothing (its Flatpak takes a while). */
export const savesKept: { at: number; key: string; saves: Saves; copy: any } = { at: 0, key: '', saves: null, copy: null };
/** Whether Ludusavi's kept answer may be shown for these games without asking again (`copyRound` 0: no copy since). */
export function savesFresh(key: string, copyRound: number, now = Date.now(), kept = savesKept): boolean {
  return copyRound === 0 && !!kept.saves && kept.key === key && now - kept.at < STORAGE_FRESH_MS;
}
/** Whether the console has its tool of the saves (Ludusavi), kept from the last reading of the disks: the tiles of
 * « Gérer » are all there when the page opens, none comes later to push the games down. */
export const SAVES_TOOL_KEY = 'consoledeck-saves-tool';
export function savesTool(s: any, saves: Saves, store: Pick<Storage, 'getItem'> | null = (() => { try { return (globalThis as any).localStorage ?? null; } catch { return null; } })()): boolean {
  if (typeof s?.saves === 'boolean') return s.saves;
  if (saves) return !!saves.installed;
  try { return store?.getItem(SAVES_TOOL_KEY) === '1'; } catch { return false; }
}
const saveOf = (g: BigGame, saves: Saves) => saveSay(g.name, saves, tr, (d) => cxFmt.date(d), g.key);

const card: CSSProperties = { border: `1px solid ${cx.line}`, borderRadius: cx.radius, background: cx.surface, boxSizing: 'border-box' };
const scroll = (e: any) => (e.currentTarget as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
let lastGame = '';      // the game A opened: B comes back to it

function DiskCard({ d, count, fs }: { d: any; count: number; fs?: any }) {
  const used = d.total > 0 ? Math.min(100, Math.round(((d.total - d.free) * 100) / d.total)) : 0;
  const low = diskLow(d);
  const tight = !!fs?.low;
  return <div data-cx-disk={d.path} style={{ ...card, padding: '18px 22px', display: 'grid', gap: 10 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: cx.dim, fontSize: cxPage(16) }}>
      <FaHdd aria-hidden="true" style={{ color: low ? cx.warn : cx.accent }} />{diskName(d, count)}
    </div>
    <div style={{ fontSize: cxPage(30), fontWeight: 800 }}>{tr(`${size(d.free)} libres`, `${size(d.free)} free`)}
      <span style={{ fontSize: cxPage(19), fontWeight: 600, color: cx.dim }}>{tr(` sur ${size(d.total)}`, ` of ${size(d.total)}`)}</span></div>
    <div role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100}
      style={{ height: 10, borderRadius: 999, background: cxMix(cx.text, 12), overflow: 'hidden' }}>
      <div style={{ width: `${used}%`, height: '100%', borderRadius: 999, background: low ? cx.warn : cx.place }} />
    </div>
    <div style={{ fontSize: cxPage(16), color: low ? cx.warn : cx.dim }}>
      {low ? tr(`Presque plein : ${cxFmt.percent(used)} utilisés.`, `Nearly full: ${cxFmt.percent(used)} used.`) : tr(`${cxFmt.percent(used)} utilisés`, `${cxFmt.percent(used)} used`)}</div>
    {fs && <div data-cx-btrfs={fs.low || 'ok'} style={{ fontSize: cxPage(16), color: tight ? cx.warn : cx.dim }}>
      {/*Btrfs' unallocated room in words — the room the disk keeps to grow its files and its index */}
      {tight ? tr(`Réserve du disque presque vide (${size(fs.unallocated)}) : il peut se dire plein avant d’être rempli.`, `The disk’s reserve is almost empty (${size(fs.unallocated)}): it may say it is full before it is.`)
        : tr(`${size(fs.unallocated)} pas encore attribués`, `${size(fs.unallocated)} not allocated yet`)}</div>}
  </div>;
}

/** A tile of « Gérer ». Its word in Steam's legend: what A really does — « Refermer » on the open
 * « Faire de la place », `verb` on a tile that acts at once (« Copier les sauvegardes »), else « Ouvrir ». */
function Action({ icon: Icon, title, hint, run, on, autoFocus, verb }: { icon: ComponentType<{ style?: CSSProperties }>; title: string; hint: string; run: () => void; on?: boolean; autoFocus?: boolean; verb?: string }) {
  return <Focusable className="cx-item" focusClassName="cx-focus" noFocusRing autoFocus={autoFocus} onActivate={run} onGamepadFocus={scroll} aria-expanded={on}
    {...cxLegend({ ok: verb ?? (on ? tr('Refermer', 'Close') : tr('Ouvrir', 'Open')) })} style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: '14px 18px', minHeight: 84 }}>
    <Icon aria-hidden="true" style={{ fontSize: cxPage(24), color: cx.accent, flex: '0 0 auto' }} />
    <span style={{ minWidth: 0, flex: 1 }}>
      <div style={{ fontSize: cxPage(19), fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 2 }}>{hint}</div>
    </span>
    <FaChevronRight aria-hidden="true" style={{ fontSize: cxPage(16), color: cx.dim, flex: '0 0 auto', transform: on ? 'rotate(90deg)' : undefined }} />
  </Focusable>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div style={{ margin: '28px 0 0' }}><div style={{ fontSize: cxPage(24), fontWeight: 800, marginBottom: 12 }}>{title}</div>{children}</div>;
}

/** X on a game: Steam's own uninstall, or GameDeck's after a question (its saves said first). */
function askUninstall(g: BigGame, saves: Saves, said: (s: { tone: CxTone; text: string } | null) => void, done: () => void) {
  said(null);
  if (g.kind === 'steam') {
    if (!uninstallSteam(g.appid)) said({ tone: 'error', text: tr('Steam n’a pas ouvert sa désinstallation.', 'Steam did not open its uninstall dialog.') });
    return;
  }
  // GameDeck's own question (its saves said here, « Copier puis désinstaller »), the focus on « Garder »
  void uninstallGameDeckGame(g, saveOf(g, saves)?.text || null, said).then((r) => {
    if (!r) return;
    said(r);
    if (r.tone === 'ok') done();
  });
}

export function GameRow({ g, uninstall, saves }: { g: BigGame; uninstall: (g: BigGame) => void; saves: Saves }) {
  const save = saveOf(g, saves);
  return <Focusable className="cx-item" focusClassName="cx-focus-flat" noFocusRing data-cx-game={g.key} autoFocus={g.key === lastGame}
    onActivate={() => { if (!g.appid) return; lastGame = g.key; try { Navigation.Navigate(`/library/app/${g.appid}`); } catch { /* stays */ } }}
    onSecondaryButton={() => uninstall(g)} onGamepadFocus={scroll}
    {...cxLegend({ ok: g.appid ? tr('Page du jeu', 'Game page') : '', x: tr('Désinstaller', 'Uninstall') })}
    style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 18px 10px 10px' }}>
    <Thumb appid={g.appid} name={g.name} width={112} />
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: cxPage(19), fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
      {save && <span data-cx-save={save.tone} style={{ display: 'block', fontSize: cxPage(16), color: save.tone === 'warn' ? cx.warn : 'inherit', opacity: save.tone === 'warn' ? 1 : 0.72, marginTop: 2 }}>{save.text}</span>}
    </span>
    {g.kind === 'gamedeck' && <span className="cx-chip" style={{ background: cxMix(cx.accent, 16), color: cx.accent }}>{tr('Catalogue', 'Catalog')}</span>}
    <span style={{ fontSize: cxPage(19), color: cx.dim, fontVariantNumeric: 'tabular-nums', flex: '0 0 auto' }}>{size(g.size)}</span>
  </Focusable>;
}

export function StoragePage({ save }: { save: (patch: any) => void }) {
  const set = usePrefs();
  const [s, setS] = useState<any>(() => storageKept.s);
  const [games, setGames] = useState<BigGame[] | null>(() => storageKept.games);
  const [round, setRound] = useState(0);
  const [space, setSpace] = useState(false);
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const [saves, setSaves] = useState<Saves>(() => savesKept.saves);
  const [copy, setCopy] = useState<any>(() => savesKept.copy);
  const [copyRound, setCopyRound] = useState(0);
  const loaded = deckyPlugins();
  useEffect(() => {   // Ludusavi's copies (its backup folder) and, in the same call, which games it knows: once the games are read
    if (!games) return undefined;
    const key = JSON.stringify(savesWanted(games));
    if (savesFresh(key, copyRound)) { setSaves(savesKept.saves); setCopy(savesKept.copy); return undefined; }
    let over = false;
    const keep = (next: Saves, keeper: any) => { savesKept.at = Date.now(); savesKept.key = key; savesKept.saves = next; savesKept.copy = keeper; };
    const t = setTimeout(() => { if (!over) look(); }, STORAGE_SETTLE_MS);
    const look = () => void savesOverview(savesWanted(games)).then((r: any) => {
      if (over || !r?.ok) return;
      // the evidence read before stays shown until the new one comes (no line that flickers after a copy)
      const next: Saves = { installed: !!r.installed, games: r.games || {}, known: r.known || null, evidence: savesKept.key === key ? savesKept.saves?.evidence ?? null : null };
      setSaves(next);
      setCopy(r.keeper || null);
      keep(next, r.keeper || null);
      // then what is really there for the games without a copy (Ludusavi's preview takes a while)
      if (!r.installed || !r.known) return;
      void savesEvidence(savesWanted(games)).then((e: any) => {
        if (over || !e?.ok || !e.evidence) return;
        const full = { ...next, evidence: e.evidence } as Saves;
        setSaves(full);
        keep(full, r.keeper || null);
      }).catch(() => undefined);
    }).catch(() => undefined);
    return () => { over = true; clearTimeout(t); };
  }, [games, copyRound]);
  useEffect(() => {   // the copy made at rest, or asked here, ends: its line and the games' lines read again
    const on = (e: any) => { if (e?.kind === 'saves') setCopyRound((n) => n + 1); };
    addEventListener('consoledeck', on);
    return () => { removeEventListener('consoledeck', on); };
  }, []);
  const copyNow = async () => {
    if (copy?.running) return;
    const r = await savesNow().catch(() => null);
    if (r?.ok) setCopy({ ...(copy || {}), running: true });
    else setSaid({ tone: 'error', text: String(r?.error || tr('La copie des parties n’a pas pu démarrer.', 'The copy of the saves could not start.')) });
  };
  useEffect(() => {
    if (storageFresh(round)) return undefined;
    let over = false;
    if (round > 0) setGames(null);
    const read = async () => {
      const [r, gd] = await Promise.all([getStorage().catch(() => ({ ok: false })), gameDeckLibrary()]);
      if (over) return;
      setS(r || { ok: false });
      if (typeof r?.saves === 'boolean') { try { localStorage.setItem(SAVES_TOOL_KEY, r.saves ? '1' : '0'); } catch { /* asked again at the next opening */ } }
      if (r?.keeper) setCopy((was: any) => was || r.keeper);
      // GameDeck's library gives no size: its folders are measured by the backend
      const unknown = gd.filter((g) => !g.size && g.dir);
      if (unknown.length) {
        const m = await gameDeckSizes(unknown.map(({ id, dir }) => ({ id, dir }))).catch(() => null);
        if (over) return;
        for (const g of gd) if (!g.size && m?.sizes?.[g.id]) g.size = Number(m.sizes[g.id]) || 0;
      }
      const big = biggestGames(r?.games, gd);
      setS(r || { ok: false });
      setGames(big);
      if (r?.ok) { storageKept.at = Date.now(); storageKept.s = r; storageKept.games = big; }
    };
    const t = setTimeout(() => { if (!over) void read(); }, round > 0 ? 0 : STORAGE_SETTLE_MS);
    return () => { over = true; clearTimeout(t); };
  }, [round]);
  const uninstall = (g: BigGame) => askUninstall(g, saves, setSaid, () => setRound((n) => n + 1));
  const btrfsOf = (d: any) => (s?.btrfs || []).find((b: any) => b.path === d.path || b.device === d.device);
  const disks: any[] = s?.disks || [];
  const hasSaves = savesTool(s, saves);
  const tools = [
    { plugin: 'Decky Localsend', icon: FaExchangeAlt, title: tr('Transférer des fichiers', 'Transfer files'), hint: tr('Envoyer et recevoir avec LocalSend', 'Send and receive with LocalSend') },
  ].filter(({ plugin }) => loaded.some(({ name }) => name === plugin));
  return <SettingsPage title={tr('Stockage', 'Storage')}>
    <CxStyle />
    <Focusable flow-children="column" style={{ maxWidth: cxPageWidth('settings') }}>
      {!s ? <div style={{ fontSize: cxPage(19) }}><CxStatus tone="busy" label={tr('Lecture des disques…', 'Reading the disks…')} /></div>
        : !s.ok ? <Focusable className="cx-item" focusClassName="cx-focus-flat" noFocusRing autoFocus onActivate={() => { setS(null); setRound((n) => n + 1); }}
          {...cxLegend({ ok: tr('Réessayer', 'Try again') })} style={{ ...card, padding: 16, fontSize: cxPage(19) }}>
          <CxStatus tone="error" label={tr('Impossible de lire le stockage.', 'Could not read storage.')} /></Focusable>
          : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 14 }}>
            {disks.map((d) => <DiskCard key={d.device || d.path} d={d} count={disks.length} fs={btrfsOf(d)} />)}</div>}
      {said && <div style={{ fontSize: cxPage(19), marginTop: 14 }}><CxStatus tone={said.tone} label={said.text} /></div>}
      <Section title={tr('Gérer', 'Manage')}>
        <Focusable flow-children="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 14 }}>
          <Action icon={FaBroom} autoFocus={!lastGame} title={tr('Faire de la place', 'Make room')} hint={tr('Les jeux peu lancés et l’état de leurs sauvegardes', 'Rarely played games and their saves')}
            on={space} run={() => setSpace(!space)} />
          {hasSaves && <Action icon={FaCopy} title={tr('Copier les sauvegardes', 'Copy the saves')} hint={copy || s ? copyLine(copy || s.keeper, tr, (d) => cxFmt.date(d)).text : tr('Lecture de la dernière copie…', 'Reading the last copy…')}
            run={() => void copyNow()} verb={tr('Copier maintenant', 'Copy now')} />}
          {/*Restoring in the console's words (Decky Ludusavi's panel was in English) */}
          {hasSaves && <Action icon={FaSave} title={tr('Restaurer une sauvegarde', 'Restore a save')} hint={tr('Revenir à une copie datée d’un jeu', 'Go back to a dated copy of a game')}
            run={openRestore} />}
          {tools.map(({ plugin, icon, title, hint }) => <Action key={plugin} icon={icon} title={title} hint={hint}
            run={() => { if (!openPluginPanel(plugin)) setSaid({ tone: 'error', text: tr('Le panneau du plugin ne s’est pas ouvert.', 'The plugin panel did not open.') }); }} />)}
          <Action icon={FaSteam} title={tr('Gérer dans Steam', 'Manage in Steam')} hint={tr('Déplacer ou désinstaller avec Steam', 'Move or uninstall with Steam')}
            run={() => { try { Navigation.Navigate('/settings/storage'); } catch { /* stays */ } }} />
        </Focusable>
        {space && <Focusable flow-children="column" style={{ marginTop: 14, maxWidth: cxPageWidth('settings'), display: 'grid', gap: 10 }}>
          <OnPage.Provider value={true}><SpaceBody set={set} change={save} /></OnPage.Provider></Focusable>}
      </Section>
      <Section title={tr('Les plus gros jeux', 'The biggest games')}>
        {!games ? <div style={{ fontSize: cxPage(19) }}><CxStatus tone="busy" label={tr('Lecture des jeux…', 'Reading the games…')} /></div>
          : !games.length ? <div style={{ fontSize: cxPage(19) }}><CxStatus label={tr('Aucun jeu installé.', 'No game installed.')} /></div>
            : <Focusable flow-children="column" style={{ display: 'grid', gap: 8 }}>{games.map((g) => <GameRow key={g.key} g={g} uninstall={uninstall} saves={saves} />)}</Focusable>}
      </Section>
      <Section title={tr('Entretien', 'Upkeep')}>
        <Focusable flow-children="column" style={{ display: 'grid', gap: 14 }}>
          <DiskUpkeepTile icon={FaCompressArrowsAlt} />
          <ShaderCaches icon={FaTrashAlt} />
          <SteamLogs icon={FaFileAlt} />
          <LibraryCheck icon={FaStethoscope} />
        </Focusable>
      </Section>
      <OnPage.Provider value={true}><SteamLinks links={[{ route: '/settings/storage', label: tr('Réglages de stockage de Steam', 'Steam’s storage settings'), hint: tr('Déplacer un jeu, dossiers de la bibliothèque.', 'Moving a game, library folders.') }]} /></OnPage.Provider>
    </Focusable>
  </SettingsPage>;
}

/** Opened anew from the grid or a notification: the focus starts at the top. */
export function forgetStorageFocus() { lastGame = ''; }
