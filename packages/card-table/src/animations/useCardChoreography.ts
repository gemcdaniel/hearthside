import type { CardBackId } from '@hearthside/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TableAudioEngine } from '../audio/TableAudioEngine';
import type { Card } from '../types';
import type {
  AnimationSpeed,
  CardChoreographyController,
  CardFlightItem,
  ChoreographyAnchorId,
} from './types';

export interface UseCardChoreographyOptions {
  readonly audio?: Pick<
    TableAudioEngine,
    'playShuffle' | 'playDeal' | 'playCardSnap' | 'playCardDraw' | 'playCardPass' | 'playTrickSweep'
  >;
  readonly cardBack?: CardBackId;
  readonly speed?: AnimationSpeed;
}

const DEFAULT_POS: Readonly<Record<ChoreographyAnchorId, { x: number; y: number }>> = {
  north: { x: 200, y: 60 },
  west: { x: 56, y: 240 },
  east: { x: 344, y: 240 },
  south: { x: 200, y: 420 },
  center: { x: 200, y: 240 },
  stock: { x: 160, y: 240 },
  discard: { x: 240, y: 240 },
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveEffectiveSpeed(requested?: AnimationSpeed): AnimationSpeed {
  if (requested === 'instant' || prefersReducedMotion()) {
    return 'instant';
  }
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__
  ) {
    return 'instant';
  }
  return requested ?? 'normal';
}

function getDurationScale(speed: AnimationSpeed): number {
  if (speed === 'fast') {
    return 0.45;
  }
  if (speed === 'instant') {
    return 0;
  }
  return 1;
}

