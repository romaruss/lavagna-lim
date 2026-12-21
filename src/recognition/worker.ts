/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import { greedyDecode, NUM_CLASSES } from './decode';
import { INPUT_HEIGHT } from './preprocess';
import type { RecogniseRequest, WorkerResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const workerPath = self.location.pathname;
const assetsIndex = workerPath.indexOf('/assets/');
const basePath = assetsIndex >= 0 ? workerPath.slice(0, assetsIndex + 1) : '/';
const modelUrl = `${basePath}models/accuscan-model.onnx`;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: `${basePath}ort/ort-wasm-simd-threaded.wasm` };

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const response = await fetch(modelUrl);
      if (!response.ok) throw new Error(`model download failed (HTTP ${response.status})`);
      const model = new Uint8Array(await response.arrayBuffer());
      return ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    })().catch((error: unknown) => {
      sessionPromise = null;
      throw error;
    });
  }
  return sessionPromise;
}

async function recognise(request: RecogniseRequest): Promise<WorkerResponse> {
  try {
    const session = await getSession();
    const started = performance.now();
    const image = new ort.Tensor('float32', request.input, [1, 1, INPUT_HEIGHT, request.width]);
    const outputs = await session.run({ image });
    const out: ort.Tensor | undefined = outputs['log_probs'];
    if (!out || out.dims[2] !== NUM_CLASSES) throw new Error('unexpected model output');
    const data = (await out.getData()) as Float32Array;
    const frames = out.dims[0] ?? 0;
    out.dispose();
    const decoded = greedyDecode({ data, frames, classes: NUM_CLASSES });
    return {
      type: 'result',
      id: request.id,
      result: {
        text: decoded.text,
        confidences: decoded.confidences,
        inferenceMs: performance.now() - started,
      },
    };
  } catch (error: unknown) {
    return {
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

self.onmessage = (event: MessageEvent<RecogniseRequest>) => {
  void recognise(event.data).then((response) => self.postMessage(response));
};
