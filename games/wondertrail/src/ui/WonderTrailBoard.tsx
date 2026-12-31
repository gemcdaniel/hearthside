import { useEffect, useMemo, useRef, useState } from 'react';
import candyBoardUrl from '../../../../assets/boards/wondertrail-candy-kingdom.webp';
import woodlandBoardUrl from '../../../../assets/boards/wondertrail-enchanted-woodland.webp';
import spacewayBoardUrl from '../../../../assets/boards/wondertrail-starlight-spaceway.webp';
import type { TrailBoardDef, TrailMoveResult, TrailTheme } from '../types';
import {
  BOARD_VIEWBOX_H,
  BOARD_VIEWBOX_W,
  getBoardPathPoints,
  getTilePoint,
} from './boardGeometry';

function computeHeirloomClusterSlot(
  count: number,
  slot: number,
): { readonly x: number; readonly y: number; readonly scale: number } {
  if (count <= 1) {
    return { x: 0, y: 0, scale: 1.28 };
  }
  const idx = Math.max(0, slot);
  if (count === 2) {
    return idx === 0 ? { x: -20, y: -5, scale: 1.06 } : { x: 20, y: 4, scale: 1.06 };
  }
  if (count === 3) {
    const arc: readonly { readonly x: number; readonly y: number }[] = [
      { x: -21, y: -9 },
      { x: 21, y: -9 },
      { x: 0, y: 12 },
    ];
    const pt = arc[idx % 3]!;
    return { x: pt.x, y: pt.y, scale: 0.96 };
  }
  if (count === 4) {
    const fan: readonly { readonly x: number; readonly y: number }[] = [
      { x: -22, y: -13 },
      { x: 22, y: -13 },
      { x: -16, y: 11 },
      { x: 16, y: 11 },
    ];
    const pt = fan[idx % 4]!;
    return { x: pt.x, y: pt.y, scale: 0.92 };
  }
  const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
  return {
    x: Math.round(Math.cos(angle) * 26),
    y: Math.round(Math.sin(angle) * 18),
    scale: 0.88,
  };
}
import { TrailPawnArtwork, TrailShapeGlyph, getTileInkVar } from './TrailIcons';

const BOARD_ART_URLS: Readonly<Record<TrailTheme, string>> = {
  candy_kingdom: candyBoardUrl,
  enchanted_woodland: woodlandBoardUrl,
  starlight_spaceway: spacewayBoardUrl,
};

