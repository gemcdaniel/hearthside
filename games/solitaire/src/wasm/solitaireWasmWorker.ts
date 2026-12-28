import type {
  SolitaireAction,
  SolitaireGameState,
  SolitaireHint,
  SolitaireOptions,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideSolitaireWasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  getHint(requestJson: string): string;
}

export type SolitaireWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly dailyDate?: string;
      readonly options: SolitaireOptions;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: SolitaireGameState;
      readonly action: SolitaireAction;
    }
  | {
      readonly id: number;
      readonly kind: 'getHint';
      readonly state: SolitaireGameState;
    };

export type SolitaireWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: SolitaireGameState;
      readonly events: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'getHint';
      readonly hint: SolitaireHint | null;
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
    listener: (event: MessageEvent<SolitaireWorkerRequest>) => void,
  ): void;
  postMessage(message: SolitaireWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideSolitaire?: HearthsideSolitaireWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/solitaire-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideSolitaireWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Solitaire WASM (${response.status} ${response.statusText}).`);
  }
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const streamingResult = await WebAssembly.instantiateStreaming(
        response.clone(),
        importObject,
      );
      return streamingResult.instance;
    } catch {
      // Fallback when server lacks application/wasm header.
    }
  }
  const buffer = await response.arrayBuffer();
  const compiled = await WebAssembly.instantiate(buffer, importObject);
  return compiled.instance;
}

async function loadApi(): Promise<HearthsideSolitaireWasmApi> {
  if (workerScope.hearthsideSolitaire) {
    return workerScope.hearthsideSolitaire;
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
        delete workerScope.hearthsideSolitaire;
      });

      const startedAt = Date.now();
      while (!workerScope.hearthsideSolitaire && Date.now() - startedAt < 5000) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!workerScope.hearthsideSolitaire) {
        throw new Error('hearthsideSolitaire API not registered by WASM.');
      }
      return workerScope.hearthsideSolitaire;
    })().catch((err) => {
      cachedApiPromise = null;
      throw err;
    });
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event: MessageEvent<SolitaireWorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      switch (req.kind) {
        case 'newGame': {
          const parsed = JSON.parse(
            api.newGame(
              JSON.stringify({
                seed: req.seed,
                dailyDate: req.dailyDate,
                options: req.options,
              }),
            ),
          ) as { ok: boolean; error?: string; state?: SolitaireGameState; events?: string[] };
          if (!parsed.ok || !parsed.state) {
            throw new Error(parsed.error || 'newGame failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'newGame',
            state: parsed.state,
            events: parsed.events ?? [],
          });
          return;
        }
        case 'applyAction': {
          const parsed = JSON.parse(
            api.applyAction(JSON.stringify({ state: req.state, action: req.action })),
          ) as { ok: boolean; error?: string; state?: SolitaireGameState; events?: string[] };
          if (!parsed.ok || !parsed.state) {
            throw new Error(parsed.error || 'applyAction failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'applyAction',
            state: parsed.state,
            events: parsed.events ?? [],
          });
          return;
        }
        case 'getHint': {
          const parsed = JSON.parse(api.getHint(JSON.stringify({ state: req.state }))) as {
            ok: boolean;
            error?: string;
            hint?: SolitaireHint | null;
          };
          if (!parsed.ok) {
            throw new Error(parsed.error || 'getHint failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'getHint',
            hint: parsed.hint ?? null,
          });
          return;
        }
      }
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Solitaire worker error',
      });
    }
  })();
});
