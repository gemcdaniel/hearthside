import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  CribbageAction,
  CribbageGameState,
  CribbageOptions,
  CribbageSeat,
  CribbageSeatSnapshot,
} from '../types';
import type { CribbageWorkerRequest, CribbageWorkerResponse } from './cribbageWasmWorker';

export interface CribbageWasmClient {
  newGame(
    seed: number,
    seats: readonly CribbageSeat[],
    options: CribbageOptions,
  ): Promise<{ state: CribbageGameState; events: readonly string[] }>;
  applyAction(
    state: CribbageGameState,
    seatIndex: number,
    action: CribbageAction,
  ): Promise<{ state: CribbageGameState; events: readonly string[] }>;
  computeBotAction(
    state: CribbageGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<CribbageAction>;
  snapshotForSeat(state: CribbageGameState, viewerSeat: number): Promise<CribbageSeatSnapshot>;
  dispose(): void;
}

type PendingEntry = {
  resolve: (value: CribbageWorkerResponse) => void;
  reject: (err: Error) => void;
};

export function createCribbageWasmClient(): CribbageWasmClient {
  const worker = new Worker(new URL('./cribbageWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<CribbageWorkerResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    if (event.data.ok) {
      entry.resolve(event.data);
    } else {
      entry.reject(new Error(event.data.error));
    }
  });

  worker.addEventListener('error', (event) => {
    const err = new Error(event.message || 'Cribbage WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<CribbageWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<CribbageWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<CribbageWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<CribbageWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<CribbageWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as CribbageWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, options) {
      const res = await send({ kind: 'newGame', seed, seats, options });
      if (!res.ok || (res.kind !== 'newGame' && res.kind !== 'applyAction')) {
        throw new Error('Unexpected response for newGame');
      }
      return { state: res.state, events: res.events };
    },
    async applyAction(state, seatIndex, action) {
      const res = await send({ kind: 'applyAction', state, seatIndex, action });
      if (!res.ok || (res.kind !== 'newGame' && res.kind !== 'applyAction')) {
        throw new Error('Unexpected response for applyAction');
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
        throw new Error('Unexpected response for computeBotAction');
      }
      return res.action;
    },
    async snapshotForSeat(state, viewerSeat) {
      const res = await send({ kind: 'snapshotForSeat', state, viewerSeat });
      if (!res.ok || res.kind !== 'snapshotForSeat') {
        throw new Error('Unexpected response for snapshotForSeat');
      }
      return res.snapshot;
    },
    dispose() {
      for (const entry of pending.values()) {
        entry.reject(new Error('Cribbage worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
