import type { CardBackId } from '@hearthside/ui';
import type { ReactNode } from 'react';
import type { Suit } from '../types';
import { renderSharedCardBack } from './decks';
import type { CardDeckDefinition } from './types';

function suitMiniPath(suit: Suit): string {
  switch (suit) {
    case 'H':
      return 'M0 4.2C-.6 3.7-3.8 1.2-3.8-1.2c0-1.3 1-2.4 2.2-2.4.7 0 1.2.4 1.6 1 .4-.6.9-1 1.6-1 1.2 0 2.2 1.1 2.2 2.4C3.8 1.2.6 3.7 0 4.2z';
    case 'D':
      return 'M0-4.4C.9-2.8 2.1-1.2 3.6 0 2.1 1.2.9 2.8 0 4.4-.9 2.8-2.1 1.2-3.6 0-2.1-1.2-.9-2.8 0-4.4z';
    case 'C':
      return 'M0-4.2a1.75 1.75 0 0 1 1.55 2.55 1.8 1.8 0 1 1-.8 3.05c.12.8.36 1.5.95 2.3H-1.7c.59-.8.83-1.5.95-2.3a1.8 1.8 0 1 1-.8-3.05A1.75 1.75 0 0 1 0-4.2z';
    case 'S':
      return 'M0-4.4C-.6-3.6-3.6-1.2-3.6.9a1.85 1.85 0 0 0 2.85 1.45c-.12.7-.42 1.35-.95 2.05h3.4c-.53-.7-.83-1.35-.95-2.05A1.85 1.85 0 0 0 3.6.9c0-2.1-3-4.5-3.6-5.3z';
    default:
      return 'M0-4.2L1.2-1.2 4.2 0 1.2 1.2 0 4.2-1.2 1.2-4.2 0-1.2-1.2z';
  }
}

function renderWoodlandSuitPip(suit: Suit, className?: string): ReactNode {
  switch (suit) {
    case 'H':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 21.2C11.1 20.5 3.3 14.3 3.3 8.5 3.3 5.2 5.8 2.8 8.7 2.8c1.6 0 2.8.8 3.3 1.9.5-1.1 1.7-1.9 3.3-1.9 2.9 0 5.4 2.4 5.4 5.7 0 5.8-7.8 12-8.7 12.7z"
          />
          <path
            d="M12 7.2c-.2 3-.1 6.4 0 10.6M12 10.5c-1.7-.5-3-1.5-4-2.8M12 12.8c1.6-.6 2.9-1.6 3.9-2.9"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="0.95"
            strokeLinecap="round"
            opacity="0.55"
          />
          <circle cx="12" cy="4.7" r="1" fill="var(--hs-ct-court-gold)" opacity="0.85" />
        </svg>
      );
    case 'D':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2c2 3.8 5.1 7.2 8.7 10-3.6 2.8-6.7 6.2-8.7 10-2-3.8-5.1-7.2-8.7-10C6.9 9.2 10 5.8 12 2z"
          />
          <path
            d="M12 5.8v12.4M7.8 12h8.4"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.5"
          />
          <circle cx="12" cy="12" r="1.8" fill="var(--hs-ct-court-gold)" opacity="0.85" />
        </svg>
      );
    case 'C':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2.4a4.2 4.2 0 0 1 3.7 6 4.25 4.25 0 1 1-1.9 7.25c.25 1.85.85 3.45 2.15 5.45-1.35-.45-2.65-.65-3.95-.65s-2.6.2-3.95.65c1.3-2 1.9-3.6 2.15-5.45A4.25 4.25 0 1 1 8.3 8.4a4.2 4.2 0 0 1 3.7-6z"
          />
          <path
            d="M12 6.8v7.6M12 12.2l-3.6-1.4M12 12.2l3.6-1.4"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.55"
          />
          <circle cx="12" cy="11.6" r="1.25" fill="var(--hs-ct-court-gold)" opacity="0.9" />
        </svg>
      );
    case 'S':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2.1C10.7 3.7 3.8 9.2 3.8 13.8a4.25 4.25 0 0 0 6.8 3.3c-.2 1.55-.95 3.05-2.45 4.7 1.3-.35 2.55-.55 3.85-.55s2.55.2 3.85.55c-1.5-1.65-2.25-3.15-2.45-4.7a4.25 4.25 0 0 0 6.8-3.3C20.2 9.2 13.3 3.7 12 2.1z"
          />
          <path
            d="M12 6.4v10.2M12 10.6c-1.7.7-3 1.7-3.9 2.9M12 10.6c1.7.7 3 1.7 3.9 2.9"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity="0.52"
          />
          <circle cx="12" cy="16.4" r="1.15" fill="var(--hs-ct-court-gold)" opacity="0.88" />
        </svg>
      );
  }
}

