import {
  normalizeRoomCode,
  type LettergridCellCoord,
  type RoomClientMessage,
  type RoomConnectionStatus,
  type RoomDifficulty,
  type RoomErrorPayload,
  type RoomServerMessage,
  type RoomSnapshot,
  type RoomWordtilesMode,
  type WordsearchFoundSelection,
} from '@hearthside/game-core';

const DEFAULT_GRACE_MS = 60_000;
const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 4_000;
const DEFAULT_PROGRESS_THROTTLE_MS = 350;

const TERMINAL_ERROR_CODES = new Set([
  'room_not_found',
  'player_forfeited',
  'room_full',
  'match_in_progress',
  'invalid_room_code',
  'profile_not_found',
  'unauthorized',
]);

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

export interface RoomClientState {
  readonly roomCode: string;
  readonly profileId: string;
  readonly connectionStatus: RoomConnectionStatus;
  readonly room: RoomSnapshot | null;
  readonly lastError: RoomErrorPayload | null;
  readonly terminalError: RoomErrorPayload | null;
  readonly reconnectAttempt: number;
}

export interface RoomClientOptions {
  readonly code: string;
  readonly profileId: string;
  readonly initialRoom?: RoomSnapshot;
  readonly createSocket?: (url: string) => WebSocketLike;
  readonly location?: Pick<Location, 'protocol' | 'host'>;
  readonly graceMs?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly progressThrottleMs?: number;
  readonly now?: () => number;
}

type RoomClientListener = (state: RoomClientState) => void;

export function buildRoomWebSocketUrl(
  code: string,
  profileId: string,
  loc?: Pick<Location, 'protocol' | 'host'>,
): string {
  const normalizedCode = normalizeRoomCode(code) ?? code.trim().toUpperCase();
  const targetLoc =
    loc ??
    (typeof window !== 'undefined'
      ? window.location
      : { protocol: 'http:', host: '127.0.0.1:8080' });
  const wsProtocol = targetLoc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${targetLoc.host}/api/v1/ws/rooms/${encodeURIComponent(
    normalizedCode,
  )}?profileId=${encodeURIComponent(profileId)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseServerMessage(raw: unknown): RoomServerMessage | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isObject(parsed) || typeof parsed.type !== 'string') {
    return null;
  }
  if (parsed.type === 'room_state' && isObject(parsed.room)) {
    return {
      type: 'room_state',
      room: parsed.room as unknown as RoomSnapshot,
    };
  }
  if (parsed.type === 'error' && isObject(parsed.error)) {
    const code = typeof parsed.error.code === 'string' ? parsed.error.code : 'room_error';
    const message =
      typeof parsed.error.message === 'string' ? parsed.error.message : 'Room action failed.';
    return {
      type: 'error',
      error: { code, message },
    };
  }
  return null;
}

/**
 * Manages the WebSocket lifecycle for a Head-to-Head room, providing throttled
 * spoiler-free progress reporting and automatic D52 60-second reconnect recovery.
 */
export class RoomClient {
  private readonly roomCode: string;
  private readonly profileId: string;
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly location?: Pick<Location, 'protocol' | 'host'>;
  private readonly graceMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly progressThrottleMs: number;
  private readonly now: () => number;

  private readonly listeners = new Set<RoomClientListener>();
  private socket: WebSocketLike | null = null;
  private connectionStatus: RoomConnectionStatus = 'connecting';
  private room: RoomSnapshot | null;
  private lastError: RoomErrorPayload | null = null;
  private terminalError: RoomErrorPayload | null = null;
  private reconnectAttempt = 0;

  private intentionallyClosed = false;
  private disposed = false;
  private graceStartedAt: number | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private progressTimer: ReturnType<typeof setTimeout> | null = null;
  private lastProgressSentAt = 0;
  private lastSentFilledCount: number | null = null;
  private pendingProgressCount: number | null = null;
  private pendingSolutionGrid: string | null = null;
  private pendingFoundSelections: readonly WordsearchFoundSelection[] | null = null;
  private pendingNonogramsGrid: readonly boolean[] | null = null;
  private lifecycleListenersAttached = false;
  private wasHidden = false;

