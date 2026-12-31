import type { DominoEnd, PlacedDominoTile } from '../types';
import { DominoTileSvg } from './DominoTileSvg';

export interface PlacedLayoutNode {
  readonly id: string;
  readonly tile: PlacedDominoTile;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly orientation: 'horizontal' | 'vertical';
  readonly a: number;
  readonly b: number;
  readonly isCorner: boolean;
  readonly dir: 1 | -1;
}

export interface SnakeChainLayout {
  readonly nodes: readonly PlacedLayoutNode[];
  readonly width: number;
  readonly height: number;
  readonly viewBox: string;
  readonly leftAnchor: { readonly x: number; readonly y: number };
  readonly rightAnchor: { readonly x: number; readonly y: number };
}

const TILE_LONG = 68;
const TILE_SHORT = 34;
const GAP = 3;
const LANE_W = 460;
const BEACON_OFFSET = 22;
const BEACON_R = 16;
const PAD = 24;
const MIN_VIEW_W = 560;
const MIN_VIEW_H = 300;

/**
 * Computes a continuous 90°-corner winding snake layout with perpendicular doubles
 * and stable minimum viewBox dimensions so early tiles stay natural tabletop size
 * instead of shrinking, and outward L/R end markers never overlap tiles.
 */
export function computeSnakeChainLayout(chain: readonly PlacedDominoTile[]): SnakeChainLayout {
  if (chain.length === 0) {
    return {
      nodes: [],
      width: MIN_VIEW_W,
      height: MIN_VIEW_H,
      viewBox: `0 0 ${MIN_VIEW_W} ${MIN_VIEW_H}`,
      leftAnchor: { x: MIN_VIEW_W / 2 - 28, y: MIN_VIEW_H / 2 },
      rightAnchor: { x: MIN_VIEW_W / 2 + 28, y: MIN_VIEW_H / 2 },
    };
  }

  const raw: PlacedLayoutNode[] = [];
  let dir: 1 | -1 = 1;
  let rowCenterY = TILE_LONG / 2;

  for (let i = 0; i < chain.length; i++) {
    const pt = chain[i]!;
    const isDouble = pt.isDouble;

    if (i === 0) {
      const w = isDouble ? TILE_SHORT : TILE_LONG;
      const h = isDouble ? TILE_LONG : TILE_SHORT;
      raw.push({
        id: `${pt.tile.id}-${i}`,
        tile: pt,
        x: 0,
        y: rowCenterY - h / 2,
        w,
        h,
        orientation: isDouble ? 'vertical' : 'horizontal',
        a: pt.leftPip,
        b: pt.rightPip,
        isCorner: false,
        dir,
      });
      continue;
    }

    const prev = raw[i - 1]!;
    const candW = isDouble ? TILE_SHORT : TILE_LONG;
    const candH = isDouble ? TILE_LONG : TILE_SHORT;
    const nextX = dir === 1 ? prev.x + prev.w + GAP : prev.x - GAP - candW;
    const wouldOverflow = dir === 1 ? nextX + candW > LANE_W : nextX < 0;

    if (wouldOverflow && !prev.isCorner) {
      // Execute a true 90° downward turn flush against the outer half of the previous tile.
      const w = TILE_SHORT;
      const h = TILE_LONG;
      const x = dir === 1 ? prev.x + prev.w - TILE_SHORT : prev.x;
      const y = prev.y + prev.h + GAP;
      rowCenterY = y + TILE_LONG * 0.75;
      dir = dir === 1 ? -1 : 1;

      raw.push({
        id: `${pt.tile.id}-${i}`,
        tile: pt,
        x,
        y,
        w,
        h,
        orientation: 'vertical',
        a: pt.leftPip,
        b: pt.rightPip,
        isCorner: true,
        dir,
      });
    } else {
      const x = nextX;
      const y = rowCenterY - candH / 2;
      const a = dir === 1 ? pt.leftPip : pt.rightPip;
      const b = dir === 1 ? pt.rightPip : pt.leftPip;

      raw.push({
        id: `${pt.tile.id}-${i}`,
        tile: pt,
        x,
        y,
        w: candW,
        h: candH,
        orientation: isDouble ? 'vertical' : 'horizontal',
        a,
        b,
        isCorner: false,
        dir,
      });
    }
  }

  const rawFirst = raw[0]!;
  const rawLast = raw[raw.length - 1]!;
  const rawLeftAnchor = {
    x: rawFirst.x - GAP - BEACON_OFFSET,
    y: rawFirst.y + rawFirst.h / 2,
  };
  const rawRightAnchor = rawLast.isCorner
    ? {
        x:
          rawLast.dir === -1
            ? rawLast.x - GAP - BEACON_OFFSET
            : rawLast.x + rawLast.w + GAP + BEACON_OFFSET,
        y: rawLast.y + rawLast.h * 0.75,
      }
    : {
        x:
          rawLast.dir === 1
            ? rawLast.x + rawLast.w + GAP + BEACON_OFFSET
            : rawLast.x - GAP - BEACON_OFFSET,
        y: rawLast.y + rawLast.h / 2,
      };

  let minX = Math.min(rawLeftAnchor.x - BEACON_R, rawRightAnchor.x - BEACON_R);
  let minY = Math.min(rawLeftAnchor.y - BEACON_R, rawRightAnchor.y - BEACON_R);
  let maxX = Math.max(rawLeftAnchor.x + BEACON_R, rawRightAnchor.x + BEACON_R);
  let maxY = Math.max(rawLeftAnchor.y + BEACON_R, rawRightAnchor.y + BEACON_R);
  for (const n of raw) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }

  const spanW = maxX - minX;
  const spanH = maxY - minY;
  const width = Math.max(MIN_VIEW_W, spanW + PAD * 2);
  const height = Math.max(MIN_VIEW_H, spanH + PAD * 2);
  const offX = (width - spanW) / 2 - minX;
  const offY = (height - spanH) / 2 - minY;

  const nodes: PlacedLayoutNode[] = raw.map((n) => ({
    ...n,
    x: n.x + offX,
    y: n.y + offY,
  }));

  const leftAnchor = { x: rawLeftAnchor.x + offX, y: rawLeftAnchor.y + offY };
  const rightAnchor = { x: rawRightAnchor.x + offX, y: rawRightAnchor.y + offY };

  return {
    nodes,
    width,
    height,
    viewBox: `0 0 ${Math.round(width)} ${Math.round(height)}`,
    leftAnchor,
    rightAnchor,
  };
}

