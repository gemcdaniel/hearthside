import type { TrailColor, TrailShape, TrailTheme } from '../types';

export function getTileFillVar(color: TrailColor): string {
  return `var(--hs-wt-${color})`;
}

export function getTileRimVar(color: TrailColor): string {
  return `var(--hs-wt-${color}-rim)`;
}

export function getTileInkVar(color: TrailColor): string {
  return `var(--hs-wt-${color}-ink)`;
}

/** Accessible geometric icon rendered inside a centered coordinate box of size r. */
export function TrailShapeGlyph({
  shape,
  color,
  size = 11,
}: {
  readonly shape: TrailShape;
  readonly color: string;
  readonly size?: number;
}) {
  const s = size;
  switch (shape) {
    case 'circle':
      return <circle cx="0" cy="0" r={s * 0.48} fill={color} opacity="0.88" />;
    case 'star':
      return (
        <path
          d={`M0 ${-s * 0.62} L${s * 0.18} ${-s * 0.18} L${s * 0.62} ${-s * 0.14} L${s * 0.28} ${s * 0.16} L${s * 0.39} ${s * 0.6} L0 ${s * 0.34} L${-s * 0.39} ${s * 0.6} L${-s * 0.28} ${s * 0.16} L${-s * 0.62} ${-s * 0.14} L${-s * 0.18} ${-s * 0.18} Z`}
          fill={color}
          opacity="0.9"
        />
      );
    case 'diamond':
      return (
        <polygon
          points={`0,${-s * 0.6} ${s * 0.56},0 0,${s * 0.6} ${-s * 0.56},0`}
          fill={color}
          opacity="0.88"
        />
      );
    case 'triangle':
      return (
        <polygon
          points={`0,${-s * 0.6} ${s * 0.58},${s * 0.46} ${-s * 0.58},${s * 0.46}`}
          fill={color}
          opacity="0.9"
        />
      );
    case 'heart':
      return (
        <path
          d={`M0 ${s * 0.56} C${-s * 0.72} ${s * 0.06} ${-s * 0.68} ${-s * 0.56} 0 ${-s * 0.2} C${s * 0.68} ${-s * 0.56} ${s * 0.72} ${s * 0.06} 0 ${s * 0.56} Z`}
          fill={color}
          opacity="0.92"
        />
      );
    case 'clover':
      return (
        <g fill={color} opacity="0.9">
          <circle cx="0" cy={-s * 0.28} r={s * 0.28} />
          <circle cx={-s * 0.28} cy={s * 0.08} r={s * 0.28} />
          <circle cx={s * 0.28} cy={s * 0.08} r={s * 0.28} />
          <rect x={-s * 0.1} y={s * 0.12} width={s * 0.2} height={s * 0.42} rx={s * 0.08} />
        </g>
      );
  }
}

