import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHARACTER_VOICES } from '../../../scripts/generate-voices';
import { CPU_CHARACTERS } from './characters';
import { createOfflineBanter, type BanterDomain } from './offlineBanter';
import { OFFLINE_BANTER_LINES } from './offlineBanterData';

interface ManifestEntry {
  readonly lineId: string;
  readonly characterId: string;
  readonly event: string;
  readonly tier: 'family' | 'adult';
  readonly domains?: readonly string[];
  readonly text: string;
  readonly durationMs: number;
}

interface ManifestFile {
  readonly version: number;
  readonly entries: readonly ManifestEntry[];
}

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

describe('banter manifest integrity', () => {
  it('maintains 1-to-1 parity between OFFLINE_BANTER_LINES and assets/audio/voices/manifest.json', () => {
    const manifestPath = resolve(__dirname, '../../../assets/audio/voices/manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ManifestFile;

    expect(manifest.entries.length).toBe(888);
    expect(OFFLINE_BANTER_LINES.length).toBe(manifest.entries.length);

    const tsById = new Map(OFFLINE_BANTER_LINES.map((l) => [l.lineId, l]));
    expect(tsById.size).toBe(OFFLINE_BANTER_LINES.length);

    const manifestIds = new Set<string>();
    const manifestChars = new Set<string>();
    for (const m of manifest.entries) {
      expect(manifestIds.has(m.lineId), `duplicate manifest lineId ${m.lineId}`).toBe(false);
      manifestIds.add(m.lineId);
      manifestChars.add(m.characterId);

      const ts = tsById.get(m.lineId);
      expect(ts, `missing TS entry for manifest lineId ${m.lineId}`).toBeDefined();
      expect(ts!.characterId).toBe(m.characterId);
      expect(ts!.tier).toBe(m.tier);
      expect(ts!.event).toBe(m.event);
      expect(ts!.text).toBe(m.text);
      expect(ts!.hasAudio).toBeUndefined();
    }

    for (const l of OFFLINE_BANTER_LINES) {
      expect(manifestIds.has(l.lineId), `orphaned TS lineId ${l.lineId}`).toBe(true);
    }

    // Every characterId in manifest.json must be explicitly mapped in CHARACTER_VOICES
    // with distinct voice names (zero fallback collision with Puck).
    const voiceNames = new Set<string>();
    expect(manifestChars.size).toBe(8);
    for (const charId of manifestChars) {
      const cfg = CHARACTER_VOICES[charId];
      expect(cfg, `missing CHARACTER_VOICES mapping for ${charId}`).toBeDefined();
      expect(voiceNames.has(cfg!.name), `duplicate voice name ${cfg!.name} for ${charId}`).toBe(
        false,
      );
      voiceNames.add(cfg!.name);
    }
  });
});

describe('offlineBanter domain filtering', () => {
  it('tags every offline banter line with at least one valid domain', () => {
    const valid = new Set<BanterDomain>(['card', 'board', 'dice', 'trail', 'any']);
    expect(OFFLINE_BANTER_LINES.length).toBe(888);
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
              expect(msg.lineId, `${char.id}/${domain}/${event}/${seq}`).toBeTruthy();
              expect(
                msg.line,
                `Card jargon leaked into ${domain} for ${char.id}/${event}: ${msg.line}`,
              ).not.toMatch(CARD_JARGON_RE);
              const entry = OFFLINE_BANTER_LINES.find((l) => l.lineId === msg.lineId);
              expect(entry).toBeDefined();
              expect(entry!.text).toBe(msg.line);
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

  it('returns non-empty lines with real lineIds for every character and event in card domain', () => {
    for (const char of CPU_CHARACTERS) {
      for (const event of CORE_EVENTS) {
        const msg = createOfflineBanter(1, char.id, event, 1, false, 'card');
        expect(msg.lineId).toBeTruthy();
        expect(msg.line.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('resolves exact manifest-backed lines for Yacht, Farkle, Dominoes, Board, and Wonder Trail across all 8 characters', () => {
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
          'board_big_move',
          'board_blocked',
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
          'trail_win',
          'trail_lose',
        ],
      },
    ];

    for (const group of gameEvents) {
      for (const char of CPU_CHARACTERS) {
        for (const event of group.events) {
          const msg = createOfflineBanter(1, char.id, event, 0, false, group.domain);
          expect(
            msg.lineId,
            `${char.id}/${group.domain}/${event} must carry a real manifest lineId`,
          ).toBe(`${char.id}_${event}_01`);
          expect(msg.line).not.toMatch(CARD_JARGON_RE);
          const matched = OFFLINE_BANTER_LINES.find(
            (l) =>
              l.lineId === msg.lineId &&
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

  it('routes board sub-events onto board_big_move and board_blocked manifest lines', () => {
    const bigMove = createOfflineBanter(1, 'zorp', 'chess_checkmate', 0, false, 'board');
    expect(bigMove.lineId).toBe('zorp_board_big_move_01');
    expect(bigMove.expression).toBe('celebrating');

    const blocked = createOfflineBanter(1, 'maya', 'chess_stalemate', 0, false, 'board');
    expect(blocked.lineId).toBe('maya_board_blocked_01');
    expect(blocked.expression).toBe('shocked');
  });
});
