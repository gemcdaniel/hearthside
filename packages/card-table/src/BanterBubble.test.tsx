import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BanterBubble } from './BanterBubble';
import type { BanterMessage } from './types';

const SAMPLE_BANTER: BanterMessage = {
  id: 'b-1',
  seatIndex: 1,
  characterId: 'zorp',
  expression: 'happy',
  line: 'Optimal trajectory achieved!',
};

describe('BanterBubble', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('displays spoken line with polite aria-live announcement', () => {
    render(<BanterBubble message={SAMPLE_BANTER} enabled />);
    const bubble = screen.getByRole('status');
    expect(bubble).toHaveAttribute('aria-live', 'polite');
    expect(bubble).toHaveTextContent('Optimal trajectory achieved!');
  });

  it('auto-dismisses after durationMs', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <BanterBubble message={SAMPLE_BANTER} enabled durationMs={3000} onDismiss={onDismiss} />,
    );
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onDismiss).toHaveBeenCalledWith('b-1');
  });

  it('does not auto-dismiss while voice audio is still playing', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <BanterBubble
        message={SAMPLE_BANTER}
        enabled
        isVoicePlaying
        durationMs={2000}
        onDismiss={onDismiss}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(
      <BanterBubble
        message={SAMPLE_BANTER}
        enabled
        isVoicePlaying={false}
        durationMs={2000}
        onDismiss={onDismiss}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onDismiss).toHaveBeenCalledWith('b-1');
  });

  it('suppresses output when CPU Banter or captions are disabled', () => {
    const onDismiss = vi.fn();
    const { container, rerender } = render(
      <BanterBubble message={SAMPLE_BANTER} enabled={false} onDismiss={onDismiss} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <BanterBubble
        message={SAMPLE_BANTER}
        enabled
        captionsEnabled={false}
        onDismiss={onDismiss}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('displays speaker tag and audio wave when voice is playing', () => {
    const { container } = render(
      <BanterBubble
        message={{ ...SAMPLE_BANTER, speakerName: 'Zorp', tier: 'adult' }}
        enabled
        captionsEnabled
        isVoicePlaying
      />,
    );
    expect(screen.getByText('Zorp')).toBeInTheDocument();
    expect(container.querySelector('.hs-ct-audio-wave')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('data-tier', 'adult');
  });
});