/** Custom SVG artwork for all 12 themed pawns (4 per board theme). */
export function TrailPawnArtwork({ pawnId }: { readonly pawnId: string }) {
  switch (pawnId) {
    // Candy Kingdom
    case 'gingerbread':
      return (
        <g>
          <circle
            cx="0"
            cy="-10"
            r="7"
            fill="var(--hs-wt-pawn-a)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.6"
          />
          <rect
            x="-6.5"
            y="-3"
            width="13"
            height="14"
            rx="5"
            fill="var(--hs-wt-pawn-a)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.6"
          />
          <circle cx="-2.4" cy="-11" r="1.2" fill="var(--hs-wt-card-bg)" />
          <circle cx="2.4" cy="-11" r="1.2" fill="var(--hs-wt-card-bg)" />
          <path
            d="M-3 -7 Q0 -5 3 -7"
            fill="none"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <circle cx="0" cy="2" r="1.4" fill="var(--hs-wt-red)" />
          <circle cx="0" cy="6.5" r="1.4" fill="var(--hs-wt-green)" />
        </g>
      );
    case 'cupcake':
      return (
        <g>
          <polygon
            points="-8,2 8,2 6,12 -6,12"
            fill="var(--hs-wt-orange)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.4"
          />
          <path
            d="M-9 2 C-10 -6 -3 -12 0 -12 C3 -12 10 -6 9 2 Z"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <circle
            cx="0"
            cy="-13"
            r="3"
            fill="var(--hs-wt-red)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
          />
          <line
            x1="-3"
            y1="3"
            x2="-2"
            y2="11"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1"
            opacity="0.5"
          />
          <line
            x1="3"
            y1="3"
            x2="2"
            y2="11"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1"
            opacity="0.5"
          />
        </g>
      );
    case 'gummy_bear':
      return (
        <g>
          <circle
            cx="-6"
            cy="-13"
            r="3.4"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <circle
            cx="6"
            cy="-13"
            r="3.4"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <ellipse
            cx="0"
            cy="4"
            rx="8"
            ry="8.5"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <circle
            cx="0"
            cy="-7"
            r="6.5"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <ellipse cx="0" cy="5" rx="4" ry="4.5" fill="var(--hs-wt-card-bg)" opacity="0.32" />
          <circle cx="-2.2" cy="-8" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="2.2" cy="-8" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="0" cy="-5.2" r="1.3" fill="var(--hs-wt-card-ink)" />
        </g>
      );
    case 'peppermint':
      return (
        <g>
          <rect
            x="-2"
            y="2"
            width="4"
            height="11"
            rx="2"
            fill="var(--hs-wt-card-bg)"
            stroke="var(--hs-wt-start-rim)"
            strokeWidth="1"
          />
          <circle
            cx="0"
            cy="-4"
            r="10.5"
            fill="var(--hs-wt-card-bg)"
            stroke="var(--hs-wt-pawn-d)"
            strokeWidth="2.4"
          />
          <path d="M0 -4 L0 -14 A10 10 0 0 1 8.6 -9 Z" fill="var(--hs-wt-pawn-d)" />
          <path d="M0 -4 L8.6 1 A10 10 0 0 1 0 6 Z" fill="var(--hs-wt-pawn-d)" />
          <path d="M0 -4 L-8.6 1 A10 10 0 0 1 -8.6 -9 Z" fill="var(--hs-wt-pawn-d)" />
          <circle cx="0" cy="-4" r="2.8" fill="var(--hs-wt-card-bg)" />
        </g>
      );

    // Enchanted Woodland
    case 'fox':
      return (
        <g>
          <polygon
            points="-9,-14 -3,-4 -9,0"
            fill="var(--hs-wt-pawn-a)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <polygon
            points="9,-14 3,-4 9,0"
            fill="var(--hs-wt-pawn-a)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <path
            d="M0 11 L-9 -3 C-9 -10 9 -10 9 -3 Z"
            fill="var(--hs-wt-pawn-a)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <path d="M0 11 L-5.5 2 Q0 5 5.5 2 Z" fill="var(--hs-wt-card-bg)" />
          <circle cx="-3" cy="-2" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="3" cy="-2" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="0" cy="9" r="1.8" fill="var(--hs-wt-card-ink)" />
        </g>
      );
    case 'owl':
      return (
        <g>
          <ellipse
            cx="0"
            cy="0"
            rx="8.8"
            ry="11"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <polygon
            points="-7,-9 -4,-13 -1,-8"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
          />
          <polygon
            points="7,-9 4,-13 1,-8"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
          />
          <circle cx="-3.4" cy="-3" r="3" fill="var(--hs-wt-card-bg)" />
          <circle cx="3.4" cy="-3" r="3" fill="var(--hs-wt-card-bg)" />
          <circle cx="-3.4" cy="-3" r="1.4" fill="var(--hs-wt-card-ink)" />
          <circle cx="3.4" cy="-3" r="1.4" fill="var(--hs-wt-card-ink)" />
          <polygon points="-2,0 2,0 0,3.5" fill="var(--hs-wt-yellow)" />
          <ellipse cx="0" cy="6.5" rx="4.5" ry="3.4" fill="var(--hs-wt-card-bg)" opacity="0.4" />
        </g>
      );
    case 'bear':
      return (
        <g>
          <circle
            cx="-7"
            cy="-9"
            r="3.4"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <circle
            cx="7"
            cy="-9"
            r="3.4"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
          />
          <circle
            cx="0"
            cy="0"
            r="9.5"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.6"
          />
          <ellipse cx="0" cy="3.5" rx="4.8" ry="3.8" fill="var(--hs-wt-card-bg)" opacity="0.88" />
          <circle cx="-3" cy="-2" r="1.3" fill="var(--hs-wt-card-ink)" />
          <circle cx="3" cy="-2" r="1.3" fill="var(--hs-wt-card-ink)" />
          <ellipse cx="0" cy="2.2" rx="1.9" ry="1.3" fill="var(--hs-wt-card-ink)" />
        </g>
      );
    case 'hedgehog':
      return (
        <g>
          <path
            d="M-10 4 C-11 -9 -5 -13 0 -13 C5 -13 11 -9 10 4 Z"
            fill="var(--hs-wt-pawn-d)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <ellipse
            cx="0"
            cy="5.5"
            rx="8.2"
            ry="5.5"
            fill="var(--hs-wt-card-bg)"
            stroke="var(--hs-wt-pawn-d)"
            strokeWidth="1.2"
          />
          <circle cx="-3" cy="4.2" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="3" cy="4.2" r="1.2" fill="var(--hs-wt-card-ink)" />
          <circle cx="0" cy="6.8" r="1.6" fill="var(--hs-wt-card-ink)" />
        </g>
      );

    // Starlight Spaceway
    case 'rocket':
      return (
        <g>
          <polygon
            points="-5,5 -10,12 -3,10"
            fill="var(--hs-wt-orange)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.1"
          />
          <polygon
            points="5,5 10,12 3,10"
            fill="var(--hs-wt-orange)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.1"
          />
          <path
            d="M0 -14 C6 -8 7 1 5 9 L-5 9 C-7 1 -6 -8 0 -14 Z"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-pawn-a)"
            strokeWidth="1.8"
          />
          <path
            d="M0 -14 C3 -10 4 -7 4.2 -5 L-4.2 -5 C-4 -7 -3 -10 0 -14 Z"
            fill="var(--hs-wt-pawn-a)"
          />
          <circle
            cx="0"
            cy="1"
            r="3"
            fill="var(--hs-wt-blue)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
          />
        </g>
      );
    case 'astronaut':
      return (
        <g>
          <rect
            x="-6.5"
            y="2"
            width="13"
            height="10"
            rx="4"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-blue)"
            strokeWidth="1.5"
          />
          <circle
            cx="0"
            cy="-4.5"
            r="8.5"
            fill="var(--hs-wt-pawn-b)"
            stroke="var(--hs-wt-blue)"
            strokeWidth="1.5"
          />
          <rect x="-5.5" y="-8.2" width="11" height="6.8" rx="3.4" fill="var(--hs-wt-blue)" />
          <path
            d="M-3.5 -6.5 Q-1 -7.2 1.5 -6.2"
            fill="none"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
      );
    case 'little_alien':
      return (
        <g>
          <line
            x1="-3.5"
            y1="-9"
            x2="-6"
            y2="-14"
            stroke="var(--hs-wt-pawn-c)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <line
            x1="3.5"
            y1="-9"
            x2="6"
            y2="-14"
            stroke="var(--hs-wt-pawn-c)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="-6" cy="-14.5" r="2" fill="var(--hs-wt-yellow)" />
          <circle cx="6" cy="-14.5" r="2" fill="var(--hs-wt-yellow)" />
          <ellipse
            cx="0"
            cy="0"
            rx="9"
            ry="9.5"
            fill="var(--hs-wt-pawn-c)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <ellipse cx="-3.3" cy="-2" rx="2.4" ry="3" fill="var(--hs-wt-card-ink)" />
          <ellipse cx="3.3" cy="-2" rx="2.4" ry="3" fill="var(--hs-wt-card-ink)" />
          <circle cx="-2.8" cy="-3" r="0.9" fill="var(--hs-wt-card-bg)" />
          <circle cx="3.8" cy="-3" r="0.9" fill="var(--hs-wt-card-bg)" />
          <path
            d="M-3 4 Q0 6.5 3 4"
            fill="none"
            stroke="var(--hs-wt-card-ink)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </g>
      );
    case 'ringed_planet':
    default:
      return (
        <g>
          <ellipse
            cx="0"
            cy="0"
            rx="14"
            ry="4.5"
            transform="rotate(-18)"
            fill="none"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="2.8"
            opacity="0.92"
          />
          <circle
            cx="0"
            cy="0"
            r="8.2"
            fill="var(--hs-wt-pawn-d)"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.5"
          />
          <path
            d="M-7.5 -2 Q0 -5 7.5 -2"
            fill="none"
            stroke="var(--hs-wt-orange)"
            strokeWidth="1.8"
            opacity="0.7"
          />
          <path
            d="M-7 2.5 Q0 0 7 2.5"
            fill="none"
            stroke="var(--hs-wt-card-bg)"
            strokeWidth="1.3"
            opacity="0.5"
          />
          <path
            d="M-13 4.2 A14 4.5 -18 0 0 13 -4.2"
            fill="none"
            stroke="var(--hs-wt-orange)"
            strokeWidth="2.1"
          />
        </g>
      );
  }
}

