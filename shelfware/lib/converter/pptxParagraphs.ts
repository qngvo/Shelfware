import type PptxGenJS from 'pptxgenjs';
import { paragraphsOf, type Paragraph } from './paragraphs.ts';
import type { Bullet, NumberStyle, TextElement, TextRun } from './types.ts';

/**
 * Paragraphs in the PowerPoint file. The library writes the words. It knows only one indent for all levels, no color for
 * a bullet and no space above, so the look of each paragraph is put into the finished file.
 */

const EMU_PER_PT = 12700;
const emu = (pt: number) => Math.round(pt * EMU_PER_PT);

const NUMBERS: Record<NumberStyle, string> = {
  '1': 'arabicPeriod', a: 'alphaLcPeriod', A: 'alphaUcPeriod', i: 'romanLcPeriod', I: 'romanUcPeriod',
};
/** Signs that Arial has. The slide uses the same two fonts. */
const IN_ARIAL = /^[•◦▪–—›»·]$/;

/** The words for the library. A new line in a paragraph is a soft break, and each paragraph ends with a hard one. */
export function textItems(el: TextElement, itemOf: (run: TextRun) => PptxGenJS.TextProps): PptxGenJS.TextProps[] {
  const paragraphs = paragraphsOf(el);
  return paragraphs.flatMap(({ runs }, i) => {
    const items: PptxGenJS.TextProps[] = [];
    let isAfterBreak = false;
    const add = (run: TextRun) => {
      const item = itemOf(run);
      items.push(isAfterBreak ? { ...item, options: { ...item.options, softBreakBefore: true } } : item);
      isAfterBreak = false;
    };
    for (const { run } of runs) {
      if (!run.breakLine) add(run);
      else {
        // The library writes a soft break only between two pieces
        if (isAfterBreak || items.length === 0) add({ text: '' });
        isAfterBreak = true;
      }
    }
    if (isAfterBreak || items.length === 0) add({ text: '' });
    if (i < paragraphs.length - 1) items.push(itemOf({ text: '', breakLine: true }));
    return items;
  });
}

const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function bulletXml(bullet: Bullet): string {
  const color = bullet.color ? `<a:buClr><a:srgbClr val="${bullet.color}"/></a:buClr>` : '';
  if ('numbers' in bullet) {
    const { numbers, startAt = 1 } = bullet;
    return `${color}<a:buAutoNum type="${NUMBERS[numbers]}"${startAt === 1 ? '' : ` startAt="${startAt}"`}/>`;
  }
  return `${color}<a:buFont typeface="${IN_ARIAL.test(bullet.sign) ? 'Arial' : 'Segoe UI Symbol'}"/><a:buChar char="${escaped(bullet.sign)}"/>`;
}

function lookXml(own: string, { look }: Paragraph): string {
  const align = own.match(/ algn="\w+"/)?.[0] ?? '';
  const { bullet, leftPt = 0, level, lineSpacingPt, spaceBeforePt } = look;
  const lineSpacing = lineSpacingPt
    ? `<a:lnSpc><a:spcPts val="${Math.round(lineSpacingPt * 100)}"/></a:lnSpc>`
    : (own.match(/<a:lnSpc>[\s\S]*?<\/a:lnSpc>/)?.[0] ?? '');
  // The order counts: PowerPoint does not read a file with another one
  return (
    `<a:pPr marL="${emu(leftPt)}" indent="${bullet ? -emu(bullet.hangPt) : 0}"${align}${level ? ` lvl="${level}"` : ''}>` +
    lineSpacing +
    (spaceBeforePt ? `<a:spcBef><a:spcPts val="${Math.round(spaceBeforePt * 100)}"/></a:spcBef>` : '') +
    (bullet ? bulletXml(bullet) : '<a:buNone/>') +
    '</a:pPr>'
  );
}

const LOOK = /<a:pPr[^>]*>[\s\S]*?<\/a:pPr>/g;

/** Puts the look of each paragraph into the finished shape of a text box. */
export function addParagraphLooks(shapeXml: string, el: TextElement): string {
  const paragraphs = paragraphsOf(el);
  let i = -1;
  return shapeXml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (whole, inside: string) => {
    const paragraph = paragraphs[++i];
    if (!paragraph) return whole;
    // The library writes the look again before each piece of text. PowerPoint must find only one
    return `<a:p>${lookXml(inside.match(LOOK)?.[0] ?? '', paragraph)}${inside.replace(LOOK, '')}</a:p>`;
  });
}

export const hasLooks = (el: TextElement) => Boolean(el.paragraph) || el.runs.some((run) => typeof run.paragraph === 'object');
