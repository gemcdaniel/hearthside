import type { ShellServices } from '@hearthside/game-core';

export interface PendingSolitaireRecord {
  readonly matchId: string;
  readonly dailyDate?: string;
  readonly drawCount: 1 | 3;
  readonly scoringMode: 'standard' | 'vegas';
  readonly won: boolean;
  readonly score: number;
  readonly moves: number;
  readonly elapsedMs: number;
  readonly autoComplete?: boolean;
}

function queueKey(profileId: string): string {
  return `hearthside:solitaire-queue:${profileId}`;
}

function readQueue(profileId: string): PendingSolitaireRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(queueKey(profileId));
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PendingSolitaireRecord[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(profileId: string, items: readonly PendingSolitaireRecord[]): void {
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

async function postSolitaireRecord(item: PendingSolitaireRecord): Promise<boolean> {
  if (typeof fetch === 'undefined') {
    return false;
  }
  try {
    const res = await fetch('/api/v1/solitaire/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(item),
    });
    return res.ok || res.status === 400;
  } catch {
    return false;
  }
}

export function clearPendingSolitaireRuns(profileId: string): void {
  if (typeof window === 'undefined' || !window.localStorage || !profileId) {
    return;
  }
  try {
    window.localStorage.removeItem(queueKey(profileId));
  } catch {
    // Ignore cleanup errors.
  }
}

const inFlightSolitaireFlushes = new Map<string, Promise<void>>();

export async function flushPendingSolitaireRuns(profileId: string): Promise<void> {
  const existing = inFlightSolitaireFlushes.get(profileId);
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
      const done = await postSolitaireRecord(item);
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
    inFlightSolitaireFlushes.delete(profileId);
  });
  inFlightSolitaireFlushes.set(profileId, run);
  return run;
}

export function recordSoloSolitaireRun(
  services: ShellServices,
  record: PendingSolitaireRecord,
): void {
  if (services.activeProfile.isGuest) {
    return;
  }
  const profileId = services.activeProfile.id;
  const current = readQueue(profileId);
  if (!current.some((r) => r.matchId === record.matchId)) {
    writeQueue(profileId, [...current, record]);
  }
  void flushPendingSolitaireRuns(profileId);
}
