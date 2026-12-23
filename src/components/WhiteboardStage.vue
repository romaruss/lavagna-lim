<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { createId, fontStack } from '../constants';
import {
  boundsContainPoint,
  boundsIntersect,
  distance,
  findSnapInstrument,
  findTopInstrumentAt,
  findTopObjectAt,
  getObjectBounds,
  getInstrumentHandles,
  getPageContentBounds,
  getProtractorGeometry,
  normalizeBounds,
  projectPointOnInstrumentEdge,
  projectPointOnProtractorArc,
  rotateObject,
  scaleObject,
  screenToWorld,
  translateObject,
  worldToScreen,
  type InstrumentPart,
} from '../geometry';
import { loadCachedImage, preloadPageImages } from '../images';
import {
  drawGeometryInstruments,
  drawObject,
  drawScene,
} from '../render';
import type {
  BoardObject,
  Bounds,
  GeometryInstrument,
  ImageObject,
  Point,
  ShapeKind,
  ShapeObject,
  StrokeObject,
  TextFont,
  TextObject,
  Viewport,
  WhiteboardPage,
} from '../types';
import { useWhiteboardStore } from '../store';
import { t } from '../i18n';

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLE_IDS: HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

interface ActivePointer {
  x: number;
  y: number;
  type: string;
}

interface PinchInteraction {
  kind: 'pinch';
  startDist: number;
  startViewport: Viewport;
  worldAtStart: Point;
}

interface DrawInteraction {
  kind: 'draw';
  pointerId: number;
  startPoint: Point;
  lastPoint: Point;
  snapInstrument: GeometryInstrument | null;
  protractorArc: boolean;
}

interface EraseInteraction {
  kind: 'erase';
  pointerId: number;
  changed: boolean;
}

interface PanInteraction {
  kind: 'pan';
  pointerId: number;
  startScreen: Point;
  startViewport: Viewport;
}

interface ShapeInteraction {
  kind: 'shape';
  pointerId: number;
  start: Point;
  current: Point;
}

interface MarqueeInteraction {
  kind: 'marquee';
  pointerId: number;
  start: Point;
  current: Point;
  additive: boolean;
}

interface MoveInteraction {
  kind: 'move';
  pointerId: number;
  start: Point;
  originals: BoardObject[];
  started: boolean;
}

interface ScaleInteraction {
  kind: 'scale';
  pointerId: number;
  startPointer: Point;
  startBounds: Bounds;
  handle: HandleId;
  originals: BoardObject[];
  started: boolean;
}

interface RotateInteraction {
  kind: 'rotate';
  pointerId: number;
  startPointerAngle: number;
  pivot: Point;
  originals: BoardObject[];
  started: boolean;
}

interface InstrumentMoveInteraction {
  kind: 'instrument-move';
  pointerId: number;
  instrumentId: string;
  startWorld: Point;
  startX: number;
  startY: number;
}

interface InstrumentTransformInteraction {
  kind: 'instrument-transform';
  pointerId: number;
  instrumentId: string;
  part: 'rotate' | 'scale' | 'opening';
  startWorld: Point;
  startInstrument: GeometryInstrument;
}

interface CompassDrawInteraction {
  kind: 'compass-draw';
  pointerId: number;
  instrumentId: string;
  pivot: Point;
  radius: number;
  startRotation: number;
  startArcAngle: number;
  lastPointerAngle: number;
  sweep: number;
  drawnSweep: number;
  pencilDown: boolean;
}

interface CompassArmInteraction {
  kind: 'compass-arm';
  pointerId: number;
  instrumentId: string;
  startInstrument: GeometryInstrument;
  pivot: Point;
  radius: number;
  startArcAngle: number;
  startArcPoint: Point;
  lastPointerAngle: number;
  sweep: number;
  drawnSweep: number;
  mode: 'undecided' | 'opening' | 'draw';
  pencilDown: boolean;
}

type CompassInteraction = CompassDrawInteraction | CompassArmInteraction;

type Interaction =
  | PinchInteraction
  | DrawInteraction
  | EraseInteraction
  | PanInteraction
  | ShapeInteraction
  | MarqueeInteraction
  | MoveInteraction
  | ScaleInteraction
  | RotateInteraction
  | InstrumentMoveInteraction
  | InstrumentTransformInteraction
  | CompassDrawInteraction
  | CompassArmInteraction;

interface TextEditing {
  id: string | null;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  fontFamily: TextFont;
  rotation: number;
  text: string;
  original: TextObject | null;
}

const props = withDefaults(defineProps<{ transparent?: boolean }>(), {
  transparent: false,
});

const store = useWhiteboardStore();
const stageRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const textAreaRef = ref<HTMLTextAreaElement | null>(null);
const stageWidth = ref(1);
const stageHeight = ref(1);
const dpr = ref(1);
const viewport = reactive<Viewport>({ x: 0, y: 0, scale: 1 });
const panning = ref(false);
const textEditing = ref<TextEditing | null>(null);
const hoverInstrument = ref<{ id: string; part: InstrumentPart } | null>(null);
const optionsInstrumentId = ref<string | null>(null);

let initialized = false;
let rafId = 0;
let resizeObserver: ResizeObserver | null = null;
let interaction: Interaction | null = null;
let draftStroke: StrokeObject | null = null;
let draftShape: ShapeObject | null = null;
let marquee: { start: Point; current: Point; additive: boolean } | null = null;
let eraserCursor: Point | null = null;
const activePointers = new Map<number, ActivePointer>();

const zoomPercent = computed(() => Math.round(viewport.scale * 100));

const cursor = computed(() => {
  if (panning.value) return 'grabbing';
  if (hoverInstrument.value) {
    if (hoverInstrument.value.part !== 'body' && hoverInstrument.value.part !== 'edge') {
      return 'pointer';
    }
    if (
      store.activeTool === 'select' ||
      store.activeTool === 'hand' ||
      store.activeTool === 'ruler' ||
      store.activeTool === 'setsquare' ||
      store.activeTool === 'protractor' ||
      store.activeTool === 'compass'
    ) {
      return 'move';
    }
  }
  switch (store.activeTool) {
    case 'hand':
      return 'grab';
    case 'text':
      return 'text';
    case 'pen':
    case 'highlighter':
    case 'shapes':
    case 'eraser':
      return 'crosshair';
    case 'ruler':
    case 'setsquare':
    case 'protractor':
    case 'compass':
      return 'default';
    case 'mouse':
      return 'default';
    default:
      return 'default';
  }
});