  constructor(options: RoomClientOptions) {
    this.roomCode = normalizeRoomCode(options.code) ?? options.code.trim().toUpperCase();
    this.profileId = options.profileId;
    this.room = options.initialRoom ?? null;
    this.createSocket =
      options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    this.location = options.location;
    this.graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.progressThrottleMs = options.progressThrottleMs ?? DEFAULT_PROGRESS_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  getState(): RoomClientState {
    return {
      roomCode: this.roomCode,
      profileId: this.profileId,
      connectionStatus: this.connectionStatus,
      room: this.room,
      lastError: this.lastError,
      terminalError: this.terminalError,
      reconnectAttempt: this.reconnectAttempt,
    };
  }

  subscribe(listener: RoomClientListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.disposed) {
      return;
    }
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  connect(): void {
    if (this.disposed) {
      return;
    }
    this.intentionallyClosed = false;
    this.terminalError = null;
    this.attachLifecycleListeners();
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.disposed || this.intentionallyClosed) {
      return;
    }
    this.clearReconnectTimer();
    this.connectionStatus = isReconnect ? 'reconnecting' : 'connecting';
    this.emit();

    const url = buildRoomWebSocketUrl(this.roomCode, this.profileId, this.location);
    let sock: WebSocketLike;
    try {
      sock = this.createSocket(url);
    } catch {
      this.handleUnexpectedDisconnect();
      return;
    }

    this.socket = sock;

    sock.onopen = () => {
      if (this.socket !== sock || this.disposed || this.intentionallyClosed) {
        return;
      }
      this.reconnectAttempt = 0;
      this.graceStartedAt = null;
      this.connectionStatus = 'connected';
      this.lastError = null;
      this.emit();

      if (this.pendingSolutionGrid !== null) {
        const grid = this.pendingSolutionGrid;
        this.pendingSolutionGrid = null;
        this.sendRaw({ type: 'submit_solution', solutionGrid: grid });
      }
      if (this.pendingFoundSelections !== null) {
        const selections = this.pendingFoundSelections;
        this.pendingFoundSelections = null;
        this.sendRaw({ type: 'submit_solution', foundSelections: selections });
      }
      if (this.pendingNonogramsGrid !== null) {
        const grid = this.pendingNonogramsGrid;
        this.pendingNonogramsGrid = null;
        this.sendRaw({ type: 'submit_solution', grid });
      }
    };

    sock.onmessage = (event) => {
      if (this.socket !== sock || this.disposed) {
        return;
      }
      const parsed = parseServerMessage(event.data);
      if (!parsed) {
        return;
      }
      if (parsed.type === 'room_state') {
        const prevMatch = this.room?.matchNumber;
        this.room = parsed.room;
        this.lastError = null;
        if (prevMatch !== undefined && parsed.room.matchNumber !== prevMatch) {
          this.lastSentFilledCount = null;
          this.pendingProgressCount = null;
          this.pendingSolutionGrid = null;
          this.pendingFoundSelections = null;
          this.pendingNonogramsGrid = null;
          this.clearProgressTimer();
        }
        const localPlayer = parsed.room.players.find((p) => p.profileId === this.profileId);
        if (localPlayer?.status === 'forfeited') {
          this.terminalError = {
            code: 'player_forfeited',
            message: 'Your seat in this race was forfeited.',
          };
          this.intentionallyClosed = true;
        }
        this.emit();
        return;
      }

      if (parsed.type === 'error') {
        this.lastError = parsed.error;
        if (TERMINAL_ERROR_CODES.has(parsed.error.code)) {
          this.terminalError = parsed.error;
          this.intentionallyClosed = true;
        }
        this.emit();
      }
    };

    sock.onerror = () => {
      // Errors trigger onclose immediately after; handle retry uniformly in onclose.
    };

    sock.onclose = (event) => {
      if (this.socket !== sock) {
        return;
      }
      this.socket = null;
      if (this.disposed) {
        return;
      }
      if (this.intentionallyClosed || event.code === 1008) {
        if (event.code === 1008 && !this.terminalError) {
          const reasonCode = event.reason?.trim() || 'room_closed';
          this.terminalError = {
            code: reasonCode,
            message:
              reasonCode === 'room_full'
                ? 'This room already has 4 players.'
                : reasonCode === 'match_in_progress'
                  ? 'This race has already started.'
                  : reasonCode === 'player_forfeited'
                    ? 'Your seat in this race was forfeited.'
                    : 'Unable to join room.',
          };
          this.lastError = this.terminalError;
        }
        this.connectionStatus = 'disconnected';
        this.clearReconnectTimer();
        this.emit();
        return;
      }

      this.handleUnexpectedDisconnect();
    };
  }

