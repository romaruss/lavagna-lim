// Adapted from AccuScan's decode.ts (MIT); see public/models/ACCUSCAN-LICENSE.txt.
export const BLANK = 0;
export const CHARSET: readonly string[] = [
  '<blank>',
  ...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)),
];
export const NUM_CLASSES = CHARSET.length;

export interface LogProbs {
  data: Float32Array | Float64Array;
  frames: number;
  classes: number;
}

export interface Decoded {
  text: string;
  confidences: number[];
}

const at = (lp: LogProbs, t: number, c: number): number => lp.data[t * lp.classes + c] ?? -Infinity;

export function greedyDecode(lp: LogProbs): Decoded {
  const labels: number[] = [];
  const confidences: number[] = [];
  let previous = -1;
  for (let t = 0; t < lp.frames; t++) {
    let best = 0;
    let bestValue = at(lp, t, 0);
    for (let c = 1; c < lp.classes; c++) {
      const v = at(lp, t, c);
      if (v > bestValue) {
        bestValue = v;
        best = c;
      }
    }
    const p = Math.exp(bestValue);
    if (best !== BLANK && best !== previous) {
      labels.push(best);
      confidences.push(p);
    } else if (best !== BLANK && best === previous) {
      confidences[confidences.length - 1] = Math.max(confidences[confidences.length - 1] ?? 0, p);
    }
    previous = best;
  }
  return {
    text: labels.map((index) => CHARSET[index] ?? '').join(''),
    confidences,
  };
}
