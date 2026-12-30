/* « Écrire sur la console »: a line typed on the phone put into the text field open on the console, one of Steam's or of a
 * plugin's. The field is the input that has the page's focus in one of Steam's windows; its content is replaced the way a
 * keyboard would (the element's own setter, then an « input » event that React hears), then Enter when the phone asks for it
 * (a search starts on it). Never a password: such a field, or
 * one whose name, label or dialog speaks of a password, a key or a code, is refused — the phone's page is not encrypted.
 * Never during a game (main.py refuses first). The text is written nowhere else, neither kept nor logged. No import: Node
 * runs this file in the tests. */
export const MAX_TEXT = 200;
const TYPES = ['text', 'search', 'url', ''];
const SECRET = /pass(?:word|phrase|code)|mots? de passe|\bmdp\b|\bpwd\b|\bpin\b|secret|\btoken\b|\bjeton|api[ _-]?key|cl[ée]s? (?:api|d.api|wi-?fi|wpa|wep|r[ée]seau|de s[ée]curit[ée])|security (?:key|code)|network key|steam ?guard|one-time-code|\botp\b|2fa|\bcc-/i;

export type Field = { el: any; name: string } | { error: 'no_field' | 'password' };

const words = (v: unknown, n = 300): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const attr = (el: any, k: string): string => { try { return words(el.getAttribute?.(k)); } catch { return ''; } };

function labels(el: any): string {
  const out: string[] = [];
  try { for (const l of Array.from((el.labels || []) as ArrayLike<any>)) out.push(words(l?.textContent)); } catch { /* none */ }
  try { for (const id of attr(el, 'aria-labelledby').split(' ').filter(Boolean)) out.push(words(el.ownerDocument?.getElementById?.(id)?.textContent)); } catch { /* none */ }
  return out.join(' ');
}

/** Whether a field may hold a secret: its kind, its own words, those of the dialog around it. */
export function secret(el: any): boolean {
  if (String(el?.type || '').toLowerCase() === 'password') return true;
  const own = ['autocomplete', 'name', 'id', 'aria-label', 'placeholder'].map((k) => attr(el, k)).join(' ');
  let around = '';
  try { around = words((el.closest?.('[role="dialog"], .ModalPosition, .DialogContent, form') || el.parentElement)?.textContent, 2000); } catch { /* none */ }
  return SECRET.test(`${own} ${labels(el)}`) || SECRET.test(around);
}

const shown = (el: any): boolean => { try { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; } catch { return false; } };

/** The text field open now among Steam's windows; its name as its page says it, for the phone. */
export function openField(documents: any[]): Field {
  const ordered = documents.filter(Boolean).slice().sort((a, b) => Number(!!b.hasFocus?.()) - Number(!!a.hasFocus?.()));
  for (const doc of ordered) {
    let el: any = null;
    try { el = doc.activeElement; } catch { continue; }
    const tag = String(el?.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') continue;
    if (el.isConnected === false || el.disabled || el.readOnly || !shown(el)) continue;
    if (secret(el)) return { error: 'password' };
    if (tag === 'INPUT' && !TYPES.includes(String(el.type || '').toLowerCase())) continue;
    return { el, name: (attr(el, 'aria-label') || attr(el, 'placeholder') || labels(el).trim()).slice(0, 60) };
  }
  return { error: 'no_field' };
}

const soon = (fn: () => void) => { setTimeout(fn, 80); };

/** Enter in the field, as a keyboard sends it: only while it is still the one open. */
function pressEnter(el: any): void {
  try {
    if (el.isConnected === false || el.ownerDocument.activeElement !== el) return;
    const Key = el.ownerDocument.defaultView.KeyboardEvent;
    for (const type of ['keydown', 'keyup']) el.dispatchEvent(new Key(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  } catch { /* the page went away */ }
}

/** Puts `text` into the open field, then Enter when asked, once its page has read the text; '' when the field holds it. */
export function writeText(documents: any[], text: unknown, enter = false, later: (fn: () => void) => void = soon): '' | 'no_field' | 'password' | 'not_kept' {
  const line = typeof text === 'string' ? text : '';
  // eslint-disable-next-line no-control-regex
  if (!line || line.length > MAX_TEXT || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(line)) return 'not_kept';
  const field = openField(documents);
  if ('error' in field) return field.error;
  const { el } = field;
  const limit = Number(el.maxLength);
  if (limit > 0 && line.length > limit) return 'not_kept';
  try {
    const view = el.ownerDocument.defaultView;
    const proto = (String(el.tagName).toUpperCase() === 'TEXTAREA' ? view.HTMLTextAreaElement : view.HTMLInputElement).prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, line);
    el.dispatchEvent(new view.Event('input', { bubbles: true }));
    if (el.value !== line) return 'not_kept';
    if (enter) later(() => pressEnter(el));
    return '';
  } catch { return 'not_kept'; }
}
