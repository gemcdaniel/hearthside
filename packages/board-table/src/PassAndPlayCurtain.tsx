import { useFocusTrap } from '@hearthside/ui';
import { useRef } from 'react';
import './board-table.css';

export interface PassAndPlayCurtainProps {
  readonly open: boolean;
  readonly nextPlayerName: string;
  readonly playerBadge?: string;
  readonly subtitle?: string;
  readonly confirmLabel?: string;
  readonly onReady: () => void;
}

/**
 * Reusable accessible privacy curtain for local same-device Pass-and-Play games
 * with hidden information (e.g., Dominoes, hand-based board games).
 */
export function PassAndPlayCurtain({
  open,
  nextPlayerName,
  playerBadge,
  subtitle = 'Pass the device so only the active player can see their pieces.',
  confirmLabel,
  onReady,
}: PassAndPlayCurtainProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, { active: open });

  if (!open) {
    return null;
  }

  const label = confirmLabel ?? `I'm ${nextPlayerName} — Show Turn`;

  return (
    <div
      className="hs-bt-curtain-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Pass device to ${nextPlayerName}`}
      data-testid="pass-and-play-curtain"
    >
      <div ref={dialogRef} className="hs-bt-curtain-card">
        {playerBadge ? <span className="hs-bt-pill hs-bt-pill-accent">{playerBadge}</span> : null}
        <h2 className="hs-bt-curtain-title">Pass to {nextPlayerName}</h2>
        <p className="hs-bt-curtain-sub">{subtitle}</p>
        <button
          type="button"
          className="hs-bt-btn hs-bt-btn-primary hs-bt-curtain-cta"
          onClick={onReady}
        >
          {label}
        </button>
      </div>
    </div>
  );
}
