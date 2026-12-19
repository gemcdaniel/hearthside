import type {
  CellCoord,
  LettergridDifficulty,
  LettergridPuzzle,
  SolvedWord,
} from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideLettergridWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  validatePath(requestJson: string): string;
  solveBoard(requestJson: string): string;
  scoreWord(requestJson: string): string;
}

export interface ValidatePathResult {
  readonly valid: boolean;
  readonly word?: string;
  readonly score?: number;
  readonly error?: string;
}

export interface SolveBoardResult {
  readonly words: readonly SolvedWord[];
  readonly totalWords: number;
  readonly maxScore: number;
}

export type LettergridWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly difficulty: LettergridDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly difficulty: LettergridDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'validatePath';
      readonly puzzle: LettergridPuzzle;
      readonly path: readonly CellCoord[];
    }
  | {
      readonly id: number;
      readonly kind: 'solveBoard';
      readonly puzzle: LettergridPuzzle;
    }
  | {
      readonly id: number;
      readonly kind: 'scoreWord';
      readonly word: string;
      readonly minWordLen: number;
    };

export type LettergridWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: LettergridPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'validatePath';
      readonly result: ValidatePathResult;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'solveBoard';
      readonly result: SolveBoardResult;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'scoreWord';
      readonly result: number;
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly error: string;
    };

interface WorkerGlobalLike {
  readonly location: { readonly origin: string };
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<LettergridWorkerRequest>) => void,
  ): void;
  postMessage(message: LettergridWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideLettergrid?: HearthsideLettergridWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/lettergrid-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideLettergridWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Lettergrid WASM (${response.status} ${response.statusText}).`);
  }

  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const streamingResult = await WebAssembly.instantiateStreaming(
        response.clone(),
        importObject,
      );
      return streamingResult.instance;
    } catch {
      // Fallback to ArrayBuffer instantiation when MIME type isn't application/wasm.
    }
  }

  const buffer = await response.arrayBuffer();
  const result = await WebAssembly.instantiate(buffer, importObject);
  return result.instance;
}

async function ensureGoGlueLoaded(origin: string): Promise<new () => GoWasmRuntime> {
  if (typeof workerScope.Go === 'function') {
    return workerScope.Go;
  }
  const glueHref = `${origin}${GLUE_URL}`;
  const response = await fetch(glueHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Go WASM glue (${response.status} ${response.statusText}).`);
  }
  const code = await response.text();
  // Evaluate standard Go wasm_exec-go.js in module-worker global scope.
  const runGlue = new Function(code) as () => void;
  runGlue();
  if (typeof workerScope.Go !== 'function') {
    throw new Error('Go WASM runtime did not expose global Go constructor.');
  }
  return workerScope.Go;
}

async function loadLettergridApi(): Promise<HearthsideLettergridWasmApi> {
  if (workerScope.hearthsideLettergrid) {
    return workerScope.hearthsideLettergrid;
  }
  const origin = workerScope.location.origin;
  const GoCtor = await ensureGoGlueLoaded(origin);
  const go = new GoCtor();
  const instance = await instantiateWasm(`${origin}${WASM_URL}`, go.importObject);
  void go.run(instance);

  const deadline = Date.now() + 5000;
  while (!workerScope.hearthsideLettergrid && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!workerScope.hearthsideLettergrid) {
    throw new Error('Lettergrid WASM engine failed to initialize hearthsideLettergrid.');
  }
  return workerScope.hearthsideLettergrid;
}

function getApi(): Promise<HearthsideLettergridWasmApi> {
  if (!cachedApiPromise) {
    cachedApiPromise = loadLettergridApi().catch((err: unknown) => {
      cachedApiPromise = null;
      throw err;
    });
  }
  return cachedApiPromise;
}

function parseJsonResponse<T extends { readonly ok: boolean; readonly error?: string }>(
  raw: string,
): T {
  const parsed = JSON.parse(raw) as T;
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Lettergrid engine returned an error.');
  }
  return parsed;
}

workerScope.addEventListener('message', (event: MessageEvent<LettergridWorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      const api = await getApi();

      switch (req.kind) {
        case 'dailyPuzzle': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly puzzle: LettergridPuzzle;
            readonly error?: string;
          }>(api.dailyPuzzle(JSON.stringify({ date: req.date, difficulty: req.difficulty })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'dailyPuzzle',
            result: parsed.puzzle,
          });
          return;
        }
        case 'practicePuzzle': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly puzzle: LettergridPuzzle;
            readonly error?: string;
          }>(api.practicePuzzle(JSON.stringify({ seed: req.seed, difficulty: req.difficulty })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'practicePuzzle',
            result: parsed.puzzle,
          });
          return;
        }
        case 'validatePath': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly valid: boolean;
            readonly word?: string;
            readonly score?: number;
            readonly error?: string;
          }>(api.validatePath(JSON.stringify({ puzzle: req.puzzle, path: req.path })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'validatePath',
            result: {
              valid: parsed.valid,
              ...(parsed.word ? { word: parsed.word } : {}),
              ...(typeof parsed.score === 'number' ? { score: parsed.score } : {}),
              ...(parsed.error ? { error: parsed.error } : {}),
            },
          });
          return;
        }
        case 'solveBoard': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly words: readonly SolvedWord[];
            readonly totalWords: number;
            readonly maxScore: number;
            readonly error?: string;
          }>(api.solveBoard(JSON.stringify({ puzzle: req.puzzle })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'solveBoard',
            result: {
              words: parsed.words ?? [],
              totalWords: parsed.totalWords ?? 0,
              maxScore: parsed.maxScore ?? 0,
            },
          });
          return;
        }
        case 'scoreWord': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly score: number;
            readonly error?: string;
          }>(api.scoreWord(JSON.stringify({ word: req.word, minWordLen: req.minWordLen })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'scoreWord',
            result: parsed.score,
          });
          return;
        }
      }
    } catch (err: unknown) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Lettergrid WASM worker error.',
      });
    }
  })();
});
