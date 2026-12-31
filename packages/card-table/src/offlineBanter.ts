import {
  OFFLINE_BANTER_LINES,
  type BanterDomain,
  type OfflineBanterLine,
} from './offlineBanterData';
import type { BanterMessage, CharacterId, Expression } from './types';

export type { BanterDomain };

const BANTER_EXPR: Readonly<Record<string, Expression>> = {
  game_start: 'happy',
  big_play: 'happy',
  got_blocked: 'shocked',
  bad_draw: 'shocked',
  win_trick: 'happy',
  win_round: 'celebrating',
  lose_round: 'idle',
  human_hesitating: 'thinking',
  crib_skunk: 'celebrating',
  pegging_31: 'happy',
  zero_hand: 'shocked',
  his_heels: 'happy',
  big_meld: 'happy',
  rummy_out: 'celebrating',
  buried_pickup: 'happy',
  four_in_a_row: 'celebrating',
  near_win_block: 'shocked',
  checkers_king: 'happy',
  multi_jump: 'celebrating',
  reversi_corner: 'happy',
  reversi_big_flip: 'happy',
  forced_pass: 'shocked',
  mancala_extra_turn: 'happy',
  mancala_capture: 'celebrating',
  backgammon_doubles: 'celebrating',
  backgammon_hit_bar: 'happy',
  backgammon_blocked: 'shocked',
  backgammon_gammon: 'celebrating',
  chess_check: 'happy',
  chess_capture_queen: 'celebrating',
  chess_castle: 'happy',
  chess_promotion: 'celebrating',
  chess_checkmate: 'celebrating',
  chess_stalemate: 'shocked',
  trail_double_card: 'happy',
  trail_shortcut: 'celebrating',
  trail_sticky: 'shocked',
  trail_landmark_forward: 'celebrating',
  trail_landmark_back: 'shocked',
  trail_close_finish: 'happy',
  trail_win: 'celebrating',
  trail_lose: 'idle',
  board_big_move: 'happy',
  board_blocked: 'shocked',
  yacht_five_of_a_kind: 'celebrating',
  yacht_upper_bonus: 'celebrating',
  yacht_straight_or_full_house: 'happy',
  yacht_scratch: 'shocked',
  yacht_final_round: 'thinking',
  farkle_hot_dice: 'celebrating',
  farkle_greedy_roll: 'thinking',
  farkle_big_bank: 'happy',
  farkle_bust: 'shocked',
  farkle_final_round: 'thinking',
  domino_double_play: 'happy',
  domino_all_fives: 'celebrating',
  domino_draw_forced: 'shocked',
  domino_blocked: 'shocked',
  domino_round_win: 'celebrating',
};

const CONTEXTUAL_EVENT_MAP: Readonly<Record<string, string>> = {
  four_in_a_row: 'board_big_move',
  checkers_king: 'board_big_move',
  multi_jump: 'board_big_move',
  reversi_corner: 'board_big_move',
  reversi_big_flip: 'board_big_move',
  mancala_extra_turn: 'board_big_move',
  mancala_capture: 'board_big_move',
  backgammon_doubles: 'board_big_move',
  backgammon_hit_bar: 'board_big_move',
  backgammon_gammon: 'board_big_move',
  chess_check: 'board_big_move',
  chess_capture_queen: 'board_big_move',
  chess_castle: 'board_big_move',
  chess_promotion: 'board_big_move',
  chess_checkmate: 'board_big_move',
  near_win_block: 'board_blocked',
  forced_pass: 'board_blocked',
  backgammon_blocked: 'board_blocked',
  chess_stalemate: 'board_blocked',
};