export function useCardChoreography(
  options: UseCardChoreographyOptions = {},
): CardChoreographyController {
  const { audio, cardBack, speed } = options;
  const [flights, setFlights] = useState<readonly CardFlightItem[]>([]);
  const [isShuffling, setIsShuffling] = useState(false);

  const anchorsRef = useRef<Partial<Record<ChoreographyAnchorId, HTMLElement | null>>>({});
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) {
      clearTimeout(t);
    }
    timersRef.current.clear();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimers();
    };
  }, [clearTimers]);

  const registerAnchor = useCallback((id: ChoreographyAnchorId, el: HTMLElement | null) => {
    anchorsRef.current[id] = el;
  }, []);

  const getCoords = useCallback((id: ChoreographyAnchorId): { x: number; y: number } => {
    const el = anchorsRef.current[id];
    if (el && typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    return DEFAULT_POS[id];
  }, []);

  const enqueueBatch = useCallback(
    (items: readonly CardFlightItem[], totalMs: number): Promise<void> => {
      if (items.length === 0 || totalMs <= 0) {
        return Promise.resolve();
      }
      if (!mountedRef.current) {
        return Promise.resolve();
      }
      const ids = new Set(items.map((item) => item.id));
      setFlights((curr) => [...curr, ...items]);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          timersRef.current.delete(timer);
          if (mountedRef.current) {
            setFlights((curr) => curr.filter((f) => !ids.has(f.id)));
          }
          resolve();
        }, totalMs + 20);
        timersRef.current.add(timer);
      });
    },
    [],
  );

  const clearAll = useCallback(() => {
    clearTimers();
    if (mountedRef.current) {
      setFlights([]);
      setIsShuffling(false);
    }
  }, [clearTimers]);

  const animateShuffle = useCallback((): Promise<void> => {
    audio?.playShuffle();
    const scale = getDurationScale(resolveEffectiveSpeed(speed));
    if (scale === 0 || !mountedRef.current) {
      return Promise.resolve();
    }
    const dur = Math.round(320 * scale);
    setIsShuffling(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        timersRef.current.delete(timer);
        if (mountedRef.current) {
          setIsShuffling(false);
        }
        resolve();
      }, dur);
      timersRef.current.add(timer);
    });
  }, [audio, speed]);

  const animateDeal = useCallback(
    (seatOrder: readonly ChoreographyAnchorId[], cardsPerSeat: number): Promise<void> => {
      audio?.playDeal();
      const scale = getDurationScale(resolveEffectiveSpeed(speed));
      if (scale === 0 || seatOrder.length === 0 || cardsPerSeat <= 0) {
        return Promise.resolve();
      }
      const from = getCoords('center');
      const items: CardFlightItem[] = [];
      const dur = Math.round(220 * scale);
      const step = Math.round(38 * scale);
      let index = 0;
      const maxVisualRounds = Math.min(cardsPerSeat, 5);
      for (let r = 0; r < maxVisualRounds; r++) {
        for (const seat of seatOrder) {
          const to = getCoords(seat);
          seqRef.current += 1;
          items.push({
            id: `deal-${seqRef.current}`,
            kind: 'deal',
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            durationMs: dur,
            delayMs: index * step,
            faceUp: false,
            cardBack,
            rotationDeg: (index % 2 === 0 ? -1 : 1) * 6,
          });
          index += 1;
        }
      }
      return enqueueBatch(items, dur + index * step);
    },
    [audio, cardBack, enqueueBatch, getCoords, speed],
  );

  const animatePlayCard = useCallback(
    (
      fromSeat: ChoreographyAnchorId,
      toAnchor: ChoreographyAnchorId,
      card: Card,
      faceUp = true,
    ): Promise<void> => {
      audio?.playCardSnap();
      const scale = getDurationScale(resolveEffectiveSpeed(speed));
      if (scale === 0) {
        return Promise.resolve();
      }
      const from = getCoords(fromSeat);
      const to = getCoords(toAnchor);
      const dur = Math.round(240 * scale);
      seqRef.current += 1;
      return enqueueBatch(
        [
          {
            id: `play-${seqRef.current}`,
            kind: 'play',
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            durationMs: dur,
            delayMs: 0,
            card,
            faceUp,
            cardBack,
            rotationDeg: 0,
          },
        ],
        dur,
      );
    },
    [audio, cardBack, enqueueBatch, getCoords, speed],
  );

  const animateDrawCard = useCallback(
    (
      fromAnchor: ChoreographyAnchorId,
      toSeat: ChoreographyAnchorId,
      faceUp = false,
      card?: Card,
    ): Promise<void> => {
      audio?.playCardDraw();
      const scale = getDurationScale(resolveEffectiveSpeed(speed));
      if (scale === 0) {
        return Promise.resolve();
      }
      const from = getCoords(fromAnchor);
      const to = getCoords(toSeat);
      const dur = Math.round(220 * scale);
      seqRef.current += 1;
      return enqueueBatch(
        [
          {
            id: `draw-${seqRef.current}`,
            kind: 'draw',
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            durationMs: dur,
            delayMs: 0,
            card,
            faceUp: Boolean(faceUp && card),
            cardBack,
            rotationDeg: -4,
          },
        ],
        dur,
      );
    },
    [audio, cardBack, enqueueBatch, getCoords, speed],
  );

  const animatePassCards = useCallback(
    (
      fromSeat: ChoreographyAnchorId,
      toSeat: ChoreographyAnchorId,
      count: number,
    ): Promise<void> => {
      audio?.playCardPass();
      const scale = getDurationScale(resolveEffectiveSpeed(speed));
      if (scale === 0 || count <= 0) {
        return Promise.resolve();
      }
      const from = getCoords(fromSeat);
      const to = getCoords(toSeat);
      const dur = Math.round(280 * scale);
      const step = Math.round(45 * scale);
      const items: CardFlightItem[] = [];
      for (let i = 0; i < Math.min(count, 4); i++) {
        seqRef.current += 1;
        items.push({
          id: `pass-${seqRef.current}`,
          kind: 'pass',
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          durationMs: dur,
          delayMs: i * step,
          faceUp: false,
          cardBack,
          rotationDeg: (i - 1) * 5,
        });
      }
      return enqueueBatch(items, dur + items.length * step);
    },
    [audio, cardBack, enqueueBatch, getCoords, speed],
  );

  const animateTrickSweep = useCallback(
    (winnerSeat: ChoreographyAnchorId, cards: readonly Card[]): Promise<void> => {
      audio?.playTrickSweep();
      const scale = getDurationScale(resolveEffectiveSpeed(speed));
      if (scale === 0 || cards.length === 0) {
        return Promise.resolve();
      }
      const from = getCoords('center');
      const to = getCoords(winnerSeat);
      const dur = Math.round(300 * scale);
      const step = Math.round(35 * scale);
      const items: CardFlightItem[] = cards.slice(0, 4).map((card, i) => {
        seqRef.current += 1;
        return {
          id: `sweep-${seqRef.current}`,
          kind: 'sweep',
          fromX: from.x + (i - 1.5) * 10,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          durationMs: dur,
          delayMs: i * step,
          card,
          faceUp: true,
          cardBack,
          rotationDeg: (i - 1.5) * 6,
        };
      });
      return enqueueBatch(items, dur + items.length * step);
    },
    [audio, cardBack, enqueueBatch, getCoords, speed],
  );

  return useMemo(
    () => ({
      flights,
      isShuffling,
      registerAnchor,
      animateShuffle,
      animateDeal,
      animatePlayCard,
      animateDrawCard,
      animatePassCards,
      animateTrickSweep,
      clearAll,
    }),
    [
      flights,
      isShuffling,
      registerAnchor,
      animateShuffle,
      animateDeal,
      animatePlayCard,
      animateDrawCard,
      animatePassCards,
      animateTrickSweep,
      clearAll,
    ],
  );
}