function renderWoodlandCourtSvg(rank: 11 | 12 | 13, suit: Suit): ReactNode {
  const character = rank === 11 ? 'fox-squire' : rank === 12 ? 'owl-queen' : 'bear-monarch';
  return (
    <svg
      viewBox="0 0 48 64"
      className="hs-ct-court-svg"
      data-court-rank={rank}
      data-deck-art="woodland_cozy"
      data-court-character={character}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="60" rx="5" className="hs-ct-court-frame" />
      <rect
        x="4.5"
        y="4.5"
        width="39"
        height="55"
        rx="3"
        className="hs-ct-court-inner-frame"
        strokeDasharray="2.5 1.8"
      />
      <g fill="var(--hs-ct-court-gold)">
        <circle cx="7.5" cy="7.5" r="1.3" />
        <circle cx="40.5" cy="7.5" r="1.3" />
        <circle cx="7.5" cy="56.5" r="1.3" />
        <circle cx="40.5" cy="56.5" r="1.3" />
      </g>
      <g stroke="var(--hs-ct-court-gold)" strokeWidth="0.9" fill="none" strokeLinecap="round">
        <path d="M9.5 7.5c1.5.5 2.5 1.5 3 3M38.5 7.5c-1.5.5-2.5 1.5-3 3" />
        <path d="M9.5 56.5c1.5-.5 2.5-1.5 3-3M38.5 56.5c-1.5-.5-2.5-1.5-3-3" />
      </g>

      {rank === 11 && (
        <g className="hs-ct-court-figure">
          {/* Fox Squire pennant staff */}
          <path
            d="M37 13v41"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path d="M37 15l6.2 3-6.2 3.8z" fill="currentColor" opacity="0.92" />
          {/* Squire tunic & cape */}
          <path d="M11 54c1.2-10.8 6-15.5 13-15.5s11.8 4.7 13 15.5z" fill="currentColor" />
          <path
            d="M15.5 39.5l8.5 9.5 8.5-9.5-3.2 14.5H18.7z"
            fill="var(--hs-ct-court-gold)"
            opacity="0.92"
          />
          {/* Collared cream ruff */}
          <path
            d="M16.5 38c2.2 2.4 12.8 2.4 15 0l-3.2 3.8h-8.6z"
            fill="var(--hs-ct-card-bg)"
            stroke="currentColor"
            strokeWidth="0.9"
          />
          {/* Fox ears */}
          <path
            d="M14.5 25l-1.5-10 7.5 6.5zM33.5 25l1.5-10-7.5 6.5z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
          <path
            d="M15.4 22.8l-.6-5.2 3.6 3.2zM32.6 22.8l.6-5.2-3.6 3.2z"
            fill="var(--hs-ct-card-bg)"
          />
          {/* Squire cap with leaf plume */}
          <path d="M14 21.5c2.2-5.5 17.8-5.5 20 0z" fill="var(--hs-ct-court-gold)" />
          <path
            d="M29.5 17.5c3.2-3.8 6.4-4 8.2-2.2-2 2.2-4.8 3.2-8.2 2.2z"
            fill="currentColor"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="0.8"
          />
          {/* Fox head & muzzle */}
          <path
            d="M13.5 24.5c0-4 4.5-6.5 10.5-6.5s10.5 2.5 10.5 6.5c0 5-4.5 11.2-10.5 13-6-1.8-10.5-8-10.5-13z"
            fill="currentColor"
          />
          <path
            d="M14.2 27.5c3.2 0 6 1.8 9.8 5.2 3.8-3.4 6.6-5.2 9.8-5.2-.8 4.2-4.4 8.4-9.8 10-5.4-1.6-9-5.8-9.8-10z"
            fill="var(--hs-ct-card-bg)"
          />
          <circle cx="19.6" cy="25.6" r="1.25" fill="var(--hs-ct-card-bg)" />
          <circle cx="28.4" cy="25.6" r="1.25" fill="var(--hs-ct-card-bg)" />
          <circle cx="19.6" cy="25.6" r="0.65" fill="currentColor" />
          <circle cx="28.4" cy="25.6" r="0.65" fill="currentColor" />
          <ellipse cx="24" cy="34.2" rx="1.9" ry="1.3" fill="currentColor" />
        </g>
      )}

      {rank === 12 && (
        <g className="hs-ct-court-figure">
          {/* Botanical scepter */}
          <path
            d="M11 54V33"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle
            cx="11"
            cy="31"
            r="3"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="0.9"
          />
          <circle cx="11" cy="31" r="1.1" fill="var(--hs-ct-card-bg)" />
          {/* Scalloped feathered mantle */}
          <path d="M9.5 54c1.2-11.5 6.4-17 14.5-17s13.3 5.5 14.5 17z" fill="currentColor" />
          <path
            d="M14 44c2.5 2.6 5 2.6 7 0 2 2.6 4 2.6 6 0 2 2.6 4.5 2.6 7 0"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="1.1"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M18.2 38.5l5.8 7.5 5.8-7.5"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="0.8"
          />
          {/* Tufted owl ear feathers */}
          <path d="M15 21.5l-2.5-6.2 5.8 3.6zM33 21.5l2.5-6.2-5.8 3.6z" fill="currentColor" />
          {/* Gold botanical diadem crown */}
          <path
            d="M15 19.5l3.2-6 3.3 4 2.5-5.8 2.5 5.8 3.3-4 3.2 6z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="10.2" r="1.4" fill="currentColor" />
          {/* Owl head & facial disc */}
          <ellipse cx="24" cy="27.5" rx="10.5" ry="9.8" fill="currentColor" />
          <circle cx="19.5" cy="26.5" r="4.4" fill="var(--hs-ct-card-bg)" />
          <circle cx="28.5" cy="26.5" r="4.4" fill="var(--hs-ct-card-bg)" />
          <circle
            cx="19.5"
            cy="26.5"
            r="2.9"
            fill="none"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="0.9"
          />
          <circle
            cx="28.5"
            cy="26.5"
            r="2.9"
            fill="none"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="0.9"
          />
          <circle cx="19.5" cy="26.5" r="1.45" fill="currentColor" />
          <circle cx="28.5" cy="26.5" r="1.45" fill="currentColor" />
          {/* Owl beak */}
          <path d="M22.2 29.2L24 33.4l1.8-4.2z" fill="var(--hs-ct-court-gold)" />
        </g>
      )}

      {rank === 13 && (
        <g className="hs-ct-court-figure">
          {/* Royal cloak */}
          <path d="M8.5 54c1.2-12 6.8-17 15.5-17s14.3 5 15.5 17z" fill="currentColor" />
          {/* Fur-trimmed stole & gold monarch chain */}
          <path d="M20.5 37h7l-1.3 17h-4.4z" fill="var(--hs-ct-court-gold)" />
          <path
            d="M15.5 37.8c2.2 4 14.8 4 17 0"
            fill="none"
            stroke="var(--hs-ct-card-bg)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M16.5 39.2c2.5 3.6 12.5 3.6 15 0"
            fill="none"
            stroke="var(--hs-ct-court-gold)"
            strokeWidth="1.2"
            strokeDasharray="1.8 1.4"
          />
          {/* Rounded bear ears */}
          <circle cx="14.5" cy="19.5" r="4" fill="currentColor" />
          <circle cx="33.5" cy="19.5" r="4" fill="currentColor" />
          <circle cx="14.5" cy="19.5" r="2" fill="var(--hs-ct-card-bg)" opacity="0.7" />
          <circle cx="33.5" cy="19.5" r="2" fill="var(--hs-ct-card-bg)" opacity="0.7" />
          {/* Monarch crown */}
          <path
            d="M13 18.8l2.2-8.2 4.6 4.4L24 8.2l4.2 6.8 4.6-4.4 2.2 8.2z"
            fill="var(--hs-ct-court-gold)"
            stroke="currentColor"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
          <rect x="13" y="17.8" width="22" height="2.6" rx="1" fill="currentColor" />
          <circle cx="24" cy="13.8" r="1.2" fill="var(--hs-ct-card-bg)" />
          {/* Bear head & broad snout */}
          <ellipse cx="24" cy="27.8" rx="11" ry="9.8" fill="currentColor" />
          <ellipse cx="24" cy="31.6" rx="5.2" ry="4.1" fill="var(--hs-ct-card-bg)" />
          <circle cx="19" cy="25.2" r="1.3" fill="var(--hs-ct-card-bg)" />
          <circle cx="29" cy="25.2" r="1.3" fill="var(--hs-ct-card-bg)" />
          <ellipse cx="24" cy="30" rx="2.3" ry="1.5" fill="currentColor" />
          <path
            d="M21.8 33.2c1.2 1.1 3.2 1.1 4.4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </g>
      )}

      <g transform="translate(24 47.5)">
        <circle cx="0" cy="0" r="6" className="hs-ct-court-medallion" />
        <path d={suitMiniPath(suit)} fill="currentColor" />
      </g>
    </svg>
  );
}

