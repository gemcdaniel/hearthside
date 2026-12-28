import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  ConnectFourAction,
  ConnectFourGameState,
  ConnectFourOptions,
  ConnectFourSeat,
  ConnectFourSeatSnapshot,
} from '../types';
import type { ConnectFourWorkerRequest, ConnectFourWorkerResponse } from './connectFourWasmWorker';

export interface ConnectFourWasmClient {
  newGame(
    seed: number,
    seats: readonly ConnectFourSeat[],
    options: ConnectFourOptions,
  ): Promise<{ state: ConnectFourGameState; events: readonly string[] }>;
  applyAction(
    state: ConnectFourGameState,
    seatIndex: number,
    action: ConnectFourAction,
  ): Promise<{ state: ConnectFourGameState; events: readonly string[] }>;
  computeBotAction(
    state: ConnectFourGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<ConnectFourAction>;
  snapshotForSeat(
    state: ConnectFourGameState,
    viewerSeat: number,
  ): Promise<ConnectFourSeatSnapshot>;
  dispose(): void;
}

type PendingEntry = {
  resolve: (value: ConnectFourWorkerResponse) => void;
  reject: (err: Error) => void;
};

export function createConnectFourWasmClient(): ConnectFourWasmClient {
  const worker = new Worker(new URL('./connectFourWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<ConnectFourWorkerResponse>) => {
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
    const err = new Error(event.message || 'Connect Four WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<ConnectFourWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<ConnectFourWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<ConnectFourWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<ConnectFourWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<ConnectFourWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as ConnectFourWorkerRequest);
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
        entry.reject(new Error('Connect Four worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
