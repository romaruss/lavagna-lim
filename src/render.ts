import type {
  BoardObject,
  Bounds,
  GeometryInstrument,
  ImageObject,
  PageBackground,
  RulerState,
  ShapeObject,
  StrokeObject,
  TextObject,
  Viewport,
  WhiteboardPage,
} from './types';
import {
  expandBounds,
  getBackgroundImageRect,
  getInstrumentHandles,
  getPageContentBounds,
  getProtractorGeometry,
  getSetsquareGeometry,
  measureTextSize,
  textFont,
  textLines,
} from './geometry';
import { getCachedImage, loadCachedImage, preloadPageImages } from './images';
import { t } from './i18n';

export interface DrawSceneOptions {
  width: number;
  height: number;
  dpr: number;
  viewport: Viewport;
  transparent?: boolean;
}

function patternStep(patternSize: number, visibleWidth: number, visibleHeight: number): number {
  let step = Math.max(8, patternSize);
  const count = visibleWidth / step + visibleHeight / step;
  if (count > 360) {
    const factor = Math.ceil(count / 360);
    step *= factor;
  }
  return step;
}

function drawPattern(
  ctx: CanvasRenderingContext2D,
  background: PageBackground,
  visible: Bounds,
): void {
  if (background.pattern === 'none') return;

  const step = patternStep(background.patternSize, visible.width, visible.height);
  const left = visible.x;
  const top = visible.y;
  const right = visible.x + visible.width;
  const bottom = visible.y + visible.height;
  ctx.save();
  ctx.strokeStyle = background.patternColor;
  ctx.fillStyle = background.patternColor;
  ctx.lineWidth = 1.5;

  if (background.pattern === 'dots') {
    const radius = Math.max(1.4, Math.min(4, step * 0.055));
    const startX = Math.floor(left / step) * step;
    const startY = Math.floor(top / step) * step;
    for (let x = startX; x <= right; x += step) {
      for (let y = startY; y <= bottom; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (background.pattern === 'lines') {
    const startY = Math.floor(top / step) * step;
    ctx.beginPath();
    for (let y = startY; y <= bottom; y += step) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (background.pattern === 'primary') {
    const band = step * 1.4;
    const startY = Math.floor(top / band) * band;
    for (let y = startY; y <= bottom; y += band) {
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.moveTo(left, y + band);
      ctx.lineTo(right, y + band);
      ctx.stroke();

      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(left, y + band * 0.27);
      ctx.lineTo(right, y + band * 0.27);
      ctx.moveTo(left, y + band * 0.73);
      ctx.lineTo(right, y + band * 0.73);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const startX = Math.floor(left / step) * step;
  const startY = Math.floor(top / step) * step;
  ctx.beginPath();
  for (let x = startX; x <= right; x += step) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let y = startY; y <= bottom; y += step) {
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawBackgroundImage(ctx: CanvasRenderingContext2D, background: PageBackground): void {
  if (!background.image) return;
  const rect = getBackgroundImageRect(background);
  if (!rect) return;
  const image = getCachedImage(background.image);
  if (!image) return;
  ctx.save();
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawStrokeObject(ctx: CanvasRenderingContext2D, object: StrokeObject): void {
  if (!object.points.length) return;
  ctx.save();
  ctx.globalAlpha = object.opacity;
  ctx.strokeStyle = object.color;
  ctx.fillStyle = object.color;
  ctx.lineWidth = object.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (object.points.length === 1) {
    ctx.beginPath();
    ctx.arc(object.points[0].x, object.points[0].y, object.width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(object.points[0].x, object.points[0].y);
    for (let index = 1; index < object.points.length; index += 1) {
      ctx.lineTo(object.points[index].x, object.points[index].y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  size: number,
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 7;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - Math.cos(angle - spread) * size,
    to.y - Math.sin(angle - spread) * size,
  );
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - Math.cos(angle + spread) * size,
    to.y - Math.sin(angle + spread) * size,
  );
  ctx.stroke();
}

function drawShapeObject(ctx: CanvasRenderingContext2D, object: ShapeObject): void {
  ctx.save();
  ctx.strokeStyle = object.stroke;
  ctx.fillStyle = object.fill ?? 'transparent';
  ctx.lineWidth = object.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (object.shape === 'line' || object.shape === 'arrow') {
    const start = { x: object.x, y: object.y };
    const end = { x: object.x + object.width, y: object.y + object.height };
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    if (object.shape === 'arrow') {
      drawArrowHead(ctx, start, end, Math.max(14, object.strokeWidth * 3.5));
    }
    ctx.restore();
    return;
  }

  const width = Math.abs(object.width);
  const height = Math.abs(object.height);
  const centerX = object.x + object.width / 2;
  const centerY = object.y + object.height / 2;
  ctx.translate(centerX, centerY);
  ctx.rotate(object.rotation);

  ctx.beginPath();
  if (object.shape === 'rect') {
    ctx.rect(-width / 2, -height / 2, width, height);
  } else if (object.shape === 'ellipse') {
    ctx.ellipse(0, 0, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else {
    ctx.moveTo(0, -height / 2);
    ctx.lineTo(-width / 2, height / 2);
    ctx.lineTo(width / 2, height / 2);
    ctx.closePath();
  }
  if (object.fill) ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawTextObject(ctx: CanvasRenderingContext2D, object: TextObject): void {
  if (!object.text) return;
  const size = measureTextSize(object);
  const lines = textLines(object);
  const lineHeight = object.fontSize * 1.25;
  ctx.save();
  ctx.fillStyle = object.color;
  ctx.font = textFont(object);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.translate(object.x + size.width / 2, object.y + size.height / 2);
  ctx.rotate(object.rotation);
  ctx.translate(-size.width / 2, -size.height / 2);
  lines.forEach((line, index) => {
    ctx.fillText(line, 0, index * lineHeight);
  });
  ctx.restore();
}

function drawImageObject(ctx: CanvasRenderingContext2D, object: ImageObject): void {
  const image = getCachedImage(object.src);
  ctx.save();
  ctx.translate(object.x + object.width / 2, object.y + object.height / 2);
  ctx.rotate(object.rotation);
  if (image) {
    ctx.drawImage(image, -object.width / 2, -object.height / 2, object.width, object.height);
  } else {
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.fillRect(-object.width / 2, -object.height / 2, object.width, object.height);
    ctx.strokeRect(-object.width / 2, -object.height / 2, object.width, object.height);
  }
  ctx.restore();
}

export function drawObject(ctx: CanvasRenderingContext2D, object: BoardObject): void {
  if (object.type === 'stroke') drawStrokeObject(ctx, object);
  else if (object.type === 'shape') drawShapeObject(ctx, object);
  else if (object.type === 'text') drawTextObject(ctx, object);
  else drawImageObject(ctx, object);
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  page: WhiteboardPage,
  options: DrawSceneOptions,
): void {
  const { width, height, dpr, viewport, transparent } = options;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!transparent) {
    ctx.fillStyle = page.background.color;
    ctx.fillRect(0, 0, width, height);
  }

  const visible: Bounds = {
    x: -viewport.x / viewport.scale,
    y: -viewport.y / viewport.scale,
    width: width / viewport.scale,
    height: height / viewport.scale,
  };

  ctx.save();
  ctx.setTransform(
    dpr * viewport.scale,
    0,
    0,
    dpr * viewport.scale,
    dpr * viewport.x,
    dpr * viewport.y,
  );
  if (!transparent) {
    drawPattern(ctx, page.background, visible);
    drawBackgroundImage(ctx, page.background);
  }
  for (const object of page.objects) {
    drawObject(ctx, object);
  }
  ctx.restore();
}

export function drawRuler(
  ctx: CanvasRenderingContext2D,
  ruler: RulerState,
  options: DrawSceneOptions,
): void {
  const { dpr, viewport } = options;
  ctx.save();
  ctx.setTransform(
    dpr * viewport.scale,
    0,
    0,
    dpr * viewport.scale,
    dpr * viewport.x,
    dpr * viewport.y,
  );
  ctx.translate(ruler.centerX, ruler.centerY);
  ctx.rotate(ruler.angle);

  const halfLength = ruler.length / 2;
  const halfThickness = ruler.thickness / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  roundedRectPath(
    ctx,
    -halfLength,
    -halfThickness,
    ruler.length,
    ruler.thickness,
    16,
  );
  ctx.fillStyle = 'rgba(253, 224, 71, 0.88)';
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 3;
  roundedRectPath(
    ctx,
    -halfLength,
    -halfThickness,
    ruler.length,
    ruler.thickness,
    16,
  );
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2.2;
  const tickStep = 20;
  const tickCount = Math.floor(ruler.length / tickStep);
  for (let index = 0; index <= tickCount; index += 1) {
    const x = -halfLength + index * tickStep;
    const isMajor = index % 5 === 0;
    const tickLength = isMajor ? 26 : 14;
    ctx.beginPath();
    ctx.moveTo(x, -halfThickness + 2);
    ctx.lineTo(x, -halfThickness + tickLength);
    ctx.stroke();
  }
  ctx.fillStyle = '#78350f';
  ctx.font = `700 ${Math.max(12, ruler.thickness * 0.22)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let index = 0; index <= tickCount; index += 5) {
    const x = -halfLength + index * tickStep;
    ctx.fillText(String(index / 5), x, -halfThickness + 32);
  }
  ctx.restore();

  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -halfThickness);
  ctx.lineTo(0, -halfThickness - 34);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -halfThickness - 34, 15, 0, Math.PI * 2);
  ctx.fillStyle = '#f59e0b';
  ctx.fill();
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.restore();
}

export async function renderPageToDataUrl(
  page: WhiteboardPage,
  options?: { scale?: number },
): Promise<string> {
  await preloadPageImages(page);
  const bounds = getPageContentBounds(page);
  let rect: Bounds;
  if (bounds) {
    rect = expandBounds(bounds, 80);
  } else {
    rect = { x: -800, y: -500, width: 1600, height: 1000 };
  }
  const minWidth = 1200;
  const minHeight = 800;
  if (rect.width < minWidth) {
    rect = {
      ...rect,
      x: rect.x - (minWidth - rect.width) / 2,
      width: minWidth,
    };
  }
  if (rect.height < minHeight) {
    rect = {
      ...rect,
      y: rect.y - (minHeight - rect.height) / 2,
      height: minHeight,
    };
  }

  const maxSide = 4096;
  const baseScale = options?.scale ?? 2;
  const scale = Math.min(baseScale, maxSide / Math.max(rect.width, rect.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(rect.width * scale));
  canvas.height = Math.max(1, Math.round(rect.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('errors.canvasUnavailable'));
  drawScene(context, page, {
    width: canvas.width,
    height: canvas.height,
    dpr: 1,
    viewport: {
      x: -rect.x * scale,
      y: -rect.y * scale,
      scale,
    },
  });
  return canvas.toDataURL('image/png');
}

export function waitForCachedImage(src: string): Promise<HTMLImageElement | undefined> {
  const cached = getCachedImage(src);
  if (cached) return Promise.resolve(cached);
  return loadCachedImage(src).catch(() => undefined);
}

function drawInstrumentHandle(
  ctx: CanvasRenderingContext2D,
  point: { x: number; y: number },
  kind: 'rotate' | 'scale' | 'close',
): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(point.x, point.y, 14, 0, Math.PI * 2);
  ctx.fillStyle = kind === 'close' ? '#fee2e2' : '#ffffff';
  ctx.fill();
  ctx.strokeStyle = kind === 'close' ? '#dc2626' : kind === 'scale' ? '#2563eb' : '#7c3aed';
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  if (kind === 'close') {
    ctx.moveTo(point.x - 5, point.y - 5);
    ctx.lineTo(point.x + 5, point.y + 5);
    ctx.moveTo(point.x + 5, point.y - 5);
    ctx.lineTo(point.x - 5, point.y + 5);
  } else if (kind === 'scale') {
    ctx.moveTo(point.x - 6, point.y + 6);
    ctx.lineTo(point.x + 6, point.y - 6);
    ctx.moveTo(point.x - 1, point.y - 6);
    ctx.lineTo(point.x + 6, point.y - 6);
    ctx.lineTo(point.x + 6, point.y + 1);
    ctx.moveTo(point.x - 6, point.y - 1);
    ctx.lineTo(point.x - 6, point.y + 6);
    ctx.lineTo(point.x + 1, point.y + 6);
  } else {
    ctx.arc(point.x, point.y, 7, 0.6, Math.PI * 1.9);
    ctx.moveTo(point.x + 6, point.y + 5);
    ctx.lineTo(point.x + 9, point.y - 1);
    ctx.moveTo(point.x + 6, point.y + 5);
    ctx.lineTo(point.x + 1, point.y + 8);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawGeometryInstrument(
  ctx: CanvasRenderingContext2D,
  instrument: GeometryInstrument,
  options: DrawSceneOptions,
  showHandles = false,
): void {
  const { dpr, viewport } = options;
  const scale = Math.max(0.35, instrument.scale);
  ctx.save();
  ctx.setTransform(
    dpr * viewport.scale,
    0,
    0,
    dpr * viewport.scale,
    dpr * viewport.x,
    dpr * viewport.y,
  );
  ctx.translate(instrument.x, instrument.y);
  ctx.rotate(instrument.rotation);

  if (instrument.kind === 'ruler') {
    const halfLength = 270 * scale;
    const halfThickness = 38 * scale;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;
    roundedRectPath(ctx, -halfLength, -halfThickness, halfLength * 2, halfThickness * 2, 14);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.84)';
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2.5;
    roundedRectPath(ctx, -halfLength, -halfThickness, halfLength * 2, halfThickness * 2, 14);
    ctx.stroke();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.8;
    const isInch = instrument.rulerUnit === 'inch';
    const minorPerUnit = isInch ? 8 : 10;
    const unitStep = isInch ? (40 * scale) / 2.54 : 40 * scale;
    const step = unitStep / minorPerUnit;
    const count = Math.max(1, Math.floor((halfLength * 2) / step));
    const majorEvery = minorPerUnit;
    const mediumEvery = isInch ? 4 : 5;
    for (let index = 0; index <= count; index += 1) {
      const x = -halfLength + index * step;
      const major = index % majorEvery === 0;
      const medium = index % mediumEvery === 0;
      ctx.beginPath();
      ctx.moveTo(x, -halfThickness + 2);
      ctx.lineTo(
        x,
        -halfThickness + (major ? 24 : medium ? 17 : 10) * scale,
      );
      ctx.stroke();
    }
    if (scale >= 0.6) {
      ctx.fillStyle = '#78350f';
      ctx.font = `700 ${Math.max(9, 12 * scale)}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let index = 0; index <= count; index += majorEvery) {
        ctx.fillText(String(index / majorEvery), -halfLength + index * step, 10 * scale);
      }
    }
  } else if (instrument.kind === 'setsquare') {
    const geometry = getSetsquareGeometry(instrument);
    const vertices = geometry.vertices;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    ctx.moveTo(vertices[0].x, vertices[0].y);
    ctx.lineTo(vertices[1].x, vertices[1].y);
    ctx.lineTo(vertices[2].x, vertices[2].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(147, 197, 253, 0.62)';
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    const innerVertices = geometry.innerVertices;
    ctx.beginPath();
    ctx.moveTo(innerVertices[0].x, innerVertices[0].y);
    ctx.lineTo(innerVertices[1].x, innerVertices[1].y);
    ctx.lineTo(innerVertices[2].x, innerVertices[2].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 1.6;
    const tick = 24 * scale;
    const verticalTicks = Math.floor((geometry.bottom - geometry.top) / tick);
    for (let index = 1; index <= verticalTicks; index += 1) {
      const y = geometry.bottom - index * tick;
      const length = index % 5 === 0 ? 22 * scale : 12 * scale;
      ctx.beginPath();
      ctx.moveTo(geometry.left, y);
      ctx.lineTo(geometry.left + length, y);
      ctx.stroke();
    }
    const horizontalTicks = Math.floor((geometry.right - geometry.left) / tick);
    for (let index = 1; index <= horizontalTicks; index += 1) {
      const x = geometry.left + index * tick;
      const length = index % 5 === 0 ? 22 * scale : 12 * scale;
      ctx.beginPath();
      ctx.moveTo(x, geometry.bottom);
      ctx.lineTo(x, geometry.bottom - length);
      ctx.stroke();
    }
    if (scale >= 0.6) {
      ctx.fillStyle = '#1e3a8a';
      ctx.font = `700 ${Math.max(9, 12 * scale)}px Arial, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        instrument.setsquareAngle === '30' ? '30°' : '45°',
        geometry.right - 14 * scale,
        geometry.bottom - 12 * scale,
      );
    }
  } else if (instrument.kind === 'protractor') {
    const geometry = getProtractorGeometry(instrument);
    const { radius, halfBaseline, full } = geometry;
    const totalDegrees = full ? 360 : 180;
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    if (full) ctx.arc(0, 0, radius, 0, Math.PI * 2);
    else ctx.arc(0, 0, radius, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(167, 243, 208, 0.5)';
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#047857';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-halfBaseline, 0);
    ctx.lineTo(halfBaseline, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(4, 120, 87, 0.75)';
    ctx.lineWidth = 1.5;
    for (let degree = 0; degree <= totalDegrees; degree += 10) {
      const angle = Math.PI + (degree * Math.PI) / 180;
      const major = degree % 30 === 0;
      const inner = radius - (major ? 28 : 15) * scale;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      ctx.stroke();
    }
    ctx.beginPath();
    if (full) ctx.arc(0, 0, radius - 44 * scale, 0, Math.PI * 2);
    else ctx.arc(0, 0, radius - 44 * scale, Math.PI, Math.PI * 2);
    ctx.stroke();
    if (scale >= 0.6) {
      ctx.fillStyle = '#065f46';
      ctx.font = `700 ${Math.max(8, 10 * scale)}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const maxLabel = full ? totalDegrees - 30 : totalDegrees;
      for (let degree = 0; degree <= maxLabel; degree += 30) {
        const angle = Math.PI + (degree * Math.PI) / 180;
        const labelRadius = radius - 62 * scale;
        ctx.fillText(String(degree), Math.cos(angle) * labelRadius, Math.sin(angle) * labelRadius);
      }
    }
  } else {
    const opening = Math.max(24, instrument.opening);
    const hingeY = -Math.max(70, opening * 0.78);
    ctx.save();
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = 'rgba(124, 58, 237, 0.35)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, opening, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#6d28d9';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, hingeY);
    ctx.lineTo(0, 0);
    ctx.moveTo(0, hingeY);
    ctx.lineTo(opening, 0);
    ctx.stroke();
    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.arc(0, hingeY, 14 * Math.max(0.7, Math.min(1.3, scale)), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    const pencilDown = instrument.pencilDown !== false;
    ctx.fillStyle = pencilDown ? '#f97316' : '#ffffff';
    ctx.strokeStyle = pencilDown ? '#c2410c' : '#7c3aed';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(opening, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  if (showHandles) {
    const handles = getInstrumentHandles(instrument);
    ctx.save();
    ctx.setTransform(
      dpr * viewport.scale,
      0,
      0,
      dpr * viewport.scale,
      dpr * viewport.x,
      dpr * viewport.y,
    );
    drawInstrumentHandle(ctx, handles.rotate, 'rotate');
    drawInstrumentHandle(ctx, handles.scale, 'scale');
    drawInstrumentHandle(ctx, handles.close, 'close');
    ctx.restore();
  }
}

export function drawGeometryInstruments(
  ctx: CanvasRenderingContext2D,
  instruments: GeometryInstrument[],
  options: DrawSceneOptions,
  showHandlesFor: string | null = null,
): void {
  for (const instrument of instruments) {
    drawGeometryInstrument(ctx, instrument, options, instrument.id === showHandlesFor);
  }
}
