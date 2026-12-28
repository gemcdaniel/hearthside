import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
});
