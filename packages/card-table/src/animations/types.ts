import type { CardBackId } from '@hearthside/ui';
import type { Card } from '../types';

export type ChoreographyAnchorId =
  'south' | 'west' | 'north' | 'east' | 'center' | 'stock' | 'discard';

export type AnimationSpeed = 'normal' | 'fast' | 'instant';

export type CardFlightKind = 'deal' | 'play' | 'draw' | 'pass' | 'sweep';

export interface CardFlightItem {
  readonly id: string;
  readonly kind: CardFlightKind;
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly durationMs: number;
  readonly delayMs: number;
  readonly card?: Card;
  readonly faceUp: boolean;
  readonly cardBack?: CardBackId;
  readonly rotationDeg: number;
}

export interface CardChoreographyController {
  readonly flights: readonly CardFlightItem[];
  readonly isShuffling: boolean;
  readonly registerAnchor: (id: ChoreographyAnchorId, el: HTMLElement | null) => void;
  readonly animateShuffle: () => Promise<void>;
  readonly animateDeal: (
    seatOrder: readonly ChoreographyAnchorId[],
    cardsPerSeat: number,
  ) => Promise<void>;
  readonly animatePlayCard: (
    fromSeat: ChoreographyAnchorId,
    toAnchor: ChoreographyAnchorId,
    card: Card,
    faceUp?: boolean,
  ) => Promise<void>;
  readonly animateDrawCard: (
    fromAnchor: ChoreographyAnchorId,
    toSeat: ChoreographyAnchorId,
    faceUp?: boolean,
    card?: Card,
  ) => Promise<void>;
  readonly animatePassCards: (
    fromSeat: ChoreographyAnchorId,
    toSeat: ChoreographyAnchorId,
    count: number,
  ) => Promise<void>;
  readonly animateTrickSweep: (
    winnerSeat: ChoreographyAnchorId,
    cards: readonly Card[],
  ) => Promise<void>;
  readonly clearAll: () => void;
}
