import type {
  EvaluatedGuess,
  HardModeViolation,
  QuordleBoardState,
  TileState,
  WordtilesMode,
  WordtilesPuzzle,
} from '../engine/types';
import type { WordtilesWorkerRequest, WordtilesWorkerResponse } from './wordtilesWasmWorker';

export interface WordtilesWasmClient {
  dailyPuzzle(date: string, mode: WordtilesMode): Promise<WordtilesPuzzle>;
  practicePuzzle(seed: number, mode: WordtilesMode): Promise<WordtilesPuzzle>;
  isValidGuess(length: number, word: string): Promise<boolean>;
  evaluateGuess(target: string, guess: string): Promise<readonly TileState[]>;
  validateHardMode(
    history: readonly EvaluatedGuess[],
    candidate: string,
  ): Promise<{ readonly valid: boolean; readonly violation?: HardModeViolation }>;
  validateQuordleHardMode?(
    boards: readonly QuordleBoardState[],
    candidate: string,
  ): Promise<{ readonly valid: boolean; readonly violation?: HardModeViolation }>;
  evaluateQuordle?(
    targets: readonly string[],
    guesses: readonly string[],
  ): Promise<{ readonly boards: readonly QuordleBoardState[] }>;
}

interface PendingCall {
  readonly resolve: (value: WordtilesWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

function createWorkerClient(): WordtilesWasmClient {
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

    const created = new Worker(new URL('./wordtilesWasmWorker.ts', import.meta.url), {
      type: 'module',
    });

    created.addEventListener('message', (event: MessageEvent<WordtilesWorkerResponse>) => {
      const response = event.data;
      const entry = pending.get(response.id);
      if (!entry) {
        return;
      }
      pending.delete(response.id);
      entry.resolve(response);
    });

    created.addEventListener('error', (event) => {
      resetWorker(new Error(event.message || 'Wordtiles WASM worker crashed.'));
    });

    worker = created;
    return created;
  }

  function sendRequest(
    buildRequest: (id: number) => WordtilesWorkerRequest,
  ): Promise<WordtilesWorkerResponse> {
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
    async dailyPuzzle(date: string, mode: WordtilesMode): Promise<WordtilesPuzzle> {
      const response = await sendRequest((id) => ({ id, kind: 'dailyPuzzle', date, mode }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'dailyPuzzle') {
        throw new Error('Unexpected worker response kind for dailyPuzzle.');
      }
      return response.result;
    },

    async practicePuzzle(seed: number, mode: WordtilesMode): Promise<WordtilesPuzzle> {
      const response = await sendRequest((id) => ({ id, kind: 'practicePuzzle', seed, mode }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'practicePuzzle') {
        throw new Error('Unexpected worker response kind for practicePuzzle.');
      }
      return response.result;
    },

    async isValidGuess(length: number, word: string): Promise<boolean> {
      const response = await sendRequest((id) => ({ id, kind: 'isValidGuess', length, word }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'isValidGuess') {
        throw new Error('Unexpected worker response kind for isValidGuess.');
      }
      return response.result;
    },

    async evaluateGuess(target: string, guess: string): Promise<readonly TileState[]> {
      const response = await sendRequest((id) => ({ id, kind: 'evaluateGuess', target, guess }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'evaluateGuess') {
        throw new Error('Unexpected worker response kind for evaluateGuess.');
      }
      return response.result;
    },

    async validateHardMode(
      history: readonly EvaluatedGuess[],
      candidate: string,
    ): Promise<{ readonly valid: boolean; readonly violation?: HardModeViolation }> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'validateHardMode',
        history,
        candidate,
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'validateHardMode') {
        throw new Error('Unexpected worker response kind for validateHardMode.');
      }
      return response.result;
    },

    async validateQuordleHardMode(
      boards: readonly QuordleBoardState[],
      candidate: string,
    ): Promise<{ readonly valid: boolean; readonly violation?: HardModeViolation }> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'validateQuordleHardMode',
        boards,
        candidate,
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'validateQuordleHardMode') {
        throw new Error('Unexpected worker response kind for validateQuordleHardMode.');
      }
      return response.result;
    },

    async evaluateQuordle(
      targets: readonly string[],
      guesses: readonly string[],
    ): Promise<{ readonly boards: readonly QuordleBoardState[] }> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'evaluateQuordle',
        targets,
        guesses,
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'evaluateQuordle') {
        throw new Error('Unexpected worker response kind for evaluateQuordle.');
      }
      return response.result;
    },
  };
}

let defaultClient: WordtilesWasmClient | null = null;

export function getDefaultWordtilesWasmClient(): WordtilesWasmClient {
  if (!defaultClient) {
    defaultClient = createWorkerClient();
  }
  return defaultClient;
}