const textEditorStyle = computed(() => {
  const editing = textEditing.value;
  if (!editing) return {} as Record<string, string>;
  const screen = worldToScreen({ x: editing.x, y: editing.y }, viewport);
  const fontPx = Math.max(12, editing.fontSize * viewport.scale);
  const lines = editing.text.split('\n');
  const maxLength = Math.max(4, ...lines.map((line) => line.length));
  const width = Math.min(720, Math.max(190, maxLength * fontPx * 0.62 + 36));
  const height = Math.max(fontPx * 1.4, lines.length * fontPx * 1.3 + 16);
  const style: Record<string, string> = {
    left: `${screen.x}px`,
    top: `${screen.y}px`,
    width: `${width}px`,
    height: `${height}px`,
    fontSize: `${fontPx}px`,
    lineHeight: '1.25',
    color: editing.color,
    fontFamily: fontStack(editing.fontFamily),
    fontWeight: '600',
    textTransform: editing.fontFamily === 'uppercase' ? 'uppercase' : 'none',
    transform: `rotate(${editing.rotation}rad)`,
    transformOrigin: '0 0',
  };
  return style;
});

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const geometryOptionsInstrument = computed(() => {
  const instrument = store.selectedInstrument;
  if (!instrument) return null;
  if (
    instrument.kind === 'ruler' ||
    instrument.kind === 'protractor' ||
    instrument.kind === 'setsquare'
  ) {
    return instrument;
  }
  return null;
});

const geometryOptionsLabel = computed(() => {
  switch (geometryOptionsInstrument.value?.kind) {
    case 'ruler':
      return t('geometry.ruler');
    case 'protractor':
      return t('geometry.protractor');
    case 'setsquare':
      return t('geometry.setsquare');
    default:
      return '';
  }
});

const geometryOptionsButton = computed(() => {
  const instrument = geometryOptionsInstrument.value;
  if (!instrument) return null;
  const close = worldToScreen(getInstrumentHandles(instrument).close, viewport);
  return {
    x: clamp(close.x + 34, 20, Math.max(20, stageWidth.value - 20)),
    y: clamp(close.y, 20, Math.max(20, stageHeight.value - 20)),
  };
});

const geometryOptionsPopover = computed(() => {
  const anchor = geometryOptionsButton.value;
  if (!anchor) return {} as Record<string, string>;
  const left = clamp(anchor.x - 196, 8, Math.max(8, stageWidth.value - 232));
  const placeAbove = anchor.y > stageHeight.value - 88;
  return {
    left: `${left}px`,
    top: placeAbove ? `${Math.max(8, anchor.y - 20)}px` : `${anchor.y + 20}px`,
    transform: placeAbove ? 'translateY(-100%)' : 'none',
  } as Record<string, string>;
});

const selectedCompass = computed(() => {
  const instrument = store.selectedInstrument;
  return instrument?.kind === 'compass' ? instrument : null;
});

const compassPencilDown = computed(() => selectedCompass.value?.pencilDown !== false);

const compassPencilButton = computed(() => {
  const instrument = selectedCompass.value;
  if (!instrument) return null;
  const handles = getInstrumentHandles(instrument);
  const tip = worldToScreen(handles.opening ?? handles.scale, viewport);
  const center = worldToScreen({ x: instrument.x, y: instrument.y }, viewport);
  const dx = tip.x - center.x;
  const dy = tip.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  return {
    x: clamp(
      tip.x + (dx / length) * 26,
      20,
      Math.max(20, stageWidth.value - 20),
    ),
    y: clamp(
      tip.y + (dy / length) * 26,
      20,
      Math.max(20, stageHeight.value - 20),
    ),
  };
});

function toggleGeometryOptions(): void {
  const instrument = geometryOptionsInstrument.value;
  if (!instrument) return;
  optionsInstrumentId.value =
    optionsInstrumentId.value === instrument.id ? null : instrument.id;
}

function updateGeometryOption(patch: Partial<GeometryInstrument>): void {
  const instrument = geometryOptionsInstrument.value;
  if (!instrument) return;
  store.updateInstrument(instrument.id, patch, true);
}

function toggleCompassPencil(): void {
  const instrument = store.selectedInstrument;
  if (!instrument || instrument.kind !== 'compass') return;
  store.updateInstrument(
    instrument.id,
    { pencilDown: instrument.pencilDown === false },
    true,
  );
}

function requestRender(): void {
  if (rafId || typeof window === 'undefined') return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    draw();
  });
}

function getStagePoint(event: { clientX: number; clientY: number }): Point {
  const rect = stageRef.value?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function getSelectionScreenBox(): { x: number; y: number; w: number; h: number } | null {
  const bounds = store.selectedBounds;
  if (!bounds) return null;
  const topLeft = worldToScreen({ x: bounds.x, y: bounds.y }, viewport);
  const bottomRight = worldToScreen(
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    viewport,
  );
  let x = topLeft.x;
  let y = topLeft.y;
  let w = bottomRight.x - topLeft.x;
  let h = bottomRight.y - topLeft.y;
  if (w < 24) {
    x -= (24 - w) / 2;
    w = 24;
  }
  if (h < 24) {
    y -= (24 - h) / 2;
    h = 24;
  }
  return { x, y, w, h };
}

function getHandlePoints(box: { x: number; y: number; w: number; h: number }) {
  const centerX = box.x + box.w / 2;
  const centerY = box.y + box.h / 2;
  const points: Record<HandleId, Point> = {
    nw: { x: box.x, y: box.y },
    n: { x: centerX, y: box.y },
    ne: { x: box.x + box.w, y: box.y },
    e: { x: box.x + box.w, y: centerY },
    se: { x: box.x + box.w, y: box.y + box.h },
    s: { x: centerX, y: box.y + box.h },
    sw: { x: box.x, y: box.y + box.h },
    w: { x: box.x, y: centerY },
  };
  return {
    points,
    rotate: { x: centerX, y: box.y - 34 },
  };
}

function drawSelectionOverlay(ctx: CanvasRenderingContext2D): void {
  if (store.activeTool !== 'select' || !store.selectedObjects.length) return;
  const box = getSelectionScreenBox();
  if (!box) return;
  const handles = getHandlePoints(box);
  ctx.save();
  ctx.strokeStyle = '#7c3aed';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.fillStyle = 'rgba(124, 58, 237, 0.06)';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(box.x + box.w / 2, box.y);
  ctx.lineTo(handles.rotate.x, handles.rotate.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(handles.rotate.x, handles.rotate.y, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#7c3aed';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  for (const id of HANDLE_IDS) {
    const point = handles.points[id];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#7c3aed';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(point.x - 6, point.y - 6, 12, 12);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function draw(): void {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const options = {
    width: stageWidth.value,
    height: stageHeight.value,
    dpr: dpr.value,
    viewport,
    transparent: props.transparent,
  };
  drawScene(ctx, store.activePage, options);

  if (draftStroke || draftShape) {
    ctx.save();
    ctx.setTransform(
      dpr.value * viewport.scale,
      0,
      0,
      dpr.value * viewport.scale,
      dpr.value * viewport.x,
      dpr.value * viewport.y,
    );
    if (draftStroke) drawObject(ctx, draftStroke);
    if (draftShape) drawObject(ctx, draftShape);
    ctx.restore();
  }

  const handlesInstrumentId =
    hoverInstrument.value?.id ??
    (interaction?.kind === 'instrument-move' || interaction?.kind === 'instrument-transform'
      ? interaction.instrumentId
      : null) ??
    store.selectedInstrument?.id ??
    null;
  drawGeometryInstruments(ctx, store.instruments, options, handlesInstrumentId);

  ctx.save();
  ctx.setTransform(dpr.value, 0, 0, dpr.value, 0, 0);

  if (marquee) {
    const a = worldToScreen(marquee.start, viewport);
    const b = worldToScreen(marquee.current, viewport);
    const rect = normalizeBounds(a, b);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.1)';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
    ctx.setLineDash([]);
  }

  if (eraserCursor && store.activeTool === 'eraser') {
    const point = worldToScreen(eraserCursor, viewport);
    const radius = Math.max(4, (store.settings.eraserSize / 2) * viewport.scale);
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawSelectionOverlay(ctx);
  ctx.restore();
}

function updateCanvasSize(): void {
  const stage = stageRef.value;
  const canvas = canvasRef.value;
  if (!stage || !canvas) return;
  const rect = stage.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const previousCenterWorld = initialized
    ? screenToWorld({ x: stageWidth.value / 2, y: stageHeight.value / 2 }, viewport)
    : null;
  stageWidth.value = width;
  stageHeight.value = height;
  dpr.value = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * dpr.value));
  canvas.height = Math.max(1, Math.round(height * dpr.value));
  if (previousCenterWorld) {
    viewport.x = width / 2 - previousCenterWorld.x * viewport.scale;
    viewport.y = height / 2 - previousCenterWorld.y * viewport.scale;
  } else if (!initialized) {
    initialized = true;
    viewport.x = width / 2;
    viewport.y = height / 2;
  }
  requestRender();
}

