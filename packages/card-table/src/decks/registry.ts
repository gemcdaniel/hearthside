import {
  CLASSIC_IVORY_DECK,
  CRISP_CONTRAST_DECK,
  MIDNIGHT_GILDED_DECK,
  ROYAL_HEARTH_DECK,
} from './decks';
import type { CardDeckDefinition, CardDeckId } from './types';

export const DEFAULT_CARD_DECK_ID: CardDeckId = 'classic_ivory';

const registryMap = new Map<string, CardDeckDefinition>([
  [CLASSIC_IVORY_DECK.id, CLASSIC_IVORY_DECK],
  [CRISP_CONTRAST_DECK.id, CRISP_CONTRAST_DECK],
  [ROYAL_HEARTH_DECK.id, ROYAL_HEARTH_DECK],
  [MIDNIGHT_GILDED_DECK.id, MIDNIGHT_GILDED_DECK],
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
    default:
      return DEFAULT_CARD_DECK_ID;
  }
}

export function resolveCardDeck(id?: string | null): CardDeckDefinition {
  const normalized = normalizeCardDeckId(id);
  return registryMap.get(normalized) ?? CLASSIC_IVORY_DECK;
}

export const CARD_DECK_OPTIONS: readonly CardDeckDefinition[] = [
  CLASSIC_IVORY_DECK,
  CRISP_CONTRAST_DECK,
  ROYAL_HEARTH_DECK,
  MIDNIGHT_GILDED_DECK,
];
