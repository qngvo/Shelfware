import type { CSSProperties } from 'react';
import { previewFontStack } from '@/lib/converter/fonts';
import { paragraphsOf } from '@/lib/converter/paragraphs';
import type { TextElement, TextRun } from '@/lib/converter/types';

/** Fonts that have the signs. PowerPoint gets the same names. */
const SIGN_FONTS = "Arial, 'Segoe UI Symbol', sans-serif";

interface SlideParagraphsProps {
  el: TextElement;
  ptToPx: (pt: number) => number;
  /** An empty bullet shows its sign only while the user types, as in PowerPoint. */
  isTyping: boolean;
}

/**
 * The text of a box. The sign of a bullet is no text: the styles draw it from `data-sign`, so the cursor cannot get into it.
 * `editText.ts` reads `data-paragraph`, `data-run` and `data-end` back.
 */
export function SlideParagraphs({ el, ptToPx, isTyping }: SlideParagraphsProps) {
  return paragraphsOf(el).map(({ look, runs, sign, from, to }, i) => {
    const isEmpty = from === to;
    const first = runs.find(({ run }) => !run.breakLine)?.run ?? { text: '' };
    const { bullet, leftPt = 0 } = look;
    const signStyle = bullet && {
      '--sign-room': `${ptToPx(bullet.hangPt)}px`,
      '--sign-color': `#${bullet.color ?? first.color ?? el.color}`,
      '--sign-size': `${ptToPx(first.fontSizePt ?? el.fontSizePt)}px`,
      '--sign-font': 'sign' in bullet ? SIGN_FONTS : previewFontStack(first.fontFace ?? el.fontFace),
      '--sign-weight': (first.bold ?? el.bold) ? 700 : 400,
    };
    return (
      <div
        key={i}
        data-paragraph={i}
        data-sign={sign && (isTyping || !isEmpty) ? sign : undefined}
        data-empty={isEmpty || undefined}
        style={{
          paddingLeft: leftPt ? `${ptToPx(leftPt)}px` : undefined,
          marginTop: i > 0 && look.spaceBeforePt ? `${ptToPx(look.spaceBeforePt)}px` : undefined,
          lineHeight: look.lineSpacingPt ? `${ptToPx(look.lineSpacingPt)}px` : undefined,
          ...(signStyle as CSSProperties),
        }}
      >
        {runs.map(({ run, index }) =>
          run.breakLine ? (
            <br key={index} />
          ) : (
            <span key={index} data-run={index} style={styleOfRun(run, el, ptToPx)}>
              {run.text}
            </span>
          )
        )}
        {(isEmpty || runs.at(-1)?.run.breakLine) && <br data-end="" />}
      </div>
    );
  });
}

function styleOfRun(run: TextRun, el: TextElement, ptToPx: (pt: number) => number): CSSProperties {
  return {
    fontWeight: (run.bold ?? el.bold) ? 700 : 400,
    fontStyle: (run.italic ?? el.italic) ? 'italic' : 'normal',
    textDecoration: [run.underline ? 'underline' : '', run.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
    color: run.color ? `#${run.color}` : `#${el.color}`,
    fontSize: run.fontSizePt ? `${ptToPx(run.fontSizePt)}px` : undefined,
    fontFamily: previewFontStack(run.fontFace || el.fontFace),
    letterSpacing: run.letterSpacingPt ? `${ptToPx(run.letterSpacingPt)}px` : undefined,
  };
}