function renderRaccoonJokerSvg(): ReactNode {
  return (
    <svg
      viewBox="0 0 48 64"
      className="hs-ct-court-svg hs-ct-joker-svg"
      data-court-rank="joker"
      data-deck-art="woodland_cozy"
      data-court-character="raccoon-jester"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="60" rx="5" className="hs-ct-court-frame" />
      <rect
        x="4.5"
        y="4.5"
        width="39"
        height="55"
        rx="3"
        className="hs-ct-court-inner-frame"
        strokeDasharray="2.5 1.8"
      />
      <g fill="var(--hs-ct-court-gold)">
        <circle cx="7.5" cy="7.5" r="1.3" />
        <circle cx="40.5" cy="7.5" r="1.3" />
        <circle cx="7.5" cy="56.5" r="1.3" />
        <circle cx="40.5" cy="56.5" r="1.3" />
      </g>

      {/* 3-point jester cap with acorn/gold bells */}
      <path
        d="M11 23c-1.8-7.5 4.4-13.5 10.6-9.4L24 19l2.4-5.4C32.6 9.5 38.8 15.5 37 23z"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
      <circle cx="10.2" cy="14" r="2.5" fill="currentColor" />
      <circle
        cx="24"
        cy="10.4"
        r="2.5"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="0.9"
      />
      <circle cx="37.8" cy="14" r="2.5" fill="currentColor" />

      {/* Raccoon ears */}
      <path d="M14.5 23.5l-1.5-5.5 5 3zM33.5 23.5l1.5-5.5-5 3z" fill="currentColor" />

      {/* Raccoon head, cream cheeks & bandit mask */}
      <ellipse
        cx="24"
        cy="30"
        rx="10.8"
        ry="8.8"
        fill="var(--hs-ct-card-bg)"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M14 28.8c2.2-2.6 6.2-2.8 8.6-.4L24 30l1.4-1.6c2.4-2.4 6.4-2.2 8.6.4-.8 2.8-4.2 3.8-7.6 3.4-1.1-.1-1.8-.8-2.4-.8s-1.3.7-2.4.8c-3.4.4-6.8-.6-7.6-3.4z"
        fill="currentColor"
      />
      <circle cx="19.2" cy="29.4" r="1.35" fill="var(--hs-ct-card-bg)" />
      <circle cx="28.8" cy="29.4" r="1.35" fill="var(--hs-ct-card-bg)" />
      <circle cx="19.2" cy="29.4" r="0.65" fill="currentColor" />
      <circle cx="28.8" cy="29.4" r="0.65" fill="currentColor" />
      <ellipse cx="24" cy="33.4" rx="1.8" ry="1.2" fill="currentColor" />
      <path
        d="M21 35.6c1.6 1.5 4.4 1.5 6 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />

      {/* Ruffled woodland jester collar */}
      <path
        d="M9.5 49l5.2-10 4.6 5.2 4.7-6 4.7 6 4.6-5.2 5.2 10z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M12 49h24l-2 5.2H14z"
        fill="var(--hs-ct-court-gold)"
        stroke="currentColor"
        strokeWidth="0.9"
      />
      <g fill="var(--hs-ct-card-bg)">
        <circle cx="15" cy="39.8" r="1.1" />
        <circle cx="24" cy="38.8" r="1.1" />
        <circle cx="33" cy="39.8" r="1.1" />
      </g>
    </svg>
  );
}

