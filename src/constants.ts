import type {
  GeometryInstrument,
  GeometryInstrumentKind,
  PageBackground,
  PatternKind,
  TextFont,
  WhiteboardSettings,
} from './types';

export const PEN_COLORS = [
  '#111827',
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#eab308',
  '#f97316',
  '#7c3aed',
  '#ffffff',
];

export const PEN_WIDTHS = [
  { label: 'Fine', value: 2.5 },
  { label: 'Media', value: 5 },
  { label: 'Grossa', value: 9 },
  { label: 'Maxi', value: 15 },
];

export const HIGHLIGHTER_COLORS = [
  '#fde047',
  '#86efac',
  '#93c5fd',
  '#f9a8d4',
  '#fdba74',
  '#c4b5fd',
  '#fca5a5',
  '#ffffff',
];

export const HIGHLIGHTER_WIDTHS = [
  { label: 'Stretta', value: 16 },
  { label: 'Media', value: 26 },
  { label: 'Larga', value: 38 },
];

export const ERASER_SIZES = [
  { label: 'Piccola', value: 18 },
  { label: 'Media', value: 34 },
  { label: 'Grande', value: 58 },
];

export const BACKGROUND_COLORS = [
  { label: 'Bianco', value: '#ffffff' },
  { label: 'Panna', value: '#fff7df' },
  { label: 'Cielo', value: '#eaf6ff' },
  { label: 'Lavagna verde', value: '#14532d' },
  { label: 'Lavagna nera', value: '#111827' },
  { label: 'Rosa', value: '#fff1f4' },
];

export const PATTERN_COLORS = [
  { label: 'Grigio chiaro', value: '#cbd5e1' },
  { label: 'Azzurro', value: '#7dd3fc' },
  { label: 'Rosa', value: '#f9a8d4' },
  { label: 'Verde', value: '#86efac' },
  { label: 'Bianco', value: '#f8fafc' },
  { label: 'Nero', value: '#334155' },
];

export const PATTERNS: Array<{ value: PatternKind; label: string; hint: string }> = [
  { value: 'none', label: 'Nessuna', hint: 'Foglio libero' },
  { value: 'lines', label: 'Righe', hint: 'Righe standard' },
  { value: 'primary', label: 'Binari', hint: 'Righe prima/seconda' },
  { value: 'squares', label: 'Quadretti', hint: 'Griglia quadrata' },
  { value: 'dots', label: 'Puntinato', hint: 'Punti regolari' },
];

export const TEXT_FONTS: Array<{ value: TextFont; label: string; family: string }> = [
  { value: 'print', label: 'Stampatello', family: "'Nunito', Arial, sans-serif" },
  {
    value: 'uppercase',
    label: 'Maiuscolo',
    family: "'Nunito', Arial, sans-serif",
  },
  { value: 'serif', label: 'Alta leggibilità', family: 'Verdana, Arial, sans-serif' },
];

export const TEXT_SIZES = [
  { label: 'Piccolo', value: 28 },
  { label: 'Medio', value: 42 },
  { label: 'Grande', value: 64 },
  { label: 'Titolo', value: 92 },
];

export const SHAPE_OPTIONS: Array<{ value: 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle'; label: string; icon: string }> = [
  { value: 'line', label: 'Linea', icon: '╱' },
  { value: 'arrow', label: 'Freccia', icon: '→' },
  { value: 'rect', label: 'Rettangolo', icon: '▭' },
  { value: 'ellipse', label: 'Cerchio', icon: '◯' },
  { value: 'triangle', label: 'Triangolo', icon: '△' },
];

export const SHAPE_STROKE_WIDTHS = [
  { label: 'Fine', value: 3 },
  { label: 'Media', value: 6 },
  { label: 'Grossa', value: 10 },
];

export const BASE_PAGE_WIDTH = 1600;
export const BASE_PAGE_HEIGHT = 1000;

export const DEFAULT_BACKGROUND: PageBackground = {
  color: '#ffffff',
  pattern: 'none',
  patternColor: '#cbd5e1',
  patternSize: 40,
  image: null,
  imageWidth: 0,
  imageHeight: 0,
};

export const DEFAULT_WHITEBOARD_SETTINGS: WhiteboardSettings = {
  penColor: '#111827',
  penWidth: 5,
  highlighterColor: '#fde047',
  highlighterWidth: 26,
  eraserSize: 34,
  shapeKind: 'rect',
  shapeColor: '#2563eb',
  shapeFill: false,
  shapeFillColor: '#93c5fd',
  shapeStrokeWidth: 6,
  textColor: '#111827',
  textSize: 42,
  textFont: 'print',
};

export function createDefaultWhiteboardSettings(): WhiteboardSettings {
  return { ...DEFAULT_WHITEBOARD_SETTINGS };
}

export function createId(prefix = 'el'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const GEOMETRY_INSTRUMENTS: Array<{
  value: GeometryInstrumentKind;
  label: string;
  icon: string;
  scale: number;
  opening: number;
}> = [
  { value: 'ruler', label: 'Righello', icon: '📏', scale: 1, opening: 0 },
  { value: 'setsquare', label: 'Squadretta', icon: '📐', scale: 1, opening: 0 },
  { value: 'protractor', label: 'Goniometro', icon: '🧭', scale: 1, opening: 0 },
  { value: 'compass', label: 'Compasso', icon: '🖊️', scale: 1, opening: 190 },
];

export function createInstrument(
  kind: GeometryInstrumentKind,
  x = 0,
  y = 0,
): GeometryInstrument {
  const preset = GEOMETRY_INSTRUMENTS.find((entry) => entry.value === kind) ?? GEOMETRY_INSTRUMENTS[0];
  return {
    id: createId('geo'),
    kind,
    x,
    y,
    rotation: 0,
    scale: preset.scale,
    opening: preset.opening,
  };
}

export function createPage(background?: PageBackground) {
  return {
    id: createId('page'),
    background: { ...(background ?? DEFAULT_BACKGROUND) },
    objects: [],
    instruments: [],
  };
}

export function fontStack(font: TextFont): string {
  return TEXT_FONTS.find((entry) => entry.value === font)?.family ?? "'Nunito', Arial, sans-serif";
}

export function isDarkColor(hex: string): boolean {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return false;
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.45;
}
