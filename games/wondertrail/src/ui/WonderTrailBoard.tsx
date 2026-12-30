import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrailBoardDef, TrailMoveResult, TrailTheme } from '../types';
import {
  BOARD_VIEWBOX_H,
  BOARD_VIEWBOX_W,
  START_PAD_POINT,
  buildShortcutCurvePath,
  buildTrailSvgPath,
  computePawnClusterOffsets,
  getBoardPathPoints,
  getTilePoint,
} from './boardGeometry';
import {
  FinishLandmarkArtwork,
  TrailPawnArtwork,
  TrailShapeGlyph,
  getTileFillVar,
  getTileInkVar,
  getTileRimVar,
} from './TrailIcons';

export interface WonderTrailBoardProps {
  readonly board: TrailBoardDef;
  readonly positions: readonly number[];
  readonly seatPawns: readonly string[];
  readonly seatNames: readonly string[];
  readonly stickyTrapped: readonly boolean[];
  readonly stickySpacesEnabled: boolean;
  readonly lastMove: TrailMoveResult | null;
  readonly moveSeq: number;
  readonly instant?: boolean;
  readonly onHopSound?: (stepIndex: number) => void;
  readonly onShortcutSound?: () => void;
  readonly onStickySound?: () => void;
  readonly onAnimationDone?: () => void;
}