function renderWoodlandQuiltBack(): ReactNode {
  return (
    <svg
      viewBox="0 0 64 90"
      className="hs-ct-card-back-svg"
      data-back-pattern="woodland_quilt"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="60" height="86" rx="6" fill="var(--hs-ct-back-pattern, #1F3A2E)" />
      {/* Warm gold stitched framing */}
      <rect
        x="5.5"
        y="5.5"
        width="53"
        height="79"
        rx="4"
        fill="none"
        stroke="var(--hs-ct-back-accent, #D49A3A)"
        strokeWidth="1.3"
        strokeDasharray="3.2 2.2"
      />
      <rect
        x="9"
        y="9"
        width="46"
        height="72"
        rx="2.5"
        fill="none"
        stroke="var(--hs-ct-back-secondary, #3F6F57)"
        strokeWidth="1"
      />

      {/* Symmetrical corner pine sprigs */}
      <g
        stroke="var(--hs-ct-back-secondary, #3F6F57)"
        strokeWidth="1.3"
        strokeLinecap="round"
        fill="none"
      >
        <path d="M12 12l8 8M13 17l3-3M17 13l-3 3" />
        <path d="M52 12l-8 8M51 17l-3-3M47 13l3 3" />
        <path d="M12 78l8-8M13 73l3 3M17 77l-3-3" />
        <path d="M52 78l-8-8M51 73l-3 3M47 77l3-3" />
      </g>

      {/* Symmetrical acorns at top and bottom */}
      <g transform="translate(32 21)">
        <path d="M-3.5-1a3.5 3.5 0 0 1 7 0z" fill="var(--hs-ct-back-accent, #D49A3A)" />
        <path
          d="M-2.8-1h5.6c0 3.2-1.4 5-2.8 5.6-1.4-.6-2.8-2.4-2.8-5.6z"
          fill="var(--hs-ct-back-highlight, #F7F2E7)"
          opacity="0.88"
        />
        <path
          d="M0-4.5v-2"
          stroke="var(--hs-ct-back-accent, #D49A3A)"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </g>
      <g transform="translate(32 69) rotate(180)">
        <path d="M-3.5-1a3.5 3.5 0 0 1 7 0z" fill="var(--hs-ct-back-accent, #D49A3A)" />
        <path
          d="M-2.8-1h5.6c0 3.2-1.4 5-2.8 5.6-1.4-.6-2.8-2.4-2.8-5.6z"
          fill="var(--hs-ct-back-highlight, #F7F2E7)"
          opacity="0.88"
        />
        <path
          d="M0-4.5v-2"
          stroke="var(--hs-ct-back-accent, #D49A3A)"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </g>

      {/* Symmetrical side sprigs */}
      <g
        stroke="var(--hs-ct-back-accent, #D49A3A)"
        strokeWidth="1.1"
        strokeLinecap="round"
        fill="none"
        opacity="0.8"
      >
        <path d="M14 45h6M16 42l2.5 3-2.5 3" />
        <path d="M50 45h-6M48 42l-2.5 3 2.5 3" />
      </g>

      {/* Centered quilted diamond emblem */}
      <path
        d="M32 30L44 45 32 60 20 45z"
        fill="var(--hs-ct-back-secondary, #3F6F57)"
        fillOpacity="0.45"
        stroke="var(--hs-ct-back-accent, #D49A3A)"
        strokeWidth="1.4"
      />
      <path
        d="M32 35l7.5 10L32 55 24.5 45z"
        fill="none"
        stroke="var(--hs-ct-back-highlight, #F7F2E7)"
        strokeWidth="0.9"
        strokeDasharray="1.8 1.5"
        opacity="0.85"
      />
      <circle cx="32" cy="45" r="3" fill="var(--hs-ct-back-accent, #D49A3A)" />
    </svg>
  );
}

export const WOODLAND_COZY_DECK: CardDeckDefinition = {
  id: 'woodland_cozy',
  name: 'Woodland Cozy',
  description:
    'Warm parchment cards with botanical pips, forest animal courts, and quilted pine backs.',
  tags: ['cozy', 'family', 'illustrated'],
  defaultBack: 'woodland_quilt',
  ornateCorners: true,
  palette: {
    faceBg: '#F7F2E7',
    faceBorder: '#C8BCA6',
    redSuit: '#B93B2A',
    blackSuit: '#1F3A2E',
    fourColorDiamond: '#1d4ed8',
    fourColorClub: '#15803d',
    goldAccent: '#D49A3A',
    goldSoft: 'rgba(212, 154, 58, 0.2)',
    frameStroke: 'rgba(31, 58, 46, 0.28)',
    cornerFont: 'var(--hs-font-heading)',
  },
  renderSuitPip: renderWoodlandSuitPip,
  renderCourtArt: renderWoodlandCourtSvg,
  renderJokerArt: renderRaccoonJokerSvg,
  renderCardBack: (pattern: CardBackId) =>
    pattern === 'woodland_quilt' ? renderWoodlandQuiltBack() : renderSharedCardBack(pattern),
};
