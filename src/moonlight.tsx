/* « Diffusion vers Moonlight »: play the console from another screen.
 * Sunshine starts with the console and keeps running during the rest. The switch shows
 * Sunshine's REAL state, read from systemd by the backend (py_modules/consoledeck/sunshine.py): on = its user service
 * enabled and started, off = disabled and stopped (not back at the next start). Its state in a line; how to pair a screen,
 * in a sentence: Moonlight shows a PIN that is typed on Sunshine's own page, from a device of the house.
 * pairing from the sofa — that page's address on the local network, read by the backend when the
 * panel asks, drawn large with its QR code on screen only (never kept, never in a published capture); the encoding said
 * (software, libx264: a session takes processor time); a session open said, the rest holding while it lasts. */
import { useEffect, useState } from 'react';
import { callable } from '@decky/api';
import { CxMore, CxStatusRow, Field, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { cx } from './ui/console';
import { Qr } from './remote';
import { useShown } from './shown';
import { tr } from './i18n';
import type { CxTone } from './ui/console';

const sunshineStatus = callable<[], any>('sunshine_status');

/** What the line of state says, from the backend's answer (null while it is read). */
export function moonlightLine(st: any, words: (fr: string, en: string) => string = tr): { tone: CxTone; label: string; description?: string } | null {
  if (!st) return null;
  if (st.installed === false) return { tone: 'warn', label: words('Sunshine n’est pas installé sur la console.', 'Sunshine is not installed on the console.') };
  if (!st.enabled) return { tone: 'info', label: words('Diffusion coupée', 'Streaming off'),
    description: words('Sunshine ne démarre plus avec la console.', 'Sunshine no longer starts with the console.') };
  if (st.failed) return { tone: 'error', label: words('Sunshine n’a pas pu démarrer.', 'Sunshine could not start.'),
    description: words('Couper puis rallumer la diffusion ; le journal de Sunshine dit pourquoi.', 'Turn streaming off and on again; Sunshine’s log says why.') };
  if (st.starting) return { tone: 'busy', label: words('Démarrage de Sunshine…', 'Starting Sunshine…') };
  // said in plain words — the name of the encoder (libx264) only in the backend's answer
  const encoding = words('L’image est compressée par le processeur (la console n’a pas de puce pour le faire) : une séance l’occupe et le jeu peut ralentir.',
    'The picture is compressed by the processor (the console has no chip for it): a session keeps it busy and the game may slow down.');
  if (st.running && st.streaming) return { tone: 'ok', label: words('Un écran joue sur la console', 'A screen is streaming the console'),
    description: words(`Le repos et l’arrêt automatique attendent la fin de la séance. ${encoding}`, `Rest and automatic power-off wait until the session ends. ${encoding}`) };
  // « Prête » only once Sunshine found an encoder in its current run (its log, read by the
  // backend). Started before the screen was lit (a cold start), it has none: ConsoleDeck starts it again once the screen is on.
  if (st.running && st.encoder) return { tone: 'ok', label: words('Prête : Moonlight trouve la console sur le réseau local', 'Ready: Moonlight can find the console on the local network'),
    description: encoding };
  if (st.running && st.probed && !st.lit) return { tone: 'warn', label: words('En attente de l’écran', 'Waiting for the screen'),
    description: words('Sunshine a démarré écran éteint : il n’a pas d’image à diffuser. Il repart de lui-même dès que l’écran s’allume.',
      'Sunshine started with the screen off: it has no picture to stream. It starts again by itself as soon as the screen is on.') };
  if (st.running && st.probed && st.retrying !== false) return { tone: 'busy', label: words('Sunshine repart avec l’écran allumé…', 'Restarting Sunshine now that the screen is on…') };
  if (st.running && st.probed) return { tone: 'error', label: words('Sunshine ne trouve pas d’encodeur', 'Sunshine finds no encoder'),
    description: words('Couper puis rallumer la diffusion ; le journal de Sunshine dit pourquoi.', 'Turn streaming off and on again; Sunshine’s log says why.') };
  if (st.running) return { tone: 'busy', label: words('Sunshine cherche l’écran…', 'Sunshine is looking for the screen…') };
  return { tone: 'warn', label: words('Sunshine est arrêté', 'Sunshine is stopped'),
    description: words('Il repartira au prochain démarrage de la console. Couper puis rallumer la diffusion le relance tout de suite.',
      'It will start again with the console. Turning streaming off and on again starts it now.') };
}

/** Whether the switch shows « on »: Sunshine's real state once read, the setting (which follows it) before. */
export const moonlightOn = (st: any, set: any): boolean => (st && st.installed !== false ? !!st.enabled : set?.sunshine_enabled !== false);

export function MoonlightSection({ set, change }: { set: any; change: (patch: any) => unknown }) {
  const visible = useShown();
  const [st, setSt] = useState<any>(null);
  const [asked, setAsked] = useState(0);     // a move of the switch: read again, whatever the backend did
  const on = moonlightOn(st, set);
  useEffect(() => {
    if (!visible) return;
    let over = false, timer: any, rounds = 0;
    // read at once, then a few times while it starts (its service waits 5 s for the desktop before it runs)
    const read = async () => {
      try {
        const r = await sunshineStatus();
        if (over) return;
        setSt(r);
        // and while it has no encoder yet (a run being probed, or started again with the screen on)
        if (r?.enabled && (r?.starting || (!r?.running && !r?.failed) || (r?.running && !r?.encoder && (r?.lit || !r?.probed))) && rounds++ < 12) timer = setTimeout(read, 3000);
      } catch { if (!over) setSt((cur: any) => cur || { installed: true, enabled: set?.sunshine_enabled !== false }); }
    };
    void read();
    return () => { over = true; clearTimeout(timer); };
  }, [visible, asked, set?.sunshine_enabled]);
  const line = moonlightLine(st);
  return <PanelSection title={tr('Diffusion vers Moonlight', 'Streaming to Moonlight')}>
    <PanelSectionRow><ToggleField label={tr('Jouer depuis un autre écran', 'Play from another screen')}
      description={tr('Sunshine diffuse la console vers Moonlight (un PC, une tablette, une autre télé de la maison). Activée, la diffusion démarre avec la console.',
        'Sunshine streams the console to Moonlight (a PC, a tablet, another TV at home). When on, it starts with the console.')}
      checked={on} disabled={st?.installed === false && !on}
      onChange={(v) => { setSt((cur: any) => (cur ? { ...cur, enabled: v, starting: v, running: false, failed: false } : cur));
        void Promise.resolve(change({ sunshine_enabled: v })).catch(() => undefined).finally(() => setAsked((n) => n + 1)); }} /></PanelSectionRow>
    {line && <CxStatusRow tone={line.tone} label={line.label} description={line.description} />}
    {/* no address of the local network on the screen until it is asked for (the hub's rule:
        no address shown) — « Appairer un écran » unfolds Sunshine's page and its QR code */}
    {on && st?.running && typeof st.page === 'string' && <CxMore title={tr('Appairer un écran', 'Pair a screen')}><PairRow page={st.page} /></CxMore>}
  </PanelSection>;
}

/** Where to type Moonlight's PIN, readable from the sofa: Sunshine's page on the local network, its QR code for a phone. */
export function PairRow({ page }: { page: string }) {
  return <PanelSectionRow><Field focusable={false} childrenLayout="below" label={tr('Appairer un écran', 'Pair a screen')}
    description={tr('Moonlight affiche un code PIN : le saisir sur cette page, depuis un téléphone (scanner le code) ou un PC de la maison.',
      'Moonlight shows a PIN: type it on this page from a phone (scan the code) or a computer at home.')}>
    <div data-cx-sunshine-page="" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '8px 0' }}>
      <Qr text={page} px={168} />
      <span style={{ fontFamily: 'monospace', fontSize: '1.3em', fontWeight: 700, color: cx.text, overflowWrap: 'anywhere', textAlign: 'center' }}>{page}</span>
    </div>
  </Field></PanelSectionRow>;
}
