import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BanterMessage,
  CharacterId,
  CpuDifficulty,
  Expression,
  OpponentSlotSelection,
} from './types';

export type CardRoomStatus = 'lobby' | 'playing' | 'finished';

export type CardRoomConnectionStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface CardRoomSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly displayName: string;
  readonly avatarId?: string;
  readonly avatarUrl?: string;
  readonly accentColor?: string;
  readonly isChild?: boolean;
  readonly characterId?: CharacterId;
  readonly difficulty: CpuDifficulty;
  readonly connected: boolean;
  readonly disconnectedAt?: string;
  readonly expression: Expression;
  readonly isHost?: boolean;
  readonly randomCharacter?: boolean;
  readonly pawnId?: string;
}

export interface CardRoomSnapshot<TDriverState = unknown, TSummary = unknown> {
  readonly code: string;
  readonly gameId: string;
  readonly status: CardRoomStatus;
  readonly seatCount: number;
  readonly hostUserId: string;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly seats: readonly CardRoomSeat[];
  readonly driverState?: TDriverState;
  readonly summary?: TSummary;
}

export interface CardRoomErrorPayload {
  readonly code: string;
  readonly message: string;
}

export interface CardRoomServerMessage<TDriverState = unknown, TSummary = unknown> {
  readonly type: 'state_snapshot' | 'banter' | 'system_notice' | 'error';
  readonly room?: CardRoomSnapshot<TDriverState, TSummary>;
  readonly banter?: BanterMessage;
  readonly notice?: string;
  readonly error?: CardRoomErrorPayload;
}

