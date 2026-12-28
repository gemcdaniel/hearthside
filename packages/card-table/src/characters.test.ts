import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CPU_CHARACTERS, resolveRandomOpponents } from './characters';

describe('resolveRandomOpponents', () => {
  it('picks varied characters across different rng values instead of sticking to one', () => {
    const picks = new Set<string>();
    for (let i = 0; i < CPU_CHARACTERS.length; i += 1) {
      const r = (i + 0.1) / CPU_CHARACTERS.length;
      const [cid] = resolveRandomOpponents(['random'], 1, () => r);
      picks.add(cid!);
    }
    expect(picks.size).toBe(CPU_CHARACTERS.length);
  });

  it('never duplicates characters across multi-CPU slots', () => {
    const picks = resolveRandomOpponents(['random', 'random', 'random'], 3, () => 0);
    expect(picks).toHaveLength(3);
    expect(new Set(picks).size).toBe(3);
  });

  it('pre-reserves explicit picks in later slots so earlier random slots never steal them', () => {
    // Slot 1 explicitly picks index 0 ('zorp'). Random slot 0 with rng=0 must skip 'zorp'.
    const picks = resolveRandomOpponents(['random', 'zorp', 'random'], 3, () => 0);
    expect(picks[1]).toBe('zorp');
    expect(picks[0]).not.toBe('zorp');
    expect(new Set(picks).size).toBe(3);
  });

  it('defaults all table games (v3.0 and v3.1.0) to random opponents', () => {
    const gamesRoot = resolve(import.meta.dirname, '../../../games');
    const gameFiles = [
      'crazyeights/src/ui/CrazyEightsGame.tsx',
      'gofish/src/ui/GoFishGame.tsx',
      'hearts/src/ui/HeartsGame.tsx',
      'euchre/src/ui/EuchreGame.tsx',
      'spades/src/ui/SpadesGame.tsx',
      'ginrummy/src/ui/GinRummyGame.tsx',
      'cribbage/src/ui/CribbageGame.tsx',
      'rummy500/src/ui/Rummy500Game.tsx',
      'connectfour/src/ui/ConnectFourGame.tsx',
      'checkers/src/ui/CheckersGame.tsx',
      'reversi/src/ui/ReversiGame.tsx',
    ];
    for (const rel of gameFiles) {
      const src = readFileSync(resolve(gamesRoot, rel), 'utf8');
      const match = src.match(/DEFAULT_PRESET\s*=\s*\{[\s\S]*?opponents:\s*\[([^\]]+)\]/);
      expect(match, `${rel} must declare DEFAULT_PRESET.opponents`).not.toBeNull();
      const entries = match![1]!
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      expect(entries.length, `${rel} opponents must be non-empty`).toBeGreaterThanOrEqual(1);
      for (const entry of entries) {
        expect(entry, `${rel} default opponent must be 'random'`).toBe("'random'");
      }
    }
  });
});
