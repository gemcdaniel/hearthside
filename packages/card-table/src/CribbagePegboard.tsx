import { useId, type CSSProperties } from 'react';

export interface CribbagePegLane {
  readonly id: string;
  readonly label: string;
  readonly score: number;
  readonly prevScore?: number;
  readonly colorToken?: string;
}

export interface CribbagePegboardProps {
  readonly lanes: readonly CribbagePegLane[];
  readonly targetScore?: 61 | 121;
  readonly className?: string;
}

const DEFAULT_LANE_COLORS = [
  'var(--hs-peg-0-mid)',
  'var(--hs-peg-1-mid)',
  'var(--hs-peg-2-mid)',
] as const;

const PEG_PALETTE_PREFIXES = ['--hs-peg-0', '--hs-peg-1', '--hs-peg-2'] as const;

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Continuous U-turn (hairpin) track geometry:
 * - Score 0: Start pad on left of leg 1.
 * - Leg 1 (1..half): left -> right along the upper straightaway.
 * - Leg 2 (half+1..target-1): right -> left along the lower straightaway.
 * - Finish (targetScore): brass-ringed center hole on the left.
 */
const STRAIGHT_LEFT = 58;
const STRAIGHT_RIGHT = 342;
const STRAIGHT_LEN = STRAIGHT_RIGHT - STRAIGHT_LEFT;

function getLaneYOffset(laneIdx: number, laneCount: number): number {
  const spacing = laneCount === 3 ? 11.5 : 14;
  return (laneIdx - (laneCount - 1) / 2) * spacing;
}

function getTrackPoint(
  score: number,
  targetScore: 61 | 121,
  laneIdx: number,
  laneCount: number,
  boardHeight: number,
): Point {
  const legOneCount = targetScore === 61 ? 30 : 60;
  const clamped = Math.max(0, Math.min(targetScore, score));
  const laneSpread = laneCount === 3 ? 28 : 22;
  const upperCenterY = boardHeight / 2 - laneSpread + 4;
  const lowerCenterY = boardHeight / 2 + laneSpread - 4;
  const yOff = getLaneYOffset(laneIdx, laneCount);

  if (clamped === 0) {
    return { x: 24, y: upperCenterY + yOff };
  }
  if (clamped === targetScore) {
    return { x: 24, y: boardHeight / 2 };
  }
  if (clamped <= legOneCount) {
    const t = (clamped - 1) / Math.max(1, legOneCount - 1);
    return {
      x: STRAIGHT_LEFT + t * STRAIGHT_LEN,
      y: upperCenterY + yOff,
    };
  }
  const t = (clamped - legOneCount - 1) / Math.max(1, legOneCount - 1);
  return {
    x: STRAIGHT_RIGHT - t * STRAIGHT_LEN,
    y: lowerCenterY - yOff,
  };
}

