/* One voice on the saves. ConsoleDeck copies every game's saves at rest (savekeep.py)
 * and says so; GameDeck knows which of its games have saves nothing copies (its `saves_health`). Two plugins saying two
 * things about the same saves was one too many: when ConsoleDeck runs, it is the one that speaks — GameDeck hands it what
 * it found, through this door on Steam's window, and says nothing itself.
 *
 *   const voice = globalThis[Symbol.for('consoledeck.savesVoice')];
 *   if (voice?.version === 1 && voice.tell(await rpc('saves_health'))) return;   // ConsoleDeck said it (or had said it)
 *
 * The same problems are said once (their signature kept by Steam's window and this viewer's storage), again only when they
 * change; A on the notification opens Stockage. Node runs the wording in the tests. */
import { deName } from './space';

export const VOICE_SYMBOL = Symbol.for('consoledeck.savesVoice');
const SAID_KEY = 'consoledeck.savesVoice.said';
const AGAIN_MS = 30 * 24 * 60 * 60 * 1000;

type Words = (fr: string, en: string) => string;
export type SavesNote = { title: string; body: string; level: 'info' | 'action' };

/** « Celeste, Hades et 2 autres »: up to three titles, then how many more; '' without a title. */
export function gameNames(titles: unknown, count: number, tr: Words): string {
  const list = (Array.isArray(titles) ? titles : []).map((t) => String(t || '').trim().slice(0, 80)).filter(Boolean);
  if (!list.length) return '';
  const total = Math.max(count, list.length), shown = list.slice(0, total > 3 ? 2 : 3), more = total - shown.length;
  if (more > 0) return tr(`${shown.join(', ')} et ${more} autre${more > 1 ? 's' : ''}`, `${shown.join(', ')} and ${more} more`);
  return shown.length === 1 ? shown[0] : tr(`${shown.slice(0, -1).join(', ')} et ${shown[shown.length - 1]}`, `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`);
}

/** GameDeck's `saves_health` ({problems: [{key, count, titles}]}) in ConsoleDeck's words; null when nothing is wrong. */
export function savesHealthWords(r: any, tr: Words): SavesNote | null {
  const parts: string[] = [];
  let level: 'info' | 'action' = 'info';
  const games = (n: number) => tr(`${n} jeux du Catalogue`, `${n} Catalog games`);
  for (const p of Array.isArray(r?.problems) ? r.problems : []) {
    const n = Math.max(0, Math.floor(Number(p?.count) || 0)), one = String(p?.titles?.[0] || '').trim().slice(0, 80);
    if (p?.key === 'ludusavi-refused') { level = 'action'; parts.push(tr('L’outil des copies n’a pas pu recevoir les jeux du Catalogue : sa configuration n’a pas la forme attendue.', 'The backup tool couldn’t add the Catalog’s games: its configuration isn’t in the expected format.')); }
    else if (p?.key === 'not-covered' && n > 0) {
      // the games named (three at most), so that the player knows which ones
      level = 'action';
      const names = gameNames(p?.titles, n, tr);
      parts.push(names ? tr(`${names} : dossier des parties inconnu de l’outil des copies, rien n’est copié.`, `${names}: the backup tool doesn’t know the saves folder, so nothing is copied.`)
        : tr(`${games(n)} : dossier des parties inconnu de l’outil des copies, rien n’est copié.`, `${games(n)}: the backup tool doesn’t know their saves folder, so nothing is copied.`)); }
    else if (p?.key === 'no-copy' && n > 0) parts.push(n > 1 || !one ? tr(`${games(n)} ont des parties sans copie : la prochaine copie au repos les prend.`, `${games(n)} have saves without a copy: the next copy at rest will include them.`)
      : tr(`Les parties ${deName(one)} n’ont pas de copie : la prochaine copie au repos les prend.`, `${one}’s saves have no copy: the next copy at rest will include them.`));
    else if (p?.key === 'ludusavi-missing' && n > 0) parts.push(tr('L’outil des copies de parties n’est pas installé : les parties ne sont pas copiées.', 'The tool that copies the saves is not installed: the saves are not copied.'));
  }
  return parts.length ? { title: tr('Sauvegardes des parties', 'Game saves'), body: parts.join(' '), level } : null;
}

/** What the problems are, as a key: the same problems are not said twice. */
export const signature = (r: any) => (Array.isArray(r?.problems) ? r.problems : []).map((p: any) => `${p?.key}:${Math.floor(Number(p?.count) || 0)}`).sort().join('|');

/** `quiet`: true while another plugin's trial runs (trial.ts) — its report is taken and nothing is said nor remembered;
 * `healed`: called when a report says nothing is wrong any more, so that the line said before leaves the history. */
type Deps = { say: (n: SavesNote, again?: boolean) => void; tr: Words; scope?: any; storage?: () => Storage | null; now?: () => number; quiet?: () => boolean; healed?: () => void };

/** Opens the door; returns the function that closes it (ConsoleDeck unloading: GameDeck speaks again). */
export function openSavesVoice(d: Deps): () => void {
  const scope = d.scope || globalThis, now = d.now || (() => Date.now());
  const read = (): Record<string, number> => { try { return JSON.parse(d.storage?.()?.getItem(SAID_KEY) || '{}') || {}; } catch { return {}; } };
  const write = (v: Record<string, number>) => { try { d.storage?.()?.setItem(SAID_KEY, JSON.stringify(v)); } catch { /* said again later */ } };
  const voice = {
    version: 1 as const,
    owner: 'ConsoleDeck',
    /** True when ConsoleDeck took the report (said now, or said already): the sender says nothing. */
    tell(r: any): boolean {
      try {
        if (d.quiet?.()) return true;
        const note = savesHealthWords(r, d.tr);
        if (!note) {
          if (Object.keys(read()).length) write({});
          d.healed?.();
          return true;
        }
        const sig = signature(r), said = read();
        if (said[sig] && now() - said[sig] < AGAIN_MS) { d.say(note, true); return true; }
        d.say(note);
        write({ [sig]: now() });
        return true;
      } catch { return false; }
    },
  };
  try { scope[VOICE_SYMBOL] = voice; } catch { return () => undefined; }
  return () => { try { if (scope[VOICE_SYMBOL] === voice) delete scope[VOICE_SYMBOL]; } catch { /* gone with Steam */ } };
}
