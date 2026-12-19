import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import {
  completeOfflineOnboarding,
  expectAllVisibleImagesLoaded,
  expectNoSevereAxeViolations,
  goToTab,
  THEME_MODES,
} from './helpers/shell';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..');
const WEB_DIST_DIR = path.resolve(REPO_ROOT, 'apps/web/dist');

const COMMON_WORDS = [
  'ACE',
  'ACT',
  'ADD',
  'AGE',
  'AGO',
  'AID',
  'AIM',
  'AIR',
  'ALE',
  'ALL',
  'AND',
  'ANT',
  'ANY',
  'APE',
  'ARC',
  'ARE',
  'ARK',
  'ARM',
  'ART',
  'ASH',
  'ASK',
  'ATE',
  'BAD',
  'BAG',
  'BAN',
  'BAR',
  'BAT',
  'BAY',
  'BED',
  'BEE',
  'BET',
  'BID',
  'BIG',
  'BIN',
  'BIT',
  'BOW',
  'BOX',
  'BOY',
  'BUD',
  'BUG',
  'BUN',
  'BUS',
  'BUT',
  'BUY',
  'CAB',
  'CAN',
  'CAP',
  'CAR',
  'CAT',
  'COB',
  'COD',
  'COG',
  'COP',
  'COT',
  'COW',
  'CRY',
  'CUB',
  'CUP',
  'CUT',
  'DAB',
  'DAD',
  'DAM',
  'DAY',
  'DEN',
  'DEW',
  'DID',
  'DIE',
  'DIG',
  'DIM',
  'DIP',
  'DOC',
  'DOE',
  'DOG',
  'DON',
  'DOT',
  'DRY',
  'DUB',
  'DUD',
  'DUE',
  'DUG',
  'DYE',
  'EAR',
  'EAT',
  'EEL',
  'EGG',
  'ELF',
  'ELK',
  'ELM',
  'EMU',
  'END',
  'ERA',
  'EVE',
  'EWE',
  'EYE',
  'FAN',
  'FAR',
  'FAT',
  'FED',
  'FEE',
  'FEN',
  'FEW',
  'FIG',
  'FIN',
  'FIR',
  'FIT',
  'FIX',
  'FLY',
  'FOB',
  'FOE',
  'FOG',
  'FOR',
  'FOX',
  'FRY',
  'FUN',
  'FUR',
  'GAB',
  'GAG',
  'GAL',
  'GAP',
  'GAS',
  'GAY',
  'GEL',
  'GEM',
  'GET',
  'GIG',
  'GIN',
  'GNU',
  'GOB',
  'GOD',
  'GOT',
  'GUM',
  'GUN',
  'GUT',
  'GUY',
  'HAD',
  'HAG',
  'HAM',
  'HAS',
  'HAT',
  'HAY',
  'HEM',
  'HEN',
  'HER',
  'HEW',
  'HEX',
  'HEY',
  'HID',
  'HIM',
  'HIP',
  'HIS',
  'HIT',
  'HOB',
  'HOD',
  'HOG',
  'HOP',
  'HOT',
  'HOW',
  'HUB',
  'HUE',
  'HUG',
  'HUM',
  'HUT',
  'ICE',
  'ICY',
  'ILL',
  'IMP',
  'INK',
  'INN',
  'ION',
  'IRE',
  'IRK',
  'ITS',
  'IVY',
  'JAB',
  'JAG',
  'JAM',
  'JAR',
  'JAW',
  'JAY',
  'JET',
  'JIG',
  'JOB',
  'JOG',
  'JOT',
  'JOY',
  'JUG',
  'JUT',
  'KEG',
  'KEN',
  'KEY',
  'KID',
  'KIN',
  'KIT',
  'LAB',
  'LAC',
  'LAD',
  'LAG',
  'LAP',
  'LAW',
  'LAX',
  'LAY',
  'LEA',
  'LED',
  'LEG',
  'LET',
  'LID',
  'LIE',
  'LIP',
  'LIT',
  'LOB',
  'LOG',
  'LOP',
  'LOT',
  'LOW',
  'LUG',
  'MAD',
  'MAN',
  'MAP',
  'MAR',
  'MAT',
  'MAW',
  'MAY',
  'MEN',
  'MET',
  'MID',
  'MIX',
  'MOB',
  'MOD',
  'MOM',
  'MOP',
  'MOW',
  'MUD',
  'MUG',
  'NAB',
  'NAG',
  'NAP',
  'NAY',
  'NET',
  'NEW',
  'NIB',
  'NIL',
  'NIP',
  'NIT',
  'NOB',
  'NOD',
  'NOR',
  'NOT',
  'NOW',
  'NUN',
  'NUT',
  'OAF',
  'OAK',
  'OAR',
  'OAT',
  'ODD',
  'ODE',
  'OFF',
  'OFT',
  'OHM',
  'OIL',
  'OLD',
  'ONE',
  'OPT',
  'ORB',
  'ORE',
  'OUR',
  'OUT',
  'OVA',
  'OWE',
  'OWL',
  'OWN',
  'PAD',
  'PAL',
  'PAN',
  'PAP',
  'PAR',
  'PAT',
  'PAW',
  'PAY',
  'PEA',
  'PEG',
  'PEN',
  'PEP',
  'PER',
  'PET',
  'PEW',
  'PIE',
  'PIG',
  'PIN',
  'PIT',
  'PLY',
  'POD',
  'POP',
  'POT',
  'POW',
  'PRY',
  'PUB',
  'PUG',
  'PUN',
  'PUP',
  'PUS',
  'PUT',
  'RAG',
  'RAM',
  'RAN',
  'RAP',
  'RAT',
  'RAW',
  'RAY',
  'RED',
  'REF',
  'REP',
  'RIB',
  'RID',
  'RIG',
  'RIM',
  'RIP',
  'ROB',
  'ROD',
  'ROE',
  'ROT',
  'ROW',
  'RUB',
  'RUG',
  'RUM',
  'RUN',
  'RUT',
  'RYE',
  'SAC',
  'SAD',
  'SAG',
  'SAP',
  'SAT',
  'SAW',
  'SAY',
  'SEA',
  'SEC',
  'SEE',
  'SET',
  'SEW',
  'SHE',
  'SHY',
  'SIN',
  'SIP',
  'SIR',
  'SIS',
  'SIT',
  'SIX',
  'SKI',
  'SKY',
  'SLY',
  'SOB',
  'SOD',
  'SON',
  'SOP',
  'SOT',
  'SOW',
  'SOY',
  'SPA',
  'SPY',
  'STY',
  'SUB',
  'SUE',
  'SUM',
  'SUN',
  'SUP',
  'TAB',
  'TAD',
  'TAG',
  'TAN',
  'TAP',
  'TAR',
  'TAT',
  'TAX',
  'TEA',
  'TED',
  'TEE',
  'TEN',
  'THE',
  'THY',
  'TIC',
  'TIE',
  'TIN',
  'TIP',
  'TOE',
  'TOG',
  'TOM',
  'TON',
  'TOO',
  'TOP',
  'TOT',
  'TOW',
  'TOY',
  'TRY',
  'TUB',
  'TUG',
  'TWO',
  'URN',
  'USE',
  'VAN',
  'VAT',
  'VET',
  'VEX',
  'VIA',
  'VIE',
  'VOW',
  'WAD',
  'WAG',
  'WAR',
  'WAS',
  'WAX',
  'WAY',
  'WEB',
  'WED',
  'WEE',
  'WET',
  'WHO',
  'WHY',
  'WIG',
  'WIN',
  'WIT',
  'WOE',
  'WOG',
  'WOK',
  'WON',
  'WOO',
  'WOW',
  'WRY',
  'YAM',
  'YAP',
  'YAW',
  'YEA',
  'YES',
  'YET',
  'YEW',
  'YIP',
  'YOU',
  'ZAP',
  'ZED',
  'ZEE',
  'ZEN',
  'ZIG',
  'ZIP',
  'ZIT',
  'ZOO',
  'ABLE',
  'AREA',
  'ARMY',
  'AWAY',
  'BABY',
  'BACK',
  'BALL',
  'BAND',
  'BANK',
  'BARN',
  'BASE',
  'BATH',
  'BEAR',
  'BEAT',
  'BEEN',
  'BELL',
  'BELT',
  'BEND',
  'BEST',
  'BILL',
  'BIRD',
  'BITE',
  'BLOW',
  'BLUE',
  'BOAT',
  'BODY',
  'BONE',
  'BOOK',
  'BOOT',
  'BORN',
  'BOTH',
  'BOWL',
  'BURN',
  'BUSY',
  'CAKE',
  'CALL',
  'CALM',
  'CAME',
  'CAMP',
  'CARD',
  'CARE',
  'CART',
  'CASE',
  'CAST',
  'CAVE',
  'CENT',
  'CHAT',
  'CHIP',
  'CITY',
  'CLAP',
  'CLAY',
  'CLIP',
  'CLUB',
  'COAT',
  'CODE',
  'COIN',
  'COLD',
  'COME',
  'COOK',
  'COOL',
  'COPE',
  'COPY',
  'CORD',
  'CORE',
  'CORN',
  'COST',
  'CREW',
  'CROP',
  'CUBE',
  'CURE',
  'CUTE',
  'DARE',
  'DARK',
  'DASH',
  'DATA',
  'DATE',
  'DAWN',
  'DAYS',
  'DEAD',
  'DEAL',
  'DEAR',
  'DECK',
  'DEEP',
  'DEER',
  'DESK',
  'DIAL',
  'DICE',
  'DIET',
  'DIRT',
  'DISH',
  'DIVE',
  'DOCK',
  'DOES',
  'DONE',
  'DOOR',
  'DOWN',
  'DRAW',
  'DROP',
  'DRUM',
  'DUCK',
  'DUST',
  'DUTY',
  'EACH',
  'EARN',
  'EASE',
  'EAST',
  'EASY',
  'EDGE',
  'ELSE',
  'EVEN',
  'EVER',
  'FACE',
  'FACT',
  'FADE',
  'FAIL',
  'FAIR',
  'FALL',
  'FAME',
  'FARM',
  'FAST',
  'FATE',
  'FEAR',
  'FEED',
  'FEEL',
  'FEET',
  'FELL',
  'FELT',
  'FILE',
  'FILL',
  'FILM',
  'FIND',
  'FINE',
  'FIRE',
  'FIRM',
  'FISH',
  'FIVE',
  'FLAG',
  'FLAT',
  'FLOW',
  'FOLD',
  'FOLK',
  'FOOD',
  'FOOL',
  'FOOT',
  'FORD',
  'FORK',
  'FORM',
  'FORT',
  'FOUR',
  'FREE',
  'FROG',
  'FROM',
  'FUEL',
  'FULL',
  'FUND',
  'FUSE',
  'GAIN',
  'GAME',
  'GATE',
  'GAVE',
  'GEAR',
  'GIFT',
  'GIRL',
  'GIVE',
  'GLAD',
  'GLOW',
  'GLUE',
  'GOAL',
  'GOAT',
  'GOES',
  'GOLD',
  'GOLF',
  'GONE',
  'GOOD',
  'GRAB',
  'GRAY',
  'GREW',
  'GRID',
  'GRIN',
  'GROW',
  'GULF',
  'HAIR',
  'HALF',
  'HALL',
  'HAND',
  'HANG',
  'HARD',
  'HARM',
  'HATE',
  'HAVE',
  'HEAD',
  'HEAR',
  'HEAT',
  'HELD',
  'HELP',
  'HERB',
  'HERE',
  'HERO',
  'HIDE',
  'HIGH',
  'HILL',
  'HINT',
  'HIRE',
  'HOLD',
  'HOLE',
  'HOME',
  'HOPE',
  'HORN',
  'HOSE',
  'HOST',
  'HOUR',
  'HUGE',
  'HUNT',
  'HURT',
  'IDEA',
  'IDLE',
  'INCH',
  'INTO',
  'IRON',
  'ITEM',
  'JOIN',
  'JOKE',
  'JUMP',
  'JUNE',
  'JURY',
  'JUST',
  'KEEN',
  'KEEP',
  'KEPT',
  'KICK',
  'KILL',
  'KIND',
  'KING',
  'KISS',
  'KNEE',
  'KNEW',
  'KNOT',
  'KNOW',
  'LACK',
  'LADY',
  'LAID',
  'LAKE',
  'LAMP',
  'LAND',
  'LANE',
  'LAST',
  'LATE',
  'LEAD',
  'LEAF',
  'LEAN',
  'LEFT',
  'LEND',
  'LENS',
  'LESS',
  'LIAR',
  'LIFE',
  'LIFT',
  'LIKE',
  'LINE',
  'LINK',
  'LION',
  'LIST',
  'LIVE',
  'LOAD',
  'LOAF',
  'LOAN',
  'LOCK',
  'LOGO',
  'LONG',
  'LOOK',
  'LOOP',
  'LORD',
  'LOSE',
  'LOSS',
  'LOST',
  'LOTS',
  'LOUD',
  'LOVE',
  'LUCK',
  'LUMP',
  'LUNG',
  'MADE',
  'MAIL',
  'MAIN',
  'MAKE',
  'MALE',
  'MALL',
  'MANY',
  'MARK',
  'MARS',
  'MASK',
  'MASS',
  'MATE',
  'MAZE',
  'MEAL',
  'MEAN',
  'MEAT',
  'MEET',
  'MELT',
  'MEND',
  'MENU',
  'MESS',
  'MILD',
  'MILE',
  'MILK',
  'MILL',
  'MIND',
  'MINE',
  'MINT',
  'MISS',
  'MODE',
  'MOOD',
  'MOON',
  'MORE',
  'MOSS',
  'MOST',
  'MOVE',
  'MUCH',
  'MUST',
  'NAME',
  'NEAR',
  'NEAT',
  'NECK',
  'NEED',
  'NEST',
  'NEWS',
  'NEXT',
  'NICE',
  'NINE',
  'NODE',
  'NONE',
  'NOON',
  'NORM',
  'NOSE',
  'NOTE',
  'OKAY',
  'ONCE',
  'ONLY',
  'ONTO',
  'OPEN',
  'OVEN',
  'OVER',
  'PACE',
  'PACK',
  'PAGE',
  'PAID',
  'PAIN',
  'PAIR',
  'PALE',
  'PALM',
  'PANE',
  'PARK',
  'PART',
  'PASS',
  'PAST',
  'PATH',
  'PEAK',
  'PEAR',
  'PEEL',
  'PEER',
  'PICK',
  'PIKE',
  'PILE',
  'PINE',
  'PINK',
  'PIPE',
  'PLAN',
  'PLAY',
  'PLOT',
  'PLUG',
  'PLUM',
  'PLUS',
  'POEM',
  'POET',
  'POLE',
  'POLL',
  'POND',
  'POOL',
  'POOR',
  'PORT',
  'POSE',
  'POST',
  'POUR',
  'PRAY',
  'PULL',
  'PUMP',
  'PURE',
  'PUSH',
  'QUIT',
  'RACE',
  'RACK',
  'RAGE',
  'RAIL',
  'RAIN',
  'RAKE',
  'RANK',
  'RARE',
  'RATE',
  'READ',
  'REAL',
  'REAR',
  'RELY',
  'RENT',
  'REST',
  'RICE',
  'RICH',
  'RIDE',
  'RING',
  'RISE',
  'RISK',
  'ROAD',
  'ROAM',
  'ROAR',
  'ROCK',
  'RODE',
  'ROLE',
  'ROLL',
  'ROOF',
  'ROOM',
  'ROOT',
  'ROPE',
  'ROSE',
  'RULE',
  'RUSH',
  'RUST',
  'SAFE',
  'SAID',
  'SAIL',
  'SAKE',
  'SALE',
  'SALT',
  'SAME',
  'SAND',
  'SANE',
  'SAVE',
  'SCAN',
  'SEAL',
  'SEAM',
  'SEAT',
  'SEED',
  'SEEK',
  'SEEM',
  'SEEN',
  'SELF',
  'SELL',
  'SEND',
  'SENT',
  'SHED',
  'SHIP',
  'SHOE',
  'SHOP',
  'SHOT',
  'SHOW',
  'SHUT',
  'SICK',
  'SIDE',
  'SIGH',
  'SIGN',
  'SILK',
  'SING',
  'SINK',
  'SITE',
  'SIZE',
  'SKIN',
  'SKIP',
  'SLAB',
  'SLAM',
  'SLAP',
  'SLID',
  'SLIM',
  'SLIP',
  'SLOW',
  'SNAP',
  'SNOW',
  'SOAK',
  'SOAP',
  'SOAR',
  'SOCK',
  'SOFA',
  'SOFT',
  'SOIL',
  'SOLD',
  'SOLE',
  'SOME',
  'SONG',
  'SOON',
  'SORT',
  'SOUL',
  'SOUP',
  'SOUR',
  'SPIN',
  'SPOT',
  'STAR',
  'STAY',
  'STEM',
  'STEP',
  'STIR',
  'STOP',
  'SUIT',
  'SURE',
  'SWAM',
  'SWIM',
  'TAIL',
  'TAKE',
  'TALE',
  'TALK',
  'TALL',
  'TAME',
  'TANK',
  'TAPE',
  'TASK',
  'TEAM',
  'TEAR',
  'TELL',
  'TEND',
  'TENT',
  'TERM',
  'TEST',
  'TEXT',
  'THAN',
  'THAT',
  'THEM',
  'THEN',
  'THEY',
  'THIN',
  'THIS',
  'TIDE',
  'TIDY',
  'TILE',
  'TILL',
  'TIME',
  'TINY',
  'TIRE',
  'TOAD',
  'TOLD',
  'TOLL',
  'TONE',
  'TOOK',
  'TOOL',
  'TORN',
  'TOUR',
  'TOWN',
  'TRAP',
  'TRAY',
  'TREE',
  'TRIM',
  'TRIP',
  'TRUE',
  'TUBE',
  'TUCK',
  'TUNE',
  'TURN',
  'TWIN',
  'TYPE',
  'UNIT',
  'UPON',
  'USED',
  'USER',
  'VALE',
  'VANE',
  'VARY',
  'VAST',
  'VENT',
  'VERB',
  'VERY',
  'VEST',
  'VIEW',
  'VINE',
  'VOID',
  'VOTE',
  'WADE',
  'WAGE',
  'WAIT',
  'WAKE',
  'WALK',
  'WALL',
  'WANT',
  'WARD',
  'WARM',
  'WARN',
  'WASH',
  'WAVE',
  'WEAK',
  'WEAR',
  'WEED',
  'WEEK',
  'WELL',
  'WENT',
  'WERE',
  'WEST',
  'WHAT',
  'WHEN',
  'WHOM',
  'WIDE',
  'WIFE',
  'WILD',
  'WILL',
  'WIND',
  'WINE',
  'WING',
  'WINK',
  'WIRE',
  'WISE',
  'WISH',
  'WITH',
  'WOOD',
  'WOOL',
  'WORD',
  'WORE',
  'WORK',
  'WORM',
  'WORN',
  'WRAP',
  'YARD',
  'YARN',
  'YEAR',
  'YELL',
  'YOUR',
  'ZERO',
  'ZONE',
  'ZOOM',
];

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/healthz`);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still starting up.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for Go server healthz at ${baseUrl}`);
}

