/* The cards of in the panel, read only: « Santé » (versions, time since boot, temperatures, load, room on the
 * disks of games), « Connexion » (a test on a press only) and « Haut-parleurs » (a test, channel by channel). The page
 * Stockage is storagePage.tsx; « Faire de la place » stays here. Each one behind its setting; nothing is read while the
 * quick access menu is closed. */
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { ProgressBarItem } from '@decky/ui';
import { callable } from '@decky/api';
import { ButtonItem, CxBusy, CxDetail, CxError, CxMore, CxStatusRow, DropdownItem, Field, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { OnPage, useShown } from './shown';
import { CxRow, CxStatus, confirmDestructive, cx, cxChooseDestructive, cxFmt, toneColor, type CxTone } from './ui/console';
import { cap, celsius, colon, duration, freePercent, size, tr, when } from './i18n';
import { reducedMotion } from './prefs';
import { copyRefusal, copyStillRunning, deName, gameDeckRefusal, gameDeckRows, gameDeckSaveSay, saveLine, shortcutByName, sinceLine, type GameDeckRow } from './space';

const getHealth = callable<[], any>('get_health');
const netTest = callable<[boolean], any>('net_test');
const speakerStart = callable<[], any>('speaker_start');
const speakerStop = callable<[], any>('speaker_stop');
const speakerStatus = callable<[], any>('speaker_status');
const spaceList = callable<[number, any[]], any>('space_list');
const spaceSave = callable<[string, string], any>('space_save');

type Change = (patch: any) => void;
const HEALTH_EVERY_MS = 60000;

/** The last path segment of a disk or a library, for a label (« / » stays « / »). */
export const place = (path: string) => (path === '/' ? '/' : String(path || '').replace(/\/+$/, '').split('/').pop() || path);

/**A disk's name in the player's words, the same in the panel, the page Stockage and the alerts. One disk:
 * « Disque de la console »; more: « Disque principal » for the system's, else its volume's label (or its folder's name).
 * `count`: how many disks are listed beside it. Never « Système », « Steam » nor « Jeux : Steam ». */
export function diskName(d: { path?: string; label?: string; root?: boolean } | null | undefined, count: number): string {
  if (count <= 1) return tr('Disque de la console', 'Console disk');
  if (d?.root || d?.path === '/') return tr('Disque principal', 'Main disk');
  return d?.label || place(d?.path || '') || tr('Autre disque', 'Other disk');
}

/** Steam's own version, from Steam (nSteamVersion, build date); '' when it does not say. */
async function steamVersion(): Promise<string> {
  try {
    const info = await (globalThis as any).SteamClient?.System?.GetSystemInfo?.();
    if (!info?.nSteamVersion) return '';
    return `${info.nSteamVersion}${info.sSteamBuildDate ? ` (${info.sSteamBuildDate})` : ''}`;
  } catch { return ''; }
}

function DiskBar({ label, total, free, warn, focusable = false }: { label: ReactNode; total: number; free: number; warn?: boolean; focusable?: boolean }) {
  const used = total > 0 ? Math.round(((total - free) * 100) / total) : 0;
  return <PanelSectionRow><ProgressBarItem label={label} nProgress={used} nTransitionSec={reducedMotion() ? 0 : 0.3} focusable={focusable}
    description={`${tr(`${size(free)} libres sur ${size(total)}`, `${size(free)} free of ${size(total)}`)}${warn ? tr(' — presque plein', ' — nearly full') : ''}`} /></PanelSectionRow>;
}

// ---- Santé ----------------------------------------------------------------------------------------------------------------

export function HealthSection({ set, change }: { set: any; change: Change }) {
  const visible = useShown();
  const [h, setH] = useState<any>(null);
  const [steam, setSteam] = useState('');
  useEffect(() => {
    if (!visible) return;
    let over = false, timer: any;
    const read = async () => { try { const r = await getHealth(); if (!over) setH(r); } catch { /* next time */ } if (!over) timer = setTimeout(read, HEALTH_EVERY_MS); };
    void read(); void steamVersion().then((v) => { if (!over) setSteam(v); });
    return () => { over = true; clearTimeout(timer); };
  }, [visible]);
  const limit = Number(set.health_temp_limit) || 90;
  const t = h?.temps || {};
  const hot = (v: any) => typeof v === 'number' && v > limit;
  const temps = [t.cpu != null ? `${tr('Processeur', 'Processor')} ${celsius(t.cpu)}` : '', t.gpu != null ? `${tr('Graphique', 'Graphics')} ${celsius(t.gpu)}` : ''].filter(Boolean).join(' · ');
  const tempTone: CxTone = hot(t.cpu) || hot(t.gpu) ? 'warn' : 'ok';
  const disks: any[] = h?.disks || [];
  return <PanelSection title={tr('Santé', 'Health')}>
    {!h ? <CxBusy label={tr('Lecture de l’état de la console…', 'Reading the console’s state…')} /> : <>
      <CxStatusRow tone={temps ? tempTone : 'info'} label={temps || tr('Températures illisibles sur cette console', 'Temperatures unreadable on this console')}
        description={temps ? (tempTone === 'warn' ? tr(`Au-dessus de ${celsius(limit)} : laisser la console respirer.`, `Above ${celsius(limit)}: give the console room to breathe.`)
          : t.gpu_hotspot != null ? tr(`Point chaud du graphique${colon}${celsius(t.gpu_hotspot)}`, `Graphics hotspot${colon}${celsius(t.gpu_hotspot)}`) : undefined) : undefined} />
      <PanelSectionRow><Field focusable={false} label={tr('Charge', 'Load')} description={h.load ? tr(`${h.load.cpus} cœurs`, `${h.load.cpus} cores`) : undefined}>{h.load ? cxFmt.percent(h.load.percent) : '—'}</Field></PanelSectionRow>
      <PanelSectionRow><Field focusable={false} label={tr('Allumée depuis', 'On for')}>{h.uptime != null ? duration(h.uptime) : '—'}</Field></PanelSectionRow>
      {/* The plugins' own memory, the cache said apart (the kernel takes it back by itself) */}
      {h.loader && Number(h.loader.own) >= 0 && <PanelSectionRow><Field focusable={false} label={tr('Mémoire des plugins', 'Plugin memory')}
        description={[Number(h.loader.max) > 0 ? tr(`Limite ${size(Number(h.loader.max))}`, `Limit ${size(Number(h.loader.max))}`) : '',
          Number(h.loader.file) > 0 ? tr(`plus ${size(Number(h.loader.file))} de cache`, `plus ${size(Number(h.loader.file))} of cache`) : ''].filter(Boolean).join(' · ') || undefined}>
        {size(Number(h.loader.own) || 0)}</Field></PanelSectionRow>}
      {disks.map((d) => <DiskBar key={d.path} label={diskName(d, disks.length)} total={d.total} free={d.free} warn={diskLow(d)} />)}
      <CxMore title={tr('Versions', 'Versions')}>
        <CxDetail label="Steam">{steam || tr('non indiquée', 'unknown')}</CxDetail>
        <CxDetail label={tr('Système', 'System')}>{`${h.system?.name || ''}${h.system?.version ? ` ${h.system.version}` : ''} · ${tr('noyau', 'kernel')} ${h.kernel || ''}`}</CxDetail>
      </CxMore>
    </>}
    <CxMore title={tr('Alertes', 'Alerts')}>
      <PanelSectionRow><ToggleField label={tr('Prévenir', 'Warn me')} description={tr(`Une notification, une fois par heure au plus : un disque de jeux sous ${cxFmt.percent(10)} et ${size(DISK_LOW_GIB * GIB)} libres (ou sous ${size(DISK_FLOOR_GIB * GIB)}), une température trop haute. Vérifié toutes les 5 min.`, `A notification, at most once an hour, when a game disk drops under ${cxFmt.percent(10)} and ${size(DISK_LOW_GIB * GIB)} free (or under ${size(DISK_FLOOR_GIB * GIB)}), or the console runs too hot. Checked every 5 min.`)}
        checked={set.health_alerts !== false} onChange={(v) => change({ health_alerts: v })} /></PanelSectionRow>
      <PanelSectionRow><DropdownItem label={tr('Température trop haute', 'Temperature too high')} rgOptions={[75, 80, 85, 90, 95, 100].map((c) => ({ data: c, label: celsius(c) }))}
        selectedOption={limit} onChange={(o) => change({ health_temp_limit: o.data })} /></PanelSectionRow>
    </CxMore>
  </PanelSection>;
}

/** The wording of a health alert of the backend: [title, body]. */
/** The disk alert's room in GiB (health.py DISK_LOW_BYTES): a disk under 10 % free is said only once under DISK_LOW_GIB;
 * under DISK_FLOOR_GIB it is said whatever its share — a share alone said 257 Go free every day at 6 %. */
export const DISK_LOW_GIB = 60, DISK_FLOOR_GIB = 10;
const GIB = 1024 ** 3;
/** Whether a disk reads « presque plein » — the same rule as the alert (health.py disk_level > 0): under 10 % free and
 * under DISK_LOW_GIB, or under DISK_FLOOR_GIB whatever its share. `free` unknown: the share alone. */
export function diskLow(d: { free_percent?: unknown; free?: unknown }): boolean {
  const share = Number(d?.free_percent), room = Number(d?.free);
  const byShare = Number.isFinite(share) && share < 10;
  if (d?.free == null || !Number.isFinite(room)) return byShare;
  if (room < DISK_FLOOR_GIB * GIB) return true;
  return byShare && room < DISK_LOW_GIB * GIB;
}
export function healthNote(a: any): [string, string] {
  if (a?.kind === 'disk') {
    const name = diskName(a, Number(a.count) || 1);
    return [tr(`${name} presque plein`, `${name} nearly full`),
      tr(`Plus que ${cxFmt.percent(freePercent(a.free_percent))} libres${a.free ? ` (${size(a.free)})` : ''}. Ouvrez Stockage pour faire de la place.`,
        `Only ${cxFmt.percent(freePercent(a.free_percent))} free${a.free ? ` (${size(a.free)})` : ''}. Open Storage to free up space.`)];
  }
  if (a?.kind === 'btrfs') {   // what statvfs does not show on Btrfs
    return a.low === 'metadata'
      ? [tr('Disque bientôt saturé', 'Disk about to fill up'), tr('L’index du disque n’a presque plus de place et ne peut plus grandir. Ouvrez Stockage pour faire de la place.', 'The disk’s index is almost full and can’t grow. Open Storage to free up space.')]
      : [tr('Disque bientôt saturé', 'Disk about to fill up'), tr(`Réserve du disque presque vide (${size(Number(a.unallocated) || 0)}) : il peut se dire plein avant d’être rempli. Ouvrez Stockage pour faire de la place.`,
        `The disk’s reserve is almost empty (${size(Number(a.unallocated) || 0)}): it may report being full before it actually is. Open Storage to free up space.`)];
  }
  if (a?.kind === 'loader-memory') {   // the plugins' own memory (not the cache), over its threshold
    const ceiling = Number(a.max) > 0 ? Number(a.max) : 0;
    // nothing a player can act on at once: a line of the history only (index.tsx), in a player's words
    return [tr('Mémoire des plugins élevée', 'Plugins using more memory'),
      tr(`Les plugins de la console occupent ${size(Number(a.own) || 0)} (repère : ${size(Number(a.limit) || 0)}).${ceiling ? ` Au-delà de ${size(ceiling)}, certains seraient arrêtés pour garder le jeu fluide.` : ''} Si l’interface ralentit, redémarrez la console quand vous voulez.`,
        `The console’s plugins are using ${size(Number(a.own) || 0)} (guide: ${size(Number(a.limit) || 0)}).${ceiling ? ` Past ${size(ceiling)}, some would be stopped to keep the game smooth.` : ''} If the interface slows down, restart the console whenever you like.`)];
  }
  const part = a?.part === 'gpu' ? tr('Le graphique', 'The graphics chip') : tr('Le processeur', 'The processor');
  return [tr('Console très chaude', 'Console running hot'), tr(`${part} est à ${celsius(a.value)} (seuil ${celsius(a.limit)}).`, `${part} is at ${celsius(a.value)} (limit ${celsius(a.limit)}).`)];
}

// ---- Faire de la place --------------------------------------------------------------------------------------------
// The games not started for some months, the biggest first, with their saves. The uninstall is Steam's own wizard (it asks
// first) or GameDeck's `uninstall_game` after a question here: ConsoleDeck never deletes a file.

const decky = () => (globalThis as any).DeckyBackend;
const gameDeckLoaded = () => { try { return ((window as any).DeckyPluginLoader?.plugins || []).some((p: any) => p?.name === 'GameDeck'); } catch { return false; } };
export const callGameDeck = (method: string, ...args: any[]) => decky()?.call?.('loader/call_plugin_method', 'GameDeck', method, ...args);

/** GameDeck's own library, when GameDeck is loaded and answers within 5 s; [] otherwise (Steam's games only then). */
export async function gameDeckLibrary(): Promise<GameDeckRow[]> {
  if (!gameDeckLoaded() || typeof decky()?.call !== 'function') return [];
  try {
    const lib = await Promise.race([callGameDeck('get_library'), new Promise((r) => setTimeout(() => r(null), 5000))]);
    const played = (appid: number) => { try { return Number((globalThis as any).appStore?.GetAppOverviewByAppID?.(appid)?.rt_last_time_played) || 0; } catch { return 0; } };
    let apps: any[] | null = null;
    const byName = (title: string) => {
      try { apps ??= Array.from((globalThis as any).collectionStore?.allAppsCollection?.allApps || []); } catch { apps = []; }
      return shortcutByName(apps, title);
    };
    return gameDeckRows(lib, played, byName);
  } catch { return []; }
}

/** `p`, or `late` after `ms`; the timer goes with the answer (a wait of 16 minutes is never left running behind it). */
const within = <T,>(p: Promise<T>, ms: number, late: T) => {
  let timer: any;
  return Promise.race([p, new Promise<T>((r) => { timer = setTimeout(() => r(late), ms); })]).finally(() => clearTimeout(timer));
};
/** GameDeck's answer, or null when it did not come within `ms` (20 s; seen: a copy of the saves may
 * take up to 900 s on GameDeck's side, an uninstall as long — those two wait LONG_ASK). */
export const LONG_ASK = 960_000;
const askGameDeck = (method: string, args: any[] = [], ms = 20000) => (gameDeckLoaded() ? within(Promise.resolve(callGameDeck(method, ...args)).catch((e: any) => ({ ok: false, error: String(e?.message || e) })), ms, null as any)
  : Promise.resolve({ ok: false, absent: true }));

/**The uninstall of a GameDeck game, from the page Stockage or « Faire de la place »,
 * asks GameDeck's own question — what is lost first, the state of its saves as GameDeck knows it (said here: one
 * voice), « Copier puis désinstaller » when a copy can be made, the focus on « Garder » — then GameDeck uninstalls. The
 * files go only once the copy holds the saves; a copy that fails asks again, plainly. What GameDeck refuses is said in
 * words (gameDeckRefusal), never its raw error. `line`: our own line on its saves, when GameDeck says nothing of them.
 * Resolves with what to show, or null when the player kept the game. */
export async function uninstallGameDeckGame(g: { id?: string; name: string; size: number; catalog?: string }, line: string | null,
  busy: (s: { tone: CxTone; text: string }) => void = () => undefined): Promise<{ tone: CxTone; text: string } | null> {
  const saves = g.catalog ? await askGameDeck('get_catalog_saves', [g.catalog]) : null;
  const said = gameDeckSaveSay(saves, tr, (d) => cxFmt.date(d))?.text || line;
  const title = tr(`Désinstaller ${g.name} ?`, `Uninstall ${g.name}?`);
  const loss = [tr(`Le jeu est supprimé de la console (${size(g.size)}).`, `The game is removed from the console (${size(g.size)}).`), ...(said ? [`${said}.`] : [])];
  const body = said ? undefined : tr('Ses sauvegardes ne sont pas vérifiées ici : « Faire de la place » les montre.', 'Its saves aren’t checked here; “Make room” shows them.');
  const confirm = tr('Désinstaller', 'Uninstall');
  const choice = await cxChooseDestructive({ title, loss, body, confirm, ...(saves?.can_copy && g.catalog ? { alternative: tr('Copier puis désinstaller', 'Copy, then uninstall') } : {}) });
  if (choice === 'keep') return null;
  if (choice === 'alternative') {
    busy({ tone: 'busy' as CxTone, text: tr(`Copie des parties ${deName(g.name)}…`, `Copying ${g.name}’s saves…`) });
    const copied = await askGameDeck('copy_catalog_saves', [g.catalog], LONG_ASK);
    // still copying after LONG_ASK: never uninstall under a copy that may still be writing
    if (copied === null) return { tone: 'warn', text: copyStillRunning(g.name, tr) };
    if (!copied?.ok && !(await confirmDestructive({ title, loss: [copyRefusal(copied, tr)], confirm }))) return null;
  }
  busy({ tone: 'busy' as CxTone, text: tr(`Désinstallation ${deName(g.name)}…`, `Uninstalling ${g.name}…`) });
  const r = await askGameDeck('uninstall_game', [g.id], LONG_ASK);
  return r?.ok ? { tone: 'ok', text: tr(`${g.name} désinstallé par le Catalogue`, `${g.name} uninstalled by the Catalog`) }
    : { tone: 'error', text: r === null ? tr(`Le Catalogue n’a pas répondu à temps : ${g.name} est peut-être encore en cours de désinstallation.`, `The Catalog didn’t answer in time; ${g.name} may still be uninstalling.`)
      : gameDeckRefusal(r, g.name, tr) };
}

export function uninstallSteam(appid: number): boolean {
  try { (globalThis as any).SteamClient.Installs.OpenUninstallWizard([appid], false); return true; } catch { return false; }
}

/** One game of « Faire de la place »: on the page Stockage (OnPage), a line of the charter — its texts at
 * 16 px at least, the accent's fill on focus, the verb in Steam's legend, the state of its saves an icon in its colour and
 * words in the line's; Decky's button with its 12 px lines stays the quick access panel's. */
export function SpaceGame({ g, save, now, page, uninstall }: { g: any; save: any; now: number; page: boolean; uninstall: (g: any) => void }) {
  const [tone, line] = saveLine(save, tr);
  const verb = g.kind === 'steam' ? tr('Désinstaller avec Steam', 'Uninstall with Steam') : tr('Désinstaller par le Catalogue', 'Uninstall through the Catalog');
  const since = `${sinceLine(g.last_played, now, tr)}${g.kind === 'gamedeck' ? ` · ${tr('Catalogue', 'Catalog')}` : ''}`;
  if (page) return <CxRow onActivate={() => uninstall(g)} legend={{ ok: verb }}
    label={<span style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><span style={{ minWidth: 0 }}>{g.name}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums', flex: '0 0 auto' }}>{size(g.size)}</span></span>}
    description={<><span style={{ display: 'block' }}>{since}</span><CxStatus tone={tone} label={line} /></>} />;
  return <PanelSectionRow><ButtonItem layout="below" onClick={() => uninstall(g)}
    label={<span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{g.name}</span><span style={{ fontVariantNumeric: 'tabular-nums', color: cx.dim }}>{size(g.size)}</span></span>}
    description={<span>{since}<br /><span style={{ color: toneColor(tone) }}>{line}</span></span>}>{verb}</ButtonItem></PanelSectionRow>;
}

const MONTH_CHOICES = [1, 3, 6, 12];

export function SpaceBody({ set, change }: { set: any; change: Change }) {
  const page = useContext(OnPage);
  const months = MONTH_CHOICES.includes(set.space_months) ? set.space_months : 3;
  const [list, setList] = useState<any>(null);
  const [saves, setSaves] = useState<Record<string, any>>({});
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let over = false;
    setList(null);
    void (async () => {
      const rows = await gameDeckLibrary();
      if (over) return;
      const r = await spaceList(months, rows).catch(() => ({ ok: false, games: [] }));
      if (over) return;
      setList(r ?? { ok: false });
      const known: Record<string, any> = {};
      for (const g of r?.games || []) if (g.save) known[g.key] = g.save;
      setSaves(known);
      // the saves, one game after the other, while this stays open (Ludusavi takes a moment for each)
      for (const g of r?.games || []) {
        if (over) return;
        if (known[g.key]) continue;
        const a = await spaceSave(g.key, g.name).catch(() => null);
        if (!over && a?.ok) setSaves((cur) => ({ ...cur, [g.key]: a.save }));
      }
    })();
    return () => { over = true; };
  }, [months, round]);
  const now = Date.now() / 1000;
  const uninstall = (g: any) => {
    setSaid(null);
    if (g.kind === 'steam') {
      if (!uninstallSteam(g.appid)) setSaid({ tone: 'error', text: tr('Steam n’a pas ouvert sa désinstallation.', 'Steam didn’t open its uninstall dialog.') });
      return;
    }
    const [, line] = saveLine(saves[g.key], tr);
    void uninstallGameDeckGame({ id: g.id, name: g.name, size: g.size, catalog: g.catalog }, saves[g.key] ? line : null, setSaid).then((r) => {
      if (!r) return;
      setSaid(r);
      if (r.tone === 'ok') setRound((n) => n + 1);
    });
  };
  const games: any[] = list?.games || [];
  return <>
    <PanelSectionRow><DropdownItem label={tr('Pas lancés depuis', 'Not played for')} rgOptions={MONTH_CHOICES.map((m) => ({ data: m, label: tr(`${m} mois`, m === 1 ? '1 month' : `${m} months`) }))}
      selectedOption={months} onChange={(o) => change({ space_months: o.data })} /></PanelSectionRow>
    {said && <CxStatusRow tone={said.tone} label={said.text} />}
    {!list ? <CxBusy label={tr('Recherche des jeux oubliés…', 'Looking for forgotten games…')} />
      : !list.ok ? <CxError title={tr('Impossible de lire les jeux installés.', 'Could not read installed games.')}
          retry={() => setRound((n) => n + 1)} />
      : !games.length ? <CxDetail label={tr(`Aucun jeu installé qui n’a pas été lancé depuis ${months} mois.`, `No installed game has gone unplayed for ${months} month${months > 1 ? 's' : ''}.`)} />
        : <>
          <CxDetail label={tr(`${list.count} jeu${list.count > 1 ? 'x' : ''}, ${size(list.total)} en tout`, `${list.count} game${list.count > 1 ? 's' : ''}, ${size(list.total)} in all`)}>
            {list.ludusavi ? undefined : tr('L’outil des copies de parties n’est pas installé : l’état des copies est inconnu.', 'The save backup tool isn’t installed, so backup status is unknown.')}</CxDetail>
          {games.map((g) => <SpaceGame key={g.key} g={g} save={saves[g.key]} now={now} page={page} uninstall={uninstall} />)}
        </>}
  </>;
}

