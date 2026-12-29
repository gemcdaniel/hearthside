import type { ReactNode } from 'react';
import './board-table.css';

export interface DieState {
  readonly value: number;
  readonly used?: boolean;
  readonly held?: boolean;
  readonly locked?: boolean;
  readonly selected?: boolean;
  readonly selectable?: boolean;
  readonly disabled?: boolean;
}

export interface DiceTrayProps {
  readonly dice: readonly DieState[];
  readonly rolling?: boolean;
  readonly rollSeq?: number;
  readonly interactive?: boolean;
  readonly heldRail?: boolean;
  readonly railLabel?: string;
  readonly variant?: 'compact' | 'tabletop';
  readonly ariaLabel?: string;
  readonly onToggleDie?: (index: number) => void;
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
  const active = dice.filter((d) => d.value >= 1 && d.value <= 6);
  if (active.length === 0) {
    return 'Waiting for dice roll';
  }
  if (active.length === 4 && active[0]) {
    return `Rolled double ${active[0].value}s`;
  }
  if (active.length === 2 && active[0] && active[1]) {
    return active[0].value === active[1].value
      ? `Rolled double ${active[0].value}s`
      : `Rolled ${active[0].value} and ${active[1].value}`;
  }
  return `Rolled ${active.map((d) => d.value).join(', ')}`;
}

function DieFaceSvg({ value }: { readonly value: number }) {
  const val = Math.max(1, Math.min(6, Math.round(value || 1)));
  const pips = PIP_COORDS[val] ?? PIP_COORDS[1]!;
  return (
    <svg viewBox="0 0 100 100" className="hs-dt-die-svg" aria-hidden="true">
      <rect x="4" y="4" width="92" height="92" rx="20" className="hs-dt-die-face" />
      {pips.map(([cx, cy], pIdx) => (
        <circle key={pIdx} cx={cx} cy={cy} r="9.5" className="hs-dt-die-pip" />
      ))}
    </svg>
  );
}

export function DiceTray({
  dice,
  rolling = false,
  rollSeq = 0,
  interactive = false,
  heldRail = false,
  railLabel = 'Held',
  variant = 'compact',
  ariaLabel,
  onToggleDie,
  children,
}: DiceTrayProps) {
  const announcement = formatRollAnnouncement(dice);

  function renderDie(die: DieState, idx: number, inRail: boolean) {
    const val = die.value >= 1 && die.value <= 6 ? Math.round(die.value) : 0;
    const isHeldOrLocked = Boolean(die.held || die.locked);
    const isSelected = Boolean(die.selected);
    const isDisabled =
      Boolean(die.disabled) ||
      val === 0 ||
      (!interactive && !onToggleDie) ||
      (die.selectable === false && !isSelected && !isHeldOrLocked);

    const classes = [
      'hs-dt-die',
      variant === 'tabletop' ? 'hs-dt-die-lg' : '',
      die.used ? 'hs-dt-die-used' : '',
      isHeldOrLocked ? 'hs-dt-die-held' : '',
      isSelected ? 'hs-dt-die-selected' : '',
      die.selectable ? 'hs-dt-die-selectable' : '',
      die.selectable === false && !isSelected && !isHeldOrLocked ? 'hs-dt-die-muted' : '',
      rolling && !isHeldOrLocked && !isSelected && val > 0 ? 'hs-dt-die-rolling' : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (interactive && onToggleDie) {
      const stateWord = isHeldOrLocked
        ? 'held'
        : isSelected
          ? 'selected'
          : die.selectable === false
            ? 'not scoring'
            : 'active';
      const label = val > 0 ? `Die ${idx + 1}, ${val}, ${stateWord}` : `Die ${idx + 1}, unrolled`;
      return (
        <button
          key={`${inRail ? 'r' : 'a'}-${rollSeq}-${idx}`}
          type="button"
          className={`${classes} hs-dt-die-btn`}
          data-die-index={idx}
          data-die-value={val}
          data-die-held={isHeldOrLocked ? 'true' : 'false'}
          data-die-selected={isSelected ? 'true' : 'false'}
          data-die-selectable={die.selectable === undefined ? undefined : String(die.selectable)}
          aria-pressed={isHeldOrLocked || isSelected}
          aria-label={label}
          disabled={isDisabled}
          onClick={() => onToggleDie(idx)}
        >
          {val > 0 ? <DieFaceSvg value={val} /> : <span className="hs-dt-die-blank">?</span>}
        </button>
      );
    }

    return (
      <div
        key={`${rollSeq}-${idx}`}
        className={classes}
        data-die-value={val || 1}
        data-die-used={die.used ? 'true' : 'false'}
        aria-hidden="true"
      >
        <DieFaceSvg value={val || 1} />
      </div>
    );
  }

  const railItems = heldRail
    ? dice.map((d, idx) => ({ d, idx })).filter(({ d }) => d.held || d.locked)
    : [];
  const activeItems = heldRail
    ? dice.map((d, idx) => ({ d, idx })).filter(({ d }) => !d.held && !d.locked)
    : dice.map((d, idx) => ({ d, idx }));

  return (
    <div
      className={`hs-dt-tray${variant === 'tabletop' ? ' hs-dt-tray-tabletop' : ''}${heldRail ? ' hs-dt-tray-with-rail' : ''}`}
      role="group"
      aria-label={ariaLabel ?? announcement}
      data-testid="dice-tray"
      data-rolling={rolling ? 'true' : undefined}
    >
      {heldRail ? (
        <div className="hs-dt-held-rail" aria-label={railLabel} data-testid="dice-held-rail">
          <span className="hs-dt-rail-label">{railLabel}</span>
          <div className="hs-dt-dice-row hs-dt-rail-row">
            {railItems.map(({ d, idx }) => renderDie(d, idx, true))}
            {Array.from({ length: Math.max(0, dice.length - railItems.length) }, (_, pIdx) => (
              <span
                key={`slot-${pIdx}`}
                className={`hs-dt-die-slot${variant === 'tabletop' ? ' hs-dt-die-slot-lg' : ''}`}
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="hs-dt-dice-row hs-dt-active-row">
        {activeItems.map(({ d, idx }) => renderDie(d, idx, false))}
        {heldRail &&
          Array.from({ length: Math.max(0, dice.length - activeItems.length) }, (_, pIdx) => (
            <span
              key={`aslot-${pIdx}`}
              className={`hs-dt-die-slot${variant === 'tabletop' ? ' hs-dt-die-slot-lg' : ''}`}
              aria-hidden="true"
            />
          ))}
      </div>

      <span className="hs-dt-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      {children ? <div className="hs-dt-actions">{children}</div> : null}
    </div>
  );
}
