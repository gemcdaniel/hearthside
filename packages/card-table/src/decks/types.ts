import type { CardBackId } from '@hearthside/ui';
import type { ReactNode } from 'react';
import type { Suit } from '../types';

export type CardDeckId =
  | 'classic_ivory'
  | 'crisp_contrast'
  | 'royal_hearth'
  | 'midnight_gilded'
  | 'woodland_cozy'
  | 'retro_arcade';

export interface CardDeckPalette {
  readonly faceBg: string;
  readonly faceBorder: string;
  readonly redSuit: string;
  readonly blackSuit: string;
  readonly diamondSuit?: string;
  readonly clubSuit?: string;
  readonly fourColorDiamond?: string;
  readonly fourColorClub?: string;
  readonly goldAccent: string;
  readonly goldSoft: string;
  readonly frameStroke: string;
  readonly cornerFont: string;
}

export interface CardDeckDefinition {
  readonly id: CardDeckId;
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly defaultBack: CardBackId;
  readonly palette: CardDeckPalette;
  readonly ornateCorners?: boolean;
  readonly boldIndices?: boolean;
  readonly renderSuitPip: (suit: Suit, className?: string) => ReactNode;
  readonly renderCourtArt: (rank: 11 | 12 | 13, suit: Suit) => ReactNode;
  readonly renderJokerArt: () => ReactNode;
  readonly renderCardBack: (pattern: CardBackId) => ReactNode;
}
