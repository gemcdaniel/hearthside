import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CPU_CHARACTERS, EXPRESSION_FRAME_INDEX } from './characters';
import { CharacterPortrait } from './CharacterPortrait';
import type { Expression } from './types';

describe('CharacterPortrait', () => {
  it('renders all 8 CPU characters with sprite URLs and metadata', () => {
    expect(CPU_CHARACTERS).toHaveLength(8);
    for (const char of CPU_CHARACTERS) {
      const { unmount } = render(
        <CharacterPortrait
          seat={{
            seatIndex: 1,
            kind: 'cpu',
            displayName: char.name,
            characterId: char.id,
            difficulty: 'medium',
            cardCount: 7,
            isActiveTurn: true,
            expression: 'idle',
          }}
        />,
      );
      const sprite = screen.getByRole('img', { name: `${char.name} (idle)` });
      expect(sprite).toHaveAttribute('data-character-id', char.id);
      expect(sprite).toHaveAttribute('data-frame-index', '0');
      expect(screen.getByText(char.name)).toBeInTheDocument();
      expect(screen.getByLabelText(new RegExp(`${char.name}, 7 cards`))).toBeInTheDocument();
      expect(document.querySelector('.hs-ct-card-count')).toBeNull();
      unmount();
    }
  });

  it('maps all 5 expressions to horizontal sprite frame indices 0..4', () => {
    const expressions: Expression[] = ['idle', 'thinking', 'happy', 'shocked', 'celebrating'];
    for (const expr of expressions) {
      const { unmount } = render(
        <CharacterPortrait
          seat={{
            seatIndex: 2,
            kind: 'cpu',
            displayName: 'Zorp',
            characterId: 'zorp',
            cardCount: 4,
            expression: expr,
          }}
        />,
      );
      const frame = EXPRESSION_FRAME_INDEX[expr];
      const sprite = screen.getByRole('img', { name: `Zorp (${expr})` });
      expect(sprite).toHaveAttribute('data-expression', expr);
      expect(sprite).toHaveAttribute('data-frame-index', String(frame));
      expect(sprite.style.backgroundPosition).toBe(`${frame * 25}% 100%`);
      unmount();
    }
  });

  it('renders human seats cleanly with preset avatar fallback', () => {
    render(
      <CharacterPortrait
        seat={{
          seatIndex: 0,
          kind: 'human',
          displayName: 'Alice',
          avatarId: 'fox',
          accentColor: 'terracotta',
          cardCount: 5,
        }}
      />,
    );
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByLabelText(/Alice, 5 cards/)).toBeInTheDocument();
    expect(document.querySelector('.hs-ct-card-count')).toBeNull();
  });
});
