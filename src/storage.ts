import { DEFAULT_BACKGROUND, createId, createPage } from './constants';
import { currentLocaleTag, t } from './i18n';
import type {
  BoardObject,
  GeometryInstrument,
  GeometryInstrumentKind,
  PageBackground,
  PatternKind,
  ProtractorMode,
  RulerUnit,
  SetsquareAngle,
  ShapeKind,
  TextFont,
  WhiteboardDocument,
  WhiteboardPage,
} from './types';
import { renderPageToDataUrl } from './render';

function isPatternKind(value: unknown): value is PatternKind {
  return value === 'none' || value === 'lines' || value === 'primary' || value === 'squares' || value === 'dots';
}

function isShapeKind(value: unknown): value is ShapeKind {
  return (
    value === 'line' ||
    value === 'arrow' ||
    value === 'rect' ||
    value === 'ellipse' ||
    value === 'triangle'
  );
}

function isTextFont(value: unknown): value is TextFont {
  return value === 'print' || value === 'uppercase' || value === 'serif' || value === 'hand';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeBackground(raw: unknown): PageBackground {
  if (!isRecord(raw)) return { ...DEFAULT_BACKGROUND };
  const pattern = isPatternKind(raw.pattern) ? raw.pattern : DEFAULT_BACKGROUND.pattern;
  const image = typeof raw.image === 'string' && raw.image ? raw.image : null;
  return {
    color: typeof raw.color === 'string' ? raw.color : DEFAULT_BACKGROUND.color,
    pattern,
    patternColor:
      typeof raw.patternColor === 'string'
        ? raw.patternColor
        : DEFAULT_BACKGROUND.patternColor,
    patternSize: Math.max(10, Math.min(180, finiteNumber(raw.patternSize, DEFAULT_BACKGROUND.patternSize))),
    image,
    imageWidth: Math.max(0, finiteNumber(raw.imageWidth, 0)),
    imageHeight: Math.max(0, finiteNumber(raw.imageHeight, 0)),
  };
}

function normalizePoint(raw: unknown): { x: number; y: number } | null {
  if (!isRecord(raw)) return null;
  const x = finiteNumber(raw.x, NaN);
  const y = finiteNumber(raw.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function normalizeObject(raw: unknown): BoardObject | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : createId(String(type ?? 'el'));

  if (type === 'stroke') {
    const points = Array.isArray(raw.points)
      ? raw.points.map(normalizePoint).filter((point): point is { x: number; y: number } => Boolean(point))
      : [];
    if (!points.length) return null;
    const tool = raw.tool === 'highlighter' ? 'highlighter' : 'pen';
    return {
      id,
      type: 'stroke',
      tool,
      points,
      color: typeof raw.color === 'string' ? raw.color : '#111827',
      width: Math.max(0.5, finiteNumber(raw.width, tool === 'highlighter' ? 26 : 5)),
      opacity: Math.max(
        0.05,
        Math.min(1, finiteNumber(raw.opacity, tool === 'highlighter' ? 0.38 : 1)),
      ),
    };
  }

  if (type === 'shape') {
    if (!isShapeKind(raw.shape)) return null;
    const fill = typeof raw.fill === 'string' && raw.fill ? raw.fill : null;
    return {
      id,
      type: 'shape',
      shape: raw.shape,
      x: finiteNumber(raw.x, 0),
      y: finiteNumber(raw.y, 0),
      width: finiteNumber(raw.width, 0),
      height: finiteNumber(raw.height, 0),
      stroke: typeof raw.stroke === 'string' ? raw.stroke : '#2563eb',
      fill,
      strokeWidth: Math.max(0.5, finiteNumber(raw.strokeWidth, 6)),
      rotation: finiteNumber(raw.rotation, 0),
    };
  }

  if (type === 'text') {
    const text = typeof raw.text === 'string' ? raw.text : '';
    return {
      id,
      type: 'text',
      x: finiteNumber(raw.x, 0),
      y: finiteNumber(raw.y, 0),
      text,
      color: typeof raw.color === 'string' ? raw.color : '#111827',
      fontSize: Math.max(8, finiteNumber(raw.fontSize, 42)),
      fontFamily: isTextFont(raw.fontFamily) ? raw.fontFamily : 'print',
      rotation: finiteNumber(raw.rotation, 0),
    };
  }

  if (type === 'image') {
    if (typeof raw.src !== 'string' || !raw.src) return null;
    return {
      id,
      type: 'image',
      x: finiteNumber(raw.x, 0),
      y: finiteNumber(raw.y, 0),
      width: Math.max(16, finiteNumber(raw.width, 240)),
      height: Math.max(16, finiteNumber(raw.height, 180)),
      src: raw.src,
      rotation: finiteNumber(raw.rotation, 0),
    };
  }

  return null;
}

function normalizeInstrument(raw: unknown): GeometryInstrument | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  const kind = raw.kind;
  if (
    kind !== 'ruler' &&
    kind !== 'setsquare' &&
    kind !== 'protractor' &&
    kind !== 'compass'
  ) {
    return null;
  }
  const protractorMode: ProtractorMode = raw.protractorMode === 'full' ? 'full' : 'half';
  const setsquareAngle: SetsquareAngle = raw.setsquareAngle === '30' ? '30' : '45';
  const rulerUnit: RulerUnit = raw.rulerUnit === 'inch' ? 'inch' : 'cm';
  const pencilDown = raw.pencilDown !== false;
  return {
    id: raw.id,
    kind: kind as GeometryInstrumentKind,
    x: finiteNumber(raw.x, 0),
    y: finiteNumber(raw.y, 0),
    rotation: finiteNumber(raw.rotation, 0),
    scale: Math.max(0.35, Math.min(3, finiteNumber(raw.scale, 1))),
    opening: Math.max(24, Math.min(620, finiteNumber(raw.opening, kind === 'compass' ? 190 : 0))),
    protractorMode,
    setsquareAngle,
    rulerUnit,
    pencilDown,
  };
}

function normalizePage(raw: unknown): WhiteboardPage | null {
  if (!isRecord(raw)) return null;
  const objects = Array.isArray(raw.objects)
    ? raw.objects.map(normalizeObject).filter((object): object is BoardObject => Boolean(object))
    : [];
  const instruments = Array.isArray(raw.instruments)
    ? raw.instruments
        .map(normalizeInstrument)
        .filter((instrument): instrument is GeometryInstrument => Boolean(instrument))
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createId('page'),
    background: normalizeBackground(raw.background),
    objects,
    instruments,
  };
}