const CANONICAL_EVENT_MAP: Readonly<Record<string, string>> = {
  crib_skunk: 'win_round',
  pegging_31: 'big_play',
  zero_hand: 'bad_draw',
  his_heels: 'big_play',
  big_meld: 'big_play',
  rummy_out: 'win_round',
  buried_pickup: 'big_play',
  four_in_a_row: 'win_round',
  near_win_block: 'got_blocked',
  checkers_king: 'big_play',
  multi_jump: 'big_play',
  reversi_corner: 'big_play',
  reversi_big_flip: 'big_play',
  forced_pass: 'got_blocked',
  mancala_extra_turn: 'big_play',
  mancala_capture: 'big_play',
  backgammon_doubles: 'big_play',
  backgammon_hit_bar: 'big_play',
  backgammon_blocked: 'got_blocked',
  backgammon_gammon: 'win_round',
  chess_check: 'big_play',
  chess_capture_queen: 'big_play',
  chess_castle: 'big_play',
  chess_promotion: 'big_play',
  chess_checkmate: 'win_round',
  chess_stalemate: 'got_blocked',
  board_big_move: 'big_play',
  board_blocked: 'got_blocked',
  trail_double_card: 'big_play',
  trail_shortcut: 'big_play',
  trail_sticky: 'got_blocked',
  trail_landmark_forward: 'big_play',
  trail_landmark_back: 'bad_draw',
  trail_close_finish: 'big_play',
  trail_win: 'win_round',
  trail_lose: 'lose_round',
  yacht_five_of_a_kind: 'win_round',
  yacht_upper_bonus: 'big_play',
  yacht_straight_or_full_house: 'big_play',
  yacht_scratch: 'bad_draw',
  yacht_final_round: 'big_play',
  farkle_hot_dice: 'big_play',
  farkle_greedy_roll: 'big_play',
  farkle_big_bank: 'big_play',
  farkle_bust: 'got_blocked',
  farkle_final_round: 'big_play',
  domino_double_play: 'big_play',
  domino_all_fives: 'big_play',
  domino_draw_forced: 'bad_draw',
  domino_blocked: 'got_blocked',
  domino_round_win: 'win_round',
};

function matchesDomain(entry: OfflineBanterLine, domain: BanterDomain): boolean {
  if (domain === 'any') {
    return entry.domains.includes('any');
  }
  return entry.domains.includes(domain) || entry.domains.includes('any');
}

/**
 * Selects a canonical banter line from the generated voice manifest so offline Solo
 * matches carry a real `lineId` matching `assets/audio/voices/{characterId}/{lineId}.ogg`.
 * Filters strictly by game domain so card-shuffling jargon never leaks into board, dice, or trail games.
 */
export function createOfflineBanter(
  seatIndex: number,
  characterId: CharacterId,
  event: string,
  seq: number,
  allowAdult = false,
  domain: BanterDomain = 'card',
): BanterMessage {
  const contextualEvent = CONTEXTUAL_EVENT_MAP[event] ?? event;
  const canonicalEvent = CANONICAL_EVENT_MAP[event] ?? event;
  const domainMatches = (entry: OfflineBanterLine) =>
    entry.characterId === characterId && matchesDomain(entry, domain);

  // 1. Prefer exact contextual event-specific lines before collapsing through CANONICAL_EVENT_MAP.
  const exactFamilyPool = OFFLINE_BANTER_LINES.filter(
    (entry) => domainMatches(entry) && entry.event === contextualEvent && entry.tier === 'family',
  );
  const exactAdultPool = allowAdult
    ? OFFLINE_BANTER_LINES.filter(
        (entry) =>
          domainMatches(entry) && entry.event === contextualEvent && entry.tier === 'adult',
      )
    : [];
  const exactPool = exactAdultPool.length > 0 && seq % 3 === 0 ? exactAdultPool : exactFamilyPool;

  // 2. Fall back to canonical event combining domain-specific AND manifest-backed 'any' .ogg lines.
  const canonicalFamilyPool = OFFLINE_BANTER_LINES.filter(
    (entry) => domainMatches(entry) && entry.event === canonicalEvent && entry.tier === 'family',
  );
  const canonicalAdultPool = allowAdult
    ? OFFLINE_BANTER_LINES.filter(
        (entry) => domainMatches(entry) && entry.event === canonicalEvent && entry.tier === 'adult',
      )
    : [];
  const canonicalPool =
    canonicalAdultPool.length > 0 && seq % 3 === 0 ? canonicalAdultPool : canonicalFamilyPool;

  const pool = exactPool.length > 0 ? exactPool : canonicalPool;
  const fallbackPool =
    pool.length > 0
      ? pool
      : OFFLINE_BANTER_LINES.filter(
          (entry) => domainMatches(entry) && (allowAdult || entry.tier === 'family'),
        );
  const picked = fallbackPool[Math.abs(seq) % Math.max(1, fallbackPool.length)];
  const expression = BANTER_EXPR[event] ?? 'idle';

  if (!picked) {
    return {
      id: `solo-b-${seq}`,
      seatIndex,
      characterId,
      expression,
      tier: 'family',
      line: 'Good game!',
      durationMs: 2200,
    };
  }

  return {
    id: `solo-b-${seq}`,
    seatIndex,
    characterId,
    expression,
    lineId: picked.lineId,
    tier: picked.tier,
    line: picked.text,
    durationMs: picked.durationMs,
  };
}
