import type { FreeCellGameState, FreeCellHint, FreeCellMove } from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideFreeCellWasmApi {
  newGame(requestJson: string): string;
  newDailyGame(requestJson: string): string;
  applyMove(requestJson: string): string;
  undo(requestJson: string): string;
  getHint(requestJson: string): string;
  autoCompleteStep(requestJson: string): string;
  setSafeAutoMove(requestJson: string): string;
  importState(requestJson: string): string;
}

export type FreeCellWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly dealNumber: number;
      readonly safeAutoMove: boolean;
    }
  | {
      readonly id: number;
      readonly kind: 'newDailyGame';
      readonly date: string;
      readonly safeAutoMove: boolean;
    }
  | {
      readonly id: number;
      readonly kind: 'applyMove';
      readonly saved: string;
      readonly move: FreeCellMove;
    }
  | { readonly id: number; readonly kind: 'undo'; readonly saved: string }
  | { readonly id: number; readonly kind: 'getHint'; readonly saved: string }
  | { readonly id: number; readonly kind: 'autoCompleteStep'; readonly saved: string }
  | {
      readonly id: number;
      readonly kind: 'setSafeAutoMove';
      readonly saved: string;
      readonly enabled: boolean;
    }
  | { readonly id: number; readonly kind: 'importState'; readonly saved: string };

export type FreeCellWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'bundle';
      readonly state: FreeCellGameState;
      readonly saved: string;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'hint';
      readonly hint: FreeCellHint | null;
    }
  | { readonly id: number; readonly ok: false; readonly error: string };

interface WorkerGlobalLike {
  readonly location: { readonly origin: string };
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<FreeCellWorkerRequest>) => void,
  ): void;
  postMessage(message: FreeCellWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideFreecell?: HearthsideFreeCellWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/freecell-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideFreeCellWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch FreeCell WASM (${response.status} ${response.statusText}).`);
  }
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const streamingResult = await WebAssembly.instantiateStreaming(
        response.clone(),
        importObject,
      );
      return streamingResult.instance;
    } catch {
      // Fallback to ArrayBuffer when MIME type is not application/wasm.
    }
  }
  const buffer = await response.arrayBuffer();
  const compiled = await WebAssembly.instantiate(buffer, importObject);
  return compiled.instance;
}

async function loadApi(): Promise<HearthsideFreeCellWasmApi> {
  if (workerScope.hearthsideFreecell) {
    return workerScope.hearthsideFreecell;
  }
  if (!cachedApiPromise) {
    cachedApiPromise = (async () => {
      if (typeof workerScope.Go !== 'function') {
        const glueHref = new URL(GLUE_URL, workerScope.location.origin).href;
        await import(/* @vite-ignore */ glueHref);
      }
      if (typeof workerScope.Go !== 'function') {
        throw new Error('Go WASM runtime failed to initialize.');
      }
      const go = new workerScope.Go();
      const instance = await instantiateWasm(WASM_URL, go.importObject);
      void go.run(instance).catch(() => {
        cachedApiPromise = null;
        delete workerScope.hearthsideFreecell;
      });
      const startedAt = Date.now();
      while (!workerScope.hearthsideFreecell && Date.now() - startedAt < 5000) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!workerScope.hearthsideFreecell) {
        throw new Error('hearthsideFreecell API not registered by WASM.');
      }
      return workerScope.hearthsideFreecell;
    })().catch((err) => {
      cachedApiPromise = null;
      throw err;
    });
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event: MessageEvent<FreeCellWorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      const parseBundle = (raw: string) => {
        const parsed = JSON.parse(raw) as {
          ok: boolean;
          error?: string;
          state?: FreeCellGameState;
          saved?: string;
        };
        if (!parsed.ok || !parsed.state || !parsed.saved) {
          throw new Error(parsed.error || 'FreeCell engine error');
        }
        workerScope.postMessage({
          id: req.id,
          ok: true,
          kind: 'bundle',
          state: parsed.state,
          saved: parsed.saved,
        });
      };

      switch (req.kind) {
        case 'newGame':
          parseBundle(
            api.newGame(
              JSON.stringify({
                seed: req.seed,
                dealNumber: req.dealNumber,
                safeAutoMove: req.safeAutoMove,
              }),
            ),
          );
          return;
        case 'newDailyGame':
          parseBundle(
            api.newDailyGame(JSON.stringify({ date: req.date, safeAutoMove: req.safeAutoMove })),
          );
          return;
        case 'applyMove':
          parseBundle(api.applyMove(JSON.stringify({ saved: req.saved, move: req.move })));
          return;
        case 'undo':
          parseBundle(api.undo(JSON.stringify({ saved: req.saved })));
          return;
        case 'autoCompleteStep':
          parseBundle(api.autoCompleteStep(JSON.stringify({ saved: req.saved })));
          return;
        case 'setSafeAutoMove':
          parseBundle(
            api.setSafeAutoMove(JSON.stringify({ saved: req.saved, enabled: req.enabled })),
          );
          return;
        case 'importState':
          parseBundle(api.importState(JSON.stringify({ saved: req.saved })));
          return;
        case 'getHint': {
          const parsed = JSON.parse(api.getHint(JSON.stringify({ saved: req.saved }))) as {
            ok: boolean;
            error?: string;
            hint?: FreeCellHint | null;
          };
          if (!parsed.ok) {
            throw new Error(parsed.error || 'getHint failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'hint',
            hint: parsed.hint ?? null,
          });
          return;
        }
      }
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'FreeCell worker error',
      });
    }
  })();
});
