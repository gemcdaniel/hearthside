import type { TrailCard } from '../types';
import { TrailShapeGlyph, getTileFillVar, getTileInkVar, getTileRimVar } from './TrailIcons';

export interface TrailHistoryEntry {
  readonly card: TrailCard;
  readonly actorName: string;
  readonly seq: number;
}

export interface TrailCardDeckProps {
  readonly deckCount: number;
  readonly lastCard: TrailCard | null;
  readonly cardKey: number;
  readonly drawHistory?: readonly TrailHistoryEntry[];
  readonly canDraw: boolean;
  readonly busy: boolean;
  readonly drawLabel: string;
  readonly onDraw: () => void;
}

/**
 * Compact warm felt/parchment parlor card caddy featuring a stacked leather-backed
 * draw deck, 3D flip reveal with celebratory burst on Double/Landmark draws, and a
 * "Last 3 draws" mini-history strip.
 */
export function TrailCardDeck({
  deckCount,
  lastCard,
  cardKey,
  drawHistory = [],
  canDraw,
  busy,
  drawLabel,
  onDraw,
}: TrailCardDeckProps) {
  const showBurst = lastCard && (lastCard.kind === 'double' || lastCard.kind === 'landmark');

  return (
    <div className="hs-tr-deck-panel" aria-label="Card caddy">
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
            {showBurst ? <span className="hs-tr-burst" aria-hidden="true" /> : null}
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

      <div
        className="hs-tr-history-strip"
        aria-label="Last 3 draws"
        data-testid="trail-draw-history"
      >
        <span className="hs-tr-history-label">Last 3</span>
        <div className="hs-tr-history-items">
          {drawHistory.length === 0 ? (
            <span className="hs-tr-history-empty">—</span>
          ) : (
            drawHistory.slice(0, 3).map((entry) => (
              <span
                key={entry.seq}
                className="hs-tr-history-chip"
                title={
                  entry.card.kind === 'landmark'
                    ? `${entry.actorName}: ${entry.card.landmarkName}`
                    : `${entry.actorName}: ${entry.card.kind === 'double' ? '2× ' : ''}${entry.card.color}`
                }
              >
                {entry.card.kind === 'landmark' ? (
                  <svg viewBox="-12 -12 24 24" className="hs-tr-history-svg" aria-hidden="true">
                    <circle
                      cx="0"
                      cy="0"
                      r="10"
                      fill="var(--hs-tr-landmark-bg)"
                      stroke="var(--hs-tr-landmark-rim)"
                      strokeWidth="2"
                    />
                    <TrailShapeGlyph shape="star" color="var(--hs-tr-landmark-rim)" size={11} />
                  </svg>
                ) : (
                  <svg viewBox="-12 -12 24 24" className="hs-tr-history-svg" aria-hidden="true">
                    <rect
                      x="-10"
                      y="-10"
                      width="20"
                      height="20"
                      rx="5"
                      fill={getTileFillVar(entry.card.color ?? 'red')}
                      stroke={getTileRimVar(entry.card.color ?? 'red')}
                      strokeWidth="2"
                    />
                    <TrailShapeGlyph
                      shape={entry.card.shape ?? 'circle'}
                      color={getTileInkVar(entry.card.color ?? 'red')}
                      size={10}
                    />
                  </svg>
                )}
                {entry.card.kind === 'double' ? <span className="hs-tr-history-x2">×2</span> : null}
              </span>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
