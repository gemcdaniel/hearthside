import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  DominoAction,
  DominoGameState,
  DominoOptions,
  DominoSeat,
  DominoSeatSnapshot,
} from '../types';
import type { DominoWorkerResponse } from './dominoesWasmWorker';

export interface DominoesWasmClient {
  newGame(
    seed: number,
    seats: readonly DominoSeat[],
    options: DominoOptions,
  ): Promise<DominoGameState>;
  applyAction(
    state: DominoGameState,
    seatIndex: number,
    action: DominoAction,
  ): Promise<{ readonly state: DominoGameState; readonly events: readonly string[] }>;
  computeBotAction(
    state: DominoGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<DominoAction>;
  snapshotForSeat(state: DominoGameState, seatIndex: number): Promise<DominoSeatSnapshot>;
  dispose(): void;
}

export function createDominoesWasmClient(): DominoesWasmClient {
  const worker = new Worker(new URL('./dominoesWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: DominoWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<DominoWorkerResponse>) => {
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

  function send(payload: Record<string, unknown>): Promise<DominoWorkerResponse> {
    const id = seq++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...payload });
    });
  }

  return {
    async newGame(seed, seats, options) {
      const res = await send({ kind: 'newGame', seed, seats, options });
      if (res.ok && res.kind === 'newGame') return res.state;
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
    async snapshotForSeat(state, seatIndex) {
      const res = await send({ kind: 'snapshotForSeat', state, seatIndex });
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
