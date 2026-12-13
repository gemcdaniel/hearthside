import type {
  EvaluatedGuess,
  HardModeViolation,
  QuordleBoardState,
  TileState,
  WordtilesMode,
  WordtilesPuzzle,
} from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideWordtilesWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  isValidGuess(requestJson: string): string;
  evaluateGuess(requestJson: string): string;
  validateHardMode(requestJson: string): string;
  validateQuordleHardMode(requestJson: string): string;
  evaluateQuordle(requestJson: string): string;
}

export type WordtilesWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly mode: WordtilesMode;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly mode: WordtilesMode;
    }
  | {
      readonly id: number;
      readonly kind: 'isValidGuess';
      readonly length: number;
      readonly word: string;
    }
  | {
      readonly id: number;
      readonly kind: 'evaluateGuess';
      readonly target: string;
      readonly guess: string;
    }
  | {
      readonly id: number;
      readonly kind: 'validateHardMode';
      readonly history: readonly EvaluatedGuess[];
      readonly candidate: string;
    }
  | {
      readonly id: number;
      readonly kind: 'validateQuordleHardMode';
      readonly boards: readonly QuordleBoardState[];
      readonly candidate: string;
    }
  | {
      readonly id: number;
      readonly kind: 'evaluateQuordle';
      readonly targets: readonly string[];
      readonly guesses: readonly string[];
    };

export type WordtilesWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: WordtilesPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'isValidGuess';
      readonly result: boolean;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'evaluateGuess';
      readonly result: readonly TileState[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'validateHardMode' | 'validateQuordleHardMode';
      readonly result: { readonly valid: boolean; readonly violation?: HardModeViolation };
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'evaluateQuordle';
      readonly result: { readonly boards: readonly QuordleBoardState[] };
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly error: string;
    };

interface WorkerGlobalLike {
  readonly location: { readonly origin: string };
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<WordtilesWorkerRequest>) => void,
  ): void;
  postMessage(message: WordtilesWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideWordtiles?: HearthsideWordtilesWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/wordtiles-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideWordtilesWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(`Failed to fetch Wordtiles WASM (${response.status} ${response.statusText}).`);
  }

  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const streamingResult = await WebAssembly.instantiateStreaming(
        Promise.resolve(response.clone()),
        importObject,
      );
      return streamingResult.instance;
    } catch {
      // Fallback when server does not send application/wasm.
    }
  }

  const buffer = await response.arrayBuffer();
  const instantiated = await WebAssembly.instantiate(buffer, importObject);
  return instantiated.instance;
}

