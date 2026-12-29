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
const TILE_SHORT = 36;
const GAP = 4;
const ROW_MAX_WIDTH = 440;
const ROW_STRIDE = 88;
const PAD = 24;

/**
 * Computes an auto-wrapping snake layout with perpendicular doubles inside a bounded
 * SVG coordinate space so growing domino chains zoom-to-fit with zero overflow.
 */
export function computeSnakeChainLayout(chain: readonly PlacedDominoTile[]): SnakeChainLayout {
  if (chain.length === 0) {
    return {
      nodes: [],
      width: 240,
      height: 120,
      viewBox: '0 0 240 120',
      leftAnchor: { x: 120, y: 60 },
      rightAnchor: { x: 120, y: 60 },
    };
  }

  const raw: PlacedLayoutNode[] = [];
  let dir: 1 | -1 = 1;
  let cursorX = 0;
  let rowCenterY = TILE_LONG / 2;

  for (let i = 0; i < chain.length; i++) {
    const pt = chain[i]!;
    const isDouble = pt.isDouble;
    const w = isDouble ? TILE_SHORT : TILE_LONG;
    const h = isDouble ? TILE_LONG : TILE_SHORT;

    if (i > 0) {
      const wouldOverflow = dir === 1 ? cursorX + w > ROW_MAX_WIDTH : cursorX - w < 0;
      if (wouldOverflow) {
        rowCenterY += ROW_STRIDE;
        dir = dir === 1 ? -1 : 1;
        cursorX = dir === 1 ? 0 : ROW_MAX_WIDTH;
      }
    }

    const x = dir === 1 ? cursorX : cursorX - w;
    const y = rowCenterY - h / 2;
    const a = dir === 1 ? pt.leftPip : pt.rightPip;
    const b = dir === 1 ? pt.rightPip : pt.leftPip;

    raw.push({
      id: `${pt.tile.id}-${i}`,
      tile: pt,
      x,
      y,
      w,
      h,
      orientation: isDouble ? 'vertical' : 'horizontal',
      a,
      b,
    });

    cursorX = dir === 1 ? x + w + GAP : x - GAP;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of raw) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }

  const offX = PAD - minX;
  const offY = PAD - minY;
  const nodes: PlacedLayoutNode[] = raw.map((n) => ({
    ...n,
    x: n.x + offX,
    y: n.y + offY,
  }));

  const first = nodes[0]!;
  const last = nodes[nodes.length - 1]!;
  const leftAnchor = { x: Math.max(18, first.x - 18), y: first.y + first.h / 2 };
  const rightAnchor = { x: last.x + last.w + 18, y: last.y + last.h / 2 };

  const width = Math.max(220, maxX - minX + PAD * 2 + 24);
  const height = Math.max(110, maxY - minY + PAD * 2);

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
    <div className="hs-dom-chain-stage" data-testid="domino-chain-stage">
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
                <circle
                  cx={layout.leftAnchor.x}
                  cy={layout.leftAnchor.y}
                  r="14"
                  className="hs-dom-end-beacon"
                />
              ) : null}
              {awaitingEndChoice && canPlayRight ? (
                <circle
                  cx={layout.rightAnchor.x}
                  cy={layout.rightAnchor.y}
                  r="14"
                  className="hs-dom-end-beacon"
                />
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
