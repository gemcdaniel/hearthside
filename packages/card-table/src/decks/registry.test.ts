import { render } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { describe, expect, it } from 'vitest';
import {
  CARD_DECK_OPTIONS,
  DECK_REGISTRY,
  DEFAULT_CARD_DECK_ID,
  normalizeCardDeckId,
  renderCardBackPattern,
  resolveCardDeck,
} from './registry';

describe('SVG Deck Registry', () => {
  it('registers all 6 built-in decks with valid palettes and SVG renderers', () => {
    expect(CARD_DECK_OPTIONS).toHaveLength(6);
    expect(DECK_REGISTRY.size).toBe(6);

    for (const deck of CARD_DECK_OPTIONS) {
      expect(resolveCardDeck(deck.id).id).toBe(deck.id);
      expect(deck.palette.faceBg).toBeTruthy();
      expect(deck.palette.faceBorder).toBeTruthy();
      expect(deck.palette.redSuit).toBeTruthy();
      expect(deck.palette.blackSuit).toBeTruthy();
      expect(deck.palette.goldAccent).toBeTruthy();
      expect(deck.palette.goldSoft).toBeTruthy();
      expect(deck.palette.frameStroke).toBeTruthy();
      expect(deck.palette.cornerFont).toBeTruthy();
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

  it('defines Woodland Cozy and Retro Arcade with exact palettes, tags, and paired backs', () => {
    const woodland = resolveCardDeck('woodland_cozy');
    expect(woodland.name).toBe('Woodland Cozy');
    expect(woodland.tags).toEqual(['cozy', 'family', 'illustrated']);
    expect(woodland.defaultBack).toBe('woodland_quilt');
    expect(woodland.palette.faceBg).toBe('#F7F2E7');
    expect(woodland.palette.faceBorder).toBe('#C8BCA6');
    expect(woodland.palette.redSuit).toBe('#B93B2A');
    expect(woodland.palette.blackSuit).toBe('#1F3A2E');
    expect(woodland.palette.goldAccent).toBe('#D49A3A');

    const retro = resolveCardDeck('retro_arcade');
    expect(retro.name).toBe('Retro Arcade');
    expect(retro.tags).toEqual(['retro', 'pixel', 'dark-table']);
    expect(retro.defaultBack).toBe('arcade_cabinet');
    expect(retro.palette.faceBg).toBe('#14172A');
    expect(retro.palette.faceBorder).toBe('#3D4775');
    expect(retro.palette.redSuit).toBe('#FF4D79');
    expect(retro.palette.blackSuit).toBe('#4CE0FF');
    expect(retro.palette.goldAccent).toBe('#FFD23F');
    expect(retro.palette.cornerFont).toBe('var(--hs-font-mono)');

    const classic = resolveCardDeck('classic_ivory');
    const woodlandBack = render(
      createElement(Fragment, null, renderCardBackPattern('woodland_quilt', classic)),
    );
    expect(
      woodlandBack.container.querySelector('[data-back-pattern="woodland_quilt"]'),
    ).not.toBeNull();
    woodlandBack.unmount();

    const arcadeBack = render(
      createElement(Fragment, null, renderCardBackPattern('arcade_cabinet', classic)),
    );
    expect(
      arcadeBack.container.querySelector('[data-back-pattern="arcade_cabinet"]'),
    ).not.toBeNull();
    arcadeBack.unmount();
  });

  it('maps legacy IDs and falls back unknown IDs to classic_ivory', () => {
    expect(normalizeCardDeckId('classic')).toBe('classic_ivory');
    expect(normalizeCardDeckId('crisp')).toBe('crisp_contrast');
    expect(normalizeCardDeckId('royal_hearth')).toBe('royal_hearth');
    expect(normalizeCardDeckId('midnight_gilded')).toBe('midnight_gilded');
    expect(normalizeCardDeckId('woodland_cozy')).toBe('woodland_cozy');
    expect(normalizeCardDeckId('retro_arcade')).toBe('retro_arcade');
    expect(normalizeCardDeckId('does-not-exist')).toBe(DEFAULT_CARD_DECK_ID);
    expect(resolveCardDeck('unknown-deck').id).toBe('classic_ivory');
    expect(resolveCardDeck(undefined).id).toBe('classic_ivory');
  });
});
