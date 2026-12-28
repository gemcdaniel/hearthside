import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CribbagePegboard } from './CribbagePegboard';

describe('CribbagePegboard', () => {
  it('renders 2-lane 121-point heirloom U-turn track with milestones, Skunk, and Double Skunk', () => {
    render(
      <CribbagePegboard
        targetScore={121}
        lanes={[
          { id: 'p0', label: 'You', score: 42, prevScore: 34 },
          { id: 'p1', label: 'Zorp', score: 28, prevScore: 26 },
        ]}
      />,
    );

    const board = screen.getByTestId('cribbage-pegboard');
    expect(board).toHaveAttribute('data-target-score', '121');
    expect(screen.getByText('42/121')).toBeInTheDocument();
    expect(screen.getByText('28/121')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText('90')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('S 91')).toBeInTheDocument();
    expect(screen.getByText('SS 61')).toBeInTheDocument();
  });

  it('renders 3-lane 61-point short track with skunk markers', () => {
    render(
      <CribbagePegboard
        targetScore={61}
        lanes={[
          { id: 'p0', label: 'You', score: 15 },
          { id: 'p1', label: 'Pip', score: 22 },
          { id: 'p2', label: 'Leo', score: 8 },
        ]}
      />,
    );

    expect(screen.getByTestId('cribbage-pegboard')).toHaveAttribute('data-target-score', '61');
    expect(screen.getByText('S 46')).toBeInTheDocument();
    expect(screen.getByText('SS 31')).toBeInTheDocument();
    expect(screen.getByText('22/61')).toBeInTheDocument();
  });
});
