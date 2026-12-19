import type { ClearingsDifficulty, ClearingsPuzzle, ClearingsRevealResult } from '../engine/types';
import type { ClearingsWorkerRequest, ClearingsWorkerResponse } from './clearingsWasmWorker';

export interface ClearingsWasmClient {
  dailyPuzzle(date: string, difficulty: ClearingsDifficulty): Promise<ClearingsPuzzle>;
  practicePuzzle(seed: number, difficulty: ClearingsDifficulty): Promise<ClearingsPuzzle>;
  floodReveal(
    puzzle: ClearingsPuzzle,
    revealed: readonly boolean[],
    flagged: readonly boolean[],
    row: number,
    col: number,
  ): Promise<ClearingsRevealResult>;
  chordReveal(
    puzzle: ClearingsPuzzle,
    revealed: readonly boolean[],
    flagged: readonly boolean[],
    row: number,
    col: number,
  ): Promise<ClearingsRevealResult>;
  verifySession(puzzle: ClearingsPuzzle, revealed: readonly boolean[]): Promise<boolean>;
}

interface PendingCall {
  readonly resolve: (value: ClearingsWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

class WorkerClearingsClient implements ClearingsWasmClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();

  private getWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./clearingsWasmWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent<ClearingsWorkerResponse>) => {
      const msg = event.data;
      const call = this.pending.get(msg.id);
      if (!call) {
        return;
      }
      this.pending.delete(msg.id);
      if (msg.ok) {
        call.resolve(msg);
      } else {
        call.reject(new Error(msg.error));
      }
    });
    worker.addEventListener('error', (event) => {
      const err = new Error(event.message || 'Clearings WASM worker crashed.');
      for (const [, call] of this.pending) {
        call.reject(err);
      }
      this.pending.clear();
      this.worker?.terminate();
      this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  private send(req: ClearingsWorkerRequest): Promise<ClearingsWorkerResponse> {
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      this.getWorker().postMessage(req);
    });
  }

  async dailyPuzzle(date: string, difficulty: ClearingsDifficulty): Promise<ClearingsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'dailyPuzzle', date, difficulty });
    if (resp.ok && resp.kind === 'dailyPuzzle') {
      return resp.result;
    }
    throw new Error('Unexpected response from Clearings WASM worker.');
  }

  async practicePuzzle(seed: number, difficulty: ClearingsDifficulty): Promise<ClearingsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'practicePuzzle', seed, difficulty });
    if (resp.ok && resp.kind === 'practicePuzzle') {
      return resp.result;
    }
    throw new Error('Unexpected response from Clearings WASM worker.');
  }

  async floodReveal(
    puzzle: ClearingsPuzzle,
    revealed: readonly boolean[],
    flagged: readonly boolean[],
    row: number,
    col: number,
  ): Promise<ClearingsRevealResult> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'floodReveal',
      puzzle,
      revealed,
      flagged,
      row,
      col,
    });
    if (resp.ok && resp.kind === 'floodReveal') {
      return resp.result;
    }
    throw new Error('Unexpected response from Clearings WASM worker.');
  }

  async chordReveal(
    puzzle: ClearingsPuzzle,
    revealed: readonly boolean[],
    flagged: readonly boolean[],
    row: number,
    col: number,
  ): Promise<ClearingsRevealResult> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'chordReveal',
      puzzle,
      revealed,
      flagged,
      row,
      col,
    });
    if (resp.ok && resp.kind === 'chordReveal') {
      return resp.result;
    }
    throw new Error('Unexpected response from Clearings WASM worker.');
  }

  async verifySession(puzzle: ClearingsPuzzle, revealed: readonly boolean[]): Promise<boolean> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'verifySession',
      puzzle,
      revealed,
    });
    if (resp.ok && resp.kind === 'verifySession') {
      return resp.result;
    }
    throw new Error('Unexpected response from Clearings WASM worker.');
  }
}

let defaultClient: ClearingsWasmClient | null = null;

export function getDefaultClearingsWasmClient(): ClearingsWasmClient {
  if (!defaultClient) {
    defaultClient = new WorkerClearingsClient();
  }
  return defaultClient;
}
