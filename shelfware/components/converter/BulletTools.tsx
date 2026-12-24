import { useEffect, useRef, useState } from 'react';
import { ChevronDown, List, ListOrdered } from 'lucide-react';
import { signFont, signOfType, type BulletKind } from '@/lib/converter/paragraphs';
import type { TextEdit, TextState } from '@/lib/converter/textLook';
import type { BulletType } from '@/lib/converter/types';
import { BarButton, BarMenu, type OpenMenu } from './FloatingBar';
import { ITEM } from './RightClickMenu';

/** The bullet and number buttons, each with an arrow beside it to choose the type. */

const SIGNS: Array<{ type: BulletType; label: string }> = [
  { type: { sign: '•' }, label: 'Dot' },
  { type: { sign: '◦' }, label: 'Circle' },
  { type: { sign: '▪' }, label: 'Square' },
  { type: { sign: '–' }, label: 'Dash' },
  { type: { sign: '✓' }, label: 'Check mark' },
  { type: { sign: '→' }, label: 'Arrow' },
  { type: { sign: '▸' }, label: 'Triangle' },
];
const NUMBERS: Array<{ type: BulletType; label: string }> = [
  { type: { numbers: '1' }, label: '1. 2. 3.' },
  { type: { numbers: 'a' }, label: 'a. b. c.' },
  { type: { numbers: 'A' }, label: 'A. B. C.' },
  { type: { numbers: 'i' }, label: 'i. ii. iii.' },
  { type: { numbers: 'I' }, label: 'I. II. III.' },
];
export const KINDS = [
  { kind: 'sign', name: 'Bullets', Icon: List },
  { kind: 'number', name: 'Numbers', Icon: ListOrdered },
] as const;

interface BulletEditProps {
  look: TextState;
  onEdit: (edit: TextEdit) => void;
}

const toggle = (look: TextState, kind: BulletKind): TextEdit => ({ bullets: look.bullets === kind ? null : kind });

function TypeList({ kind, look, onEdit, onDone }: BulletEditProps & { kind: BulletKind; onDone: () => void }) {
  const itemProps = ({ type, label }: { type: BulletType; label: string }) => ({
    type: 'button' as const,
    role: 'menuitem',
    'aria-current': look.bulletType === signOfType(type) || undefined,
    title: label,
    onClick: () => {
      onDone();
      onEdit({ bulletType: type });
    },
  });
  if (kind === 'number') {
    return NUMBERS.map((each) => (
      <button key={each.label} {...itemProps(each)} className={`${ITEM} tabular-nums aria-[current]:text-blue-700`}>
        {each.label}
      </button>
    ));
  }
  return (
    <div className="grid w-max grid-cols-7 gap-0.5">
      {SIGNS.map((each) => (
        <button
          key={each.label}
          {...itemProps(each)}
          aria-label={each.label}
          className="flex h-7 w-7 items-center justify-center rounded-md text-base leading-none text-slate-700 hover:bg-slate-100 aria-[current]:bg-blue-100 aria-[current]:text-blue-700"
          style={{ fontFamily: `'${signFont(signOfType(each.type))}', 'Segoe UI Symbol', sans-serif` }}
        >
          {signOfType(each.type)}
        </button>
      ))}
    </div>
  );
}

const ARROW = <ChevronDown className="h-3 w-3 shrink-0" />;

/** For the toolbar above the text. */
export function BulletTools({ look, onEdit, menu, onMenu }: BulletEditProps & OpenMenu<BulletKind>) {
  return KINDS.map(({ kind, name, Icon }) => (
    <div key={kind} className="flex items-center">
      <BarButton label={name} Icon={Icon} onClick={() => onEdit(toggle(look, kind))} isOn={look.bullets === kind} />
      <BarMenu label={kind === 'sign' ? 'Bullet types' : 'Number types'} side="right" isSlim isOpen={menu === kind} onToggle={() => onMenu(menu === kind ? null : kind)} face={ARROW}>
        <TypeList kind={kind} look={look} onEdit={onEdit} onDone={() => onMenu(null)} />
      </BarMenu>
    </div>
  ));
}

/** For the side panel. */
export function BulletPanel({ look, onEdit }: BulletEditProps) {
  const [menu, setMenu] = useState<BulletKind | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu]);
  return (
    <div ref={ref} className="flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 bg-slate-50">
      {KINDS.map(({ kind, name, Icon }) => (
        <div key={kind} className="flex items-center">
          <button
            type="button"
            aria-label={`Toggle ${name.toLowerCase()}`}
            aria-pressed={look.bullets === kind}
            onClick={() => onEdit(toggle(look, kind))}
            className={`rounded-md p-1.5 transition-colors ${look.bullets === kind ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
          <BarMenu label={kind === 'sign' ? 'Choose bullet type' : 'Choose number type'} isSlim isOpen={menu === kind} onToggle={() => setMenu(menu === kind ? null : kind)} face={ARROW}>
            <TypeList kind={kind} look={look} onEdit={onEdit} onDone={() => setMenu(null)} />
          </BarMenu>
        </div>
      ))}
    </div>
  );
}
