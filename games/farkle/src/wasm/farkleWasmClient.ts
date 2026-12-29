import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  FarkleAction,
  FarkleGameState,
  FarkleOptions,
  FarkleSeat,
  FarkleSeatSnapshot,
} from '../types';
import type { FarkleWorkerResponse } from './farkleWasmWorker';

export interface FarkleWasmClient {
  newGame(
    seed: number,
    seats: readonly FarkleSeat[],
    options: FarkleOptions,
  ): Promise<{ readonly state: FarkleGameState; readonly events: readonly string[] }>;
  applyAction(
    state: FarkleGameState,
    seatIndex: number,
    action: FarkleAction,
  ): Promise<{ readonly state: FarkleGameState; readonly events: readonly string[] }>;
  computeBotAction(
    state: FarkleGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<FarkleAction>;
  snapshotForSeat(state: FarkleGameState, viewerSeat: number): Promise<FarkleSeatSnapshot>;
  dispose(): void;
}

export function createFarkleWasmClient(): FarkleWasmClient {
  const worker = new Worker(new URL('./farkleWasmWorker.ts', import.meta.url), { type: 'module' });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: FarkleWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<FarkleWorkerResponse>) => {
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

  function send(payload: Record<string, unknown>): Promise<FarkleWorkerResponse> {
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
      for (const e of pending.values()) e.reject(new Error('Worker disposed'));
      pending.clear();
      worker.terminate();
    },
  };
}
