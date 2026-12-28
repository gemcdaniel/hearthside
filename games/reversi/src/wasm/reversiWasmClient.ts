import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  ReversiAction,
  ReversiGameState,
  ReversiOptions,
  ReversiSeat,
  ReversiSeatSnapshot,
} from '../types';
import type { ReversiWorkerRequest, ReversiWorkerResponse } from './reversiWasmWorker';

export interface ReversiWasmClient {
  newGame(
    seed: number,
    seats: readonly ReversiSeat[],
    options: ReversiOptions,
  ): Promise<{ state: ReversiGameState; events: readonly string[] }>;
  applyAction(
    state: ReversiGameState,
    seatIndex: number,
    action: ReversiAction,
  ): Promise<{ state: ReversiGameState; events: readonly string[] }>;
  computeBotAction(
    state: ReversiGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<ReversiAction>;
  snapshotForSeat(state: ReversiGameState, viewerSeat: number): Promise<ReversiSeatSnapshot>;
  dispose(): void;
}

type PendingEntry = {
  resolve: (value: ReversiWorkerResponse) => void;
  reject: (err: Error) => void;
};

export function createReversiWasmClient(): ReversiWasmClient {
  const worker = new Worker(new URL('./reversiWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<ReversiWorkerResponse>) => {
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
    const err = new Error(event.message || 'Reversi WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<ReversiWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<ReversiWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<ReversiWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<ReversiWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<ReversiWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as ReversiWorkerRequest);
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
        entry.reject(new Error('Reversi worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
