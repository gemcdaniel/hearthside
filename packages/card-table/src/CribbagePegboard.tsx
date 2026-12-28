import type { CSSProperties } from 'react';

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
  'var(--hs-accent)',
  'var(--hs-success, var(--hs-text))',
  'var(--hs-focus-ring)',
] as const;

const TRACK_START_X = 28;
const TRACK_END_X = 332;
const TRACK_WIDTH = TRACK_END_X - TRACK_START_X;

function scoreToX(score: number, targetScore: number): number {
  const clamped = Math.max(0, Math.min(targetScore, score));
  return TRACK_START_X + (clamped / targetScore) * TRACK_WIDTH;
}

export function CribbagePegboard({ lanes, targetScore = 121, className }: CribbagePegboardProps) {
  const safeLanes = lanes.slice(0, 3);
  const laneCount = Math.max(2, safeLanes.length);
  const rowGap = laneCount === 3 ? 22 : 28;
  const boardHeight = laneCount === 3 ? 96 : 86;
  const skunkScore = targetScore === 61 ? 46 : 91;
  const doubleSkunkScore = targetScore === 61 ? 31 : 61;
  const skunkX = scoreToX(skunkScore, targetScore);
  const doubleSkunkX = scoreToX(doubleSkunkScore, targetScore);
  const groupMarks =
    targetScore === 61
      ? [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]
      : [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];

  const classes = ['hs-ct-pegboard', className].filter(Boolean).join(' ');

  return (
    <div
      className={classes}
      role="region"
      aria-label={`Cribbage pegboard, target ${targetScore} points`}
      data-testid="cribbage-pegboard"
      data-target-score={targetScore}
    >
      <svg
        viewBox={`0 0 360 ${boardHeight}`}
        className="hs-ct-pegboard-svg"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {/* Tactile wooden-inlay board frame using theme tokens */}
        <rect
          x="2"
          y="2"
          width="356"
          height={boardHeight - 4}
          rx="12"
          className="hs-ct-pegboard-body"
        />
        <rect
          x="7"
          y="7"
          width="346"
          height={boardHeight - 14}
          rx="8"
          className="hs-ct-pegboard-inlay"
        />

        {/* 5- / 10-point grouping ticks */}
        {groupMarks.map((mark) => {
          const x = scoreToX(mark, targetScore);
          return (
            <g key={mark}>
              <line x1={x} y1={14} x2={x} y2={boardHeight - 22} className="hs-ct-pegboard-tick" />
              {mark % (targetScore === 61 ? 15 : 30) === 0 ? (
                <text x={x} y={boardHeight - 11} textAnchor="middle" className="hs-ct-pegboard-num">
                  {mark}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Double Skunk & Skunk lines */}
        <line
          x1={doubleSkunkX}
          y1={11}
          x2={doubleSkunkX}
          y2={boardHeight - 20}
          className="hs-ct-pegboard-skunk"
          strokeDasharray="2 2"
        />
        <line
          x1={skunkX}
          y1={11}
          x2={skunkX}
          y2={boardHeight - 20}
          className="hs-ct-pegboard-skunk"
        />
        <text x={skunkX} y={13} textAnchor="middle" className="hs-ct-pegboard-skunk-label">
          S{skunkScore}
        </text>
        <text
          x={TRACK_END_X}
          y={boardHeight - 11}
          textAnchor="middle"
          className="hs-ct-pegboard-num"
        >
          {targetScore}
        </text>

        {/* Lanes & holes & animated front/back pegs */}
        {safeLanes.map((lane, idx) => {
          const y = 24 + idx * rowGap;
          const color = lane.colorToken ?? DEFAULT_LANE_COLORS[idx] ?? 'var(--hs-accent)';
          const frontX = scoreToX(lane.score, targetScore);
          const backScore =
            lane.prevScore !== undefined && lane.prevScore < lane.score
              ? lane.prevScore
              : Math.max(0, lane.score - 2);
          const backX = scoreToX(backScore, targetScore);
          const pegStyle = { fill: color } as CSSProperties;

          return (
            <g key={lane.id} data-lane-id={lane.id}>
              <line
                x1={TRACK_START_X}
                y1={y}
                x2={TRACK_END_X}
                y2={y}
                className="hs-ct-pegboard-rail"
              />
              {Array.from({ length: 13 }).map((_, holeIdx) => {
                const hx = TRACK_START_X + (holeIdx / 12) * TRACK_WIDTH;
                return (
                  <circle key={holeIdx} cx={hx} cy={y} r={1.8} className="hs-ct-pegboard-hole" />
                );
              })}
              <circle
                cx={backX}
                cy={y}
                r={4.2}
                className="hs-ct-peg hs-ct-peg-back"
                style={pegStyle}
                data-peg-score={backScore}
              />
              <circle
                cx={frontX}
                cy={y}
                r={5.4}
                className="hs-ct-peg hs-ct-peg-front"
                style={pegStyle}
                data-peg-score={lane.score}
              />
            </g>
          );
        })}
      </svg>

      <div className="hs-ct-pegboard-legend" aria-label="Pegboard scores">
        {safeLanes.map((lane, idx) => {
          const color = lane.colorToken ?? DEFAULT_LANE_COLORS[idx] ?? 'var(--hs-accent)';
          return (
            <span key={lane.id} className="hs-ct-pegboard-pill">
              <span
                className="hs-ct-pegboard-swatch"
                style={{ backgroundColor: color } as CSSProperties}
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
