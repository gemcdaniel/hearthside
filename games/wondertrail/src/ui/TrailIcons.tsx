import { useId } from 'react';
import type { TrailColor, TrailShape, TrailTheme } from '../types';

export function getTileFillVar(color: TrailColor): string {
  return `var(--hs-tr-${color})`;
}

export function getTileRimVar(color: TrailColor): string {
  return `var(--hs-tr-${color}-rim)`;
}

export function getTileInkVar(color: TrailColor): string {
  return `var(--hs-tr-${color}-ink)`;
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

const PAWN_INK = '#2a1b12';

interface PedestalPalette {
  readonly rimTop: string;
  readonly rimMid: string;
  readonly rimBot: string;
  readonly sideTop: string;
  readonly sideBot: string;
  readonly trim: string;
}

const PEDESTAL_PALETTES: Readonly<Record<string, PedestalPalette>> = {
  // Candy Kingdom
  gingerbread: {
    rimTop: '#e79e60',
    rimMid: '#c66d2e',
    rimBot: '#8b4316',
    sideTop: '#9c4b1a',
    sideBot: '#5b280b',
    trim: '#f9e1a8',
  },
  cupcake: {
    rimTop: '#f8a6c4',
    rimMid: '#e25a8c',
    rimBot: '#a32b59',
    sideTop: '#b03263',
    sideBot: '#6a1939',
    trim: '#fff1d6',
  },
  gummy_bear: {
    rimTop: '#7be3a5',
    rimMid: '#37b36f',
    rimBot: '#1b6e41',
    sideTop: '#217c4b',
    sideBot: '#104428',
    trim: '#e4fbed',
  },
  peppermint: {
    rimTop: '#f78893',
    rimMid: '#db3849',
    rimBot: '#941827',
    sideTop: '#a21e2e',
    sideBot: '#5e0f19',
    trim: '#fff6ee',
  },
  // Enchanted Woodland
  fox: {
    rimTop: '#f6a364',
    rimMid: '#dc6827',
    rimBot: '#94370e',
    sideTop: '#a13d12',
    sideBot: '#5c2108',
    trim: '#fbe6c8',
  },
  owl: {
    rimTop: '#abaec2',
    rimMid: '#6f738a',
    rimBot: '#434659',
    sideTop: '#4c5064',
    sideBot: '#292c3a',
    trim: '#f3e1b6',
  },
  bear: {
    rimTop: '#c48d5d',
    rimMid: '#8c5730',
    rimBot: '#542f16',
    sideTop: '#5e351a',
    sideBot: '#331a0a',
    trim: '#eed7ad',
  },
  hedgehog: {
    rimTop: '#e0bb7a',
    rimMid: '#b5843e',
    rimBot: '#744e1c',
    sideTop: '#805720',
    sideBot: '#492e0d',
    trim: '#fbf0d1',
  },
  // Starlight Spaceway
  rocket: {
    rimTop: '#f78f89',
    rimMid: '#e04843',
    rimBot: '#981e1b',
    sideTop: '#a4231f',
    sideBot: '#5e110f',
    trim: '#ffe9b8',
  },
  astronaut: {
    rimTop: '#84b7f8',
    rimMid: '#3d79d8',
    rimBot: '#1d438a',
    sideTop: '#244d98',
    sideBot: '#112958',
    trim: '#e8f2ff',
  },
  little_alien: {
    rimTop: '#8cf0b4',
    rimMid: '#3cc278',
    rimBot: '#1a7545',
    sideTop: '#20824e',
    sideBot: '#0f4729',
    trim: '#f8eab0',
  },
  ringed_planet: {
    rimTop: '#fae088',
    rimMid: '#e2ab34',
    rimBot: '#9b6710',
    sideTop: '#a87114',
    sideBot: '#613e07',
    trim: '#fff6da',
  },
};

const DEFAULT_PEDESTAL = PEDESTAL_PALETTES.ringed_planet!;

/** Shared bevelled enamel-and-wood tabletop pedestal ring grounding every figurine. */
function PawnPedestal({ uid, pawnId }: { readonly uid: string; readonly pawnId: string }) {
  const pal = PEDESTAL_PALETTES[pawnId] ?? DEFAULT_PEDESTAL;
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-ped-side`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={pal.sideBot} />
          <stop offset="32%" stopColor={pal.sideTop} />
          <stop offset="56%" stopColor={pal.rimMid} />
          <stop offset="100%" stopColor={pal.sideBot} />
        </linearGradient>
        <radialGradient id={`${uid}-ped-top`} cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor={pal.rimTop} />
          <stop offset="58%" stopColor={pal.rimMid} />
          <stop offset="100%" stopColor={pal.rimBot} />
        </radialGradient>
      </defs>
      {/* Subtle grounded contact ellipse beneath pedestal */}
      <ellipse cx="0" cy="13.4" rx="11.2" ry="3.3" fill="rgba(20,12,6,0.28)" />
      {/* Bevelled cylindrical base skirt */}
      <path
        d="M-10.2 9.4 L-10.6 11.4 A10.6 3.5 0 0 0 10.6 11.4 L10.2 9.4 Z"
        fill={`url(#${uid}-ped-side)`}
        stroke={PAWN_INK}
        strokeWidth="0.95"
        strokeLinejoin="round"
      />
      {/* Enamelled top deck face */}
      <ellipse
        cx="0"
        cy="9.4"
        rx="10.2"
        ry="3.4"
        fill={`url(#${uid}-ped-top)`}
        stroke={PAWN_INK}
        strokeWidth="0.9"
      />
      {/* Delicate gold/cream bevel ring */}
      <ellipse
        cx="0"
        cy="9.3"
        rx="8.3"
        ry="2.55"
        fill="none"
        stroke={pal.trim}
        strokeWidth="0.65"
        opacity="0.72"
      />
      {/* Specular rim lip highlight */}
      <path
        d="M-6.4 11.2 A8.8 2.6 0 0 0 2.6 12"
        fill="none"
        stroke="#fffaf0"
        strokeWidth="0.65"
        strokeLinecap="round"
        opacity="0.52"
      />
      {/* Figurine contact shadow on top deck */}
      <ellipse cx="0" cy="9.2" rx="6.6" ry="2" fill="rgba(26,15,8,0.34)" />
    </g>
  );
}

/** Sculpted heirloom tabletop SVG artwork for all 12 themed pawns (4 per board theme). */
export function TrailPawnArtwork({ pawnId }: { readonly pawnId: string }) {
  const rawId = useId();
  const uid = `wt-p-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  switch (pawnId) {
    // ── Candy Kingdom ───────────────────────────────────────────────────────
    case 'gingerbread':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-gb-head`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#e8ab6c" />
              <stop offset="55%" stopColor="#c97a39" />
              <stop offset="100%" stopColor="#89471b" />
            </radialGradient>
            <linearGradient id={`${uid}-gb-body`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#dfa062" />
              <stop offset="52%" stopColor="#bc6c2e" />
              <stop offset="100%" stopColor="#7d3f16" />
            </linearGradient>
            <radialGradient id={`${uid}-gb-gem1`} cx="32%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#ff949a" />
              <stop offset="55%" stopColor="#e03647" />
              <stop offset="100%" stopColor="#8f1422" />
            </radialGradient>
            <radialGradient id={`${uid}-gb-gem2`} cx="32%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#8ff2b3" />
              <stop offset="55%" stopColor="#2ca862" />
              <stop offset="100%" stopColor="#145f35" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Arms + torso + legs sculpted silhouette */}
          <path
            d="M-5.2 -2.6 L-9.6 -0.8 A2.3 2.3 0 0 0 -8.2 3.4 L-5.2 2.4 L-5.2 7.8 A2.3 2.3 0 0 0 -0.8 8.3 L-0.4 6.6 L0.4 6.6 L0.8 8.3 A2.3 2.3 0 0 0 5.2 7.8 L5.2 2.4 L8.2 3.4 A2.3 2.3 0 0 0 9.6 -0.8 L5.2 -2.6 Z"
            fill={`url(#${uid}-gb-body)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
            strokeLinejoin="round"
          />
          {/* White royal-icing wrist & ankle zig-zag trim */}
          <path
            d="M-8.1 -0.6 L-7.4 0.9 L-6.7 2.2 M8.1 -0.6 L7.4 0.9 L6.7 2.2 M-4.5 6.8 L-2.8 7.5 L-1.4 6.8 M1.4 6.8 L2.8 7.5 L4.5 6.8"
            fill="none"
            stroke="#fffaf2"
            strokeWidth="1.15"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Icing bowtie collar */}
          <path
            d="M-3.1 -2.3 L0 -1.2 L3.1 -2.3 L3.1 -0.4 L0 -1.2 L-3.1 -0.4 Z"
            fill="#e24250"
            stroke={PAWN_INK}
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="-1.3" r="0.9" fill="#ff9ca3" stroke={PAWN_INK} strokeWidth="0.5" />
          {/* Gumdrop buttons */}
          <circle
            cx="0"
            cy="1.5"
            r="1.55"
            fill={`url(#${uid}-gb-gem1)`}
            stroke={PAWN_INK}
            strokeWidth="0.55"
          />
          <circle cx="-0.45" cy="1" r="0.45" fill="#ffffff" opacity="0.88" />
          <circle
            cx="0"
            cy="5.1"
            r="1.55"
            fill={`url(#${uid}-gb-gem2)`}
            stroke={PAWN_INK}
            strokeWidth="0.55"
          />
          <circle cx="-0.45" cy="4.6" r="0.45" fill="#ffffff" opacity="0.88" />
          {/* Head */}
          <circle
            cx="0"
            cy="-8.4"
            r="6.8"
            fill={`url(#${uid}-gb-head)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Swirl icing hair wave */}
          <path
            d="M-4.6 -12.6 Q-2.3 -14.8 0 -13.1 Q2.4 -14.8 4.6 -12.4"
            fill="none"
            stroke="#fffaf2"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          {/* Crown cookie sheen */}
          <path
            d="M-3.4 -10.8 A4.2 3.2 0 0 1 1.8 -12.2"
            fill="none"
            stroke="#fbe0be"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.55"
          />
          {/* Rosy cheeks */}
          <ellipse cx="-3.6" cy="-7.2" rx="1.25" ry="0.75" fill="#eb7c70" opacity="0.6" />
          <ellipse cx="3.6" cy="-7.2" rx="1.25" ry="0.75" fill="#eb7c70" opacity="0.6" />
          {/* Glossy eyes & catchlights */}
          <circle cx="-2.4" cy="-8.9" r="1.15" fill={PAWN_INK} />
          <circle cx="2.4" cy="-8.9" r="1.15" fill={PAWN_INK} />
          <circle cx="-2.75" cy="-9.25" r="0.42" fill="#ffffff" />
          <circle cx="2.05" cy="-9.25" r="0.42" fill="#ffffff" />
          {/* Piped icing smile */}
          <path
            d="M-2.6 -5.9 Q0 -4.1 2.6 -5.9"
            fill="none"
            stroke="#fffaf2"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </g>
      );

    case 'cupcake':
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-cc-wrap`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ad6522" />
              <stop offset="32%" stopColor="#f0bd74" />
              <stop offset="68%" stopColor="#d99645" />
              <stop offset="100%" stopColor="#8d4d15" />
            </linearGradient>
            <radialGradient id={`${uid}-cc-frost`} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#fff0f6" />
              <stop offset="46%" stopColor="#f78cb4" />
              <stop offset="100%" stopColor="#c44276" />
            </radialGradient>
            <radialGradient id={`${uid}-cc-cherry`} cx="32%" cy="28%" r="68%">
              <stop offset="0%" stopColor="#ff94a0" />
              <stop offset="45%" stopColor="#dd2239" />
              <stop offset="100%" stopColor="#7c0a1b" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Fluted cupcake paper liner */}
          <polygon
            points="-7.6,0.5 7.6,0.5 5.4,9.6 -5.4,9.6"
            fill={`url(#${uid}-cc-wrap)`}
            stroke={PAWN_INK}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M-4.6 1 L-3.2 9.4 M-1.5 1 L-1 9.4 M1.5 1 L1 9.4 M4.6 1 L3.2 9.4"
            fill="none"
            stroke="#753d10"
            strokeWidth="0.7"
            opacity="0.55"
          />
          <path
            d="M-3.1 1.4 L-2.1 8.8 M0 1.4 L0 8.8 M3.1 1.4 L2.1 8.8"
            fill="none"
            stroke="#ffe8bd"
            strokeWidth="0.55"
            opacity="0.52"
          />
          {/* Lower scalloped buttercream tier */}
          <path
            d="M-8.8 0.4 C-9.6 -3.8 -5.2 -6.2 0 -6.2 C5.2 -6.2 9.6 -3.8 8.8 0.4 Q6.6 2.1 4.4 0.5 Q2.2 2.2 0 0.6 Q-2.2 2.2 -4.4 0.5 Q-6.6 2.1 -8.8 0.4 Z"
            fill={`url(#${uid}-cc-frost)`}
            stroke={PAWN_INK}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Upper piped swirl peak */}
          <path
            d="M-6.4 -4.5 C-6.9 -8.6 -2.6 -11.4 0.4 -11.6 C3.4 -11.8 6.9 -8.6 6.4 -4.5 C3.8 -3.1 -3.8 -3.1 -6.4 -4.5 Z"
            fill={`url(#${uid}-cc-frost)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Frosting swirl highlight crest */}
          <path
            d="M-4.8 -5.8 Q-1.5 -8.2 3.2 -6.7"
            fill="none"
            stroke="#fff7fa"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.76"
          />
          <path
            d="M-6.2 -1.2 Q-1.2 -3.4 4.4 -1.6"
            fill="none"
            stroke="#fff7fa"
            strokeWidth="1.15"
            strokeLinecap="round"
            opacity="0.62"
          />
          {/* Painted sprinkles */}
          <rect
            x="-4.8"
            y="-2.8"
            width="2.1"
            height="0.8"
            rx="0.4"
            transform="rotate(-24 -3.8 -2.4)"
            fill="#f7c93e"
          />
          <rect
            x="2.3"
            y="-3.1"
            width="2.1"
            height="0.8"
            rx="0.4"
            transform="rotate(28 3.3 -2.7)"
            fill="#47c4df"
          />
          <rect
            x="-0.8"
            y="-1.5"
            width="2.1"
            height="0.8"
            rx="0.4"
            transform="rotate(-14 0.2 -1.1)"
            fill="#66d98a"
          />
          <rect
            x="-3.6"
            y="-7.9"
            width="1.9"
            height="0.75"
            rx="0.35"
            transform="rotate(20 -2.6 -7.5)"
            fill="#ffffff"
          />
          <rect
            x="1.9"
            y="-8.1"
            width="1.9"
            height="0.75"
            rx="0.35"
            transform="rotate(-32 2.8 -7.7)"
            fill="#f7c93e"
          />
          {/* Cherry stem */}
          <path
            d="M0.4 -14.2 Q1.8 -17.2 4.8 -16.2"
            fill="none"
            stroke="#5a2e16"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          {/* Glossy maraschino cherry */}
          <circle
            cx="0"
            cy="-12.6"
            r="3.2"
            fill={`url(#${uid}-cc-cherry)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          <path
            d="M-1.8 -13.6 A1.8 1.5 0 0 1 0.4 -14.7"
            fill="none"
            stroke="#ffffff"
            strokeWidth="0.95"
            strokeLinecap="round"
            opacity="0.9"
          />
          <circle cx="-1.3" cy="-12.2" r="0.45" fill="#ffffff" opacity="0.7" />
        </g>
      );

    case 'gummy_bear':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-gbear-jelly`} cx="40%" cy="38%" r="68%">
              <stop offset="0%" stopColor="#9cf7bf" />
              <stop offset="46%" stopColor="#38c477" />
              <stop offset="86%" stopColor="#1c7a48" />
              <stop offset="100%" stopColor="#125632" />
            </radialGradient>
            <radialGradient id={`${uid}-gbear-belly`} cx="44%" cy="42%" r="62%">
              <stop offset="0%" stopColor="#e5fff0" stopOpacity="0.88" />
              <stop offset="65%" stopColor="#6be39c" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#2ca864" stopOpacity="0" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Rounded translucent ears */}
          <circle
            cx="-5.4"
            cy="-11.9"
            r="3"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
          />
          <circle
            cx="5.4"
            cy="-11.9"
            r="3"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
          />
          <circle cx="-5.5" cy="-11.9" r="1.4" fill="#c0fcd7" opacity="0.55" />
          <circle cx="5.5" cy="-11.9" r="1.4" fill="#c0fcd7" opacity="0.55" />
          {/* Seated paws flanking base */}
          <ellipse
            cx="-5.4"
            cy="7.8"
            rx="3"
            ry="2.2"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          <ellipse
            cx="5.4"
            cy="7.8"
            rx="3"
            ry="2.2"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          {/* Plump jelly torso */}
          <ellipse
            cx="0"
            cy="2.7"
            rx="7"
            ry="6.6"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Backlit subsurface jelly belly glow */}
          <ellipse cx="0" cy="3.1" rx="4.4" ry="4.3" fill={`url(#${uid}-gbear-belly)`} />
          {/* Little tucked arms */}
          <ellipse
            cx="-6.1"
            cy="1.4"
            rx="2.3"
            ry="1.7"
            transform="rotate(-24 -6.1 1.4)"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          <ellipse
            cx="6.1"
            cy="1.4"
            rx="2.3"
            ry="1.7"
            transform="rotate(24 6.1 1.4)"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          {/* Sculpted head */}
          <ellipse
            cx="0"
            cy="-6.7"
            rx="6.6"
            ry="6"
            fill={`url(#${uid}-gbear-jelly)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Translucent snout muzzle */}
          <ellipse cx="0" cy="-4.6" rx="2.9" ry="2.2" fill="#bdfbd3" opacity="0.62" />
          {/* Glossy gummy eyes & nose */}
          <circle cx="-2.3" cy="-7.6" r="1.05" fill="#133121" />
          <circle cx="2.3" cy="-7.6" r="1.05" fill="#133121" />
          <circle cx="-2.65" cy="-7.95" r="0.38" fill="#ffffff" />
          <circle cx="1.95" cy="-7.95" r="0.38" fill="#ffffff" />
          <ellipse cx="0" cy="-5.1" rx="1.25" ry="0.9" fill="#133121" />
          <circle cx="-0.4" cy="-5.35" r="0.3" fill="#ffffff" opacity="0.85" />
          {/* Crisp candy jelly specular glints */}
          <path
            d="M-3.9 -9.7 A4.6 3.5 0 0 1 1 -11.3"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.72"
          />
          <path
            d="M-4.3 0.2 A4.5 4.8 0 0 0 -3.4 5.2"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1"
            strokeLinecap="round"
            opacity="0.58"
          />
          <circle cx="-6.3" cy="-12.8" r="0.65" fill="#ffffff" opacity="0.78" />
        </g>
      );

    case 'peppermint':
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-pm-stick`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#d3c4b0" />
              <stop offset="40%" stopColor="#fffdf7" />
              <stop offset="100%" stopColor="#bca891" />
            </linearGradient>
            <radialGradient id={`${uid}-pm-disc`} cx="36%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#fff1e8" />
              <stop offset="100%" stopColor="#e8cfc4" />
            </radialGradient>
            <radialGradient id={`${uid}-pm-red`} cx="36%" cy="30%" r="74%">
              <stop offset="0%" stopColor="#ff7a88" />
              <stop offset="52%" stopColor="#dd283b" />
              <stop offset="100%" stopColor="#8d1221" />
            </radialGradient>
            <clipPath id={`${uid}-pm-clip`}>
              <circle cx="0" cy="-4.6" r="9.8" />
            </clipPath>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Candy lollipop stick */}
          <rect
            x="-1.9"
            y="2.6"
            width="3.8"
            height="7"
            rx="1.2"
            fill={`url(#${uid}-pm-stick)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          {/* Base white candy disc */}
          <circle cx="0" cy="-4.6" r="10.2" fill={`url(#${uid}-pm-disc)`} />
          {/* Curved spiral red peppermint ribbons clipped to disc */}
          <g clipPath={`url(#${uid}-pm-clip)`}>
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <path
                key={deg}
                d="M0 -4.6 C2.6 -7.6 5.2 -10.4 4.2 -15.6 L8.6 -13.6 C9.2 -8.2 4.8 -5.4 0 -4.6 Z"
                transform={`rotate(${deg} 0 -4.6)`}
                fill={`url(#${uid}-pm-red)`}
              />
            ))}
          </g>
          {/* Outer enamelled rim */}
          <circle
            cx="0"
            cy="-4.6"
            r="10.1"
            fill="none"
            stroke="#c62235"
            strokeWidth="1.5"
            opacity="0.92"
          />
          <circle cx="0" cy="-4.6" r="10.6" fill="none" stroke={PAWN_INK} strokeWidth="0.95" />
          {/* Center cream candy core */}
          <circle
            cx="0"
            cy="-4.6"
            r="2.4"
            fill="#fffbf5"
            stroke="#d83a4c"
            strokeWidth="0.7"
            opacity="0.95"
          />
          {/* Glossy cellophane sheen arcs */}
          <path
            d="M-6.4 -9.7 A8.2 8.2 0 0 1 2.2 -12.3"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.55"
            strokeLinecap="round"
            opacity="0.78"
          />
          <path
            d="M-7.9 -4.8 A7.9 7.9 0 0 0 -5.4 0.8"
            fill="none"
            stroke="#ffffff"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.45"
          />
          <circle cx="-4.6" cy="-10.8" r="0.9" fill="#ffffff" opacity="0.88" />
        </g>
      );

    // ── Enchanted Woodland ──────────────────────────────────────────────────
    case 'fox':
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-fx-fur`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f79647" />
              <stop offset="52%" stopColor="#d95f20" />
              <stop offset="100%" stopColor="#94330c" />
            </linearGradient>
            <radialGradient id={`${uid}-fx-head`} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#fba458" />
              <stop offset="58%" stopColor="#dc6422" />
              <stop offset="100%" stopColor="#8f320d" />
            </radialGradient>
            <linearGradient id={`${uid}-fx-cream`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fffaf0" />
              <stop offset="100%" stopColor="#e8d6b8" />
            </linearGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Curled bushy tail wrapping behind & around right side */}
          <path
            d="M2.5 8.5 C9.4 9 11.4 3.4 9.5 -0.8 C8.5 1.9 5.5 3.4 3.2 4.1 Z"
            fill={`url(#${uid}-fx-fur)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* White fluffy tail tip */}
          <path
            d="M9.5 -0.8 C10.4 0.7 10.6 2.8 9.2 4.1 Q7.4 2.4 7.7 1.3 Z"
            fill={`url(#${uid}-fx-cream)`}
            stroke={PAWN_INK}
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          {/* Seated fox body */}
          <path
            d="M-5.4 9.3 C-6 2.5 -4.4 -1.4 0 -1.4 C4.4 -1.4 6 2.5 5.4 9.3 Z"
            fill={`url(#${uid}-fx-fur)`}
            stroke={PAWN_INK}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Cream chest ruff */}
          <path
            d="M-3.2 -0.4 Q0 0.8 3.2 -0.4 Q2.6 5.2 0 7.2 Q-2.6 5.2 -3.2 -0.4 Z"
            fill={`url(#${uid}-fx-cream)`}
          />
          {/* Cute dark front paws */}
          <ellipse cx="-2.4" cy="9" rx="1.6" ry="1" fill="#3a2318" />
          <ellipse cx="2.4" cy="9" rx="1.6" ry="1" fill="#3a2318" />
          {/* Tufted tall ears */}
          <polygon
            points="-7.4,-14.9 -1.9,-9.2 -7.9,-5.8"
            fill={`url(#${uid}-fx-fur)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          <polygon
            points="7.4,-14.9 1.9,-9.2 7.9,-5.8"
            fill={`url(#${uid}-fx-fur)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Dark espresso ear tips + cream inner fur */}
          <polygon points="-7.4,-14.9 -4.5,-11.9 -7.2,-10.8" fill="#331e14" />
          <polygon points="7.4,-14.9 4.5,-11.9 7.2,-10.8" fill="#331e14" />
          <polygon points="-6.4,-11.3 -3.4,-9.2 -6.2,-7.6" fill="#fff2dc" opacity="0.88" />
          <polygon points="6.4,-11.3 3.4,-9.2 6.2,-7.6" fill="#fff2dc" opacity="0.88" />
          {/* Tapered sculpted fox head */}
          <path
            d="M0 1.4 C-5.8 -0.6 -8.8 -3.6 -7.8 -6.6 C-6.6 -10.8 6.6 -10.8 7.8 -6.6 C8.8 -3.6 5.8 -0.6 0 1.4 Z"
            fill={`url(#${uid}-fx-head)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
            strokeLinejoin="round"
          />
          {/* Cheek & muzzle cream fur */}
          <path
            d="M0 1.3 C-4.4 -0.3 -7.4 -2.3 -7.5 -4.6 Q-3.4 -3.1 0 -5.6 Q3.4 -3.1 7.5 -4.6 C7.4 -2.3 4.4 -0.3 0 1.3 Z"
            fill={`url(#${uid}-fx-cream)`}
          />
          {/* Forehead wood-varnish sheen */}
          <path
            d="M-3.5 -8.5 Q0 -9.9 3 -8.7"
            fill="none"
            stroke="#ffd8ad"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.62"
          />
          {/* Expressive ink eyes + catchlights */}
          <circle cx="-3.1" cy="-5.5" r="1.15" fill={PAWN_INK} />
          <circle cx="3.1" cy="-5.5" r="1.15" fill={PAWN_INK} />
          <circle cx="-3.45" cy="-5.85" r="0.4" fill="#ffffff" />
          <circle cx="2.75" cy="-5.85" r="0.4" fill="#ffffff" />
          {/* Glossy nose */}
          <ellipse cx="0" cy="-0.3" rx="1.65" ry="1.15" fill={PAWN_INK} />
          <circle cx="-0.45" cy="-0.65" r="0.38" fill="#ffffff" opacity="0.82" />
        </g>
      );

    case 'owl':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-ow-body`} cx="35%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#a79887" />
              <stop offset="56%" stopColor="#6c594b" />
              <stop offset="100%" stopColor="#3e3128" />
            </radialGradient>
            <linearGradient id={`${uid}-ow-wing`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#816c5d" />
              <stop offset="100%" stopColor="#3e3026" />
            </linearGradient>
            <radialGradient id={`${uid}-ow-disc`} cx="50%" cy="38%" r="64%">
              <stop offset="0%" stopColor="#fffdf6" />
              <stop offset="72%" stopColor="#f3e6ce" />
              <stop offset="100%" stopColor="#d7c09c" />
            </radialGradient>
            <radialGradient id={`${uid}-ow-eye`} cx="38%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#ffd769" />
              <stop offset="72%" stopColor="#d88d18" />
              <stop offset="100%" stopColor="#7a4805" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Cute perched talon nubs */}
          <path
            d="M-3.4 9 L-2.6 8.1 L-1.8 9 M1.8 9 L2.6 8.1 L3.4 9"
            fill="none"
            stroke="#d9942a"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Ear tufts */}
          <polygon
            points="-7.2,-9.8 -5,-14.3 -1.6,-10.2"
            fill={`url(#${uid}-ow-body)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <polygon
            points="7.2,-9.8 5,-14.3 1.6,-10.2"
            fill={`url(#${uid}-ow-body)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          {/* Plump owl body */}
          <ellipse
            cx="0"
            cy="-0.7"
            rx="8.3"
            ry="9.9"
            fill={`url(#${uid}-ow-body)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Folded side wings */}
          <path
            d="M-8.1 -2.2 C-9.6 1.8 -8.2 6.4 -5.3 7.4 C-5.1 4.2 -5.4 0.5 -8.1 -2.2 Z"
            fill={`url(#${uid}-ow-wing)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
            strokeLinejoin="round"
          />
          <path
            d="M8.1 -2.2 C9.6 1.8 8.2 6.4 5.3 7.4 C5.1 4.2 5.4 0.5 8.1 -2.2 Z"
            fill={`url(#${uid}-ow-wing)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
            strokeLinejoin="round"
          />
          {/* Soft cream breast patch with layered scallop feathers */}
          <ellipse cx="0" cy="4" rx="5.1" ry="4.6" fill="#f3e6d0" opacity="0.9" />
          <path
            d="M-3.5 2 Q-2 3.2 -0.5 2 M0.5 2 Q2 3.2 3.5 2 M-2.4 4.3 Q-0.8 5.5 0.8 4.3 M0.2 4.3 Q1.8 5.5 3.1 4.4 M-1.8 6.4 Q0 7.4 1.8 6.4"
            fill="none"
            stroke="#8a6c52"
            strokeWidth="0.8"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Signature heart-shaped barn owl facial disc */}
          <path
            d="M0 -8.2 C-3.2 -11.4 -7.6 -8.4 -6.4 -3.8 C-5.6 -1 -2.5 0.8 0 2.1 C2.5 0.8 5.6 -1 6.4 -3.8 C7.6 -8.4 3.2 -11.4 0 -8.2 Z"
            fill={`url(#${uid}-ow-disc)`}
            stroke="#b58d63"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Amber eyes with glossy pupils & catchlights */}
          <circle
            cx="-2.9"
            cy="-4.8"
            r="2.15"
            fill={`url(#${uid}-ow-eye)`}
            stroke={PAWN_INK}
            strokeWidth="0.65"
          />
          <circle
            cx="2.9"
            cy="-4.8"
            r="2.15"
            fill={`url(#${uid}-ow-eye)`}
            stroke={PAWN_INK}
            strokeWidth="0.65"
          />
          <circle cx="-2.9" cy="-4.8" r="1.2" fill={PAWN_INK} />
          <circle cx="2.9" cy="-4.8" r="1.2" fill={PAWN_INK} />
          <circle cx="-3.4" cy="-5.3" r="0.48" fill="#ffffff" />
          <circle cx="2.4" cy="-5.3" r="0.48" fill="#ffffff" />
          {/* Golden sculpted beak */}
          <polygon
            points="-1.3,-2.5 1.3,-2.5 0,0.4"
            fill="#f2b236"
            stroke={PAWN_INK}
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
        </g>
      );

    case 'bear':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-br-wood`} cx="34%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#bc8455" />
              <stop offset="56%" stopColor="#82512c" />
              <stop offset="100%" stopColor="#4c2b14" />
            </radialGradient>
            <linearGradient id={`${uid}-br-belly`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e8c89b" />
              <stop offset="100%" stopColor="#bf915c" />
            </linearGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Rounded wooden ears */}
          <circle
            cx="-5.9"
            cy="-11.1"
            r="3"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
          />
          <circle
            cx="5.9"
            cy="-11.1"
            r="3"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
          />
          <circle cx="-5.8" cy="-11" r="1.45" fill="#d9ab7c" />
          <circle cx="5.8" cy="-11" r="1.45" fill="#d9ab7c" />
          {/* Seated stout bear body */}
          <ellipse
            cx="0"
            cy="2.7"
            rx="7.3"
            ry="6.6"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Cozy carved belly patch */}
          <ellipse
            cx="0"
            cy="3.5"
            rx="4.2"
            ry="3.7"
            fill={`url(#${uid}-br-belly)`}
            opacity="0.78"
          />
          {/* Subtle wood-grain carving wisps */}
          <path
            d="M-5.6 0.4 Q-4.5 3.1 -5.2 5.4 M5.6 0.4 Q4.5 3.1 5.2 5.4"
            fill="none"
            stroke="#42220e"
            strokeWidth="0.55"
            strokeLinecap="round"
            opacity="0.45"
          />
          {/* Rounded stubby paws */}
          <ellipse
            cx="-4.8"
            cy="8.3"
            rx="2.3"
            ry="1.4"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          <ellipse
            cx="4.8"
            cy="8.3"
            rx="2.3"
            ry="1.4"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          {/* Sculpted bear head */}
          <circle
            cx="0"
            cy="-5.6"
            r="7.1"
            fill={`url(#${uid}-br-wood)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Warm forehead satin wood sheen */}
          <path
            d="M-3.7 -9.6 A4.8 3.6 0 0 1 2.2 -10.8"
            fill="none"
            stroke="#e8ba8b"
            strokeWidth="0.95"
            strokeLinecap="round"
            opacity="0.55"
          />
          {/* Warm honey snout muzzle */}
          <ellipse
            cx="0"
            cy="-3.3"
            rx="3.7"
            ry="2.8"
            fill={`url(#${uid}-br-belly)`}
            stroke={PAWN_INK}
            strokeWidth="0.6"
          />
          {/* Glossy dark bead eyes & catchlights */}
          <circle cx="-2.7" cy="-6.8" r="1.15" fill={PAWN_INK} />
          <circle cx="2.7" cy="-6.8" r="1.15" fill={PAWN_INK} />
          <circle cx="-3.05" cy="-7.15" r="0.4" fill="#ffffff" />
          <circle cx="2.35" cy="-7.15" r="0.4" fill="#ffffff" />
          {/* Nose & gentle stitched smile */}
          <ellipse cx="0" cy="-4.1" rx="1.6" ry="1.1" fill={PAWN_INK} />
          <circle cx="-0.45" cy="-4.4" r="0.35" fill="#ffffff" opacity="0.72" />
          <path
            d="M0 -3 L0 -2.1 M-1.5 -1.8 Q0 -1 1.5 -1.8"
            fill="none"
            stroke={PAWN_INK}
            strokeWidth="0.75"
            strokeLinecap="round"
          />
        </g>
      );

    case 'hedgehog':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-hh-quill`} cx="50%" cy="38%" r="68%">
              <stop offset="0%" stopColor="#9c724c" />
              <stop offset="56%" stopColor="#634025" />
              <stop offset="100%" stopColor="#351f10" />
            </radialGradient>
            <radialGradient id={`${uid}-hh-face`} cx="45%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#fff3dc" />
              <stop offset="68%" stopColor="#e5c89e" />
              <stop offset="100%" stopColor="#be9869" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Outer fanned tier of sculpted quills */}
          <path
            d="M-10.2 5.2 L-11.2 1.2 L-9.3 0.2 L-10.5 -4.2 L-8 -4.4 L-8.3 -8.9 L-5.2 -7.9 L-4.4 -12.3 L-1.6 -10.2 L0 -13.6 L1.6 -10.2 L4.4 -12.3 L5.2 -7.9 L8.3 -8.9 L8 -4.4 L10.5 -4.2 L9.3 0.2 L11.2 1.2 L10.2 5.2 Z"
            fill={`url(#${uid}-hh-quill)`}
            stroke={PAWN_INK}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Inner toasted quill highlight spikes */}
          <path
            d="M-7.1 -4.9 L-4.8 -9.3 M-3.6 -6.5 L-1.7 -10.3 M0 -6.7 L0 -11.3 M3.6 -6.5 L1.7 -10.3 M7.1 -4.9 L4.8 -9.3"
            fill="none"
            stroke="#c9a074"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Tiny tucked rounded ears */}
          <circle cx="-6.4" cy="-1.8" r="1.9" fill="#d9b789" stroke={PAWN_INK} strokeWidth="0.85" />
          <circle cx="6.4" cy="-1.8" r="1.9" fill="#d9b789" stroke={PAWN_INK} strokeWidth="0.85" />
          {/* Soft plump cream face & body */}
          <path
            d="M-7.8 4.4 C-8.2 -2.6 -3.8 -5 0 -5 C3.8 -5 8.2 -2.6 7.8 4.4 C7.5 8.2 4.4 9.5 0 9.5 C-4.4 9.5 -7.5 8.2 -7.8 4.4 Z"
            fill={`url(#${uid}-hh-face)`}
            stroke={PAWN_INK}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* Tiny paws resting near pedestal rim */}
          <ellipse
            cx="-3.6"
            cy="9"
            rx="1.7"
            ry="1"
            fill="#cfa679"
            stroke={PAWN_INK}
            strokeWidth="0.75"
          />
          <ellipse
            cx="3.6"
            cy="9"
            rx="1.7"
            ry="1"
            fill="#cfa679"
            stroke={PAWN_INK}
            strokeWidth="0.75"
          />
          {/* Gentle rosy cheeks */}
          <ellipse cx="-4.3" cy="2.6" rx="1.2" ry="0.75" fill="#e88a78" opacity="0.52" />
          <ellipse cx="4.3" cy="2.6" rx="1.2" ry="0.75" fill="#e88a78" opacity="0.52" />
          {/* Bright curious bead eyes */}
          <circle cx="-2.9" cy="0.8" r="1.15" fill={PAWN_INK} />
          <circle cx="2.9" cy="0.8" r="1.15" fill={PAWN_INK} />
          <circle cx="-3.25" cy="0.45" r="0.4" fill="#ffffff" />
          <circle cx="2.55" cy="0.45" r="0.4" fill="#ffffff" />
          {/* Rounded glossy nose + tiny smile */}
          <ellipse cx="0" cy="3.1" rx="1.65" ry="1.2" fill={PAWN_INK} />
          <circle cx="-0.45" cy="2.75" r="0.4" fill="#ffffff" opacity="0.82" />
          <path
            d="M-1.5 5.2 Q0 6.1 1.5 5.2"
            fill="none"
            stroke={PAWN_INK}
            strokeWidth="0.7"
            strokeLinecap="round"
          />
        </g>
      );

    // ── Starlight Spaceway ──────────────────────────────────────────────────
    case 'rocket':
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-rk-hull`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#9aa7bd" />
              <stop offset="30%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#d9e2f0" />
              <stop offset="100%" stopColor="#7c8aa3" />
            </linearGradient>
            <linearGradient id={`${uid}-rk-red`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#a0201e" />
              <stop offset="36%" stopColor="#ff736a" />
              <stop offset="72%" stopColor="#dc3834" />
              <stop offset="100%" stopColor="#7c1413" />
            </linearGradient>
            <radialGradient id={`${uid}-rk-win`} cx="35%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#a8f0ff" />
              <stop offset="55%" stopColor="#268ad6" />
              <stop offset="100%" stopColor="#123a75" />
            </radialGradient>
            <linearGradient id={`${uid}-rk-flame`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff099" />
              <stop offset="55%" stopColor="#ff9b2e" />
              <stop offset="100%" stopColor="#d9481f" />
            </linearGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Warm glowing thruster bell cone */}
          <path
            d="M-2.6 6.2 L-3.6 8.8 L0 9.6 L3.6 8.8 L2.6 6.2 Z"
            fill={`url(#${uid}-rk-flame)`}
            stroke={PAWN_INK}
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          {/* Swept crimson stabilizing fins */}
          <path
            d="M-4.8 0.5 C-8.4 2.4 -9.8 6.4 -9 8.6 L-4 6 Z"
            fill={`url(#${uid}-rk-red)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          <path
            d="M4.8 0.5 C8.4 2.4 9.8 6.4 9 8.6 L4 6 Z"
            fill={`url(#${uid}-rk-red)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          {/* Brushed metallic tapered rocket hull */}
          <path
            d="M0 -15.6 C5.8 -10 6.8 -1.8 4.8 6.4 L-4.8 6.4 C-6.8 -1.8 -5.8 -10 0 -15.6 Z"
            fill={`url(#${uid}-rk-hull)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
            strokeLinejoin="round"
          />
          {/* Painted crimson nosecone */}
          <path
            d="M0 -15.6 C3 -12.6 4.4 -9.8 4.8 -7.8 L-4.8 -7.8 C-4.4 -9.8 -3 -12.6 0 -15.6 Z"
            fill={`url(#${uid}-rk-red)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
            strokeLinejoin="round"
          />
          {/* Nosecone specular streak */}
          <path
            d="M-1.2 -13.2 Q-2.2 -11 -2.4 -9"
            fill="none"
            stroke="#ffd4cf"
            strokeWidth="0.85"
            strokeLinecap="round"
            opacity="0.78"
          />
          {/* Tiny center dorsal fin tab */}
          <rect
            x="-0.8"
            y="2.8"
            width="1.6"
            height="4.4"
            rx="0.7"
            fill={`url(#${uid}-rk-red)`}
            stroke={PAWN_INK}
            strokeWidth="0.65"
          />
          {/* Recessed brass-bezel porthole */}
          <circle cx="0" cy="-2.2" r="3.2" fill="#e3b142" stroke={PAWN_INK} strokeWidth="0.8" />
          <circle
            cx="0"
            cy="-2.2"
            r="2.35"
            fill={`url(#${uid}-rk-win)`}
            stroke="#593c0a"
            strokeWidth="0.5"
          />
          <path
            d="M-1.3 -3.2 A1.6 1.6 0 0 1 0.8 -3.5"
            fill="none"
            stroke="#ffffff"
            strokeWidth="0.8"
            strokeLinecap="round"
            opacity="0.88"
          />
          {/* Subtle hull rivets */}
          <circle cx="-3.8" cy="-6.3" r="0.4" fill="#63718a" />
          <circle cx="3.8" cy="-6.3" r="0.4" fill="#63718a" />
          <circle cx="-3.4" cy="4.9" r="0.4" fill="#63718a" />
          <circle cx="3.4" cy="4.9" r="0.4" fill="#63718a" />
        </g>
      );

    case 'astronaut':
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-as-suit`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#a7b6cf" />
              <stop offset="32%" stopColor="#ffffff" />
              <stop offset="72%" stopColor="#e4ecf8" />
              <stop offset="100%" stopColor="#8596b3" />
            </linearGradient>
            <radialGradient id={`${uid}-as-helm`} cx="36%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="56%" stopColor="#e8f0fc" />
              <stop offset="100%" stopColor="#92a4c2" />
            </radialGradient>
            <linearGradient id={`${uid}-as-visor`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#4c8ff0" />
              <stop offset="46%" stopColor="#1b3a7a" />
              <stop offset="100%" stopColor="#0d1b3d" />
            </linearGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Rounded chunky space boots */}
          <ellipse
            cx="-3.1"
            cy="8.6"
            rx="2.3"
            ry="1.35"
            fill="#3662ad"
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          <ellipse
            cx="3.1"
            cy="8.6"
            rx="2.3"
            ry="1.35"
            fill="#3662ad"
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          {/* Outstretched cozy spacesuit arms */}
          <ellipse
            cx="-6.9"
            cy="3.7"
            rx="2"
            ry="2.9"
            transform="rotate(24 -6.9 3.7)"
            fill={`url(#${uid}-as-suit)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          <ellipse
            cx="6.9"
            cy="3.7"
            rx="2"
            ry="2.9"
            transform="rotate(-24 6.9 3.7)"
            fill={`url(#${uid}-as-suit)`}
            stroke={PAWN_INK}
            strokeWidth="0.9"
          />
          {/* Spacesuit torso */}
          <rect
            x="-5.8"
            y="-0.2"
            width="11.6"
            height="8.6"
            rx="3.8"
            fill={`url(#${uid}-as-suit)`}
            stroke={PAWN_INK}
            strokeWidth="1"
          />
          {/* Mission chest control badge */}
          <rect
            x="-2.9"
            y="1.8"
            width="5.8"
            height="3.5"
            rx="1"
            fill="#eef3fc"
            stroke="#3662ad"
            strokeWidth="0.7"
          />
          <circle cx="-1.3" cy="3.5" r="0.75" fill="#e54842" />
          <circle cx="0.6" cy="3.5" r="0.65" fill="#f2be42" />
          <rect x="1.8" y="2.8" width="0.6" height="1.5" rx="0.2" fill="#37b36f" />
          {/* Blue neck collar ring */}
          <rect
            x="-4.8"
            y="-1.5"
            width="9.6"
            height="2.1"
            rx="1"
            fill="#3662ad"
            stroke={PAWN_INK}
            strokeWidth="0.8"
          />
          {/* Large domed helmet */}
          <circle
            cx="0"
            cy="-7.4"
            r="7.4"
            fill={`url(#${uid}-as-helm)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Curved deep cosmic sapphire visor */}
          <rect
            x="-5.2"
            y="-10.8"
            width="10.4"
            height="6.8"
            rx="3.4"
            fill={`url(#${uid}-as-visor)`}
            stroke={PAWN_INK}
            strokeWidth="0.85"
          />
          {/* Warm amber-gold lower visor reflection */}
          <path
            d="M-3 -5.3 Q0.6 -4.5 3.6 -5.9"
            fill="none"
            stroke="#f5ba4a"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.65"
          />
          {/* Crisp diagonal curved white glass highlight */}
          <path
            d="M-3.4 -9.1 Q-1.2 -9.9 1.6 -8.8"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.3"
            strokeLinecap="round"
            opacity="0.88"
          />
          <circle cx="-3.6" cy="-7.6" r="0.5" fill="#ffffff" opacity="0.72" />
        </g>
      );

    case 'little_alien':
      return (
        <g>
          <defs>
            <radialGradient id={`${uid}-al-skin`} cx="36%" cy="28%" r="74%">
              <stop offset="0%" stopColor="#9ff7be" />
              <stop offset="52%" stopColor="#40c67a" />
              <stop offset="100%" stopColor="#1b7444" />
            </radialGradient>
            <radialGradient id={`${uid}-al-orb`} cx="35%" cy="30%" r="68%">
              <stop offset="0%" stopColor="#fff8b8" />
              <stop offset="58%" stopColor="#f5be35" />
              <stop offset="100%" stopColor="#b0730e" />
            </radialGradient>
            <radialGradient id={`${uid}-al-eye`} cx="34%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#3c4c57" />
              <stop offset="48%" stopColor="#121a1e" />
              <stop offset="100%" stopColor="#070a0d" />
            </radialGradient>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Curved bobbing antennae */}
          <path
            d="M-3.4 -10.8 Q-4.9 -13.6 -6.5 -15"
            fill="none"
            stroke="#298a54"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M3.4 -10.8 Q4.9 -13.6 6.5 -15"
            fill="none"
            stroke="#298a54"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle
            cx="-6.7"
            cy="-15.2"
            r="2"
            fill={`url(#${uid}-al-orb)`}
            stroke={PAWN_INK}
            strokeWidth="0.75"
          />
          <circle
            cx="6.7"
            cy="-15.2"
            r="2"
            fill={`url(#${uid}-al-orb)`}
            stroke={PAWN_INK}
            strokeWidth="0.75"
          />
          <circle cx="-7.2" cy="-15.8" r="0.55" fill="#ffffff" />
          <circle cx="6.2" cy="-15.8" r="0.55" fill="#ffffff" />
          {/* Compact cute pear body */}
          <ellipse
            cx="0"
            cy="5.1"
            rx="5.2"
            ry="4.2"
            fill={`url(#${uid}-al-skin)`}
            stroke={PAWN_INK}
            strokeWidth="0.95"
          />
          <ellipse cx="0" cy="5.6" rx="2.9" ry="2.2" fill="#9ff7c4" opacity="0.55" />
          {/* Glossy oversized emerald dome head */}
          <ellipse
            cx="0"
            cy="-3.5"
            rx="8.3"
            ry="7.8"
            fill={`url(#${uid}-al-skin)`}
            stroke={PAWN_INK}
            strokeWidth="1.05"
          />
          {/* Dome crown satin highlight */}
          <path
            d="M-4.3 -8.2 A6.2 4.6 0 0 1 2.2 -9.4"
            fill="none"
            stroke="#e8fff0"
            strokeWidth="1.25"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Expressive slightly tilted glossy obsidian eyes */}
          <ellipse
            cx="-3.1"
            cy="-3.8"
            rx="2.35"
            ry="2.8"
            transform="rotate(-10 -3.1 -3.8)"
            fill={`url(#${uid}-al-eye)`}
          />
          <ellipse
            cx="3.1"
            cy="-3.8"
            rx="2.35"
            ry="2.8"
            transform="rotate(10 3.1 -3.8)"
            fill={`url(#${uid}-al-eye)`}
          />
          {/* Twin sparkling eye catchlights */}
          <circle cx="-3.6" cy="-4.8" r="0.82" fill="#ffffff" />
          <circle cx="-2.4" cy="-3" r="0.38" fill="#c7f5df" />
          <circle cx="2.6" cy="-4.8" r="0.82" fill="#ffffff" />
          <circle cx="3.8" cy="-3" r="0.38" fill="#c7f5df" />
          {/* Cute tiny cheek blush & happy smile */}
          <ellipse cx="-5.3" cy="-1" rx="1.15" ry="0.65" fill="#7be8a8" opacity="0.7" />
          <ellipse cx="5.3" cy="-1" rx="1.15" ry="0.65" fill="#7be8a8" opacity="0.7" />
          <path
            d="M-2.2 0.7 Q0 2.3 2.2 0.7"
            fill="none"
            stroke={PAWN_INK}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </g>
      );

    case 'ringed_planet':
    default:
      return (
        <g>
          <defs>
            <linearGradient id={`${uid}-pl-stem`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#946210" />
              <stop offset="45%" stopColor="#fae08a" />
              <stop offset="100%" stopColor="#7a4e09" />
            </linearGradient>
            <radialGradient id={`${uid}-pl-globe`} cx="34%" cy="28%" r="76%">
              <stop offset="0%" stopColor="#ffefb0" />
              <stop offset="48%" stopColor="#e6ac42" />
              <stop offset="86%" stopColor="#b06920" />
              <stop offset="100%" stopColor="#783e12" />
            </radialGradient>
            <linearGradient id={`${uid}-pl-ring`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#c47b2b" />
              <stop offset="32%" stopColor="#fff3c9" />
              <stop offset="68%" stopColor="#f2c464" />
              <stop offset="100%" stopColor="#a8621c" />
            </linearGradient>
            <clipPath id={`${uid}-pl-clip`}>
              <circle cx="0" cy="-3.4" r="8" />
            </clipPath>
          </defs>
          <PawnPedestal uid={uid} pawnId={pawnId} />
          {/* Antique brass display stem lifting planet off pedestal */}
          <rect
            x="-1.3"
            y="4"
            width="2.6"
            height="5.4"
            rx="0.9"
            fill={`url(#${uid}-pl-stem)`}
            stroke={PAWN_INK}
            strokeWidth="0.75"
          />
          {/* Back orbital ring arc */}
          <g transform="translate(0 -3.4) rotate(-20)">
            <ellipse
              cx="0"
              cy="0"
              rx="14.2"
              ry="4.2"
              fill="none"
              stroke={`url(#${uid}-pl-ring)`}
              strokeWidth="2.9"
            />
            <ellipse
              cx="0"
              cy="0"
              rx="14.2"
              ry="4.2"
              fill="none"
              stroke={PAWN_INK}
              strokeWidth="0.6"
              opacity="0.6"
            />
          </g>
          {/* Banded gas giant sphere */}
          <circle cx="0" cy="-3.4" r="8" fill={`url(#${uid}-pl-globe)`} />
          <g clipPath={`url(#${uid}-pl-clip)`}>
            <path d="M-9 -6.8 Q0 -9.4 9 -6.8 L9 -5 Q0 -7.6 -9 -5 Z" fill="#d96e3b" opacity="0.62" />
            <path d="M-9 -2.8 Q0 -5 9 -2.8 L9 -0.8 Q0 -3 -9 -0.8 Z" fill="#fff7d6" opacity="0.54" />
            <path d="M-9 1 Q0 -1 9 1 L9 3.6 Q0 1.6 -9 3.6 Z" fill="#9e5324" opacity="0.52" />
            {/* Sunlit spherical top-left sheen */}
            <circle cx="-3" cy="-6.4" r="4.2" fill="#fff9e2" opacity="0.28" />
            {/* Soft lower-right planet terminator shadow */}
            <circle cx="5.4" cy="2" r="7.5" fill="#4f2208" opacity="0.24" />
          </g>
          <circle cx="0" cy="-3.4" r="8" fill="none" stroke={PAWN_INK} strokeWidth="1" />
          {/* Front orbital ring arc overlapping sphere cleanly for 3D depth */}
          <g transform="translate(0 -3.4) rotate(-20)">
            <path
              d="M-14.2 0 A14.2 4.2 0 0 0 14.2 0"
              fill="none"
              stroke={`url(#${uid}-pl-ring)`}
              strokeWidth="3.1"
              strokeLinecap="round"
            />
            <path
              d="M-14.2 0 A14.2 4.2 0 0 0 14.2 0"
              fill="none"
              stroke="#fffaf0"
              strokeWidth="0.9"
              opacity="0.72"
            />
            <path
              d="M-14.2 0 A14.2 4.2 0 0 0 14.2 0"
              fill="none"
              stroke={PAWN_INK}
              strokeWidth="0.55"
              opacity="0.55"
            />
          </g>
          {/* Crisp top-left planetary star glint */}
          <circle cx="-3.6" cy="-7.6" r="0.95" fill="#ffffff" opacity="0.82" />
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
      viewBox="-17 -19 34 36"
      aria-hidden="true"
      focusable="false"
      className="hs-tr-pawn-badge-svg"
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
          fill="var(--hs-tr-castle-a)"
          stroke="var(--hs-tr-castle-trim)"
          strokeWidth="2"
        />
        <path
          d="M-24 6 Q0 -24 24 6 Z"
          fill="var(--hs-tr-castle-b)"
          stroke="var(--hs-tr-castle-trim)"
          strokeWidth="2"
        />
        <circle cx="-8" cy="-4" r="7" fill="var(--hs-tr-decor-a)" />
        <circle cx="8" cy="-4" r="7" fill="var(--hs-tr-decor-a)" />
        <rect
          x="-5"
          y="12"
          width="10"
          height="14"
          rx="4"
          fill="var(--hs-tr-yellow)"
          stroke="var(--hs-tr-castle-trim)"
          strokeWidth="1.5"
        />
        <circle cx="0" cy="-16" r="4" fill="var(--hs-tr-yellow)" />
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
          fill="var(--hs-tr-castle-b)"
          stroke="var(--hs-tr-castle-trim)"
          strokeWidth="2"
        />
        <path
          d="M-16 14 C-16 -14 16 -14 16 14 Z"
          fill="var(--hs-tr-castle-a)"
          stroke="var(--hs-tr-castle-trim)"
          strokeWidth="2"
        />
        <line x1="0" y1="-10" x2="0" y2="-24" stroke="var(--hs-tr-castle-trim)" strokeWidth="2.4" />
        <circle cx="0" cy="-25" r="4.5" fill="var(--hs-tr-yellow)" />
        <circle cx="-8" cy="4" r="3" fill="var(--hs-tr-blue)" />
        <circle cx="0" cy="4" r="3" fill="var(--hs-tr-blue)" />
        <circle cx="8" cy="4" r="3" fill="var(--hs-tr-blue)" />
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
        fill="var(--hs-tr-castle-b)"
        stroke="var(--hs-tr-castle-trim)"
        strokeWidth="1.8"
      />
      <rect
        x="13"
        y="-4"
        width="11"
        height="28"
        rx="2"
        fill="var(--hs-tr-castle-b)"
        stroke="var(--hs-tr-castle-trim)"
        strokeWidth="1.8"
      />
      <rect
        x="-14"
        y="2"
        width="28"
        height="22"
        rx="2"
        fill="var(--hs-tr-castle-a)"
        stroke="var(--hs-tr-castle-trim)"
        strokeWidth="2"
      />
      <polygon points="-27,-4 -18.5,-19 -10,-4" fill="var(--hs-tr-castle-trim)" />
      <polygon points="10,-4 18.5,-19 27,-4" fill="var(--hs-tr-castle-trim)" />
      <polygon points="-13,2 0,-22 13,2" fill="var(--hs-tr-castle-trim)" />
      <path
        d="M-6 24 L-6 13 A6 6 0 0 1 6 13 L6 24 Z"
        fill="var(--hs-tr-yellow)"
        stroke="var(--hs-tr-castle-trim)"
        strokeWidth="1.6"
      />
      <circle cx="0" cy="-24" r="3.6" fill="var(--hs-tr-yellow)" />
    </g>
  );
}
