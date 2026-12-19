import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { computeAdjacentCounts, countClearingsRevealedSafe } from './reducer';
import type { ClearingsState } from './types';

export const CLEARINGS_STATE_SCHEMA_VERSION = 1;

interface SerializedClearingsEnvelope {
  readonly schemaVersion: number;
  readonly state: ClearingsState;
}

function isBoolArray(value: unknown, expectedLen: number): value is boolean[] {
  return (
    Array.isArray(value) &&
    value.length === expectedLen &&
    value.every((entry) => typeof entry === 'boolean')
  );
}

export function serializeClearingsState(state: ClearingsState): string {
  const envelope: SerializedClearingsEnvelope = {
    schemaVersion: CLEARINGS_STATE_SCHEMA_VERSION,
    state,
  };
  return JSON.stringify(envelope);
}

export function tryDeserializeClearingsState(raw: string): ClearingsState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SerializedClearingsEnvelope>;
    if (
      !parsed ||
      parsed.schemaVersion !== CLEARINGS_STATE_SCHEMA_VERSION ||
      !parsed.state ||
      typeof parsed.state !== 'object'
    ) {
      return null;
    }
    const candidate = parsed.state as Partial<ClearingsState>;
    if (
      typeof candidate.puzzleId !== 'string' ||
      (candidate.difficulty !== 'easy' &&
        candidate.difficulty !== 'medium' &&
        candidate.difficulty !== 'hard') ||
      typeof candidate.rows !== 'number' ||
      typeof candidate.cols !== 'number' ||
      typeof candidate.mineCount !== 'number' ||
      typeof candidate.startRow !== 'number' ||
      typeof candidate.startCol !== 'number' ||
      typeof candidate.totalSafe !== 'number' ||
      typeof candidate.seed !== 'number' ||
      typeof candidate.engineVersion !== 'string' ||
      typeof candidate.elapsedMs !== 'number' ||
      (candidate.status !== 'playing' &&
        candidate.status !== 'won' &&
        candidate.status !== 'lost')
    ) {
      return null;
    }
    const total = candidate.rows * candidate.cols;
    if (total <= 0 || !isBoolArray(candidate.revealed, total)) {
      return null;
    }
    if (!isBoolArray(candidate.flagged, total)) {
      return null;
    }
    const mines = isBoolArray(candidate.mines, total) ? candidate.mines : undefined;
    const adjacentCounts =
      Array.isArray(candidate.adjacentCounts) &&
      candidate.adjacentCounts.length === total &&
      candidate.adjacentCounts.every((n) => typeof n === 'number')
        ? candidate.adjacentCounts
        : computeAdjacentCounts(candidate.rows, candidate.cols, mines);

    const toolMode = candidate.toolMode === 'flag' ? 'flag' : 'dig';
    const hasStarted = Boolean(candidate.hasStarted);
    const hitMineIndex =
      typeof candidate.hitMineIndex === 'number' && candidate.hitMineIndex >= 0
        ? candidate.hitMineIndex
        : null;

    return {
      puzzleId: candidate.puzzleId,
      difficulty: candidate.difficulty,
      rows: candidate.rows,
      cols: candidate.cols,
      mineCount: candidate.mineCount,
      startRow: candidate.startRow,
      startCol: candidate.startCol,
      totalSafe: candidate.totalSafe,
      isDaily: Boolean(candidate.isDaily),
      ...(typeof candidate.dailyDate === 'string' && candidate.dailyDate
        ? { dailyDate: candidate.dailyDate }
        : {}),
      seed: candidate.seed,
      engineVersion: candidate.engineVersion,
      ...(mines ? { mines } : {}),
      revealed: candidate.revealed,
      flagged: candidate.flagged,
      adjacentCounts,
      toolMode,
      hasStarted,
      hitMineIndex,
      elapsedMs: Math.max(0, candidate.elapsedMs),
      status: candidate.status,
      feedback: typeof candidate.feedback === 'string' ? candidate.feedback : null,
    };
  } catch {
    return null;
  }
}

export function extractClearingsSaveSummary(state: ClearingsState): SaveSummaryMetadata {
  return {
    puzzleId: state.puzzleId,
    completed: state.status === 'won',
    elapsedMs: Math.round(state.elapsedMs),
    filledCells: countClearingsRevealedSafe(state),
  };
}
