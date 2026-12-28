import type { CardBackId } from '@hearthside/ui';
import type { ReactNode } from 'react';
import {
  CLASSIC_IVORY_DECK,
  CRISP_CONTRAST_DECK,
  MIDNIGHT_GILDED_DECK,
  ROYAL_HEARTH_DECK,
} from './decks';
import { RETRO_ARCADE_DECK } from './retroArcade';
import type { CardDeckDefinition, CardDeckId } from './types';
import { WOODLAND_COZY_DECK } from './woodlandCozy';

export const DEFAULT_CARD_DECK_ID: CardDeckId = 'classic_ivory';

const registryMap = new Map<string, CardDeckDefinition>([
  [CLASSIC_IVORY_DECK.id, CLASSIC_IVORY_DECK],
  [CRISP_CONTRAST_DECK.id, CRISP_CONTRAST_DECK],
  [ROYAL_HEARTH_DECK.id, ROYAL_HEARTH_DECK],
  [MIDNIGHT_GILDED_DECK.id, MIDNIGHT_GILDED_DECK],
  [WOODLAND_COZY_DECK.id, WOODLAND_COZY_DECK],
  [RETRO_ARCADE_DECK.id, RETRO_ARCADE_DECK],
]);

export const DECK_REGISTRY: ReadonlyMap<string, CardDeckDefinition> = registryMap;

export function registerCardDeck(def: CardDeckDefinition): void {
  registryMap.set(def.id, def);
}

export function normalizeCardDeckId(raw?: string | null): CardDeckId {
  switch (raw) {
    case 'classic':
    case 'classic_ivory':
      return 'classic_ivory';
    case 'crisp':
    case 'crisp_contrast':
      return 'crisp_contrast';
    case 'royal_hearth':
      return 'royal_hearth';
    case 'midnight_gilded':
      return 'midnight_gilded';
    case 'woodland_cozy':
      return 'woodland_cozy';
    case 'retro_arcade':
      return 'retro_arcade';
    default:
      return DEFAULT_CARD_DECK_ID;
  }
}

export function resolveCardDeck(id?: string | null): CardDeckDefinition {
  const normalized = normalizeCardDeckId(id);
  return registryMap.get(normalized) ?? CLASSIC_IVORY_DECK;
}

export function renderCardBackPattern(
  pattern: CardBackId,
  activeDeck: CardDeckDefinition,
): ReactNode {
  for (const deck of registryMap.values()) {
    if (deck.defaultBack === pattern) {
      return deck.renderCardBack(pattern);
    }
  }
  return activeDeck.renderCardBack(pattern);
}

export const CARD_DECK_OPTIONS: readonly CardDeckDefinition[] = [
  CLASSIC_IVORY_DECK,
  CRISP_CONTRAST_DECK,
  ROYAL_HEARTH_DECK,
  MIDNIGHT_GILDED_DECK,
  WOODLAND_COZY_DECK,
  RETRO_ARCADE_DECK,
];
