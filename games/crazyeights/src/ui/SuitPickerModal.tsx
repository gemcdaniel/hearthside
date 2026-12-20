import { SUIT_NAMES, type Suit } from '@hearthside/card-table';
import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';

export interface SuitPickerModalProps {
  readonly open: boolean;
  readonly onPickSuit: (suit: Suit) => void;
  readonly onCancel: () => void;
}

const SUIT_OPTIONS: readonly {
  readonly suit: Suit;
  readonly symbol: string;
  readonly red: boolean;
}[] = [
  { suit: 'C', symbol: '♣', red: false },
  { suit: 'D', symbol: '♦', red: true },
  { suit: 'H', symbol: '♥', red: true },
  { suit: 'S', symbol: '♠', red: false },
];

export function SuitPickerModal({ open, onPickSuit, onCancel }: SuitPickerModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { active: open, onEscape: onCancel });

  if (!open) {
    return null;
  }

  return (
    <div className="hs-ce-modal-backdrop">
      <div
        ref={ref}
        className="hs-ce-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Choose a suit for your wild 8"
      >
        <h2 className="hs-ce-modal-title">Pick New Suit</h2>
        <p className="hs-ce-modal-subtitle">Your wild 8 changes the active suit to:</p>
        <div className="hs-ce-suit-grid">
          {SUIT_OPTIONS.map((opt) => (
            <button
              key={opt.suit}
              type="button"
              className={`hs-ce-suit-btn ${opt.red ? 'hs-ce-suit-red' : 'hs-ce-suit-black'}`}
              onClick={() => onPickSuit(opt.suit)}
            >
              <span className="hs-ce-suit-symbol" aria-hidden="true">
                {opt.symbol}
              </span>
              <span>{SUIT_NAMES[opt.suit]}</span>
            </button>
          ))}
        </div>
        <button type="button" className="hs-ce-btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
