import type { StrokeObject } from '../types';
import { getRecognitionClient } from './client';
import { EmptyImageError, preprocess, rgbaToGray, type GrayImage, type ModelInput } from './preprocess';

export class RecognitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecognitionError';
  }
}

export interface RecognitionResult {
  text: string;
  lines: string[];
  confidence: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface StrokeWithBox {
  stroke: StrokeObject;
  box: Box;
}

interface LineGroup {
  items: StrokeWithBox[];
  box: Box;
}

function strokeBox(stroke: StrokeObject): Box | null {
  if (!stroke.points.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of stroke.points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  const radius = Math.max(1, stroke.width / 2);
  return {
    left: left - radius,
    top: top - radius,
    right: right + radius,
    bottom: bottom + radius,
  };
}

function groupIntoLines(strokes: StrokeObject[]): LineGroup[] {
  const items = strokes
    .map((stroke) => ({ stroke, box: strokeBox(stroke) }))
    .filter((item): item is StrokeWithBox => item.box !== null)
    .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);

  const groups: LineGroup[] = [];
  for (const item of items) {
    const itemHeight = Math.max(1, item.box.bottom - item.box.top);
    const itemCenter = (item.box.top + item.box.bottom) / 2;
    let best: LineGroup | null = null;
    let bestDistance = Infinity;
    for (const group of groups) {
      const groupHeight = Math.max(1, group.box.bottom - group.box.top);
      const groupCenter = (group.box.top + group.box.bottom) / 2;
      const overlap = Math.min(group.box.bottom, item.box.bottom) - Math.max(group.box.top, item.box.top);
      const centerDistance = Math.abs(groupCenter - itemCenter);
      const maxHeight = Math.max(groupHeight, itemHeight);
      const minHeight = Math.min(groupHeight, itemHeight);
      const hasSmallSide = minHeight < maxHeight * 0.4;
      const tolerance = maxHeight * (hasSmallSide ? 1.1 : 0.6);
      const hasSignificantOverlap = overlap > minHeight * 0.35;
      if ((hasSignificantOverlap || centerDistance < tolerance) && centerDistance < bestDistance) {
        best = group;
        bestDistance = centerDistance;
      }
    }
    if (best) {
      best.items.push(item);
      best.box = {
        left: Math.min(best.box.left, item.box.left),
        top: Math.min(best.box.top, item.box.top),
        right: Math.max(best.box.right, item.box.right),
        bottom: Math.max(best.box.bottom, item.box.bottom),
      };
    } else {
      groups.push({ items: [item], box: { ...item.box } });
    }
  }
  return groups.sort((a, b) => a.box.top - b.box.top);
}

function rasterizeLine(group: LineGroup): GrayImage {
  const rawWidth = Math.max(1, group.box.right - group.box.left);
  const rawHeight = Math.max(1, group.box.bottom - group.box.top);
  const padding = 16;
  let scale = Math.min(4, Math.max(1, 96 / rawHeight));
  const maxSide = 4096;
  const totalWidth = rawWidth + padding * 2;
  const totalHeight = rawHeight + padding * 2;
  if (totalWidth * scale > maxSide) scale = maxSide / totalWidth;
  if (totalHeight * scale > maxSide) scale = maxSide / totalHeight;

  const width = Math.max(8, Math.ceil(totalWidth * scale));
  const height = Math.max(8, Math.ceil(totalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new RecognitionError('canvas-unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate((padding - group.box.left) * scale, (padding - group.box.top) * scale);

  for (const item of group.items) {
    const stroke = item.stroke;
    const lineWidth = Math.max(2, stroke.width * scale);
    ctx.lineWidth = lineWidth;
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(
        stroke.points[0].x * scale,
        stroke.points[0].y * scale,
        lineWidth / 2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * scale, stroke.points[0].y * scale);
    for (let index = 1; index < stroke.points.length; index++) {
      ctx.lineTo(stroke.points[index].x * scale, stroke.points[index].y * scale);
    }
    ctx.stroke();
  }
  const data = ctx.getImageData(0, 0, width, height);
  return rgbaToGray(data.data, width, height);
}

export function prepareStrokeLines(strokes: StrokeObject[]): ModelInput[] {
  const penStrokes = strokes.filter(
    (stroke) => stroke.tool === 'pen' && stroke.points.length > 0,
  );
  if (!penStrokes.length) throw new RecognitionError('no-pen-strokes');
  const inputs: ModelInput[] = [];
  for (const group of groupIntoLines(penStrokes)) {
    try {
      inputs.push(preprocess(rasterizeLine(group)));
    } catch (error: unknown) {
      if (!(error instanceof EmptyImageError)) throw error;
    }
  }
  return inputs;
}

export async function recognizeStrokes(strokes: StrokeObject[]): Promise<RecognitionResult> {
  const inputs = prepareStrokeLines(strokes);
  const client = getRecognitionClient();
  const lines: string[] = [];
  let confidenceSum = 0;
  let confidenceCount = 0;

  for (const input of inputs) {
    const result = await client.recognise(input);
    const text = result.text.trim();
    if (!text) continue;
    lines.push(text);
    for (const value of result.confidences) {
      confidenceSum += value;
      confidenceCount += 1;
    }
  }

  if (!lines.length) throw new RecognitionError('empty-result');
  return {
    text: lines.join('\n'),
    lines,
    confidence: confidenceCount > 0 ? confidenceSum / confidenceCount : 0,
  };
}
