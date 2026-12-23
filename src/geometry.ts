import {
  BASE_PAGE_HEIGHT,
  BASE_PAGE_WIDTH,
  createId,
  fontStack,
} from './constants';
import type {
  BoardObject,
  Bounds,
  GeometryInstrument,
  ImageObject,
  PageBackground,
  Point,
  ShapeObject,
  StrokeObject,
  TextObject,
  Viewport,
  WhiteboardPage,
} from './types';

let measureContext: CanvasRenderingContext2D | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext) return measureContext;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  measureContext = canvas.getContext('2d');
  return measureContext;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function rotatePoint(point: Point, center: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function screenToWorld(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.scale,
    y: (point.y - viewport.y) / viewport.scale,
  };
}

export function worldToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.scale + viewport.x,
    y: point.y * viewport.scale + viewport.y,
  };
}

export function normalizeBounds(a: Point, b: Point): Bounds {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

export function boundsContainPoint(bounds: Bounds, point: Point): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function unionBounds(list: Bounds[]): Bounds | null {
  if (!list.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const bounds of list) {
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function expandBounds(bounds: Bounds, margin: number): Bounds {
  return {
    x: bounds.x - margin,
    y: bounds.y - margin,
    width: bounds.width + margin * 2,
    height: bounds.height + margin * 2,
  };
}

export function textLines(object: TextObject): string[] {
  const text = object.fontFamily === 'uppercase' ? object.text.toUpperCase() : object.text;
  return text.split('\n');
}

export function textFont(object: Pick<TextObject, 'fontSize' | 'fontFamily'>): string {
  return `600 ${object.fontSize}px ${fontStack(object.fontFamily)}`;
}

export function measureTextSize(object: TextObject): { width: number; height: number } {
  const lines = textLines(object);
  const lineHeight = object.fontSize * 1.25;
  const ctx = getMeasureContext();
  let width = 0;
  if (ctx) {
    ctx.font = textFont(object);
    for (const line of lines) {
      width = Math.max(width, ctx.measureText(line || ' ').width);
    }
  } else {
    width = Math.max(...lines.map((line) => Math.max(1, line.length) * object.fontSize * 0.55));
  }
  return {
    width: Math.max(8, width),
    height: Math.max(lineHeight, lines.length * lineHeight),
  };
}

export function getBackgroundImageRect(background: PageBackground): Bounds | null {
  if (!background.image || !background.imageWidth || !background.imageHeight) return null;
  const factor = Math.min(
    BASE_PAGE_WIDTH / background.imageWidth,
    BASE_PAGE_HEIGHT / background.imageHeight,
  );
  const width = background.imageWidth * factor;
  const height = background.imageHeight * factor;
  return { x: -width / 2, y: -height / 2, width, height };
}

function getLocalRect(object: BoardObject): Bounds | null {
  if (object.type === 'shape' && object.shape !== 'line' && object.shape !== 'arrow') {
    return {
      x: object.x,
      y: object.y,
      width: Math.abs(object.width),
      height: Math.abs(object.height),
    };
  }
  if (object.type === 'text') {
    const size = measureTextSize(object);
    return { x: object.x, y: object.y, width: size.width, height: size.height };
  }
  if (object.type === 'image') {
    return {
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
    };
  }
  return null;
}

export function getObjectBounds(object: BoardObject): Bounds {
  if (object.type === 'stroke') {
    if (!object.points.length) return { x: 0, y: 0, width: 0, height: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of object.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const pad = object.width / 2;
    return {
      x: minX - pad,
      y: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    };
  }

  if (object.type === 'shape' && (object.shape === 'line' || object.shape === 'arrow')) {
    const a = { x: object.x, y: object.y };
    const b = { x: object.x + object.width, y: object.y + object.height };
    const bounds = normalizeBounds(a, b);
    const pad = object.strokeWidth / 2;
    return {
      x: bounds.x - pad,
      y: bounds.y - pad,
      width: bounds.width + pad * 2,
      height: bounds.height + pad * 2,
    };
  }

  const rect = getLocalRect(object);
  if (!rect) return { x: 0, y: 0, width: 0, height: 0 };
  const rotation =
    object.type === 'shape' || object.type === 'text' || object.type === 'image'
      ? object.rotation
      : 0;
  if (!rotation) return rect;

  const center = {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
  const corners = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ].map((corner) => rotatePoint(corner, center, rotation));
  return unionBounds(
    corners.map((corner) => ({ x: corner.x, y: corner.y, width: 0, height: 0 })),
  ) as Bounds;
}

export function getObjectCenter(object: BoardObject): Point {
  const bounds = getObjectBounds(object);
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
}

export function getObjectsBounds(objects: BoardObject[]): Bounds | null {
  return unionBounds(objects.map(getObjectBounds));
}

export function getPageContentBounds(page: WhiteboardPage): Bounds | null {
  const bounds: Bounds[] = page.objects.map(getObjectBounds);
  const imageRect = getBackgroundImageRect(page.background);
  if (imageRect) bounds.push(imageRect);
  return unionBounds(bounds);
}

export function distancePointToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(point, a);
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  const projection = { x: a.x + t * dx, y: a.y + t * dy };
  return distance(point, projection);
}

function pointInTriangle(point: Point, a: Point, b: Point, c: Point): boolean {
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (area === 0) return false;
  const d1 = (point.x - b.x) * (a.y - b.y) - (a.x - b.x) * (point.y - b.y);
  const d2 = (point.x - c.x) * (b.y - c.y) - (b.x - c.x) * (point.y - c.y);
  const d3 = (point.x - a.x) * (c.y - a.y) - (c.x - a.x) * (point.y - a.y);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function toLocalPoint(object: ShapeObject | TextObject | ImageObject, point: Point): Point {
  const rect = getLocalRect(object);
  if (!rect) return point;
  const center = {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
  const rotation = object.rotation ?? 0;
  if (!rotation) return point;
  return rotatePoint(point, center, -rotation);
}

function hitTestStroke(object: StrokeObject, point: Point, tolerance: number): boolean {
  const threshold = object.width / 2 + tolerance;
  if (object.points.length === 1) {
    return distance(point, object.points[0]) <= threshold;
  }
  for (let index = 1; index < object.points.length; index += 1) {
    if (
      distancePointToSegment(point, object.points[index - 1], object.points[index]) <=
      threshold
    ) {
      return true;
    }
  }
  return false;
}

function hitTestShape(object: ShapeObject, point: Point, tolerance: number): boolean {
  if (object.shape === 'line' || object.shape === 'arrow') {
    const a = { x: object.x, y: object.y };
    const b = { x: object.x + object.width, y: object.y + object.height };
    return (
      distancePointToSegment(point, a, b) <= object.strokeWidth / 2 + tolerance
    );
  }

  const local = toLocalPoint(object, point);
  const x = Math.min(object.x, object.x + object.width);
  const y = Math.min(object.y, object.y + object.height);
  const width = Math.abs(object.width);
  const height = Math.abs(object.height);
  const strokeThreshold = object.strokeWidth / 2 + tolerance;

  if (object.shape === 'rect') {
    const inside =
      local.x >= x - tolerance &&
      local.x <= x + width + tolerance &&
      local.y >= y - tolerance &&
      local.y <= y + height + tolerance;
    if (!inside) return false;
    if (object.fill) {
      return (
        local.x >= x - tolerance &&
        local.x <= x + width + tolerance &&
        local.y >= y - tolerance &&
        local.y <= y + height + tolerance
      );
    }
    const nearVertical =
      Math.min(Math.abs(local.x - x), Math.abs(local.x - (x + width))) <=
        strokeThreshold && local.y >= y - tolerance && local.y <= y + height + tolerance;
    const nearHorizontal =
      Math.min(Math.abs(local.y - y), Math.abs(local.y - (y + height))) <=
        strokeThreshold && local.x >= x - tolerance && local.x <= x + width + tolerance;
    return nearVertical || nearHorizontal;
  }

  const cx = x + width / 2;
  const cy = y + height / 2;
  const rx = Math.max(width / 2, 0.01);
  const ry = Math.max(height / 2, 0.01);

  if (object.shape === 'ellipse') {
    const normalized = ((local.x - cx) / rx) ** 2 + ((local.y - cy) / ry) ** 2;
    if (object.fill) {
      const expanded =
        ((local.x - cx) / (rx + tolerance)) ** 2 + ((local.y - cy) / (ry + tolerance)) ** 2;
      if (expanded <= 1) return true;
    }
    const radial = Math.abs(Math.sqrt(normalized) - 1) * Math.min(rx, ry);
    return radial <= strokeThreshold + tolerance;
  }

  const top = { x: cx, y };
  const left = { x, y: y + height };
  const right = { x: x + width, y: y + height };
  if (object.fill && pointInTriangle(local, top, left, right)) return true;
  return (
    distancePointToSegment(local, top, left) <= strokeThreshold ||
    distancePointToSegment(local, left, right) <= strokeThreshold ||
    distancePointToSegment(local, right, top) <= strokeThreshold
  );
}

export function hitTestObject(object: BoardObject, point: Point, tolerance = 0): boolean {
  if (object.type === 'stroke') return hitTestStroke(object, point, tolerance);
  if (object.type === 'shape') return hitTestShape(object, point, tolerance);

  const local = toLocalPoint(object, point);
  const rect = getLocalRect(object);
  if (!rect) return false;
  return (
    local.x >= rect.x - tolerance &&
    local.x <= rect.x + rect.width + tolerance &&
    local.y >= rect.y - tolerance &&
    local.y <= rect.y + rect.height + tolerance
  );
}

export function findTopObjectAt(
  objects: BoardObject[],
  point: Point,
  tolerance = 0,
): BoardObject | null {
  for (let index = objects.length - 1; index >= 0; index -= 1) {
    if (hitTestObject(objects[index], point, tolerance)) return objects[index];
  }
  return null;
}

export function translateObject(object: BoardObject, dx: number, dy: number): BoardObject {
  if (object.type === 'stroke') {
    return {
      ...object,
      points: object.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
    };
  }
  return { ...object, x: object.x + dx, y: object.y + dy };
}

export function scaleObject(
  object: BoardObject,
  anchor: Point,
  sx: number,
  sy: number,
): BoardObject {
  const scalePoint = (point: Point): Point => ({
    x: anchor.x + (point.x - anchor.x) * sx,
    y: anchor.y + (point.y - anchor.y) * sy,
  });

  if (object.type === 'stroke') {
    return {
      ...object,
      points: object.points.map(scalePoint),
    };
  }

  if (object.type === 'shape' && (object.shape === 'line' || object.shape === 'arrow')) {
    const start = scalePoint({ x: object.x, y: object.y });
    const end = scalePoint({ x: object.x + object.width, y: object.y + object.height });
    return {
      ...object,
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
    };
  }

  if (object.type === 'text') {
    const size = measureTextSize(object);
    const center = scalePoint({ x: object.x + size.width / 2, y: object.y + size.height / 2 });
    const factor = Math.sqrt(Math.abs(sx * sy));
    const fontSize = Math.max(10, object.fontSize * factor);
    const next = { ...object, fontSize };
    const nextSize = measureTextSize(next);
    return {
      ...next,
      x: center.x - nextSize.width / 2,
      y: center.y - nextSize.height / 2,
    };
  }

  if (object.type === 'image') {
    const center = scalePoint({
      x: object.x + object.width / 2,
      y: object.y + object.height / 2,
    });
    const width = Math.max(24, object.width * Math.abs(sx));
    const height = Math.max(24, object.height * Math.abs(sy));
    return {
      ...object,
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
    };
  }

  const center = scalePoint({
    x: object.x + object.width / 2,
    y: object.y + object.height / 2,
  });
  const width = Math.max(4, Math.abs(object.width * sx));
  const height = Math.max(4, Math.abs(object.height * sy));
  return {
    ...object,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
  };
}

export function rotateObject(object: BoardObject, pivot: Point, angle: number): BoardObject {
  if (object.type === 'stroke') {
    return {
      ...object,
      points: object.points.map((point) => rotatePoint(point, pivot, angle)),
    };
  }

  if (object.type === 'shape' && (object.shape === 'line' || object.shape === 'arrow')) {
    const start = rotatePoint({ x: object.x, y: object.y }, pivot, angle);
    const end = rotatePoint(
      { x: object.x + object.width, y: object.y + object.height },
      pivot,
      angle,
    );
    return {
      ...object,
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
    };
  }

  const size =
    object.type === 'text'
      ? measureTextSize(object)
      : { width: object.width, height: object.height };
  const center = rotatePoint(
    { x: object.x + size.width / 2, y: object.y + size.height / 2 },
    pivot,
    angle,
  );
  return {
    ...object,
    x: center.x - size.width / 2,
    y: center.y - size.height / 2,
    rotation: object.rotation + angle,
  };
}

export function cloneObject(object: BoardObject, offsetX = 0, offsetY = 0): BoardObject {
  const id = createId(object.type);
  if (object.type === 'stroke') {
    return {
      ...object,
      id,
      points: object.points.map((point) => ({
        x: point.x + offsetX,
        y: point.y + offsetY,
      })),
    };
  }
  return {
    ...object,
    id,
    x: object.x + offsetX,
    y: object.y + offsetY,
  };
}

export function cloneObjectsWithNewIds(objects: BoardObject[], offsetX = 0, offsetY = 0) {
  return objects.map((object) => cloneObject(object, offsetX, offsetY));
}

export function eraseObjectAt(
  object: BoardObject,
  point: Point,
  radius: number,
): BoardObject[] | null {
  if (object.type === 'stroke') {
    const threshold = radius + object.width / 2;
    const keptRuns: Point[][] = [];
    let current: Point[] = [];
    let removedAny = false;

    for (const strokePoint of object.points) {
      if (distance(strokePoint, point) <= threshold) {
        removedAny = true;
        if (current.length) {
          keptRuns.push(current);
          current = [];
        }
      } else {
        current.push(strokePoint);
      }
    }
    if (current.length) keptRuns.push(current);
    if (!removedAny) return null;
    if (!keptRuns.length) return [];
    return keptRuns.map((points, index) =>
      index === 0
        ? { ...object, points }
        : { ...object, id: createId('stroke'), points },
    );
  }

  if (!hitTestObject(object, point, radius)) return null;
  return [];
}

export function projectPointOnRulerEdge(point: Point, ruler: {
  centerX: number;
  centerY: number;
  length: number;
  thickness: number;
  angle: number;
}): { point: Point; distance: number } {
  const cos = Math.cos(-ruler.angle);
  const sin = Math.sin(-ruler.angle);
  const dx = point.x - ruler.centerX;
  const dy = point.y - ruler.centerY;
  const localX = dx * cos - dy * sin;
  const edgeY = -ruler.thickness / 2;
  const clampedX = Math.max(-ruler.length / 2, Math.min(ruler.length / 2, localX));
  const localPoint = { x: clampedX, y: edgeY };
  const worldCos = Math.cos(ruler.angle);
  const worldSin = Math.sin(ruler.angle);
  const worldPoint = {
    x: ruler.centerX + localPoint.x * worldCos - localPoint.y * worldSin,
    y: ruler.centerY + localPoint.x * worldSin + localPoint.y * worldCos,
  };
  return {
    point: worldPoint,
    distance: distance(point, worldPoint),
  };
}

export function rulerHitTest(
  point: Point,
  ruler: {
    centerX: number;
    centerY: number;
    length: number;
    thickness: number;
    angle: number;
  },
  padding = 0,
): 'body' | 'rotate' | null {
  const cos = Math.cos(-ruler.angle);
  const sin = Math.sin(-ruler.angle);
  const dx = point.x - ruler.centerX;
  const dy = point.y - ruler.centerY;
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const rotateY = -ruler.thickness / 2 - 34;
  if (Math.hypot(localX, localY - rotateY) <= 22 + padding) return 'rotate';

  if (
    Math.abs(localX) <= ruler.length / 2 + padding &&
    Math.abs(localY) <= ruler.thickness / 2 + padding
  ) {
    return 'body';
  }
  return null;
}

export function getRulerRotateHandleWorld(ruler: {
  centerX: number;
  centerY: number;
  length: number;
  thickness: number;
  angle: number;
}): Point {
  const localY = -ruler.thickness / 2 - 34;
  const cos = Math.cos(ruler.angle);
  const sin = Math.sin(ruler.angle);
  return {
    x: ruler.centerX - localY * sin,
    y: ruler.centerY + localY * cos,
  };
}

export function getRulerEndpoints(ruler: {
  centerX: number;
  centerY: number;
  length: number;
  thickness: number;
  angle: number;
}): { a: Point; b: Point } {
  const half = ruler.length / 2;
  const cos = Math.cos(ruler.angle);
  const sin = Math.sin(ruler.angle);
  const edge = -ruler.thickness / 2;
  return {
    a: {
      x: ruler.centerX - half * cos - edge * sin,
      y: ruler.centerY - half * sin + edge * cos,
    },
    b: {
      x: ruler.centerX + half * cos - edge * sin,
      y: ruler.centerY + half * sin + edge * cos,
    },
  };
}

export type InstrumentPart = 'body' | 'edge' | 'rotate' | 'scale' | 'opening' | 'close';

export interface InstrumentHandles {
  rotate: Point;
  scale: Point;
  close: Point;
  opening?: Point;
}

function instrumentLocalToWorld(instrument: GeometryInstrument, local: Point): Point {
  const cos = Math.cos(instrument.rotation);
  const sin = Math.sin(instrument.rotation);
  return {
    x: instrument.x + local.x * cos - local.y * sin,
    y: instrument.y + local.x * sin + local.y * cos,
  };
}

function instrumentWorldToLocal(instrument: GeometryInstrument, world: Point): Point {
  const cos = Math.cos(-instrument.rotation);
  const sin = Math.sin(-instrument.rotation);
  const dx = world.x - instrument.x;
  const dy = world.y - instrument.y;
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

export function getProtractorGeometry(instrument: GeometryInstrument): {
  radius: number;
  halfBaseline: number;
  top: number;
  bottom: number;
  full: boolean;
} {
  const scale = Math.max(0.35, instrument.scale);
  const full = instrument.protractorMode === 'full';
  const radius = 230 * scale;
  return {
    radius,
    halfBaseline: 240 * scale,
    top: -radius,
    bottom: full ? radius : 20 * scale,
    full,
  };
}

export function getSetsquareGeometry(instrument: GeometryInstrument): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  vertices: Point[];
  innerVertices: Point[];
} {
  const scale = Math.max(0.35, instrument.scale);
  const left = -150 * scale;
  const right = 160 * scale;
  const bottom = 160 * scale;
  const width = right - left;
  const angle = instrument.setsquareAngle === '30' ? Math.PI / 6 : Math.PI / 4;
  const height = width * Math.tan(angle);
  const top = bottom - height;
  const vertices = [
    { x: left, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ];
  const inset = 40 * scale;
  const hypotenuse = Math.hypot(width, height);
  const innerVertices = [
    {
      x: left + inset,
      y: top + (inset * (height + hypotenuse)) / width,
    },
    {
      x: left + inset,
      y: bottom - inset,
    },
    {
      x: right - (inset * (hypotenuse + width)) / height,
      y: bottom - inset,
    },
  ];
  return {
    left,
    right,
    top,
    bottom,
    vertices,
    innerVertices,
  };
}

export function projectPointOnProtractorArc(
  instrument: GeometryInstrument,
  point: Point,
): { point: Point; angle: number; distance: number } {
  const { radius, full } = getProtractorGeometry(instrument);
  const local = instrumentWorldToLocal(instrument, point);
  let angle = Math.atan2(local.y, local.x);
  if (!full && local.y > 0) {
    angle = local.x >= 0 ? 0 : Math.PI;
  }
  const projectedLocal = {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
  const projected = instrumentLocalToWorld(instrument, projectedLocal);
  return { point: projected, angle, distance: distance(point, projected) };
}

export function getInstrumentHandles(instrument: GeometryInstrument): InstrumentHandles {
  const scale = Math.max(0.35, instrument.scale);
  if (instrument.kind === 'compass') {
    const hingeY = -Math.max(70, instrument.opening * 0.78);
    return {
      rotate: instrumentLocalToWorld(instrument, { x: 0, y: hingeY - 34 }),
      opening: instrumentLocalToWorld(instrument, { x: instrument.opening, y: 0 }),
      scale: instrumentLocalToWorld(instrument, { x: 0, y: 0 }),
      close: instrumentLocalToWorld(instrument, { x: -42, y: hingeY - 34 }),
    };
  }
  let halfWidth = 270 * scale;
  let top = -38 * scale;
  let bottom = 38 * scale;
  if (instrument.kind === 'setsquare') {
    const geometry = getSetsquareGeometry(instrument);
    halfWidth = Math.max(Math.abs(geometry.left), Math.abs(geometry.right));
    top = geometry.top;
    bottom = geometry.bottom;
  } else if (instrument.kind === 'protractor') {
    const geometry = getProtractorGeometry(instrument);
    halfWidth = geometry.halfBaseline;
    top = geometry.top;
    bottom = geometry.bottom;
  }
  return {
    rotate: instrumentLocalToWorld(instrument, {
      x: 0,
      y: top - 36,
    }),
    scale: instrumentLocalToWorld(instrument, {
      x: halfWidth + 24,
      y: bottom,
    }),
    close: instrumentLocalToWorld(instrument, {
      x: halfWidth + 24,
      y: top - 36,
    }),
  };
}

export function getInstrumentBounds(instrument: GeometryInstrument): Bounds {
  const scale = Math.max(0.35, instrument.scale);
  let halfWidth = 270 * scale;
  let top = -38 * scale;
  let bottom = 38 * scale;
  if (instrument.kind === 'setsquare') {
    const geometry = getSetsquareGeometry(instrument);
    halfWidth = Math.max(Math.abs(geometry.left), Math.abs(geometry.right));
    top = geometry.top;
    bottom = geometry.bottom;
  } else if (instrument.kind === 'protractor') {
    const geometry = getProtractorGeometry(instrument);
    halfWidth = geometry.halfBaseline;
    top = geometry.top;
    bottom = geometry.bottom;
  } else if (instrument.kind === 'compass') {
    halfWidth = Math.max(instrument.opening, 80);
    top = -Math.max(70, instrument.opening * 0.78);
    bottom = 0;
  }
  const corners = [
    { x: -halfWidth, y: top },
    { x: halfWidth, y: top },
    { x: halfWidth, y: bottom },
    { x: -halfWidth, y: bottom },
  ].map((point) => instrumentLocalToWorld(instrument, point));
  return unionBounds(
    corners.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })),
  ) as Bounds;
}

function nearestOnSegment(point: Point, a: Point, b: Point): { point: Point; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { point: a, distance: distance(point, a) };
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
  );
  const projected = { x: a.x + t * dx, y: a.y + t * dy };
  return { point: projected, distance: distance(point, projected) };
}

export function projectPointOnInstrumentEdge(
  instrument: GeometryInstrument,
  point: Point,
): { point: Point; distance: number } | null {
  const scale = Math.max(0.35, instrument.scale);
  const local = instrumentWorldToLocal(instrument, point);
  if (instrument.kind === 'ruler') {
    const edgeY = -38 * scale;
    const clampedX = Math.max(-270 * scale, Math.min(270 * scale, local.x));
    const projectedLocal = { x: clampedX, y: edgeY };
    const projected = instrumentLocalToWorld(instrument, projectedLocal);
    return { point: projected, distance: distance(point, projected) };
  }
  if (instrument.kind === 'setsquare') {
    const vertices = getSetsquareGeometry(instrument).vertices.map((vertex) =>
      instrumentLocalToWorld(instrument, vertex),
    );
    let best: { point: Point; distance: number } | null = null;
    for (let index = 0; index < vertices.length; index += 1) {
      const candidate = nearestOnSegment(
        point,
        vertices[index],
        vertices[(index + 1) % vertices.length],
      );
      if (!best || candidate.distance < best.distance) best = candidate;
    }
    return best;
  }
  if (instrument.kind === 'protractor') {
    const geometry = getProtractorGeometry(instrument);
    const arc = projectPointOnProtractorArc(instrument, point);
    if (geometry.full) return arc;
    const baseline = nearestOnSegment(
      point,
      instrumentLocalToWorld(instrument, { x: -geometry.halfBaseline, y: 0 }),
      instrumentLocalToWorld(instrument, { x: geometry.halfBaseline, y: 0 }),
    );
    return baseline.distance <= arc.distance ? baseline : arc;
  }
  const radial = Math.hypot(local.x, local.y);
  if (radial === 0) return null;
  const projectedLocal = {
    x: (local.x / radial) * instrument.opening,
    y: (local.y / radial) * instrument.opening,
  };
  const projected = instrumentLocalToWorld(instrument, projectedLocal);
  return { point: projected, distance: distance(point, projected) };
}

export function instrumentHitTest(
  instrument: GeometryInstrument,
  point: Point,
  padding = 0,
): InstrumentPart | null {
  const handles = getInstrumentHandles(instrument);
  const handleRadius = 18 + padding;
  if (distance(point, handles.close) <= handleRadius) return 'close';
  if (instrument.kind === 'compass' && distance(point, handles.scale) <= handleRadius) {
    return 'body';
  }
  if (handles.opening && distance(point, handles.opening) <= handleRadius) return 'opening';
  if (distance(point, handles.scale) <= handleRadius) return 'scale';
  if (distance(point, handles.rotate) <= handleRadius) return 'rotate';

  const edge = projectPointOnInstrumentEdge(instrument, point);
  const edgeThreshold = Math.max(12, 14 + padding);
  const scale = Math.max(0.35, instrument.scale);

  if (instrument.kind === 'compass') {
    if (edge && edge.distance <= edgeThreshold) return 'edge';
    const hinge = instrumentLocalToWorld(instrument, {
      x: 0,
      y: -Math.max(70, instrument.opening * 0.78),
    });
    const leg = nearestOnSegment(point, hinge, instrumentLocalToWorld(instrument, { x: 0, y: 0 }));
    if (leg.distance <= edgeThreshold) return 'body';
    return null;
  }

  const local = instrumentWorldToLocal(instrument, point);
  if (instrument.kind === 'ruler') {
    if (
      Math.abs(local.x) <= 270 * scale + padding + 4 &&
      Math.abs(local.y) <= 38 * scale + padding + 4
    ) {
      return edge && edge.distance <= edgeThreshold ? 'edge' : 'body';
    }
    return null;
  }
  if (instrument.kind === 'setsquare') {
    const { vertices } = getSetsquareGeometry(instrument);
    const inside = pointInTriangle(local, vertices[0], vertices[1], vertices[2]);
    if (inside || (edge && edge.distance <= padding + 4)) {
      return edge && edge.distance <= edgeThreshold ? 'edge' : 'body';
    }
    return null;
  }
  const geometry = getProtractorGeometry(instrument);
  const dx = local.x;
  const dy = local.y;
  const radial = Math.hypot(dx, dy);
  if (geometry.full) {
    if (radial <= geometry.radius + padding + 4) {
      return edge && edge.distance <= edgeThreshold ? 'edge' : 'body';
    }
    return null;
  }
  const inHalfDisk = dy <= 0 && radial <= geometry.radius + padding + 4;
  const inBase =
    dy > 0 &&
    dy <= 20 * scale + padding + 4 &&
    Math.abs(dx) <= geometry.halfBaseline + padding + 4;
  if (inHalfDisk || inBase) {
    return edge && edge.distance <= edgeThreshold ? 'edge' : 'body';
  }
  return null;
}

export function findTopInstrumentAt(
  instruments: GeometryInstrument[],
  point: Point,
  padding = 0,
): { instrument: GeometryInstrument; part: InstrumentPart } | null {
  for (let index = instruments.length - 1; index >= 0; index -= 1) {
    const part = instrumentHitTest(instruments[index], point, padding);
    if (part) return { instrument: instruments[index], part };
  }
  return null;
}

export function findSnapInstrument(
  instruments: GeometryInstrument[],
  point: Point,
  threshold: number,
): { instrument: GeometryInstrument; point: Point; distance: number } | null {
  let best: { instrument: GeometryInstrument; point: Point; distance: number } | null = null;
  for (let index = instruments.length - 1; index >= 0; index -= 1) {
    const instrument = instruments[index];
    const projected = projectPointOnInstrumentEdge(instrument, point);
    if (!projected || projected.distance > threshold) continue;
    if (!best || projected.distance < best.distance) {
      best = { instrument, point: projected.point, distance: projected.distance };
    }
  }
  return best;
}