async function auditAllFourThemeModes(page: Page, labelPrefix: string): Promise<void> {
  const original = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme') ?? 'clean-minimal',
    mode: document.documentElement.getAttribute('data-mode') ?? 'light',
  }));
  try {
    for (const variant of THEME_MODES) {
      await page.evaluate(
        ([theme, mode]) => {
          document.documentElement.setAttribute('data-theme', theme);
          document.documentElement.setAttribute('data-mode', mode);
        },
        [variant.themeId, variant.modeId],
      );
      await expect(page.locator('body')).toHaveCSS('background-color', variant.bodyBgRgb);
      await expectNoSevereAxeViolations(
        page,
        `${labelPrefix} (${variant.themeId}/${variant.modeId})`,
      );
    }
  } finally {
    await page.evaluate(
      ([theme, mode]) => {
        document.documentElement.setAttribute('data-theme', theme);
        document.documentElement.setAttribute('data-mode', mode);
      },
      [original.theme, original.mode],
    );
  }
}

async function expectZeroOverflowAndHiddenNav(page: Page, label: string): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
  const layout = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    layout.scrollHeight,
    `${label}: vertical overflow (${layout.scrollHeight} > ${layout.innerHeight})`,
  ).toBeLessThanOrEqual(layout.innerHeight);
  expect(
    layout.scrollWidth,
    `${label}: horizontal overflow (${layout.scrollWidth} > ${layout.innerWidth})`,
  ).toBeLessThanOrEqual(layout.innerWidth);
}