export function normalizeDocument(raw: unknown): WhiteboardDocument | null {
  if (!isRecord(raw) || !Array.isArray(raw.pages)) return null;
  const pages = raw.pages
    .map(normalizePage)
    .filter((page): page is WhiteboardPage => Boolean(page));
  if (!pages.length) return null;
  const activePageId =
    typeof raw.activePageId === 'string' && pages.some((page) => page.id === raw.activePageId)
      ? raw.activePageId
      : pages[0].id;
  return {
    app: 'lavagna-interattiva',
    version: 1,
    pages,
    activePageId,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : undefined,
  };
}

export function buildDocument(
  pages: WhiteboardPage[],
  activePageId: string,
): WhiteboardDocument {
  return {
    app: 'lavagna-interattiva',
    version: 1,
    pages,
    activePageId,
  };
}

export function createBlankDocument(): WhiteboardDocument {
  const page = createPage();
  return buildDocument([page], page.id);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportLessonFile(document: WhiteboardDocument, filename?: string): void {
  const payload: WhiteboardDocument = {
    ...document,
    app: 'lavagna-interattiva',
    version: 1,
    exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload)], {
    type: 'application/json;charset=utf-8',
  });
  downloadBlob(blob, filename ?? `lavagna-${dateStamp()}.lavagna.json`);
}

export async function importLessonFile(file: File): Promise<WhiteboardDocument> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(t('storage.invalidLesson'));
  }
  const document = normalizeDocument(parsed);
  if (!document) {
    throw new Error(t('storage.invalidBoard'));
  }
  return document;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

export async function exportPagePng(
  page: WhiteboardPage,
  filename?: string,
): Promise<void> {
  const dataUrl = await renderPageToDataUrl(page);
  const blob = await dataUrlToBlob(dataUrl);
  downloadBlob(blob, filename ?? `lavagna-pagina-${dateStamp()}.png`);
}

export async function printPages(pages: WhiteboardPage[]): Promise<void> {
  const images = await Promise.all(
    pages.map((page) => renderPageToDataUrl(page, { scale: 1.5 })),
  );
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);
  const documentRef = iframe.contentDocument;
  if (!documentRef) {
    iframe.remove();
    throw new Error(t('storage.printFailed'));
  }
  documentRef.open();
  documentRef.write(`<!doctype html>
<html lang="${currentLocaleTag()}">
<head>
  <meta charset="utf-8" />
  <title>${t('app.workspaceTitle')}</title>
  <style>
    @page { size: landscape; margin: 0; }
    html, body { margin: 0; padding: 0; background: white; }
    img { display: block; width: 100vw; height: 100vh; object-fit: contain; page-break-after: always; break-after: page; }
    img:last-child { page-break-after: auto; break-after: auto; }
  </style>
</head>
<body>${images.map((src) => `<img src="${src}" alt="" />`).join('')}</body>
</html>`);
  documentRef.close();

  await Promise.all(
    Array.from(documentRef.images).map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) resolve();
          else {
            image.onload = () => resolve();
            image.onerror = () => resolve();
          }
        }),
    ),
  );

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 1000);
  };
  iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => iframe.remove(), 120_000);
  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();
}

function dateStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}
