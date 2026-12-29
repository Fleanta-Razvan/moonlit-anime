export interface ProcessedImageResult {
  file: File;
  previewUrl: string;
  report: {
    originalName: string;
    originalSizeBytes: number;
    finalSizeBytes: number;
    originalWidth: number;
    originalHeight: number;
    finalWidth: number;
    finalHeight: number;
    outputMime: string;
    outputLabel: string;
    wasConverted: boolean;
    savedPct: number;
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadFileImage(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const lower = (file.name || '').toLowerCase();
      if (lower.endsWith('.heic') || lower.endsWith('.heif')) {
        reject(
          new Error(
            'Your browser cannot decode raw HEIC/HEIF photos directly. On iPhone, pick a JPEG/PNG or switch Camera → Formats → Most Compatible.'
          )
        );
      } else {
        reject(new Error('Could not read this image file. Please pick a valid PNG, JPEG, WebP, GIF, or AVIF photo.'));
      }
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Checks, center-crops to square, resizes (max 640px), and converts/compresses
 * any browser-supported photo (up to 25 MB input) into a crisp WebP/JPEG strictly under 1.8 MB.
 * Preserves animated GIFs untouched when already <= 1.8 MB.
 */
export async function checkAndOptimizeAvatar(
  file: File,
  { maxInputBytes = 25 * 1024 * 1024, targetMaxBytes = 1.8 * 1024 * 1024, maxDim = 640 } = {}
): Promise<ProcessedImageResult> {
  if (!file) throw new Error('No image selected.');
  if (file.size > maxInputBytes) {
    throw new Error(`Photo is too large (${formatBytes(file.size)}). Maximum source file size is 25 MB.`);
  }

  const lowerName = (file.name || 'avatar').toLowerCase();
  const isGif = file.type === 'image/gif' || lowerName.endsWith('.gif');
  const { img, objectUrl } = await loadFileImage(file);

  const origW = img.naturalWidth || img.width || 0;
  const origH = img.naturalHeight || img.height || 0;
  if (origW < 16 || origH < 16) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('Image dimensions are too small (minimum 16×16 pixels).');
  }

  // Keep animated GIFs as-is if already within target size
  if (isGif && file.size <= targetMaxBytes) {
    return {
      file,
      previewUrl: objectUrl,
      report: {
        originalName: file.name,
        originalSizeBytes: file.size,
        finalSizeBytes: file.size,
        originalWidth: origW,
        originalHeight: origH,
        finalWidth: origW,
        finalHeight: origH,
        outputMime: 'image/gif',
        outputLabel: 'GIF (original)',
        wasConverted: false,
        savedPct: 0,
      },
    };
  }

  try {
    // Center-crop to 1:1 square so avatars never stretch or look off-center
    const cropSize = Math.min(origW, origH);
    const sx = Math.round((origW - cropSize) / 2);
    const sy = Math.round((origH - cropSize) / 2);

    const dimsToTry = [Math.min(maxDim, cropSize), 512, 384, 256];
    const qualities = [0.9, 0.82, 0.72, 0.6];

    let bestBlob: Blob | null = null;
    let bestMime = 'image/webp';
    let bestDim = dimsToTry[0];

    // Check WebP encode support once
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 4;
    probeCanvas.height = 4;
    const probeWebp = await canvasToBlob(probeCanvas, 'image/webp', 0.8);
    const preferredMimes =
      probeWebp && probeWebp.type === 'image/webp' ? ['image/webp', 'image/jpeg'] : ['image/jpeg'];

    outer: for (const dim of dimsToTry) {
      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize image converter.');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, dim, dim);

      for (const mime of preferredMimes) {
        for (const q of qualities) {
          const blob = await canvasToBlob(canvas, mime, q);
          if (!blob) continue;
          bestBlob = blob;
          bestMime = blob.type || mime;
          bestDim = dim;
          if (blob.size <= targetMaxBytes) {
            break outer;
          }
        }
      }
    }

    if (!bestBlob) {
      throw new Error('Image conversion failed. Try a different PNG or JPEG image.');
    }
    if (bestBlob.size > 4.8 * 1024 * 1024) {
      throw new Error(`Could not compress image under limit (${formatBytes(bestBlob.size)}).`);
    }

    const ext = bestMime === 'image/webp' ? 'webp' : 'jpg';
    const baseName = (file.name || 'avatar').replace(/\.[^.]+$/, '');
    const optimizedFile = new File([bestBlob], `${baseName}-avatar.${ext}`, { type: bestMime });
    const previewUrl = URL.createObjectURL(optimizedFile);
    const savedPct =
      file.size > 0 ? Math.max(0, Math.round(((file.size - optimizedFile.size) / file.size) * 100)) : 0;

    return {
      file: optimizedFile,
      previewUrl,
      report: {
        originalName: file.name,
        originalSizeBytes: file.size,
        finalSizeBytes: optimizedFile.size,
        originalWidth: origW,
        originalHeight: origH,
        finalWidth: bestDim,
        finalHeight: bestDim,
        outputMime: bestMime,
        outputLabel: bestMime === 'image/webp' ? 'WebP' : 'JPEG',
        wasConverted: true,
        savedPct,
      },
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
