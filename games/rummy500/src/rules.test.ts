import type { Card } from '@hearthside/card-table';
import { describe, expect, it } from 'vitest';
import {
  canLayoffOnMeld,
  cardPoints,
  findPlayableDiscardPickup,
  sortRummyHand,
  validateMeldSelection,
} from './rules';

const c = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit });
const jk: Card = { rank: 14, suit: 'H', joker: 'red' };

describe('Rummy 500 rules helper', () => {
  it('scores card points accurately with configurable Ace value', () => {
    expect(cardPoints(c(5, 'H'), 15)).toBe(5);
    expect(cardPoints(c(12, 'S'), 15)).toBe(10);
    expect(cardPoints(c(14, 'D'), 15)).toBe(15);
    expect(cardPoints(c(14, 'D'), 10)).toBe(10);
    expect(cardPoints(jk, 15)).toBe(25);
  });

  it('validates sets, runs (Ace low & high), Jokers, and rejects invalid groups', () => {
    expect(validateMeldSelection([c(7, 'H'), c(7, 'D'), c(7, 'S')], 15)).toEqual({
      valid: true,
      kind: 'set',
      points: 15,
    });
    expect(validateMeldSelection([c(14, 'H'), c(2, 'H'), c(3, 'H')], 15)).toEqual({
      valid: true,
      kind: 'run',
      points: 25,
    });
    expect(validateMeldSelection([c(12, 'S'), c(13, 'S'), c(14, 'S')], 15)).toEqual({
      valid: true,
      kind: 'run',
      points: 35,
    });
    expect(validateMeldSelection([c(4, 'C'), jk, c(6, 'C')], 15)).toEqual({
      valid: true,
      kind: 'run',
      points: 35,
    });
    expect(validateMeldSelection([c(13, 'H'), c(14, 'H'), c(2, 'H')], 15).valid).toBe(false);
    expect(validateMeldSelection([c(7, 'H'), c(7, 'H'), c(7, 'S')], 15).valid).toBe(false);
    expect(validateMeldSelection([c(7, 'H'), c(8, 'H')], 15).valid).toBe(false);
  });

  it('detects legal layoffs and buried discard pickups', () => {
    const setMeld = { kind: 'set' as const, cards: [c(9, 'H'), c(9, 'D'), c(9, 'S')] };
    const runMeld = { kind: 'run' as const, cards: [c(4, 'C'), c(5, 'C'), c(6, 'C')] };

    expect(canLayoffOnMeld(c(9, 'C'), setMeld)).toBe(true);
    expect(canLayoffOnMeld(c(9, 'H'), setMeld)).toBe(false);
    expect(canLayoffOnMeld(c(7, 'C'), runMeld)).toBe(true);
    expect(canLayoffOnMeld(c(3, 'C'), runMeld)).toBe(true);
    expect(canLayoffOnMeld(c(8, 'C'), runMeld)).toBe(false);

    expect(findPlayableDiscardPickup(c(9, 'C'), [], [c(2, 'H')], [setMeld])).toBe(true);
    expect(findPlayableDiscardPickup(c(7, 'H'), [c(7, 'D')], [c(7, 'S')], [])).toBe(true);
    expect(findPlayableDiscardPickup(c(2, 'H'), [c(10, 'D')], [c(5, 'S'), c(8, 'C')], [])).toBe(
      false,
    );
  });

  it('sorts hands cleanly by rank or suit with Jokers at the end', () => {
    expect(sortRummyHand(['JKR', '9S', '2H', '9C', '3H'], 'rank')).toEqual([
      '2H',
      '3H',
      '9C',
      '9S',
      'JKR',
    ]);
    expect(sortRummyHand(['JKR', '9S', '2H', '9C', '3H'], 'suit')).toEqual([
      '9C',
      '2H',
      '3H',
      '9S',
      'JKR',
    ]);
  });
});
