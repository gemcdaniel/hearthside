import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  Rummy500Action,
  Rummy500GameState,
  Rummy500Options,
  Rummy500Seat,
  Rummy500SeatSnapshot,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideRummy500WasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  computeBotAction(requestJson: string): string;
  snapshotForSeat(requestJson: string): string;
}

export type Rummy500WorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly seats: readonly Rummy500Seat[];
      readonly options: Rummy500Options;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: Rummy500GameState;
      readonly seatIndex: number;
      readonly action: Rummy500Action;
    }
  | {
      readonly id: number;
      readonly kind: 'computeBotAction';
      readonly state: Rummy500GameState;
      readonly seatIndex: number;
      readonly characterId: CharacterId;
      readonly difficulty: CpuDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'snapshotForSeat';
      readonly state: Rummy500GameState;
      readonly viewerSeat: number;
    };

export type Rummy500WorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: Rummy500GameState;
      readonly events: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'computeBotAction';
      readonly action: Rummy500Action;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'snapshotForSeat';
      readonly snapshot: Rummy500SeatSnapshot;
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
    listener: (event: MessageEvent<Rummy500WorkerRequest>) => void,
  ): void;
  postMessage(message: Rummy500WorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideRummy500?: HearthsideRummy500WasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/rummy500-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideRummy500WasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${wasmHref} (${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  const result = await WebAssembly.instantiate(bytes, importObject);
  return result.instance;
}

async function loadApi(): Promise<HearthsideRummy500WasmApi> {
  if (!cachedApiPromise) {
    cachedApiPromise = (async () => {
      if (!workerScope.Go) {
        const glueHref = new URL(GLUE_URL, workerScope.location.origin).href;
        const res = await fetch(glueHref);
        if (!res.ok) {
          throw new Error(`Failed to fetch ${glueHref} (${res.status})`);
        }
        const scriptText = await res.text();
        (0, eval)(scriptText);
      }
      if (!workerScope.Go) {
        throw new Error('Go WASM runtime failed to load');
      }
      const go = new workerScope.Go();
      const wasmHref = new URL(WASM_URL, workerScope.location.origin).href;
      const instance = await instantiateWasm(wasmHref, go.importObject);
      void go.run(instance);
      const api = workerScope.hearthsideRummy500;
      if (!api) {
        throw new Error('hearthsideRummy500 API not registered by WASM');
      }
      return api;
    })();
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event: MessageEvent<Rummy500WorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      switch (req.kind) {
        case 'newGame': {
          const parsed = JSON.parse(
            api.newGame(JSON.stringify({ seed: req.seed, seats: req.seats, options: req.options })),
          ) as { ok: boolean; error?: string; state?: Rummy500GameState; events?: string[] };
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
            api.applyAction(
              JSON.stringify({
                state: req.state,
                seatIndex: req.seatIndex,
                action: req.action,
              }),
            ),
          ) as { ok: boolean; error?: string; state?: Rummy500GameState; events?: string[] };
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
          ) as { ok: boolean; error?: string; action?: Rummy500Action };
          if (!parsed.ok || !parsed.action) {
            throw new Error(parsed.error || 'computeBotAction failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'computeBotAction',
            action: parsed.action,
          });
          return;
        }
        case 'snapshotForSeat': {
          const parsed = JSON.parse(
            api.snapshotForSeat(JSON.stringify({ state: req.state, viewerSeat: req.viewerSeat })),
          ) as { ok: boolean; error?: string; snapshot?: Rummy500SeatSnapshot };
          if (!parsed.ok || !parsed.snapshot) {
            throw new Error(parsed.error || 'snapshotForSeat failed');
          }
          workerScope.postMessage({
            id: req.id,
            ok: true,
            kind: 'snapshotForSeat',
            snapshot: parsed.snapshot,
          });
          return;
        }
      }
    } catch (err) {
      workerScope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Rummy 500 worker error',
      });
    }
  })();
});
