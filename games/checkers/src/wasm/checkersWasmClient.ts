import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  CheckersAction,
  CheckersGameState,
  CheckersOptions,
  CheckersSeat,
  CheckersSeatSnapshot,
} from '../types';
import type { CheckersWorkerRequest, CheckersWorkerResponse } from './checkersWasmWorker';

export interface CheckersWasmClient {
  newGame(
    seed: number,
    seats: readonly CheckersSeat[],
    options: CheckersOptions,
  ): Promise<{ state: CheckersGameState; events: readonly string[] }>;
  applyAction(
    state: CheckersGameState,
    seatIndex: number,
    action: CheckersAction,
  ): Promise<{ state: CheckersGameState; events: readonly string[] }>;
  computeBotAction(
    state: CheckersGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<CheckersAction>;
  snapshotForSeat(state: CheckersGameState, viewerSeat: number): Promise<CheckersSeatSnapshot>;
  dispose(): void;
}

type PendingEntry = {
  resolve: (value: CheckersWorkerResponse) => void;
  reject: (err: Error) => void;
};

export function createCheckersWasmClient(): CheckersWasmClient {
  const worker = new Worker(new URL('./checkersWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<CheckersWorkerResponse>) => {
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
    const err = new Error(event.message || 'Checkers WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<CheckersWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<CheckersWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<CheckersWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<CheckersWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<CheckersWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as CheckersWorkerRequest);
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
        entry.reject(new Error('Checkers worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
