import { describe, expect, it } from 'vitest';
import { CPU_CHARACTERS } from './characters';
import { createOfflineBanter, type BanterDomain } from './offlineBanter';
import { OFFLINE_BANTER_LINES } from './offlineBanterData';

const CORE_EVENTS = [
  'game_start',
  'big_play',
  'got_blocked',
  'bad_draw',
  'win_round',
  'lose_round',
  'human_hesitating',
] as const;

const NON_CARD_DOMAINS: readonly BanterDomain[] = ['board', 'dice', 'trail'];

const CARD_JARGON_RE =
  /\b(card|cards|cardboard|shuffle|shuffled|shuffling|deck|decks|dealt|trick|tricks|parchment|rectangle|rectangles|meld|crib|discard|spade|spades|bluff|bluffing|hoist|scorecard)\b/i;

describe('offlineBanter domain filtering', () => {
  it('tags every offline banter line with at least one valid domain', () => {
    const valid = new Set<BanterDomain>(['card', 'board', 'dice', 'trail', 'any']);
    expect(OFFLINE_BANTER_LINES.length).toBeGreaterThan(288);
    for (const line of OFFLINE_BANTER_LINES) {
      expect(line.domains.length).toBeGreaterThan(0);
      for (const domain of line.domains) {
        expect(valid.has(domain)).toBe(true);
      }
      if (line.domains.includes('any')) {
        expect(line.text).not.toMatch(CARD_JARGON_RE);
      }
    }
  });

  it('never emits card-only lines or card jargon for board, dice, or trail domains', () => {
    for (const char of CPU_CHARACTERS) {
      for (const domain of NON_CARD_DOMAINS) {
        for (const event of CORE_EVENTS) {
          for (const allowAdult of [false, true]) {
            for (let seq = 0; seq <= 12; seq++) {
              const msg = createOfflineBanter(1, char.id, event, seq, allowAdult, domain);
              expect(
                msg.line.trim().length,
                `${char.id}/${domain}/${event}/${seq}`,
              ).toBeGreaterThan(0);
              expect(msg.line).not.toBe('Good game!');
              expect(
                msg.line,
                `Card jargon leaked into ${domain} for ${char.id}/${event}: ${msg.line}`,
              ).not.toMatch(CARD_JARGON_RE);
              const entry = OFFLINE_BANTER_LINES.find(
                (l) =>
                  l.characterId === char.id &&
                  l.text === msg.line &&
                  (msg.lineId ? l.lineId === msg.lineId : l.hasAudio === false),
              );
              expect(entry).toBeDefined();
              expect(
                entry!.domains.includes(domain) || entry!.domains.includes('any'),
                `${entry!.lineId} has domains ${entry!.domains.join(',')} not matching ${domain}`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('returns non-empty lines for every character and event in card domain', () => {
    for (const char of CPU_CHARACTERS) {
      for (const event of CORE_EVENTS) {
        const msg = createOfflineBanter(1, char.id, event, 1, false, 'card');
        expect(msg.lineId).toBeTruthy();
        expect(msg.line.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