function zoomAt(factor: number, center?: Point): void {
  const anchor = center ?? { x: stageWidth.value / 2, y: stageHeight.value / 2 };
  const worldBefore = screenToWorld(anchor, viewport);
  const nextScale = clamp(viewport.scale * factor, 0.15, 4);
  viewport.scale = nextScale;
  viewport.x = anchor.x - worldBefore.x * nextScale;
  viewport.y = anchor.y - worldBefore.y * nextScale;
  requestRender();
}

function zoomIn(): void {
  zoomAt(1.2);
}

function zoomOut(): void {
  zoomAt(1 / 1.2);
}

function resetView(): void {
  viewport.scale = 1;
  const bounds = getPageContentBounds(store.activePage);
  const center = bounds
    ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    : { x: 0, y: 0 };
  viewport.x = stageWidth.value / 2 - center.x;
  viewport.y = stageHeight.value / 2 - center.y;
  initialized = true;
  requestRender();
}

function insertImage(data: { src: string; width: number; height: number }): void {
  const center = screenToWorld({ x: stageWidth.value / 2, y: stageHeight.value / 2 }, viewport);
  const maxWidth = Math.max(180, (stageWidth.value * 0.58) / viewport.scale);
  const maxHeight = Math.max(180, (stageHeight.value * 0.58) / viewport.scale);
  const factor = Math.min(1, maxWidth / data.width, maxHeight / data.height);
  const width = Math.max(32, data.width * factor);
  const height = Math.max(32, data.height * factor);
  const object: ImageObject = {
    id: createId('image'),
    type: 'image',
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    src: data.src,
    rotation: 0,
  };
  store.addObject(object);
  store.setActiveTool('select');
  store.setSelectedIds([object.id]);
  void loadCachedImage(data.src)
    .then(requestRender)
    .catch(() => undefined);
}

function onWheel(event: WheelEvent): void {
  if (textEditing.value) return;
  const screen = getStagePoint(event);
  if (event.ctrlKey || event.metaKey) {
    const factor = Math.exp(-event.deltaY * 0.0015);
    zoomAt(factor, screen);
    return;
  }
  viewport.x -= event.deltaX;
  viewport.y -= event.deltaY;
  requestRender();
}

function capturePointer(pointerId: number): void {
  try {
    stageRef.value?.setPointerCapture(pointerId);
  } catch {
    // ignore
  }
}

function releasePointer(pointerId: number): void {
  try {
    if (stageRef.value?.hasPointerCapture(pointerId)) {
      stageRef.value.releasePointerCapture(pointerId);
    }
  } catch {
    // ignore
  }
}

function startPinch(): void {
  const touches = [...activePointers.values()].filter((entry) => entry.type === 'touch');
  if (touches.length < 2) return;
  const [a, b] = touches;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const startDist = Math.max(1, distance(a, b));
  const worldAtStart = screenToWorld(mid, viewport);
  draftStroke = null;
  draftShape = null;
  marquee = null;
  panning.value = false;
  interaction = {
    kind: 'pinch',
    startDist,
    startViewport: { ...viewport },
    worldAtStart,
  };
  eraserCursor = null;
  requestRender();
}

function makeDraftShape(start: Point, current: Point, kind: ShapeKind, shiftKey: boolean): ShapeObject {
  let end = current;
  if (kind === 'line' || kind === 'arrow') {
    if (shiftKey) {
      const dx = current.x - start.x;
      const dy = current.y - start.y;
      const length = Math.hypot(dx, dy);
      const snapped = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      end = { x: start.x + Math.cos(snapped) * length, y: start.y + Math.sin(snapped) * length };
    }
    return {
      id: 'draft-shape',
      type: 'shape',
      shape: kind,
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
      stroke: store.settings.shapeColor,
      fill: null,
      strokeWidth: store.settings.shapeStrokeWidth,
      rotation: 0,
    };
  }
  let dx = current.x - start.x;
  let dy = current.y - start.y;
  if (shiftKey) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * size;
    dy = (dy < 0 ? -1 : 1) * size;
  }
  const bounds = normalizeBounds(start, { x: start.x + dx, y: start.y + dy });
  return {
    id: 'draft-shape',
    type: 'shape',
    shape: kind,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    stroke: store.settings.shapeColor,
    fill: store.settings.shapeFill ? store.settings.shapeFillColor : null,
    strokeWidth: store.settings.shapeStrokeWidth,
    rotation: 0,
  };
}

function normalizeAngleDelta(angle: number): number {
  let next = angle;
  while (next > Math.PI) next -= Math.PI * 2;
  while (next < -Math.PI) next += Math.PI * 2;
  return next;
}

function isNearProtractorArc(instrument: GeometryInstrument, point: Point): boolean {
  const geometry = getProtractorGeometry(instrument);
  const offset = distance(point, { x: instrument.x, y: instrument.y });
  return Math.abs(offset - geometry.radius) <= 22 / Math.max(0.2, viewport.scale);
}

function compassArcPoint(interaction: CompassInteraction, angle: number): Point {
  return {
    x: interaction.pivot.x + Math.cos(angle) * interaction.radius,
    y: interaction.pivot.y + Math.sin(angle) * interaction.radius,
  };
}

function ensureCompassDraft(interaction: CompassInteraction): void {
  if (draftStroke) return;
  draftStroke = {
    id: 'draft-stroke',
    type: 'stroke',
    tool: 'pen',
    points: [compassArcPoint(interaction, interaction.startArcAngle)],
    color: store.settings.penColor,
    width: store.settings.penWidth,
    opacity: 1,
  };
}

