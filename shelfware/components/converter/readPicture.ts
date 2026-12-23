import type { PictureFile } from '@/lib/converter/slideObjects';

/** Enough for a full slide on a large screen or in print. */
const MAX_SIDE_PX = 4000;
/** A drawing has no pixels of its own, so it is drawn sharp enough to be made larger later. */
const DRAWING_SIDE_PX = 2000;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Reads a picture so that the slide and PowerPoint show the same. PNG and GIF stay as they are. All others are drawn
 * again: PowerPoint does not know every format, and it ignores the note in a phone photo that says "turn me".
 * Fails when the file is not a picture that this browser can show.
 */
export async function readPicture(file: File): Promise<PictureFile> {
  const dataUrl = await readAsDataUrl(file);
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const { naturalWidth: widthPx, naturalHeight: heightPx } = img;
  if (!widthPx || !heightPx) throw new Error('The picture has no size.');
  const result = { widthPx, heightPx, name: file.name };

  const longSide = Math.max(widthPx, heightPx);
  if (['image/png', 'image/gif'].includes(file.type) && longSide <= MAX_SIDE_PX) return { ...result, dataUrl };

  const scale = file.type === 'image/svg+xml' ? DRAWING_SIDE_PX / longSide : Math.min(1, MAX_SIDE_PX / longSide);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthPx * scale));
  canvas.height = Math.max(1, Math.round(heightPx * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not draw the picture.');
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { ...result, dataUrl: file.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png') };
}