export interface CardRoomSocketLike {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

export interface UseCardRoomOptions {
  readonly roomCode: string | null;
  readonly enabled?: boolean;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly reconnectGraceMs?: number;
  readonly createSocket?: (url: string) => CardRoomSocketLike;
  readonly location?: Pick<Location, 'protocol' | 'host'>;
}

export interface UseCardRoomResult<TDriverState = unknown, TSummary = unknown> {
  readonly connectionStatus: CardRoomConnectionStatus;
  readonly room: CardRoomSnapshot<TDriverState, TSummary> | null;
  readonly activeBanter: BanterMessage | null;
  readonly systemNotice: string | null;
  readonly lastError: CardRoomErrorPayload | null;
  readonly reconnectAttempt: number;
  readonly sendAction: (action: unknown) => void;
  readonly swapSeat: (targetSeat: number, seatIndex?: number) => void;
  readonly configureCpu: (
    seatIndex: number,
    characterId: OpponentSlotSelection,
    difficulty: CpuDifficulty,
  ) => void;
  readonly selectPawn: (pawnId: string, seatIndex?: number) => void;
  readonly takeoverSeatWithCpu: (seatIndex: number) => Promise<void>;
  readonly startGame: () => void;
  readonly rematch: () => void;
  readonly leave: () => void;
  readonly dismissBanter: (messageId?: string) => void;
}

const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 4000;
const DEFAULT_GRACE_MS = 60_000;
const WS_OPEN = 1;

function buildCardRoomWsUrl(code: string, loc?: Pick<Location, 'protocol' | 'host'>): string {
  const target = loc ?? window.location;
  const proto = target.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${target.host}/api/v1/card-rooms/${encodeURIComponent(code)}/ws`;
}

export function useCardRoom<TDriverState = unknown, TSummary = unknown>({
  roomCode,
  enabled = true,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
  reconnectGraceMs = DEFAULT_GRACE_MS,
  createSocket,
  location,
}: UseCardRoomOptions): UseCardRoomResult<TDriverState, TSummary> {
  const [connectionStatus, setConnectionStatus] = useState<CardRoomConnectionStatus>(
    roomCode && enabled ? 'connecting' : 'idle',
  );
  const [room, setRoom] = useState<CardRoomSnapshot<TDriverState, TSummary> | null>(null);
  const [activeBanter, setActiveBanter] = useState<BanterMessage | null>(null);
  const [systemNotice, setSystemNotice] = useState<string | null>(null);
  const [lastError, setLastError] = useState<CardRoomErrorPayload | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const noticeTimerRef = useRef<number | null>(null);

  const socketRef = useRef<CardRoomSocketLike | null>(null);
  const createSocketRef = useRef(createSocket);
  const locationRef = useRef(location);
  const banterQueueRef = useRef<BanterMessage[]>([]);
  const activeBanterRef = useRef<BanterMessage | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const disconnectStartedAtRef = useRef<number | null>(null);
  const attemptRef = useRef(0);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const resetRoomState = useCallback(() => {
    clearNoticeTimer();
    banterQueueRef.current = [];
    activeBanterRef.current = null;
    setRoom(null);
    setActiveBanter(null);
    setSystemNotice(null);
    setLastError(null);
  }, [clearNoticeTimer]);

  const showNextBanter = useCallback(() => {
    const next = banterQueueRef.current.shift() ?? null;
    activeBanterRef.current = next;
    setActiveBanter(next);
  }, []);

  const dismissBanter = useCallback(
    (messageId?: string) => {
      if (messageId && activeBanterRef.current && activeBanterRef.current.id !== messageId) {
        return;
      }
      showNextBanter();
    },
    [showNextBanter],
  );

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    const sock = socketRef.current;
    if (!sock || sock.readyState !== WS_OPEN) {
      return;
    }
    sock.send(JSON.stringify(payload));
  }, []);

  useEffect(() => {
    createSocketRef.current = createSocket;
  }, [createSocket]);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    if (!roomCode || !enabled) {
      intentionalCloseRef.current = true;
      clearReconnectTimer();
      socketRef.current?.close();
      socketRef.current = null;
      resetRoomState();
      setConnectionStatus('idle');
      return;
    }

    intentionalCloseRef.current = false;
    disconnectStartedAtRef.current = null;
    attemptRef.current = 0;
    setReconnectAttempt(0);
    resetRoomState();

    const openSocket = (isReconnect: boolean) => {
      clearReconnectTimer();
      setConnectionStatus(isReconnect ? 'reconnecting' : 'connecting');
      const url = buildCardRoomWsUrl(roomCode, locationRef.current);
      const sock: CardRoomSocketLike = createSocketRef.current
        ? createSocketRef.current(url)
        : new WebSocket(url);
      socketRef.current = sock;

      sock.onopen = () => {
        if (intentionalCloseRef.current || socketRef.current !== sock) {
          return;
        }
        attemptRef.current = 0;
        disconnectStartedAtRef.current = null;
        setReconnectAttempt(0);
        setConnectionStatus('connected');
      };

      sock.onmessage = (event) => {
        if (socketRef.current !== sock || typeof event.data !== 'string') {
          return;
        }
        let msg: CardRoomServerMessage<TDriverState, TSummary>;
        try {
          msg = JSON.parse(event.data) as CardRoomServerMessage<TDriverState, TSummary>;
        } catch {
          return;
        }
        if (msg.type === 'state_snapshot' && msg.room) {
          setRoom(msg.room);
          setLastError(null);
        } else if (msg.type === 'banter' && msg.banter) {
          if (!activeBanterRef.current) {
            activeBanterRef.current = msg.banter;
            setActiveBanter(msg.banter);
          } else {
            banterQueueRef.current.push(msg.banter);
          }
        } else if (msg.type === 'system_notice' && msg.notice) {
          setSystemNotice(msg.notice);
          if (noticeTimerRef.current !== null) {
            window.clearTimeout(noticeTimerRef.current);
          }
          noticeTimerRef.current = window.setTimeout(() => {
            setSystemNotice(null);
            noticeTimerRef.current = null;
          }, 5000);
        } else if (msg.type === 'error' && msg.error) {
          setLastError(msg.error);
        }
      };

      sock.onclose = (event) => {
        if (socketRef.current !== sock) {
          return;
        }
        socketRef.current = null;
        if (intentionalCloseRef.current) {
          setConnectionStatus('disconnected');
          return;
        }

        const code = event?.code ?? 0;
        if (code === 1008 || (code >= 4000 && code <= 4999)) {
          setLastError({
            code: event.reason || 'connection_closed',
            message: 'Disconnected from table.',
          });
          setConnectionStatus('disconnected');
          return;
        }

        const now = Date.now();
        if (disconnectStartedAtRef.current === null) {
          disconnectStartedAtRef.current = now;
        }
        const elapsed = now - disconnectStartedAtRef.current;
        if (elapsed >= reconnectGraceMs) {
          setConnectionStatus('disconnected');
          return;
        }

        const nextAttempt = attemptRef.current + 1;
        attemptRef.current = nextAttempt;
        setReconnectAttempt(nextAttempt);
        setConnectionStatus('reconnecting');

        const delay = Math.min(maxBackoffMs, baseBackoffMs * 2 ** (nextAttempt - 1));
        reconnectTimerRef.current = window.setTimeout(() => {
          if (!intentionalCloseRef.current) {
            openSocket(true);
          }
        }, delay);
      };
    };

    openSocket(false);

    return () => {
      intentionalCloseRef.current = true;
      clearReconnectTimer();
      clearNoticeTimer();
      const sock = socketRef.current;
      socketRef.current = null;
      sock?.close();
    };
  }, [
    roomCode,
    enabled,
    baseBackoffMs,
    maxBackoffMs,
    reconnectGraceMs,
    clearReconnectTimer,
    clearNoticeTimer,
    resetRoomState,
  ]);

  const sendAction = useCallback(
    (action: unknown) => {
      sendRaw({ type: 'action', action });
    },
    [sendRaw],
  );

  const swapSeat = useCallback(
    (targetSeat: number, seatIndex?: number) => {
      sendRaw(
        seatIndex === undefined
          ? { type: 'swap_seat', targetSeat }
          : { type: 'swap_seat', targetSeat, seatIndex },
      );
    },
    [sendRaw],
  );

  const configureCpu = useCallback(
    (seatIndex: number, characterId: OpponentSlotSelection, difficulty: CpuDifficulty) => {
      sendRaw({ type: 'configure_cpu', seatIndex, characterId, difficulty });
    },
    [sendRaw],
  );

  const selectPawn = useCallback(
    (pawnId: string, seatIndex?: number) => {
      sendRaw({
        type: 'select_pawn',
        pawnId,
        ...(seatIndex !== undefined ? { seatIndex } : {}),
      });
    },
    [sendRaw],
  );

  const startGame = useCallback(() => {
    sendRaw({ type: 'start_game' });
  }, [sendRaw]);

  const takeoverSeatWithCpu = useCallback(
    async (seatIndex: number) => {
      if (!roomCode) {
        return;
      }
      const res = await fetch(
        `/api/v1/card-rooms/${encodeURIComponent(roomCode)}/seats/${seatIndex}/takeover-cpu`,
        {
          method: 'POST',
          credentials: 'same-origin',
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(body.error?.message ?? `Takeover failed (${res.status})`);
      }
    },
    [roomCode],
  );

  const rematch = useCallback(() => {
    sendRaw({ type: 'rematch' });
  }, [sendRaw]);

  const leave = useCallback(() => {
    intentionalCloseRef.current = true;
    clearReconnectTimer();
    sendRaw({ type: 'leave' });
    socketRef.current?.close();
    socketRef.current = null;
    setConnectionStatus('disconnected');
  }, [clearReconnectTimer, sendRaw]);

  return {
    connectionStatus,
    room,
    activeBanter,
    systemNotice,
    lastError,
    reconnectAttempt,
    sendAction,
    swapSeat,
    configureCpu,
    selectPawn,
    takeoverSeatWithCpu,
    startGame,
    rematch,
    leave,
    dismissBanter,
  };
}
