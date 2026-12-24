/** Makes a picture small enough for thousands of posts to have one. */

/** Largest preview, in bytes. */
const MAXIMUM_PREVIEW = 32_768;
/** Longest side, in pixels: sharp where the panel shows it largest (docs/DESIGN.md D-4), or else a step smaller. */
const SIDES = [480, 320];
const QUALITIES = [0.8, 0.7, 0.6, 0.5, 0.4];

/**
 * The largest and best version that is small enough. A small picture is never made larger.
 * @param {Blob} picture
 * @returns {Promise<Blob>} WebP; fails when it cannot be drawn or does not get small enough
 */
export async function shrink(picture) {
  const bitmap = await createImageBitmap(picture);
  try {
    for (const side of SIDES) {
      const canvas = drawn(bitmap, Math.min(1, side / Math.max(bitmap.width, bitmap.height)));
      for (const quality of QUALITIES) {
        const preview = await canvas.convertToBlob({ type: 'image/webp', quality });
        if (preview.size <= MAXIMUM_PREVIEW) return preview;
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('This picture does not get small enough.');
}

/** @param {ImageBitmap} bitmap @param {number} scale */
function drawn(bitmap, scale) {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}
