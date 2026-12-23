import type {
  GeometryInstrument,
  GeometryInstrumentKind,
  PageBackground,
  PatternKind,
  TextFont,
  WhiteboardSettings,
} from './types';
import type { MessageKey } from './i18n/locales/it';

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

export const PEN_WIDTHS: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'option.fine', value: 2.5 },
  { labelKey: 'option.medium', value: 5 },
  { labelKey: 'option.thick', value: 9 },
  { labelKey: 'option.maxi', value: 15 },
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

export const HIGHLIGHTER_WIDTHS: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'option.narrow', value: 16 },
  { labelKey: 'option.medium', value: 26 },
  { labelKey: 'option.wide', value: 38 },
];

export const ERASER_SIZES: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'eraserSize.small', value: 18 },
  { labelKey: 'eraserSize.medium', value: 34 },
  { labelKey: 'eraserSize.large', value: 58 },
];

export const BACKGROUND_COLORS: Array<{ labelKey: MessageKey; value: string }> = [
  { labelKey: 'background.white', value: '#ffffff' },
  { labelKey: 'background.cream', value: '#fff7df' },
  { labelKey: 'background.sky', value: '#eaf6ff' },
  { labelKey: 'background.greenBoard', value: '#14532d' },
  { labelKey: 'background.blackBoard', value: '#111827' },
  { labelKey: 'background.pink', value: '#fff1f4' },
];

export const PATTERN_COLORS: Array<{ labelKey: MessageKey; value: string }> = [
  { labelKey: 'patternColor.lightGray', value: '#cbd5e1' },
  { labelKey: 'patternColor.azure', value: '#7dd3fc' },
  { labelKey: 'patternColor.pink', value: '#f9a8d4' },
  { labelKey: 'patternColor.green', value: '#86efac' },
  { labelKey: 'patternColor.white', value: '#f8fafc' },
  { labelKey: 'patternColor.black', value: '#334155' },
];

export const PATTERNS: Array<{
  value: PatternKind;
  labelKey: MessageKey;
  hintKey: MessageKey;
}> = [
  { value: 'none', labelKey: 'pattern.none.label', hintKey: 'pattern.none.hint' },
  { value: 'lines', labelKey: 'pattern.lines.label', hintKey: 'pattern.lines.hint' },
  { value: 'primary', labelKey: 'pattern.primary.label', hintKey: 'pattern.primary.hint' },
  { value: 'squares', labelKey: 'pattern.squares.label', hintKey: 'pattern.squares.hint' },
  { value: 'dots', labelKey: 'pattern.dots.label', hintKey: 'pattern.dots.hint' },
];

export const TEXT_FONTS: Array<{
  value: TextFont;
  labelKey: MessageKey;
  family: string;
}> = [
  { value: 'print', labelKey: 'font.print', family: "'Nunito', Arial, sans-serif" },
  {
    value: 'uppercase',
    labelKey: 'font.uppercase',
    family: "'Nunito', Arial, sans-serif",
  },
  { value: 'serif', labelKey: 'font.serif', family: 'Verdana, Arial, sans-serif' },
  {
    value: 'hand',
    labelKey: 'font.hand',
    family: "'Patrick Hand', 'Segoe Print', 'Bradley Hand', cursive",
  },
];

export const TEXT_SIZES: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'textSize.small', value: 28 },
  { labelKey: 'textSize.medium', value: 42 },
  { labelKey: 'textSize.large', value: 64 },
  { labelKey: 'textSize.title', value: 92 },
];

export const SHAPE_OPTIONS: Array<{
  value: 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle';
  labelKey: MessageKey;
  icon: string;
}> = [
  { value: 'line', labelKey: 'shape.line', icon: '╱' },
  { value: 'arrow', labelKey: 'shape.arrow', icon: '→' },
  { value: 'rect', labelKey: 'shape.rect', icon: '▭' },
  { value: 'ellipse', labelKey: 'shape.ellipse', icon: '◯' },
  { value: 'triangle', labelKey: 'shape.triangle', icon: '△' },
];

export const SHAPE_STROKE_WIDTHS: Array<{ labelKey: MessageKey; value: number }> = [
  { labelKey: 'option.fine', value: 3 },
  { labelKey: 'option.medium', value: 6 },
  { labelKey: 'option.thick', value: 10 },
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
  labelKey: MessageKey;
  icon: string;
  scale: number;
  opening: number;
}> = [
  { value: 'ruler', labelKey: 'geometry.ruler', icon: '📏', scale: 1, opening: 0 },
  { value: 'setsquare', labelKey: 'geometry.setsquare', icon: '📐', scale: 1, opening: 0 },
  { value: 'protractor', labelKey: 'geometry.protractor', icon: '🧭', scale: 1, opening: 0 },
  { value: 'compass', labelKey: 'geometry.compass', icon: '🖊️', scale: 1, opening: 190 },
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
    protractorMode: 'half',
    setsquareAngle: '45',
    rulerUnit: 'cm',
    pencilDown: true,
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
