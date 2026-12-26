import { describe, expect, it } from 'vitest';
import {
  CARD_DECK_OPTIONS,
  DECK_REGISTRY,
  DEFAULT_CARD_DECK_ID,
  normalizeCardDeckId,
  resolveCardDeck,
} from './registry';

describe('SVG Deck Registry', () => {
  it('registers all 4 built-in decks with valid palettes and SVG renderers', () => {
    expect(CARD_DECK_OPTIONS).toHaveLength(4);
    expect(DECK_REGISTRY.size).toBe(4);

    for (const deck of CARD_DECK_OPTIONS) {
      expect(resolveCardDeck(deck.id).id).toBe(deck.id);
      expect(deck.palette.faceBg).toBeTruthy();
      expect(deck.palette.faceBorder).toBeTruthy();
      expect(deck.palette.redSuit).toBeTruthy();
      expect(deck.palette.blackSuit).toBeTruthy();
      expect(deck.palette.goldAccent).toBeTruthy();
      expect(deck.tags.length).toBeGreaterThan(0);

      for (const suit of ['H', 'D', 'C', 'S'] as const) {
        expect(deck.renderSuitPip(suit)).toBeTruthy();
      }
      for (const rank of [11, 12, 13] as const) {
        expect(deck.renderCourtArt(rank, 'H')).toBeTruthy();
      }
      expect(deck.renderJokerArt()).toBeTruthy();
      expect(deck.renderCardBack(deck.defaultBack)).toBeTruthy();
    }
  });

  it('maps legacy IDs and falls back unknown IDs to classic_ivory', () => {
    expect(normalizeCardDeckId('classic')).toBe('classic_ivory');
    expect(normalizeCardDeckId('crisp')).toBe('crisp_contrast');
    expect(normalizeCardDeckId('royal_hearth')).toBe('royal_hearth');
    expect(normalizeCardDeckId('midnight_gilded')).toBe('midnight_gilded');
    expect(normalizeCardDeckId('does-not-exist')).toBe(DEFAULT_CARD_DECK_ID);
    expect(resolveCardDeck('unknown-deck').id).toBe('classic_ivory');
    expect(resolveCardDeck(undefined).id).toBe('classic_ivory');
  });
});