async function readRenderedBoard(page: Page): Promise<{ cells: string[]; size: number }> {
  return page.evaluate(() => {
    const tiles = Array.from(document.querySelectorAll('.hs-lg-board .hs-lg-tile'));
    const cells = tiles.map((el) => {
      const txt = (el.textContent ?? '').trim().toUpperCase();
      return txt === 'QU' ? 'QU' : txt.slice(0, 1);
    });
    const size = Math.round(Math.sqrt(cells.length));
    return { cells, size };
  });
}

function findWordOnBoard(
  cells: readonly string[],
  size: number,
  word: string,
): Array<{ row: number; col: number }> | null {
  const visited = new Uint8Array(size * size);
  const pathOut: Array<{ row: number; col: number }> = [];

  function dfs(r: number, c: number, pos: number): boolean {
    const idx = r * size + c;
    const tile = cells[idx] ?? '';
    if (!tile || !word.startsWith(tile, pos)) {
      return false;
    }
    const nextPos = pos + tile.length;
    visited[idx] = 1;
    pathOut.push({ row: r, col: c });
    if (nextPos === word.length) {
      return true;
    }
    for (const [dr, dc] of DIRECTIONS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) {
        continue;
      }
      if (visited[nr * size + nc]) {
        continue;
      }
      if (dfs(nr, nc, nextPos)) {
        return true;
      }
    }
    visited[idx] = 0;
    pathOut.pop();
    return false;
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (dfs(r, c, 0)) {
        return [...pathOut];
      }
    }
  }
  return null;
}

