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
  crib_skunk: 'celebrating',
  pegging_31: 'happy',
  zero_hand: 'shocked',
  his_heels: 'happy',
  big_meld: 'happy',
  rummy_out: 'celebrating',
  buried_pickup: 'happy',
};

const CANONICAL_EVENT_MAP: Readonly<Record<string, string>> = {
  crib_skunk: 'win_round',
  pegging_31: 'big_play',
  zero_hand: 'bad_draw',
  his_heels: 'big_play',
  big_meld: 'big_play',
  rummy_out: 'win_round',
  buried_pickup: 'big_play',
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
  const canonicalEvent = CANONICAL_EVENT_MAP[event] ?? event;
  const familyPool = OFFLINE_BANTER_LINES.filter(
    (entry) =>
      entry.characterId === characterId &&
      entry.event === canonicalEvent &&
      entry.tier === 'family',
  );
  const adultPool = allowAdult
    ? OFFLINE_BANTER_LINES.filter(
        (entry) =>
          entry.characterId === characterId &&
          entry.event === canonicalEvent &&
          entry.tier === 'adult',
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