// ---- Connexion ------------------------------------------------------------------------------------------------------------

const ms = (v: any) => (typeof v === 'number' ? `${Math.round(v)} ms` : tr('pas de réponse', 'no answer'));

export function NetSection() {
  const [busy, setBusy] = useState(false);
  const [withDownload, setWithDownload] = useState(false);
  const [r, setR] = useState<any>(null);
  // never disabled while it tests: a disabled button loses the focus to the menu's tabs (seen on a BC-250); A waits instead
  const run = async () => { if (busy) return; setBusy(true); try { setR(await netTest(withDownload)); } catch (e) { setR({ ok: false, error: String(e) }); } setBusy(false); };
  const d = r?.download;
  return <PanelSection title={tr('Connexion', 'Connection')}>
    <PanelSectionRow><ToggleField label={tr('Mesurer aussi le débit', 'Measure the speed too')} description={tr('Télécharge au plus 10 Mo depuis le serveur de mises à jour de Steam, puis les jette.', 'Downloads up to 10 MB from Steam’s update server, then deletes it.')}
      checked={withDownload} onChange={setWithDownload} /></PanelSectionRow>
    <PanelSectionRow><ButtonItem layout="below" onClick={() => void run()}>{busy ? tr('Test en cours…', 'Testing…') : tr('Tester la connexion', 'Test the connection')}</ButtonItem></PanelSectionRow>
    {!busy && r && (r.ok === false ? <CxStatusRow tone="error" label={String(r.error || tr('Échec.', 'Failed.'))} /> : <>
      <CxStatusRow tone={r.store_ms != null ? 'ok' : 'error'} label={r.store_ms != null ? tr('Steam répond', 'Steam responds') : tr('Steam ne répond pas', 'Steam doesn’t respond')}
        description={cap(when(r.at))} />
      <PanelSectionRow><Field focusable={false} label={tr('Magasin Steam', 'Steam Store')}>{ms(r.store_ms)}</Field></PanelSectionRow>
      <PanelSectionRow><Field focusable={false} label={tr('Box ou routeur', 'Router')} description={r.gateway || tr('aucune passerelle', 'no gateway')}>{r.gateway ? ms(r.gateway_ms) : '—'}</Field></PanelSectionRow>
      <PanelSectionRow><Field focusable={false} label={tr('Résolution des noms', 'Name lookup')}>{ms(r.dns_ms)}</Field></PanelSectionRow>
      {d && <PanelSectionRow><Field focusable={false} label={tr('Débit descendant', 'Download speed')}
        description={d.ok ? tr(`${size(d.bytes)} en ${d.seconds} s`, `${size(d.bytes)} in ${d.seconds} s`) : undefined}>
        {d.ok ? `${d.mbps} Mbit/s` : tr('échec', 'failed')}</Field></PanelSectionRow>}
    </>)}
  </PanelSection>;
}

