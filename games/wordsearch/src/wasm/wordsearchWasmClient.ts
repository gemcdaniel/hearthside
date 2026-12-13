import type {
  WordsearchDifficulty,
  WordsearchPuzzle,
  WordsearchSelection,
  WordsearchThemeInfo,
} from '../engine/types';
import type { WordsearchWorkerRequest, WordsearchWorkerResponse } from './wordsearchWasmWorker';

export interface WordsearchWasmClient {
  dailyPuzzle(date: string, difficulty: WordsearchDifficulty): Promise<WordsearchPuzzle>;
  practicePuzzle(
    seed: number,
    difficulty: WordsearchDifficulty,
    theme?: string,
  ): Promise<WordsearchPuzzle>;
  listThemes(): Promise<readonly WordsearchThemeInfo[]>;
  validateSelection(
    puzzle: WordsearchPuzzle,
    selection: WordsearchSelection,
  ): Promise<{ readonly valid: boolean; readonly word?: string }>;
}

interface PendingCall {
  readonly resolve: (value: WordsearchWorkerResponse) => void;
  readonly reject: (reason: Error) => void;
}

function createWorkerClient(): WordsearchWasmClient {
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

    const created = new Worker(new URL('./wordsearchWasmWorker.ts', import.meta.url), {
      type: 'module',
    });

    created.addEventListener('message', (event: MessageEvent<WordsearchWorkerResponse>) => {
      const response = event.data;
      const entry = pending.get(response.id);
      if (!entry) {
        return;
      }
      pending.delete(response.id);
      entry.resolve(response);
    });

    created.addEventListener('error', (event) => {
      resetWorker(new Error(event.message || 'Word Search WASM worker crashed.'));
    });

    worker = created;
    return created;
  }

  function sendRequest(
    buildRequest: (id: number) => WordsearchWorkerRequest,
  ): Promise<WordsearchWorkerResponse> {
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
    async dailyPuzzle(date: string, difficulty: WordsearchDifficulty): Promise<WordsearchPuzzle> {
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
      difficulty: WordsearchDifficulty,
      theme?: string,
    ): Promise<WordsearchPuzzle> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'practicePuzzle',
        seed,
        difficulty,
        ...(theme ? { theme } : {}),
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'practicePuzzle') {
        throw new Error('Unexpected worker response kind for practicePuzzle.');
      }
      return response.result;
    },

    async listThemes(): Promise<readonly WordsearchThemeInfo[]> {
      const response = await sendRequest((id) => ({ id, kind: 'listThemes' }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'listThemes') {
        throw new Error('Unexpected worker response kind for listThemes.');
      }
      return response.result;
    },

    async validateSelection(
      puzzle: WordsearchPuzzle,
      selection: WordsearchSelection,
    ): Promise<{ readonly valid: boolean; readonly word?: string }> {
      const response = await sendRequest((id) => ({
        id,
        kind: 'validateSelection',
        puzzle,
        selection,
      }));
      if (!response.ok) {
        throw new Error(response.error);
      }
      if (response.kind !== 'validateSelection') {
        throw new Error('Unexpected worker response kind for validateSelection.');
      }
      return response.result;
    },
  };
}

let defaultClient: WordsearchWasmClient | null = null;

export function getDefaultWordsearchWasmClient(): WordsearchWasmClient {
  if (!defaultClient) {
    defaultClient = createWorkerClient();
  }
  return defaultClient;
}
