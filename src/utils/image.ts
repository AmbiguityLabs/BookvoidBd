export interface ImageEditorResult {
  file: File;
  blob: Blob;
  previewUrl: string;   // object URL — caller must URL.revokeObjectURL when replaced
  width: number;
  height: number;
}

export const decodeImage = (src: Blob) =>
  createImageBitmap(src, { imageOrientation: 'from-image' });

/** WebP first, JPEG fallback (old Safari). */
export async function canvasToResult(
  canvas: HTMLCanvasElement,
  baseName: string,
  quality: number
): Promise<ImageEditorResult> {
  const toBlob = (type: string) =>
    new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  if (!blob) throw new Error('Image export failed');

  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return {
    file: new File([blob], `${baseName}_${Date.now()}.${ext}`, { type: blob.type }),
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: canvas.width,
    height: canvas.height,
  };
}

export interface View { zoom: number; panX: number; panY: number; rotation: 0 | 90 | 180 | 270 }

/** Single renderer for preview AND export. pan is normalized (fraction of output size). */
export function drawCrop(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap,
  outW: number,
  outH: number,
  v: View
) {
  const rot90 = v.rotation % 180 !== 0;
  const iw = rot90 ? img.height : img.width;
  const ih = rot90 ? img.width : img.height;
  const scale = Math.max(outW / iw, outH / ih) * v.zoom;           // always covers the frame
  const maxX = Math.max(0, (iw * scale - outW) / 2);
  const maxY = Math.max(0, (ih * scale - outH) / 2);
  const px = Math.min(maxX, Math.max(-maxX, v.panX * outW));
  const py = Math.min(maxY, Math.max(-maxY, v.panY * outH));

  ctx.clearRect(0, 0, outW, outH);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(outW / 2 + px, outH / 2 + py);
  ctx.rotate((v.rotation * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  ctx.restore();
}

export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

export function fitFree(img: ImageBitmap, maxDimension: number): [number, number] {
  const w = img.width;
  const h = img.height;
  if (w <= maxDimension && h <= maxDimension) return [w, h];
  if (w > h) {
    return [maxDimension, Math.round((h * maxDimension) / w)];
  } else {
    return [Math.round((w * maxDimension) / h), maxDimension];
  }
}

/** One-call centered crop — used as the guaranteed fallback & for any future upload point. */
export async function quickCrop(
  file: Blob, outW: number, outH: number, quality: number, baseName: string
) {
  const img = await decodeImage(file);
  const c = document.createElement('canvas');
  c.width = outW; c.height = outH;
  drawCrop(c.getContext('2d')!, img, outW, outH, { zoom: 1, panX: 0, panY: 0, rotation: 0 });
  img.close();
  return canvasToResult(c, baseName, quality);
}

/**
 * Center-crop & compress any image blob to 2:3 portrait (default 400x600) WebP
 * (falling back to JPEG only if the browser cannot encode WebP).
 */
export async function makePortraitCover(
  file: Blob,
  width = 400,
  height = 600
): Promise<Blob> {
  const img = await decodeImage(file);
  try {
    if (
      file.type === 'image/webp' &&
      img.width === width &&
      img.height === height &&
      file.size <= 5 * 1024 * 1024
    ) {
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context failed');

    const targetRatio = width / height;
    const srcRatio = img.width / img.height;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;

    if (srcRatio > targetRatio) {
      sw = img.height * targetRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / targetRatio;
      sy = (img.height - sh) / 2;
    }

    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

    let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.85));
    if (!blob || blob.type !== 'image/webp') {
      blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
    }
    if (!blob) throw new Error('Cover compression failed');
    return blob;
  } finally {
    if (typeof img.close === 'function') img.close();
  }
}
