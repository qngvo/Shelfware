/** Draws CSS backgrounds that PowerPoint has no form for: photos, a tint over a photo, round color blends. */

const TIMEOUT_MS = 6000;

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = setTimeout(() => reject(new Error('Picture took too long to load.')), TIMEOUT_MS);
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Picture could not be loaded.'));
    };
    image.src = src;
  });
}

export async function drawBackground(
  style: CSSStyleDeclaration,
  width: number,
  height: number,
  options: { radius: number; opaque: boolean }
): Promise<string> {
  let image = style.backgroundImage;
  const urls = [...image.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)].map((match) => match[1]);
  for (const url of urls) {
    // A drawing may only contain pictures that are already inside it
    const photo = await load(url.replace(/\\(.)/g, '$1'));
    const canvas = document.createElement('canvas');
    const shrink = Math.min(1, 2400 / Math.max(photo.naturalWidth, 1));
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * shrink));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * shrink));
    canvas.getContext('2d')?.drawImage(photo, 0, 0, canvas.width, canvas.height);
    image = image.replace(url, canvas.toDataURL('image/png'));
  }

  const css =
    `width:${width}px;height:${height}px;border-radius:${options.radius}px;background-image:${image};` +
    `background-size:${style.backgroundSize};background-position:${style.backgroundPosition};` +
    `background-repeat:${style.backgroundRepeat}`;
  const sharpness = width > 1000 ? 1 : 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * sharpness}" height="${height * sharpness}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="${css.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div></foreignObject></svg>`;
  const drawing = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * sharpness));
  canvas.height = Math.max(1, Math.round(height * sharpness));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw pictures.');
  // A photo behind a whole slide is stored as JPEG, which is many times smaller
  const asPhoto = options.opaque && urls.length > 0;
  if (asPhoto) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(drawing, 0, 0, canvas.width, canvas.height);
  return asPhoto ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
}
