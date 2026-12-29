import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  YachtAction,
  YachtGameState,
  YachtOptions,
  YachtSeat,
  YachtSeatSnapshot,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideYachtWasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  computeBotAction(requestJson: string): string;
  snapshotForSeat(requestJson: string): string;
}

export type YachtWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly seats: readonly YachtSeat[];
      readonly options: YachtOptions;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: YachtGameState;
      readonly seatIndex: number;
      readonly action: YachtAction;
    }
  | {
      readonly id: number;
      readonly kind: 'computeBotAction';
      readonly state: YachtGameState;
      readonly seatIndex: number;
      readonly characterId: CharacterId;
      readonly difficulty: CpuDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'snapshotForSeat';
      readonly state: YachtGameState;
      readonly viewerSeat: number;
    };

export type YachtWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: YachtGameState;
      readonly events: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'computeBotAction';
      readonly action: YachtAction;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'snapshotForSeat';
      readonly snapshot: YachtSeatSnapshot;
    }
  | { readonly id: number; readonly ok: false; readonly error: string };

interface WorkerGlobalLike {
  readonly location: { readonly origin: string };
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<YachtWorkerRequest>) => void,
  ): void;
  postMessage(message: YachtWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideYacht?: HearthsideYachtWasmApi;
}

const scope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/yacht-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';
let apiPromise: Promise<HearthsideYachtWasmApi> | null = null;

async function instantiate(href: string, importObject: WebAssembly.Imports) {
  const res = await fetch(href);
  if (!res.ok) throw new Error(`Failed to fetch Yacht WASM (${res.status}).`);
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      return (await WebAssembly.instantiateStreaming(res.clone(), importObject)).instance;
    } catch {
      // Fallback for non-application/wasm MIME types.
    }
  }
  return (await WebAssembly.instantiate(await res.arrayBuffer(), importObject)).instance;
}

async function loadApi(): Promise<HearthsideYachtWasmApi> {
  if (scope.hearthsideYacht) return scope.hearthsideYacht;
  if (!apiPromise) {
    apiPromise = (async () => {
      if (typeof scope.Go !== 'function') {
        await import(/* @vite-ignore */ new URL(GLUE_URL, scope.location.origin).href);
      }
      if (typeof scope.Go !== 'function') throw new Error('Go WASM runtime missing.');
      const go = new scope.Go();
      const inst = await instantiate(WASM_URL, go.importObject);
      void go.run(inst).catch(() => {
        apiPromise = null;
        delete scope.hearthsideYacht;
      });
      const start = Date.now();
      while (!scope.hearthsideYacht && Date.now() - start < 5000) {
        await new Promise((r) => setTimeout(r, 10));
      }
      if (!scope.hearthsideYacht) throw new Error('hearthsideYacht API not registered.');
      return scope.hearthsideYacht;
    })().catch((err) => {
      apiPromise = null;
      throw err;
    });
  }
  return apiPromise;
}

scope.addEventListener('message', (event: MessageEvent<YachtWorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      switch (req.kind) {
        case 'newGame': {
          const parsed = JSON.parse(
            api.newGame(JSON.stringify({ seed: req.seed, seats: req.seats, options: req.options })),
          ) as { ok: boolean; error?: string; state?: YachtGameState; events?: string[] };
          if (!parsed.ok || !parsed.state) throw new Error(parsed.error || 'newGame failed');
          scope.postMessage({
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
              JSON.stringify({ state: req.state, seatIndex: req.seatIndex, action: req.action }),
            ),
          ) as { ok: boolean; error?: string; state?: YachtGameState; events?: string[] };
          if (!parsed.ok || !parsed.state) throw new Error(parsed.error || 'applyAction failed');
          scope.postMessage({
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
          ) as { ok: boolean; error?: string; action?: YachtAction };
          if (!parsed.ok || !parsed.action) throw new Error(parsed.error || 'bot failed');
          scope.postMessage({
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
          ) as { ok: boolean; error?: string; snapshot?: YachtSeatSnapshot };
          if (!parsed.ok || !parsed.snapshot) throw new Error(parsed.error || 'snapshot failed');
          scope.postMessage({
            id: req.id,
            ok: true,
            kind: 'snapshotForSeat',
            snapshot: parsed.snapshot,
          });
          return;
        }
      }
    } catch (err) {
      scope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : 'Yacht worker error',
      });
    }
  })();
});
