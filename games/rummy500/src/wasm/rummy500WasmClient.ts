import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  Rummy500Action,
  Rummy500GameState,
  Rummy500Options,
  Rummy500Seat,
  Rummy500SeatSnapshot,
} from '../types';
import type { Rummy500WorkerRequest, Rummy500WorkerResponse } from './rummy500WasmWorker';

export interface Rummy500WasmClient {
  newGame(
    seed: number,
    seats: readonly Rummy500Seat[],
    options: Rummy500Options,
  ): Promise<{ state: Rummy500GameState; events: readonly string[] }>;
  applyAction(
    state: Rummy500GameState,
    seatIndex: number,
    action: Rummy500Action,
  ): Promise<{ state: Rummy500GameState; events: readonly string[] }>;
  computeBotAction(
    state: Rummy500GameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<Rummy500Action>;
  snapshotForSeat(state: Rummy500GameState, viewerSeat: number): Promise<Rummy500SeatSnapshot>;
  dispose(): void;
}

type PendingEntry = {
  resolve: (value: Rummy500WorkerResponse) => void;
  reject: (err: Error) => void;
};

export function createRummy500WasmClient(): Rummy500WasmClient {
  const worker = new Worker(new URL('./rummy500WasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<Rummy500WorkerResponse>) => {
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
    const err = new Error(event.message || 'Rummy 500 WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<Rummy500WorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<Rummy500WorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<Rummy500WorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<Rummy500WorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<Rummy500WorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as Rummy500WorkerRequest);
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
        entry.reject(new Error('Rummy 500 worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
