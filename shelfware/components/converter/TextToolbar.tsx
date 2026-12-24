import { useState } from 'react';
import { List, ListOrdered, MoveVertical, Strikethrough } from 'lucide-react';
import type { TextEdit, TextState } from '@/lib/converter/textLook';
import type { Box } from '@/lib/converter/zoom';
import { AlignTools, BarButton, BarLine, BarMenu, BarNumber, FloatingBar, TextTools } from './FloatingBar';
import { ICON, ITEM } from './RightClickMenu';

const SPACINGS = [0.9, 1, 1.15, 1.5, 2];
const formatSpacing = (lineSpacing: number) => (Number.isInteger(lineSpacing) ? lineSpacing.toFixed(1) : String(lineSpacing));

/** What PowerPoint shows for it, in its window for paragraphs. */
function inPowerPoint({ lineSpacing, lineSpacingPt }: TextState): string {
  if (lineSpacing === undefined) return 'Different spacings';
  return `${lineSpacingPt ? `${lineSpacingPt} pt` : 'Single'} in PowerPoint`;
}

interface TextToolbarProps {
  look: TextState;
  deckColors: string[];
  getBox: () => Box | null;
  getArea: () => HTMLElement | null;
  /** All changes with the same `step` are one step for Undo. */
  onEdit: (edit: TextEdit, step?: string) => void;
}

/** The tools for a text box, for the words that are selected in it, or for all text in several objects. */
export function TextToolbar({ look, deckColors, getBox, getArea, onEdit }: TextToolbarProps) {
  const [menu, setMenu] = useState<'font' | 'color' | 'valign' | 'spacing' | null>(null);
  return (
    <FloatingBar label="Text tools" gap={12} getBox={getBox} getArea={getArea}>
      <TextTools
        look={look}
        deckColors={deckColors}
        menu={menu === 'font' || menu === 'color' ? menu : null}
        onMenu={setMenu}
        setText={(wanted, step) => onEdit({ look: wanted }, step)}
        stepFontSize={(sizeBy) => onEdit({ sizeBy })}
      >
        <BarButton label="Strikethrough" Icon={Strikethrough} onClick={() => onEdit({ look: { strike: !look.strike } })} isOn={look.strike} />
      </TextTools>
      <BarLine />
      <AlignTools align={look.align} valign={look.valign} setAlign={(align) => onEdit(align)} menu={menu === 'valign' ? menu : null} onMenu={setMenu} />
      <BarMenu
        label="Line spacing"
        side="right"
        isOpen={menu === 'spacing'}
        onToggle={() => setMenu(menu === 'spacing' ? null : 'spacing')}
        face={
          <>
            <MoveVertical className={ICON} />
            <span className="min-w-6 text-left tabular-nums">{look.lineSpacing === undefined ? '–' : formatSpacing(look.lineSpacing)}</span>
          </>
        }
      >
        <div className="mb-1 flex items-center gap-2 border-b border-slate-100 px-1 pb-1.5">
          <BarNumber
            isFirst
            label="Line spacing"
            title="Line spacing: type a number and press Enter. 1 is single spacing"
            className="w-12"
            value={look.lineSpacing}
            format={formatSpacing}
            onChange={(lineSpacing) => onEdit({ lineSpacing })}
            onDone={() => setMenu(null)}
          />
          <span className="whitespace-nowrap text-[11px] text-slate-500">{inPowerPoint(look)}</span>
        </div>
        {SPACINGS.map((lineSpacing) => (
          <button
            key={lineSpacing}
            type="button"
            role="menuitem"
            aria-current={look.lineSpacing === lineSpacing || undefined}
            className={`${ITEM} tabular-nums aria-[current]:text-blue-700`}
            onClick={() => {
              setMenu(null);
              onEdit({ lineSpacing });
            }}
          >
            {formatSpacing(lineSpacing)}
          </button>
        ))}
      </BarMenu>
      <BarLine />
      <BarButton label="Bullets" Icon={List} onClick={() => onEdit({ bullets: look.bullets === 'sign' ? null : 'sign' })} isOn={look.bullets === 'sign'} />
      <BarButton label="Numbers" Icon={ListOrdered} onClick={() => onEdit({ bullets: look.bullets === 'number' ? null : 'number' })} isOn={look.bullets === 'number'} />
    </FloatingBar>
  );
}
