import type { ClearingsDifficulty, ClearingsPuzzle, ClearingsRevealResult } from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideClearingsWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  floodReveal(requestJson: string): string;
  chordReveal(requestJson: string): string;
  verifySession(requestJson: string): string;
}

export type ClearingsWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly difficulty: ClearingsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly difficulty: ClearingsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'floodReveal' | 'chordReveal';
      readonly puzzle: ClearingsPuzzle;
      readonly revealed: readonly boolean[];
      readonly flagged: readonly boolean[];
      readonly row: number;
      readonly col: number;
    }
  | {
      readonly id: number;
      readonly kind: 'verifySession';
      readonly puzzle: ClearingsPuzzle;
      readonly revealed: readonly boolean[];
    };

export type ClearingsWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: ClearingsPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'floodReveal' | 'chordReveal';
      readonly result: ClearingsRevealResult;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'verifySession';
      readonly result: boolean;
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
    listener: (event: MessageEvent<ClearingsWorkerRequest>) => void,
  ): void;
  postMessage(message: ClearingsWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideClearings?: HearthsideClearingsWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/clearings-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideClearingsWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Clearings WASM (${response.status} ${response.statusText}).`);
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

async function loadClearingsApi(): Promise<HearthsideClearingsWasmApi> {
  if (workerScope.hearthsideClearings) {
    return workerScope.hearthsideClearings;
  }
  const origin = workerScope.location.origin;
  const GoCtor = await ensureGoGlueLoaded(origin);
  const go = new GoCtor();
  const instance = await instantiateWasm(`${origin}${WASM_URL}`, go.importObject);
  void go.run(instance);

  const deadline = Date.now() + 5000;
  while (!workerScope.hearthsideClearings && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!workerScope.hearthsideClearings) {
    throw new Error('Clearings WASM engine failed to initialize hearthsideClearings.');
  }
  return workerScope.hearthsideClearings;
}

function getApi(): Promise<HearthsideClearingsWasmApi> {
  if (!cachedApiPromise) {
    cachedApiPromise = loadClearingsApi().catch((err: unknown) => {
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
    throw new Error(parsed.error || 'Clearings engine returned an error.');
  }
  return parsed;
}

workerScope.addEventListener('message', (event: MessageEvent<ClearingsWorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      const api = await getApi();

      switch (req.kind) {
        case 'dailyPuzzle': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly puzzle: ClearingsPuzzle;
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
            readonly puzzle: ClearingsPuzzle;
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
        case 'floodReveal': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly result: ClearingsRevealResult;
            readonly error?: string;
          }>(
            api.floodReveal(
              JSON.stringify({
                puzzle: req.puzzle,
                revealed: req.revealed,
                flagged: req.flagged,
                row: req.row,
                col: req.col,
              }),
            ),
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'floodReveal',
            result: parsed.result,
          });
          return;
        }
        case 'chordReveal': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly result: ClearingsRevealResult;
            readonly error?: string;
          }>(
            api.chordReveal(
              JSON.stringify({
                puzzle: req.puzzle,
                revealed: req.revealed,
                flagged: req.flagged,
                row: req.row,
                col: req.col,
              }),
            ),
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'chordReveal',
            result: parsed.result,
          });
          return;
        }
        case 'verifySession': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly valid: boolean;
            readonly error?: string;
          }>(
            api.verifySession(
              JSON.stringify({
                puzzle: req.puzzle,
                revealed: req.revealed,
              }),
            ),
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'verifySession',
            result: Boolean(parsed.valid),
          });
          return;
        }
      }
    } catch (err: unknown) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Clearings WASM worker error.',
      });
    }
  })();
});