// ---- Haut-parleurs --------------------------------------------------------------------------------------------------------

const LAYOUTS: Record<string, [string, string]> = { stereo: ['Stéréo', 'Stereo'], '5.1': ['5.1', '5.1'], '7.1': ['7.1', '7.1'], mono: ['Mono', 'Mono'] };
export const layoutName = (l: string) => (LAYOUTS[l] ? tr(...LAYOUTS[l]) : tr(`${l} canaux`, `${l} channels`));

export function SpeakerSection({ set, change }: { set: any; change: Change }) {
  const [st, setSt] = useState<any>(null);
  const [said, setSaid] = useState('');
  const visible = useShown();
  useEffect(() => {
    if (!visible || !st?.running) return;
    let over = false, timer: any;
    const read = async () => { try { const r = await speakerStatus(); if (!over) setSt((x: any) => ({ ...x, ...r })); } catch { /* next */ } if (!over) timer = setTimeout(read, 400); };
    timer = setTimeout(read, 400);
    return () => { over = true; clearTimeout(timer); };
  }, [visible, st?.running]);
  const start = async () => {
    setSaid('');
    const r = await speakerStart().catch((e) => ({ ok: false, error: String(e) }));
    if (r?.ok === false) setSaid(String(r.error || ''));
    else setSt({ running: true, layout: r.layout, channels: r.channels, step: '' });
  };
  const stop = async () => { await speakerStop().catch(() => undefined); setSt((x: any) => ({ ...x, running: false, step: '' })); };
  return <PanelSection title={tr('Haut-parleurs', 'Speakers')}>
    {st?.running ? <>
      <CxBusy label={st.label || tr('Préparation…', 'Getting ready…')} description={st.layout ? `${tr('Sortie', 'Output')}${colon}${layoutName(st.layout)}` : undefined} />
      <PanelSectionRow><ButtonItem layout="below" onClick={() => void stop()}>{tr('Arrêter', 'Stop')}</ButtonItem></PanelSectionRow>
    </> : <PanelSectionRow><ButtonItem layout="below" onClick={() => void start()}
      description={tr('Un bruit court sur chaque enceinte, l’une après l’autre (avant gauche…), puis sur toutes ensemble. Jamais pendant un jeu.', 'A short sound on each speaker in turn (front left…), then on all of them together. Never during a game.')}>
      {tr('Tester les haut-parleurs', 'Test the speakers')}</ButtonItem></PanelSectionRow>}
    {!st?.running && st?.layout && !said && <CxStatusRow tone={st.error ? 'error' : 'ok'} label={st.error ? tr('Le test s’est arrêté.', 'The test was stopped.') : tr('Test terminé', 'Test finished')}
      description={st.error || `${layoutName(st.layout)}${colon}${(st.channels || []).map((c: any) => c.label).join(', ')}`} />}
    {said && <CxStatusRow tone="error" label={said} />}
    <PanelSectionRow><DropdownItem label={tr('Volume du test', 'Test volume')} rgOptions={[10, 20, 30, 50, 70, 100].map((v) => ({ data: v, label: cxFmt.percent(v) }))}
      selectedOption={set.speaker_volume} onChange={(o) => change({ speaker_volume: o.data })} /></PanelSectionRow>
  </PanelSection>;
}
