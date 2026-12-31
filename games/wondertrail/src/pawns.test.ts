import { beforeEach, describe, expect, it } from 'vitest';
import {
  hydrateLegacyTrailState,
  inferThemeFromSeatPawns,
  loadPreferredPawnSlot,
  resolveSoloSeatPawns,
  savePreferredPawnSlot,
} from './pawns';
import { DEFAULT_TRAIL_OPTIONS, type TrailGameState } from './types';

function makeLegacyState(overrides: Partial<TrailGameState> = {}): TrailGameState {
  return {
    seed: 101,
    theme: 'candy_kingdom',
    options: DEFAULT_TRAIL_OPTIONS,
    phase: 'playing',
    seats: [
      { index: 0, kind: 'human', displayName: 'Maya' },
      { index: 1, kind: 'cpu', displayName: 'Pip' },
      { index: 2, kind: 'cpu', displayName: 'Barnaby' },
    ],
    seatPawns: [],
    positions: [-1, -1, -1],
    stickyTrapped: [false, false, false],
    turn: 0,
    winnerSeat: -1,
    moveCount: 0,
    reshuffleCount: 0,
    deck: [],
    discard: [],
    lastMove: null,
    shortcutsTaken: [0, 0, 0],
    landmarksHit: [0, 0, 0],
    stickyEscapes: [0, 0, 0],
    ...overrides,
  };
}

describe('wondertrail pawns helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('assigns selected pawn to seat 0 and distinct remaining pawns to CPU seats', () => {
    expect(resolveSoloSeatPawns('candy_kingdom', 2, 4)).toEqual([
      'gummy_bear',
      'gingerbread',
      'cupcake',
      'peppermint',
    ]);
    expect(resolveSoloSeatPawns('enchanted_woodland', 1, 3)).toEqual(['owl', 'fox', 'bear']);
    expect(resolveSoloSeatPawns('starlight_spaceway', 3, 2)).toEqual(['ringed_planet', 'rocket']);
  });

  it('maps pawn slot index consistently across theme switches', () => {
    const slot = 1;
    expect(resolveSoloSeatPawns('candy_kingdom', slot, 1)).toEqual(['cupcake']);
    expect(resolveSoloSeatPawns('enchanted_woodland', slot, 1)).toEqual(['owl']);
    expect(resolveSoloSeatPawns('starlight_spaceway', slot, 1)).toEqual(['astronaut']);
  });

  it('persists preferred pawn slot per profile and clamps out-of-range values', () => {
    expect(loadPreferredPawnSlot('p1')).toBe(0);
    savePreferredPawnSlot('p1', 3);
    savePreferredPawnSlot('p2', 1);
    expect(loadPreferredPawnSlot('p1')).toBe(3);
    expect(loadPreferredPawnSlot('p2')).toBe(1);

    savePreferredPawnSlot('p1', 99);
    expect(loadPreferredPawnSlot('p1')).toBe(3);
    savePreferredPawnSlot('p1', -4);
    expect(loadPreferredPawnSlot('p1')).toBe(0);
  });

  it('hydrates legacy saves with missing, invalid, or duplicate seatPawns', () => {
    const emptyHydrated = hydrateLegacyTrailState(
      makeLegacyState({ seatPawns: undefined as unknown as string[] }),
    );
    expect(emptyHydrated.seatPawns).toEqual(['gingerbread', 'cupcake', 'gummy_bear']);

    const dedupHydrated = hydrateLegacyTrailState(
      makeLegacyState({ seatPawns: ['peppermint', 'peppermint', 'rocket'] }),
    );
    expect(dedupHydrated.seatPawns).toEqual(['peppermint', 'gingerbread', 'cupcake']);
  });

  it('infers room board theme from seated pawnIds with fallback', () => {
    expect(inferThemeFromSeatPawns([undefined, 'astronaut'], 'candy_kingdom')).toBe(
      'starlight_spaceway',
    );
    expect(inferThemeFromSeatPawns([undefined, ''], 'enchanted_woodland')).toBe(
      'enchanted_woodland',
    );
  });
});
