import type { ReactNode } from 'react';
import { BanterBubble } from './BanterBubble';
import { CharacterPortrait } from './CharacterPortrait';
import type { BanterMessage, SeatDisplayInfo } from './types';

export interface CardTableShellProps {
  readonly header?: ReactNode;
  readonly opponents: readonly SeatDisplayInfo[];
  readonly activeBanter?: BanterMessage | null;
  readonly cpuBanterEnabled?: boolean;
  readonly onDismissBanter?: (messageId: string) => void;
  readonly centerContent: ReactNode;
  readonly hand?: ReactNode;
  readonly footer?: ReactNode;
  readonly ariaLabel?: string;
  readonly className?: string;
}

type OpponentSlotPosition = 'top' | 'left' | 'right';

function getOpponentPlacement(
  totalOpponents: number,
  index: number,
): { position: OpponentSlotPosition; banterPlacement: 'bottom' | 'left' | 'right' } {
  if (totalOpponents <= 1) {
    return { position: 'top', banterPlacement: 'bottom' };
  }
  if (totalOpponents === 2) {
    return index === 0
      ? { position: 'left', banterPlacement: 'right' }
      : { position: 'right', banterPlacement: 'left' };
  }
  if (index === 0) {
    return { position: 'left', banterPlacement: 'right' };
  }
  if (index === 1) {
    return { position: 'top', banterPlacement: 'bottom' };
  }
  return { position: 'right', banterPlacement: 'left' };
}

export function CardTableShell({
  header,
  opponents,
  activeBanter = null,
  cpuBanterEnabled = true,
  onDismissBanter,
  centerContent,
  hand,
  footer,
  ariaLabel = 'Card table',
  className,
}: CardTableShellProps) {
  const visibleOpponents = opponents.slice(0, 3);
  const classes = ['hs-ct-shell', className].filter(Boolean).join(' ');

  return (
    <section
      className={classes}
      aria-label={ariaLabel}
      data-opponent-count={visibleOpponents.length}
    >
      {header ? <header className="hs-ct-header">{header}</header> : null}

      <div className="hs-ct-table-surface">
        <div
          className={`hs-ct-opponents hs-ct-opponents-${visibleOpponents.length}`}
          aria-label="Opponents"
        >
          {visibleOpponents.map((seat, idx) => {
            const { position, banterPlacement } = getOpponentPlacement(
              visibleOpponents.length,
              idx,
            );
            const seatBanter =
              activeBanter && activeBanter.seatIndex === seat.seatIndex ? activeBanter : null;

            return (
              <div
                key={seat.seatIndex}
                className={`hs-ct-opponent-slot hs-ct-opponent-${position}`}
              >
                <CharacterPortrait seat={seat} size={visibleOpponents.length >= 3 ? 'sm' : 'md'} />
                <BanterBubble
                  message={seatBanter}
                  enabled={cpuBanterEnabled}
                  placement={banterPlacement}
                  onDismiss={onDismissBanter}
                />
              </div>
            );
          })}
        </div>

        <div className="hs-ct-center">{centerContent}</div>
      </div>

      <div className="hs-ct-player-zone">
        {footer ? <div className="hs-ct-footer">{footer}</div> : null}
        {hand ? <div className="hs-ct-hand-wrap">{hand}</div> : null}
      </div>
    </section>
  );
}
