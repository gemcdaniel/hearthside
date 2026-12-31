import type { TrailTheme } from '../types';

export interface BoardPoint {
  readonly x: number;
  readonly y: number;
}

// Exact 4:3 viewBox matching the painted 1440×1080 storybook board illustrations.
export const BOARD_VIEWBOX_W = 1200;
export const BOARD_VIEWBOX_H = 900;

type RawPt = readonly [number, number];

// Calibrated pixel centers on the 1200×900 painted boards (0..53 color/landmark + 54 Finish).
const CANDY_WOODLAND_START: BoardPoint = { x: 172, y: 712 };
const CANDY_WOODLAND_RAW: readonly RawPt[] = [
  [222, 778],
  [277, 790],
  [334, 788],
  [388, 776],
  [437, 754],
  [481, 728],
  [625, 708],
  [680, 719],
  [732, 738],
  [781, 761],
  [832, 778],
  [892, 784],
  [948, 778],
  [1003, 754],
  [1044, 722],
  [1060, 672],
  [1047, 622],
  [1004, 591],
  [799, 530],
  [749, 544],
  [695, 556],
  [570, 545],
  [521, 520],
  [471, 494],
  [416, 478],
  [358, 479],
  [301, 490],
  [244, 500],
  [187, 488],
  [142, 456],
  [120, 412],
  [128, 360],
  [164, 319],
  [215, 298],
  [271, 293],
  [329, 294],
  [385, 294],
  [441, 290],
  [493, 275],
  [534, 244],
  [558, 200],
  [590, 165],
  [638, 148],
  [693, 149],
  [742, 166],
  [769, 208],
  [748, 255],
  [715, 294],
  [721, 344],
  [759, 376],
  [811, 392],
  [869, 394],
  [924, 386],
  [970, 368],
  [1010, 326],
];

// Calibrated pixel centers on Starlight Spaceway (0..78 color/landmark + 79 Finish).
const STARLIGHT_START: BoardPoint = { x: 175, y: 728 };
const STARLIGHT_RAW: readonly RawPt[] = [
  [192, 774],
  [246, 795],
  [300, 801],
  [354, 794],
  [406, 776],
  [446, 745],
  [496, 704],
  [562, 671],
  [622, 668],
  [676, 681],
  [723, 709],
  [766, 738],
  [811, 761],
  [864, 774],
  [916, 773],
  [968, 757],
  [1012, 725],
  [1044, 680],
  [1059, 632],
  [1061, 583],
  [1045, 537],
  [1014, 502],
  [966, 483],
  [914, 484],
  [866, 502],
  [822, 526],
  [776, 538],
  [730, 526],
  [693, 494],
  [662, 462],
  [616, 444],
  [562, 446],
  [512, 464],
  [469, 490],
  [426, 519],
  [387, 549],
  [335, 567],
  [284, 574],
  [234, 573],
  [182, 558],
  [150, 522],
  [146, 474],
  [176, 439],
  [230, 429],
  [286, 437],
  [338, 451],
  [392, 455],
  [442, 438],
  [471, 396],
  [461, 349],
  [416, 329],
  [364, 333],
  [314, 349],
  [264, 360],
  [210, 355],
  [166, 332],
  [145, 290],
  [146, 241],
  [168, 194],
  [206, 161],
  [258, 146],
  [312, 150],
  [362, 171],
  [406, 198],
  [448, 224],
  [496, 248],
  [546, 253],
  [594, 237],
  [621, 198],
  [643, 156],
  [683, 128],
  [738, 124],
  [788, 143],
  [816, 185],
  [814, 235],
  [798, 281],
  [824, 320],
  [874, 320],
  [919, 298],
  [992, 255],
];

function toPoints(raw: readonly RawPt[]): readonly BoardPoint[] {
  return raw.map(([x, y]) => ({ x, y }));
}

const CANDY_WOODLAND_POINTS = toPoints(CANDY_WOODLAND_RAW);
const STARLIGHT_POINTS = toPoints(STARLIGHT_RAW);

export const START_PAD_POINT: BoardPoint = CANDY_WOODLAND_START;

/** Returns the calibrated Start pad point (below the painted START arch). */
export function getStartPoint(theme: TrailTheme = 'candy_kingdom'): BoardPoint {
  return theme === 'starlight_spaceway' ? STARLIGHT_START : CANDY_WOODLAND_START;
}

/** Returns calibrated painted stepping-stone centers for the given theme. */
export function getBoardPathPoints(theme: TrailTheme = 'candy_kingdom'): readonly BoardPoint[] {
  return theme === 'starlight_spaceway' ? STARLIGHT_POINTS : CANDY_WOODLAND_POINTS;
}

/** Returns the calibrated board point for any tile index including Start (-1). */
export function getTilePoint(tileIndex: number, theme: TrailTheme = 'candy_kingdom'): BoardPoint {
  if (tileIndex < 0) {
    return getStartPoint(theme);
  }
  const pts = getBoardPathPoints(theme);
  const idx = Math.min(pts.length - 1, Math.max(0, tileIndex));
  return pts[idx]!;
}

/**
 * Computes neat mini-cluster offsets scaled for the 1200×900 painted board so
 * 1–4 pawns occupying the same tile are always individually visible.
 */
export function computePawnClusterOffsets(count: number, slotInCluster: number): BoardPoint {
  if (count <= 1) {
    return { x: 0, y: 0 };
  }
  const idx = Math.max(0, Math.min(count - 1, slotInCluster));
  if (count === 2) {
    return idx === 0 ? { x: -16, y: -2 } : { x: 16, y: 2 };
  }
  if (count === 3) {
    const tri: readonly BoardPoint[] = [
      { x: 0, y: -14 },
      { x: -16, y: 9 },
      { x: 16, y: 9 },
    ];
    return tri[idx]!;
  }
  const quad: readonly BoardPoint[] = [
    { x: -15, y: -11 },
    { x: 15, y: -11 },
    { x: -15, y: 11 },
    { x: 15, y: 11 },
  ];
  return quad[idx]!;
}
