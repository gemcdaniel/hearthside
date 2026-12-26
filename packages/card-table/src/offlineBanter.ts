import { OFFLINE_BANTER_LINES } from './offlineBanterData';
import type { BanterMessage, CharacterId, Expression } from './types';

const BANTER_EXPR: Readonly<Record<string, Expression>> = {
  game_start: 'happy',
  big_play: 'happy',
  got_blocked: 'shocked',
  bad_draw: 'shocked',
  win_trick: 'happy',
  win_round: 'celebrating',
  lose_round: 'idle',
  human_hesitating: 'thinking',
};

/**
 * Selects a canonical banter line from the generated voice manifest so offline Solo
 * matches carry a real `lineId` matching `assets/audio/voices/{characterId}/{lineId}.ogg`.
 */
export function createOfflineBanter(
  seatIndex: number,
  characterId: CharacterId,
  event: string,
  seq: number,
  allowAdult = false,
): BanterMessage {
  const familyPool = OFFLINE_BANTER_LINES.filter(
    (entry) =>
      entry.characterId === characterId && entry.event === event && entry.tier === 'family',
  );
  const adultPool = allowAdult
    ? OFFLINE_BANTER_LINES.filter(
        (entry) =>
          entry.characterId === characterId && entry.event === event && entry.tier === 'adult',
      )
    : [];
  const pool = adultPool.length > 0 && seq % 3 === 0 ? adultPool : familyPool;
  const fallbackPool =
    pool.length > 0
      ? pool
      : OFFLINE_BANTER_LINES.filter(
          (entry) => entry.characterId === characterId && (allowAdult || entry.tier === 'family'),
        );
  const picked = fallbackPool[Math.abs(seq) % Math.max(1, fallbackPool.length)];
  const expression = BANTER_EXPR[event] ?? 'idle';

  if (!picked) {
    return {
      id: `solo-b-${seq}`,
      seatIndex,
      characterId,
      expression,
      tier: 'family',
      line: 'Good game!',
      durationMs: 2200,
    };
  }

  return {
    id: `solo-b-${seq}`,
    seatIndex,
    characterId,
    expression,
    lineId: picked.lineId,
    tier: picked.tier,
    line: picked.text,
    durationMs: picked.durationMs,
  };
}
