import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DiceTray } from './DiceTray';

describe('DiceTray', () => {
  it('renders rolled dice with polite screen-reader announcement and used dimming', () => {
    const { container } = render(
      <DiceTray
        dice={[
          { value: 5, used: false },
          { value: 3, used: true },
        ]}
        rollSeq={1}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Rolled 5 and 3');
    const diceEls = container.querySelectorAll('.hs-dt-die');
    expect(diceEls).toHaveLength(2);
    expect(diceEls[0]).toHaveAttribute('data-die-used', 'false');
    expect(diceEls[1]).toHaveAttribute('data-die-used', 'true');
  });

  it('announces doubles cleanly for 4-die Backgammon turns', () => {
    render(
      <DiceTray
        dice={[
          { value: 4, used: false },
          { value: 4, used: false },
          { value: 4, used: true },
          { value: 4, used: true },
        ]}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Rolled double 4s');
  });

  it('supports interactive hold rail and selectable dice toggling', () => {
    const onToggleDie = vi.fn();
    render(
      <DiceTray
        variant="tabletop"
        interactive
        heldRail
        railLabel="Held"
        dice={[
          { value: 6, held: true },
          { value: 2, selectable: false },
          { value: 1, selectable: true },
        ]}
        onToggleDie={onToggleDie}
      />,
    );

    expect(screen.getByTestId('dice-held-rail')).toBeInTheDocument();
    const heldBtn = screen.getByRole('button', { name: /Die 1, 6, held/i });
    const mutedBtn = screen.getByRole('button', { name: /Die 2, 2, not scoring/i });
    const activeBtn = screen.getByRole('button', { name: /Die 3, 1, active/i });
    expect(heldBtn).toHaveAttribute('aria-pressed', 'true');
    expect(mutedBtn).toBeDisabled();
    fireEvent.click(activeBtn);
    expect(onToggleDie).toHaveBeenCalledWith(2);
  });
});
