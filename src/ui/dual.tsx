/* Descriptions at 16 px and titles in sentence case on full-screen pages: the
 * sections of the quick access panel (rest, connections, updates…) are also drawn on full-screen pages of ConsoleDeck.
 * The same names as Decky's components and the charter's rows, drawn by where they are:
 *  - in the quick access menu: Decky's own components (Steam's sizes, as the charter wants there);
 *  - on a page (shown.ts' OnPage): the charter's CxSection and CxRow — a title in sentence case at --cx-fs-title, rows at
 *    --cx-fs-body with their description at 16 px at least, the control on the right, the accent's fill on a focused line.
 * ConsoleDeck's own file (not shared): MediaDeck and NovaHome draw their pages directly. */
import { useContext, useState, type CSSProperties, type ReactNode } from 'react';
import * as D from '@decky/ui';
import { Focusable } from '@decky/ui';
import { OnPage } from '../shown';
import { CHOICE_ROW, choiceNav, choiceRowNav } from '../choiceNav';
import { tr } from '../i18n';
import * as C from './console';
import { CxRow, CxSection, CxStatus, CxSwitchRow, cx, cxFont, cxLegend, cxShowRow, cxSpace, type CxTone } from './console';

const usePage = () => useContext(OnPage);

export function PanelSection({ title, children, spinner: _s, ...rest }: { title?: ReactNode; children?: ReactNode; spinner?: boolean } & Record<string, any>) {
  if (!usePage()) return <D.PanelSection title={title as any} {...rest}>{children}</D.PanelSection>;
  return <CxSection title={title}>{children}</CxSection>;
}

export function PanelSectionRow({ children }: { children?: ReactNode }) {
  if (!usePage()) return <D.PanelSectionRow>{children}</D.PanelSectionRow>;
  return <>{children}</>;
}

/** A switch: on a page, the whole line takes the focus and A flips it; its state is the kit's one switch on the right
 * (CxSwitch: on a focused line its rail and knob take the line's colours, never lost in its fill). */
export function ToggleField(p: { label?: ReactNode; description?: ReactNode; checked: boolean; onChange?: (v: boolean) => void; disabled?: boolean; autoFocus?: boolean } & Record<string, any>) {
  if (!usePage()) { const { autoFocus: _a, ...rest } = p; return <D.ToggleField {...(rest as any)} />; }
  return <CxSwitchRow label={p.label} description={p.description} autoFocus={p.autoFocus} disabled={p.disabled} on={!!p.checked} onChange={(v) => p.onChange?.(v)} />;
}

/** A button: on a page, a line that A runs (its words, what it does under them). */
/** A button; `legend` (on a page): its words in Steam's legend (« Écouter » rather than « Sélectionner »). */
export function ButtonItem(p: { children?: ReactNode; label?: ReactNode; description?: ReactNode; onClick?: (e?: any) => void; disabled?: boolean; layout?: string; autoFocus?: boolean; legend?: Parameters<typeof cxLegend>[0] } & Record<string, any>) {
  if (!usePage()) { const { autoFocus: _a, legend: _l, ...rest } = p; return <D.ButtonItem {...(rest as any)}>{p.children}</D.ButtonItem>; }
  return <CxRow label={p.children ?? p.label} description={p.description} autoFocus={p.autoFocus}
    onActivate={() => { if (!p.disabled) p.onClick?.(); }} legend={p.disabled ? { ok: '' } : p.legend} style={p.disabled ? { opacity: 0.55 } : undefined} />;
}

/** The one button of a page worth pressing (charter: one filled button at most), drawn as a button among the lines; in the
 * quick access menu, Decky's own. */
export function MainButton(p: { children?: ReactNode; onClick?: () => void; layout?: string }) {
  if (!usePage()) return <ButtonItem {...p} />;
  return <div style={{ padding: `${cxSpace('xs')} 0` }}><C.CxButton kind="main" onClick={p.onClick} onGamepadFocus={(e: any) => cxShowRow(e.currentTarget)}>{p.children}</C.CxButton></div>;
}

type Option = { data: any; label: ReactNode };
/** Up to CHOICE_BUTTONS values are buttons side by side on a page; more are the kit's list (charter § 5). */
export const CHOICE_BUTTONS = 4;
const wordsOf = (label: ReactNode) => (typeof label === 'string' || typeof label === 'number' ? String(label) : String((label as any)?.props?.children ?? ''));
/** A choice among several. In the quick access menu, Decky's own drop-down list (Steam's size there, as the charter allows).
 * On a page, never Steam's blue-grey Dropdown:
 *  - two to four values: the kit's buttons under the line (CxButton, the one in place `on`, never filled); the focus enters
 *    the row on the one in place (choiceNav.ts) and the row comes into view with its title;
 *  - more: the kit's list (CxSelect) — the line shows the value in place, A opens the list on it, B closes it unchanged. */