/** Compact HTML/SVG preview badge for pawn pickers in Pass & Play setup. */
export function TrailPawnBadge({
  pawnId,
  size = 32,
}: {
  readonly pawnId: string;
  readonly size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-16 -17 32 32"
      aria-hidden="true"
      focusable="false"
      className="hs-wt-pawn-badge-svg"
    >
      <TrailPawnArtwork pawnId={pawnId} />
    </svg>
  );
}

/** Celebratory themed Finish landmark drawn directly on the final tile. */
export function FinishLandmarkArtwork({ theme }: { readonly theme: TrailTheme }) {
  if (theme === 'enchanted_woodland') {
    return (
      <g transform="translate(0, -10)">
        <rect
          x="-13"
          y="4"
          width="26"
          height="22"
          rx="3"
          fill="var(--hs-wt-castle-a)"
          stroke="var(--hs-wt-castle-trim)"
          strokeWidth="2"
        />
        <path
          d="M-24 6 Q0 -24 24 6 Z"
          fill="var(--hs-wt-castle-b)"
          stroke="var(--hs-wt-castle-trim)"
          strokeWidth="2"
        />
        <circle cx="-8" cy="-4" r="7" fill="var(--hs-wt-decor-a)" />
        <circle cx="8" cy="-4" r="7" fill="var(--hs-wt-decor-a)" />
        <rect
          x="-5"
          y="12"
          width="10"
          height="14"
          rx="4"
          fill="var(--hs-wt-yellow)"
          stroke="var(--hs-wt-castle-trim)"
          strokeWidth="1.5"
        />
        <circle cx="0" cy="-16" r="4" fill="var(--hs-wt-yellow)" />
      </g>
    );
  }
  if (theme === 'starlight_spaceway') {
    return (
      <g transform="translate(0, -8)">
        <ellipse
          cx="0"
          cy="14"
          rx="26"
          ry="9"
          fill="var(--hs-wt-castle-b)"
          stroke="var(--hs-wt-castle-trim)"
          strokeWidth="2"
        />
        <path
          d="M-16 14 C-16 -14 16 -14 16 14 Z"
          fill="var(--hs-wt-castle-a)"
          stroke="var(--hs-wt-castle-trim)"
          strokeWidth="2"
        />
        <line x1="0" y1="-10" x2="0" y2="-24" stroke="var(--hs-wt-castle-trim)" strokeWidth="2.4" />
        <circle cx="0" cy="-25" r="4.5" fill="var(--hs-wt-yellow)" />
        <circle cx="-8" cy="4" r="3" fill="var(--hs-wt-blue)" />
        <circle cx="0" cy="4" r="3" fill="var(--hs-wt-blue)" />
        <circle cx="8" cy="4" r="3" fill="var(--hs-wt-blue)" />
      </g>
    );
  }
  return (
    <g transform="translate(0, -10)">
      <rect
        x="-24"
        y="-4"
        width="11"
        height="28"
        rx="2"
        fill="var(--hs-wt-castle-b)"
        stroke="var(--hs-wt-castle-trim)"
        strokeWidth="1.8"
      />
      <rect
        x="13"
        y="-4"
        width="11"
        height="28"
        rx="2"
        fill="var(--hs-wt-castle-b)"
        stroke="var(--hs-wt-castle-trim)"
        strokeWidth="1.8"
      />
      <rect
        x="-14"
        y="2"
        width="28"
        height="22"
        rx="2"
        fill="var(--hs-wt-castle-a)"
        stroke="var(--hs-wt-castle-trim)"
        strokeWidth="2"
      />
      <polygon points="-27,-4 -18.5,-19 -10,-4" fill="var(--hs-wt-castle-trim)" />
      <polygon points="10,-4 18.5,-19 27,-4" fill="var(--hs-wt-castle-trim)" />
      <polygon points="-13,2 0,-22 13,2" fill="var(--hs-wt-castle-trim)" />
      <path
        d="M-6 24 L-6 13 A6 6 0 0 1 6 13 L6 24 Z"
        fill="var(--hs-wt-yellow)"
        stroke="var(--hs-wt-castle-trim)"
        strokeWidth="1.6"
      />
      <circle cx="0" cy="-24" r="3.6" fill="var(--hs-wt-yellow)" />
    </g>
  );
}
