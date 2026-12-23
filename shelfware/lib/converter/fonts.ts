/**
 * The fonts a user can pick. Each one comes with Office, or Office downloads it when a file uses it.
 * Lato, Montserrat, Open Sans, Poppins and Roboto are loaded in `app/layout.tsx` to show them on screen.
 */
export const FONT_GROUPS = [
  {
    label: 'Sans serif',
    generic: 'sans-serif',
    fonts: [
      'Arial',
      'Arial Narrow',
      'Calibri',
      'Century Gothic',
      'Franklin Gothic Book',
      'Gill Sans MT',
      'Lato',
      'Montserrat',
      'Open Sans',
      'Poppins',
      'Roboto',
      'Segoe UI',
      'Tahoma',
      'Trebuchet MS',
      'Verdana',
    ],
  },
  {
    label: 'Serif',
    generic: 'serif',
    fonts: ['Book Antiqua', 'Cambria', 'Garamond', 'Georgia', 'Palatino Linotype', 'Times New Roman'],
  },
  { label: 'Fixed width', generic: 'monospace', fonts: ['Consolas', 'Courier New'] },
];

export const FONT_CHOICES = FONT_GROUPS.flatMap((group) => group.fonts);

/** The CSS fonts that show a PowerPoint font on screen. */
export function previewFontStack(pptxFont: string): string {
  const f = pptxFont.toLowerCase();
  if (f === 'calibri') return 'Calibri, Carlito, "Segoe UI", Arial, sans-serif'; // Carlito has the same letter widths as Calibri
  if (f === 'arial') return 'Arial, "Inter", "Plus Jakarta Sans", sans-serif';
  if (f === 'consolas') return '"JetBrains Mono", ui-monospace, monospace';
  if (f === 'georgia') return 'Georgia, "Times New Roman", serif';
  const generic = FONT_GROUPS.find((group) => group.fonts.includes(pptxFont))?.generic;
  if (generic && generic !== 'sans-serif') return `"${pptxFont}", ${generic}`;
  return `"${pptxFont}", "Inter", Arial, sans-serif`;
}
