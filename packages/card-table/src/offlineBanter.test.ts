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

  it('allows non-card domains to draw from both domain-specific lines and voiced any .ogg lines', () => {
    for (const domain of NON_CARD_DOMAINS) {
      let sawVoicedAny = false;
      let sawDomainOnly = false;
      for (let seq = 0; seq < 16; seq++) {
        const msg = createOfflineBanter(1, 'zorp', 'big_play', seq, false, domain);
        expect(msg.line).not.toMatch(CARD_JARGON_RE);
        if (msg.lineId) {
          sawVoicedAny = true;
          const entry = OFFLINE_BANTER_LINES.find((l) => l.lineId === msg.lineId);
          expect(entry?.domains).toContain('any');
        } else {
          sawDomainOnly = true;
        }
      }
      expect(sawVoicedAny, `expected voiced 'any' line in ${domain}`).toBe(true);
      expect(sawDomainOnly, `expected domain-specific line in ${domain}`).toBe(true);
    }
  });

  it('resolves exact event-specific lines for Yacht, Farkle, Dominoes, and Wonder Trail across all 8 characters', () => {
    const gameEvents: readonly { domain: BanterDomain; events: readonly string[] }[] = [
      {
        domain: 'dice',
        events: [
          'yacht_five_of_a_kind',
          'yacht_upper_bonus',
          'yacht_straight_or_full_house',
          'yacht_scratch',
          'yacht_final_round',
          'farkle_hot_dice',
          'farkle_greedy_roll',
          'farkle_bust',
          'farkle_big_bank',
          'farkle_final_round',
        ],
      },
      {
        domain: 'board',
        events: [
          'domino_double_play',
          'domino_draw_forced',
          'domino_all_fives',
          'domino_blocked',
          'domino_round_win',
        ],
      },
      {
        domain: 'trail',
        events: [
          'trail_shortcut',
          'trail_sticky',
          'trail_double_card',
          'trail_landmark_forward',
          'trail_landmark_back',
          'trail_close_finish',
        ],
      },
    ];

    for (const group of gameEvents) {
      for (const char of CPU_CHARACTERS) {
        for (const event of group.events) {
          const msg = createOfflineBanter(1, char.id, event, 0, false, group.domain);
          expect(
            msg.lineId,
            `${char.id}/${group.domain}/${event} should omit lineId`,
          ).toBeUndefined();
          expect(msg.line).not.toMatch(CARD_JARGON_RE);
          const matched = OFFLINE_BANTER_LINES.find(
            (l) =>
              l.characterId === char.id &&
              l.event === event &&
              l.domains.includes(group.domain) &&
              l.text === msg.line,
          );
          expect(
            matched,
            `missing exact match for ${char.id}/${group.domain}/${event}`,
          ).toBeDefined();
        }
      }
    }
  });
});