  private isExemptFromGraceTimeout(): boolean {
    if (this.room?.state === 'finished') {
      return true;
    }
    return Boolean(
      this.room?.players.some((p) => p.profileId === this.profileId && p.status === 'finished'),
    );
  }

  private handleUnexpectedDisconnect(): void {
    if (this.isExemptFromGraceTimeout()) {
      this.connectionStatus = 'reconnecting';
      if (typeof document !== 'undefined' && document.hidden) {
        this.clearReconnectTimer();
        this.emit();
        return;
      }
      const rawDelay = this.baseBackoffMs * 2 ** this.reconnectAttempt;
      const delayMs = Math.min(this.maxBackoffMs, rawDelay);
      this.reconnectAttempt += 1;
      this.emit();

      this.clearReconnectTimer();
      this.reconnectTimer = globalThis.setTimeout(
        () => {
          this.reconnectTimer = null;
          if (!this.disposed && !this.intentionallyClosed) {
            this.openSocket(true);
          }
        },
        Math.max(10, delayMs),
      );
      return;
    }

    const currentNow = this.now();
    if (this.graceStartedAt === null) {
      this.graceStartedAt = currentNow;
    }
    const elapsedMs = currentNow - this.graceStartedAt;
    const remainingMs = this.graceMs - elapsedMs;
    if (remainingMs <= 0) {
      this.connectionStatus = 'disconnected';
      this.terminalError = {
        code: 'reconnect_timeout',
        message: 'Connection lost for over 60 seconds. Your seat timed out.',
      };
      this.lastError = this.terminalError;
      this.emit();
      return;
    }

    this.connectionStatus = 'reconnecting';
    const rawDelay = this.baseBackoffMs * 2 ** this.reconnectAttempt;
    const delayMs = Math.min(this.maxBackoffMs, rawDelay, remainingMs);
    this.reconnectAttempt += 1;
    this.emit();

    this.clearReconnectTimer();
    this.reconnectTimer = globalThis.setTimeout(
      () => {
        this.reconnectTimer = null;
        if (!this.disposed && !this.intentionallyClosed) {
          this.openSocket(true);
        }
      },
      Math.max(10, delayMs),
    );
  }

  private forceReconnectForResync(): void {
    if (this.disposed || this.intentionallyClosed) {
      return;
    }
    this.clearReconnectTimer();
    this.graceStartedAt = null;
    this.reconnectAttempt = 0;
    if (this.terminalError?.code === 'reconnect_timeout') {
      this.terminalError = null;
      if (this.lastError?.code === 'reconnect_timeout') {
        this.lastError = null;
      }
    }
    const prev = this.socket;
    this.socket = null;
    this.openSocket(true);
    try {
      prev?.close(1000, 'visibility resync');
    } catch {
      // Ignore already-closed socket cleanup errors.
    }
  }

