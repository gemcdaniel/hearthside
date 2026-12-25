import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  CrazyEightsAction,
  CrazyEightsGameState,
  CrazyEightsSeat,
  CrazyEightsSeatSnapshot,
  DrawRule,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideCrazyEightsWasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  computeBotAction(requestJson: string): string;
  snapshotForSeat(requestJson: string): string;
}

export type CrazyEightsWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly seats: readonly CrazyEightsSeat[];
      readonly drawRule: DrawRule;
      readonly targetScore?: number;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: CrazyEightsGameState;
      readonly seatIndex: number;
      readonly action: CrazyEightsAction;
    }
  | {
      readonly id: number;
      readonly kind: 'computeBotAction';
      readonly state: CrazyEightsGameState;
      readonly seatIndex: number;
      readonly characterId: CharacterId;
      readonly difficulty: CpuDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'snapshotForSeat';
      readonly state: CrazyEightsGameState;
      readonly viewerSeat: number;
    };

export type CrazyEightsWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: CrazyEightsGameState;
      readonly events: readonly BanterEvent[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'computeBotAction';
      readonly action: CrazyEightsAction;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'snapshotForSeat';
      readonly snapshot: CrazyEightsSeatSnapshot;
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
    listener: (event: MessageEvent<CrazyEightsWorkerRequest>) => void,
  ): void;
  postMessage(message: CrazyEightsWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideCrazyEights?: HearthsideCrazyEightsWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/crazyeights-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideCrazyEightsWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Crazy Eights WASM (${response.status} ${response.statusText}).`,
    );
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

async function loadApi(): Promise<HearthsideCrazyEightsWasmApi> {
  if (workerScope.hearthsideCrazyEights) {
    return workerScope.hearthsideCrazyEights;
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
      void go.run(instance);

      const startedAt = Date.now();
      while (!workerScope.hearthsideCrazyEights && Date.now() - startedAt < 5000) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!workerScope.hearthsideCrazyEights) {
        throw new Error('window.hearthsideCrazyEights did not register.');
      }
      return workerScope.hearthsideCrazyEights;
    })();
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event) => {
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
                seats: req.seats,
                options: { drawRule: req.drawRule, targetScore: req.targetScore ?? 0 },
              }),
            ),
          ) as {
            ok: boolean;
            error?: string;
            state?: CrazyEightsGameState;
            events?: BanterEvent[];
          };
          if (!parsed.ok || !parsed.state) {
            throw new Error(parsed.error ?? 'Failed to start Crazy Eights game');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'newGame',
            state: parsed.state,
            events: parsed.events ?? [],
          });
          break;
        }
        case 'applyAction': {
          const parsed = JSON.parse(
            api.applyAction(
              JSON.stringify({
                state: req.state,
                seatIndex: req.seatIndex,
                action: req.action,
              }),
            ),
          ) as {
            ok: boolean;
            error?: string;
            state?: CrazyEightsGameState;
            events?: BanterEvent[];
          };
          if (!parsed.ok || !parsed.state) {
            throw new Error(parsed.error ?? 'Invalid move');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'applyAction',
            state: parsed.state,
            events: parsed.events ?? [],
          });
          break;
        }
        case 'computeBotAction': {
          const parsed = JSON.parse(
            api.computeBotAction(
              JSON.stringify({
                state: req.state,
                seatIndex: req.seatIndex,
                characterId: req.characterId,
                difficulty: req.difficulty,
              }),
            ),
          ) as {
            ok: boolean;
            error?: string;
            action?: CrazyEightsAction;
          };
          if (!parsed.ok || !parsed.action) {
            throw new Error(parsed.error ?? 'Bot move failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'computeBotAction',
            action: parsed.action,
          });
          break;
        }
        case 'snapshotForSeat': {
          const parsed = JSON.parse(
            api.snapshotForSeat(
              JSON.stringify({
                state: req.state,
                viewerSeat: req.viewerSeat,
              }),
            ),
          ) as {
            ok: boolean;
            error?: string;
            snapshot?: CrazyEightsSeatSnapshot;
          };
          if (!parsed.ok || !parsed.snapshot) {
            throw new Error(parsed.error ?? 'Snapshot failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'snapshotForSeat',
            snapshot: parsed.snapshot,
          });
          break;
        }
      }
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Crazy Eights worker error',
      });
    }
  })();
});
