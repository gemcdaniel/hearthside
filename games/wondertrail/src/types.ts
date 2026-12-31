import type { CharacterId, CpuDifficulty } from '@hearthside/board-table';

export type TrailTheme = 'candy_kingdom' | 'enchanted_woodland' | 'starlight_spaceway';

export type TrailColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

export type TrailShape = 'circle' | 'star' | 'diamond' | 'triangle' | 'heart' | 'clover';

export interface TrailTileDef {
  readonly index: number;
  readonly kind: 'color' | 'landmark' | 'finish';
  readonly color?: TrailColor;
  readonly shape?: TrailShape;
  readonly landmarkId?: string;
  readonly label?: string;
  readonly stickyName?: string;
  readonly shortcutTo?: number;
  readonly shortcutName?: string;
}

export interface TrailShortcutDef {
  readonly from: number;
  readonly to: number;
  readonly name: string;
}

export interface TrailLandmarkDef {
  readonly id: string;
  readonly name: string;
  readonly index: number;
}

export interface TrailPawnDef {
  readonly id: string;
  readonly label: string;
}

export interface TrailBoardDef {
  readonly theme: TrailTheme;
  readonly name: string;
  readonly finishIndex: number;
  readonly finishName: string;
  readonly exactFinishColor: TrailColor;
  readonly exactFinishShape: TrailShape;
  readonly tiles: readonly TrailTileDef[];
  readonly shortcuts: readonly TrailShortcutDef[];
  readonly landmarks: readonly TrailLandmarkDef[];
  readonly stickySpaces: readonly number[];
  readonly pawns: readonly TrailPawnDef[];
}

export interface TrailOptions {
  readonly theme: TrailTheme;
  readonly forwardOnlyLandmarks: boolean;
  readonly stickySpaces: boolean;
  readonly stickyMode?: 'skip_turn' | 'classic';
  readonly exactFinish: boolean;
  readonly seatPawns?: readonly string[];
}

export interface TrailCard {
  readonly id: string;
  readonly kind: 'single' | 'double' | 'landmark';
  readonly color?: TrailColor;
  readonly shape?: TrailShape;
  readonly landmarkId?: string;
  readonly landmarkName?: string;
}

export interface TrailSeat {
  readonly index: number;
  readonly kind: 'human' | 'cpu';
  readonly userId?: string;
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: CpuDifficulty;
}

export interface TrailMoveResult {
  readonly seatIndex: number;
  readonly drawnCard: TrailCard;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly hopPath: readonly number[];
  readonly shortcutTaken: {
    readonly from: number;
    readonly to: number;
    readonly name: string;
  } | null;
  readonly landmarkJumped: boolean;
  readonly landmarkDirection?: '' | 'forward' | 'backward';
  readonly landmarkStayedPut?: boolean;
  readonly stickyTriggered: boolean;
  readonly stickyName?: string;
  readonly skippedStickyTurn: boolean;
  readonly skippedStickySeats?: readonly number[];
  readonly exactFinishBlocked?: boolean;
  readonly reachedFinish: boolean;
  readonly winnerSeat: number;
  readonly reshuffled?: boolean;
}

export interface TrailGameState {
  readonly seed: number;
  readonly theme: TrailTheme;
  readonly options: TrailOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly TrailSeat[];
  readonly seatPawns: readonly string[];
  readonly positions: readonly number[];
  readonly stickyTrapped: readonly boolean[];
  readonly turn: number;
  readonly winnerSeat: number;
  readonly moveCount: number;
  readonly reshuffleCount: number;
  readonly deck: readonly TrailCard[];
  readonly discard: readonly TrailCard[];
  readonly lastMove: TrailMoveResult | null;
  readonly shortcutsTaken: readonly number[];
  readonly landmarksHit: readonly number[];
  readonly stickyEscapes: readonly number[];
}

export interface TrailSeatSnapshot {
  readonly board: TrailBoardDef;
  readonly options: TrailOptions;
  readonly phase: 'playing' | 'finished';
  readonly seats: readonly TrailSeat[];
  readonly seatPawns: readonly string[];
  readonly positions: readonly number[];
  readonly stickyTrapped: readonly boolean[];
  readonly turn: number;
  readonly viewerSeat: number;
  readonly winnerSeat: number;
  readonly moveCount: number;
  readonly deckCount: number;
  readonly discardCount: number;
  readonly lastMove: TrailMoveResult | null;
  readonly shortcutsTaken: readonly number[];
  readonly landmarksHit: readonly number[];
  readonly stickyEscapes: readonly number[];
}

export interface TrailAction {
  readonly type: 'draw_card';
}

export interface TrailSaveState {
  readonly mode: 'solo' | 'pass_and_play';
  readonly state: TrailGameState;
  readonly elapsedMs: number;
  readonly savedAt: string;
}

export interface TrailLaunchMode {
  readonly mode: 'solo' | 'pass_and_play' | 'online';
  readonly slot: 'solo' | 'pass_and_play' | 'online';
  readonly roomCode?: string;
}

export interface TrailThemeCatalogEntry {
  readonly id: TrailTheme;
  readonly name: string;
  readonly finishName: string;
  readonly tagline: string;
  readonly pawns: readonly TrailPawnDef[];
}

export const TRAIL_THEMES: readonly TrailThemeCatalogEntry[] = [
  {
    id: 'candy_kingdom',
    name: 'Candy Kingdom',
    finishName: 'Candy Castle',
    tagline: 'Rainbow bridges, gumdrop hills & sweet shortcuts',
    pawns: [
      { id: 'gingerbread', label: 'Gingerbread' },
      { id: 'cupcake', label: 'Cupcake' },
      { id: 'gummy_bear', label: 'Gummy Bear' },
      { id: 'peppermint', label: 'Peppermint' },
    ],
  },
  {
    id: 'enchanted_woodland',
    name: 'Enchanted Woodland',
    finishName: 'Treehouse Keep',
    tagline: 'Firefly streams, cozy hollows & mossy trails',
    pawns: [
      { id: 'fox', label: 'Fox' },
      { id: 'owl', label: 'Owl' },
      { id: 'bear', label: 'Bear' },
      { id: 'hedgehog', label: 'Hedgehog' },
    ],
  },
  {
    id: 'starlight_spaceway',
    name: 'Starlight Spaceway',
    finishName: 'Starlight Station',
    tagline: 'Wormhole jumps, moon craters & cosmic rings',
    pawns: [
      { id: 'rocket', label: 'Rocket' },
      { id: 'astronaut', label: 'Astronaut' },
      { id: 'little_alien', label: 'Little Alien' },
      { id: 'ringed_planet', label: 'Ringed Planet' },
    ],
  },
];

export const DEFAULT_TRAIL_OPTIONS: TrailOptions = {
  theme: 'candy_kingdom',
  forwardOnlyLandmarks: true,
  stickySpaces: true,
  exactFinish: false,
};

export function getThemeMeta(theme: TrailTheme): TrailThemeCatalogEntry {
  return TRAIL_THEMES.find((t) => t.id === theme) ?? TRAIL_THEMES[0]!;
}
