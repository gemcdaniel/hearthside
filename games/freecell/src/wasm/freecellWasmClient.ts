import type { FreeCellHint, FreeCellMove, FreeCellSnapshotBundle } from '../types';
import type { FreeCellWorkerResponse } from './freecellWasmWorker';

export interface FreeCellWasmClient {
  newGame(seed: number, dealNumber: number, safeAutoMove: boolean): Promise<FreeCellSnapshotBundle>;
  newDailyGame(date: string, safeAutoMove: boolean): Promise<FreeCellSnapshotBundle>;
  applyMove(saved: string, move: FreeCellMove): Promise<FreeCellSnapshotBundle>;
  undo(saved: string): Promise<FreeCellSnapshotBundle>;
  getHint(saved: string): Promise<FreeCellHint | null>;
  autoCompleteStep(saved: string): Promise<FreeCellSnapshotBundle>;
  setSafeAutoMove(saved: string, enabled: boolean): Promise<FreeCellSnapshotBundle>;
  importState(saved: string): Promise<FreeCellSnapshotBundle>;
  dispose(): void;
}

export function createFreeCellWasmClient(): FreeCellWasmClient {
  const worker = new Worker(new URL('./freecellWasmWorker.ts', import.meta.url), {
    type: 'module',
  });
  let seq = 1;
  const pending = new Map<
    number,
    { resolve: (v: FreeCellWorkerResponse) => void; reject: (e: Error) => void }
  >();

  worker.addEventListener('message', (event: MessageEvent<FreeCellWorkerResponse>) => {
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

  function send(payload: Record<string, unknown>): Promise<FreeCellWorkerResponse> {
    const id = seq++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...payload });
    });
  }

  return {
    async newGame(seed, dealNumber, safeAutoMove) {
      const res = await send({ kind: 'newGame', seed, dealNumber, safeAutoMove });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected newGame response');
    },
    async newDailyGame(date, safeAutoMove) {
      const res = await send({ kind: 'newDailyGame', date, safeAutoMove });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected newDailyGame response');
    },
    async applyMove(saved, move) {
      const res = await send({ kind: 'applyMove', saved, move });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected applyMove response');
    },
    async undo(saved) {
      const res = await send({ kind: 'undo', saved });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected undo response');
    },
    async getHint(saved) {
      const res = await send({ kind: 'getHint', saved });
      if (res.ok && res.kind === 'hint') return res.hint;
      throw new Error('Unexpected getHint response');
    },
    async autoCompleteStep(saved) {
      const res = await send({ kind: 'autoCompleteStep', saved });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected autoCompleteStep response');
    },
    async setSafeAutoMove(saved, enabled) {
      const res = await send({ kind: 'setSafeAutoMove', saved, enabled });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected setSafeAutoMove response');
    },
    async importState(saved) {
      const res = await send({ kind: 'importState', saved });
      if (res.ok && res.kind === 'bundle') return { state: res.state, saved: res.saved };
      throw new Error('Unexpected importState response');
    },
    dispose() {
      for (const entry of pending.values()) entry.reject(new Error('Worker disposed'));
      pending.clear();
      worker.terminate();
    },
  };
}
