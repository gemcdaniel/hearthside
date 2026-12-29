import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  TrailAction,
  TrailBoardDef,
  TrailGameState,
  TrailOptions,
  TrailSeat,
  TrailSeatSnapshot,
  TrailTheme,
} from '../types';
import type { TrailWorkerResponse } from './trailWasmWorker';

export interface TrailWasmClient {
  boardDef(theme: TrailTheme): Promise<TrailBoardDef>;
  newGame(
    seed: number,
    seats: readonly TrailSeat[],
    options: TrailOptions,
  ): Promise<{ readonly state: TrailGameState; readonly events: readonly string[] }>;
  applyAction(
    state: TrailGameState,
    seatIndex: number,
    action: TrailAction,
  ): Promise<{ readonly state: TrailGameState; readonly events: readonly string[] }>;
  computeBotAction(
    state: TrailGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<TrailAction>;
  snapshotForSeat(state: TrailGameState, viewerSeat: number): Promise<TrailSeatSnapshot>;
  dispose(): void;
}

export function createTrailWasmClient(): TrailWasmClient {
  const worker = new Worker(new URL('./trailWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: TrailWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<TrailWorkerResponse>) => {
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

  function send(payload: Record<string, unknown>): Promise<TrailWorkerResponse> {
    const id = seq++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...payload });
    });
  }

  return {
    async boardDef(theme) {
      const res = await send({ kind: 'boardDef', theme });
      if (res.ok && res.kind === 'boardDef') return res.board;
      throw new Error('Unexpected boardDef response');
    },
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
