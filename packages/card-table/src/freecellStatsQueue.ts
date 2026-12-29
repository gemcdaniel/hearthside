import type { ShellServices } from '@hearthside/game-core';

export interface PendingFreeCellRecord {
  readonly matchId: string;
  readonly dailyDate?: string;
  readonly dealSeed?: string;
  readonly won: boolean;
  readonly moves: number;
  readonly elapsedMs: number;
  readonly autoCompleted?: boolean;
}

function queueKey(profileId: string): string {
  return `hearthside:freecell-queue:${profileId}`;
}

function readQueue(profileId: string): PendingFreeCellRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(queueKey(profileId));
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PendingFreeCellRecord[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(profileId: string, items: readonly PendingFreeCellRecord[]): void {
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

async function postFreeCellRecord(item: PendingFreeCellRecord): Promise<boolean> {
  if (typeof fetch === 'undefined') {
    return false;
  }
  try {
    const res = await fetch('/api/v1/freecell/record', {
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

export function clearPendingFreeCellRuns(profileId: string): void {
  if (typeof window === 'undefined' || !window.localStorage || !profileId) {
    return;
  }
  try {
    window.localStorage.removeItem(queueKey(profileId));
  } catch {
    // Ignore cleanup errors.
  }
}

const inFlightFreeCellFlushes = new Map<string, Promise<void>>();

export async function flushPendingFreeCellRuns(profileId: string): Promise<void> {
  const existing = inFlightFreeCellFlushes.get(profileId);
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
      const done = await postFreeCellRecord(item);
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
    inFlightFreeCellFlushes.delete(profileId);
  });
  inFlightFreeCellFlushes.set(profileId, run);
  return run;
}

export function recordSoloFreeCellRun(
  services: ShellServices,
  record: PendingFreeCellRecord,
): void {
  if (services.activeProfile.isGuest) {
    return;
  }
  const profileId = services.activeProfile.id;
  const current = readQueue(profileId);
  if (!current.some((r) => r.matchId === record.matchId)) {
    writeQueue(profileId, [...current, record]);
  }
  void flushPendingFreeCellRuns(profileId);
}
