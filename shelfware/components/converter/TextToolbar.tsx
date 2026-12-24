import { useState } from 'react';
import { MoveVertical, Strikethrough } from 'lucide-react';
import type { TextEdit, TextState } from '@/lib/converter/textLook';
import type { Box } from '@/lib/converter/zoom';
import { AlignTools, BarButton, BarLine, BarMenu, FloatingBar, TextTools } from './FloatingBar';
import { ICON, ITEM } from './RightClickMenu';

const SPACINGS = [0.9, 1, 1.15, 1.5, 2];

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
        face={<MoveVertical className={ICON} />}
      >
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
            {lineSpacing.toFixed(lineSpacing === 1.15 ? 2 : 1)}
          </button>
        ))}
      </BarMenu>
    </FloatingBar>
  );
}
