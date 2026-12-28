import type { ReactNode } from 'react';
import './board-table.css';

export interface DieState {
  readonly value: number;
  readonly used?: boolean;
}

export interface DiceTrayProps {
  readonly dice: readonly DieState[];
  readonly rolling?: boolean;
  readonly rollSeq?: number;
  readonly ariaLabel?: string;
  readonly children?: ReactNode;
}

const PIP_COORDS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

function formatRollAnnouncement(dice: readonly DieState[]): string {
  if (dice.length === 0) {
    return 'Waiting for dice roll';
  }
  if (dice.length === 4 && dice[0]) {
    return `Rolled double ${dice[0].value}s`;
  }
  if (dice.length === 2 && dice[0] && dice[1]) {
    return dice[0].value === dice[1].value
      ? `Rolled double ${dice[0].value}s`
      : `Rolled ${dice[0].value} and ${dice[1].value}`;
  }
  return `Rolled ${dice.map((d) => d.value).join(', ')}`;
}

export function DiceTray({
  dice,
  rolling = false,
  rollSeq = 0,
  ariaLabel,
  children,
}: DiceTrayProps) {
  const announcement = formatRollAnnouncement(dice);
  return (
    <div
      className="hs-dt-tray"
      role="group"
      aria-label={ariaLabel ?? announcement}
      data-testid="dice-tray"
      data-rolling={rolling ? 'true' : undefined}
    >
      <div className="hs-dt-dice-row">
        {dice.map((die, idx) => {
          const val = Math.max(1, Math.min(6, Math.round(die.value || 1)));
          const pips = PIP_COORDS[val] ?? PIP_COORDS[1]!;
          return (
            <div
              key={`${rollSeq}-${idx}`}
              className={`hs-dt-die${die.used ? ' hs-dt-die-used' : ''}${rolling ? ' hs-dt-die-rolling' : ''}`}
              data-die-value={val}
              data-die-used={die.used ? 'true' : 'false'}
              aria-hidden="true"
            >
              <svg viewBox="0 0 100 100" className="hs-dt-die-svg">
                <rect x="4" y="4" width="92" height="92" rx="20" className="hs-dt-die-face" />
                {pips.map(([cx, cy], pIdx) => (
                  <circle key={pIdx} cx={cx} cy={cy} r="9.5" className="hs-dt-die-pip" />
                ))}
              </svg>
            </div>
          );
        })}
      </div>
      <span className="hs-dt-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      {children ? <div className="hs-dt-actions">{children}</div> : null}
    </div>
  );
}
