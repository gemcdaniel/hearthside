import type { CharacterId, CpuDifficulty } from '@hearthside/card-table';
import type {
  BanterEvent,
  SpadesAction,
  SpadesGameState,
  SpadesSeat,
  SpadesSeatSnapshot,
} from '../types';
import type { SpadesWorkerRequest, SpadesWorkerResponse } from './spadesWasmWorker';

type PendingEntry = {
  resolve: (value: SpadesWorkerResponse) => void;
  reject: (err: Error) => void;
};

export interface SpadesWasmClient {
  newGame(
    seed: number,
    seats: readonly SpadesSeat[],
    targetScore: number,
    options?: { bagPenaltyEnabled?: boolean; blindNilEnabled?: boolean },
  ): Promise<{ state: SpadesGameState; events: readonly BanterEvent[] }>;
  applyAction(
    state: SpadesGameState,
    seatIndex: number,
    action: SpadesAction,
  ): Promise<{ state: SpadesGameState; events: readonly BanterEvent[] }>;
  computeBotAction(
    state: SpadesGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<SpadesAction>;
  snapshotForSeat(state: SpadesGameState, viewerSeat: number): Promise<SpadesSeatSnapshot>;
  dispose(): void;
}

export function createSpadesWasmClient(): SpadesWasmClient {
  const worker = new Worker(new URL('./spadesWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  worker.addEventListener('message', (event: MessageEvent<SpadesWorkerResponse>) => {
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
    const err = new Error(event.message || 'Spades WASM worker crashed.');
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  });

  function send(
    payload:
      | Omit<Extract<SpadesWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<SpadesWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<SpadesWorkerRequest, { kind: 'computeBotAction' }>, 'id'>
      | Omit<Extract<SpadesWorkerRequest, { kind: 'snapshotForSeat' }>, 'id'>,
  ): Promise<SpadesWorkerResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id } as SpadesWorkerRequest);
    });
  }

  return {
    async newGame(seed, seats, targetScore, options) {
      const res = await send({
        kind: 'newGame',
        seed,
        seats,
        targetScore,
        bagPenaltyEnabled: options?.bagPenaltyEnabled ?? true,
        blindNilEnabled: options?.blindNilEnabled ?? false,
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
        entry.reject(new Error('Spades worker disposed'));
      }
      pending.clear();
      worker.terminate();
    },
  };
}
