import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  MancalaAction,
  MancalaGameState,
  MancalaOptions,
  MancalaSeat,
  MancalaSeatSnapshot,
} from '../types';
import type { MancalaWorkerResponse } from './mancalaWasmWorker';

export interface MancalaWasmClient {
  newGame(
    seed: number,
    seats: readonly MancalaSeat[],
    options: MancalaOptions,
  ): Promise<{ readonly state: MancalaGameState; readonly events: readonly string[] }>;
  applyAction(
    state: MancalaGameState,
    seatIndex: number,
    action: MancalaAction,
  ): Promise<{ readonly state: MancalaGameState; readonly events: readonly string[] }>;
  computeBotAction(
    state: MancalaGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<MancalaAction>;
  snapshotForSeat(state: MancalaGameState, viewerSeat: number): Promise<MancalaSeatSnapshot>;
  dispose(): void;
}

export function createMancalaWasmClient(): MancalaWasmClient {
  const worker = new Worker(new URL('./mancalaWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: MancalaWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<MancalaWorkerResponse>) => {
    const res = event.data;
    const entry = pending.get(res.id);
    if (!entry) return;
    pending.delete(res.id);
    if (!res.ok) {
      entry.reject(new Error(res.error));
      return;
    }
    entry.resolve(res);
  });

  function send(payload: Record<string, unknown>): Promise<MancalaWorkerResponse> {
    const id = seq++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...payload });
    });
  }

  return {
    async newGame(seed, seats, options) {
      const res = await send({ kind: 'newGame', seed, seats, options });
      if (res.ok && res.kind === 'newGame') return { state: res.state, events: res.events };
      throw new Error('Unexpected newGame response');
    },
    async applyAction(state, seatIndex, action) {
      const res = await send({ kind: 'applyAction', state, seatIndex, action });
      if (res.ok && res.kind === 'applyAction') return { state: res.state, events: res.events };
      throw new Error('Unexpected applyAction response');
    },
    async computeBotAction(state, seatIndex, characterId, difficulty) {
      const res = await send({
        kind: 'computeBotAction',
        state,
        seatIndex,
        characterId,
        difficulty,
      });
      if (res.ok && res.kind === 'computeBotAction') return res.action;
      throw new Error('Unexpected computeBotAction response');
    },
    async snapshotForSeat(state, viewerSeat) {
      const res = await send({ kind: 'snapshotForSeat', state, viewerSeat });
      if (res.ok && res.kind === 'snapshotForSeat') return res.snapshot;
      throw new Error('Unexpected snapshotForSeat response');
    },
    dispose() {
      for (const entry of pending.values()) entry.reject(new Error('Worker disposed'));
      pending.clear();
      worker.terminate();
    },
  };
}