function appendCompassArc(interaction: CompassInteraction, targetSweep: number): void {
  if (!interaction.pencilDown) return;
  ensureCompassDraft(interaction);
  if (!draftStroke) return;
  const delta = targetSweep - interaction.drawnSweep;
  if (Math.abs(delta) < 0.002) return;
  const points = [...draftStroke.points];
  const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.03));
  const threshold = 0.7 / Math.max(0.2, viewport.scale);
  for (let index = 1; index <= steps; index += 1) {
    const sweep = interaction.drawnSweep + (delta * index) / steps;
    const point = compassArcPoint(interaction, interaction.startArcAngle + sweep);
    const last = points[points.length - 1];
    if (!last || distance(last, point) >= threshold) points.push(point);
  }
  interaction.drawnSweep = targetSweep;
  draftStroke = { ...draftStroke, points };
}

function appendProtractorArc(
  instrument: GeometryInstrument,
  from: Point,
  to: Point,
): void {
  if (!draftStroke) return;
  const geometry = getProtractorGeometry(instrument);
  const center = { x: instrument.x, y: instrument.y };
  const fromAngle = Math.atan2(from.y - center.y, from.x - center.x);
  const toAngle = Math.atan2(to.y - center.y, to.x - center.x);
  const delta = normalizeAngleDelta(toAngle - fromAngle);
  if (Math.abs(delta) < 0.002) return;
  const steps = Math.max(1, Math.ceil(Math.abs(delta) / 0.03));
  const threshold = 0.7 / Math.max(0.2, viewport.scale);
  const points = [...draftStroke.points];
  for (let index = 1; index <= steps; index += 1) {
    const angle = fromAngle + (delta * index) / steps;
    const point = {
      x: center.x + Math.cos(angle) * geometry.radius,
      y: center.y + Math.sin(angle) * geometry.radius,
    };
    const last = points[points.length - 1];
    if (!last || distance(last, point) >= threshold) points.push(point);
  }
  const last = points[points.length - 1];
  if (!last || distance(last, to) > 0.01) points.push(to);
  draftStroke = { ...draftStroke, points };
}

function startDraw(world: Point, pointerId: number): void {
  const tool = store.activeTool === 'highlighter' ? 'highlighter' : 'pen';
  const snapped = findSnapInstrument(store.instruments, world, 34 / viewport.scale);
  const snapInstrument = snapped?.instrument ?? null;
  const point = snapped?.point ?? world;
  const protractorArc = Boolean(
    snapped &&
      snapped.instrument.kind === 'protractor' &&
      isNearProtractorArc(snapped.instrument, snapped.point),
  );
  const width =
    tool === 'highlighter'
      ? store.settings.highlighterWidth
      : store.settings.penWidth;
  const color =
    tool === 'highlighter'
      ? store.settings.highlighterColor
      : store.settings.penColor;
  draftStroke = {
    id: 'draft-stroke',
    type: 'stroke',
    tool,
    points: [point],
    color,
    width,
    opacity: tool === 'highlighter' ? 0.36 : 1,
  };
  interaction = {
    kind: 'draw',
    pointerId,
    startPoint: point,
    lastPoint: point,
    snapInstrument,
    protractorArc,
  };
  requestRender();
}

