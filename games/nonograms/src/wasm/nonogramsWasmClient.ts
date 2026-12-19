import type { NonogramsCell, NonogramsDifficulty, NonogramsPuzzle } from '../engine/types';
import type { NonogramsWorkerRequest, NonogramsWorkerResponse } from './nonogramsWasmWorker';

export interface NonogramsWasmClient {
  dailyPuzzle(date: string, difficulty: NonogramsDifficulty): Promise<NonogramsPuzzle>;
  practicePuzzle(seed: number, difficulty: NonogramsDifficulty): Promise<NonogramsPuzzle>;
  verifySolution(
    rowClues: readonly (readonly number[])[],
    colClues: readonly (readonly number[])[],
    grid: readonly boolean[],
  ): Promise<boolean>;
  evaluateLineClues(
    line: readonly NonogramsCell[],
    clues: readonly number[],
  ): Promise<readonly boolean[]>;
}

interface PendingCall {
  readonly resolve: (value: NonogramsWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

class WorkerNonogramsClient implements NonogramsWasmClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();

  private getWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL('./nonogramsWasmWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent<NonogramsWorkerResponse>) => {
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
      const err = new Error(event.message || 'Nonograms WASM worker crashed.');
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

  private send(req: NonogramsWorkerRequest): Promise<NonogramsWorkerResponse> {
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      this.getWorker().postMessage(req);
    });
  }

  async dailyPuzzle(date: string, difficulty: NonogramsDifficulty): Promise<NonogramsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'dailyPuzzle', date, difficulty });
    if (resp.ok && resp.kind === 'dailyPuzzle') {
      return resp.result;
    }
    throw new Error('Unexpected response from Nonograms WASM worker.');
  }

  async practicePuzzle(seed: number, difficulty: NonogramsDifficulty): Promise<NonogramsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'practicePuzzle', seed, difficulty });
    if (resp.ok && resp.kind === 'practicePuzzle') {
      return resp.result;
    }
    throw new Error('Unexpected response from Nonograms WASM worker.');
  }

  async verifySolution(
    rowClues: readonly (readonly number[])[],
    colClues: readonly (readonly number[])[],
    grid: readonly boolean[],
  ): Promise<boolean> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'verifySolution',
      rowClues,
      colClues,
      grid,
    });
    if (resp.ok && resp.kind === 'verifySolution') {
      return resp.result;
    }
    throw new Error('Unexpected response from Nonograms WASM worker.');
  }

  async evaluateLineClues(
    line: readonly NonogramsCell[],
    clues: readonly number[],
  ): Promise<readonly boolean[]> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'evaluateLineClues',
      line,
      clues,
    });
    if (resp.ok && resp.kind === 'evaluateLineClues') {
      return resp.result;
    }
    throw new Error('Unexpected response from Nonograms WASM worker.');
  }
}

let defaultClient: NonogramsWasmClient | null = null;

export function getDefaultNonogramsWasmClient(): NonogramsWasmClient {
  if (!defaultClient) {
    defaultClient = new WorkerNonogramsClient();
  }
  return defaultClient;
}
