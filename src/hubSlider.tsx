/* CxSliderRow — a slider of the hub « Paramètres »: the kit's own slider (CxSlider, ui/console.tsx), the one every
 * application of the console draws, with or without a theme — never Steam's blue-grey SliderField, whose ◀ went to the
 * rail (the focus was on its field, not on its knob). The whole line is one stop: ◀ ▶ move the value by one step and keep
 * the focus on the line, ▲ ▼ leave it as on any other; held, Steam repeats the direction and the value runs.
 * ConsoleDeck adds Steam's own tick of a slider at each step (the kit's slider is silent), and a locked line. */
import { useRef, type ReactNode } from 'react';
import { CxSlider } from './ui/console';
import { cxSliderStep } from './ui/charter';
import { steamSoundNumbers, uiAudio } from './ui/steamInternals';

/** The value one step to the left (-1) or right (+1), on the grid of `step` from `min`, inside [min, max]. A value off the
 * grid (Steam's volume at 37 %) goes to the next mark in that direction (35 or 40), never past it. The kit's rule. */
export const sliderStep = (value: number, dir: -1 | 1, min: number, max: number, step: number): number => cxSliderStep(value, dir, min, max, step);

/** Steam's own tick of a slider, when its table of sounds has one (no sound otherwise). */
function tick(dir: -1 | 1) {
  try {
    const n = steamSoundNumbers()?.[dir > 0 ? 'SliderUp' : 'SliderDown'];
    const play = uiAudio()?.m_AudioPlaybackManager;
    if (typeof n === 'number' && typeof play?.PlayNavSound === 'function') play.PlayNavSound(n);
  } catch { /* silent */ }
}

export function CxSliderRow({ label, description, value, min = 0, max = 100, step = 5, format, onChange, disabled }: { label: ReactNode; description?: ReactNode;
  value: number; min?: number; max?: number; step?: number; format: (v: number) => string; onChange: (v: number) => void; disabled?: boolean }) {
  // the kit's slider asks each step from the last one asked (a held direction runs ahead of React's next drawing): the
  // tick's way is read against that one too
  const last = useRef(value), seen = useRef(value);
  if (value !== seen.current) { seen.current = value; last.current = value; }
  const moved = (next: number) => {
    if (disabled) return;
    tick(next > last.current ? 1 : -1);
    last.current = next;
    onChange(next);
  };
  const line = <CxSlider label={label} description={description} value={value} min={min} max={max} step={step} format={format} onChange={moved}
    props={disabled ? { 'aria-disabled': 'true' } : undefined} />;
  return disabled ? <div data-cx-locked="" style={{ opacity: 0.55 }}>{line}</div> : line;
}
