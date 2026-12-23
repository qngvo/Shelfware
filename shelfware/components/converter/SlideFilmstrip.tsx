import { useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  PanelLeftClose,
} from 'lucide-react';
import { RightClickMenu, type MenuItem } from './RightClickMenu';
import { SlideRenderer } from './SlideRenderer';
import type { AspectRatioKey, SlideData } from '@/lib/converter/types';

interface SlideFilmstripProps {
  slides: SlideData[];
  activeSlideIndex: number;
  aspectRatio: AspectRatioKey;
  onSelectSlide: (index: number) => void;
  onMoveSlide: (index: number, direction: -1 | 1) => void;
  onDuplicateSlide: (index: number) => void;
  onToggleExclude: (index: number) => void;
  onCollapse?: () => void;
}

export function SlideFilmstrip({
  slides,
  activeSlideIndex,
  aspectRatio,
  onSelectSlide,
  onMoveSlide,
  onDuplicateSlide,
  onToggleExclude,
  onCollapse,
}: SlideFilmstripProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ index: number; at: { x: number; y: number } } | null>(null);

  // The list follows the slide on the screen. Only the list: the page itself must not jump
  useLayoutEffect(() => {
    const list = listRef.current;
    const item = list?.children[activeSlideIndex];
    if (!list || !item) return;
    const [seen, box] = [list.getBoundingClientRect(), item.getBoundingClientRect()];
    const margin = 12;
    const by = (start: number, end: number, from: number, to: number) =>
      start < from ? start - from - margin : end > to ? Math.min(end - to + margin, start - from - margin) : 0;
    list.scrollBy(by(box.left, box.right, seen.left, seen.right), by(box.top, box.bottom, seen.top, seen.bottom));
  }, [activeSlideIndex]);

  if (slides.length === 0) return null;

  const menuFor = (index: number): MenuItem[][] => {
    const isExcluded = slides[index]?.excluded;
    return [
      [{ label: 'Duplicate slide', Icon: Copy, run: () => onDuplicateSlide(index) }],
      [
        { label: 'Move up', Icon: ChevronUp, isDisabled: index === 0, run: () => onMoveSlide(index, -1) },
        { label: 'Move down', Icon: ChevronDown, isDisabled: index === slides.length - 1, run: () => onMoveSlide(index, 1) },
      ],
      [{ label: isExcluded ? 'Include in export' : 'Exclude from export', Icon: isExcluded ? Eye : EyeOff, run: () => onToggleExclude(index) }],
    ];
  };

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 lg:py-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-slate-900">Slides</span>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{slides.length}</span>
        </div>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            aria-label="Collapse slides panel"
            title="Collapse slides panel"
            className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <div
        ref={listRef}
        className="studio-scroll flex flex-row items-stretch gap-2.5 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto"
      >
        {slides.map((slide, idx) => {
          const isActive = idx === activeSlideIndex;
          const activeEls = slide.elements.filter((e) => !e.hidden).length;
          return (
            <div
              key={slide.id}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!isActive) onSelectSlide(idx);
                setMenu({ index: idx, at: { x: e.clientX, y: e.clientY } });
              }}
              className={`group flex w-[164px] shrink-0 flex-col rounded-lg border p-1.5 transition-colors lg:w-full ${
                isActive
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
              } ${slide.excluded ? 'opacity-55' : ''}`}
            >
              <button
                type="button"
                aria-label={`Select slide ${idx + 1}: ${slide.title}`}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => onSelectSlide(idx)}
                className="w-full overflow-hidden rounded border border-slate-200 bg-white text-left focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <SlideRenderer slide={slide} aspectRatio={aspectRatio} />
              </button>

              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-800">
                    <span className="font-mono tabular-nums text-slate-500">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate">{slide.title}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {slide.excluded ? 'Excluded' : `${activeEls} elements`}
                  </div>
                </div>
              </div>

              <div className="mt-1 flex items-center justify-between border-t border-slate-200/70 pt-1">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={`Move slide ${idx + 1} earlier`}
                    onClick={() => onMoveSlide(idx, -1)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-3 w-3 lg:hidden" />
                    <ChevronUp className="hidden h-3 w-3 lg:block" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    aria-label={`Move slide ${idx + 1} later`}
                    onClick={() => onMoveSlide(idx, 1)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30"
                  >
                    <ChevronRight className="h-3 w-3 lg:hidden" />
                    <ChevronDown className="hidden h-3 w-3 lg:block" />
                  </button>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Duplicate slide ${idx + 1}`}
                    onClick={() => onDuplicateSlide(idx)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={slide.excluded ? `Include slide ${idx + 1}` : `Exclude slide ${idx + 1}`}
                    onClick={() => onToggleExclude(idx)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                  >
                    {slide.excluded ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {menu && <RightClickMenu at={menu.at} groups={menuFor(menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}
