/* Plan B of the switch to Steam's new client: ConsoleDeck plays the console's sounds (consoleSoundsPatch.ts)
 * and puts BC250 Nova in Steam's windows (novaInject.ts) only when its own switches are on (« console_sounds_own »,
 * « nova_own », both off by default) AND the plugin that does it today no longer does: Audio Loader playing a pack, CSS
 * Loader with Nova on, are always left alone. Looked at when the settings change (applySettings), never in a loop. The
 * switches live under « Options avancées › Interface › Après la bascule de Steam ». */
import { useEffect, useState } from 'react';
import { callable } from '@decky/api';
import { getReactRoot } from '@decky/ui';
import { CxMore, CxStatusRow, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { tr } from './i18n';
import { activePack } from './consoleSounds';
import { audioLoaderPlays, patchSteamSounds, type SoundsHandle } from './consoleSoundsPatch';
import { injectNova, steamDocuments, type NovaHandle } from './novaInject';
import { CSS_LOADER, cssLoader, readNova } from './nova';
import { focusNavNodePrototype, mainWindow, uiAudio } from './ui/steamInternals';
import type { CxTone } from './ui/console';

const consoleSoundsPlan = callable<[boolean], any>('console_sounds_plan');
const novaPlan = callable<[], any>('nova_plan');

let sounds: SoundsHandle | null = null;
let nova: NovaHandle | null = null;
let state = { sounds: 'off', nova: 'off' } as { sounds: string; nova: string };

const loaded = (name: string) => { try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.(name); } catch { return false; } };

/** Whether CSS Loader puts Nova in place now (loaded, answering, Nova on). */
async function cssLoaderHasNova(): Promise<boolean> {
  if (!loaded(CSS_LOADER)) return false;
  try { const s = await readNova(cssLoader()); return s.kind === 'ready' && !!s.theme.enabled; } catch { return false; }
}

/** Applies the two switches; what each does now ('off', 'waiting': the other plugin does it, 'on', or why not). */
export async function syncPlanB(settings: any): Promise<{ sounds: string; nova: string }> {
  // sounds
  const wantSounds = settings?.console_sounds_own === true;
  if (!wantSounds) { sounds?.stop(); sounds = null; state.sounds = 'off'; }
  else if (audioLoaderPlays(activePack())) { sounds?.stop(); sounds = null; state.sounds = 'waiting'; }
  else if (!sounds) {
    try {
      const plan = await consoleSoundsPlan(true);
      const playback = uiAudio()?.m_AudioPlaybackManager;
      sounds = plan?.ok ? patchSteamSounds(playback, plan, () => !audioLoaderPlays(activePack())) : null;
      state.sounds = sounds ? (plan.link === 'taken' || plan.link === 'no-steamui' ? 'no-link' : 'on') : plan?.ok ? 'no-playback' : 'no-pack';
    } catch { state.sounds = 'no-pack'; }
  }
  // BC250 Nova
  const wantNova = settings?.nova_own === true;
  if (!wantNova) { nova?.stop(); nova = null; state.nova = 'off'; }
  else if (await cssLoaderHasNova()) { nova?.stop(); nova = null; state.nova = 'waiting'; }
  else if (!nova) {
    try {
      const plan = await novaPlan();
      if (plan?.ok) {
        const pm = (globalThis as any).g_PopupManager;
        nova = injectNova(plan.sheets, {
          documents: () => steamDocuments((() => { try { return getReactRoot(document.getElementById('root') as any); } catch { return null; } })(),
            (() => { try { return Array.from(pm?.m_mapPopups?.values?.() ?? []); } catch { return []; } })(), [document]),
          main: () => { try { const w = mainWindow(); return (w?.BrowserWindow || w?.m_BrowserWindow)?.document ?? null; } catch { return null; } },
          navPatch: !!plan.nav_patch,
          navProto: () => focusNavNodePrototype(),
          onPopup: (cb) => { try { pm?.AddPopupCreatedCallback?.(() => cb()); } catch { /* the next sync */ } },
        });
        state.nova = nova.windows().length ? 'on' : 'no-window';
      } else state.nova = 'no-theme';
    } catch { state.nova = 'no-theme'; }
  } else nova.refresh();
  return { ...state };
}

export function stopPlanB() { sounds?.stop(); sounds = null; nova?.stop(); nova = null; state = { sounds: 'off', nova: 'off' }; }

const WORDS: Record<string, [CxTone, string, string]> = {
  off: ['info', 'Coupé', 'Off'],
  waiting: ['info', 'En attente : l’autre plugin s’en charge encore', 'Waiting: the other plugin still does it'],
  on: ['ok', 'Actif', 'On'],
  'no-link': ['warn', 'Actif, mais le dossier des sons de Steam est déjà pris', 'On, but Steam’s sounds folder is taken'],
  'no-playback': ['warn', 'Le lecteur de sons de Steam est introuvable', 'Steam’s sound playback cannot be found'],
  'no-pack': ['warn', 'Le pack de sons de la console n’est pas installé (page Son)', 'The console’s sound pack is not installed (Sound page)'],
  'no-theme': ['warn', 'Le thème BC250 Nova n’est pas installé', 'The BC250 Nova theme is not installed'],
  'no-window': ['warn', 'Aucune fenêtre de Steam trouvée', 'No Steam window found'],
};
const said = (k: string) => { const w = WORDS[k] || WORDS.off; return { tone: w[0], label: tr(w[1], w[2]) }; };

export function PlanBSection({ set, change }: { set: any; change: (patch: any) => void }) {
  const [now, setNow] = useState(state);
  useEffect(() => { setNow({ ...state }); }, [set?.console_sounds_own, set?.nova_own]);
  return <CxMore title={tr('Après la bascule de Steam', 'After Steam’s switch')}>
    <PanelSection>
      <PanelSectionRow><ToggleField label={tr('Sons de la console joués par ConsoleDeck', 'Console sounds played by ConsoleDeck')}
        description={tr('Seulement si le chargeur de sons ne les joue plus avec le nouveau Steam. Coupé tant qu’il joue un pack.',
          'Only if the sound loader no longer plays them with the new Steam. Off while it plays a pack.')}
        checked={set?.console_sounds_own === true} onChange={(v) => change({ console_sounds_own: v })} /></PanelSectionRow>
      {set?.console_sounds_own === true && <CxStatusRow {...said(now.sounds)} />}
      <PanelSectionRow><ToggleField label={tr('Thème Nova posé par la console', 'Nova theme applied by the console')}
        description={tr('Seulement si le chargeur de thèmes ne l’applique plus avec le nouveau Steam. Coupé tant qu’il garde Nova actif.',
          'Only if the theme loader no longer applies it with the new Steam. Off while it keeps Nova on.')}
        checked={set?.nova_own === true} onChange={(v) => change({ nova_own: v })} /></PanelSectionRow>
      {set?.nova_own === true && <CxStatusRow {...said(now.nova)} />}
    </PanelSection>
  </CxMore>;
}

