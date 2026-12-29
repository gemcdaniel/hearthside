import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  TrailAction,
  TrailBoardDef,
  TrailGameState,
  TrailOptions,
  TrailSeat,
  TrailSeatSnapshot,
  TrailTheme,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideTrailWasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  computeBotAction(requestJson: string): string;
  snapshotForSeat(requestJson: string): string;
  boardDef(requestJson: string): string;
}

export type TrailWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'boardDef';
      readonly theme: TrailTheme;
    }
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly seats: readonly TrailSeat[];
      readonly options: TrailOptions;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: TrailGameState;
      readonly seatIndex: number;
      readonly action: TrailAction;
    }
  | {
      readonly id: number;
      readonly kind: 'computeBotAction';
      readonly state: TrailGameState;
      readonly seatIndex: number;
      readonly characterId: CharacterId;
      readonly difficulty: CpuDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'snapshotForSeat';
      readonly state: TrailGameState;
      readonly viewerSeat: number;
    };

export type TrailWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'boardDef';
      readonly board: TrailBoardDef;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: TrailGameState;
      readonly events: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'computeBotAction';
      readonly action: TrailAction;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'snapshotForSeat';
      readonly snapshot: TrailSeatSnapshot;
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
    listener: (event: MessageEvent<TrailWorkerRequest>) => void,
  ): void;
  postMessage(message: TrailWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideTrail?: HearthsideTrailWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/trail-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideTrailWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Wonder Trail WASM (${response.status} ${response.statusText}).`,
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

async function loadApi(): Promise<HearthsideTrailWasmApi> {
  if (workerScope.hearthsideTrail) {
    return workerScope.hearthsideTrail;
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
        delete workerScope.hearthsideTrail;
      });

      const startedAt = Date.now();
      while (!workerScope.hearthsideTrail && Date.now() - startedAt < 5000) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!workerScope.hearthsideTrail) {
        throw new Error('hearthsideTrail API not registered by WASM.');
      }
      return workerScope.hearthsideTrail;
    })().catch((err) => {
      cachedApiPromise = null;
      throw err;
    });
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event: MessageEvent<TrailWorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      switch (req.kind) {
        case 'boardDef': {
          const parsed = JSON.parse(api.boardDef(JSON.stringify({ theme: req.theme }))) as {
            ok: boolean;
            error?: string;
            board?: TrailBoardDef;
          };
          if (!parsed.ok || !parsed.board) {
            throw new Error(parsed.error || 'boardDef failed');
          }
          workerScope.postMessage({ id: req.id, ok: true, kind: 'boardDef', board: parsed.board });
          return;
        }
        case 'newGame': {
          const parsed = JSON.parse(
            api.newGame(JSON.stringify({ seed: req.seed, seats: req.seats, options: req.options })),
          ) as { ok: boolean; error?: string; state?: TrailGameState; events?: string[] };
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
          ) as { ok: boolean; error?: string; state?: TrailGameState; events?: string[] };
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
          ) as { ok: boolean; error?: string; action?: TrailAction };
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
          ) as { ok: boolean; error?: string; snapshot?: TrailSeatSnapshot };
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
        error: err instanceof Error ? err.message : 'Wonder Trail worker error',
      });
    }
  })();
});
