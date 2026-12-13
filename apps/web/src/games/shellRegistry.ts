import {
  createGameRegistry,
  type GameGameplaySettingsProps,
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
  SudokuGameplaySettings,
  SudokuLibraryExtras,
  formatSudokuSlotLabel,
  normalizeSudokuStats,
  parseSudokuLaunchMode,
  recomputeSudokuStatsFromRecords,
  sudokuPlugin,
  summarizeSudokuPlayerProgress,
} from '@hearthside/game-sudoku';
import {
  WORDTILES_STATS_SCHEMA_VERSION,
  WordtilesGame,
  WordtilesGameplaySettings,
  formatWordtilesSlotLabel,
  normalizeWordtilesStats,
  parseWordtilesLaunchMode,
  recomputeWordtilesStatsFromRecords,
  summarizeWordtilesPlayerProgress,
  wordtilesPlugin,
} from '@hearthside/game-wordtiles';
import type { ComponentType } from 'react';

export interface GameMountProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

export interface ShellGameEntry extends GamePluginDescriptor {
  readonly Component: ComponentType<GameMountProps>;
  readonly GameplaySettings?: ComponentType<GameGameplaySettingsProps>;
  readonly LibraryExtras?: ComponentType<GameLibraryExtrasProps>;
  readonly resolveSlot?: (modeId?: string) => string;
  readonly formatSlotLabel?: (slot: string) => string;
  readonly formatProgressLabel?: (filledCount: number, completed: boolean) => string;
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
  GameplaySettings: SudokuGameplaySettings,
  LibraryExtras: SudokuLibraryExtras,
  resolveSlot: (modeId) => parseSudokuLaunchMode(modeId).slot,
  formatSlotLabel: formatSudokuSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} / 81 cells${completed ? ' (Solved)' : ''}`,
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

shellGameRegistry.register({
  metadata: wordtilesPlugin.metadata,
  schemaVersion: wordtilesPlugin.schemaVersion,
  Component: WordtilesGame,
  GameplaySettings: WordtilesGameplaySettings,
  resolveSlot: (modeId) => parseWordtilesLaunchMode(modeId).slot,
  formatSlotLabel: formatWordtilesSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} / 6 guesses${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = wordtilesPlugin.deserializeState(payload);
      return wordtilesPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeWordtilesPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: WORDTILES_STATS_SCHEMA_VERSION,
    stats: recomputeWordtilesStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeWordtilesStats(legacyBaseline) : undefined,
    ),
  }),
});
