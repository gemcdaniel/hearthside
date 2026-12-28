import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';
import type {
  ChessAction,
  ChessGameState,
  ChessOptions,
  ChessSeat,
  ChessSeatSnapshot,
} from '../types';
import type { ChessWorkerResponse } from './chessWasmWorker';

export interface ChessWasmClient {
  newGame(
    seed: number,
    seats: readonly ChessSeat[],
    options: ChessOptions,
  ): Promise<{ readonly state: ChessGameState; readonly events: readonly string[] }>;
  applyAction(
    state: ChessGameState,
    seatIndex: number,
    action: ChessAction,
  ): Promise<{ readonly state: ChessGameState; readonly events: readonly string[] }>;
  computeBotAction(
    state: ChessGameState,
    seatIndex: number,
    characterId: CharacterId,
    difficulty: CpuDifficulty,
  ): Promise<ChessAction>;
  snapshotForSeat(state: ChessGameState, viewerSeat: number): Promise<ChessSeatSnapshot>;
  dispose(): void;
}

export function createChessWasmClient(): ChessWasmClient {
  const worker = new Worker(new URL('./chessWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: ChessWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<ChessWorkerResponse>) => {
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

  function send(payload: Record<string, unknown>): Promise<ChessWorkerResponse> {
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
