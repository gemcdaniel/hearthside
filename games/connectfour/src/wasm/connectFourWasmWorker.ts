import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  ConnectFourAction,
  ConnectFourGameState,
  ConnectFourOptions,
  ConnectFourSeat,
  ConnectFourSeatSnapshot,
} from '../types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideConnectFourWasmApi {
  newGame(requestJson: string): string;
  applyAction(requestJson: string): string;
  computeBotAction(requestJson: string): string;
  snapshotForSeat(requestJson: string): string;
}

export type ConnectFourWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'newGame';
      readonly seed: number;
      readonly seats: readonly ConnectFourSeat[];
      readonly options: ConnectFourOptions;
    }
  | {
      readonly id: number;
      readonly kind: 'applyAction';
      readonly state: ConnectFourGameState;
      readonly seatIndex: number;
      readonly action: ConnectFourAction;
    }
  | {
      readonly id: number;
      readonly kind: 'computeBotAction';
      readonly state: ConnectFourGameState;
      readonly seatIndex: number;
      readonly characterId: CharacterId;
      readonly difficulty: CpuDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'snapshotForSeat';
      readonly state: ConnectFourGameState;
      readonly viewerSeat: number;
    };

export type ConnectFourWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'newGame' | 'applyAction';
      readonly state: ConnectFourGameState;
      readonly events: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'computeBotAction';
      readonly action: ConnectFourAction;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'snapshotForSeat';
      readonly snapshot: ConnectFourSeatSnapshot;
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
    listener: (event: MessageEvent<ConnectFourWorkerRequest>) => void,
  ): void;
  postMessage(message: ConnectFourWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideConnectFour?: HearthsideConnectFourWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/connectfour-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideConnectFourWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Connect Four WASM (${response.status} ${response.statusText}).`,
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

async function loadApi(): Promise<HearthsideConnectFourWasmApi> {
  if (workerScope.hearthsideConnectFour) {
    return workerScope.hearthsideConnectFour;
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
        delete workerScope.hearthsideConnectFour;
      });

      const startedAt = Date.now();
      while (!workerScope.hearthsideConnectFour && Date.now() - startedAt < 5000) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!workerScope.hearthsideConnectFour) {
        throw new Error('hearthsideConnectFour API not registered by WASM.');
      }
      return workerScope.hearthsideConnectFour;
    })().catch((err) => {
      cachedApiPromise = null;
      throw err;
    });
  }
  return cachedApiPromise;
}

workerScope.addEventListener('message', (event: MessageEvent<ConnectFourWorkerRequest>) => {
  const req = event.data;
  void (async () => {
    try {
      const api = await loadApi();
      switch (req.kind) {
        case 'newGame': {
          const parsed = JSON.parse(
            api.newGame(JSON.stringify({ seed: req.seed, seats: req.seats, options: req.options })),
          ) as { ok: boolean; error?: string; state?: ConnectFourGameState; events?: string[] };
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
          ) as { ok: boolean; error?: string; state?: ConnectFourGameState; events?: string[] };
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
          ) as { ok: boolean; error?: string; action?: ConnectFourAction };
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
          ) as { ok: boolean; error?: string; snapshot?: ConnectFourSeatSnapshot };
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
        error: err instanceof Error ? err.message : 'Connect Four worker error',
      });
    }
  })();
});