function startTextEditing(world: Point, existing?: TextObject): void {
  if (existing) {
    textEditing.value = {
      id: existing.id,
      x: existing.x,
      y: existing.y,
      fontSize: existing.fontSize,
      color: existing.color,
      fontFamily: existing.fontFamily,
      rotation: existing.rotation,
      text: existing.text,
      original: existing,
    };
  } else {
    textEditing.value = {
      id: null,
      x: world.x,
      y: world.y,
      fontSize: store.settings.textSize,
      color: store.settings.textColor,
      fontFamily: store.settings.textFont,
      rotation: 0,
      text: '',
      original: null,
    };
  }
  void nextTick(() => {
    const textarea = textAreaRef.value;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
}

function commitTextEditing(): void {
  const editing = textEditing.value;
  if (!editing) return;
  textEditing.value = null;
  const value = editing.text.trim() ? editing.text : '';
  if (editing.id && editing.original) {
    if (!value) {
      store.removeObject(editing.id);
    } else if (value !== editing.original.text) {
      store.putObject({ ...editing.original, text: value });
    }
  } else if (value) {
    const object: TextObject = {
      id: createId('text'),
      type: 'text',
      x: editing.x,
      y: editing.y,
      text: value,
      color: editing.color,
      fontSize: editing.fontSize,
      fontFamily: editing.fontFamily,
      rotation: editing.rotation,
    };
    store.addObject(object);
  }
  requestRender();
}

function cancelTextEditing(): void {
  textEditing.value = null;
  requestRender();
}

function onPointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return;
  optionsInstrumentId.value = null;
  const screen = getStagePoint(event);
  const forcePan = event.pointerType === 'mouse' && event.button === 1;

  if (textEditing.value) {
    commitTextEditing();
    if (!forcePan) return;
  }

  if (
    event.pointerType === 'touch' &&
    [...activePointers.values()].some((entry) => entry.type === 'pen')
  ) {
    return;
  }

  activePointers.set(event.pointerId, {
    x: screen.x,
    y: screen.y,
    type: event.pointerType,
  });

  if (activePointers.size === 2) {
    const entries = [...activePointers.values()];
    if (entries.every((entry) => entry.type === 'touch')) {
      capturePointer(event.pointerId);
      startPinch();
      return;
    }
    activePointers.delete(event.pointerId);
    return;
  }
  if (activePointers.size > 2) {
    activePointers.delete(event.pointerId);
    return;
  }

  const world = screenToWorld(screen, viewport);
  capturePointer(event.pointerId);

  if (!forcePan) {
    const instrumentHit = findTopInstrumentAt(
      store.instruments,
      world,
      18 / Math.max(0.2, viewport.scale),
    );
    if (instrumentHit) {
      const { instrument, part } = instrumentHit;
      const isGeometryTool =
        store.activeTool === 'ruler' ||
        store.activeTool === 'setsquare' ||
        store.activeTool === 'protractor' ||
        store.activeTool === 'compass';
      const canUseHandles =
        hoverInstrument.value?.id === instrument.id ||
        isGeometryTool ||
        store.activeTool === 'select' ||
        store.activeTool === 'hand';
      const isHandle =
        part === 'close' || part === 'rotate' || part === 'scale' || part === 'opening';
      if (isHandle && !canUseHandles) {
        // Con penna/evidenziatore/forme i comandi compaiono solo dopo l'hover.
      } else if (part === 'close') {
        store.removeInstrument(instrument.id);
        hoverInstrument.value = null;
        releasePointer(event.pointerId);
        activePointers.delete(event.pointerId);
        requestRender();
        return;
      } else if (part === 'rotate' || part === 'scale' || part === 'opening') {
        store.selectInstrument(instrument.id);
        if (
          instrument.kind === 'compass' &&
          store.activeTool === 'compass' &&
          (part === 'rotate' || part === 'opening')
        ) {
          const source = { ...instrument };
          const pencilDown = source.pencilDown !== false;
          const pivot = { x: source.x, y: source.y };
          const radius = Math.max(24, source.opening);
          const startArcPoint = {
            x: pivot.x + Math.cos(source.rotation) * radius,
            y: pivot.y + Math.sin(source.rotation) * radius,
          };
          const pointerAngle = Math.atan2(world.y - pivot.y, world.x - pivot.x);
          store.pushHistory();
          if (part === 'rotate') {
            interaction = {
              kind: 'compass-draw',
              pointerId: event.pointerId,
              instrumentId: source.id,
              pivot,
              radius,
              startRotation: source.rotation,
              startArcAngle: source.rotation,
              lastPointerAngle: pointerAngle,
              sweep: 0,
              drawnSweep: 0,
              pencilDown,
            };
            draftStroke = pencilDown
              ? {
                  id: 'draft-stroke',
                  type: 'stroke',
                  tool: 'pen',
                  points: [startArcPoint],
                  color: store.settings.penColor,
                  width: store.settings.penWidth,
                  opacity: 1,
                }
              : null;
          } else {
            interaction = {
              kind: 'compass-arm',
              pointerId: event.pointerId,
              instrumentId: source.id,
              startInstrument: source,
              pivot,
              radius,
              startArcAngle: source.rotation,
              startArcPoint,
              lastPointerAngle: pointerAngle,
              sweep: 0,
              drawnSweep: 0,
              mode: pencilDown ? 'undecided' : 'opening',
              pencilDown,
            };
          }
          hoverInstrument.value = { id: instrument.id, part };
          requestRender();
          return;
        }
        store.pushHistory();
        interaction = {
          kind: 'instrument-transform',
          pointerId: event.pointerId,
          instrumentId: instrument.id,
          part,
          startWorld: world,
          startInstrument: { ...instrument },
        };
        hoverInstrument.value = { id: instrument.id, part };
        requestRender();
        return;
      } else {
        const canMoveInstrument =
          isGeometryTool || store.activeTool === 'select' || store.activeTool === 'hand';
        if (canMoveInstrument) {
          store.selectInstrument(instrument.id);
          store.pushHistory();
          interaction = {
            kind: 'instrument-move',
            pointerId: event.pointerId,
            instrumentId: instrument.id,
            startWorld: world,
            startX: instrument.x,
            startY: instrument.y,
          };
          hoverInstrument.value = { id: instrument.id, part };
          requestRender();
          return;
        }
      }
    }
  }

  if (forcePan || (store.activeTool === 'hand' && !forcePan)) {
    panelResetDrafts();
    interaction = {
      kind: 'pan',
      pointerId: event.pointerId,
      startScreen: screen,
      startViewport: { ...viewport },
    };
    panning.value = true;
    requestRender();
    return;
  }

  if (store.activeTool === 'pen' || store.activeTool === 'highlighter') {
    startDraw(world, event.pointerId);
    return;
  }

  if (store.activeTool === 'eraser') {
    interaction = { kind: 'erase', pointerId: event.pointerId, changed: false };
    eraserCursor = world;
    const radius = store.settings.eraserSize / 2;
    const changed = store.eraseAt(world, radius, true);
    interaction.changed = changed;
    requestRender();
    return;
  }

  if (store.activeTool === 'shapes') {
    interaction = {
      kind: 'shape',
      pointerId: event.pointerId,
      start: world,
      current: world,
    };
    draftShape = makeDraftShape(world, world, store.settings.shapeKind, event.shiftKey);
    requestRender();
    return;
  }

  if (store.activeTool === 'text') {
    store.clearSelection();
    const hit = findTopObjectAt(store.activePage.objects, world, 8 / viewport.scale);
    if (hit && hit.type === 'text') {
      startTextEditing(world, hit);
    } else {
      startTextEditing(world);
    }
    releasePointer(event.pointerId);
    activePointers.delete(event.pointerId);
    return;
  }

  if (
    store.activeTool === 'ruler' ||
    store.activeTool === 'setsquare' ||
    store.activeTool === 'protractor' ||
    store.activeTool === 'compass'
  ) {
    releasePointer(event.pointerId);
    activePointers.delete(event.pointerId);
    return;
  }

  if (store.activeTool === 'select') {
    const selectedBox = getSelectionScreenBox();
    const selectedBounds = store.selectedBounds;
    if (selectedBox && selectedBounds) {
      const handles = getHandlePoints(selectedBox);
      if (distance(screen, handles.rotate) <= 20) {
        const pivot = {
          x: selectedBounds.x + selectedBounds.width / 2,
          y: selectedBounds.y + selectedBounds.height / 2,
        };
        interaction = {
          kind: 'rotate',
          pointerId: event.pointerId,
          startPointerAngle: Math.atan2(world.y - pivot.y, world.x - pivot.x),
          pivot,
          originals: [...store.selectedObjects],
          started: false,
        };
        return;
      }
      for (const handle of HANDLE_IDS) {
        if (distance(screen, handles.points[handle]) <= 18) {
          interaction = {
            kind: 'scale',
            pointerId: event.pointerId,
            startPointer: world,
            startBounds: { ...selectedBounds },
            handle,
            originals: [...store.selectedObjects],
            started: false,
          };
          return;
        }
      }
      if (!event.shiftKey && boundsContainPoint(selectedBounds, world)) {
        interaction = {
          kind: 'move',
          pointerId: event.pointerId,
          start: world,
          originals: [...store.selectedObjects],
          started: false,
        };
        return;
      }
    }

    const hit = findTopObjectAt(store.activePage.objects, world, 8 / viewport.scale);
    if (hit) {
      if (event.shiftKey) {
        if (store.selectedIds.includes(hit.id)) {
          store.setSelectedIds(store.selectedIds.filter((id) => id !== hit.id));
          releasePointer(event.pointerId);
          activePointers.delete(event.pointerId);
          return;
        }
        store.setSelectedIds([...store.selectedIds, hit.id]);
      } else if (!store.selectedIds.includes(hit.id)) {
        store.setSelectedIds([hit.id]);
      }
      interaction = {
        kind: 'move',
        pointerId: event.pointerId,
        start: world,
        originals: [...store.selectedObjects],
        started: false,
      };
      return;
    }

    if (!event.shiftKey) store.clearSelection();
    interaction = {
      kind: 'marquee',
      pointerId: event.pointerId,
      start: world,
      current: world,
      additive: event.shiftKey,
    };
    marquee = { start: world, current: world, additive: event.shiftKey };
    requestRender();
  }
}

function panelResetDrafts(): void {
  draftStroke = null;
  draftShape = null;
  marquee = null;
  eraserCursor = null;
}

function applyMove(interactionState: MoveInteraction, world: Point): void {
  const dx = world.x - interactionState.start.x;
  const dy = world.y - interactionState.start.y;
  if (!interactionState.started) {
    if (Math.hypot(dx, dy) * viewport.scale < 2) return;
    store.pushHistory();
    interactionState.started = true;
  }
  store.applyObjectUpdates(
    interactionState.originals.map((object) => translateObject(object, dx, dy)),
  );
}

function applyScale(
  interactionState: ScaleInteraction,
  world: Point,
  shiftKey: boolean,
): void {
  const dx = world.x - interactionState.startPointer.x;
  const dy = world.y - interactionState.startPointer.y;
  const start = interactionState.startBounds;
  let sx = 1;
  let sy = 1;
  if (interactionState.handle.includes('e')) {
    sx = (start.width + dx) / Math.max(start.width, 1);
  }
  if (interactionState.handle.includes('w')) {
    sx = (start.width - dx) / Math.max(start.width, 1);
  }
  if (interactionState.handle.includes('s')) {
    sy = (start.height + dy) / Math.max(start.height, 1);
  }
  if (interactionState.handle.includes('n')) {
    sy = (start.height - dy) / Math.max(start.height, 1);
  }
  if (shiftKey && interactionState.handle.length === 2) {
    const factor = Math.max(Math.abs(sx), Math.abs(sy));
    sx = (sx < 0 ? -1 : 1) * factor;
    sy = (sy < 0 ? -1 : 1) * factor;
  }
  if (Math.abs(sx) < 0.02) sx = (sx < 0 ? -1 : 1) * 0.02;
  if (Math.abs(sy) < 0.02) sy = (sy < 0 ? -1 : 1) * 0.02;
  if (!interactionState.started) {
    if (Math.abs(sx - 1) < 0.003 && Math.abs(sy - 1) < 0.003) return;
    store.pushHistory();
    interactionState.started = true;
  }
  const anchor = {
    x: interactionState.handle.includes('w')
      ? start.x + start.width
      : interactionState.handle.includes('e')
        ? start.x
        : start.x + start.width / 2,
    y: interactionState.handle.includes('n')
      ? start.y + start.height
      : interactionState.handle.includes('s')
        ? start.y
        : start.y + start.height / 2,
  };
  store.applyObjectUpdates(
    interactionState.originals.map((object) => scaleObject(object, anchor, sx, sy)),
  );
}

function applyRotate(interactionState: RotateInteraction, world: Point): void {
  const angle =
    Math.atan2(world.y - interactionState.pivot.y, world.x - interactionState.pivot.x) -
    interactionState.startPointerAngle;
  if (!interactionState.started) {
    if (Math.abs(angle) < 0.003) return;
    store.pushHistory();
    interactionState.started = true;
  }
  store.applyObjectUpdates(
    interactionState.originals.map((object) =>
      rotateObject(object, interactionState.pivot, angle),
    ),
  );
}

function onPointerMove(event: PointerEvent): void {
  const screen = getStagePoint(event);
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, {
      x: screen.x,
      y: screen.y,
      type: event.pointerType,
    });
  }

  if (interaction?.kind === 'pinch') {
    const touches = [...activePointers.values()].filter((entry) => entry.type === 'touch');
    if (touches.length < 2) return;
    const [a, b] = touches;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.max(1, distance(a, b));
    const pinch = interaction;
    const nextScale = clamp(
      pinch.startViewport.scale * (dist / pinch.startDist),
      0.15,
      4,
    );
    viewport.scale = nextScale;
    viewport.x = mid.x - pinch.worldAtStart.x * nextScale;
    viewport.y = mid.y - pinch.worldAtStart.y * nextScale;
    requestRender();
    return;
  }

  if (!interaction) {
    if (event.pointerType !== 'touch' && !textEditing.value) {
      const hoverWorld = screenToWorld(screen, viewport);
      const hit = findTopInstrumentAt(
        store.instruments,
        hoverWorld,
        18 / Math.max(0.2, viewport.scale),
      );
      const next = hit ? { id: hit.instrument.id, part: hit.part } : null;
      const changed =
        next?.id !== hoverInstrument.value?.id || next?.part !== hoverInstrument.value?.part;
      hoverInstrument.value = next;
      if (changed) requestRender();
    }
    if (store.activeTool === 'eraser' && event.pointerType !== 'touch') {
      eraserCursor = screenToWorld(screen, viewport);
      requestRender();
    }
    return;
  }

  if (interaction.pointerId !== event.pointerId) return;
  const world = screenToWorld(screen, viewport);

  switch (interaction.kind) {
    case 'draw': {
      if (!draftStroke) return;
      if (interaction.snapInstrument) {
        if (
          interaction.protractorArc &&
          interaction.snapInstrument.kind === 'protractor'
        ) {
          const projected = projectPointOnProtractorArc(
            interaction.snapInstrument,
            world,
          );
          const last = draftStroke.points[draftStroke.points.length - 1];
          if (distance(last, projected.point) >= 1 / Math.max(0.5, viewport.scale)) {
            appendProtractorArc(interaction.snapInstrument, last, projected.point);
          }
        } else {
          const projected = projectPointOnInstrumentEdge(interaction.snapInstrument, world);
          if (projected) {
            if (interaction.snapInstrument.kind === 'compass') {
              const last = draftStroke.points[draftStroke.points.length - 1];
              if (distance(last, projected.point) >= 1 / Math.max(0.5, viewport.scale)) {
                draftStroke = {
                  ...draftStroke,
                  points: [...draftStroke.points, projected.point],
                };
              }
            } else {
              draftStroke = {
                ...draftStroke,
                points: [interaction.startPoint, projected.point],
              };
            }
          }
        }
      } else if (distance(interaction.lastPoint, world) >= 1 / Math.max(0.5, viewport.scale)) {
        interaction.lastPoint = world;
        draftStroke = { ...draftStroke, points: [...draftStroke.points, world] };
      }
      requestRender();
      return;
    }
    case 'erase': {
      eraserCursor = world;
      const radius = store.settings.eraserSize / 2;
      const changed = store.eraseAt(world, radius, !interaction.changed);
      if (changed) interaction.changed = true;
      requestRender();
      return;
    }
    case 'pan': {
      viewport.x = interaction.startViewport.x + (screen.x - interaction.startScreen.x);
      viewport.y = interaction.startViewport.y + (screen.y - interaction.startScreen.y);
      requestRender();
      return;
    }
    case 'shape': {
      interaction.current = world;
      draftShape = makeDraftShape(
        interaction.start,
        world,
        store.settings.shapeKind,
        event.shiftKey,
      );
      requestRender();
      return;
    }
    case 'marquee': {
      interaction.current = world;
      marquee = { start: interaction.start, current: world, additive: interaction.additive };
      requestRender();
      return;
    }
    case 'move': {
      applyMove(interaction, world);
      requestRender();
      return;
    }
    case 'scale': {
      applyScale(interaction, world, event.shiftKey);
      requestRender();
      return;
    }
    case 'rotate': {
      applyRotate(interaction, world);
      requestRender();
      return;
    }
    case 'instrument-move': {
      store.updateInstrument(interaction.instrumentId, {
        x: interaction.startX + (world.x - interaction.startWorld.x),
        y: interaction.startY + (world.y - interaction.startWorld.y),
      });
      requestRender();
      return;
    }
    case 'instrument-transform': {
      const source = interaction.startInstrument;
      if (interaction.part === 'rotate') {
        const startAngle = Math.atan2(
          interaction.startWorld.y - source.y,
          interaction.startWorld.x - source.x,
        );
        const angle = Math.atan2(world.y - source.y, world.x - source.x) - startAngle;
        store.updateInstrument(source.id, { rotation: source.rotation + angle });
      } else if (interaction.part === 'opening') {
        const opening = Math.max(
          24,
          Math.min(620, Math.hypot(world.x - source.x, world.y - source.y)),
        );
        store.updateInstrument(source.id, { opening });
      } else {
        const startDist = Math.max(
          1,
          Math.hypot(interaction.startWorld.x - source.x, interaction.startWorld.y - source.y),
        );
        const dist = Math.max(1, Math.hypot(world.x - source.x, world.y - source.y));
        const scale = Math.max(0.35, Math.min(3, source.scale * (dist / startDist)));
        store.updateInstrument(source.id, { scale });
      }
      requestRender();
      return;
    }
    case 'compass-draw': {
      const pointerAngle = Math.atan2(
        world.y - interaction.pivot.y,
        world.x - interaction.pivot.x,
      );
      interaction.sweep += normalizeAngleDelta(pointerAngle - interaction.lastPointerAngle);
      interaction.lastPointerAngle = pointerAngle;
      store.updateInstrument(interaction.instrumentId, {
        rotation: interaction.startRotation + interaction.sweep,
      });
      if (interaction.pencilDown) {
        appendCompassArc(interaction, interaction.sweep);
      }
      requestRender();
      return;
    }
    case 'compass-arm': {
      const dx = world.x - interaction.pivot.x;
      const dy = world.y - interaction.pivot.y;
      const dist = Math.hypot(dx, dy);
      const pointerAngle = Math.atan2(dy, dx);
      interaction.sweep += normalizeAngleDelta(pointerAngle - interaction.lastPointerAngle);
      interaction.lastPointerAngle = pointerAngle;
      if (interaction.mode === 'undecided') {
        const radial = Math.abs(dist - interaction.radius);
        const tangential = Math.abs(interaction.sweep) * interaction.radius;
        const threshold = 5 / Math.max(0.2, viewport.scale);
        if (radial <= threshold && tangential <= threshold) return;
        if (radial > tangential * 1.25) {
          interaction.mode = 'opening';
        } else {
          interaction.mode = 'draw';
          ensureCompassDraft(interaction);
        }
      }
      if (interaction.mode === 'opening') {
        const opening = Math.max(24, Math.min(620, dist));
        store.updateInstrument(interaction.instrumentId, { opening });
      } else {
        store.updateInstrument(interaction.instrumentId, {
          rotation: interaction.startInstrument.rotation + interaction.sweep,
        });
        if (interaction.pencilDown) {
          appendCompassArc(interaction, interaction.sweep);
        }
      }
      requestRender();
      return;
    }
  }
}

