import { t } from './i18n';
import type { BoardObject, WhiteboardPage } from './types';

export const MAX_IMAGE_DIMENSION = 1600;
export const MAX_BACKGROUND_DIMENSION = 1920;

const imageCache = new Map<string, HTMLImageElement>();
const imagePromises = new Map<string, Promise<HTMLImageElement>>();

export function getCachedImage(src: string): HTMLImageElement | undefined {
  return imageCache.get(src);
}

export function loadCachedImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached) return Promise.resolve(cached);
  const pending = imagePromises.get(src);
  if (pending) return pending;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      imageCache.set(src, image);
      imagePromises.delete(src);
      resolve(image);
    };
    image.onerror = () => {
      imagePromises.delete(src);
      reject(new Error(t('images.invalid')));
    };
    image.src = src;
  });
  imagePromises.set(src, promise);
  return promise;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t('images.invalid')));
    image.src = src;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error(t('images.readFailed')));
    };
    reader.onerror = () => reject(new Error(t('images.readFailed')));
    reader.readAsDataURL(file);
  });
}

export async function optimizeImageDataUrl(
  source: string,
  maxDimension = MAX_IMAGE_DIMENSION,
): Promise<{ src: string; width: number; height: number }> {
  const image = await loadImageElement(source);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error(t('images.invalid'));

  const scale = Math.min(1, maxDimension / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  if (scale === 1 && source.startsWith('data:image/webp')) {
    return { src: source, width, height };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('errors.canvasUnavailable'));
  context.drawImage(image, 0, 0, width, height);
  const optimized = canvas.toDataURL('image/webp', 0.82);
  return {
    src: optimized.startsWith('data:image/webp')
      ? optimized
      : canvas.toDataURL('image/png'),
    width,
    height,
  };
}

export async function fileToOptimizedImage(
  file: File,
  maxDimension = MAX_IMAGE_DIMENSION,
): Promise<{ src: string; width: number; height: number }> {
  const dataUrl = await readFileAsDataUrl(file);
  return optimizeImageDataUrl(dataUrl, maxDimension);
}

export async function preloadPageImages(page: WhiteboardPage): Promise<void> {
  const sources: string[] = [];
  if (page.background.image) sources.push(page.background.image);
  for (const object of page.objects) {
    if (object.type === 'image') sources.push(object.src);
  }
  await Promise.all(
    sources.map((src) =>
      loadCachedImage(src).catch(() => {
        return undefined;
      }),
    ),
  );
}

export async function preloadObjectsImages(objects: BoardObject[]): Promise<void> {
  await Promise.all(
    objects.map((object) =>
      object.type === 'image'
        ? loadCachedImage(object.src).catch(() => undefined)
        : Promise.resolve(undefined),
    ),
  );
}