export interface WonderTrailBoardProps {
  readonly board: TrailBoardDef;
  readonly positions: readonly number[];
  readonly activeSeat?: number;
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

export function WonderTrailBoard({
  board,
  positions,
  activeSeat = -1,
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
  const safePositions = Array.isArray(positions) ? positions : [];
  const safePawns = Array.isArray(seatPawns) ? seatPawns : [];
  const safeNames = Array.isArray(seatNames) ? seatNames : [];
  const safeSticky = Array.isArray(stickyTrapped) ? stickyTrapped : [];
  const safeTiles = Array.isArray(board.tiles) ? board.tiles : [];
  const safeBoardPawns = Array.isArray(board.pawns) ? board.pawns : [];

  const pathPoints = useMemo(() => getBoardPathPoints(board.theme), [board.theme]);
  const boardArtUrl = BOARD_ART_URLS[board.theme] ?? candyBoardUrl;
  const [displayPositions, setDisplayPositions] = useState<readonly number[]>(safePositions);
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
      setDisplayPositions(safePositions);
      setHoppingSeat(null);
      if (lastMove && moveSeq !== lastSeqRef.current) {
        onAnimationDone?.();
      }
      return;
    }

    lastSeqRef.current = moveSeq;
    const seatIdx = lastMove.seatIndex;
    const steps = Array.isArray(lastMove.hopPath) ? [...lastMove.hopPath] : [];
    const totalSteps = steps.length;

    if (totalSteps === 0) {
      setDisplayPositions(safePositions);
      setHoppingSeat(null);
      if (lastMove.stickyTriggered) {
        onStickySound?.();
      }
      onAnimationDone?.();
      return;
    }

    setHoppingSeat(seatIdx);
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
      setDisplayPositions(safePositions);
      setHoppingSeat(null);
      if (lastMove.stickyTriggered) {
        onStickySound?.();
      }
      onAnimationDone?.();
    }, endDelay + 90);
    timersRef.current.push(doneTimer);
  }, [moveSeq, positions, lastMove, instant]);

  const pawnRenderList = useMemo(() => {
    const groups = new Map<number, number[]>();
    displayPositions.forEach((pos, seatIdx) => {
      const list = groups.get(pos) ?? [];
      list.push(seatIdx);
      groups.set(pos, list);
    });

    const items = displayPositions.map((pos, seatIdx) => {
      const cluster = groups.get(pos) ?? [seatIdx];
      const slot = cluster.indexOf(seatIdx);
      const placement = computeHeirloomClusterSlot(cluster.length, slot);
      const base = getTilePoint(pos, board.theme);
      return {
        seatIdx,
        pawnId:
          safePawns[seatIdx] ??
          safeBoardPawns[seatIdx % Math.max(1, safeBoardPawns.length)]?.id ??
          'gingerbread',
        name: safeNames[seatIdx] ?? `Player ${seatIdx + 1}`,
        x: base.x + placement.x,
        y: base.y + placement.y,
        scale: placement.scale,
        trapped: Boolean(safeSticky[seatIdx]),
        hopping: hoppingSeat === seatIdx,
        isActive: seatIdx === activeSeat,
      };
    });

    // Painter's order: draw higher pawns first so lower/active/hopping pawns sit cleanly in front.
    return items.sort((a, b) => {
      if (a.hopping !== b.hopping) {
        return a.hopping ? 1 : -1;
      }
      if (a.y !== b.y) {
        return a.y - b.y;
      }
      return Number(a.isActive) - Number(b.isActive);
    });
  }, [
    displayPositions,
    board.theme,
    board.pawns,
    seatPawns,
    seatNames,
    stickyTrapped,
    hoppingSeat,
    activeSeat,
  ]);

  const landingIndex = lastMove ? lastMove.endIndex : -99;

  return (
    <div className="hs-tr-board-frame" data-wt-theme={board.theme}>
      <div className="hs-tr-board-wrap" data-wt-theme={board.theme} data-testid="wondertrail-board">
        <svg
          viewBox={`0 0 ${BOARD_VIEWBOX_W} ${BOARD_VIEWBOX_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="hs-tr-board-svg"
          role="img"
          aria-label={`${board.name} trail board with ${safeTiles.length} spaces`}
        >
          {/* Full-bleed calibrated painted storybook board */}
          <image
            href={boardArtUrl}
            x="0"
            y="0"
            width={BOARD_VIEWBOX_W}
            height={BOARD_VIEWBOX_H}
            preserveAspectRatio="xMidYMid slice"
          />

          {/* Subtle calibrated tile markers — zero duplicate text labels over painted art */}
          {safeTiles.map((tile) => {
            const pt = pathPoints[tile.index];
            if (!pt) {
              return null;
            }
            const isLanding = tile.index === landingIndex;
            const isSticky = stickySpacesEnabled && Boolean(tile.stickyName);
            const isShortcutEntrance = Boolean(tile.shortcutTo && tile.shortcutTo > tile.index);

            if (tile.kind === 'finish') {
              return isLanding ? (
                <circle
                  key={tile.index}
                  cx={pt.x}
                  cy={pt.y}
                  r="30"
                  className="hs-tr-landing-ring"
                  data-tile-index={tile.index}
                />
              ) : null;
            }

            const color = tile.color ?? 'red';
            const shape = tile.shape ?? 'circle';
            const glyphInk = getTileInkVar(color);

            return (
              <g
                key={tile.index}
                transform={`translate(${pt.x}, ${pt.y})`}
                data-tile-index={tile.index}
                className="hs-tr-tile-marker"
              >
                {isLanding ? <circle cx="0" cy="0" r="24" className="hs-tr-landing-ring" /> : null}
                {isShortcutEntrance ? (
                  <circle
                    cx="0"
                    cy="0"
                    r="21"
                    fill="none"
                    stroke="var(--hs-tr-shortcut)"
                    strokeWidth="3.5"
                    strokeDasharray="6 4"
                    opacity="0.9"
                  />
                ) : null}
                {isSticky ? (
                  <circle
                    cx="0"
                    cy="0"
                    r="21"
                    fill="none"
                    stroke="var(--hs-tr-sticky-ring)"
                    strokeWidth="3.5"
                    strokeDasharray="4 4"
                    opacity="0.92"
                  />
                ) : null}
                {tile.kind === 'landmark' ? (
                  <g className="hs-tr-landmark-pip">
                    <circle
                      cx="0"
                      cy="0"
                      r="11.5"
                      fill="var(--hs-tr-landmark-bg)"
                      stroke="var(--hs-tr-landmark-rim)"
                      strokeWidth="2.2"
                      opacity="0.9"
                    />
                    <TrailShapeGlyph shape="star" color="var(--hs-tr-landmark-rim)" size={11} />
                  </g>
                ) : (
                  <g opacity="0.72" className="hs-tr-color-glyph">
                    <TrailShapeGlyph shape={shape} color={glyphInk} size={11} />
                  </g>
                )}
              </g>
            );
          })}

          {/* Sculpted heirloom pawns with radial cluster fan, golden active halo & GPU idle bob */}
          {pawnRenderList.map((pawn) => (
            <g
              key={pawn.seatIdx}
              role="img"
              className={`hs-tr-pawn${pawn.isActive ? ' hs-tr-pawn-active' : ''}${pawn.hopping ? ' hs-tr-pawn-hopping' : ''}`}
              style={{ transform: `translate(${pawn.x}px, ${pawn.y - 14}px)` }}
              data-testid={`trail-pawn-${pawn.seatIdx}`}
              data-pawn-id={pawn.pawnId}
              aria-label={`${pawn.name} pawn at ${displayPositions[pawn.seatIdx] === -1 ? 'Start' : `tile ${displayPositions[pawn.seatIdx]}`}`}
            >
              {pawn.isActive ? (
                <ellipse
                  cx="0"
                  cy={14.5 * pawn.scale}
                  rx={16 * pawn.scale}
                  ry={6.4 * pawn.scale}
                  className="hs-tr-active-pawn-ring"
                />
              ) : null}
              <ellipse
                cx="0"
                cy={14.8 * pawn.scale}
                rx={11.8 * pawn.scale}
                ry={4.4 * pawn.scale}
                fill="var(--hs-tr-pawn-shadow)"
              />
              <g className="hs-tr-pawn-bob">
                <g
                  className={
                    pawn.isActive
                      ? 'hs-tr-pawn-figure hs-tr-pawn-figure-active'
                      : 'hs-tr-pawn-figure'
                  }
                  transform={`scale(${pawn.scale})`}
                >
                  <TrailPawnArtwork pawnId={pawn.pawnId} />
                </g>
              </g>
              {pawn.trapped ? (
                <circle
                  cx={11 * pawn.scale}
                  cy={-11 * pawn.scale}
                  r="6.2"
                  fill="var(--hs-tr-sticky)"
                  stroke="var(--hs-tr-card-bg)"
                  strokeWidth="1.8"
                />
              ) : null}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
