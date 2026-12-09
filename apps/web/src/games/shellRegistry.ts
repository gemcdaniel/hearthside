import {
  createGameRegistry,
  type GameLibraryExtrasProps,
  type GamePlayerSummary,
  type GamePluginDescriptor,
  type PuzzleRecordLogEntry,
  type SaveSlotSummary,
  type SaveSummaryMetadata,
  type ShellServices,
} from '@hearthside/game-core';
import {
  SUDOKU_STATS_SCHEMA_VERSION,
  SudokuGame,
  SudokuLibraryExtras,
  formatSudokuSlotLabel,
  normalizeSudokuStats,
  parseSudokuLaunchMode,
  recomputeSudokuStatsFromRecords,
  sudokuPlugin,
  summarizeSudokuPlayerProgress,
} from '@hearthside/game-sudoku';
import type { ComponentType } from 'react';

export interface GameMountProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

export interface ShellGameEntry extends GamePluginDescriptor {
  readonly Component: ComponentType<GameMountProps>;
  readonly LibraryExtras?: ComponentType<GameLibraryExtrasProps>;
  readonly resolveSlot?: (modeId?: string) => string;
  readonly formatSlotLabel?: (slot: string) => string;
  readonly extractSaveSummary?: (payload: unknown) => SaveSummaryMetadata | null;
  readonly summarizePlayerProgress?: (
    rawStats: unknown,
    savedSlots: Readonly<Record<string, SaveSlotSummary>>,
    todayDate: string,
  ) => GamePlayerSummary;
  readonly recomputeStats?: (
    records: readonly PuzzleRecordLogEntry[],
    legacyBaseline?: unknown,
  ) => { readonly schemaVersion: number; readonly stats: unknown };
}

export const shellGameRegistry = createGameRegistry<ShellGameEntry>();
shellGameRegistry.register({
  metadata: sudokuPlugin.metadata,
  schemaVersion: sudokuPlugin.schemaVersion,
  Component: SudokuGame,
  LibraryExtras: SudokuLibraryExtras,
  resolveSlot: (modeId) => parseSudokuLaunchMode(modeId).slot,
  formatSlotLabel: formatSudokuSlotLabel,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = sudokuPlugin.deserializeState(payload);
      return sudokuPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeSudokuPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: SUDOKU_STATS_SCHEMA_VERSION,
    stats: recomputeSudokuStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeSudokuStats(legacyBaseline) : undefined,
    ),
  }),
});
