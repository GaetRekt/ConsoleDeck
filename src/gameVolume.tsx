/* « Volume de ce jeu » (adapted from Guided's gamevol under the MIT License — notice in
 * THIRD_PARTY_NOTICES.md): in the Quick Access panel while a game runs, a slider of that game's own sound, 0 to 150 %,
 * kept for that game (py_modules/consoledeck/gamevol.py). Steam's sounds, the interface's and MediaDeck's stay as they are.
 * When a game with a kept volume starts, the backend puts it back as soon as the game plays a sound. */
import { useEffect, useState } from 'react';
import { PanelSection, PanelSectionRow, SliderField } from '@decky/ui';
import { callable, useQuickAccessVisible } from '@decky/api';
import { tr } from './i18n';
import { onGameActivity, runningIds } from './game';
import { currentGame, gameName } from './gameMode';
import { CxStatusRow } from './ui/console';
import { PERCENT_SUFFIX } from './soundPage';

const volumeGet = callable<[number], any>('game_volume_get');
const volumeSet = callable<[number, number], any>('game_volume_set');
const volumeApply = callable<[number], any>('game_volume_apply');

/** The step the slider moves by, and its bounds: 0 to 150 %, 100 % being the game as it is. */
export const GAME_VOLUME = { min: 0, max: 150, step: 5 } as const;
export const snapVolume = (v: unknown) => {
  const n = Math.round(Number(v) / GAME_VOLUME.step) * GAME_VOLUME.step;
  return Number.isFinite(n) ? Math.max(GAME_VOLUME.min, Math.min(GAME_VOLUME.max, n)) : 100;
};

/** At load: each game that starts gets its kept volume back (asked once per start; the backend waits for its sound). */
export function startGameVolumes(settings: () => any): () => void {
  const asked = new Set<number>();
  return onGameActivity((running) => {
    if (!running) { asked.clear(); return; }
    const kept = settings()?.game_volumes || {};
    for (const id of runningIds() || []) {
      if (asked.has(id) || kept[String(id)] === undefined) continue;
      asked.add(id);
      void volumeApply(id).catch(() => undefined);
    }
  });
}

export function GameVolumeSection() {
  const visible = useQuickAccessVisible();
  const [st, setSt] = useState<{ appid: number; streams: number; volume: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let over = false;
    const appid = currentGame();
    if (!appid || !(runningIds() || []).includes(appid)) { setSt(null); return; }
    void volumeGet(appid).then((r: any) => {
      if (over || !r?.ok) return;
      setSt({ appid, streams: Number(r.streams) || 0, volume: snapVolume(r.volume ?? r.kept ?? 100) });
    }).catch(() => undefined);
    return () => { over = true; };
  }, [visible]);
  if (!st) return null;
  const name = gameName(st.appid);
  const change = (n: number) => {
    const v = snapVolume(n);
    setSt({ ...st, volume: v });
    void volumeSet(st.appid, v).then((r: any) => setFailed(!r?.ok)).catch(() => setFailed(true));
  };
  return <PanelSection title={tr('Volume de ce jeu', 'This game’s volume')}>
    {st.streams > 0
      ? <PanelSectionRow><SliderField label={name || tr('Ce jeu', 'This game')}
          description={tr('Le son du jeu seul : Steam, ses sons et les vidéos ne changent pas. Gardé pour ce jeu.', 'The game’s sound only: Steam, its sounds and the videos stay as they are. Kept for this game.')}
          value={st.volume} min={GAME_VOLUME.min} max={GAME_VOLUME.max} step={GAME_VOLUME.step} showValue valueSuffix={PERCENT_SUFFIX} notchTicksVisible={false}
          onChange={change} /></PanelSectionRow>
      : <CxStatusRow tone="info" label={tr('Le jeu ne joue pas encore de son.', 'The game plays no sound yet.')}
          description={tr('Le réglage apparaît dès que le jeu fait du bruit.', 'The setting shows as soon as the game plays a sound.')} />}
    {failed && <CxStatusRow tone="warn" label={tr('Le volume du jeu n’a pas pu être changé.', 'The game’s volume could not be changed.')} />}
  </PanelSection>;
}
