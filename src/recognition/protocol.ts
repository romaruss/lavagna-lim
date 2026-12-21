export interface Recognition {
  text: string;
  confidences: number[];
  inferenceMs: number;
}

export interface RecogniseRequest {
  type: 'recognise';
  id: number;
  input: Float32Array;
  width: number;
}

export type WorkerResponse =
  | { type: 'result'; id: number; result: Recognition }
  | { type: 'error'; id: number; message: string };
