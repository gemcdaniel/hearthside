import { useEffect, useMemo, useRef, useState } from 'react';
import candyBoardUrl from '../../../../assets/boards/wondertrail-candy-kingdom.webp';
import woodlandBoardUrl from '../../../../assets/boards/wondertrail-enchanted-woodland.webp';
import spacewayBoardUrl from '../../../../assets/boards/wondertrail-starlight-spaceway.webp';
import type { TrailBoardDef, TrailMoveResult, TrailTheme } from '../types';
import {
  BOARD_VIEWBOX_H,
  BOARD_VIEWBOX_W,
  computePawnClusterOffsets,
  getBoardPathPoints,
  getTilePoint,
} from './boardGeometry';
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

    return displayPositions.map((pos, seatIdx) => {
      const cluster = groups.get(pos) ?? [seatIdx];
      const slot = cluster.indexOf(seatIdx);
      const offset = computePawnClusterOffsets(cluster.length, slot);
      const base = getTilePoint(pos, board.theme);
      return {
        seatIdx,
        pawnId:
          safePawns[seatIdx] ??
          safeBoardPawns[seatIdx % Math.max(1, safeBoardPawns.length)]?.id ??
          'gingerbread',
        name: safeNames[seatIdx] ?? `Player ${seatIdx + 1}`,
        x: base.x + offset.x,
        y: base.y + offset.y,
        trapped: Boolean(safeSticky[seatIdx]),
        hopping: hoppingSeat === seatIdx,
        isActive: seatIdx === activeSeat,
      };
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

          {/* Expressive scaled SVG pawns (1.3×) with grounded shadows & active-turn ring */}
          {pawnRenderList.map((pawn) => (
            <g
              key={pawn.seatIdx}
              role="img"
              className={`hs-tr-pawn${pawn.hopping ? ' hs-tr-pawn-hopping' : ''}`}
              style={{ transform: `translate(${pawn.x}px, ${pawn.y - 16}px)` }}
              data-testid={`trail-pawn-${pawn.seatIdx}`}
              data-pawn-id={pawn.pawnId}
              aria-label={`${pawn.name} pawn at ${displayPositions[pawn.seatIdx] === -1 ? 'Start' : `tile ${displayPositions[pawn.seatIdx]}`}`}
            >
              {pawn.isActive ? (
                <ellipse cx="0" cy="18" rx="18" ry="8" className="hs-tr-active-pawn-ring" />
              ) : null}
              <ellipse cx="0" cy="18" rx="13.5" ry="5.5" fill="var(--hs-tr-pawn-shadow)" />
              <g className="hs-tr-pawn-bob">
                <g transform="scale(1.3)">
                  <TrailPawnArtwork pawnId={pawn.pawnId} />
                </g>
              </g>
              {pawn.trapped ? (
                <circle
                  cx="14"
                  cy="-13"
                  r="7"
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
