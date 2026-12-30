import type { TrailCard } from '../types';
import { TrailShapeGlyph, getTileFillVar, getTileInkVar, getTileRimVar } from './TrailIcons';

export interface TrailCardDeckProps {
  readonly deckCount: number;
  readonly lastCard: TrailCard | null;
  readonly cardKey: number;
  readonly canDraw: boolean;
  readonly busy: boolean;
  readonly drawLabel: string;
  readonly onDraw: () => void;
}

/**
 * Large zero-reading tap-to-draw card deck with 3D flip reveal showing single/double
 * color+shape swatches or a themed Landmark badge.
 */
export function TrailCardDeck({
  deckCount,
  lastCard,
  cardKey,
  canDraw,
  busy,
  drawLabel,
  onDraw,
}: TrailCardDeckProps) {
  return (
    <div className="hs-tr-deck-panel">
      <button
        type="button"
        className={`hs-tr-draw-btn${canDraw && !busy ? ' hs-tr-draw-ready' : ''}`}
        disabled={!canDraw || busy}
        onClick={onDraw}
        data-testid="trail-draw-btn"
        title={drawLabel}
      >
        <div className="hs-tr-deck-stack" aria-hidden="true">
          <div className="hs-tr-card-back hs-tr-card-back-under" />
          <div className="hs-tr-card-back">
            <span className="hs-tr-card-back-emblem">★</span>
            <span className="hs-tr-card-back-count">{deckCount}</span>
          </div>
        </div>
        <span className="hs-tr-draw-caption">{canDraw ? 'Tap to Draw' : 'Waiting…'}</span>
      </button>

      <div className="hs-tr-reveal-slot" aria-live="polite">
        {lastCard ? (
          <div
            key={cardKey}
            className={`hs-tr-drawn-card hs-tr-drawn-card-${lastCard.kind}`}
            data-testid="trail-drawn-card"
          >
            {lastCard.kind === 'landmark' ? (
              <div className="hs-tr-landmark-card-inner">
                <svg viewBox="-20 -20 40 40" className="hs-tr-card-star" aria-hidden="true">
                  <TrailShapeGlyph shape="star" color="var(--hs-tr-landmark-rim)" size={26} />
                </svg>
                <span className="hs-tr-landmark-card-title">{lastCard.landmarkName}</span>
                <span className="hs-tr-card-tag">Landmark</span>
              </div>
            ) : (
              <div className="hs-tr-color-card-inner">
                <div className="hs-tr-swatch-row">
                  <svg viewBox="-22 -22 44 44" className="hs-tr-swatch-svg" aria-hidden="true">
                    <rect
                      x="-20"
                      y="-20"
                      width="40"
                      height="40"
                      rx="10"
                      fill={getTileFillVar(lastCard.color ?? 'red')}
                      stroke={getTileRimVar(lastCard.color ?? 'red')}
                      strokeWidth="3"
                    />
                    <TrailShapeGlyph
                      shape={lastCard.shape ?? 'circle'}
                      color={getTileInkVar(lastCard.color ?? 'red')}
                      size={22}
                    />
                  </svg>
                  {lastCard.kind === 'double' ? (
                    <svg viewBox="-22 -22 44 44" className="hs-tr-swatch-svg" aria-hidden="true">
                      <rect
                        x="-20"
                        y="-20"
                        width="40"
                        height="40"
                        rx="10"
                        fill={getTileFillVar(lastCard.color ?? 'red')}
                        stroke={getTileRimVar(lastCard.color ?? 'red')}
                        strokeWidth="3"
                      />
                      <TrailShapeGlyph
                        shape={lastCard.shape ?? 'circle'}
                        color={getTileInkVar(lastCard.color ?? 'red')}
                        size={22}
                      />
                    </svg>
                  ) : null}
                </div>
                <span className="hs-tr-card-tag">
                  {lastCard.kind === 'double' ? '2× ' : '1× '}
                  {(lastCard.color ?? '').toUpperCase()}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="hs-tr-drawn-card hs-tr-drawn-empty" aria-hidden="true">
            <span className="hs-tr-card-tag">Card</span>
          </div>
        )}
      </div>
    </div>
  );
}
