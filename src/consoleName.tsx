/* « Nom de la console »: the name the other devices of the network see (its hostname, `<nom>.local`), in « Paramètres ›
 * Système › À propos de la console ». « Renommer » opens a field (A brings Steam's keyboard), the name is checked as it is
 * typed (letters a to z, digits, hyphens inside, 63 characters at most), and the change is asked before it is made:
 * nothing restarts, the devices see the new name at once, Moonlight at Sunshine's next start. */
import { useEffect, useState } from 'react';
import { TextField } from '@decky/ui';
import { callable } from '@decky/api';
import { tr } from './i18n';
import { CxStatusRow } from './ui/dual';
import { CxButton, CxRow, confirmDestructive, cx, cxFont } from './ui/console';

const getName = callable<[], any>('console_name');
const setName = callable<[string, boolean], any>('set_console_name');

/** A name the network takes as it is typed (lowercase), or why not: '' when it is good. */
export function nameProblem(raw: string): string {
  const name = raw.trim().toLowerCase();
  if (!name) return tr('Le nom est vide.', 'The name is empty.');
  if (name.length > 63) return tr('63 caractères au plus.', '63 characters at most.');
  if (!/^[a-z0-9-]+$/.test(name)) return tr('Lettres de a à z, chiffres et tirets seulement (sans accent ni espace).', 'Letters a to z, digits and hyphens only (no accents or spaces).');
  if (name.startsWith('-') || name.endsWith('-')) return tr('Pas de tiret au début ni à la fin.', 'No hyphen at the start or the end.');
  return '';
}

export const renameQuestion = (name: string) => ({
  title: tr(`Nommer la console « ${name} » ?`, `Name the console “${name}”?`),
  loss: [tr(`Les appareils du réseau la verront sous ce nom (${name}.local). Rien ne redémarre.`, `Devices on the network will see it under this name (${name}.local). Nothing restarts.`),
    tr('Moonlight affichera le nouveau nom au prochain démarrage du partage d’écran.', 'Moonlight will show the new name the next time screen sharing starts.')],
  confirm: tr('Renommer', 'Rename'),
});

export function ConsoleNameRow() {
  const [name, setNow] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [said, setSaid] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => { let over = false; void getName().then((r) => { if (!over && r?.ok) setNow(String(r.name || '')); }).catch(() => undefined); return () => { over = true; }; }, []);
  const problem = nameProblem(draft);
  const save = async () => {
    const wanted = draft.trim().toLowerCase();
    if (problem || wanted === name) { setEditing(false); return; }
    if (!(await confirmDestructive(renameQuestion(wanted)).catch(() => false))) return;
    const r = await setName(wanted, true).catch(() => null);
    if (r?.ok) { setNow(String(r.name)); setEditing(false); setSaid({ tone: 'ok', text: tr(`La console s’appelle maintenant « ${r.name} ».`, `The console is now called “${r.name}”.`) }); }
    else setSaid({ tone: 'error', text: String(r?.error || tr('Échec.', 'Failed.')) });
  };
  return <>
    <CxRow label={tr('Nom de la console', 'Console name')} description={name === null ? '…' : `${name} · ${tr('nom vu par les autres appareils du réseau', 'the name other devices on the network see')}`} />
    {!editing && name !== null && <div style={{ padding: '0 0 8px' }}>
      <CxButton size="meta" legend={{ ok: tr('Renommer', 'Rename') }} onClick={() => { setDraft(name); setSaid(null); setEditing(true); }}>{tr('Renommer…', 'Rename…')}</CxButton>
    </div>}
    {editing && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 0 8px' }}>
      <TextField label="" value={draft} onChange={(e: any) => setDraft(String(e.target.value || ''))}
        // @ts-ignore — passed on to the input; A opens Steam's keyboard
        placeholder="bc250" />
      {draft && problem && <div style={{ color: cx.dim, fontSize: cxFont('meta') }}>{problem}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <CxButton size="meta" disabled={!!problem} legend={{ ok: tr('Enregistrer', 'Save') }} onClick={() => { void save(); }}>{tr('Enregistrer', 'Save')}</CxButton>
        <CxButton size="meta" legend={{ ok: tr('Annuler', 'Cancel') }} onClick={() => setEditing(false)}>{tr('Annuler', 'Cancel')}</CxButton>
      </div>
    </div>}
    {said && <CxStatusRow tone={said.tone} label={said.text} />}
  </>;
}
