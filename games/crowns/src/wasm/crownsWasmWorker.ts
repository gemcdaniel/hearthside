import type { CrownsDifficulty, CrownsPuzzle } from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideCrownsWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  findConflicts(requestJson: string): string;
  verifySolution(requestJson: string): string;
}

export type CrownsWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly difficulty: CrownsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly difficulty: CrownsDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'findConflicts';
      readonly size: number;
      readonly regions: readonly number[];
      readonly crowns: readonly boolean[];
    }
  | {
      readonly id: number;
      readonly kind: 'verifySolution';
      readonly size: number;
      readonly regions: readonly number[];
      readonly crowns: readonly boolean[];
    };

export type CrownsWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: CrownsPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'findConflicts';
      readonly result: readonly number[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'verifySolution';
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
    listener: (event: MessageEvent<CrownsWorkerRequest>) => void,
  ): void;
  postMessage(message: CrownsWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideCrowns?: HearthsideCrownsWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/crowns-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideCrownsWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Crowns WASM (${response.status} ${response.statusText}).`);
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

async function loadCrownsApi(): Promise<HearthsideCrownsWasmApi> {
  if (workerScope.hearthsideCrowns) {
    return workerScope.hearthsideCrowns;
  }
  const origin = workerScope.location.origin;
  const GoCtor = await ensureGoGlueLoaded(origin);
  const go = new GoCtor();
  const instance = await instantiateWasm(`${origin}${WASM_URL}`, go.importObject);
  void go.run(instance);

  const deadline = Date.now() + 5000;
  while (!workerScope.hearthsideCrowns && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!workerScope.hearthsideCrowns) {
    throw new Error('Crowns WASM engine failed to initialize hearthsideCrowns.');
  }
  return workerScope.hearthsideCrowns;
}

function getApi(): Promise<HearthsideCrownsWasmApi> {
  if (!cachedApiPromise) {
    cachedApiPromise = loadCrownsApi().catch((err: unknown) => {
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
    throw new Error(parsed.error || 'Crowns engine returned an error.');
  }
  return parsed;
}

workerScope.addEventListener('message', (event: MessageEvent<CrownsWorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      const api = await getApi();

      switch (req.kind) {
        case 'dailyPuzzle': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly puzzle: CrownsPuzzle;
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
            readonly puzzle: CrownsPuzzle;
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
        case 'findConflicts': {
          const parsed = parseJsonResponse<{
            readonly ok: boolean;
            readonly conflicts: readonly number[];
            readonly error?: string;
          }>(
            api.findConflicts(
              JSON.stringify({
                size: req.size,
                regions: req.regions,
                crowns: req.crowns,
              }),
            ),
          );
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'findConflicts',
            result: parsed.conflicts ?? [],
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
                size: req.size,
                regions: req.regions,
                crowns: req.crowns,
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
      }
    } catch (err: unknown) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Crowns WASM worker error.',
      });
    }
  })();
});
