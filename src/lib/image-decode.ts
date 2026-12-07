import exifr from 'exifr';

export interface DecodedImageResult {
  img: HTMLImageElement;
  captureTimeMs: number | null;
}

export function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image'));
    };
    img.src = url;
  });
}

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image data URL'));
    img.src = dataUrl;
  });
}

async function extractCaptureTimeMs(file: File): Promise<number | null> {
  try {
    const exif = await exifr.parse(file, {
      pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate']
    });
    const candidate = exif?.DateTimeOriginal ?? exif?.CreateDate ?? exif?.ModifyDate;
    if (candidate instanceof Date && !Number.isNaN(candidate.getTime())) {
      return candidate.getTime();
    }
  } catch {
    // Ignore EXIF read failures and fall back to file timestamp
  }
  return Number.isFinite(file.lastModified) && file.lastModified > 0 ? file.lastModified : null;
}

export async function decodeImageFile(file: File): Promise<DecodedImageResult> {
  const captureTimeMs = await extractCaptureTimeMs(file);
  const lower = file.name.toLowerCase();
  const isHeic =
    lower.endsWith('.heic') ||
    lower.endsWith('.heif') ||
    file.type === 'image/heic' ||
    file.type === 'image/heif';

  if (!isHeic) {
    const img = await blobToImage(file);
    return { img, captureTimeMs };
  }

  try {
    const { default: heic2any } = await import('heic2any');
    const converted = await heic2any({
      blob: file,
      toType: 'image/jpeg',
      quality: 0.92
    });
    const blob = Array.isArray(converted) ? converted[0] : converted;
    const img = await blobToImage(blob);
    return { img, captureTimeMs };
  } catch (heicErr) {
    // Fallback: native browser decoding (works on Safari / Apple platforms)
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          bitmap.close();
          throw new Error('2D canvas context unavailable');
        }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const jpegBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))),
            'image/jpeg',
            0.92
          );
        });
        const img = await blobToImage(jpegBlob);
        return { img, captureTimeMs };
      } catch {
        // Fall through to original heic2any error
      }
    }
    const msg =
      heicErr && typeof heicErr === 'object' && 'message' in heicErr
        ? String((heicErr as { message: unknown }).message)
        : String(heicErr);
    throw new Error(`HEIC conversion failed: ${msg}`);
  }
}

export async function rotateDataUrl90CW(
  dataUrl: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageFromDataUrl(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.height;
  canvas.height = img.width;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    width: canvas.width,
    height: canvas.height
  };
}

/**
 * Computes a compact L2-normalized visual signature (16 luminance histogram bins
 * + 16 spatial 4x4 grid intensities) for comparing paper tone and layout across pages.
 */
export function computeVisualSignature(source: HTMLCanvasElement | HTMLImageElement): number[] {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.drawImage(source, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const hist = new Array<number>(16).fill(0);
  const grid = new Array<number>(16).fill(0);
  const cellCounts = new Array<number>(16).fill(0);

  for (let y = 0; y < size; y++) {
    const gy = Math.min(3, Math.floor(y / 8));
    for (let x = 0; x < size; x++) {
      const gx = Math.min(3, Math.floor(x / 8));
      const idx = (y * size + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const bin = Math.min(15, Math.floor(lum / 16));
      hist[bin] += 1;
      const cellIdx = gy * 4 + gx;
      grid[cellIdx] += lum / 255;
      cellCounts[cellIdx] += 1;
    }
  }

  const totalPixels = size * size;
  const rawVector = [
    ...hist.map((v) => v / totalPixels),
    ...grid.map((v, idx) => (cellCounts[idx] > 0 ? v / cellCounts[idx] : 0))
  ];

  const norm = Math.hypot(...rawVector);
  return norm > 0 ? rawVector.map((v) => v / norm) : rawVector;
}
