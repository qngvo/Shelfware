import { extractSlidesFromHtml } from "../../lib/converter/domExtractor.ts";
import { DEFAULT_EXPORT_SETTINGS } from "../../lib/converter/exportSettings.ts";
import { generatePptxFromSlides } from "../../lib/converter/pptxExporter.ts";
import { DEFAULT_OPTIONS, getActiveRepository } from "../../lib/converter/storageRepository.ts";
import { HTML_TEMPLATES } from "../../lib/converter/templates.ts";
import type { AspectRatioKey, ExportSettings, SlideData } from "../../lib/converter/types.ts";
import { openApp, slidesNow } from "./app.tsx";
import { openSlide } from "./slide.tsx";

const lab = {
  templates: HTML_TEMPLATES.map(({ id, slideCount, aspectRatio }) => ({ id, slideCount, aspectRatio })),
  convert: (html: string) => extractSlidesFromHtml(html, DEFAULT_OPTIONS, { autoDetectAspectRatio: true }),
  convertTemplate: (id: string) => {
    const template = HTML_TEMPLATES.find((t) => t.id === id);
    if (!template) throw new Error(`No template ${id}`);
    return extractSlidesFromHtml(template.html, { ...DEFAULT_OPTIONS, aspectRatio: template.aspectRatio });
  },
  /** The PowerPoint file as base64: a list of millions of numbers takes many seconds to leave the browser. */
  exportDeck: async (slides: SlideData[], aspectRatio: AspectRatioKey, settings?: ExportSettings) => {
    const { blob } = await generatePptxFromSlides(slides, "Test", aspectRatio, true, settings ?? DEFAULT_EXPORT_SETTINGS);
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    await new Promise((resolve) => reader.addEventListener("load", resolve));
    return String(reader.result).split(",")[1];
  },
  repository: getActiveRepository(),
  openSlide,
  openApp,
  slidesNow,
};

declare global {
  interface Window {
    shelfware: typeof lab;
    openedSlide: ReturnType<typeof openSlide>;
  }
}

window.shelfware = lab;
