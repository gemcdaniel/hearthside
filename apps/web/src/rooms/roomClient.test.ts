import type { RoomSnapshot } from '@hearthside/game-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomClient, buildRoomWebSocketUrl, type WebSocketLike } from './roomClient';

class MockWebSocket implements WebSocketLike {
  readonly url: string;
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly sent: string[] = [];

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }

  simulateOpen(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  simulateMessage(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<unknown>);
  }

  simulateDrop(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

function makeRoom(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    code: 'K7M4P2',
    state: 'lobby',
    hostProfileId: 'rp-1',
    difficulty: 'medium',
    hintsAllowed: false,
    maxPlayers: 4,
    minPlayers: 2,
    matchNumber: 0,
    createdAt: '2026-12-12T15:00:00.000000Z',
    serverTime: '2026-12-12T15:00:00.000000Z',
    players: [
      {
        profileId: 'rp-1',
        nickname: 'Cozy Fox',
        avatarId: 'fox',
        accentColor: 'terracotta',
        isChild: false,
        isHost: true,
        connected: true,
        ready: false,
        progress: 0,
        status: 'active',
      },
    ],
    ...overrides,
  };
}

describe('RoomClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('derives ws:// and wss:// room WebSocket URLs cleanly', () => {
    expect(
      buildRoomWebSocketUrl('k7m-4p2', 'rp-1', { protocol: 'http:', host: '127.0.0.1:8080' }),
    ).toBe('ws://127.0.0.1:8080/api/v1/ws/rooms/K7M4P2?profileId=rp-1');
    expect(
      buildRoomWebSocketUrl('K7M4P2', 'rp-2', {
        protocol: 'https:',
        host: 'hearthside.example.com',
      }),
    ).toBe('wss://hearthside.example.com/api/v1/ws/rooms/K7M4P2?profileId=rp-2');
  });

  it('connects, handles room_state/error messages, and throttles progress while flushing 81 immediately', () => {
    const sockets: MockWebSocket[] = [];
    let nowMs = 10_000;
    const client = new RoomClient({
      code: 'k7m-4p2',
      profileId: 'rp-1',
      now: () => nowMs,
      progressThrottleMs: 350,
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    expect(client.getState().connectionStatus).toBe('connecting');

    const sock = sockets[0]!;
    sock.simulateOpen();
    expect(client.getState().connectionStatus).toBe('connected');

    sock.simulateMessage({ type: 'room_state', room: makeRoom({ state: 'playing' }) });
    expect(client.getState().room?.state).toBe('playing');

    // First progress goes out immediately.
    client.sendProgress(35);
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0]!)).toEqual({ type: 'progress', filledCount: 35 });

    // Rapid subsequent updates coalesce via trailing timer.
    nowMs += 50;
    client.sendProgress(36);
    client.sendProgress(37);
    expect(sock.sent).toHaveLength(1);

    nowMs += 300;
    vi.advanceTimersByTime(300);
    expect(sock.sent).toHaveLength(2);
    expect(JSON.parse(sock.sent[1]!)).toEqual({ type: 'progress', filledCount: 37 });

    // Filled 81 flushes immediately without waiting for throttle window.
    nowMs += 10;
    client.sendProgress(81);
    expect(sock.sent).toHaveLength(3);
    expect(JSON.parse(sock.sent[2]!)).toEqual({ type: 'progress', filledCount: 81 });

    // Non-fatal server error populates lastError without dropping connection.
    sock.simulateMessage({
      type: 'error',
      error: { code: 'invalid_solution', message: 'Solution does not match' },
    });
    expect(client.getState().lastError?.code).toBe('invalid_solution');
    expect(client.getState().connectionStatus).toBe('connected');

    client.dispose();
  });

  it('retries unexpected disconnects with exponential backoff up to 60s and stops on leave or 1008', () => {
    const sockets: MockWebSocket[] = [];
    let nowMs = 1_000;
    const client = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-1',
      now: () => nowMs,
      graceMs: 60_000,
      baseBackoffMs: 500,
      maxBackoffMs: 4000,
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage({ type: 'room_state', room: makeRoom({ state: 'playing' }) });

    // First unexpected drop -> 500ms backoff
    sockets[0]!.simulateDrop(1006);
    expect(client.getState().connectionStatus).toBe('reconnecting');
    expect(client.getState().reconnectAttempt).toBe(1);

    nowMs += 500;
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);

    // Second consecutive drop -> 1000ms backoff
    sockets[1]!.simulateDrop(1006);
    expect(client.getState().reconnectAttempt).toBe(2);
    nowMs += 999;
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(2);
    nowMs += 1;
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    // Successful reconnect resets attempt counter & grace timer
    sockets[2]!.simulateOpen();
    expect(client.getState().connectionStatus).toBe('connected');
    expect(client.getState().reconnectAttempt).toBe(0);

    // Explicit leave sends { type: 'leave' } and prevents reconnect retries
    client.leave();
    expect(JSON.parse(sockets[2]!.sent.at(-1)!)).toEqual({ type: 'leave' });
    expect(client.getState().connectionStatus).toBe('disconnected');
    vi.advanceTimersByTime(10_000);
    expect(sockets).toHaveLength(3);

    // Terminal 1008 close from server stops retrying cleanly
    const rejectedSockets: MockWebSocket[] = [];
    const rejectedClient = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-2',
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        rejectedSockets.push(s);
        return s;
      },
    });
    rejectedClient.connect();
    rejectedSockets[0]!.simulateDrop(1008, 'room_full');
    expect(rejectedClient.getState().connectionStatus).toBe('disconnected');
    expect(rejectedClient.getState().terminalError?.code).toBe('room_full');
    vi.advanceTimersByTime(10_000);
    expect(rejectedSockets).toHaveLength(1);
    rejectedClient.dispose();
  });

  it('keeps finished players reconnecting past 60s screen sleep and resyncs on visibility wake', () => {
    const sockets: MockWebSocket[] = [];
    let nowMs = 1_000;
    let hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);

    const client = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-1',
      now: () => nowMs,
      graceMs: 60_000,
      baseBackoffMs: 500,
      maxBackoffMs: 4000,
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({
        state: 'playing',
        matchNumber: 1,
        players: [
          {
            profileId: 'rp-1',
            nickname: 'Cozy Fox',
            avatarId: 'fox',
            accentColor: 'terracotta',
            isChild: false,
            isHost: true,
            connected: true,
            ready: true,
            progress: 100,
            status: 'finished',
            rank: 1,
            elapsedMs: 45_000,
          },
          {
            profileId: 'rp-2',
            nickname: 'Sunny Otter',
            avatarId: 'otter',
            accentColor: 'sage',
            isChild: false,
            isHost: false,
            connected: true,
            ready: true,
            progress: 60,
            status: 'active',
          },
        ],
      }),
    });

    // Screen times out / sleeps and socket drops while hidden.
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    sockets[0]!.simulateDrop(1006);

    // 120 seconds pass (> 60s grace window). Finished player stays reconnecting, not timed out.
    nowMs += 120_000;
    vi.advanceTimersByTime(120_000);
    expect(client.getState().connectionStatus).toBe('reconnecting');
    expect(client.getState().terminalError).toBeNull();

    // Screen wakes back up -> immediately opens fresh socket and receives final standings.
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sockets).toHaveLength(2);
    sockets[1]!.simulateOpen();
    expect(client.getState().connectionStatus).toBe('connected');

    sockets[1]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({
        state: 'finished',
        matchNumber: 1,
        players: [
          {
            profileId: 'rp-1',
            nickname: 'Cozy Fox',
            avatarId: 'fox',
            accentColor: 'terracotta',
            isChild: false,
            isHost: true,
            connected: true,
            ready: true,
            progress: 100,
            status: 'finished',
            rank: 1,
            elapsedMs: 45_000,
          },
          {
            profileId: 'rp-2',
            nickname: 'Sunny Otter',
            avatarId: 'otter',
            accentColor: 'sage',
            isChild: false,
            isHost: false,
            connected: true,
            ready: true,
            progress: 100,
            status: 'finished',
            rank: 2,
            elapsedMs: 92_000,
          },
        ],
      }),
    });

    expect(client.getState().room?.state).toBe('finished');
    expect(client.getState().room?.players[1]?.status).toBe('finished');
    expect(client.getState().room?.players[1]?.rank).toBe(2);
    client.dispose();
  });

  it('proactively refreshes half-open connected sockets when returning from hidden tab', () => {
    const sockets: MockWebSocket[] = [];
    let hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);

    const client = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-1',
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({ state: 'playing', matchNumber: 1 }),
    });
    expect(client.getState().connectionStatus).toBe('connected');

    // Tab hides then returns while socket still reports open (half-open mobile TCP socket).
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sockets).toHaveLength(2);
    expect(sockets[0]!.readyState).toBe(3);
    expect(client.getState().connectionStatus).toBe('reconnecting');

    sockets[1]!.simulateOpen();
    expect(client.getState().connectionStatus).toBe('connected');
    sockets[1]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({ state: 'finished', matchNumber: 1 }),
    });
    expect(client.getState().room?.state).toBe('finished');
    client.dispose();
  });

  it('still enforces the 60s reconnect timeout for unfinished active players', () => {
    const sockets: MockWebSocket[] = [];
    let nowMs = 1_000;
    const client = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-1',
      now: () => nowMs,
      graceMs: 60_000,
      baseBackoffMs: 500,
      maxBackoffMs: 4000,
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({ state: 'playing', matchNumber: 1 }),
    });

    sockets[0]!.simulateDrop(1006);
    nowMs += 61_000;
    sockets[0]!.simulateDrop(1006); // ignored because detached; let timer fire
    vi.advanceTimersByTime(500);
    // The timer opens socket[1], which fails after > 60s elapsed
    sockets[1]!.simulateDrop(1006);

    expect(client.getState().connectionStatus).toBe('disconnected');
    expect(client.getState().terminalError?.code).toBe('reconnect_timeout');
    client.dispose();
  });

  it('supports Nonograms progress > 81 and flushes pendingNonogramsGrid on reconnect', () => {
    const sockets: MockWebSocket[] = [];
    const client = new RoomClient({
      code: 'K7M4P2',
      profileId: 'rp-1',
      progressThrottleMs: 350,
      createSocket: (url) => {
        const s = new MockWebSocket(url);
        sockets.push(s);
        return s;
      },
    });

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage({
      type: 'room_state',
      room: makeRoom({
        gameId: 'nonograms',
        state: 'playing',
        difficulty: 'hard',
        matchNumber: 1,
        nonogramsPuzzle: {
          puzzleId: 'ng-h2h-15',
          difficulty: 'hard',
          size: 15,
          rowClues: [],
          colClues: [],
          totalFilled: 120,
        },
      }),
    });

    client.sendProgress(95);
    expect(JSON.parse(sockets[0]!.sent.at(-1)!)).toEqual({ type: 'progress', filledCount: 95 });

    // 120 matches totalFilled -> flushes immediately even inside throttle window.
    client.sendProgress(120);
    expect(JSON.parse(sockets[0]!.sent.at(-1)!)).toEqual({ type: 'progress', filledCount: 120 });

    const grid = [true, false, true, true];
    sockets[0]!.simulateDrop(1006);
    client.submitNonogramsGrid(grid);

    vi.advanceTimersByTime(500);
    sockets[1]!.simulateOpen();
    expect(JSON.parse(sockets[1]!.sent[0]!)).toEqual({ type: 'submit_solution', grid });
    client.dispose();
  });
});
