import type {
  WordsearchDifficulty,
  WordsearchPuzzle,
  WordsearchSelection,
  WordsearchThemeInfo,
} from '../engine/types';

interface GoWasmRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

interface HearthsideWordsearchWasmApi {
  dailyPuzzle(requestJson: string): string;
  practicePuzzle(requestJson: string): string;
  listThemes(requestJson: string): string;
  validateSelection(requestJson: string): string;
}

export type WordsearchWorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'dailyPuzzle';
      readonly date: string;
      readonly difficulty: WordsearchDifficulty;
    }
  | {
      readonly id: number;
      readonly kind: 'practicePuzzle';
      readonly seed: number;
      readonly difficulty: WordsearchDifficulty;
      readonly theme?: string;
    }
  | {
      readonly id: number;
      readonly kind: 'listThemes';
    }
  | {
      readonly id: number;
      readonly kind: 'validateSelection';
      readonly puzzle: WordsearchPuzzle;
      readonly selection: WordsearchSelection;
    };

export type WordsearchWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'dailyPuzzle' | 'practicePuzzle';
      readonly result: WordsearchPuzzle;
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'listThemes';
      readonly result: readonly WordsearchThemeInfo[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly kind: 'validateSelection';
      readonly result: { readonly valid: boolean; readonly word?: string };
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
    listener: (event: MessageEvent<WordsearchWorkerRequest>) => void,
  ): void;
  postMessage(message: WordsearchWorkerResponse): void;
  Go?: new () => GoWasmRuntime;
  hearthsideWordsearch?: HearthsideWordsearchWasmApi;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;
const WASM_URL = '/wasm/wordsearch-go.wasm';
const GLUE_URL = '/wasm/wasm_exec-go.js';

let cachedApiPromise: Promise<HearthsideWordsearchWasmApi> | null = null;

async function instantiateWasm(
  wasmHref: string,
  importObject: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const response = await fetch(wasmHref);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Word Search WASM (${response.status} ${response.statusText}).`,
    );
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

async function waitForApi(timeoutMs = 5000): Promise<HearthsideWordsearchWasmApi> {
  const deadline = performance.now() + timeoutMs;
  while (!workerScope.hearthsideWordsearch && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  if (!workerScope.hearthsideWordsearch) {
    throw new Error('Timed out waiting for hearthsideWordsearch WASM exports.');
  }
  return workerScope.hearthsideWordsearch;
}

async function getWordsearchApi(): Promise<HearthsideWordsearchWasmApi> {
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
  readonly puzzle?: WordsearchPuzzle;
  readonly error?: string;
}

interface RawThemesResponse {
  readonly ok: boolean;
  readonly themes?: readonly WordsearchThemeInfo[];
  readonly error?: string;
}

interface RawValidateSelectionResponse {
  readonly ok: boolean;
  readonly valid?: boolean;
  readonly word?: string;
  readonly error?: string;
}

async function handleRequest(request: WordsearchWorkerRequest): Promise<WordsearchWorkerResponse> {
  const api = await getWordsearchApi();

  switch (request.kind) {
    case 'dailyPuzzle': {
      const raw = JSON.parse(
        api.dailyPuzzle(JSON.stringify({ date: request.date, difficulty: request.difficulty })),
      ) as RawPuzzleResponse;
      if (!raw.ok || !raw.puzzle) {
        throw new Error(raw.error ?? 'Failed to generate Daily Word Search puzzle.');
      }
      return { id: request.id, ok: true, kind: 'dailyPuzzle', result: raw.puzzle };
    }

    case 'practicePuzzle': {
      const raw = JSON.parse(
        api.practicePuzzle(
          JSON.stringify({
            seed: request.seed,
            difficulty: request.difficulty,
            theme: request.theme ?? '',
          }),
        ),
      ) as RawPuzzleResponse;
      if (!raw.ok || !raw.puzzle) {
        throw new Error(raw.error ?? 'Failed to generate Word Search puzzle.');
      }
      return { id: request.id, ok: true, kind: 'practicePuzzle', result: raw.puzzle };
    }

    case 'listThemes': {
      const raw = JSON.parse(api.listThemes('{}')) as RawThemesResponse;
      if (!raw.ok || !raw.themes) {
        throw new Error(raw.error ?? 'Failed to load Word Search themes.');
      }
      return { id: request.id, ok: true, kind: 'listThemes', result: raw.themes };
    }

    case 'validateSelection': {
      const raw = JSON.parse(
        api.validateSelection(
          JSON.stringify({
            puzzle: request.puzzle,
            selection: request.selection,
          }),
        ),
      ) as RawValidateSelectionResponse;
      if (!raw.ok) {
        throw new Error(raw.error ?? 'Failed to validate Word Search selection.');
      }
      return {
        id: request.id,
        ok: true,
        kind: 'validateSelection',
        result: {
          valid: Boolean(raw.valid),
          ...(raw.word ? { word: raw.word } : {}),
        },
      };
    }
  }
}

if (
  typeof workerScope.addEventListener === 'function' &&
  typeof workerScope.postMessage === 'function'
) {
  workerScope.addEventListener('message', (event: MessageEvent<WordsearchWorkerRequest>) => {
    const request = event.data;
    void handleRequest(request)
      .then((response) => {
        workerScope.postMessage(response);
      })
      .catch((err: unknown) => {
        workerScope.postMessage({
          id: request.id,
          ok: false,
          error: err instanceof Error ? err.message : 'Word Search WASM worker error.',
        });
      });
  });
}
