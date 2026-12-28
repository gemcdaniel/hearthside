import aureliaSprites from '../../../assets/characters/aurelia-sprites.webp';
import barnabySprites from '../../../assets/characters/barnaby-sprites.webp';
import captainSalSprites from '../../../assets/characters/captain-sal-sprites.webp';
import leoSprites from '../../../assets/characters/leo-sprites.webp';
import mayaSprites from '../../../assets/characters/maya-sprites.webp';
import nanaRuthSprites from '../../../assets/characters/nana-ruth-sprites.webp';
import pipSprites from '../../../assets/characters/pip-sprites.webp';
import zorpSprites from '../../../assets/characters/zorp-sprites.webp';
import type { CharacterId, CpuCharacterMeta, Expression, OpponentSlotSelection } from './types';

export const EXPRESSION_FRAME_INDEX: Readonly<Record<Expression, number>> = {
  idle: 0,
  thinking: 1,
  happy: 2,
  shocked: 3,
  celebrating: 4,
};

export const CHARACTER_SPRITE_URLS: Readonly<Record<CharacterId, string>> = {
  zorp: zorpSprites,
  pip: pipSprites,
  aurelia: aureliaSprites,
  barnaby: barnabySprites,
  nana_ruth: nanaRuthSprites,
  leo: leoSprites,
  captain_sal: captainSalSprites,
  maya: mayaSprites,
};

export const CPU_CHARACTERS: readonly CpuCharacterMeta[] = [
  {
    id: 'zorp',
    name: 'Zorp',
    species: 'Alien',
    playstyleLabel: 'Analytical',
    tagline: 'Calculates the odds across three galaxies.',
    spriteUrl: zorpSprites,
  },
  {
    id: 'pip',
    name: 'Pip',
    species: 'Axolotl',
    playstyleLabel: 'Wildcard',
    tagline: 'Pure vibes, unpredictable draws, zero regrets.',
    spriteUrl: pipSprites,
  },
  {
    id: 'aurelia',
    name: 'Aurelia',
    species: 'Unicorn',
    playstyleLabel: 'Aggressive',
    tagline: 'Plays every trump card with royal flair.',
    spriteUrl: aureliaSprites,
  },
  {
    id: 'barnaby',
    name: 'Barnaby',
    species: 'Bear',
    playstyleLabel: 'Defensive',
    tagline: 'Patient, cozy, and tough to catch off guard.',
    spriteUrl: barnabySprites,
  },
  {
    id: 'nana_ruth',
    name: 'Nana Ruth',
    species: 'Human',
    playstyleLabel: 'Card Shark',
    tagline: 'Offers you cookies while counting every spade.',
    spriteUrl: nanaRuthSprites,
  },
  {
    id: 'leo',
    name: 'Leo',
    species: 'Human',
    playstyleLabel: 'Tempo',
    tagline: 'Always pushing the pace and seizing the lead.',
    spriteUrl: leoSprites,
  },
  {
    id: 'captain_sal',
    name: 'Captain Sal',
    species: 'Human',
    playstyleLabel: 'Gambler',
    tagline: 'Trusts the wind, luck, and one bold call.',
    spriteUrl: captainSalSprites,
  },
  {
    id: 'maya',
    name: 'Maya',
    species: 'Human',
    playstyleLabel: 'Adaptive',
    tagline: 'Reads the table quietly and shifts gears fast.',
    spriteUrl: mayaSprites,
  },
];

export const CPU_CHARACTER_MAP: Readonly<Record<CharacterId, CpuCharacterMeta>> = {
  zorp: CPU_CHARACTERS[0]!,
  pip: CPU_CHARACTERS[1]!,
  aurelia: CPU_CHARACTERS[2]!,
  barnaby: CPU_CHARACTERS[3]!,
  nana_ruth: CPU_CHARACTERS[4]!,
  leo: CPU_CHARACTERS[5]!,
  captain_sal: CPU_CHARACTERS[6]!,
  maya: CPU_CHARACTERS[7]!,
};

export function getCharacterById(id: CharacterId): CpuCharacterMeta {
  return CPU_CHARACTER_MAP[id];
}

export function resolveRandomOpponents(
  selections: readonly OpponentSlotSelection[],
  count: number,
  rng: () => number = Math.random,
): CharacterId[] {
  const safeCount = Math.max(0, count);
  const reserved = new Set<CharacterId>();
  for (let i = 0; i < safeCount; i += 1) {
    const sel = selections[i];
    if (sel && sel !== 'random' && sel in CPU_CHARACTER_MAP) {
      reserved.add(sel);
    }
  }

  const used = new Set<CharacterId>();
  const result: CharacterId[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const sel = selections[i];
    if (sel && sel !== 'random' && sel in CPU_CHARACTER_MAP && !used.has(sel)) {
      used.add(sel);
      result.push(sel);
      continue;
    }
    const unreserved = CPU_CHARACTERS.filter((c) => !used.has(c.id) && !reserved.has(c.id));
    const unused = CPU_CHARACTERS.filter((c) => !used.has(c.id));
    const pool = unreserved.length > 0 ? unreserved : unused.length > 0 ? unused : CPU_CHARACTERS;
    const rawIdx = Math.floor(rng() * pool.length);
    const idx = Math.max(0, Math.min(pool.length - 1, rawIdx));
    const chosen = pool[idx] ?? CPU_CHARACTERS[0]!;
    used.add(chosen.id);
    result.push(chosen.id);
  }
  return result;
}
