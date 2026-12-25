import type { CardFaceStyleId } from '@hearthside/ui';
import { useEffect, useRef, useState } from 'react';
import { PlayingCard } from './PlayingCard';
import { formatCardCode, type Card } from './types';

export interface LastTrickEntry {
  readonly seatIndex: number;
  readonly seatLabel: string;
  readonly card: Card;
  readonly isWinner: boolean;
}

export interface LastTrickData {
  readonly entries: readonly LastTrickEntry[];
  readonly winnerLabel?: string;
  readonly points?: number;
}

export interface LastTrickPopoverProps {
  readonly lastTrick: LastTrickData;
  readonly faceStyle?: CardFaceStyleId;
}

export function LastTrickPopover({ lastTrick, faceStyle }: LastTrickPopoverProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    function handleClickOutside(event: MouseEvent) {
      if (anchorRef.current && !anchorRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  if (lastTrick.entries.length === 0) {
    return null;
  }

  return (
    <div className="hs-ct-last-trick-anchor" ref={anchorRef}>
      <button
        type="button"
        className="hs-ct-header-tool-btn"
        aria-label="Last trick"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
      >
        Last Trick
      </button>
      {open ? (
        <div className="hs-ct-last-trick-popover" role="dialog" aria-label="Last trick">
          <div className="hs-ct-last-trick-header">
            <span className="hs-ct-last-trick-title">
              {lastTrick.winnerLabel ? `Won by ${lastTrick.winnerLabel}` : 'Previous Trick'}
            </span>
            {typeof lastTrick.points === 'number' && lastTrick.points > 0 ? (
              <span className="hs-ct-rule-chip">+{lastTrick.points} pts</span>
            ) : null}
          </div>
          <div className="hs-ct-last-trick-cards">
            {lastTrick.entries.map((entry) => (
              <div
                key={`${entry.seatIndex}-${formatCardCode(entry.card)}`}
                className={`hs-ct-last-trick-card${entry.isWinner ? ' is-winner' : ''}`}
              >
                <PlayingCard card={entry.card} size="sm" faceStyle={faceStyle} disabled />
                <span className="hs-ct-last-trick-seat">
                  {entry.seatLabel}
                  {entry.isWinner ? ' ★' : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
