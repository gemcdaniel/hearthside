import { describe, expect, it } from 'vitest';
import { selectCoreVoiceUrls } from './voiceCacheWarmer';

describe('selectCoreVoiceUrls', () => {
  it('selects only core family-tier _01 clips and respects character filtering', () => {
    const manifest = {
      entries: [
        { lineId: 'zorp_game_start_01', characterId: 'zorp', event: 'game_start', tier: 'family' },
        { lineId: 'zorp_game_start_02', characterId: 'zorp', event: 'game_start', tier: 'family' },
        { lineId: 'zorp_big_play_01', characterId: 'zorp', event: 'big_play', tier: 'family' },
        { lineId: 'zorp_big_play_01', characterId: 'zorp', event: 'big_play', tier: 'adult' },
        { lineId: 'maya_win_hand_01', characterId: 'maya', event: 'win_hand', tier: 'family' },
        { lineId: 'maya_idle_01', characterId: 'maya', event: 'idle', tier: 'family' },
      ],
    };

    expect(selectCoreVoiceUrls(manifest)).toEqual([
      '/assets/audio/voices/zorp/zorp_game_start_01.ogg',
      '/assets/audio/voices/zorp/zorp_big_play_01.ogg',
      '/assets/audio/voices/maya/maya_win_hand_01.ogg',
    ]);

    expect(selectCoreVoiceUrls(manifest, ['maya'])).toEqual([
      '/assets/audio/voices/maya/maya_win_hand_01.ogg',
    ]);
  });
});
