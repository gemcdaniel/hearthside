import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  HeartsAction,
  HeartsGameState,
  HeartsMoonMode,
  HeartsSeat,
  HeartsSeatSnapshot,
} from '../types';
import type { HeartsWorkerRequest, HeartsWorkerResponse } from './heartsWasmWorker';

type PendingEntry = {
  resolve: (value: HeartsWorkerResponse) => void;
  reject: (err: Error) => void;
};

export interface HeartsWasmClient {
  newGame(
    seed: number,
    seats: readonly HeartsSeat[],
    targetScore: number,
    options?: { jackOfDiamonds?: boolean; moonMode?: HeartsMoonMode },
  ): Promise<{ state: HeartsGameState; events: readonly BanterEvent[] }>;
  applyAction(
    state: HeartsGameState,
    seatIndex: number,
    action: HeartsAction,
  ): Promise<{ state: HeartsGameState; events: readonly BanterEvent[] }>;
  computeBotAction(
    state: HeartsGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<HeartsAction>;
  snapshotForSeat(state: HeartsGameState, viewerSeat: number): Promise<HeartsSeatSnapshot>;
  dispose(): void;
}

export function createHeartsWasmClient(): HeartsWasmClient {
  const worker = new Worker(new URL('./heartsWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<HeartsWorkerResponse>) => {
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
    const err = new Error(event.message || 'Hearts WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<HeartsWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<HeartsWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<HeartsWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<HeartsWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<HeartsWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as HeartsWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, targetScore, options) {
      const res = await send({
        kind: 'newGame',
        seed,
        seats,
        targetScore,
        jackOfDiamonds: options?.jackOfDiamonds ?? false,
        moonMode: options?.moonMode ?? 'add_others',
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
        entry.reject(new Error('Hearts worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
