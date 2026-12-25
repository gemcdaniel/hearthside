import {
  formatCardCode,
  parseCardCode,
  RANK_LABELS,
  RANK_NAMES,
  type BanterMessage,
  type Card,
  type CharacterId,
  type CpuDifficulty,
  type Expression,
  type Rank,
} from '@hearthside/card-table';

export type RoundStatus = 'playing' | 'finished';

export type BanterEvent =
  | 'game_start'
  | 'big_play'
  | 'got_blocked'
  | 'bad_draw'
  | 'win_trick'
  | 'win_round'
  | 'lose_round'
  | 'human_hesitating';

export interface GoFishSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
}

export interface GoFishAskAction {
  readonly targetSeat: number;
  readonly rank: Rank;
}

export interface GoFishAskRecord {
  readonly turn: number;
  readonly askerSeat: number;
  readonly targetSeat: number;
  readonly rank: Rank;
  readonly hit: boolean;
  readonly cardsTransferred: number;
}

export interface GoFishTurnEvent {
  readonly askerSeat: number;
  readonly targetSeat: number;
  readonly rank: Rank;
  readonly cardsTransferred: number;
  readonly wentFishing: boolean;
  readonly fishedWish: boolean;
  readonly booksCompleted?: readonly Rank[];
}

export interface GoFishLegalMoves {
  readonly targetSeats: readonly number[];
  readonly ranks: readonly Rank[];
  readonly actions: readonly GoFishAskAction[];
}

export interface GoFishGameState {
  readonly seed: number;
  readonly seats: readonly GoFishSeat[];
  readonly hands: readonly (readonly string[])[];
  readonly books: readonly (readonly Rank[])[];
  readonly pond: readonly string[];
  readonly activeSeat: number;
  readonly turnCount: number;
  readonly winnerSeats: readonly number[];
  readonly status: RoundStatus;
  readonly goAgainOnWish?: boolean;
  readonly emptyHandDrawCount?: number;
  readonly askHistory: readonly GoFishAskRecord[];
  readonly lastEvent?: GoFishTurnEvent;
  readonly rngState: number;
}

export interface GoFishPublicSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly characterId?: CharacterId;
  readonly displayName: string;
  readonly difficulty?: CpuDifficulty;
  readonly connected: boolean;
  readonly expression: Expression;
  readonly handCount: number;
  readonly books: readonly Rank[];
}

export interface GoFishSeatSnapshot {
  readonly status: RoundStatus;
  readonly viewerSeat: number;
  readonly activeSeat: number;
  readonly pondCount: number;
  readonly goAgainOnWish?: boolean;
  readonly emptyHandDrawCount?: number;
  readonly myHand: readonly string[];
  readonly legalMoves: GoFishLegalMoves;
  readonly seats: readonly GoFishPublicSeat[];
  readonly winnerSeats: readonly number[];
  readonly turnCount: number;
  readonly lastEvent?: GoFishTurnEvent;
}

export interface GoFishRoundSummary {
  readonly winnerSeats: readonly number[];
  readonly turnCount: number;
  readonly seats: readonly GoFishPublicSeat[];
}

export interface GoFishSaveState {
  readonly gameId: 'gofish';
  readonly schemaVersion: 1;
  readonly state: GoFishGameState;
  readonly elapsedMs: number;
}

export interface GoFishLaunchMode {
  readonly mode: 'solo' | 'online';
  readonly slot: string;
  readonly roomCode?: string;
}

export function cardToCode(card: Card): string {
  return formatCardCode(card);
}

export function codeToCard(code: string): Card {
  return parseCardCode(code) ?? { rank: 2, suit: 'C' };
}

export function formatRankPlural(rank: Rank): string {
  if (rank === 6) {
    return '6s';
  }
  if (rank === 14) {
    return 'Aces';
  }
  if (rank === 13) {
    return 'Kings';
  }
  if (rank === 12) {
    return 'Queens';
  }
  if (rank === 11) {
    return 'Jacks';
  }
  return `${RANK_LABELS[rank]}s`;
}

export function formatRankShort(rank: Rank): string {
  return RANK_LABELS[rank];
}

export function formatRankWord(rank: Rank): string {
  return RANK_NAMES[rank];
}

export function formatTurnEvent(
  event: GoFishTurnEvent | undefined,
  seats: readonly { readonly index: number; readonly displayName: string }[],
  viewerSeat: number,
): string {
  if (!event) {
    return 'Tap a card in your hand, pick a player, and ask!';
  }
  const askerName =
    event.askerSeat === viewerSeat ? 'You' : (seats[event.askerSeat]?.displayName ?? 'Player');
  const targetName =
    event.targetSeat === viewerSeat ? 'you' : (seats[event.targetSeat]?.displayName ?? 'Player');
  const rankPlural = formatRankPlural(event.rank);

  let msg: string;
  if (event.cardsTransferred > 0) {
    msg = `${askerName} asked ${targetName} for ${rankPlural} — got ${event.cardsTransferred}!`;
  } else if (event.fishedWish) {
    msg = `${askerName} asked ${targetName} for ${rankPlural} — fished a wish!`;
  } else if (event.wentFishing) {
    msg = `${askerName} asked ${targetName} for ${rankPlural} — Go Fish!`;
  } else {
    msg = `${askerName} asked ${targetName} for ${rankPlural} — none left.`;
  }

  if (event.booksCompleted && event.booksCompleted.length > 0) {
    const bookLabels = event.booksCompleted.map(formatRankPlural).join(', ');
    msg += ` Book of ${bookLabels}!`;
  }
  return msg;
}

const SUIT_ORDER: Readonly<Record<string, number>> = {
  C: 0,
  D: 1,
  H: 2,
  S: 3,
};

export function sortHandCodes(codes: readonly string[]): string[] {
  return [...codes].sort((a, b) => {
    const ca = codeToCard(a);
    const cb = codeToCard(b);
    if (ca.rank !== cb.rank) {
      return ca.rank - cb.rank;
    }
    return (SUIT_ORDER[ca.suit] ?? 0) - (SUIT_ORDER[cb.suit] ?? 0);
  });
}

const OFFLINE_BANTER_LINES: Readonly<Record<BanterEvent, readonly string[]>> = {
  game_start: ['Time to go fishing!', 'Ready to collect some books?'],
  big_play: ['Whoa, what a catch!', 'Nice book!'],
  got_blocked: ['Aw, Go Fish!', 'Take a dip in the pond!'],
  bad_draw: ['Hmm, just a minnow...', 'Better luck next cast!'],
  win_trick: ['Fished my wish!', 'Hand those right over!'],
  win_round: ['What a catch! Good game!', 'Reel em in — great round!'],
  lose_round: ['Well played! Rematch?', 'Nice fishing!'],
  human_hesitating: ['Take your time!', 'Pick a rank whenever you are ready!'],
};

const BANTER_EXPR: Readonly<Record<BanterEvent, Expression>> = {
  game_start: 'happy',
  big_play: 'happy',
  got_blocked: 'shocked',
  bad_draw: 'shocked',
  win_trick: 'happy',
  win_round: 'celebrating',
  lose_round: 'idle',
  human_hesitating: 'thinking',
};

export function createOfflineBanter(
  seatIndex: number,
  characterId: CharacterId,
  event: BanterEvent,
  seq: number,
): BanterMessage {
  const pool = OFFLINE_BANTER_LINES[event];
  const line = pool[seq % pool.length] ?? pool[0] ?? 'Go Fish!';
  return {
    id: `solo-gf-b-${seq}`,
    seatIndex,
    characterId,
    expression: BANTER_EXPR[event],
    line,
  };
}
