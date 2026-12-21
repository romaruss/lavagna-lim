import type { ModelInput } from './preprocess';
import type { Recognition, WorkerResponse } from './protocol';

export class RecognitionClient {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (result: Recognition) => void; reject: (error: Error) => void }
  >();

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.result);
      else pending.reject(new Error(message.message));
    };
    this.worker.onerror = (event) => {
      event.preventDefault();
      const error = new Error(event.message || 'recognition worker failed');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    };
  }

  recognise(input: ModelInput): Promise<Recognition> {
    const id = this.nextId++;
    return new Promise<Recognition>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const copy = input.data.slice();
      this.worker.postMessage(
        { type: 'recognise', id, input: copy, width: input.width },
        [copy.buffer],
      );
    });
  }
}

let client: RecognitionClient | null = null;

export function getRecognitionClient(): RecognitionClient {
  client ??= new RecognitionClient();
  return client;
}
