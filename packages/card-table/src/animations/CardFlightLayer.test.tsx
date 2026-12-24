import { act, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seatToChoreographyAnchor } from '../useCardTableRuntime';
import { CardFlightLayer } from './CardFlightLayer';
import { useCardChoreography } from './useCardChoreography';

describe('CardFlightLayer & useCardChoreography', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('queues flights and clears them once duration completes', async () => {
    vi.useFakeTimers();
    const audio = {
      playShuffle: vi.fn(),
      playDeal: vi.fn(),
      playCardSnap: vi.fn(),
      playCardDraw: vi.fn(),
      playCardPass: vi.fn(),
      playTrickSweep: vi.fn(),
    };

    const { result, unmount } = renderHook(() => useCardChoreography({ audio, speed: 'normal' }));

    let done = false;
    act(() => {
      void result.current
        .animatePlayCard('north', 'center', { rank: 14, suit: 'S' }, true)
        .then(() => {
          done = true;
        });
    });

    expect(audio.playCardSnap).toHaveBeenCalledTimes(1);
    expect(result.current.flights).toHaveLength(1);

    const { container } = render(
      <CardFlightLayer flights={result.current.flights} isShuffling={false} />,
    );
    expect(container.querySelector('[data-flight-kind="play"]')).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(done).toBe(true);
    expect(result.current.flights).toHaveLength(0);

    unmount();
  });

  it('short-circuits instantly when animationSpeed is instant or reduced motion is preferred', async () => {
    const audio = {
      playShuffle: vi.fn(),
      playDeal: vi.fn(),
      playCardSnap: vi.fn(),
      playCardDraw: vi.fn(),
      playCardPass: vi.fn(),
      playTrickSweep: vi.fn(),
    };
    const { result } = renderHook(() => useCardChoreography({ audio, speed: 'instant' }));

    await act(async () => {
      await result.current.animateDeal(['west', 'north', 'east', 'south'], 5);
    });
    expect(audio.playDeal).toHaveBeenCalledTimes(1);
    expect(result.current.flights).toHaveLength(0);

    // Reduced motion via matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    );
    const { result: reduced } = renderHook(() => useCardChoreography({ audio, speed: 'normal' }));
    await act(async () => {
      await reduced.current.animateTrickSweep('south', [
        { rank: 2, suit: 'C' },
        { rank: 3, suit: 'C' },
      ]);
    });
    expect(audio.playTrickSweep).toHaveBeenCalledTimes(1);
    expect(reduced.current.flights).toHaveLength(0);
  });

  it('maps 2p, 3p, and 4p seats to compass choreography anchors', () => {
    expect(seatToChoreographyAnchor(0, 0, 2)).toBe('south');
    expect(seatToChoreographyAnchor(1, 0, 2)).toBe('north');
    expect(seatToChoreographyAnchor(1, 0, 3)).toBe('west');
    expect(seatToChoreographyAnchor(2, 0, 3)).toBe('east');
    expect(seatToChoreographyAnchor(1, 0, 4)).toBe('west');
    expect(seatToChoreographyAnchor(2, 0, 4)).toBe('north');
    expect(seatToChoreographyAnchor(3, 0, 4)).toBe('east');
  });
});