function ScenicBackdrop({ theme }: { readonly theme: TrailTheme }) {
  return (
    <g className="hs-tr-scenery" aria-hidden="true">
      <defs>
        <linearGradient id={`wt-sky-${theme}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--hs-tr-sky-a)" />
          <stop offset="100%" stopColor="var(--hs-tr-sky-b)" />
        </linearGradient>
      </defs>
      <rect
        x="0"
        y="0"
        width={BOARD_VIEWBOX_W}
        height={BOARD_VIEWBOX_H}
        fill={`url(#wt-sky-${theme})`}
      />
      <path
        d="M0 165 Q240 110 520 155 T1000 130 L1000 580 L0 580 Z"
        fill="var(--hs-tr-hill-a)"
        opacity="0.72"
      />
      <path
        d="M0 320 Q290 260 560 320 T1000 285 L1000 580 L0 580 Z"
        fill="var(--hs-tr-hill-b)"
        opacity="0.78"
      />
      <path
        d="M0 445 Q260 400 540 455 T1000 420 L1000 580 L0 580 Z"
        fill="var(--hs-tr-ground)"
        opacity="0.55"
      />

      {theme === 'candy_kingdom' ? (
        <g opacity="0.88">
          <circle cx="58" cy="68" r="22" fill="var(--hs-tr-decor-b)" />
          <circle cx="58" cy="68" r="10" fill="var(--hs-tr-card-bg)" opacity="0.65" />
          <rect x="55" y="90" width="6" height="32" rx="3" fill="var(--hs-tr-card-bg)" />
          <circle cx="944" cy="180" r="19" fill="var(--hs-tr-decor-c)" />
          <rect x="941" y="199" width="6" height="28" rx="3" fill="var(--hs-tr-card-bg)" />
          <circle cx="48" cy="245" r="14" fill="var(--hs-tr-decor-a)" />
          <circle cx="948" cy="355" r="15" fill="var(--hs-tr-decor-b)" />
          <circle cx="510" cy="46" r="11" fill="var(--hs-tr-card-bg)" opacity="0.75" />
          <circle cx="526" cy="48" r="8" fill="var(--hs-tr-card-bg)" opacity="0.75" />
        </g>
      ) : theme === 'enchanted_woodland' ? (
        <g opacity="0.88">
          {[
            [48, 86],
            [952, 160],
            [52, 260],
            [946, 355],
            [70, 442],
          ].map(([cx, cy], idx) => (
            <g key={idx} transform={`translate(${cx}, ${cy})`}>
              <rect x="-4" y="8" width="8" height="20" rx="2" fill="var(--hs-tr-sticky)" />
              <polygon points="0,-24 -18,12 18,12" fill="var(--hs-tr-decor-a)" />
              <polygon points="0,-32 -12,-4 12,-4" fill="var(--hs-tr-hill-b)" />
            </g>
          ))}
          <g transform="translate(520, 46)">
            <rect x="-4" y="4" width="8" height="10" rx="2" fill="var(--hs-tr-card-bg)" />
            <path d="M-12 5 C-12 -10 12 -10 12 5 Z" fill="var(--hs-tr-decor-b)" />
          </g>
        </g>
      ) : (
        <g opacity="0.92">
          {[
            [76, 56, 3.2],
            [184, 34, 2.1],
            [334, 48, 2.8],
            [480, 32, 3.0],
            [620, 44, 2.2],
            [755, 36, 3.5],
            [930, 60, 2.8],
            [944, 210, 2.5],
            [50, 232, 2.8],
            [46, 392, 2.1],
            [948, 396, 3.0],
          ].map(([cx, cy, r], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={r} fill="var(--hs-tr-decor-a)" />
          ))}
          <circle cx="942" cy="180" r="20" fill="var(--hs-tr-decor-c)" opacity="0.45" />
          <circle cx="52" cy="70" r="18" fill="var(--hs-tr-decor-b)" opacity="0.42" />
        </g>
      )}
    </g>
  );
}

export function WonderTrailBoard({
  board,
  positions,
  seatPawns,
  seatNames,
  stickyTrapped,
  stickySpacesEnabled,
  lastMove,
  moveSeq,
  instant = false,
  onHopSound,
  onShortcutSound,
  onStickySound,
  onAnimationDone,
}: WonderTrailBoardProps) {
  const pathPoints = useMemo(() => getBoardPathPoints(), []);
  const trailBedPath = useMemo(() => buildTrailSvgPath(), []);
  const [displayPositions, setDisplayPositions] = useState<readonly number[]>(positions);
  const [hoppingSeat, setHoppingSeat] = useState<number | null>(null);
  const lastSeqRef = useRef<number>(moveSeq);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];

    const reducedMotion =
      instant ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (!lastMove || moveSeq === lastSeqRef.current || reducedMotion) {
      lastSeqRef.current = moveSeq;
      setDisplayPositions(positions);
      setHoppingSeat(null);
      if (lastMove && moveSeq !== lastSeqRef.current) {
        onAnimationDone?.();
      }
      return;
    }

    lastSeqRef.current = moveSeq;
    const seatIdx = lastMove.seatIndex;
    const steps = lastMove.hopPath.length > 0 ? [...lastMove.hopPath] : [];
    const totalSteps = steps.length;

    if (totalSteps === 0) {
      setDisplayPositions(positions);
      setHoppingSeat(null);
      if (lastMove.stickyTriggered) {
        onStickySound?.();
      }
      onAnimationDone?.();
      return;
    }

    setHoppingSeat(seatIdx);
    // Long moves step quickly so animation stays brisk and lively.
    const hopIntervalMs = totalSteps > 10 ? 55 : totalSteps > 5 ? 85 : 130;

    steps.forEach((tileIdx, i) => {
      const tid = window.setTimeout(() => {
        setDisplayPositions((prev) => prev.map((p, idx) => (idx === seatIdx ? tileIdx : p)));
        onHopSound?.(i);
      }, i * hopIntervalMs);
      timersRef.current.push(tid);
    });

    let endDelay = totalSteps * hopIntervalMs;
    if (lastMove.shortcutTaken) {
      const scTo = lastMove.shortcutTaken.to;
      const scTimer = window.setTimeout(() => {
        setDisplayPositions((prev) => prev.map((p, idx) => (idx === seatIdx ? scTo : p)));
        onShortcutSound?.();
      }, endDelay + 110);
      timersRef.current.push(scTimer);
      endDelay += 300;
    }

    const doneTimer = window.setTimeout(() => {
      setDisplayPositions(positions);
      setHoppingSeat(null);
      if (lastMove.stickyTriggered) {
        onStickySound?.();
      }
      onAnimationDone?.();
    }, endDelay + 90);
    timersRef.current.push(doneTimer);
  }, [moveSeq, positions, lastMove, instant]);

  // Group seats occupying the exact same displayed tile for non-overlapping clusters.
  const pawnRenderList = useMemo(() => {
    const groups = new Map<number, number[]>();
    displayPositions.forEach((pos, seatIdx) => {
      const list = groups.get(pos) ?? [];
      list.push(seatIdx);
      groups.set(pos, list);
    });

    return displayPositions.map((pos, seatIdx) => {
      const cluster = groups.get(pos) ?? [seatIdx];
      const slot = cluster.indexOf(seatIdx);
      const offset = computePawnClusterOffsets(cluster.length, slot);
      const base = getTilePoint(pos);
      return {
        seatIdx,
        pawnId:
          seatPawns[seatIdx] ?? board.pawns[seatIdx % board.pawns.length]?.id ?? 'gingerbread',
        name: seatNames[seatIdx] ?? `Player ${seatIdx + 1}`,
        x: base.x + offset.x,
        y: base.y + offset.y,
        trapped: Boolean(stickyTrapped[seatIdx]),
        hopping: hoppingSeat === seatIdx,
      };
    });
  }, [displayPositions, seatPawns, board.pawns, seatNames, stickyTrapped, hoppingSeat]);

  return (
    <div className="hs-tr-board-wrap" data-wt-theme={board.theme} data-testid="wondertrail-board">
      <svg
        viewBox={`0 0 ${BOARD_VIEWBOX_W} ${BOARD_VIEWBOX_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="hs-tr-board-svg"
        role="img"
        aria-label={`${board.name} trail board with ${board.tiles.length} spaces`}
      >
        <ScenicBackdrop theme={board.theme} />

        {/* Soft winding path bed */}
        <path
          d={trailBedPath}
          fill="none"
          stroke="var(--hs-tr-path-bed)"
          strokeWidth="52"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Glowing arched shortcut bridges */}
        {board.shortcuts.map((sc) => {
          const { d, mid } = buildShortcutCurvePath(sc.from, sc.to);
          return (
            <g key={`${sc.from}-${sc.to}`} className="hs-tr-shortcut-group">
              <path
                d={d}
                fill="none"
                stroke="var(--hs-tr-shortcut-glow)"
                strokeWidth="15"
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke="var(--hs-tr-shortcut)"
                strokeWidth="5.5"
                strokeDasharray="10 7"
                strokeLinecap="round"
              />
              <g transform={`translate(${mid.x}, ${mid.y})`}>
                <rect
                  x="-54"
                  y="-11"
                  width="108"
                  height="22"
                  rx="11"
                  fill="var(--hs-tr-label-bg)"
                  stroke="var(--hs-tr-shortcut)"
                  strokeWidth="1.8"
                />
                <text
                  textAnchor="middle"
                  y="4"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="var(--hs-tr-label-ink)"
                >
                  {sc.name}
                </text>
              </g>
            </g>
          );
        })}

        {/* Start pad (-1) */}
        <g transform={`translate(${START_PAD_POINT.x}, ${START_PAD_POINT.y})`}>
          <circle cx="0" cy="3" r="24" fill="var(--hs-tr-stone-shadow)" />
          <circle
            cx="0"
            cy="0"
            r="24"
            fill="var(--hs-tr-start-bg)"
            stroke="var(--hs-tr-start-rim)"
            strokeWidth="3.2"
          />
          <text
            textAnchor="middle"
            y="4"
            fontSize="10.5"
            fontWeight="800"
            fill="var(--hs-tr-start-ink)"
          >
            START
          </text>
        </g>

        {/* 68 stepping-stone tiles */}
        {board.tiles.map((tile) => {
          const pt = pathPoints[tile.index];
          if (!pt) {
            return null;
          }
          if (tile.kind === 'finish') {
            return (
              <g
                key={tile.index}
                transform={`translate(${pt.x}, ${pt.y})`}
                data-tile-index={tile.index}
              >
                <circle cx="0" cy="4" r="30" fill="var(--hs-tr-stone-shadow)" />
                <circle
                  cx="0"
                  cy="0"
                  r="30"
                  fill="var(--hs-tr-finish-bg)"
                  stroke="var(--hs-tr-finish-rim)"
                  strokeWidth="3.5"
                />
                <FinishLandmarkArtwork theme={board.theme} />
                <g transform="translate(0, 31)">
                  <rect
                    x="-54"
                    y="-10"
                    width="108"
                    height="19"
                    rx="9"
                    fill="var(--hs-tr-label-bg)"
                    stroke="var(--hs-tr-finish-rim)"
                    strokeWidth="1.5"
                  />
                  <text
                    textAnchor="middle"
                    y="3.5"
                    fontSize="9.8"
                    fontWeight="800"
                    fill="var(--hs-tr-label-ink)"
                  >
                    {board.finishName}
                  </text>
                </g>
              </g>
            );
          }

          if (tile.kind === 'landmark') {
            return (
              <g
                key={tile.index}
                transform={`translate(${pt.x}, ${pt.y})`}
                data-tile-index={tile.index}
              >
                <circle cx="0" cy="3" r="21" fill="var(--hs-tr-stone-shadow)" />
                <circle
                  cx="0"
                  cy="0"
                  r="21"
                  fill="var(--hs-tr-landmark-bg)"
                  stroke="var(--hs-tr-landmark-rim)"
                  strokeWidth="3.2"
                />
                <TrailShapeGlyph shape="star" color="var(--hs-tr-landmark-rim)" size={15} />
                <g transform="translate(0, -28)">
                  <rect
                    x="-48"
                    y="-9"
                    width="96"
                    height="17"
                    rx="8"
                    fill="var(--hs-tr-label-bg)"
                    stroke="var(--hs-tr-landmark-rim)"
                    strokeWidth="1.4"
                  />
                  <text
                    textAnchor="middle"
                    y="3"
                    fontSize="8.8"
                    fontWeight="800"
                    fill="var(--hs-tr-label-ink)"
                  >
                    {tile.label}
                  </text>
                </g>
              </g>
            );
          }

          const color = tile.color ?? 'red';
          const shape = tile.shape ?? 'circle';
          const isSticky = stickySpacesEnabled && Boolean(tile.stickyName);
          const isShortcutEntrance = Boolean(tile.shortcutTo && tile.shortcutTo > tile.index);

          return (
            <g
              key={tile.index}
              transform={`translate(${pt.x}, ${pt.y})`}
              data-tile-index={tile.index}
            >
              <circle cx="0" cy="2.6" r="15.5" fill="var(--hs-tr-stone-shadow)" />
              <circle
                cx="0"
                cy="0"
                r="15.5"
                fill={getTileFillVar(color)}
                stroke={
                  isShortcutEntrance
                    ? 'var(--hs-tr-shortcut)'
                    : isSticky
                      ? 'var(--hs-tr-sticky-ring)'
                      : getTileRimVar(color)
                }
                strokeWidth={isShortcutEntrance || isSticky ? 3.4 : 2.3}
              />
              <TrailShapeGlyph shape={shape} color={getTileInkVar(color)} size={11.5} />
              {isSticky ? (
                <circle
                  cx="0"
                  cy="0"
                  r="19.5"
                  fill="none"
                  stroke="var(--hs-tr-sticky)"
                  strokeWidth="3"
                  strokeDasharray="4 3"
                />
              ) : null}
            </g>
          );
        })}

        {/* Animated custom SVG pawns */}
        {pawnRenderList.map((pawn) => (
          <g
            key={pawn.seatIdx}
            role="img"
            className={`hs-tr-pawn${pawn.hopping ? ' hs-tr-pawn-hopping' : ''}`}
            style={{ transform: `translate(${pawn.x}px, ${pawn.y - 12}px)` }}
            data-testid={`trail-pawn-${pawn.seatIdx}`}
            data-pawn-id={pawn.pawnId}
            aria-label={`${pawn.name} pawn at ${displayPositions[pawn.seatIdx] === -1 ? 'Start' : `tile ${displayPositions[pawn.seatIdx]}`}`}
          >
            <ellipse cx="0" cy="14" rx="11" ry="4.5" fill="var(--hs-tr-pawn-shadow)" />
            <g className="hs-tr-pawn-bob">
              <TrailPawnArtwork pawnId={pawn.pawnId} />
            </g>
            {pawn.trapped ? (
              <circle
                cx="11"
                cy="-10"
                r="6"
                fill="var(--hs-tr-sticky)"
                stroke="var(--hs-tr-card-bg)"
                strokeWidth="1.5"
              />
            ) : null}
          </g>
        ))}
      </svg>
    </div>
  );
}
