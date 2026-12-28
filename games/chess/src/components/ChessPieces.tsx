import type { CSSProperties } from 'react';

export type ChessPieceKind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ChessPieceColor = 'w' | 'b';

export interface ChessPieceProps {
  readonly kind: ChessPieceKind;
  readonly color: ChessPieceColor;
  readonly className?: string;
}

const PIECE_NAMES: Readonly<Record<ChessPieceKind, string>> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

export function decodePieceValue(
  val: number,
): { kind: ChessPieceKind; color: ChessPieceColor } | null {
  if (val === 0) return null;
  const color: ChessPieceColor = val > 0 ? 'w' : 'b';
  switch (Math.abs(val)) {
    case 1:
      return { kind: 'p', color };
    case 2:
      return { kind: 'n', color };
    case 3:
      return { kind: 'b', color };
    case 4:
      return { kind: 'r', color };
    case 5:
      return { kind: 'q', color };
    case 6:
      return { kind: 'k', color };
    default:
      return null;
  }
}

export function describePiece(val: number): string {
  const p = decodePieceValue(val);
  if (!p) return '';
  return `${p.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[p.kind]}`;
}

/**
 * Classic high-contrast Staunton SVG silhouettes adapted to Warm Hearthside semantic tokens:
 * - White: warm ivory fill with dark walnut stroke.
 * - Black: carved espresso fill with warm champagne stroke.
 */
export function ChessPiece({ kind, color, className }: ChessPieceProps) {
  const fill = color === 'w' ? 'var(--hs-ch-white-fill)' : 'var(--hs-ch-black-fill)';
  const stroke = color === 'w' ? 'var(--hs-ch-white-stroke)' : 'var(--hs-ch-black-stroke)';
  const style: CSSProperties = { fill, stroke };

  return (
    <svg
      viewBox="0 0 45 45"
      className={['hs-ch-piece', `hs-ch-piece-${color}`, className].filter(Boolean).join(' ')}
      style={style}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'p' ? (
        <path d="M22.5 9c-2.2 0-4 1.8-4 4 0 .9.3 1.7.8 2.4-2 1.1-3.3 3.2-3.3 5.6 0 2 .9 3.8 2.4 5-3 1.1-7.4 5.5-7.4 13.5h23c0-8-4.4-12.4-7.4-13.5 1.5-1.2 2.4-3 2.4-5 0-2.4-1.3-4.5-3.3-5.6.5-.7.8-1.5.8-2.4 0-2.2-1.8-4-4-4z" />
      ) : null}
      {kind === 'r' ? (
        <g>
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
          <path d="M34 14l-3 3H14l-3-3" />
          <path d="M31 17v12.5H14V17" />
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
        </g>
      ) : null}
      {kind === 'n' ? (
        <g>
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
          <path d="M24 18c.4 2.9-5.5 7.4-8 9-3 2-2.8 4.3-5 4-1-.9 1.4-3 0-3-1 0 .2 1.2-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.9-1.9 2-3.5c-.7-1-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.8-2 2.5-3c1 0 1 3 1 3" />
          <circle cx="15" cy="15.5" r="1" fill={stroke} stroke="none" />
        </g>
      ) : null}
      {kind === 'b' ? (
        <g>
          <path d="M9 36c3.4-1 10.1.4 13.5-2 3.4 2.4 10.1 1 13.5 2 0 0 1.6.5 3 2-.7 1-1.6 1-3 .5-3.4-1-10.1.5-13.5-1-3.4 1.5-10.1 0-13.5 1-1.4.5-2.3.5-3-.5 1.4-1.9 3-2 3-2z" />
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
          <circle cx="22.5" cy="8" r="2.5" />
          <path d="M22.5 18v5M20 20.5h5" fill="none" stroke={stroke} strokeWidth="2" />
        </g>
      ) : null}
      {kind === 'q' ? (
        <g>
          <circle cx="6" cy="12" r="2" />
          <circle cx="14" cy="9" r="2" />
          <circle cx="22.5" cy="8" r="2" />
          <circle cx="31" cy="9" r="2" />
          <circle cx="39" cy="12" r="2" />
          <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
          <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
        </g>
      ) : null}
      {kind === 'k' ? (
        <g>
          <path d="M22.5 11.6V6M20 8h5" fill="none" stroke={stroke} strokeWidth="2.2" />
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
          <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" />
          <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0" fill="none" />
        </g>
      ) : null}
    </svg>
  );
}
