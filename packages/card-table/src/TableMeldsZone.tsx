import type { CardFaceStyleId } from '@hearthside/ui';
import { PlayingCard } from './PlayingCard';
import { formatCardCode, type Card } from './types';

export interface TableMeldDisplay {
  readonly id: string;
  readonly ownerName: string;
  readonly kind: 'set' | 'run';
  readonly cards: readonly Card[];
  readonly canLayoffSelected?: boolean;
}

export interface TableMeldsZoneProps {
  readonly melds: readonly TableMeldDisplay[];
  readonly faceStyle?: CardFaceStyleId;
  readonly onLayoffToMeld?: (meldId: string) => void;
  readonly className?: string;
}

export function TableMeldsZone({
  melds,
  faceStyle,
  onLayoffToMeld,
  className,
}: TableMeldsZoneProps) {
  const classes = ['hs-ct-melds-zone', className].filter(Boolean).join(' ');

  if (melds.length === 0) {
    return (
      <div className={classes} role="region" aria-label="Table melds">
        <span className="hs-ct-melds-empty">No melds on the table yet</span>
      </div>
    );
  }

  return (
    <div
      className={classes}
      role="region"
      aria-label="Table melds"
      data-testid="table-melds-zone"
      tabIndex={0}
    >
      {melds.map((meld) => {
        const canLayoff = Boolean(meld.canLayoffSelected && onLayoffToMeld);
        return (
          <div
            key={meld.id}
            className="hs-ct-meld-group"
            data-layoff-target={canLayoff ? 'true' : undefined}
          >
            <div className="hs-ct-meld-meta">
              <span className="hs-ct-meld-owner">{meld.ownerName}</span>
              <span className="hs-ct-meld-kind">{meld.kind === 'set' ? 'Set' : 'Run'}</span>
            </div>
            <div className="hs-ct-meld-cards">
              {meld.cards.map((card, idx) => (
                <div key={`${meld.id}-${formatCardCode(card)}-${idx}`} className="hs-ct-meld-slot">
                  <PlayingCard card={card} size="sm" faceStyle={faceStyle} />
                </div>
              ))}
            </div>
            {canLayoff ? (
              <button
                type="button"
                className="hs-ct-layoff-btn"
                onClick={() => onLayoffToMeld?.(meld.id)}
                aria-label={`Lay off onto ${meld.ownerName}'s ${meld.kind}`}
              >
                + Lay Off
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
