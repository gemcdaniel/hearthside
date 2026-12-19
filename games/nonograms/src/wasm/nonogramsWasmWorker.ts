import type { NonogramsCell, NonogramsDifficulty, NonogramsPuzzle } from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideNonogramsWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  verifySolution(requestJson: string): string;
  evaluateLineClues(requestJson: string): string;
}

export type NonogramsWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly difficulty: NonogramsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly difficulty: NonogramsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'verifySolution';
      readonly rowClues: readonly (readonly number[])[];
      readonly colClues: readonly (readonly number[])[];
      readonly grid: readonly boolean[];
    }
  | {
      readonly id: number;
      readonly kind: 'evaluateLineClues';
      readonly line: readonly NonogramsCell[];
      readonly clues: readonly number[];
    };

export type NonogramsWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: NonogramsPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'verifySolution';
      readonly result: boolean;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'evaluateLineClues';
      readonly result: readonly boolean[];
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
    listener: (event: MessageEvent<NonogramsWorkerRequest>) => void,
  ): void;
  postMessage(message: NonogramsWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideNonograms?: HearthsideNonogramsWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/nonograms-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideNonogramsWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Nonograms WASM (${response.status} ${response.statusText}).`);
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
  const glueHref = new URL(GLUE_URL, origin).href;
  await import(/* @vite-ignore */ glueHref);
  if (typeof workerScope.Go !== 'function') {
    throw new Error('Go WASM runtime did not expose global Go constructor.');
  }
  return workerScope.Go;
}

async function loadNonogramsApi(): Promise<HearthsideNonogramsWasmApi> {
  if (workerScope.hearthsideNonograms) {
    return workerScope.hearthsideNonograms;
  }
  const origin = workerScope.location.origin;
  const GoCtor = await ensureGoGlueLoaded(origin);
  const go = new GoCtor();
  const instance = await instantiateWasm(`${origin}${WASM_URL}`, go.importObject);
  void go.run(instance);

  const deadline = Date.now() + 5000;
  while (!workerScope.hearthsideNonograms && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!workerScope.hearthsideNonograms) {
    throw new Error('Nonograms WASM engine failed to initialize hearthsideNonograms.');
  }
  return workerScope.hearthsideNonograms;
}

function getApi(): Promise<HearthsideNonogramsWasmApi> {
  if (!cachedApiPromise) {
    cachedApiPromise = loadNonogramsApi().catch((err: unknown) => {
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
    throw new Error(parsed.error || 'Nonograms engine returned an error.');
  }
  return parsed;
}

workerScope.addEventListener('message', (event: MessageEvent<NonogramsWorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      const api = await getApi();

      switch (req.kind) {
        case 'dailyPuzzle': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly puzzle: NonogramsPuzzle;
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
            readonly puzzle: NonogramsPuzzle;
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
        case 'verifySolution': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly valid: boolean;
            readonly error?: string;
          }>(
            api.verifySolution(
              JSON.stringify({
                rowClues: req.rowClues,
                colClues: req.colClues,
                grid: req.grid,
              }),
            ),
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'verifySolution',
            result: Boolean(parsed.valid),
          });
          return;
        }
        case 'evaluateLineClues': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly satisfied: readonly boolean[];
            readonly error?: string;
          }>(api.evaluateLineClues(JSON.stringify({ line: req.line, clues: req.clues })));
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'evaluateLineClues',
            result: parsed.satisfied ?? [],
          });
          return;
        }
      }
    } catch (err: unknown) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Nonograms WASM worker error.',
      });
    }
  })();
});