  private readonly handleWindowOnline = (): void => {
    if (this.disposed || this.intentionallyClosed) {
      return;
    }
    if (
      this.connectionStatus === 'reconnecting' ||
      (this.connectionStatus === 'disconnected' &&
        this.terminalError?.code === 'reconnect_timeout' &&
        this.isExemptFromGraceTimeout())
    ) {
      this.forceReconnectForResync();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') {
      return;
    }
    if (document.hidden) {
      this.wasHidden = true;
      return;
    }
    if (!this.wasHidden) {
      return;
    }
    this.wasHidden = false;
    if (this.disposed || this.intentionallyClosed) {
      return;
    }
    if (
      this.connectionStatus === 'connected' ||
      this.connectionStatus === 'reconnecting' ||
      (this.connectionStatus === 'disconnected' && this.terminalError?.code === 'reconnect_timeout')
    ) {
      this.forceReconnectForResync();
    }
  };

  private readonly handlePageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted || this.disposed || this.intentionallyClosed) {
      return;
    }
    if (
      this.connectionStatus === 'connected' ||
      this.connectionStatus === 'reconnecting' ||
      (this.connectionStatus === 'disconnected' && this.terminalError?.code === 'reconnect_timeout')
    ) {
      this.forceReconnectForResync();
    }
  };

  private attachLifecycleListeners(): void {
    if (this.lifecycleListenersAttached) {
      return;
    }
    this.lifecycleListenersAttached = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleWindowOnline);
      window.addEventListener('pageshow', this.handlePageShow);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private detachLifecycleListeners(): void {
    if (!this.lifecycleListenersAttached) {
      return;
    }
    this.lifecycleListenersAttached = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleWindowOnline);
      window.removeEventListener('pageshow', this.handlePageShow);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      globalThis.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearProgressTimer(): void {
    if (this.progressTimer !== null) {
      globalThis.clearTimeout(this.progressTimer);
      this.progressTimer = null;
    }
  }

  private sendRaw(msg: RoomClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== 1) {
      return false;
    }
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  setReady(ready: boolean): void {
    this.sendRaw({ type: 'ready', ready });
  }

  updateSettings(updates: {
    readonly difficulty?: RoomDifficulty;
    readonly hintsAllowed?: boolean;
    readonly wordtilesMode?: RoomWordtilesMode;
    readonly hardMode?: boolean;
    readonly wordsearchTheme?: string;
  }): void {
    this.sendRaw({
      type: 'update_settings',
      ...(updates.difficulty !== undefined ? { difficulty: updates.difficulty } : {}),
      ...(updates.hintsAllowed !== undefined ? { hintsAllowed: updates.hintsAllowed } : {}),
      ...(updates.wordtilesMode !== undefined ? { wordtilesMode: updates.wordtilesMode } : {}),
      ...(updates.hardMode !== undefined ? { hardMode: updates.hardMode } : {}),
      ...(updates.wordsearchTheme !== undefined
        ? { wordsearchTheme: updates.wordsearchTheme }
        : {}),
    });
  }

  submitGuess(word: string): void {
    const hadError = this.lastError !== null;
    this.lastError = null;
    this.sendRaw({ type: 'submit_guess', word });
    if (hadError) {
      this.emit();
    }
  }

  submitWord(path: readonly LettergridCellCoord[]): void {
    const hadError = this.lastError !== null;
    this.lastError = null;
    this.sendRaw({ type: 'submit_word', path });
    if (hadError) {
      this.emit();
    }
  }

  finishEarly(): void {
    this.clearProgressTimer();
    this.pendingProgressCount = null;
    this.sendRaw({ type: 'finish_early' });
  }

  startMatch(force = false): void {
    this.sendRaw({ type: 'start_match', ...(force ? { force: true } : {}) });
  }

  sendProgress(filledCount: number): void {
    const maxCount =
      this.room?.gameId === 'nonograms'
        ? Math.max(1, this.room.nonogramsPuzzle?.totalFilled ?? 225)
        : this.room?.gameId === 'wordsearch'
          ? Math.max(1, this.room.wordsearchPuzzle?.words.length ?? 81)
          : this.room?.gameId === 'crowns'
            ? Math.max(1, this.room.crownsPuzzle?.size ?? 10)
            : 81;
    const clamped = Math.max(0, Math.min(maxCount, Math.floor(filledCount)));
    if (this.lastSentFilledCount === clamped && this.pendingProgressCount === null) {
      return;
    }

    const elapsed = this.now() - this.lastProgressSentAt;
    if (clamped === maxCount || elapsed >= this.progressThrottleMs) {
      this.clearProgressTimer();
      this.pendingProgressCount = null;
      if (this.sendRaw({ type: 'progress', filledCount: clamped })) {
        this.lastSentFilledCount = clamped;
        this.lastProgressSentAt = this.now();
      }
      return;
    }

    this.pendingProgressCount = clamped;
    if (this.progressTimer !== null) {
      return;
    }
    const waitMs = Math.max(10, this.progressThrottleMs - elapsed);
    this.progressTimer = globalThis.setTimeout(() => {
      this.progressTimer = null;
      const pending = this.pendingProgressCount;
      this.pendingProgressCount = null;
      if (pending !== null && pending !== this.lastSentFilledCount) {
        if (this.sendRaw({ type: 'progress', filledCount: pending })) {
          this.lastSentFilledCount = pending;
          this.lastProgressSentAt = this.now();
        }
      }
    }, waitMs);
  }

  submitSolution(solutionGrid: string): void {
    this.clearProgressTimer();
    this.pendingProgressCount = null;
    if (!this.sendRaw({ type: 'submit_solution', solutionGrid })) {
      this.pendingSolutionGrid = solutionGrid;
    }
  }

  submitFoundSelections(foundSelections: readonly WordsearchFoundSelection[]): void {
    this.clearProgressTimer();
    this.pendingProgressCount = null;
    if (!this.sendRaw({ type: 'submit_solution', foundSelections })) {
      this.pendingFoundSelections = foundSelections;
    }
  }

  submitNonogramsGrid(grid: readonly boolean[]): void {
    this.clearProgressTimer();
    this.pendingProgressCount = null;
    if (!this.sendRaw({ type: 'submit_solution', grid })) {
      this.pendingNonogramsGrid = grid;
    }
  }

  submitCrownsGrid(crowns: readonly boolean[]): void {
    this.clearProgressTimer();
    this.pendingProgressCount = null;
    this.sendRaw({ type: 'submit_solution', crowns });
  }

  revealClearingsCell(row: number, col: number, flagged?: readonly number[]): void {
    this.sendRaw({
      type: 'reveal_cell',
      row,
      col,
      ...(flagged && flagged.length > 0 ? { flagged } : {}),
    });
  }

  chordClearingsCell(row: number, col: number, flagged?: readonly number[]): void {
    this.sendRaw({
      type: 'chord_cell',
      row,
      col,
      ...(flagged && flagged.length > 0 ? { flagged } : {}),
    });
  }

  requestRematch(): void {
    this.sendRaw({ type: 'rematch' });
  }

  leave(): void {
    this.intentionallyClosed = true;
    this.clearReconnectTimer();
    this.clearProgressTimer();
    this.detachLifecycleListeners();
    this.sendRaw({ type: 'leave' });
    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      try {
        sock.close(1000, 'left room');
      } catch {
        // Ignore already-closed socket cleanup errors.
      }
    }
    this.connectionStatus = 'disconnected';
    this.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.intentionallyClosed = true;
    this.clearReconnectTimer();
    this.clearProgressTimer();
    this.detachLifecycleListeners();
    this.listeners.clear();
    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      try {
        sock.close(1000, 'disposed');
      } catch {
        // Ignore already-closed socket cleanup errors.
      }
    }
  }
}
