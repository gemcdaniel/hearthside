export interface BoardPoint {
  readonly x: number;
  readonly y: number;
}

export const BOARD_VIEWBOX_W = 1000;
export const BOARD_VIEWBOX_H = 580;

// 68 winding S-curve tile coordinates + Start (-1) inside 1000x580 viewBox.
// Built as 5 gentle horizontal serpentine rows connected by smooth vertical bends
// so every tile sits cleanly separated with room for landmark badges & pawn clusters.
const CONTROL_ANCHORS: readonly BoardPoint[] = [
  // Row 0 (bottom, left -> right): Start at x=78, curving across
  { x: 84, y: 506 },
  { x: 240, y: 522 },
  { x: 430, y: 492 },
  { x: 640, y: 522 },
  { x: 840, y: 500 },
  { x: 924, y: 452 },
  // Row 1 (right -> left)
  { x: 830, y: 404 },
  { x: 620, y: 422 },
  { x: 420, y: 392 },
  { x: 210, y: 416 },
  { x: 96, y: 368 },
  // Row 2 (left -> right)
  { x: 175, y: 312 },
  { x: 385, y: 326 },
  { x: 585, y: 294 },
  { x: 785, y: 318 },
  { x: 912, y: 266 },
  // Row 3 (right -> left)
  { x: 816, y: 208 },
  { x: 615, y: 222 },
  { x: 405, y: 192 },
  { x: 205, y: 214 },
  { x: 102, y: 162 },
  // Row 4 (top, left -> finish castle near upper-right-center)
  { x: 210, y: 108 },
  { x: 420, y: 118 },
  { x: 635, y: 92 },
  { x: 832, y: 104 },
];

function sampleCatmullRom(pts: readonly BoardPoint[], samples: number): BoardPoint[] {
  if (pts.length < 2) {
    return [...pts];
  }
  const dense: BoardPoint[] = [];
  const totalSegs = pts.length - 1;
  const perSeg = Math.max(8, Math.ceil((samples * 6) / totalSegs));
  for (let i = 0; i < totalSegs; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let s = 0; s < perSeg; s++) {
      const t = s / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      dense.push({ x, y });
    }
  }
  dense.push(pts[pts.length - 1]!);

  // Arc-length resample to exact evenly spaced stepping stones.
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < dense.length; i++) {
    const dx = dense[i]!.x - dense[i - 1]!.x;
    const dy = dense[i]!.y - dense[i - 1]!.y;
    total += Math.hypot(dx, dy);
    cumLen.push(total);
  }

  const out: BoardPoint[] = [];
  for (let k = 0; k < samples; k++) {
    const target = samples === 1 ? 0 : (k / (samples - 1)) * total;
    let lo = 0;
    while (lo < cumLen.length - 2 && cumLen[lo + 1]! < target) {
      lo++;
    }
    const segLen = Math.max(0.0001, cumLen[lo + 1]! - cumLen[lo]!);
    const f = (target - cumLen[lo]!) / segLen;
    const a = dense[lo]!;
    const b = dense[lo + 1]!;
    out.push({
      x: Math.round((a.x + (b.x - a.x) * f) * 10) / 10,
      y: Math.round((a.y + (b.y - a.y) * f) * 10) / 10,
    });
  }
  return out;
}

const CACHED_PATH_POINTS = sampleCatmullRom(CONTROL_ANCHORS, 69); // index 0 = Start (-1), indices 1..68 = tiles 0..67

export const START_PAD_POINT: BoardPoint = CACHED_PATH_POINTS[0]!;

/** Returns the 68 stepping-stone center coordinates (index 0..67). */
export function getBoardPathPoints(): readonly BoardPoint[] {
  return CACHED_PATH_POINTS.slice(1);
}

/** Returns the board point for any tile index including Start (-1). */
export function getTilePoint(tileIndex: number): BoardPoint {
  if (tileIndex < 0) {
    return START_PAD_POINT;
  }
  const idx = Math.min(67, Math.max(0, tileIndex));
  return CACHED_PATH_POINTS[idx + 1]!;
}

/** Builds an SVG polyline path connecting all stepping stones from Start to Finish. */
export function buildTrailSvgPath(): string {
  return CACHED_PATH_POINTS.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/** Builds a smooth arched quadratic bezier path between shortcut endpoints. */
export function buildShortcutCurvePath(
  fromIdx: number,
  toIdx: number,
): {
  readonly d: string;
  readonly mid: BoardPoint;
} {
  const a = getTilePoint(fromIdx);
  const b = getTilePoint(toIdx);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  // Subtle perpendicular bow away from straight line so bridge reads clearly.
  const nx = -dy / len;
  const ny = dx / len;
  const arch = Math.min(44, len * 0.22);
  const cx = mx + nx * arch;
  const cy = my + ny * arch;
  return {
    d: `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`,
    mid: {
      x: 0.25 * a.x + 0.5 * cx + 0.25 * b.x,
      y: 0.25 * a.y + 0.5 * cy + 0.25 * b.y,
    },
  };
}

/**
 * Computes neat mini-cluster offsets so 1–4 pawns occupying the same tile
 * are always individually visible and never overlap/hide one another.
 */
export function computePawnClusterOffsets(count: number, slotInCluster: number): BoardPoint {
  if (count <= 1) {
    return { x: 0, y: 0 };
  }
  const idx = Math.max(0, Math.min(count - 1, slotInCluster));
  if (count === 2) {
    return idx === 0 ? { x: -11, y: -2 } : { x: 11, y: 2 };
  }
  if (count === 3) {
    const tri: readonly BoardPoint[] = [
      { x: 0, y: -11 },
      { x: -12, y: 7 },
      { x: 12, y: 7 },
    ];
    return tri[idx]!;
  }
  const quad: readonly BoardPoint[] = [
    { x: -11, y: -9 },
    { x: 11, y: -9 },
    { x: -11, y: 9 },
    { x: 11, y: 9 },
  ];
  return quad[idx]!;
}
