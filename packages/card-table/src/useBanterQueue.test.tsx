import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BanterMessage } from './types';
import { useBanterQueue } from './useBanterQueue';

function makeMsg(id: string, seatIndex = 1): BanterMessage {
  return {
    id,
    seatIndex,
    characterId: 'zorp',
    expression: 'happy',
    line: `Line ${id}`,
    durationMs: 20,
  };
}

describe('useBanterQueue frequency gating', () => {
  it('suppresses all banter when frequency is off', () => {
    const { result } = renderHook(() =>
      useBanterQueue({ enabled: true, frequency: 'off', voiceEnabled: false }),
    );
    act(() => {
      result.current.enqueue(makeMsg('1'));
    });
    expect(result.current.activeBanter).toBeNull();
  });

  it('drops overlapping multi-CPU calls and enforces normal cooldown (4-6 turns)', async () => {
    const { result } = renderHook(() =>
      useBanterQueue({
        enabled: true,
        frequency: 'normal',
        voiceEnabled: false,
        random: () => 0.99,
      }),
    );

    // First line plays; simultaneous second CPU line is dropped immediately.
    act(() => {
      result.current.enqueue(makeMsg('intro-1', 1));
      result.current.enqueue(makeMsg('intro-2', 2));
    });
    expect(result.current.activeBanter?.id).toBe('intro-1');

    await act(async () => {
      result.current.dismiss('intro-1');
      await result.current.waitForBanterIdle();
    });

    // Next 5 turns are suppressed (maxGap = 6 guarantees turn 6 plays).
    for (let i = 1; i <= 5; i += 1) {
      act(() => {
        result.current.enqueue(makeMsg(`t-${i}`, 1));
      });
      expect(result.current.activeBanter).toBeNull();
    }

    act(() => {
      result.current.enqueue(makeMsg('t-6', 1));
    });
    expect(result.current.activeBanter?.id).toBe('t-6');
  });

  it('enforces rare (7-10 turns) and chatty (1-2 turns) policies', async () => {
    const rare = renderHook(() =>
      useBanterQueue({
        enabled: true,
        frequency: 'rare',
        voiceEnabled: false,
        random: () => 0.99,
      }),
    );
    act(() => rare.result.current.enqueue(makeMsg('r-0')));
    await act(async () => {
      rare.result.current.dismiss('r-0');
      await rare.result.current.waitForBanterIdle();
    });
    for (let i = 1; i <= 9; i += 1) {
      act(() => rare.result.current.enqueue(makeMsg(`r-${i}`)));
      expect(rare.result.current.activeBanter).toBeNull();
    }
    act(() => rare.result.current.enqueue(makeMsg('r-10')));
    expect(rare.result.current.activeBanter?.id).toBe('r-10');

    const chatty = renderHook(() =>
      useBanterQueue({
        enabled: true,
        frequency: 'chatty',
        voiceEnabled: false,
        random: () => 0.1,
      }),
    );
    act(() => chatty.result.current.enqueue(makeMsg('c-0')));
    await act(async () => {
      chatty.result.current.dismiss('c-0');
      await chatty.result.current.waitForBanterIdle();
    });
    act(() => chatty.result.current.enqueue(makeMsg('c-1')));
    expect(chatty.result.current.activeBanter?.id).toBe('c-1');
  });
});

describe('useBanterQueue active audio protection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not cut off an actively playing .ogg clip on dismiss(), while clear() and mute still stop it', async () => {
    const instances: Array<{
      onended: (() => void) | null;
      onerror: (() => void) | null;
      pause: ReturnType<typeof vi.fn>;
    }> = [];
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        src = '';
        volume = 1;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause = vi.fn();
        play = () => Promise.resolve();
        constructor(src: string) {
          this.src = src;
          instances.push(this);
        }
      },
    );

    const { result, rerender } = renderHook(
      (props: { voiceEnabled: boolean }) =>
        useBanterQueue({
          enabled: true,
          frequency: 'normal',
          voiceEnabled: props.voiceEnabled,
          voiceVolume: 0.85,
        }),
      { initialProps: { voiceEnabled: true } },
    );

    act(() => {
      result.current.enqueue({
        ...makeMsg('ogg-1'),
        lineId: 'zorp_game_start_01',
        durationMs: 2000,
      });
    });
    expect(instances).toHaveLength(1);

    // Timer-driven dismiss must NOT pause active .ogg playback.
    act(() => {
      result.current.dismiss('ogg-1');
    });
    expect(instances[0]!.pause).not.toHaveBeenCalled();
    expect(result.current.activeBanter?.id).toBe('ogg-1');

    // Explicit mute stops playback cleanly.
    rerender({ voiceEnabled: false });
    expect(instances[0]!.pause).toHaveBeenCalledTimes(1);

    // Re-enable and verify explicit clear() stops playback cleanly.
    rerender({ voiceEnabled: true });
    await act(async () => {
      result.current.clear();
      await result.current.waitForBanterIdle();
    });
    act(() => {
      result.current.enqueue({
        ...makeMsg('ogg-3'),
        lineId: 'zorp_big_play_01',
        durationMs: 2000,
      });
    });
    expect(instances).toHaveLength(2);
    act(() => {
      result.current.clear();
    });
    expect(instances[1]!.pause).toHaveBeenCalledTimes(1);
    expect(result.current.activeBanter).toBeNull();
  });
});
