import type {
  SolitaireAction,
  SolitaireGameState,
  SolitaireHint,
  SolitaireOptions,
} from '../types';
import type { SolitaireWorkerRequest, SolitaireWorkerResponse } from './solitaireWasmWorker';

export interface SolitaireWasmClient {
  newGame(
    seed: number,
    options: SolitaireOptions,
    dailyDate?: string,
  ): Promise<{ state: SolitaireGameState; events: readonly string[] }>;
  applyAction(
    state: SolitaireGameState,
    action: SolitaireAction,
  ): Promise<{ state: SolitaireGameState; events: readonly string[] }>;
  getHint(state: SolitaireGameState): Promise<SolitaireHint | null>;
  dispose(): void;
}

interface PendingCall {
  readonly resolve: (resp: SolitaireWorkerResponse) => void;
  readonly reject: (err: Error) => void;
}

export function createSolitaireWasmClient(): SolitaireWasmClient {
  let worker: Worker | null = null;
  let seq = 1;
  const pending = new Map<number, PendingCall>();

  const ensureWorker = () => {
    if (!worker) {
      worker = new Worker(new URL('./solitaireWasmWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.addEventListener('message', (event: MessageEvent<SolitaireWorkerResponse>) => {
        const resp = event.data;
        const call = pending.get(resp.id);
        if (!call) return;
        pending.delete(resp.id);
        if (resp.ok) {
          call.resolve(resp);
        } else {
          call.reject(new Error(resp.error));
        }
      });
      worker.addEventListener('error', (err) => {
        const error = new Error(err.message || 'Solitaire worker crashed');
        for (const call of pending.values()) {
          call.reject(error);
        }
        pending.clear();
      });
    }
    return worker;
  };

  const send = (
    req:
      | Omit<Extract<SolitaireWorkerRequest, { kind: 'newGame' }>, 'id'>
      | Omit<Extract<SolitaireWorkerRequest, { kind: 'applyAction' }>, 'id'>
      | Omit<Extract<SolitaireWorkerRequest, { kind: 'getHint' }>, 'id'>,
  ): Promise<SolitaireWorkerResponse> => {
    const id = seq++;
    return new Promise<SolitaireWorkerResponse>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ensureWorker().postMessage({ ...req, id } as SolitaireWorkerRequest);
    });
  };

  return {
    async newGame(seed, options, dailyDate) {
      const resp = await send({ kind: 'newGame', seed, dailyDate, options });
      if (!resp.ok || resp.kind !== 'newGame') {
        throw new Error('Unexpected newGame response');
      }
      return { state: resp.state, events: resp.events };
    },
    async applyAction(state, action) {
      const resp = await send({ kind: 'applyAction', state, action });
      if (!resp.ok || resp.kind !== 'applyAction') {
        throw new Error('Unexpected applyAction response');
      }
      return { state: resp.state, events: resp.events };
    },
    async getHint(state) {
      const resp = await send({ kind: 'getHint', state });
      if (!resp.ok || resp.kind !== 'getHint') {
        throw new Error('Unexpected getHint response');
      }
      return resp.hint;
    },
    dispose() {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      pending.clear();
    },
  };
}