async function waitForApi(timeoutMs = 5000): Promise<HearthsideWordtilesWasmApi> {
  const deadline = performance.now() + timeoutMs;
  while (!workerScope.hearthsideWordtiles && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  if (!workerScope.hearthsideWordtiles) {
    throw new Error('Timed out waiting for hearthsideWordtiles WASM exports.');
  }
  return workerScope.hearthsideWordtiles;
}

async function getWordtilesApi(): Promise<HearthsideWordtilesWasmApi> {
  if (cachedApiPromise) {
    return cachedApiPromise;
  }

  cachedApiPromise = (async () => {
    const origin = workerScope.location.origin;
    const glueHref = new URL(GLUE_URL, origin).href;
    const wasmHref = new URL(WASM_URL, origin).href;

    if (typeof workerScope.Go !== 'function') {
      await import(/* @vite-ignore */ glueHref);
    }
    if (typeof workerScope.Go !== 'function') {
      throw new Error('WASM glue did not register globalThis.Go.');
    }

    const go = new workerScope.Go();
    const instance = await instantiateWasm(wasmHref, go.importObject);

    let runtimeError: Error | null = null;
    void go.run(instance).catch((err: unknown) => {
      runtimeError = err instanceof Error ? err : new Error(String(err));
    });

    const api = await waitForApi();
    if (runtimeError !== null) {
      throw runtimeError;
    }
    return api;
  })().catch((err: unknown) => {
    cachedApiPromise = null;
    throw err;
  });

  return cachedApiPromise;
}

interface RawPuzzleResponse {
  readonly ok: boolean;
  readonly puzzle?: WordtilesPuzzle;
  readonly error?: string;
}

interface RawValidGuessResponse {
  readonly ok: boolean;
  readonly valid?: boolean;
  readonly error?: string;
}

interface RawEvaluateGuessResponse {
  readonly ok: boolean;
  readonly states?: readonly TileState[];
  readonly error?: string;
}

interface RawHardModeResponse {
  readonly ok: boolean;
  readonly valid?: boolean;
  readonly violation?: HardModeViolation;
  readonly error?: string;
}

interface RawEvaluateQuordleResponse {
  readonly ok: boolean;
  readonly state?: {
    readonly boards: readonly QuordleBoardState[];
  };
  readonly error?: string;
}

async function handleRequest(request: WordtilesWorkerRequest): Promise<WordtilesWorkerResponse> {
  const api = await getWordtilesApi();

  if (request.kind === 'dailyPuzzle') {
    const parsed = JSON.parse(
      api.dailyPuzzle(JSON.stringify({ date: request.date, mode: request.mode })),
    ) as RawPuzzleResponse;
    if (!parsed.ok || !parsed.puzzle) {
      throw new Error(parsed.error ?? 'WASM dailyPuzzle failed.');
    }
    return { id: request.id, ok: true, kind: 'dailyPuzzle', result: parsed.puzzle };
  }

  if (request.kind === 'practicePuzzle') {
    const parsed = JSON.parse(
      api.practicePuzzle(JSON.stringify({ seed: request.seed, mode: request.mode })),
    ) as RawPuzzleResponse;
    if (!parsed.ok || !parsed.puzzle) {
      throw new Error(parsed.error ?? 'WASM practicePuzzle failed.');
    }
    return { id: request.id, ok: true, kind: 'practicePuzzle', result: parsed.puzzle };
  }

  if (request.kind === 'isValidGuess') {
    const parsed = JSON.parse(
      api.isValidGuess(JSON.stringify({ length: request.length, word: request.word })),
    ) as RawValidGuessResponse;
    if (!parsed.ok || typeof parsed.valid !== 'boolean') {
      throw new Error(parsed.error ?? 'WASM isValidGuess failed.');
    }
    return { id: request.id, ok: true, kind: 'isValidGuess', result: parsed.valid };
  }

  if (request.kind === 'evaluateGuess') {
    const parsed = JSON.parse(
      api.evaluateGuess(JSON.stringify({ target: request.target, guess: request.guess })),
    ) as RawEvaluateGuessResponse;
    if (!parsed.ok || !Array.isArray(parsed.states)) {
      throw new Error(parsed.error ?? 'WASM evaluateGuess failed.');
    }
    return { id: request.id, ok: true, kind: 'evaluateGuess', result: parsed.states };
  }

  if (request.kind === 'validateHardMode') {
    const parsed = JSON.parse(
      api.validateHardMode(
        JSON.stringify({ history: request.history, candidate: request.candidate }),
      ),
    ) as RawHardModeResponse;
    if (!parsed.ok || typeof parsed.valid !== 'boolean') {
      throw new Error(parsed.error ?? 'WASM validateHardMode failed.');
    }
    return {
      id: request.id,
      ok: true,
      kind: 'validateHardMode',
      result: {
        valid: parsed.valid,
        ...(parsed.violation ? { violation: parsed.violation } : {}),
      },
    };
  }

  if (request.kind === 'validateQuordleHardMode') {
    const parsed = JSON.parse(
      api.validateQuordleHardMode(
        JSON.stringify({ boards: request.boards, candidate: request.candidate }),
      ),
    ) as RawHardModeResponse;
    if (!parsed.ok || typeof parsed.valid !== 'boolean') {
      throw new Error(parsed.error ?? 'WASM validateQuordleHardMode failed.');
    }
    return {
      id: request.id,
      ok: true,
      kind: 'validateQuordleHardMode',
      result: {
        valid: parsed.valid,
        ...(parsed.violation ? { violation: parsed.violation } : {}),
      },
    };
  }

  const parsed = JSON.parse(
    api.evaluateQuordle(JSON.stringify({ targets: request.targets, guesses: request.guesses })),
  ) as RawEvaluateQuordleResponse;
  if (!parsed.ok || !parsed.state || !Array.isArray(parsed.state.boards)) {
    throw new Error(parsed.error ?? 'WASM evaluateQuordle failed.');
  }
  return {
    id: request.id,
    ok: true,
    kind: 'evaluateQuordle',
    result: { boards: parsed.state.boards },
  };
}

workerScope.addEventListener('message', (event) => {
  const request = event.data;
  void handleRequest(request)
    .then((response) => {
      workerScope.postMessage(response);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Wordtiles WASM worker error.';
      workerScope.postMessage({
        id: request.id,
        ok: false,
        error: message,
      });
    });
});
