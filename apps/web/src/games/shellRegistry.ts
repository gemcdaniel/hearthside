import {
  createGameRegistry,
  type GameCardExtrasProps,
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
import {
  WORDSEARCH_STATS_SCHEMA_VERSION,
  WordsearchCardExtras,
  WordsearchGame,
  formatWordsearchSlotLabel,
  normalizeWordsearchStats,
  parseWordsearchLaunchMode,
  recomputeWordsearchStatsFromRecords,
  summarizeWordsearchPlayerProgress,
  wordsearchPlugin,
} from '@hearthside/game-wordsearch';
import {
  LETTERGRID_STATS_SCHEMA_VERSION,
  LettergridGame,
  formatLettergridSlotLabel,
  lettergridPlugin,
  normalizeLettergridStats,
  parseLettergridLaunchMode,
  recomputeLettergridStatsFromRecords,
  summarizeLettergridPlayerProgress,
} from '@hearthside/game-lettergrid';
import {
  NONOGRAMS_STATS_SCHEMA_VERSION,
  NonogramsGame,
  NonogramsGameplaySettings,
  formatNonogramsSlotLabel,
  nonogramsPlugin,
  normalizeNonogramsStats,
  parseNonogramsLaunchMode,
  recomputeNonogramsStatsFromRecords,
  summarizeNonogramsPlayerProgress,
} from '@hearthside/game-nonograms';
import {
  CLEARINGS_STATS_SCHEMA_VERSION,
  ClearingsGame,
  clearingsPlugin,
  formatClearingsSlotLabel,
  normalizeClearingsStats,
  parseClearingsLaunchMode,
  recomputeClearingsStatsFromRecords,
  summarizeClearingsPlayerProgress,
} from '@hearthside/game-clearings';
import {
  CROWNS_STATS_SCHEMA_VERSION,
  CrownsGame,
  CrownsGameplaySettings,
  crownsPlugin,
  formatCrownsSlotLabel,
  normalizeCrownsStats,
  parseCrownsLaunchMode,
  recomputeCrownsStatsFromRecords,
  summarizeCrownsPlayerProgress,
} from '@hearthside/game-crowns';
import {
  CRAZYEIGHTS_STATS_SCHEMA_VERSION,
  CrazyEightsGame,
  crazyEightsPlugin,
  formatCrazyEightsSlotLabel,
  normalizeCrazyEightsStats,
  parseCrazyEightsLaunchMode,
  recomputeCrazyEightsStatsFromRecords,
} from '@hearthside/game-crazyeights';
import {
  EUCHRE_STATS_SCHEMA_VERSION,
  EuchreGame,
  euchrePlugin,
  formatEuchreSlotLabel,
  normalizeEuchreStats,
  parseEuchreLaunchMode,
  recomputeEuchreStatsFromRecords,
} from '@hearthside/game-euchre';
import {
  CRIBBAGE_STATS_SCHEMA_VERSION,
  CribbageGame,
  cribbagePlugin,
  formatCribbageSlotLabel,
  normalizeCribbageStats,
  parseCribbageLaunchMode,
  recomputeCribbageStatsFromRecords,
} from '@hearthside/game-cribbage';
import {
  GINRUMMY_STATS_SCHEMA_VERSION,
  GinRummyGame,
  formatGinRummySlotLabel,
  ginRummyPlugin,
  normalizeGinRummyStats,
  parseGinRummyLaunchMode,
  recomputeGinRummyStatsFromRecords,
} from '@hearthside/game-ginrummy';
import {
  RUMMY500_STATS_SCHEMA_VERSION,
  Rummy500Game,
  formatRummy500SlotLabel,
  normalizeRummy500Stats,
  parseRummy500LaunchMode,
  recomputeRummy500StatsFromRecords,
  rummy500Plugin,
} from '@hearthside/game-rummy500';
import {
  GOFISH_STATS_SCHEMA_VERSION,
  GoFishGame,
  formatGoFishSlotLabel,
  goFishPlugin,
  normalizeGoFishStats,
  parseGoFishLaunchMode,
  recomputeGoFishStatsFromRecords,
} from '@hearthside/game-gofish';
import {
  HEARTS_STATS_SCHEMA_VERSION,
  HeartsGame,
  formatHeartsSlotLabel,
  heartsPlugin,
  normalizeHeartsStats,
  parseHeartsLaunchMode,
  recomputeHeartsStatsFromRecords,
} from '@hearthside/game-hearts';
import {
  SPADES_STATS_SCHEMA_VERSION,
  SpadesGame,
  formatSpadesSlotLabel,
  normalizeSpadesStats,
  parseSpadesLaunchMode,
  recomputeSpadesStatsFromRecords,
  spadesPlugin,
} from '@hearthside/game-spades';
import {
  CHECKERS_STATS_SCHEMA_VERSION,
  CheckersGame,
  checkersPlugin,
  formatCheckersSlotLabel,
  normalizeCheckersStats,
  parseCheckersLaunchMode,
  recomputeCheckersStatsFromRecords,
} from '@hearthside/game-checkers';
import {
  CONNECTFOUR_STATS_SCHEMA_VERSION,
  ConnectFourGame,
  connectFourPlugin,
  formatConnectFourSlotLabel,
  normalizeConnectFourStats,
  parseConnectFourLaunchMode,
  recomputeConnectFourStatsFromRecords,
} from '@hearthside/game-connectfour';
import {
  REVERSI_STATS_SCHEMA_VERSION,
  ReversiGame,
  formatReversiSlotLabel,
  normalizeReversiStats,
  parseReversiLaunchMode,
  recomputeReversiStatsFromRecords,
  reversiPlugin,
} from '@hearthside/game-reversi';
import {
  MANCALA_STATS_SCHEMA_VERSION,
  MancalaGame,
  formatMancalaSlotLabel,
  mancalaPlugin,
  normalizeMancalaStats,
  parseMancalaLaunchMode,
  recomputeMancalaStatsFromRecords,
} from '@hearthside/game-mancala';
import {
  BACKGAMMON_STATS_SCHEMA_VERSION,
  BackgammonGame,
  backgammonPlugin,
  formatBackgammonSlotLabel,
  normalizeBackgammonStats,
  parseBackgammonLaunchMode,
  recomputeBackgammonStatsFromRecords,
} from '@hearthside/game-backgammon';
import {
  CHESS_STATS_SCHEMA_VERSION,
  ChessGame,
  chessPlugin,
  formatChessSlotLabel,
  normalizeChessStats,
  parseChessLaunchMode,
  recomputeChessStatsFromRecords,
} from '@hearthside/game-chess';
import {
  SOLITAIRE_STATS_SCHEMA_VERSION,
  SolitaireGame,
  formatSolitaireSlotLabel,
  normalizeSolitaireStats,
  parseSolitaireLaunchMode,
  recomputeSolitaireStatsFromRecords,
  solitairePlugin,
  summarizeSolitairePlayerProgress,
} from '@hearthside/game-solitaire';
import {
  WONDERTRAIL_STATS_SCHEMA_VERSION,
  WonderTrailGame,
  formatWonderTrailSlotLabel,
  normalizeWonderTrailStats,
  parseWonderTrailLaunchMode,
  recomputeWonderTrailStatsFromRecords,
  wonderTrailPlugin,
} from '@hearthside/game-wondertrail';
import {
  YACHT_STATS_SCHEMA_VERSION,
  YachtGame,
  formatYachtSlotLabel,
  normalizeYachtStats,
  parseYachtLaunchMode,
  recomputeYachtStatsFromRecords,
  yachtPlugin,
} from '@hearthside/game-yacht';
import {
  FARKLE_STATS_SCHEMA_VERSION,
  FarkleGame,
  farklePlugin,
  formatFarkleSlotLabel,
  normalizeFarkleStats,
  parseFarkleLaunchMode,
  recomputeFarkleStatsFromRecords,
} from '@hearthside/game-farkle';
import {
  DOMINOES_STATS_SCHEMA_VERSION,
  DominoesGame,
  dominoesPlugin,
  formatDominoesSlotLabel,
  normalizeDominoesStats,
  parseDominoesLaunchMode,
  recomputeDominoesStatsFromRecords,
} from '@hearthside/game-dominoes';
import {
  FREECELL_STATS_SCHEMA_VERSION,
  FreeCellGame,
  formatFreeCellSlotLabel,
  freecellPlugin,
  normalizeFreeCellStats,
  parseFreeCellLaunchMode,
  recomputeFreeCellStatsFromRecords,
  summarizeFreeCellPlayerProgress,
} from '@hearthside/game-freecell';
import type { ComponentType } from 'react';

export interface GameMountProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

export interface ShellGameEntry extends GamePluginDescriptor {
  readonly Component: ComponentType<GameMountProps>;
  readonly GameplaySettings?: ComponentType<GameGameplaySettingsProps>;
  readonly LibraryExtras?: ComponentType<GameLibraryExtrasProps>;
  readonly CardExtras?: ComponentType<GameCardExtrasProps>;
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

function summarizeTableGameProgress(
  rawStats: unknown,
  _savedSlots: Readonly<Record<string, SaveSlotSummary>>,
  todayDate: string,
): GamePlayerSummary {
  const rec =
    typeof rawStats === 'object' && rawStats !== null ? (rawStats as Record<string, unknown>) : {};
  const gamesStarted =
    typeof rec['gamesPlayed'] === 'number'
      ? rec['gamesPlayed']
      : typeof rec['gamesStarted'] === 'number'
        ? rec['gamesStarted']
        : 0;
  const gamesWon = typeof rec['gamesWon'] === 'number' ? rec['gamesWon'] : 0;
  return {
    gamesStarted,
    gamesWon,
    winRatePercent: gamesStarted > 0 ? Math.round((gamesWon / gamesStarted) * 100) : 0,
    currentDailyStreak: 0,
    bestDailyStreak: 0,
    bestTimes: [],
    dailyDate: todayDate,
    dailyTiers: [],
  };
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
    `${filledCount} guesses${completed ? ' (Finished)' : ''}`,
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

shellGameRegistry.register({
  metadata: wordsearchPlugin.metadata,
  schemaVersion: wordsearchPlugin.schemaVersion,
  Component: WordsearchGame,
  CardExtras: WordsearchCardExtras,
  resolveSlot: (modeId) => parseWordsearchLaunchMode(modeId).slot,
  formatSlotLabel: formatWordsearchSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} words${completed ? ' (Solved)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = wordsearchPlugin.deserializeState(payload);
      return wordsearchPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeWordsearchPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: WORDSEARCH_STATS_SCHEMA_VERSION,
    stats: recomputeWordsearchStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeWordsearchStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: lettergridPlugin.metadata,
  schemaVersion: lettergridPlugin.schemaVersion,
  Component: LettergridGame,
  resolveSlot: (modeId) => parseLettergridLaunchMode(modeId).slot,
  formatSlotLabel: formatLettergridSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} words${completed ? ' (Done)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = lettergridPlugin.deserializeState(payload);
      return lettergridPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeLettergridPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: LETTERGRID_STATS_SCHEMA_VERSION,
    stats: recomputeLettergridStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeLettergridStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: nonogramsPlugin.metadata,
  schemaVersion: nonogramsPlugin.schemaVersion,
  Component: NonogramsGame,
  GameplaySettings: NonogramsGameplaySettings,
  resolveSlot: (modeId) => parseNonogramsLaunchMode(modeId).slot,
  formatSlotLabel: formatNonogramsSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} filled${completed ? ' (Solved)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = nonogramsPlugin.deserializeState(payload);
      return nonogramsPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeNonogramsPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: NONOGRAMS_STATS_SCHEMA_VERSION,
    stats: recomputeNonogramsStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeNonogramsStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: clearingsPlugin.metadata,
  schemaVersion: clearingsPlugin.schemaVersion,
  Component: ClearingsGame,
  resolveSlot: (modeId) => parseClearingsLaunchMode(modeId).slot,
  formatSlotLabel: formatClearingsSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} safe${completed ? ' (Cleared)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = clearingsPlugin.deserializeState(payload);
      return clearingsPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeClearingsPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CLEARINGS_STATS_SCHEMA_VERSION,
    stats: recomputeClearingsStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeClearingsStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: crownsPlugin.metadata,
  schemaVersion: crownsPlugin.schemaVersion,
  Component: CrownsGame,
  GameplaySettings: CrownsGameplaySettings,
  resolveSlot: (modeId) => parseCrownsLaunchMode(modeId).slot,
  formatSlotLabel: formatCrownsSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} crowns${completed ? ' (Solved)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = crownsPlugin.deserializeState(payload);
      return crownsPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeCrownsPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CROWNS_STATS_SCHEMA_VERSION,
    stats: recomputeCrownsStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeCrownsStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: crazyEightsPlugin.metadata,
  schemaVersion: crazyEightsPlugin.schemaVersion,
  Component: CrazyEightsGame,
  resolveSlot: (modeId) => parseCrazyEightsLaunchMode(modeId).slot,
  formatSlotLabel: formatCrazyEightsSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = crazyEightsPlugin.deserializeState(payload);
      return crazyEightsPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CRAZYEIGHTS_STATS_SCHEMA_VERSION,
    stats: recomputeCrazyEightsStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeCrazyEightsStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: goFishPlugin.metadata,
  schemaVersion: goFishPlugin.schemaVersion,
  Component: GoFishGame,
  resolveSlot: (modeId) => parseGoFishLaunchMode(modeId).slot,
  formatSlotLabel: formatGoFishSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = goFishPlugin.deserializeState(payload);
      return goFishPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: GOFISH_STATS_SCHEMA_VERSION,
    stats: recomputeGoFishStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeGoFishStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: heartsPlugin.metadata,
  schemaVersion: heartsPlugin.schemaVersion,
  Component: HeartsGame,
  resolveSlot: (modeId) => parseHeartsLaunchMode(modeId).slot,
  formatSlotLabel: formatHeartsSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = heartsPlugin.deserializeState(payload);
      return heartsPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: HEARTS_STATS_SCHEMA_VERSION,
    stats: recomputeHeartsStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeHeartsStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: euchrePlugin.metadata,
  schemaVersion: euchrePlugin.schemaVersion,
  Component: EuchreGame,
  resolveSlot: (modeId) => parseEuchreLaunchMode(modeId).slot,
  formatSlotLabel: formatEuchreSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = euchrePlugin.deserializeState(payload);
      return euchrePlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: EUCHRE_STATS_SCHEMA_VERSION,
    stats: recomputeEuchreStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeEuchreStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: spadesPlugin.metadata,
  schemaVersion: spadesPlugin.schemaVersion,
  Component: SpadesGame,
  resolveSlot: (modeId) => parseSpadesLaunchMode(modeId).slot,
  formatSlotLabel: formatSpadesSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = spadesPlugin.deserializeState(payload);
      return spadesPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: SPADES_STATS_SCHEMA_VERSION,
    stats: recomputeSpadesStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeSpadesStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: ginRummyPlugin.metadata,
  schemaVersion: ginRummyPlugin.schemaVersion,
  Component: GinRummyGame,
  resolveSlot: (modeId) => parseGinRummyLaunchMode(modeId).slot,
  formatSlotLabel: formatGinRummySlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} turns${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = ginRummyPlugin.deserializeState(payload);
      return ginRummyPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: GINRUMMY_STATS_SCHEMA_VERSION,
    stats: recomputeGinRummyStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeGinRummyStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: cribbagePlugin.metadata,
  schemaVersion: cribbagePlugin.schemaVersion,
  Component: CribbageGame,
  resolveSlot: (modeId) => parseCribbageLaunchMode(modeId).slot,
  formatSlotLabel: formatCribbageSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Hand ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = cribbagePlugin.deserializeState(payload);
      return cribbagePlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CRIBBAGE_STATS_SCHEMA_VERSION,
    stats: recomputeCribbageStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeCribbageStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: rummy500Plugin.metadata,
  schemaVersion: rummy500Plugin.schemaVersion,
  Component: Rummy500Game,
  resolveSlot: (modeId) => parseRummy500LaunchMode(modeId).slot,
  formatSlotLabel: formatRummy500SlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Hand ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = rummy500Plugin.deserializeState(payload);
      return rummy500Plugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: RUMMY500_STATS_SCHEMA_VERSION,
    stats: recomputeRummy500StatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeRummy500Stats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: connectFourPlugin.metadata,
  schemaVersion: connectFourPlugin.schemaVersion,
  Component: ConnectFourGame,
  resolveSlot: (modeId) => parseConnectFourLaunchMode(modeId).slot,
  formatSlotLabel: formatConnectFourSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = connectFourPlugin.deserializeState(payload);
      return connectFourPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CONNECTFOUR_STATS_SCHEMA_VERSION,
    stats: recomputeConnectFourStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeConnectFourStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: checkersPlugin.metadata,
  schemaVersion: checkersPlugin.schemaVersion,
  Component: CheckersGame,
  resolveSlot: (modeId) => parseCheckersLaunchMode(modeId).slot,
  formatSlotLabel: formatCheckersSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = checkersPlugin.deserializeState(payload);
      return checkersPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CHECKERS_STATS_SCHEMA_VERSION,
    stats: recomputeCheckersStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeCheckersStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: reversiPlugin.metadata,
  schemaVersion: reversiPlugin.schemaVersion,
  Component: ReversiGame,
  resolveSlot: (modeId) => parseReversiLaunchMode(modeId).slot,
  formatSlotLabel: formatReversiSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = reversiPlugin.deserializeState(payload);
      return reversiPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: REVERSI_STATS_SCHEMA_VERSION,
    stats: recomputeReversiStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeReversiStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: mancalaPlugin.metadata,
  schemaVersion: mancalaPlugin.schemaVersion,
  Component: MancalaGame,
  resolveSlot: (modeId) => parseMancalaLaunchMode(modeId).slot,
  formatSlotLabel: formatMancalaSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = mancalaPlugin.deserializeState(payload);
      return mancalaPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: MANCALA_STATS_SCHEMA_VERSION,
    stats: recomputeMancalaStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeMancalaStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: backgammonPlugin.metadata,
  schemaVersion: backgammonPlugin.schemaVersion,
  Component: BackgammonGame,
  resolveSlot: (modeId) => parseBackgammonLaunchMode(modeId).slot,
  formatSlotLabel: formatBackgammonSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = backgammonPlugin.deserializeState(payload);
      return backgammonPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: BACKGAMMON_STATS_SCHEMA_VERSION,
    stats: recomputeBackgammonStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeBackgammonStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: chessPlugin.metadata,
  schemaVersion: chessPlugin.schemaVersion,
  Component: ChessGame,
  resolveSlot: (modeId) => parseChessLaunchMode(modeId).slot,
  formatSlotLabel: formatChessSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = chessPlugin.deserializeState(payload);
      return chessPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: CHESS_STATS_SCHEMA_VERSION,
    stats: recomputeChessStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeChessStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: solitairePlugin.metadata,
  schemaVersion: solitairePlugin.schemaVersion,
  Component: SolitaireGame,
  resolveSlot: (modeId) => parseSolitaireLaunchMode(modeId).slot,
  formatSlotLabel: formatSolitaireSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount}/52 foundation${completed ? ' (Solved)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = solitairePlugin.deserializeState(payload);
      return solitairePlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeSolitairePlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: SOLITAIRE_STATS_SCHEMA_VERSION,
    stats: recomputeSolitaireStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeSolitaireStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: wonderTrailPlugin.metadata,
  schemaVersion: wonderTrailPlugin.schemaVersion,
  Component: WonderTrailGame,
  resolveSlot: (modeId) => parseWonderTrailLaunchMode(modeId).slot,
  formatSlotLabel: formatWonderTrailSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Turn ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') {
      return null;
    }
    try {
      const state = wonderTrailPlugin.deserializeState(payload);
      return wonderTrailPlugin.extractSaveSummary(state);
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: WONDERTRAIL_STATS_SCHEMA_VERSION,
    stats: recomputeWonderTrailStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeWonderTrailStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: yachtPlugin.metadata,
  schemaVersion: yachtPlugin.schemaVersion,
  Component: YachtGame,
  resolveSlot: (modeId) => parseYachtLaunchMode(modeId).slot,
  formatSlotLabel: formatYachtSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Round ${filledCount}/13${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') return null;
    try {
      return yachtPlugin.extractSaveSummary(yachtPlugin.deserializeState(payload));
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: YACHT_STATS_SCHEMA_VERSION,
    stats: recomputeYachtStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeYachtStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: farklePlugin.metadata,
  schemaVersion: farklePlugin.schemaVersion,
  Component: FarkleGame,
  resolveSlot: (modeId) => parseFarkleLaunchMode(modeId).slot,
  formatSlotLabel: formatFarkleSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Turn ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') return null;
    try {
      return farklePlugin.extractSaveSummary(farklePlugin.deserializeState(payload));
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: FARKLE_STATS_SCHEMA_VERSION,
    stats: recomputeFarkleStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeFarkleStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: dominoesPlugin.metadata,
  schemaVersion: dominoesPlugin.schemaVersion,
  Component: DominoesGame,
  resolveSlot: (modeId) => parseDominoesLaunchMode(modeId).slot,
  formatSlotLabel: formatDominoesSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `Move ${filledCount}${completed ? ' (Finished)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') return null;
    try {
      return dominoesPlugin.extractSaveSummary(dominoesPlugin.deserializeState(payload));
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeTableGameProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: DOMINOES_STATS_SCHEMA_VERSION,
    stats: recomputeDominoesStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeDominoesStats(legacyBaseline) : undefined,
    ),
  }),
});

shellGameRegistry.register({
  metadata: freecellPlugin.metadata,
  schemaVersion: freecellPlugin.schemaVersion,
  Component: FreeCellGame,
  resolveSlot: (modeId) => parseFreeCellLaunchMode(modeId).slot,
  formatSlotLabel: formatFreeCellSlotLabel,
  formatProgressLabel: (filledCount, completed) =>
    `${filledCount} moves${completed ? ' (Solved)' : ''}`,
  extractSaveSummary: (payload) => {
    if (typeof payload !== 'string') return null;
    try {
      return freecellPlugin.extractSaveSummary(freecellPlugin.deserializeState(payload));
    } catch {
      return null;
    }
  },
  summarizePlayerProgress: summarizeFreeCellPlayerProgress,
  recomputeStats: (records, legacyBaseline) => ({
    schemaVersion: FREECELL_STATS_SCHEMA_VERSION,
    stats: recomputeFreeCellStatsFromRecords(
      records,
      legacyBaseline !== undefined ? normalizeFreeCellStats(legacyBaseline) : undefined,
    ),
  }),
});