function finishInteraction(event: PointerEvent): void {
  if (!interaction) return;
  const current = interaction;
  if (current.kind === 'draw') {
    if (draftStroke && draftStroke.points.length) {
      store.addObject({ ...draftStroke, id: createId('stroke') });
    }
    draftStroke = null;
  } else if (current.kind === 'compass-draw' || current.kind === 'compass-arm') {
    if (draftStroke && draftStroke.points.length >= 2) {
      store.addObject({ ...draftStroke, id: createId('stroke') }, false);
    }
    draftStroke = null;
  } else if (current.kind === 'shape') {
    if (draftShape) {
      const isLine = draftShape.shape === 'line' || draftShape.shape === 'arrow';
      const span = isLine
        ? Math.hypot(draftShape.width, draftShape.height)
        : Math.max(Math.abs(draftShape.width), Math.abs(draftShape.height));
      if (span * viewport.scale >= 6) {
        store.addObject({ ...draftShape, id: createId('shape') });
      }
    }
    draftShape = null;
  } else if (current.kind === 'marquee') {
    if (marquee) {
      const bounds = normalizeBounds(marquee.start, marquee.current);
      if (bounds.width * viewport.scale > 4 || bounds.height * viewport.scale > 4) {
        const hits = store.activePage.objects
          .filter((object) => boundsIntersect(bounds, getObjectBounds(object)))
          .map((object) => object.id);
        if (marquee.additive) {
          store.setSelectedIds([...store.selectedIds, ...hits]);
        } else {
          store.setSelectedIds(hits);
        }
      }
    }
    marquee = null;
  } else if (current.kind === 'pan') {
    panning.value = false;
  }
  releasePointer(event.pointerId);
  interaction = null;
  requestRender();
}

