// the milestones of a game's achievements, in a sentence (index.tsx adds the route to the game's achievements).
// Apart from index.tsx, whose only export must be the plugin: the tests draw these words in Node.
import { colon, tr } from './i18n';
import type { Milestone } from './achievements';
import type { Note } from './notices';
import { cxFmt } from './ui/console';

export const milestoneWords = (m: Milestone): Note => m.kind === 'complete'
  ? { kind: 'complete', title: tr(`${cxFmt.percent(100)} des succès`, 'Every achievement unlocked'),
    body: m.title ? tr(`${m.title}${colon}${m.total} succès sur ${m.total}.`, `${m.title}${colon}${m.total} of ${m.total} achievements.`) : tr(`Les ${m.total} succès de ce jeu sont obtenus.`, `All ${m.total} achievements of this game are unlocked.`) }
  : { kind: 'almost', title: tr('Plus que 2 succès', 'Only 2 achievements left'),
    body: m.title ? `${m.title} · ${m.unlocked}/${m.total}` : tr(`${m.unlocked} succès sur ${m.total}.`, `${m.unlocked} of ${m.total} achievements.`) };
