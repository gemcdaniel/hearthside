import type { LettergridCellCoord, WordsearchFoundSelection } from './leaderboard';

export const ROOM_CODE_LENGTH = 6;

/**
 * Unambiguous uppercase room code alphabet matching services/api/internal/rooms/code.go
 * (excludes 0, O, 1, I, and L per D49).
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export type RoomGameId =
  'sudoku' | 'wordtiles' | 'wordsearch' | 'lettergrid' | 'nonograms' | 'clearings' | 'crowns';
export type RoomState = 'lobby' | 'countdown' | 'playing' | 'finished';
export type RoomPlayerStatus = 'active' | 'finished' | 'dnf' | 'forfeited';
export type RoomDifficulty = 'easy' | 'medium' | 'hard';
export type RoomWordtilesMode = '4-letter' | '5-letter' | '6-letter' | 'quordle';
export type RoomTileState = 'absent' | 'present' | 'correct';
export type RoomConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface RoomPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: RoomDifficulty;
  readonly clues: string;
  readonly hintsAllowed: boolean;
}

export interface RoomWordtilesPuzzleSnapshot {
  readonly puzzleId: string;
  readonly mode: RoomWordtilesMode;
  readonly wordLength: number;
  readonly boardCount: number;
  readonly maxGuesses: number;
  readonly hardMode: boolean;
}

export interface RoomNonogramsPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: RoomDifficulty;
  readonly size: number;
  readonly rowClues: readonly (readonly number[])[];
  readonly colClues: readonly (readonly number[])[];
  readonly totalFilled: number;
  readonly title?: string;
  readonly category?: string;
  readonly solution?: readonly boolean[];
}

export interface RoomClearingsPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: RoomDifficulty;
  readonly rows: number;
  readonly cols: number;
  readonly mineCount: number;
  readonly startRow: number;
  readonly startCol: number;
  readonly totalSafe: number;
}

export interface RoomClearingsPlayerView {
  readonly revealed: readonly boolean[];
  readonly adjacentCounts: readonly number[];
  readonly hitMineIndex?: number;
  readonly mines?: readonly boolean[];
}

export interface RoomCrownsPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: RoomDifficulty;
  readonly size: number;
  readonly regions: readonly number[];
}

export interface RoomWordsearchPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: RoomDifficulty;
  readonly theme: string;
  readonly themeName: string;
  readonly rows: number;
  readonly cols: number;
  readonly grid: readonly string[];
  readonly words: readonly string[];
}

export interface RoomLettergridPuzzleSnapshot {
  readonly puzzleId: string;
  readonly difficulty: 'easy' | 'hard';
  readonly size: number;
  readonly minWordLen: number;
  readonly durationSec: number;
  readonly cells: readonly string[];
  readonly totalWords: number;
  readonly maxScore: number;
}

export interface RoomLettergridFoundWord {
  readonly word: string;
  readonly score: number;
  readonly path: readonly LettergridCellCoord[];
}

export interface RoomLettergridPlayerView {
  readonly foundWords: readonly RoomLettergridFoundWord[];
  readonly score: number;
}

export interface RoomLettergridScoredWord {
  readonly word: string;
  readonly score: number;
}

export interface RoomLettergridPlayerBreakdown {
  readonly profileId: string;
  readonly nickname: string;
  readonly uniqueWords: readonly RoomLettergridScoredWord[];
  readonly sharedWords: readonly RoomLettergridScoredWord[];
}

export interface RoomLettergridMatchBreakdown {
  readonly totalPossibleWords: number;
  readonly players: readonly RoomLettergridPlayerBreakdown[];
  readonly topMissedWords: readonly RoomLettergridScoredWord[];
}

export interface RoomWordtilesEvaluatedRow {
  readonly word: string;
  readonly states: readonly RoomTileState[];
}

export interface RoomWordtilesBoardState {
  readonly index: number;
  readonly rows: readonly RoomWordtilesEvaluatedRow[];
  readonly solved: boolean;
  readonly solvedAtGuess?: number;
}

export interface RoomWordtilesPlayerView {
  readonly guesses: readonly string[];
  readonly rows: readonly RoomWordtilesEvaluatedRow[];
  readonly boards: readonly RoomWordtilesBoardState[];
  readonly targets?: readonly string[];
}

export interface RoomPlayerSnapshot {
  readonly profileId: string;
  readonly nickname: string;
  readonly avatarId: string;
  readonly avatarUrl?: string;
  readonly accentColor: string;
  readonly isChild: boolean;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly progress: number;
  readonly guessesUsed?: number;
  readonly maxGuesses?: number;
  readonly pips?: readonly (readonly RoomTileState[])[];
  readonly foundCount?: number;
  readonly totalWords?: number;
  readonly score?: number;
  readonly wordsFound?: number;
  readonly status: RoomPlayerStatus;
  readonly rank?: number;
  readonly elapsedMs?: number;
  readonly finishedAt?: string;
  readonly reconnectDeadline?: string;
}

export interface RoomSnapshot {
  readonly code: string;
  readonly gameId?: RoomGameId;
  readonly state: RoomState;
  readonly hostProfileId: string;
  readonly difficulty: RoomDifficulty;
  readonly hintsAllowed: boolean;
  readonly wordtilesMode?: RoomWordtilesMode;
  readonly hardMode?: boolean;
  readonly wordsearchTheme?: string;
  readonly maxPlayers: number;
  readonly minPlayers: number;
  readonly matchNumber: number;
  readonly createdAt: string;
  readonly startAt?: string;
  readonly endsAt?: string;
  readonly finishedAt?: string;
  readonly serverTime: string;
  readonly puzzle?: RoomPuzzleSnapshot;
  readonly wordtilesPuzzle?: RoomWordtilesPuzzleSnapshot;
  readonly wordsearchPuzzle?: RoomWordsearchPuzzleSnapshot;
  readonly lettergridPuzzle?: RoomLettergridPuzzleSnapshot;
  readonly nonogramsPuzzle?: RoomNonogramsPuzzleSnapshot;
  readonly clearingsPuzzle?: RoomClearingsPuzzleSnapshot;
  readonly crownsPuzzle?: RoomCrownsPuzzleSnapshot;
  readonly myWordtiles?: RoomWordtilesPlayerView;
  readonly myLettergrid?: RoomLettergridPlayerView;
  readonly myClearings?: RoomClearingsPlayerView;
  readonly lettergridBreakdown?: RoomLettergridMatchBreakdown;
  readonly players: readonly RoomPlayerSnapshot[];
}

export interface RoomSummary {
  readonly code: string;
  readonly gameId?: RoomGameId;
  readonly state: RoomState;
  readonly difficulty: RoomDifficulty;
  readonly hintsAllowed: boolean;
  readonly wordtilesMode?: RoomWordtilesMode;
  readonly hardMode?: boolean;
  readonly wordsearchTheme?: string;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly joinable: boolean;
  readonly seated?: boolean;
  readonly hostNickname: string;
  readonly hostAvatarId?: string;
  readonly hostAvatarUrl?: string;
  readonly hostAccentColor?: string;
  readonly createdAt?: string;
}

export interface RoomErrorPayload {
  readonly code: string;
  readonly message: string;
}

export type RoomClientMessage =
  | { readonly type: 'ready'; readonly ready: boolean }
  | {
      readonly type: 'update_settings';
      readonly difficulty?: RoomDifficulty;
      readonly hintsAllowed?: boolean;
      readonly wordtilesMode?: RoomWordtilesMode;
      readonly hardMode?: boolean;
      readonly wordsearchTheme?: string;
    }
  | { readonly type: 'start_match'; readonly force?: boolean }
  | { readonly type: 'progress'; readonly filledCount: number }
  | {
      readonly type: 'submit_solution';
      readonly solutionGrid?: string;
      readonly foundSelections?: readonly WordsearchFoundSelection[];
      readonly grid?: readonly boolean[];
      readonly crowns?: readonly boolean[];
    }
  | { readonly type: 'submit_guess'; readonly word: string }
  | { readonly type: 'submit_word'; readonly path: readonly LettergridCellCoord[] }
  | {
      readonly type: 'reveal_cell';
      readonly row: number;
      readonly col: number;
      readonly flagged?: readonly number[];
    }
  | {
      readonly type: 'chord_cell';
      readonly row: number;
      readonly col: number;
      readonly flagged?: readonly number[];
    }
  | { readonly type: 'finish_early' }
  | { readonly type: 'rematch' }
  | { readonly type: 'leave' };

export type RoomServerMessage =
  | { readonly type: 'room_state'; readonly room: RoomSnapshot }
  | { readonly type: 'error'; readonly error: RoomErrorPayload };

export interface HeadToHeadMatchService {
  readonly roomCode: string;
  readonly localRemoteProfileId: string;
  readonly room: RoomSnapshot;
  readonly connectionStatus: RoomConnectionStatus;
  readonly lastError: RoomErrorPayload | null;
  readonly reportProgress: (filledCount: number) => void;
  readonly submitSolution: (solutionGrid: string) => void;
  readonly submitFoundSelections?: (selections: readonly WordsearchFoundSelection[]) => void;
  readonly submitNonogramsGrid?: (grid: readonly boolean[]) => void;
  readonly submitCrownsGrid?: (crowns: readonly boolean[]) => void;
  readonly submitGuess?: (word: string) => void;
  readonly submitWord?: (path: readonly LettergridCellCoord[]) => void;
  readonly revealClearingsCell?: (row: number, col: number, flagged?: readonly number[]) => void;
  readonly chordClearingsCell?: (row: number, col: number, flagged?: readonly number[]) => void;
  readonly finishEarly?: () => void;
  readonly requestRematch: () => void;
  readonly leaveMatch: () => void;
}

/**
 * Normalizes a typed or deep-linked room code by stripping whitespace and hyphens,
 * uppercasing, and checking against the 6-character unambiguous alphabet.
 */
export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  if (cleaned.length !== ROOM_CODE_LENGTH) {
    return null;
  }
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (!ch || !ROOM_CODE_ALPHABET.includes(ch)) {
      return null;
    }
  }
  return cleaned;
}

/**
 * Formats a normalized 6-character code cleanly as `XXX-XXX` for display.
 */
export function formatRoomCodeDisplay(code: string): string {
  const normalized = normalizeRoomCode(code) ?? code.trim().toUpperCase();
  if (normalized.length !== ROOM_CODE_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
}
