import { round3 } from "../deck/geometry.ts";
import { SLIDE_SIZES, type Bounds, type SlideSize } from "../deck/types.ts";

export interface PageBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Turns places on the web page (pixels) into places on the slide (inches). */
export class Frame {
  readonly inPerPx: number;
  readonly ptPerPx: number;
  private readonly page: PageBox;
  private readonly shiftX: number;
  private readonly shiftY: number;

  constructor(page: PageBox, size: SlideSize) {
    this.page = page;
    const { widthIn, heightIn } = SLIDE_SIZES[size];
    // One scale for both directions, so nothing is stretched. The slide is centred if the shapes differ.
    this.inPerPx = Math.min(widthIn / page.width, heightIn / page.height);
    this.ptPerPx = this.inPerPx * 72;
    this.shiftX = (widthIn - page.width * this.inPerPx) / 2;
    this.shiftY = (heightIn - page.height * this.inPerPx) / 2;
  }

  place(box: PageBox): Bounds {
    return {
      x: round3((box.left - this.page.left) * this.inPerPx + this.shiftX),
      y: round3((box.top - this.page.top) * this.inPerPx + this.shiftY),
      w: round3(box.width * this.inPerPx),
      h: round3(box.height * this.inPerPx),
    };
  }

  /** false when no part of the box is on the slide. */
  shows(box: PageBox): boolean {
    return (
      box.left < this.page.left + this.page.width && box.left + box.width > this.page.left &&
      box.top < this.page.top + this.page.height && box.top + box.height > this.page.top
    );
  }
}