function findWordsOnRenderedBoard(
  cells: readonly string[],
  size: number,
  minLen: number,
): string[] {
  const found: string[] = [];
  for (const w of COMMON_WORDS) {
    if (w.length < minLen) {
      continue;
    }
    if (findWordOnBoard(cells, size, w)) {
      found.push(w);
    }
    if (found.length >= 6) {
      break;
    }
  }
  return found;
}

async function typeAndSubmitWord(page: Page, word: string): Promise<void> {
  for (const ch of word) {
    await page.keyboard.press(ch);
  }
  await page.keyboard.press('Enter');
}

async function bootstrapHouseholdAndLink(
  page: Page,
  householdName: string,
  displayName: string,
  email: string,
): Promise<void> {
  await page.goto(page.url().startsWith('http') ? page.url() : '/');
  await completeOfflineOnboarding(page);
  await goToTab(page, 'Settings');
  const account = page.getByRole('region', { name: 'Account and Sync' });
  const bootForm = account.getByRole('form', { name: 'Set Up Household' });
  await bootForm.getByLabel('Household name').fill(householdName);
  await bootForm.getByLabel('Your display name').fill(displayName);
  await bootForm.getByLabel('Email address').fill(email);
  await bootForm.getByLabel('Password (min 10 characters)').fill('hearthside-pass-123');
  await bootForm.getByRole('button', { name: 'Set Up Household' }).click();
  await expect(account.getByText(householdName)).toBeVisible({ timeout: 15_000 });

  await goToTab(page, 'Family');
  const family = page.getByRole('region', { name: 'Family' });
  await family.getByRole('button', { name: 'Link Local' }).click();
  await expect(family.getByText(`On device (${displayName})`)).toBeVisible({ timeout: 10_000 });
}

