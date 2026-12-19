import type { CrownsDifficulty, CrownsPuzzle } from '../engine/types';
import type { CrownsWorkerRequest, CrownsWorkerResponse } from './crownsWasmWorker';

export interface CrownsWasmClient {
  dailyPuzzle(date: string, difficulty: CrownsDifficulty): Promise<CrownsPuzzle>;
  practicePuzzle(seed: number, difficulty: CrownsDifficulty): Promise<CrownsPuzzle>;
  findConflicts(
    size: number,
    regions: readonly number[],
    crowns: readonly boolean[],
  ): Promise<readonly number[]>;
  verifySolution(
    size: number,
    regions: readonly number[],
    crowns: readonly boolean[],
  ): Promise<boolean>;
}

interface PendingCall {
  readonly resolve: (value: CrownsWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

class WorkerCrownsClient implements CrownsWasmClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./crownsWasmWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent<CrownsWorkerResponse>) => {
      const msg = event.data;
      const call = this.pending.get(msg.id);
      if (!call) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        call.resolve(msg);
      } else {
        call.reject(new Error(msg.error));
      }
    });
    worker.addEventListener('error', (event) => {
      const err = new Error(event.message || 'Crowns WASM worker crashed.');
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

  private send(req: CrownsWorkerRequest): Promise<CrownsWorkerResponse> {
    return new Promise((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      this.getWorker().postMessage(req);
    });
  }

  async dailyPuzzle(date: string, difficulty: CrownsDifficulty): Promise<CrownsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'dailyPuzzle', date, difficulty });
    if (resp.ok && resp.kind === 'dailyPuzzle') return resp.result;
    throw new Error('Unexpected response from Crowns WASM worker.');
  }

  async practicePuzzle(seed: number, difficulty: CrownsDifficulty): Promise<CrownsPuzzle> {
    const resp = await this.send({ id: this.nextId++, kind: 'practicePuzzle', seed, difficulty });
    if (resp.ok && resp.kind === 'practicePuzzle') return resp.result;
    throw new Error('Unexpected response from Crowns WASM worker.');
  }

  async findConflicts(
    size: number,
    regions: readonly number[],
    crowns: readonly boolean[],
  ): Promise<readonly number[]> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'findConflicts',
      size,
      regions,
      crowns,
    });
    if (resp.ok && resp.kind === 'findConflicts') return resp.result;
    throw new Error('Unexpected response from Crowns WASM worker.');
  }

  async verifySolution(
    size: number,
    regions: readonly number[],
    crowns: readonly boolean[],
  ): Promise<boolean> {
    const resp = await this.send({
      id: this.nextId++,
      kind: 'verifySolution',
      size,
      regions,
      crowns,
    });
    if (resp.ok && resp.kind === 'verifySolution') return resp.result;
    throw new Error('Unexpected response from Crowns WASM worker.');
  }
}

let defaultClient: CrownsWasmClient | null = null;

export function getDefaultCrownsWasmClient(): CrownsWasmClient {
  if (!defaultClient) {
    defaultClient = new WorkerCrownsClient();
  }
  return defaultClient;
}
