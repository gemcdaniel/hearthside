import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  GinRummyAction,
  GinRummyGameState,
  GinRummySeat,
  GinRummySeatSnapshot,
  GinRummyVariant,
} from '../types';
import type { GinRummyWorkerRequest, GinRummyWorkerResponse } from './ginRummyWasmWorker';

type PendingEntry = {
  resolve: (value: GinRummyWorkerResponse) => void;
  reject: (err: Error) => void;
};

export interface GinRummyWasmClient {
  newGame(
    seed: number,
    seats: readonly GinRummySeat[],
    targetScore: number,
    variant?: GinRummyVariant,
  ): Promise<{ state: GinRummyGameState; events: readonly BanterEvent[] }>;
  applyAction(
    state: GinRummyGameState,
    seatIndex: number,
    action: GinRummyAction,
  ): Promise<{ state: GinRummyGameState; events: readonly BanterEvent[] }>;
  computeBotAction(
    state: GinRummyGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<GinRummyAction>;
  snapshotForSeat(state: GinRummyGameState, viewerSeat: number): Promise<GinRummySeatSnapshot>;
  dispose(): void;
}

export function createGinRummyWasmClient(): GinRummyWasmClient {
  const worker = new Worker(new URL('./ginRummyWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<GinRummyWorkerResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) {
      return;
    }
    pending.delete(event.data.id);
    if (event.data.ok) {
      entry.resolve(event.data);
    } else {
      entry.reject(new Error(event.data.error));
    }
  });

  worker.addEventListener('error', (event) => {
    const err = new Error(event.message || 'Gin Rummy WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<GinRummyWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<GinRummyWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<GinRummyWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<GinRummyWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<GinRummyWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as GinRummyWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, targetScore, variant = 'standard') {
      const res = await send({ kind: 'newGame', seed, seats, targetScore, variant });
      if (!res.ok || (res.kind !== 'newGame' && res.kind !== 'applyAction')) {
        throw new Error('Unexpected worker response for newGame');
      }
      return { state: res.state, events: res.events };
    },
    async applyAction(state, seatIndex, action) {
      const res = await send({ kind: 'applyAction', state, seatIndex, action });
      if (!res.ok || (res.kind !== 'newGame' && res.kind !== 'applyAction')) {
        throw new Error('Unexpected worker response for applyAction');
      }
      return { state: res.state, events: res.events };
    },
    async computeBotAction(state, seatIndex, characterId, difficulty) {
      const res = await send({
        kind: 'computeBotAction',
        state,
        seatIndex,
        characterId,
        difficulty,
      });
      if (!res.ok || res.kind !== 'computeBotAction') {
        throw new Error('Unexpected worker response for computeBotAction');
      }
      return res.action;
    },
    async snapshotForSeat(state, viewerSeat) {
      const res = await send({ kind: 'snapshotForSeat', state, viewerSeat });
      if (!res.ok || res.kind !== 'snapshotForSeat') {
        throw new Error('Unexpected worker response for snapshotForSeat');
      }
      return res.snapshot;
    },
    dispose() {
      for (const entry of pending.values()) {
        entry.reject(new Error('Gin Rummy worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
