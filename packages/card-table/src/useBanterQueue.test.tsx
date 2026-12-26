import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
