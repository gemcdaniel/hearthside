import type { SaveSummaryMetadata } from '@hearthside/game-core';
import { countCrownsPlaced, findCrownsConflicts } from './reducer';
import type { CrownsCell, CrownsState } from './types';

export const CROWNS_STATE_SCHEMA_VERSION = 1;

interface SerializedCrownsEnvelope {
  readonly schemaVersion: number;
  readonly state: CrownsState;
}

export function serializeCrownsState(state: CrownsState): string {
  const envelope: SerializedCrownsEnvelope = {
    schemaVersion: CROWNS_STATE_SCHEMA_VERSION,
    state,
  };
  return JSON.stringify(envelope);
}

export function tryDeserializeCrownsState(raw: string): CrownsState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SerializedCrownsEnvelope>;
    if (
      !parsed ||
      parsed.schemaVersion !== CROWNS_STATE_SCHEMA_VERSION ||
      !parsed.state ||
      typeof parsed.state !== 'object'
    ) {
      return null;
    }
    const candidate = parsed.state as Partial<CrownsState>;
    if (
      typeof candidate.puzzleId !== 'string' ||
      (candidate.difficulty !== 'easy' &&
        candidate.difficulty !== 'medium' &&
        candidate.difficulty !== 'hard') ||
      typeof candidate.size !== 'number' ||
      candidate.size <= 0 ||
      typeof candidate.seed !== 'number' ||
      typeof candidate.engineVersion !== 'string' ||
      typeof candidate.elapsedMs !== 'number' ||
      (candidate.status !== 'playing' && candidate.status !== 'won')
    ) {
      return null;
    }
    const total = candidate.size * candidate.size;
    if (
      !Array.isArray(candidate.regions) ||
      candidate.regions.length !== total ||
      !candidate.regions.every((n) => typeof n === 'number')
    ) {
      return null;
    }
    if (
      !Array.isArray(candidate.cells) ||
      candidate.cells.length !== total ||
      !candidate.cells.every((c) => c === 'empty' || c === 'crossed' || c === 'crown')
    ) {
      return null;
    }
    const autoCrossedBy =
      Array.isArray(candidate.autoCrossedBy) && candidate.autoCrossedBy.length === total
        ? candidate.autoCrossedBy.map((entry) =>
            Array.isArray(entry) ? entry.filter((n): n is number => typeof n === 'number') : [],
          )
        : Array.from({ length: total }, () => []);
    const cells = candidate.cells as CrownsCell[];
    const regions = candidate.regions as number[];
    const conflicts = findCrownsConflicts(candidate.size, regions, cells);

    return {
      puzzleId: candidate.puzzleId,
      difficulty: candidate.difficulty,
      size: candidate.size,
      isDaily: Boolean(candidate.isDaily),
      ...(typeof candidate.dailyDate === 'string' && candidate.dailyDate
        ? { dailyDate: candidate.dailyDate }
        : {}),
      seed: candidate.seed,
      engineVersion: candidate.engineVersion,
      regions,
      cells,
      autoCrossedBy,
      conflicts,
      undoStack: [],
      elapsedMs: Math.max(0, candidate.elapsedMs),
      status: candidate.status,
      feedback: typeof candidate.feedback === 'string' ? candidate.feedback : null,
    };
  } catch {
    return null;
  }
}

export function extractCrownsSaveSummary(state: CrownsState): SaveSummaryMetadata {
  return {
    puzzleId: state.puzzleId,
    completed: state.status === 'won',
    elapsedMs: Math.round(state.elapsedMs),
    filledCells: countCrownsPlaced(state.cells),
  };
}