export interface DominoChainProps {
  readonly chain: readonly PlacedDominoTile[];
  readonly lastTileId?: string;
  readonly leftEnd: number;
  readonly rightEnd: number;
  readonly openEndSum: number;
  readonly isAllFives: boolean;
  readonly awaitingEndChoice: boolean;
  readonly canPlayLeft: boolean;
  readonly canPlayRight: boolean;
  readonly onChooseEnd: (end: DominoEnd) => void;
}

export function DominoChain({
  chain,
  lastTileId,
  leftEnd,
  rightEnd,
  openEndSum,
  isAllFives,
  awaitingEndChoice,
  canPlayLeft,
  canPlayRight,
  onChooseEnd,
}: DominoChainProps) {
  const layout = computeSnakeChainLayout(chain);

  return (
    <div
      className={`hs-dom-chain-stage${awaitingEndChoice ? ' hs-dom-chain-picking' : ''}`}
      data-testid="domino-chain-stage"
    >
      {chain.length === 0 ? (
        <div className="hs-dom-empty-prompt">
          <span>Tap a highlighted domino in your rack to start the chain!</span>
        </div>
      ) : (
        <>
          <div className="hs-dom-chain-svg-wrap">
            <svg
              className="hs-dom-chain-svg"
              viewBox={layout.viewBox}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`Domino chain with ${chain.length} tiles, open ends ${leftEnd} and ${rightEnd}`}
            >
              {layout.nodes.map((node) => (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  data-tile-id={node.tile.tile.id}
                  data-double={node.tile.isDouble ? 'true' : 'false'}
                  data-corner={node.isCorner ? 'true' : 'false'}
                >
                  <foreignObject width={node.w} height={node.h}>
                    <DominoTileSvg
                      a={node.a}
                      b={node.b}
                      orientation={node.orientation}
                      highlighted={node.tile.tile.id === lastTileId}
                      className="hs-dom-placed-svg"
                    />
                  </foreignObject>
                </g>
              ))}
              {awaitingEndChoice && canPlayLeft ? (
                <g
                  className="hs-dom-end-marker"
                  role="button"
                  tabIndex={0}
                  aria-label={`Play on left end (${leftEnd})`}
                  onClick={() => onChooseEnd('left')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChooseEnd('left');
                    }
                  }}
                >
                  <circle
                    cx={layout.leftAnchor.x}
                    cy={layout.leftAnchor.y}
                    r={BEACON_R}
                    className="hs-dom-end-beacon"
                  />
                  <text
                    x={layout.leftAnchor.x}
                    y={layout.leftAnchor.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="hs-dom-end-label"
                  >
                    L
                  </text>
                </g>
              ) : null}
              {awaitingEndChoice && canPlayRight ? (
                <g
                  className="hs-dom-end-marker"
                  role="button"
                  tabIndex={0}
                  aria-label={`Play on right end (${rightEnd})`}
                  onClick={() => onChooseEnd('right')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChooseEnd('right');
                    }
                  }}
                >
                  <circle
                    cx={layout.rightAnchor.x}
                    cy={layout.rightAnchor.y}
                    r={BEACON_R}
                    className="hs-dom-end-beacon"
                  />
                  <text
                    x={layout.rightAnchor.x}
                    y={layout.rightAnchor.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="hs-dom-end-label"
                  >
                    R
                  </text>
                </g>
              ) : null}
            </svg>
          </div>

          <div className="hs-dom-chain-hud">
            <span className="hs-bt-pill">
              Ends: <strong>{leftEnd}</strong> · <strong>{rightEnd}</strong>
            </span>
            {isAllFives ? (
              <span
                className={`hs-bt-pill${openEndSum > 0 && openEndSum % 5 === 0 ? ' hs-bt-pill-accent' : ''}`}
              >
                Sum: {openEndSum}
              </span>
            ) : null}
          </div>

          {awaitingEndChoice ? (
            <div className="hs-dom-end-picker" role="group" aria-label="Choose chain end">
              {canPlayLeft ? (
                <button
                  type="button"
                  className="hs-bt-btn hs-bt-btn-primary hs-dom-end-btn"
                  data-testid="domino-play-left"
                  onClick={() => onChooseEnd('left')}
                >
                  ← Play Left ({leftEnd})
                </button>
              ) : null}
              {canPlayRight ? (
                <button
                  type="button"
                  className="hs-bt-btn hs-bt-btn-primary hs-dom-end-btn"
                  data-testid="domino-play-right"
                  onClick={() => onChooseEnd('right')}
                >
                  Play Right ({rightEnd}) →
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
