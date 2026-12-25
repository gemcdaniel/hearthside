import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  GoFishAskAction,
  GoFishGameState,
  GoFishSeat,
  GoFishSeatSnapshot,
} from '../types';
import type { GoFishWorkerRequest, GoFishWorkerResponse } from './goFishWasmWorker';

type PendingEntry = {
  resolve: (value: GoFishWorkerResponse) => void;
  reject: (err: Error) => void;
};

export interface GoFishWasmClient {
  newGame(
    seed: number,
    seats: readonly GoFishSeat[],
    options?: { goAgainOnWish?: boolean; emptyHandDrawCount?: number },
  ): Promise<{ state: GoFishGameState; events: readonly BanterEvent[] }>;
  applyAction(
    state: GoFishGameState,
    seatIndex: number,
    action: GoFishAskAction,
  ): Promise<{ state: GoFishGameState; events: readonly BanterEvent[] }>;
  computeBotAction(
    state: GoFishGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<GoFishAskAction>;
  snapshotForSeat(state: GoFishGameState, viewerSeat: number): Promise<GoFishSeatSnapshot>;
  dispose(): void;
}

export function createGoFishWasmClient(): GoFishWasmClient {
  const worker = new Worker(new URL('./goFishWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<GoFishWorkerResponse>) => {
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
    const err = new Error(event.message || 'Go Fish WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<GoFishWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<GoFishWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<GoFishWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<GoFishWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<GoFishWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as GoFishWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, options) {
      const res = await send({
        kind: 'newGame',
        seed,
        seats,
        goAgainOnWish: options?.goAgainOnWish ?? true,
        emptyHandDrawCount: options?.emptyHandDrawCount ?? 1,
      });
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
        entry.reject(new Error('Go Fish worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
