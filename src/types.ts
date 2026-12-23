export interface Point {
  x: number;
  y: number;
}

export type PatternKind = 'none' | 'lines' | 'primary' | 'squares' | 'dots';

export interface PageBackground {
  color: string;
  pattern: PatternKind;
  patternColor: string;
  patternSize: number;
  image: string | null;
  imageWidth: number;
  imageHeight: number;
}

export interface StrokeObject {
  id: string;
  type: 'stroke';
  tool: 'pen' | 'highlighter';
  points: Point[];
  color: string;
  width: number;
  opacity: number;
}

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle';

export interface ShapeObject {
  id: string;
  type: 'shape';
  shape: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  fill: string | null;
  strokeWidth: number;
  rotation: number;
}

export type TextFont = 'print' | 'uppercase' | 'serif' | 'hand';

export interface TextObject {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
  fontFamily: TextFont;
  rotation: number;
}

export interface ImageObject {
  id: string;
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  rotation: number;
}

export type BoardObject = StrokeObject | ShapeObject | TextObject | ImageObject;

export type GeometryInstrumentKind = 'ruler' | 'setsquare' | 'protractor' | 'compass';
export type ProtractorMode = 'half' | 'full';
export type SetsquareAngle = '30' | '45';
export type RulerUnit = 'cm' | 'inch';

export interface GeometryInstrument {
  id: string;
  kind: GeometryInstrumentKind;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  opening: number;
  protractorMode: ProtractorMode;
  setsquareAngle: SetsquareAngle;
  rulerUnit: RulerUnit;
  pencilDown?: boolean;
}

export interface WhiteboardPage {
  id: string;
  background: PageBackground;
  objects: BoardObject[];
  instruments?: GeometryInstrument[];
}

export interface WhiteboardDocument {
  app: 'lavagna-interattiva';
  version: 1;
  pages: WhiteboardPage[];
  activePageId: string;
  exportedAt?: string;
}

export interface WhiteboardSettings {
  penColor: string;
  penWidth: number;
  highlighterColor: string;
  highlighterWidth: number;
  eraserSize: number;
  shapeKind: ShapeKind;
  shapeColor: string;
  shapeFill: boolean;
  shapeFillColor: string;
  shapeStrokeWidth: number;
  textColor: string;
  textSize: number;
  textFont: TextFont;
}

export interface WhiteboardProfile {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  lastActiveDate: string | null;
  lastActiveSaveId: string | null;
}

export type SaveKind = 'daily' | 'manual';

export interface WhiteboardSaveSummary {
  id: string;
  profileId: string;
  dateKey: string;
  kind: SaveKind;
  title: string;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  objectCount: number;
}

export type ToolId =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'select'
  | 'hand'
  | 'mouse'
  | 'shapes'
  | 'text'
  | 'ruler'
  | 'setsquare'
  | 'protractor'
  | 'compass';

export type ClassToolId = 'dice' | 'number' | 'curtain' | 'timer';

export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RulerState {
  centerX: number;
  centerY: number;
  length: number;
  thickness: number;
  angle: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}