export function CribbagePegboard({ lanes, targetScore = 121, className }: CribbagePegboardProps) {
  const uid = useId().replace(/:/g, '');
  const safeLanes = lanes.slice(0, 3);
  const laneCount = Math.max(2, safeLanes.length);
  const boardHeight = laneCount === 3 ? 144 : 128;
  const legOneCount = targetScore === 61 ? 30 : 60;
  const skunkScore = targetScore === 61 ? 46 : 91;
  const doubleSkunkScore = targetScore === 61 ? 31 : 61;

  const laneSpread = laneCount === 3 ? 28 : 22;
  const upperCenterY = boardHeight / 2 - laneSpread + 4;
  const lowerCenterY = boardHeight / 2 + laneSpread - 4;
  const trackBandHeight = laneCount === 3 ? 34 : 26;

  // Group holes into crisp 5-hole blocks (12 blocks per leg for 121-pt, 6 blocks per leg for 61-pt).
  const blocksPerLeg = legOneCount / 5;
  const holesLeg1 = Array.from({ length: legOneCount }, (_, i) => i + 1);
  const holesLeg2 = Array.from({ length: legOneCount }, (_, i) => legOneCount + i + 1);

  const milestones =
    targetScore === 61
      ? [
          { score: 15, leg: 1 as const },
          { score: 30, leg: 1 as const },
          { score: 45, leg: 2 as const },
          { score: 60, leg: 2 as const },
        ]
      : [
          { score: 30, leg: 1 as const },
          { score: 60, leg: 1 as const },
          { score: 90, leg: 2 as const },
          { score: 120, leg: 2 as const },
        ];

  const skunkPt = getTrackPoint(skunkScore, targetScore, 0, laneCount, boardHeight);
  const doubleSkunkPt = getTrackPoint(doubleSkunkScore, targetScore, 0, laneCount, boardHeight);
  const finishPt = { x: 24, y: boardHeight / 2 };

  const classes = ['hs-ct-pegboard', className].filter(Boolean).join(' ');

  const woodGradId = `${uid}-wood`;
  const inlayGradId = `${uid}-inlay`;
  const grainGradId = `${uid}-grain`;
  const pegShadowId = `${uid}-pegshadow`;

  const pegGradIds = [0, 1, 2].map((i) => `${uid}-peg-${i}`);

  return (
    <div
      className={classes}
      role="region"
      aria-label={`Cribbage pegboard, target ${targetScore} points`}
      data-testid="cribbage-pegboard"
      data-target-score={targetScore}
    >
      <svg
        viewBox={`0 0 400 ${boardHeight}`}
        className="hs-ct-pegboard-svg"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={woodGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" style={{ stopColor: 'var(--hs-peg-wood-light)' }} />
            <stop offset="48%" style={{ stopColor: 'var(--hs-peg-wood-mid)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--hs-peg-wood-dark)' }} />
          </linearGradient>
          <linearGradient id={inlayGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style={{ stopColor: 'var(--hs-peg-inlay)', stopOpacity: 0.9 }} />
            <stop offset="50%" style={{ stopColor: 'var(--hs-peg-bevel-hi)', stopOpacity: 0.65 }} />
            <stop offset="100%" style={{ stopColor: 'var(--hs-peg-inlay)', stopOpacity: 0.85 }} />
          </linearGradient>
          <linearGradient id={grainGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" style={{ stopColor: 'var(--hs-peg-bevel-lo)', stopOpacity: 0.08 }} />
            <stop offset="35%" style={{ stopColor: 'var(--hs-peg-bevel-hi)', stopOpacity: 0.08 }} />
            <stop offset="68%" style={{ stopColor: 'var(--hs-peg-bevel-lo)', stopOpacity: 0.1 }} />
            <stop
              offset="100%"
              style={{ stopColor: 'var(--hs-peg-bevel-hi)', stopOpacity: 0.06 }}
            />
          </linearGradient>
          <filter id={pegShadowId} x="-50%" y="-50%" width="220%" height="220%">
            <feDropShadow dx="0" dy="1.4" stdDeviation="1.2" floodOpacity="0.55" />
          </filter>
          {PEG_PALETTE_PREFIXES.map((prefix, idx) => (
            <radialGradient key={prefix} id={pegGradIds[idx]} cx="34%" cy="30%" r="70%">
              <stop offset="0%" style={{ stopColor: `var(${prefix}-hi)` }} />
              <stop offset="52%" style={{ stopColor: `var(${prefix}-mid)` }} />
              <stop offset="100%" style={{ stopColor: `var(${prefix}-lo)` }} />
            </radialGradient>
          ))}
        </defs>

        {/* Beveled walnut outer body */}
        <rect
          x="2"
          y="2"
          width="396"
          height={boardHeight - 4}
          rx={boardHeight / 2.6}
          className="hs-ct-pegboard-body"
          fill={`url(#${woodGradId})`}
        />
        {/* Subtle wood grain sweeps */}
        <rect
          x="4"
          y="4"
          width="392"
          height={boardHeight - 8}
          rx={boardHeight / 2.8}
          fill={`url(#${grainGradId})`}
        />
        {/* Wood grain lines */}
        <path
          d={`M 24 ${boardHeight * 0.22} Q 140 ${boardHeight * 0.16} 260 ${boardHeight * 0.24} T 378 ${boardHeight * 0.2}`}
          className="hs-ct-pegboard-grain"
        />
        <path
          d={`M 24 ${boardHeight * 0.78} Q 150 ${boardHeight * 0.84} 275 ${boardHeight * 0.76} T 378 ${boardHeight * 0.8}`}
          className="hs-ct-pegboard-grain"
        />
        {/* Inner brass/maple inlay trim */}
        <rect
          x="8"
          y="8"
          width="384"
          height={boardHeight - 16}
          rx={boardHeight / 3.1}
          fill="none"
          stroke={`url(#${inlayGradId})`}
          strokeWidth="1.4"
        />

        {/* Hairpin U-turn recessed track channel */}
        <path
          d={`M ${STRAIGHT_LEFT - 8} ${upperCenterY} L ${STRAIGHT_RIGHT} ${upperCenterY} A ${
            (lowerCenterY - upperCenterY) / 2
          } ${(lowerCenterY - upperCenterY) / 2} 0 0 1 ${STRAIGHT_RIGHT} ${lowerCenterY} L ${
            STRAIGHT_LEFT - 8
          } ${lowerCenterY}`}
          fill="none"
          stroke="var(--hs-peg-track-bg)"
          strokeWidth={trackBandHeight}
          strokeLinecap="round"
          strokeOpacity="0.62"
        />

        {/* Subtle brass divider ticks every 5 holes */}
        {Array.from({ length: blocksPerLeg - 1 }).map((_, blockIdx) => {
          const splitScore = (blockIdx + 1) * 5 + 0.5;
          const xTop = STRAIGHT_LEFT + ((splitScore - 1) / (legOneCount - 1)) * STRAIGHT_LEN;
          const xBot = STRAIGHT_RIGHT - ((splitScore - 1) / (legOneCount - 1)) * STRAIGHT_LEN;
          return (
            <g key={`blk-${blockIdx}`}>
              <line
                x1={xTop}
                y1={upperCenterY - trackBandHeight / 2 + 2}
                x2={xTop}
                y2={upperCenterY + trackBandHeight / 2 - 2}
                className="hs-ct-pegboard-divider"
              />
              <line
                x1={xBot}
                y1={lowerCenterY - trackBandHeight / 2 + 2}
                x2={xBot}
                y2={lowerCenterY + trackBandHeight / 2 - 2}
                className="hs-ct-pegboard-divider"
              />
            </g>
          );
        })}

        {/* Double Skunk (SS) & Skunk (S) brass markers */}
        <g data-marker="double-skunk">
          <line
            x1={doubleSkunkPt.x + 2.5}
            y1={lowerCenterY - trackBandHeight / 2 - 1}
            x2={doubleSkunkPt.x + 2.5}
            y2={lowerCenterY + trackBandHeight / 2 + 1}
            className="hs-ct-pegboard-skunk"
            strokeDasharray="2.5 2"
          />
          <text
            x={doubleSkunkPt.x}
            y={boardHeight - 13}
            textAnchor="middle"
            className="hs-ct-pegboard-skunk-label"
          >
            SS {doubleSkunkScore}
          </text>
        </g>

        <g data-marker="skunk">
          <line
            x1={skunkPt.x}
            y1={lowerCenterY - trackBandHeight / 2 - 1}
            x2={skunkPt.x}
            y2={lowerCenterY + trackBandHeight / 2 + 1}
            className="hs-ct-pegboard-skunk"
          />
          <text
            x={skunkPt.x}
            y={boardHeight - 13}
            textAnchor="middle"
            className="hs-ct-pegboard-skunk-label"
          >
            S {skunkScore}
          </text>
        </g>

        {/* Legible milestone markers (30, 60, 90, 120 or 15, 30, 45, 60) */}
        {milestones.map((m) => {
          const pt = getTrackPoint(m.score, targetScore, 0, laneCount, boardHeight);
          const y = m.leg === 1 ? 19 : boardHeight - 13;
          return (
            <text
              key={m.score}
              x={m.leg === 1 && m.score === legOneCount ? pt.x + 4 : pt.x}
              y={y}
              textAnchor="middle"
              className="hs-ct-pegboard-num"
            >
              {m.score}
            </text>
          );
        })}

        {/* Start pad (0) & Brass-ringed Finish hole (121 / 61) */}
        <g>
          <text
            x={24}
            y={upperCenterY - trackBandHeight / 2 - 4}
            textAnchor="middle"
            className="hs-ct-pegboard-num"
          >
            START
          </text>
          <circle
            cx={finishPt.x}
            cy={finishPt.y}
            r={6.6}
            fill={`url(#${inlayGradId})`}
            opacity="0.9"
          />
          <circle cx={finishPt.x} cy={finishPt.y} r={3.6} className="hs-ct-pegboard-hole" />
          <text x={finishPt.x + 15} y={finishPt.y + 2.8} className="hs-ct-pegboard-num">
            {targetScore}
          </text>
        </g>

        {/* Recessed peg holes for each lane */}
        {safeLanes.map((lane, laneIdx) => {
          const startPt = getTrackPoint(0, targetScore, laneIdx, laneCount, boardHeight);
          return (
            <g key={`holes-${lane.id}`}>
              <circle cx={startPt.x} cy={startPt.y} r={2.1} className="hs-ct-pegboard-hole" />
              {holesLeg1.map((sc) => {
                const pt = getTrackPoint(sc, targetScore, laneIdx, laneCount, boardHeight);
                const r = targetScore === 61 ? 2.1 : 1.55;
                return (
                  <circle
                    key={`h1-${sc}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={r}
                    className="hs-ct-pegboard-hole"
                  />
                );
              })}
              {holesLeg2.map((sc) => {
                const pt = getTrackPoint(sc, targetScore, laneIdx, laneCount, boardHeight);
                const r = targetScore === 61 ? 2.1 : 1.55;
                return (
                  <circle
                    key={`h2-${sc}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={r}
                    className="hs-ct-pegboard-hole"
                  />
                );
              })}
            </g>
          );
        })}

        {/* U-turn brass inlay chevron */}
        <path
          d={`M ${STRAIGHT_RIGHT + 14} ${boardHeight / 2 - 5} L ${STRAIGHT_RIGHT + 19} ${boardHeight / 2} L ${STRAIGHT_RIGHT + 14} ${boardHeight / 2 + 5}`}
          fill="none"
          stroke="var(--hs-peg-inlay)"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.7"
        />

        {/* Animated 3D metallic pegs (transform-driven for smooth hopping) */}
        {safeLanes.map((lane, idx) => {
          const gradId = pegGradIds[idx % pegGradIds.length]!;
          const frontPt = getTrackPoint(lane.score, targetScore, idx, laneCount, boardHeight);
          const backScore =
            lane.prevScore !== undefined && lane.prevScore < lane.score
              ? lane.prevScore
              : Math.max(0, lane.score - 2);
          const backPt = getTrackPoint(backScore, targetScore, idx, laneCount, boardHeight);
          const customFill = lane.colorToken ? { fill: lane.colorToken } : undefined;

          return (
            <g key={lane.id} data-lane-id={lane.id} filter={`url(#${pegShadowId})`}>
              <g
                className="hs-ct-peg-group hs-ct-peg-back"
                style={{ transform: `translate(${backPt.x}px, ${backPt.y}px)` } as CSSProperties}
                data-peg-score={backScore}
              >
                <circle r={4.2} fill={`url(#${gradId})`} style={customFill} className="hs-ct-peg" />
                <circle cx={-1.1} cy={-1.2} r={1.2} className="hs-ct-peg-spec" />
              </g>
              <g
                className="hs-ct-peg-group hs-ct-peg-front"
                style={{ transform: `translate(${frontPt.x}px, ${frontPt.y}px)` } as CSSProperties}
                data-peg-score={lane.score}
              >
                <circle r={5.3} fill={`url(#${gradId})`} style={customFill} className="hs-ct-peg" />
                <circle cx={-1.5} cy={-1.6} r={1.55} className="hs-ct-peg-spec" />
              </g>
            </g>
          );
        })}
      </svg>

      <div className="hs-ct-pegboard-legend" aria-label="Pegboard scores">
        {safeLanes.map((lane, idx) => {
          const prefix = PEG_PALETTE_PREFIXES[idx % PEG_PALETTE_PREFIXES.length]!;
          const swatchBg = lane.colorToken
            ? lane.colorToken
            : `radial-gradient(circle at 35% 30%, var(${prefix}-hi), var(${prefix}-mid) 58%, var(${prefix}-lo))`;
          const color = lane.colorToken ?? DEFAULT_LANE_COLORS[idx] ?? 'var(--hs-accent)';
          return (
            <span key={lane.id} className="hs-ct-pegboard-pill">
              <span
                className="hs-ct-pegboard-swatch"
                style={{ background: swatchBg || color } as CSSProperties}
                aria-hidden="true"
              />
              <span className="hs-ct-pegboard-lane-name">{lane.label}</span>
              <strong className="hs-ct-pegboard-lane-score">
                {lane.score}/{targetScore}
              </strong>
            </span>
          );
        })}
      </div>
    </div>
  );
}
