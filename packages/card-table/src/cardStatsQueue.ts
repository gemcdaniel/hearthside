import type { ShellServices } from '@hearthside/game-core';

export type CardGameStatsId =
  | 'crazyeights'
  | 'gofish'
  | 'hearts'
  | 'euchre'
  | 'spades'
  | 'ginrummy'
  | 'cribbage'
  | 'rummy500'
  | 'solitaire'
  | 'freecell'
  | 'connectfour'
  | 'checkers'
  | 'reversi'
  | 'mancala'
  | 'backgammon'
  | 'chess'
  | 'wondertrail'
  | 'dominoes'
  | 'yacht'
  | 'farkle';

export interface PendingCardStatRecord {
  readonly matchId: string;
  readonly gameId: CardGameStatsId;
  readonly won: boolean;
  readonly tied?: boolean;
  readonly highlights?: Readonly<Record<string, number>>;
}

function queueKey(profileId: string): string {
  return `hearthside:cardstats-queue:${profileId}`;
}

function readQueue(profileId: string): PendingCardStatRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(queueKey(profileId));
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PendingCardStatRecord[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(profileId: string, items: readonly PendingCardStatRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(queueKey(profileId));
    } else {
      window.localStorage.setItem(queueKey(profileId), JSON.stringify(items));
    }
  } catch {
    // Ignore quota errors cleanly.
  }
}

async function postStatRecord(item: PendingCardStatRecord): Promise<boolean> {
  if (typeof fetch === 'undefined') {
    return false;
  }
  try {
    const res = await fetch('/api/v1/card-stats/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(item),
    });
    if (res.ok || res.status === 400) {
      // Remove on success or permanent client error so queue never wedges.
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function clearPendingCardStats(profileId: string): void {
  if (typeof window === 'undefined' || !window.localStorage || !profileId) {
    return;
  }
  try {
    window.localStorage.removeItem(queueKey(profileId));
  } catch {
    // Ignore storage cleanup errors.
  }
}

const inFlightFlushes = new Map<string, Promise<void>>();

export async function flushPendingCardStats(profileId: string): Promise<void> {
  const existing = inFlightFlushes.get(profileId);
  if (existing) {
    return existing;
  }
  const run = (async () => {
    const queue = readQueue(profileId);
    if (queue.length === 0) {
      return;
    }
    const doneIds = new Set<string>();
    for (const item of queue) {
      const done = await postStatRecord(item);
      if (done) {
        doneIds.add(item.matchId);
      }
    }
    if (doneIds.size > 0) {
      const liveQueue = readQueue(profileId);
      writeQueue(
        profileId,
        liveQueue.filter((item) => !doneIds.has(item.matchId)),
      );
    }
  })().finally(() => {
    inFlightFlushes.delete(profileId);
  });
  inFlightFlushes.set(profileId, run);
  return run;
}

export function recordSoloCardMatch(services: ShellServices, record: PendingCardStatRecord): void {
  if (services.activeProfile.isGuest) {
    return;
  }
  const profileId = services.activeProfile.id;
  const current = readQueue(profileId);
  if (!current.some((r) => r.matchId === record.matchId)) {
    writeQueue(profileId, [...current, record]);
  }
  void flushPendingCardStats(profileId);
}
