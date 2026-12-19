import type { CellCoord, LettergridDifficulty, LettergridPuzzle } from '../engine/types';
import type {
  LettergridWorkerRequest,
  LettergridWorkerResponse,
  SolveBoardResult,
  ValidatePathResult,
} from './lettergridWasmWorker';

export interface LettergridWasmClient {
  dailyPuzzle(date: string, difficulty: LettergridDifficulty): Promise<LettergridPuzzle>;
  practicePuzzle(seed: number, difficulty: LettergridDifficulty): Promise<LettergridPuzzle>;
  validatePath(puzzle: LettergridPuzzle, path: readonly CellCoord[]): Promise<ValidatePathResult>;
  solveBoard(puzzle: LettergridPuzzle): Promise<SolveBoardResult>;
  scoreWord(word: string, minWordLen: number): Promise<number>;
}

interface PendingCall {
  readonly resolve: (value: LettergridWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

function createWorkerClient(): LettergridWasmClient {
  let worker: Worker | null = null;
  let nextId = 1;
  const pending = new Map<number, PendingCall>();

  function resetWorker(reason: Error) {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    for (const [id, entry] of pending) {
      pending.delete(id);
      entry.reject(reason);
    }
  }

  function ensureWorker(): Worker {
    if (worker) {
      return worker;
    }
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are unavailable in this environment.');
    }

    const created = new Worker(new URL('./lettergridWasmWorker.ts', import.meta.url), {
      type: 'module',
    });

    created.addEventListener('message', (event: MessageEvent<LettergridWorkerResponse>) => {
      const response = event.data;
      const entry = pending.get(response.id);
      if (!entry) {
        return;
      }
      pending.delete(response.id);
      entry.resolve(response);
    });

    created.addEventListener('error', (event) => {
      resetWorker(new Error(event.message || 'Lettergrid WASM worker crashed.'));
    });

    worker = created;
    return created;
  }

  function sendRequest(
    buildRequest: (id: number) => LettergridWorkerRequest,
  ): Promise<LettergridWorkerResponse> {
    const id = nextId;
    nextId += 1;

    return new Promise((resolve, reject) => {
      try {
        const activeWorker = ensureWorker();
        pending.set(id, { resolve, reject });
        activeWorker.postMessage(buildRequest(id));
      } catch (err: unknown) {
        pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  return {
    async dailyPuzzle(date: string, difficulty: LettergridDifficulty): Promise<LettergridPuzzle> {
      const response = await sendRequest((id) => ({ id, kind: 'dailyPuzzle', date, difficulty }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'dailyPuzzle') {
        throw new Error('Unexpected worker response kind for dailyPuzzle.');
      }
      return response.result;
    },

    async practicePuzzle(
      seed: number,
      difficulty: LettergridDifficulty,
    ): Promise<LettergridPuzzle> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'practicePuzzle',
        seed,
        difficulty,
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'practicePuzzle') {
        throw new Error('Unexpected worker response kind for practicePuzzle.');
      }
      return response.result;
    },

    async validatePath(
      puzzle: LettergridPuzzle,
      path: readonly CellCoord[],
    ): Promise<ValidatePathResult> {
      const response = await sendRequest((id) => ({ id, kind: 'validatePath', puzzle, path }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'validatePath') {
        throw new Error('Unexpected worker response kind for validatePath.');
      }
      return response.result;
    },

    async solveBoard(puzzle: LettergridPuzzle): Promise<SolveBoardResult> {
      const response = await sendRequest((id) => ({ id, kind: 'solveBoard', puzzle }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'solveBoard') {
        throw new Error('Unexpected worker response kind for solveBoard.');
      }
      return response.result;
    },

    async scoreWord(word: string, minWordLen: number): Promise<number> {
      const response = await sendRequest((id) => ({ id, kind: 'scoreWord', word, minWordLen }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'scoreWord') {
        throw new Error('Unexpected worker response kind for scoreWord.');
      }
      return response.result;
    },
  };
}

let defaultClient: LettergridWasmClient | null = null;

export function getDefaultLettergridWasmClient(): LettergridWasmClient {
  if (!defaultClient) {
    defaultClient = createWorkerClient();
  }
  return defaultClient;
}