export function DropdownItem(p: { label?: ReactNode; description?: ReactNode; rgOptions: Option[]; selectedOption: any; onChange?: (o: Option) => void; disabled?: boolean } & Record<string, any>) {
  if (!usePage()) return <D.DropdownItem {...(p as any)} />;
  if (p.rgOptions.length > CHOICE_BUTTONS) {
    const options = p.rgOptions.map((o) => [o.data, wordsOf(o.label)] as const);
    // locked (a game running…): the line says the value in place and A opens nothing
    if (p.disabled) return <CxRow label={p.label} description={p.description} onActivate={() => undefined} legend={{ ok: '' }} style={{ opacity: 0.55 }}
      props={{ 'aria-disabled': 'true', 'data-cx-select-value': String(p.selectedOption ?? '') }}>
      <span style={{ fontSize: cxFont('body'), fontWeight: 700 }}>{options.find(([v]) => v === p.selectedOption)?.[1] ?? ''}</span></CxRow>;
    return <C.CxSelect label={p.label} description={p.description} value={p.selectedOption} options={options}
      onChange={(v) => { const o = p.rgOptions.find((x) => x.data === v); if (o) p.onChange?.(o); }} />;
  }
  return <div data-cx-row="" {...CHOICE_ROW} style={{ display: 'flex', flexDirection: 'column', gap: cxSpace('s'), padding: `${cxSpace('m')} ${cxSpace('l')}`, borderRadius: cx.radius, background: cx.surface }}>
    <span style={{ fontSize: cxFont('body'), fontWeight: 600, lineHeight: 1.3 }}>{p.label}</span>
    {p.description ? <span style={{ fontSize: cxFont('meta'), lineHeight: 1.4, opacity: 0.74, maxWidth: cx.measure }}>{p.description}</span> : null}
    <Focusable flow-children="row" {...choiceRowNav} style={{ display: 'flex', flexWrap: 'wrap', gap: cxSpace('s') }}>
      {p.rgOptions.map((o, i) => {
        const on = o.data === p.selectedOption;
        const nav = choiceNav(on, !!p.disabled, { choose: tr('Choisir', 'Choose'), chosen: tr('Choisi', 'Chosen') });
        return <C.CxButton key={i} size="meta" on={on} disabled={!!p.disabled} preferredFocus={nav.preferredFocus} legend={{ ok: nav.legendOk }}
          onGamepadFocus={(e: any) => cxShowRow(e.currentTarget)} onClick={() => { if (!on) p.onChange?.(o); }}>{o.label}</C.CxButton>;
      })}
    </Focusable>
  </div>;
}

/** A line of text with its value or a control: on a page, a row that does not take the focus (unless `focusable`). */
export function Field(p: { label?: ReactNode; description?: ReactNode; children?: ReactNode; focusable?: boolean } & Record<string, any>) {
  if (!usePage()) return <D.Field {...(p as any)}>{p.children}</D.Field>;
  return <CxRow label={p.label} description={p.description} onActivate={p.focusable ? () => undefined : undefined} legend={p.focusable ? { ok: '' } : undefined}>{p.children}</CxRow>;
}

// ---- the charter's rows of state, the same way ------------------------------------------------------------------------------

export function CxStatusRow(p: { tone: CxTone; label: ReactNode; description?: ReactNode; details?: ReactNode; children?: ReactNode }) {
  if (!usePage()) return <C.CxStatusRow {...p} />;
  return <>
    <CxRow label={<CxStatus tone={p.tone} label={p.label} />} description={p.description}>{p.children}</CxRow>
    {p.details ? <CxMore>{p.details}</CxMore> : null}
  </>;
}

export function CxBusy({ label, description }: { label: ReactNode; description?: ReactNode }) {
  return <CxStatusRow tone="busy" label={label} description={description} />;
}

export function CxError(p: { title: ReactNode; hint?: ReactNode; retry?: () => void; details?: ReactNode }) {
  if (!usePage()) return <C.CxError {...p} />;
  return <>
    <CxStatusRow tone="error" label={p.title} description={p.hint} />
    {p.retry ? <ButtonItem onClick={p.retry}>{tr('Réessayer', 'Try again')}</ButtonItem> : null}
    {p.details ? <CxMore>{p.details}</CxMore> : null}
  </>;
}

/** « Détails » folded: on a page, a line « Détails ▾ » that A opens. */
export function CxMore({ title, children }: { title?: string; children: ReactNode }) {
  const page = usePage();
  const [open, setOpen] = useState(false);
  if (!page) return <C.CxMore title={title}>{children}</C.CxMore>;
  const name = title || tr('Détails', 'Details');
  return <>
    <CxRow label={<span style={{ display: 'flex', justifyContent: 'space-between', gap: '1em' }}><span>{name}</span><span aria-hidden="true">{open ? '▴' : '▾'}</span></span>}
      onActivate={() => setOpen(!open)} legend={{ ok: open ? tr('Replier', 'Collapse') : tr('Déplier', 'Expand') }} style={{ background: 'transparent' } as CSSProperties} />
    {open ? <div data-cx-more-open="" style={{ display: 'flex', flexDirection: 'column', gap: cxSpace('s'), paddingLeft: cxSpace('l') }}>{children}</div> : null}
  </>;
}

export function CxDetail({ label, children }: { label: ReactNode; children?: ReactNode }) {
  if (!usePage()) return <C.CxDetail label={label}>{children}</C.CxDetail>;
  return <CxRow label={label} description={children} style={{ background: 'transparent' }} />;
}
