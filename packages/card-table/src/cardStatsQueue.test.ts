import { beforeEach, describe, expect, it } from 'vitest';
import { clearPendingCardStats } from './cardStatsQueue';

describe('cardStatsQueue cleanup', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('removes pending solo card stats for the specified profile on logout', () => {
    window.localStorage.setItem(
      'hearthside:cardstats-queue:u-alice',
      JSON.stringify([{ matchId: 'solo:hearts:1', gameId: 'hearts', won: true }]),
    );
    window.localStorage.setItem(
      'hearthside:cardstats-queue:u-bob',
      JSON.stringify([{ matchId: 'solo:spades:1', gameId: 'spades', won: false }]),
    );

    clearPendingCardStats('u-alice');

    expect(window.localStorage.getItem('hearthside:cardstats-queue:u-alice')).toBeNull();
    expect(window.localStorage.getItem('hearthside:cardstats-queue:u-bob')).not.toBeNull();
  });
});
