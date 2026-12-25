import { ArrowUpRight } from 'lucide-react';
import { HTML_TEMPLATES } from '@/lib/converter/templates';
import { HtmlSourcePreview } from '@/components/converter/HtmlSourcePreview';
import type { HtmlTemplate } from '@/lib/converter/types';

interface TemplatesViewProps {
  onUseTemplate: (template: HtmlTemplate) => void;
}

export function TemplatesView({ onUseTemplate }: TemplatesViewProps) {
  return (
    <main className="studio-scroll flex-1 overflow-y-auto bg-[#f4f6f9]">
      <div className="mx-auto max-w-6xl px-6 py-10 md:px-10">
        <div className="mb-8 max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Starter HTML decks
          </h1>
          <p className="mt-2 text-base text-slate-600 leading-relaxed">
            Load a structured multi-slide template into the converter to see how cards, typography, tables, and inline vector charts translate into editable PowerPoint objects.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {HTML_TEMPLATES.map((tpl) => {
            const firstSlideMatch = tpl.html.match(/<section\b[\s\S]*?<\/section>/i);
            const coverHtml = firstSlideMatch ? firstSlideMatch[0] : undefined;

            return (
              <article
                key={tpl.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-sm"
              >
                <div className="border-b border-slate-200 bg-slate-50 p-4">
                  <div className="overflow-hidden rounded-lg border border-slate-200 shadow-xs">
                    <HtmlSourcePreview
                      rawHtml={tpl.html}
                      slideSourceHtml={coverHtml}
                      aspectRatio={tpl.aspectRatio}
                    />
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-6">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>{tpl.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {tpl.slideCount} {tpl.slideCount === 1 ? 'slide' : 'slides'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{tpl.aspectRatio}</span>
                  </div>

                  <h2 className="mt-2 text-xl font-semibold text-slate-900">
                    {tpl.name}
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    {tpl.description}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {tpl.previewSummary.map((item, idx) => (
                      <span key={item} className="inline-flex items-center gap-3">
                        {idx > 0 && <span aria-hidden="true">/</span>}
                        <span>{item}</span>
                      </span>
                    ))}
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => onUseTemplate(tpl)}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
                    >
                      <span>Load Template</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </main>
  );
}