function onPointerUp(event: PointerEvent): void {
  activePointers.delete(event.pointerId);
  if (interaction?.kind === 'pinch') {
    if (activePointers.size < 2) {
      interaction = null;
      panning.value = false;
      requestRender();
    }
    releasePointer(event.pointerId);
    return;
  }
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  finishInteraction(event);
  activePointers.delete(event.pointerId);
}

function onPointerCancel(event: PointerEvent): void {
  activePointers.delete(event.pointerId);
  if (!interaction) return;
  if (interaction.kind === 'pinch') {
    interaction = null;
    panning.value = false;
    requestRender();
    return;
  }
  if (interaction.pointerId !== event.pointerId) return;
  draftStroke = null;
  draftShape = null;
  marquee = null;
  eraserCursor = null;
  panning.value = false;
  interaction = null;
  releasePointer(event.pointerId);
  requestRender();
}

function onPointerLeave(): void {
  hoverInstrument.value = null;
  if (interaction || store.activeTool !== 'eraser') {
    requestRender();
    return;
  }
  eraserCursor = null;
  requestRender();
}

function onDoubleClick(event: MouseEvent): void {
  if (store.activeTool !== 'select' || textEditing.value) return;
  const world = screenToWorld(getStagePoint(event), viewport);
  const hit = findTopObjectAt(store.activePage.objects, world, 8 / viewport.scale);
  if (hit?.type === 'text') {
    startTextEditing(world, hit);
  }
}

watch(viewport, requestRender, { deep: true });
watch(() => props.transparent, requestRender);
watch(
  () => store.activeTool,
  (tool) => {
    if (tool !== 'eraser') eraserCursor = null;
    requestRender();
  },
);
watch(
  () => store.selectedInstrumentId,
  () => {
    optionsInstrumentId.value = null;
  },
);
watch(
  () => store.activePage,
  (page) => {
    requestRender();
    void preloadPageImages(page).then(requestRender);
  },
  { immediate: true },
);
watch(
  () => store.activePage.background.image,
  (src) => {
    if (src) void loadCachedImage(src).then(requestRender).catch(() => undefined);
  },
);
watch(() => store.selectedIds, requestRender, { deep: true });
watch(
  () => store.instruments,
  (instruments) => {
    if (
      hoverInstrument.value &&
      !instruments.some((instrument) => instrument.id === hoverInstrument.value?.id)
    ) {
      hoverInstrument.value = null;
    }
    requestRender();
  },
  { deep: true },
);
watch(
  () => store.activeTool,
  () => {
    hoverInstrument.value = null;
    requestRender();
  },
);

