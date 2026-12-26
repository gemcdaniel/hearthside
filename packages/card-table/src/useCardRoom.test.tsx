import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCardRoom, type CardRoomSocketLike } from './useCardRoom';

class MockSocket implements CardRoomSocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(public readonly url: string) {}

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }

  emitOpen() {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<unknown>);
  }

  emitUnexpectedClose(code = 1006, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

describe('useCardRoom', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects, processes state_snapshot and banter, and dispatches actions', () => {
    const sockets: MockSocket[] = [];
    const createSocket = (url: string) => {
      const sock = new MockSocket(url);
      sockets.push(sock);
      return sock;
    };

    const { result } = renderHook(() =>
      useCardRoom({
        roomCode: 'ABC234',
        createSocket,
        location: { protocol: 'https:', host: 'hearthside.test' },
      }),
    );

    expect(sockets[0]?.url).toBe('wss://hearthside.test/api/v1/card-rooms/ABC234/ws');
    expect(result.current.connectionStatus).toBe('connecting');

    act(() => {
      sockets[0]?.emitOpen();
    });
    expect(result.current.connectionStatus).toBe('connected');

    act(() => {
      sockets[0]?.emitMessage({
        type: 'state_snapshot',
        room: {
          code: 'ABC234',
          gameId: 'mock',
          status: 'playing',
          seatCount: 2,
          hostUserId: 'u1',
          viewerSeat: 0,
          activeSeat: 0,
          seats: [],
        },
      });
      sockets[0]?.emitMessage({
        type: 'banter',
        banter: {
          id: 'b-1',
          seatIndex: 1,
          characterId: 'zorp',
          expression: 'happy',
          line: 'Nice move!',
        },
      });
    });

    expect(result.current.room?.code).toBe('ABC234');
    expect(result.current.activeBanter?.line).toBe('Nice move!');

    act(() => {
      result.current.sendAction({ card: 'AS' });
    });
    expect(JSON.parse(sockets[0]?.sent[0] ?? '{}')).toEqual({
      type: 'action',
      action: { card: 'AS' },
    });

    act(() => {
      result.current.dismissBanter('b-1');
    });
    expect(result.current.activeBanter).toBeNull();
  });

  it('reconnects with exponential backoff on unexpected socket close', () => {
    vi.useFakeTimers();
    const sockets: MockSocket[] = [];
    const createSocket = (url: string) => {
      const sock = new MockSocket(url);
      sockets.push(sock);
      return sock;
    };

    const { result } = renderHook(() =>
      useCardRoom({
        roomCode: 'K7M4P2',
        baseBackoffMs: 500,
        maxBackoffMs: 2000,
        createSocket,
        location: { protocol: 'http:', host: 'localhost:5173' },
      }),
    );

    act(() => {
      sockets[0]?.emitOpen();
      sockets[0]?.emitUnexpectedClose();
    });

    expect(result.current.connectionStatus).toBe('reconnecting');
    expect(result.current.reconnectAttempt).toBe(1);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(sockets).toHaveLength(2);

    act(() => {
      sockets[1]?.emitOpen();
    });
    expect(result.current.connectionStatus).toBe('connected');
    expect(result.current.reconnectAttempt).toBe(0);
  });

  it('does not retry on permanent policy-violation close code 1008', () => {
    vi.useFakeTimers();
    const sockets: MockSocket[] = [];
    const createSocket = (url: string) => {
      const sock = new MockSocket(url);
      sockets.push(sock);
      return sock;
    };

    const { result } = renderHook(() =>
      useCardRoom({
        roomCode: 'DENY99',
        baseBackoffMs: 500,
        createSocket,
        location: { protocol: 'http:', host: 'localhost:5173' },
      }),
    );

    act(() => {
      sockets[0]?.emitOpen();
      sockets[0]?.emitUnexpectedClose(1008, 'room_full');
    });

    expect(result.current.connectionStatus).toBe('disconnected');
    expect(result.current.lastError?.code).toBe('room_full');
    expect(result.current.reconnectAttempt).toBe(0);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(sockets).toHaveLength(1);
  });

  it('resets stale room, banter, and notice state when roomCode changes', () => {
    const sockets: MockSocket[] = [];
    const createSocket = (url: string) => {
      const sock = new MockSocket(url);
      sockets.push(sock);
      return sock;
    };

    const { result, rerender } = renderHook(
      ({ code }: { code: string | null }) =>
        useCardRoom({
          roomCode: code,
          createSocket,
          location: { protocol: 'http:', host: 'localhost:5173' },
        }),
      { initialProps: { code: 'ROOM11' } },
    );

    act(() => {
      sockets[0]?.emitOpen();
      sockets[0]?.emitMessage({
        type: 'state_snapshot',
        room: {
          code: 'ROOM11',
          gameId: 'gofish',
          status: 'playing',
          seatCount: 2,
          hostUserId: 'u1',
          viewerSeat: 0,
          activeSeat: 0,
          seats: [],
        },
      });
      sockets[0]?.emitMessage({
        type: 'banter',
        banter: {
          id: 'b-old',
          seatIndex: 1,
          characterId: 'pip',
          expression: 'happy',
          line: 'Old line',
        },
      });
      sockets[0]?.emitMessage({
        type: 'system_notice',
        notice: 'Old notice',
      });
    });

    expect(result.current.room?.code).toBe('ROOM11');
    expect(result.current.activeBanter?.line).toBe('Old line');
    expect(result.current.systemNotice).toBe('Old notice');

    rerender({ code: 'ROOM22' });

    expect(result.current.room).toBeNull();
    expect(result.current.activeBanter).toBeNull();
    expect(result.current.systemNotice).toBeNull();
  });
});
