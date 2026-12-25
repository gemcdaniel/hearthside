import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  CrazyEightsAction,
  CrazyEightsGameState,
  CrazyEightsSeat,
  CrazyEightsSeatSnapshot,
  DrawRule,
} from '../types';
import type { CrazyEightsWorkerRequest, CrazyEightsWorkerResponse } from './crazyEightsWasmWorker';

type PendingEntry = {
  resolve: (value: CrazyEightsWorkerResponse) => void;
  reject: (err: Error) => void;
};

export interface CrazyEightsWasmClient {
  newGame(
    seed: number,
    seats: readonly CrazyEightsSeat[],
    drawRule: DrawRule,
    targetScore?: number,
  ): Promise<{ state: CrazyEightsGameState; events: readonly BanterEvent[] }>;
  applyAction(
    state: CrazyEightsGameState,
    seatIndex: number,
    action: CrazyEightsAction,
  ): Promise<{ state: CrazyEightsGameState; events: readonly BanterEvent[] }>;
  computeBotAction(
    state: CrazyEightsGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<CrazyEightsAction>;
  snapshotForSeat(
    state: CrazyEightsGameState,
    viewerSeat: number,
  ): Promise<CrazyEightsSeatSnapshot>;
  dispose(): void;
}

export function createCrazyEightsWasmClient(): CrazyEightsWasmClient {
  const worker = new Worker(new URL('./crazyEightsWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<CrazyEightsWorkerResponse>) => {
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
    const err = new Error(event.message || 'Crazy Eights WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<CrazyEightsWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<CrazyEightsWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<CrazyEightsWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<CrazyEightsWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<CrazyEightsWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as CrazyEightsWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, drawRule, targetScore = 0) {
      const res = await send({ kind: 'newGame', seed, seats, drawRule, targetScore });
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
        entry.reject(new Error('Crazy Eights worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
