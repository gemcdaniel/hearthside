import type { CSSProperties } from 'react';

const PIP_COORDS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  0: [],
  1: [[50, 50]],
  2: [
    [26, 26],
    [74, 74],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [26, 26],
    [74, 26],
    [26, 74],
    [74, 74],
  ],
  5: [
    [26, 26],
    [74, 26],
    [50, 50],
    [26, 74],
    [74, 74],
  ],
  6: [
    [26, 22],
    [74, 22],
    [26, 50],
    [74, 50],
    [26, 78],
    [74, 78],
  ],
};

export interface DominoTileSvgProps {
  readonly a: number;
  readonly b: number;
  readonly orientation?: 'horizontal' | 'vertical';
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly highlighted?: boolean;
}

/**
 * Heirloom carved ivory bone domino SVG with recessed ebony pips, beveled edge,
 * center divider line, and subtle brass spinner rivet.
 */
export function DominoTileSvg({
  a,
  b,
  orientation = 'vertical',
  className,
  style,
  highlighted = false,
}: DominoTileSvgProps) {
  const isHoriz = orientation === 'horizontal';
  const viewBox = isHoriz ? '0 0 100 52' : '0 0 52 100';
  const pipsA = PIP_COORDS[a] ?? [];
  const pipsB = PIP_COORDS[b] ?? [];

  return (
    <svg
      viewBox={viewBox}
      className={`hs-dom-tile-svg${highlighted ? ' hs-dom-tile-glow' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {/* Grounded shadow base */}
      <rect
        x="2"
        y="3"
        width={isHoriz ? 96 : 48}
        height={isHoriz ? 47 : 95}
        rx="7"
        className="hs-dom-tile-bevel"
      />
      {/* Ivory face */}
      <rect
        x="1"
        y="1"
        width={isHoriz ? 96 : 48}
        height={isHoriz ? 46 : 94}
        rx="7"
        className="hs-dom-tile-face"
      />
      {/* Subtle inner highlight rim */}
      <rect
        x="3"
        y="3"
        width={isHoriz ? 92 : 44}
        height={isHoriz ? 42 : 90}
        rx="5"
        fill="none"
        className="hs-dom-tile-rim"
      />
      {/* Center divider */}
      {isHoriz ? (
        <line x1="49" y1="6" x2="49" y2="42" className="hs-dom-tile-divider" />
      ) : (
        <line x1="6" y1="48" x2="44" y2="48" className="hs-dom-tile-divider" />
      )}
      {/* Brass spinner rivet */}
      <circle cx={isHoriz ? 49 : 25} cy={isHoriz ? 24 : 48} r="2.8" className="hs-dom-tile-rivet" />

      {/* Half A pips */}
      <g transform={isHoriz ? 'translate(5, 4) scale(0.4)' : 'translate(5, 4) scale(0.4)'}>
        {pipsA.map(([px, py], i) => (
          <circle key={`a-${i}`} cx={px} cy={py} r="10.5" className="hs-dom-pip" />
        ))}
      </g>
      {/* Half B pips */}
      <g transform={isHoriz ? 'translate(53, 4) scale(0.4)' : 'translate(5, 52) scale(0.4)'}>
        {pipsB.map(([px, py], i) => (
          <circle key={`b-${i}`} cx={px} cy={py} r="10.5" className="hs-dom-pip" />
        ))}
      </g>
    </svg>
  );
}
