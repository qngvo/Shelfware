import { ArrowRight } from 'lucide-react';

interface GuideViewProps {
  onBackToConverter: () => void;
}

const MAPPING_ROWS = [
  {
    html: '<h1> – <h6>, <p>, <span>, <a>',
    pptx: 'Native editable text box',
    notes: 'Preserves inline bold, italic, underline, strike, color, font size, alignment, and clickable hyperlinks.',
  },
  {
    html: '<ul>, <ol>, <li>',
    pptx: 'Editable bulleted / numbered items',
    notes: 'Maintains paragraph spacing and list hierarchy with native PowerPoint bullet formatting.',
  },
  {
    html: '<table>, and tables built from <div> rows',
    pptx: 'Native OOXML PowerPoint table',
    notes: 'Retains cell fills, borders, colspan/rowspan merges, alignments, and proportional column widths.',
  },
  {
    html: '<div> cards, borders, border-radius, gradients',
    pptx: 'Editable rectangle, rounded rect, or oval',
    notes: 'Extracts solid fills, alpha transparency, drop shadows, strokes, and linear-gradient backdrops.',
  },
  {
    html: '<hr> and single-side CSS borders',
    pptx: 'Native vector line / rule',
    notes: 'Keeps hairline dividers crisp at any zoom level without raster artifacts.',
  },
  {
    html: 'Inline <svg> graphs & charts',
    pptx: 'Native editable PowerPoint chart',
    notes: 'Bar, column, line, area, pie, doughnut, and scatter visuals extract data into real charts editable in PowerPoint. Unparsed charts are left blank (or optional 2x PNG) with a warning.',
  },
  {
    html: 'Inline <svg> diagrams & icons',
    pptx: 'Editable shapes & connectors (or 2x PNG)',
    notes: 'Clean boxes, circles, straight/dashed connectors, arrows, and labels rebuild as native shapes. Complex SVGs, curves, filters, or <use> icons inline CSS styles and fall back to a crisp 2x PNG with a warning.',
  },
  {
    html: '<img> graphics',
    pptx: 'High-DPI embedded image',
    notes: 'Raster photos and data URIs keep aspect ratio and crop behavior across PowerPoint, Keynote, and Google Slides.',
  },
  {
    html: '<aside class="notes"> or data-notes=""',
    pptx: 'PowerPoint speaker notes',
    notes: 'Included automatically when "Include speaker notes" is checked in Options.',
  },
];

export function GuideView({ onBackToConverter }: GuideViewProps) {
  return (
    <main className="studio-scroll flex-1 overflow-y-auto bg-[#f4f6f9]">
      <div className="mx-auto max-w-4xl px-6 py-10 md:px-10 space-y-10">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance">
            How Shelfware converts HTML into editable slides
          </h1>
          <p className="mt-3 text-base text-slate-600 leading-relaxed max-w-2xl">
            Unlike screenshot converters that flatten slides into static pictures, Shelfware lays out your HTML inside an isolated frame, reads exact computed styles and bounding boxes, and writes real PowerPoint objects.
          </p>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">Element mapping reference</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-6 py-3">HTML / CSS Source</th>
                  <th className="px-6 py-3">PowerPoint Output</th>
                  <th className="px-6 py-3">Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {MAPPING_ROWS.map((row) => (
                  <tr key={row.html} className="align-top">
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {row.html}
                    </td>
                    <td className="px-6 py-3.5 font-medium text-slate-900 whitespace-nowrap">
                      {row.pptx}
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 leading-relaxed">
                      {row.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Splitting multi-slide decks</h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              In Auto mode, Shelfware detects slides in this order: Reveal.js sections, elements with class <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">.slide</code> or <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">data-slide</code>, multiple top-level <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">&lt;section&gt;</code> blocks, or falls back to a single slide.
            </p>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              The slide aspect ratio (<span className="font-mono text-xs tabular-nums">16:9</span>, <span className="font-mono text-xs tabular-nums">16:10</span>, or <span className="font-mono text-xs tabular-nums">4:3</span>) is detected automatically when you upload an HTML file. Use the <strong>Options</strong> dropdown next to <strong>Layers</strong> to toggle inline SVG conversion and speaker notes.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Tips for crisp results</h2>
            <ul className="mt-2 space-y-2 text-sm text-slate-600 leading-relaxed list-disc pl-5">
              <li>Design slides at <span className="font-mono text-xs tabular-nums">1280×720</span> for 16:9 widescreen or <span className="font-mono text-xs tabular-nums">1024×768</span> for 4:3 decks.</li>
              <li>Use data URIs or inline SVGs for icons and charts so external CORS rules never block image embedding.</li>
              <li>Toggle <strong>Wireframe</strong> in the preview bar to inspect exact text box bounds before downloading.</li>
              <li>All HTML runs in a script-free sandbox locally in your browser—nothing is uploaded to a server.</li>
            </ul>
          </div>
        </section>

        <div>
          <button
            type="button"
            onClick={onBackToConverter}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <span>Open Converter</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </main>
  );
}