onMounted(() => {
  updateCanvasSize();
  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    resizeObserver = new ResizeObserver(() => updateCanvasSize());
    resizeObserver.observe(stageRef.value);
  }
  window.addEventListener('resize', updateCanvasSize);
  const page: WhiteboardPage = store.activePage;
  void preloadPageImages(page).then(requestRender);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  resizeObserver?.disconnect();
  window.removeEventListener('resize', updateCanvasSize);
  activePointers.clear();
  textEditing.value = null;
});

defineExpose({
  zoomIn,
  zoomOut,
  resetView,
  insertImage,
});
</script>

<template>
  <div
    ref="stageRef"
    class="relative h-full w-full touch-none select-none overflow-hidden"
    :class="[
      props.transparent ? 'bg-transparent' : 'bg-white',
      store.activeTool === 'mouse' ? 'pointer-events-none' : '',
    ]"
    :style="{ cursor }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @pointerleave="onPointerLeave"
    @mousedown.prevent
    @wheel.prevent="onWheel"
    @dblclick="onDoubleClick"
    @contextmenu.prevent
  >
    <canvas ref="canvasRef" class="absolute inset-0 h-full w-full" />

    <button
      v-if="geometryOptionsButton && geometryOptionsInstrument"
      type="button"
      class="pointer-events-auto absolute z-30 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-lg backdrop-blur transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
      :class="
        optionsInstrumentId === geometryOptionsInstrument.id
          ? 'border-brand-400 bg-brand-50 text-brand-700'
          : ''
      "
      :style="{
        left: `${geometryOptionsButton.x}px`,
        top: `${geometryOptionsButton.y}px`,
      }"
      :aria-label="t('geometry.optionsAria', { name: geometryOptionsLabel })"
      :title="t('geometry.optionsAria', { name: geometryOptionsLabel })"
      aria-haspopup="true"
      :aria-expanded="optionsInstrumentId === geometryOptionsInstrument.id"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @wheel.stop
      @click.stop="toggleGeometryOptions"
    >
      <svg
        viewBox="0 0 24 24"
        class="h-4 w-4"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3" />
        <circle cx="15" cy="7" r="2" />
        <circle cx="9" cy="12" r="2" />
        <circle cx="15" cy="17" r="2" />
      </svg>
    </button>

    <div
      v-if="geometryOptionsInstrument && optionsInstrumentId === geometryOptionsInstrument.id"
      class="pointer-events-auto absolute z-40 flex w-max max-w-[232px] flex-wrap items-center gap-1 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-2xl backdrop-blur"
      :style="geometryOptionsPopover"
      role="group"
      :aria-label="t('geometry.optionsAria', { name: geometryOptionsLabel })"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @wheel.stop
    >
      <template v-if="geometryOptionsInstrument.kind === 'protractor'">
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.protractorMode === 'half'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ protractorMode: 'half' })"
        >
          {{ t('geometry.protractorHalf') }}
        </button>
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.protractorMode === 'full'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ protractorMode: 'full' })"
        >
          {{ t('geometry.protractorFull') }}
        </button>
      </template>
      <template v-else-if="geometryOptionsInstrument.kind === 'setsquare'">
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.setsquareAngle === '30'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ setsquareAngle: '30' })"
        >
          {{ t('geometry.setsquare30') }}
        </button>
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.setsquareAngle === '45'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ setsquareAngle: '45' })"
        >
          {{ t('geometry.setsquare45') }}
        </button>
      </template>
      <template v-else-if="geometryOptionsInstrument.kind === 'ruler'">
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.rulerUnit === 'cm'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ rulerUnit: 'cm' })"
        >
          {{ t('geometry.rulerCm') }}
        </button>
        <button
          type="button"
          class="min-h-8 cursor-pointer rounded-xl border px-2 text-[10px] font-bold transition"
          :class="
            geometryOptionsInstrument.rulerUnit === 'inch'
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          @click.stop="updateGeometryOption({ rulerUnit: 'inch' })"
        >
          {{ t('geometry.rulerInch') }}
        </button>
      </template>
    </div>

    <button
      v-if="compassPencilButton && selectedCompass"
      type="button"
      class="pointer-events-auto absolute z-30 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border shadow-lg backdrop-blur transition"
      :class="
        compassPencilDown
          ? 'border-orange-300 bg-orange-50 text-orange-700'
          : 'border-slate-300 bg-white/95 text-slate-500 hover:border-brand-300 hover:text-brand-700'
      "
      :style="{
        left: `${compassPencilButton.x}px`,
        top: `${compassPencilButton.y}px`,
      }"
      :aria-label="t('geometry.compassPencil')"
      :aria-pressed="compassPencilDown"
      :title="
        t(
          compassPencilDown
            ? 'geometry.compassPencilLift'
            : 'geometry.compassPencilLower',
        )
      "
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @wheel.stop
      @click.stop="toggleCompassPencil"
    >
      <svg
        viewBox="0 0 24 24"
        class="h-4 w-4"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
      <span
        class="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-black leading-none text-white shadow"
        :class="compassPencilDown ? 'bg-orange-500' : 'bg-slate-400'"
        aria-hidden="true"
      >
        {{ compassPencilDown ? '↑' : '↓' }}
      </span>
    </button>

    <textarea
      v-if="textEditing"
      ref="textAreaRef"
      v-model="textEditing.text"
      class="absolute z-10 select-text resize-none overflow-hidden rounded-lg border-2 border-dashed border-brand-500 bg-white/85 p-1 font-semibold shadow-sm outline-none"
      :style="textEditorStyle"
      spellcheck="false"
      autocomplete="off"
      :aria-label="t('stage.editTextAria')"
      @blur="commitTextEditing"
      @keydown.esc.stop.prevent="cancelTextEditing"
      @keydown.ctrl.enter.stop.prevent="commitTextEditing"
      @keydown.meta.enter.stop.prevent="commitTextEditing"
      @pointerdown.stop
      @mousedown.stop
    />

    <div
      class="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-col items-center gap-1 rounded-2xl border border-white/80 bg-white/95 p-1 shadow-lg backdrop-blur"
      data-clickthrough-keep
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @wheel.stop
    >
      <button
        type="button"
        class="flex h-7 w-10 items-center justify-center rounded-xl text-base font-bold leading-none text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
        :aria-label="t('stage.zoomInAria')"
        :title="t('stage.zoomInAria')"
        @click="zoomIn"
      >
        +
      </button>
      <button
        type="button"
        class="flex h-8 min-w-14 items-center justify-center rounded-xl bg-slate-50 px-2 text-sm font-bold text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
        :aria-label="t('stage.resetViewAria')"
        :title="t('stage.resetViewTitle')"
        @click="resetView"
      >
        {{ zoomPercent }}%
      </button>
      <button
        type="button"
        class="flex h-7 w-10 items-center justify-center rounded-xl text-lg font-bold leading-none text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
        :aria-label="t('stage.zoomOutAria')"
        :title="t('stage.zoomOutAria')"
        @click="zoomOut"
      >
        −
      </button>
    </div>
  </div>
</template>