test.describe('Phase 12 Lettergrid E2E & WCAG 2.1 AA Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let serverOrigin = '';

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-lettergrid-e2e-'));
    const goEnv = {
      ...process.env,
      PATH: `${process.env.PATH ?? ''}:/usr/local/go/bin:${os.homedir()}/go/bin`,
    };
    const prebuiltBin = process.env.HEARTHSIDE_E2E_SERVER_BIN?.trim();
    const binaryPath =
      prebuiltBin && fs.existsSync(prebuiltBin)
        ? prebuiltBin
        : path.join(tmpDir, 'hearthside-server');
    if (binaryPath !== prebuiltBin) {
      execFileSync('go', ['build', '-o', binaryPath, './services/api/cmd/server'], {
        cwd: REPO_ROOT,
        env: goEnv,
        stdio: 'inherit',
      });
    }

    const port = await getFreePort();
    serverOrigin = `http://127.0.0.1:${port}`;
    const dbPath = path.join(tmpDir, 'lettergrid-e2e.db');

    serverProc = spawn(binaryPath, [], {
      cwd: REPO_ROOT,
      env: {
        ...goEnv,
        HEARTHSIDE_ADDR: `127.0.0.1:${port}`,
        HEARTHSIDE_DB_PATH: dbPath,
        HEARTHSIDE_WEB_DIR: WEB_DIST_DIR,
        HEARTHSIDE_PUBLIC_BASE_URL: serverOrigin,
        HEARTHSIDE_COOKIE_SECURE: 'false',
        HEARTHSIDE_LOG_LEVEL: 'warn',
        HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED: 'false',
        HEARTHSIDE_RATE_LIMIT_ENABLED: 'false',
      },
      stdio: 'pipe',
    });

    await waitForHealth(serverOrigin);
  });

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          serverProc?.kill('SIGKILL');
          resolve();
        }, 3000);
        serverProc?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('plays Lettergrid offline with 100dvh zero-scroll, Words You Missed modal, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    let allowOfflineNoise = false;

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !allowOfflineNoise) {
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto(serverOrigin);
      await completeOfflineOnboarding(page);
      await expectAllVisibleImagesLoaded(page, 'Play screen with Lettergrid cover');

      const lgCard = page.locator('.hs-boutique-game-card', { hasText: 'Lettergrid' });
      await expect(lgCard).toBeVisible();

      await lgCard.getByRole('button', { name: /^Easy/ }).click();
      await expect(page.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 20_000,
      });
      await expectZeroOverflowAndHiddenNav(page, 'Lettergrid Easy Desktop 1280x800');

      await page.setViewportSize({ width: 390, height: 844 });
      await expectZeroOverflowAndHiddenNav(page, 'Lettergrid Easy Mobile 390x844');

      await auditAllFourThemeModes(page, 'Lettergrid Active Board');

      const { cells, size } = await readRenderedBoard(page);
      const words = findWordsOnRenderedBoard(cells, size, 3);
      expect(words.length).toBeGreaterThanOrEqual(1);

      const firstWord = words[0]!;
      await typeAndSubmitWord(page, firstWord);
      await expect(page.getByRole('listitem', { name: new RegExp(`^${firstWord}, `) })).toBeVisible(
        { timeout: 10_000 },
      );

      // Offline cold-reload persistence
      allowOfflineNoise = true;
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await completeOfflineOnboarding(page);
      await expect(lgCard).toBeVisible({ timeout: 15_000 });
      await lgCard.getByRole('button', { name: /^Easy/ }).click();
      await expect(page.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole('listitem', { name: new RegExp(`^${firstWord}, `) })).toBeVisible(
        { timeout: 10_000 },
      );

      // Finish Early shows Words You Missed modal
      await page.getByRole('button', { name: 'Finish Early' }).click();
      const summaryDialog = page.getByRole('dialog', { name: 'Round Complete!' });
      await expect(summaryDialog).toBeVisible({ timeout: 10_000 });
      await expect(summaryDialog.getByText(/Words You Missed/)).toBeVisible();
      await auditAllFourThemeModes(page, 'Lettergrid Summary Modal');

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('verifies authoritative Lettergrid Daily leaderboard, 422 tamper rejection, and 4-theme Axe', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    try {
      await page.goto(serverOrigin);
      await bootstrapHouseholdAndLink(page, 'Maple Family', 'Riley', 'riley-lg-lb@example.com');

      const meRes = await context.request.get(`${serverOrigin}/api/v1/auth/me`);
      expect(meRes.ok()).toBe(true);
      const meJson = (await meRes.json()) as {
        readonly profiles: ReadonlyArray<{ readonly id: string; readonly name: string }>;
      };
      const rileyId = meJson.profiles.find((p) => p.name === 'Riley')?.id;
      expect(rileyId).toBeTruthy();

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

      const tamperRes = await context.request.post(
        `${serverOrigin}/api/v1/leaderboards/submissions`,
        {
          headers: { Origin: serverOrigin },
          data: {
            profileId: rileyId,
            gameId: 'lettergrid',
            puzzleId: `lettergrid-daily-${todayKey}-easy-v1`,
            mode: 'daily',
            dailyDate: todayKey,
            difficulty: 'easy',
            submissions: [
              {
                word: 'ZZZZ',
                path: [
                  { row: 0, col: 0 },
                  { row: 3, col: 3 },
                ],
              },
            ],
            elapsedMs: 5000,
            hintsUsed: 0,
            completedAt: new Date().toISOString(),
          },
        },
      );
      expect(tamperRes.status()).toBe(422);

      // Launch Daily Easy Lettergrid
      await goToTab(page, 'Play');
      const dailyRegion = page.getByRole('region', { name: 'Daily Puzzle' });
      await dailyRegion.getByRole('tab', { name: /Lettergrid/i }).click();
      await dailyRegion.getByRole('button', { name: /Play Daily/i }).click();

      await expect(page.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 20_000,
      });

      const { cells, size } = await readRenderedBoard(page);
      const words = findWordsOnRenderedBoard(cells, size, 3);
      if (words[0]) {
        await typeAndSubmitWord(page, words[0]);
        await expect(
          page.getByRole('listitem', { name: new RegExp(`^${words[0]}, `) }),
        ).toBeVisible({ timeout: 5_000 });
      }

      // Wait >= 1150ms for D35 minimum solve time
      await page.waitForTimeout(1200);
      await page.getByRole('button', { name: 'Finish Early' }).click();

      const summaryDialog = page.getByRole('dialog', { name: 'Round Complete!' });
      await expect(summaryDialog).toBeVisible({ timeout: 10_000 });
      await expect(summaryDialog.getByText(/#1 of 1/)).toBeVisible({ timeout: 15_000 });

      await summaryDialog.getByRole('button', { name: 'View Leaderboard' }).click();
      await expect(page.getByRole('heading', { name: 'Leaderboards' })).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByRole('tab', { name: 'Lettergrid' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(page.getByRole('region', { name: "Today's Family Daily" })).toContainText(
        'Riley',
      );
      await expect(page.getByRole('list', { name: 'Ranked verified times' })).toContainText(
        'Riley',
      );

      await auditAllFourThemeModes(page, 'Lettergrid Leaderboards View');
    } finally {
      await context.close();
    }
  });

  test('runs two-player timed Head-to-Head Lettergrid race with reconnect, breakdown podium, and rematch', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    hostPage.on('pageerror', (err) => pageErrors.push(err.message));
    guestPage.on('pageerror', (err) => pageErrors.push(err.message));
    hostPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    guestPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    try {
      await hostPage.goto(serverOrigin);
      await completeOfflineOnboarding(hostPage);
      await goToTab(hostPage, 'Settings');
      const accountHost = hostPage.getByRole('region', { name: 'Account and Sync' });
      const signInForm = accountHost.getByRole('form', { name: 'Sign In' });
      await signInForm.getByLabel('Email address').fill('riley-lg-lb@example.com');
      await signInForm.getByLabel('Password').fill('hearthside-pass-123');
      await signInForm.getByRole('button', { name: 'Sign In' }).click();
      await expect(accountHost.getByText('Maple Family')).toBeVisible({ timeout: 15_000 });

      await goToTab(hostPage, 'Family');
      const familyRegion = hostPage.getByRole('region', { name: 'Family' });
      await familyRegion.getByRole('button', { name: 'Link Local' }).first().click();
      await expect(familyRegion.getByText('On device (Riley)')).toBeVisible({ timeout: 10_000 });

      const inviteForm = familyRegion.getByRole('form', { name: 'Create Invite' });
      await inviteForm.getByLabel('Invite type').selectOption('new_household');
      await inviteForm.getByLabel('Email hint (optional)').fill('casey-lg-h2h@example.com');
      await inviteForm.getByRole('button', { name: 'Create Invite' }).click();
      const inviteUrl = await familyRegion.getByLabel('One-time invite link').inputValue();

      await guestPage.goto(inviteUrl);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const accountGuest = guestPage.getByRole('region', { name: 'Sign In or Create Account' });
      const redeemForm = accountGuest.getByRole('form', { name: 'Redeem Invite' });
      await redeemForm.getByLabel('Your display name').fill('Casey');
      await redeemForm.getByLabel('Email address').fill('casey-lg-h2h@example.com');
      await redeemForm.getByLabel('Password (min 10 characters)').fill('pine-pass-123');
      await redeemForm
        .getByLabel('New household name (only for new-household invites)')
        .fill('Pine Family');
      await redeemForm.getByRole('button', { name: 'Create Account from Invite' }).click();
      await expect(guestPage.getByText('Welcome, Casey')).toBeVisible({ timeout: 15_000 });

      // Host creates Lettergrid Easy race
      await goToTab(hostPage, 'Play');
      const hostH2H = hostPage.getByRole('region', { name: 'Head-to-Head Race' });
      await hostH2H.getByRole('button', { name: 'Host Race' }).click();
      const hostOptions = hostH2H.getByRole('region', { name: 'Host Race Options' });
      await hostOptions.getByRole('button', { name: 'Lettergrid', exact: true }).click();
      await hostOptions.getByRole('button', { name: 'Create Room' }).click();

      const hostLobby = hostPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(hostLobby.getByRole('heading', { name: 'Lettergrid Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      const codeText = await hostLobby.getByTestId('h2h-room-code').innerText();
      const rawCode = codeText.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      expect(rawCode).toHaveLength(6);

      // Guest joins via deep link
      await guestPage.goto(`${serverOrigin}/?room=${rawCode}`);
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      const guestLobby = guestPage.getByRole('region', { name: 'Head-to-Head Lobby' });
      await expect(guestLobby.getByRole('heading', { name: 'Lettergrid Race Room' })).toBeVisible({
        timeout: 15_000,
      });

      await auditAllFourThemeModes(hostPage, 'Lettergrid H2H Lobby');

      // Ready + Start Race
      await guestLobby.getByRole('button', { name: 'Ready Up' }).click();
      const startBtn = hostLobby.getByRole('button', { name: 'Start Race' });
      await expect(startBtn).toBeEnabled({ timeout: 10_000 });
      await startBtn.click();

      await expect(hostPage.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestPage.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(hostPage.locator('.hs-lg-countdown-overlay')).toBeHidden({ timeout: 10_000 });
      await expect(guestPage.locator('.hs-lg-countdown-overlay')).toBeHidden({ timeout: 10_000 });

      await expectZeroOverflowAndHiddenNav(hostPage, 'Lettergrid H2H Desktop 1280x800');
      await expectZeroOverflowAndHiddenNav(guestPage, 'Lettergrid H2H Mobile 390x844');
      await auditAllFourThemeModes(hostPage, 'Active Lettergrid H2H Board (Desktop)');

      const hostData = await readRenderedBoard(hostPage);
      const guestData = await readRenderedBoard(guestPage);
      expect(hostData.cells).toEqual(guestData.cells);

      // Host submits a valid word -> Guest Opponent Strip shows live pts · w
      const hostWords = findWordsOnRenderedBoard(hostData.cells, hostData.size, 3);
      if (hostWords[0]) {
        await typeAndSubmitWord(hostPage, hostWords[0]);
        await expect(
          hostPage.getByRole('listitem', { name: new RegExp(`^${hostWords[0]}, `) }),
        ).toBeVisible({ timeout: 10_000 });
        await expect(guestPage.getByTestId('h2h-opponent-strip')).toContainText('1w', {
          timeout: 10_000,
        });
      }

      // Guest reloads mid-match -> 60s reconnect restores board
      await guestPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(guestPage).toHaveURL(`${serverOrigin}/`);
      await expect(guestPage.getByRole('grid', { name: '4 by 4 Lettergrid board' })).toBeVisible({
        timeout: 15_000,
      });

      // Both Finish Early -> Match Podium with Words Breakdown -> Rematch
      await hostPage.getByRole('button', { name: 'Finish Early' }).click();
      await guestPage.getByRole('button', { name: 'Finish Early' }).click();

      const hostPodium = hostPage.getByRole('dialog', { name: 'Race Results' });
      const guestPodium = guestPage.getByRole('dialog', { name: 'Race Results' });
      await expect(hostPodium).toBeVisible({ timeout: 15_000 });
      await expect(guestPodium).toBeVisible({ timeout: 15_000 });
      await expect(hostPodium.getByText(/Words Breakdown/)).toBeVisible();

      await auditAllFourThemeModes(hostPage, 'Lettergrid H2H Match Podium Modal');

      await hostPodium.getByRole('button', { name: 'Rematch' }).click();
      await expect(hostLobby.getByRole('heading', { name: 'Lettergrid Race Room' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(guestLobby.getByRole('heading', { name: 'Lettergrid Race Room' })).toBeVisible({
        timeout: 15_000,
      });

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await hostContext.close();
      await guestContext.close();
    }
  });
});
