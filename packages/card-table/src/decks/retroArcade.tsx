import type { CardBackId } from '@hearthside/ui';
import type { ReactNode } from 'react';
import type { Suit } from '../types';
import { renderSharedCardBack } from './decks';
import type { CardDeckDefinition } from './types';

function renderPixelSuitPip(suit: Suit, className?: string): ReactNode {
  switch (suit) {
    case 'H':
      return (
        <svg
          viewBox="0 0 16 16"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden="true"
          focusable="false"
        >
          <g fill="currentColor">
            <rect x="2" y="3" width="4" height="1" />
            <rect x="10" y="3" width="4" height="1" />
            <rect x="1" y="4" width="6" height="2" />
            <rect x="9" y="4" width="6" height="2" />
            <rect x="1" y="6" width="14" height="2" />
            <rect x="2" y="8" width="12" height="2" />
            <rect x="4" y="10" width="8" height="2" />
            <rect x="6" y="12" width="4" height="1" />
            <rect x="7" y="13" width="2" height="1" />
          </g>
        </svg>
      );
    case 'D':
      return (
        <svg
          viewBox="0 0 16 16"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden="true"
          focusable="false"
        >
          <g fill="currentColor">
            <rect x="7" y="1" width="2" height="2" />
            <rect x="5" y="3" width="6" height="2" />
            <rect x="3" y="5" width="10" height="2" />
            <rect x="2" y="7" width="12" height="2" />
            <rect x="3" y="9" width="10" height="2" />
            <rect x="5" y="11" width="6" height="2" />
            <rect x="7" y="13" width="2" height="2" />
          </g>
        </svg>
      );
    case 'C':
      return (
        <svg
          viewBox="0 0 16 16"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden="true"
          focusable="false"
        >
          <g fill="currentColor">
            <rect x="6" y="2" width="4" height="1" />
            <rect x="5" y="3" width="6" height="3" />
            <rect x="2" y="6" width="12" height="1" />
            <rect x="1" y="7" width="14" height="3" />
            <rect x="2" y="10" width="5" height="1" />
            <rect x="9" y="10" width="5" height="1" />
            <rect x="7" y="10" width="2" height="3" />
            <rect x="5" y="13" width="6" height="1" />
          </g>
        </svg>
      );
    case 'S':
      return (
        <svg
          viewBox="0 0 16 16"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden="true"
          focusable="false"
        >
          <g fill="currentColor">
            <rect x="7" y="1" width="2" height="2" />
            <rect x="5" y="3" width="6" height="2" />
            <rect x="3" y="5" width="10" height="2" />
            <rect x="2" y="7" width="12" height="2" />
            <rect x="2" y="9" width="5" height="2" />
            <rect x="9" y="9" width="5" height="2" />
            <rect x="7" y="9" width="2" height="4" />
            <rect x="5" y="13" width="6" height="1" />
          </g>
        </svg>
      );
  }
}

function renderPixelSuitBadge(suit: Suit, x: number, y: number): ReactNode {
  switch (suit) {
    case 'H':
      return (
        <g transform={`translate(${x} ${y})`} fill="currentColor">
          <rect x="1" y="0" width="2" height="1" />
          <rect x="5" y="0" width="2" height="1" />
          <rect x="0" y="1" width="8" height="2" />
          <rect x="1" y="3" width="6" height="1" />
          <rect x="2" y="4" width="4" height="1" />
          <rect x="3" y="5" width="2" height="1" />
        </g>
      );
    case 'D':
      return (
        <g transform={`translate(${x} ${y})`} fill="currentColor">
          <rect x="3" y="0" width="2" height="1" />
          <rect x="2" y="1" width="4" height="1" />
          <rect x="1" y="2" width="6" height="2" />
          <rect x="2" y="4" width="4" height="1" />
          <rect x="3" y="5" width="2" height="1" />
        </g>
      );
    case 'C':
      return (
        <g transform={`translate(${x} ${y})`} fill="currentColor">
          <rect x="2" y="0" width="4" height="2" />
          <rect x="0" y="2" width="8" height="2" />
          <rect x="3" y="4" width="2" height="1" />
          <rect x="2" y="5" width="4" height="1" />
        </g>
      );
    case 'S':
      return (
        <g transform={`translate(${x} ${y})`} fill="currentColor">
          <rect x="3" y="0" width="2" height="1" />
          <rect x="1" y="1" width="6" height="2" />
          <rect x="0" y="3" width="8" height="1" />
          <rect x="3" y="4" width="2" height="1" />
          <rect x="2" y="5" width="4" height="1" />
        </g>
      );
  }
}

function renderPixelFrame(): ReactNode {
  return (
    <>
      <rect x="2" y="2" width="44" height="60" rx="0" className="hs-ct-court-frame" />
      <rect x="5" y="5" width="38" height="54" rx="0" className="hs-ct-court-inner-frame" />
      <g fill="var(--hs-ct-court-gold)">
        <rect x="4" y="4" width="4" height="2" />
        <rect x="4" y="6" width="2" height="2" />
        <rect x="40" y="4" width="4" height="2" />
        <rect x="42" y="6" width="2" height="2" />
        <rect x="4" y="58" width="4" height="2" />
        <rect x="4" y="56" width="2" height="2" />
        <rect x="40" y="58" width="4" height="2" />
        <rect x="42" y="56" width="2" height="2" />
      </g>
    </>
  );
}

function renderRetroCourtSvg(rank: 11 | 12 | 13, suit: Suit): ReactNode {
  const character = rank === 11 ? 'pixel-knight' : rank === 12 ? 'pixel-queen' : 'pixel-king';
  return (
    <svg
      viewBox="0 0 48 64"
      shapeRendering="crispEdges"
      className="hs-ct-court-svg"
      data-court-rank={rank}
      data-deck-art="retro_arcade"
      data-court-character={character}
      aria-hidden="true"
      focusable="false"
    >
      {renderPixelFrame()}

      {rank === 11 && (
        <g className="hs-ct-court-figure">
          {/* Pixel Knight plume */}
          <rect x="22" y="9" width="6" height="3" fill="var(--hs-ct-court-gold)" />
          <rect x="26" y="12" width="4" height="3" fill="var(--hs-ct-court-gold)" />
          {/* Helmet */}
          <rect x="16" y="15" width="14" height="12" fill="currentColor" />
          <rect x="18" y="13" width="10" height="2" fill="currentColor" />
          {/* Visor slit */}
          <rect x="18" y="20" width="10" height="3" fill="var(--hs-ct-card-bg)" />
          <rect x="20" y="21" width="2" height="1" fill="var(--hs-ct-court-gold)" />
          <rect x="24" y="21" width="2" height="1" fill="var(--hs-ct-court-gold)" />
          {/* Neck & armor */}
          <rect x="18" y="27" width="10" height="3" fill="var(--hs-ct-court-gold)" />
          <rect x="12" y="30" width="22" height="16" fill="currentColor" />
          <rect x="10" y="34" width="4" height="12" fill="currentColor" />
          <rect x="16" y="32" width="14" height="3" fill="var(--hs-ct-court-gold)" />
          <rect x="21" y="35" width="4" height="9" fill="var(--hs-ct-court-gold)" />
          {/* Upright pixel sword */}
          <rect x="36" y="12" width="3" height="24" fill="var(--hs-ct-court-gold)" />
          <rect x="33" y="36" width="9" height="3" fill="currentColor" />
          <rect x="36" y="39" width="3" height="7" fill="var(--hs-ct-court-gold)" />
        </g>
      )}

      {rank === 12 && (
        <g className="hs-ct-court-figure">
          {/* Pixel Queen 3-point crown */}
          <rect x="15" y="12" width="3" height="5" fill="var(--hs-ct-court-gold)" />
          <rect x="22" y="10" width="4" height="7" fill="var(--hs-ct-court-gold)" />
          <rect x="30" y="12" width="3" height="5" fill="var(--hs-ct-court-gold)" />
          <rect x="15" y="16" width="18" height="3" fill="var(--hs-ct-court-gold)" />
          {/* Hair silhouette */}
          <rect x="14" y="19" width="20" height="12" fill="currentColor" />
          {/* Face */}
          <rect x="17" y="20" width="14" height="9" fill="var(--hs-ct-card-bg)" />
          <rect x="19" y="23" width="2" height="2" fill="currentColor" />
          <rect x="27" y="23" width="2" height="2" fill="currentColor" />
          <rect x="22" y="26" width="4" height="1" fill="var(--hs-ct-court-gold)" />
          {/* Dress & mantle */}
          <rect x="13" y="31" width="22" height="15" fill="currentColor" />
          <rect x="11" y="37" width="26" height="9" fill="currentColor" />
          <rect x="19" y="31" width="10" height="4" fill="var(--hs-ct-court-gold)" />
          <rect x="22" y="35" width="4" height="10" fill="var(--hs-ct-court-gold)" />
          {/* Pixel star scepter */}
          <rect x="9" y="20" width="2" height="26" fill="var(--hs-ct-court-gold)" />
          <rect x="7" y="16" width="6" height="2" fill="var(--hs-ct-court-gold)" />
          <rect x="9" y="14" width="2" height="6" fill="var(--hs-ct-court-gold)" />
        </g>
      )}

      {rank === 13 && (
        <g className="hs-ct-court-figure">
          {/* Tall 5-point pixel crown with gem */}
          <rect x="13" y="11" width="2" height="5" fill="var(--hs-ct-court-gold)" />
          <rect x="18" y="12" width="2" height="4" fill="var(--hs-ct-court-gold)" />
          <rect x="22" y="9" width="4" height="7" fill="var(--hs-ct-court-gold)" />
          <rect x="28" y="12" width="2" height="4" fill="var(--hs-ct-court-gold)" />
          <rect x="33" y="11" width="2" height="5" fill="var(--hs-ct-court-gold)" />
          <rect x="13" y="15" width="22" height="4" fill="var(--hs-ct-court-gold)" />
          <rect x="23" y="16" width="2" height="2" fill="currentColor" />
          {/* Face & beard */}
          <rect x="16" y="19" width="16" height="10" fill="var(--hs-ct-card-bg)" />
          <rect x="19" y="22" width="2" height="2" fill="currentColor" />
          <rect x="27" y="22" width="2" height="2" fill="currentColor" />
          <rect x="15" y="26" width="18" height="6" fill="currentColor" />
          <rect x="18" y="32" width="12" height="2" fill="currentColor" />
          {/* Broad royal cape */}
          <rect x="10" y="31" width="28" height="15" fill="currentColor" />
          <rect x="20" y="34" width="8" height="12" fill="var(--hs-ct-court-gold)" />
          <rect x="12" y="31" width="6" height="3" fill="var(--hs-ct-card-bg)" />
          <rect x="30" y="31" width="6" height="3" fill="var(--hs-ct-card-bg)" />
          {/* Gold pixel scepter */}
          <rect x="37" y="22" width="2" height="24" fill="var(--hs-ct-court-gold)" />
          <rect x="35" y="18" width="6" height="4" fill="var(--hs-ct-court-gold)" />
          <rect x="37" y="19" width="2" height="2" fill="currentColor" />
        </g>
      )}

      {/* Pixel suit badge near bottom */}
      <rect x="18" y="47" width="12" height="9" fill="var(--hs-ct-card-bg)" />
      <rect
        x="18"
        y="47"
        width="12"
        height="9"
        fill="none"
        stroke="var(--hs-ct-court-gold)"
        strokeWidth="1"
      />
      {renderPixelSuitBadge(suit, 20, 48.5)}
    </svg>
  );
}

function renderPixelJokerSvg(): ReactNode {
  return (
    <svg
      viewBox="0 0 48 64"
      shapeRendering="crispEdges"
      className="hs-ct-court-svg hs-ct-joker-svg"
      data-court-rank="joker"
      data-deck-art="retro_arcade"
      data-court-character="pixel-jester"
      aria-hidden="true"
      focusable="false"
    >
      {renderPixelFrame()}

      {/* Motley 3-point pixel jester hat */}
      <rect x="9" y="13" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="11" y="17" width="6" height="4" fill="currentColor" />
      <rect x="22" y="9" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="21" y="13" width="6" height="6" fill="currentColor" />
      <rect x="35" y="13" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="31" y="17" width="6" height="4" fill="currentColor" />
      <rect x="15" y="19" width="18" height="4" fill="var(--hs-ct-court-gold)" />

      {/* Pixel arcade face & grin */}
      <rect x="16" y="23" width="16" height="12" fill="var(--hs-ct-card-bg)" />
      <rect x="19" y="26" width="3" height="2" fill="currentColor" />
      <rect x="26" y="26" width="3" height="2" fill="currentColor" />
      <rect x="19" y="30" width="2" height="2" fill="currentColor" />
      <rect x="21" y="31" width="6" height="2" fill="currentColor" />
      <rect x="27" y="30" width="2" height="2" fill="currentColor" />

      {/* Checkered pixel collar */}
      <rect x="10" y="37" width="28" height="4" fill="currentColor" />
      <rect x="14" y="37" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="22" y="37" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="30" y="37" width="4" height="4" fill="var(--hs-ct-court-gold)" />
      <rect x="12" y="41" width="24" height="9" fill="currentColor" />
      <rect x="12" y="45" width="4" height="5" fill="var(--hs-ct-court-gold)" />
      <rect x="20" y="45" width="4" height="5" fill="var(--hs-ct-court-gold)" />
      <rect x="28" y="45" width="4" height="5" fill="var(--hs-ct-court-gold)" />
      <rect x="14" y="50" width="20" height="4" fill="var(--hs-ct-court-gold)" />
    </svg>
  );
}

const SCANLINE_ROWS = Array.from({ length: 20 }, (_, i) => 4 + i * 4);

function renderArcadeCabinetBack(): ReactNode {
  return (
    <svg
      viewBox="0 0 64 90"
      shapeRendering="crispEdges"
      className="hs-ct-card-back-svg"
      data-back-pattern="arcade_cabinet"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="60" height="86" rx="0" fill="var(--hs-ct-back-pattern, #1A1D38)" />

      {/* Subtle horizontal CRT scanlines */}
      <g fill="var(--hs-ct-back-accent, #4CE0FF)" opacity="0.09">
        {SCANLINE_ROWS.map((y) => (
          <rect key={y} x="4" y={y} width="56" height="1" />
        ))}
      </g>

      {/* Stepped pixel border & corner brackets */}
      <rect
        x="4"
        y="4"
        width="56"
        height="82"
        fill="none"
        stroke="var(--hs-ct-back-border, #3D4775)"
        strokeWidth="1.5"
      />
      <g fill="var(--hs-ct-back-accent, #4CE0FF)">
        <rect x="6" y="6" width="10" height="2" />
        <rect x="6" y="8" width="2" height="8" />
        <rect x="48" y="6" width="10" height="2" />
        <rect x="56" y="8" width="2" height="8" />
        <rect x="6" y="82" width="10" height="2" />
        <rect x="6" y="74" width="2" height="8" />
        <rect x="48" y="82" width="10" height="2" />
        <rect x="56" y="74" width="2" height="8" />
      </g>
      <g fill="var(--hs-ct-back-secondary, #FFD23F)">
        <rect x="10" y="10" width="4" height="2" />
        <rect x="10" y="12" width="2" height="2" />
        <rect x="50" y="10" width="4" height="2" />
        <rect x="52" y="12" width="2" height="2" />
        <rect x="10" y="78" width="4" height="2" />
        <rect x="10" y="76" width="2" height="2" />
        <rect x="50" y="78" width="4" height="2" />
        <rect x="52" y="76" width="2" height="2" />
      </g>

      {/* Centered glowing 8-bit emblem */}
      <g fill="var(--hs-ct-back-accent, #4CE0FF)" opacity="0.22">
        <rect x="24" y="25" width="16" height="40" />
        <rect x="18" y="31" width="28" height="28" />
        <rect x="14" y="37" width="36" height="16" />
      </g>
      <g fill="var(--hs-ct-back-accent, #4CE0FF)">
        <rect x="30" y="24" width="4" height="4" />
        <rect x="26" y="28" width="12" height="4" />
        <rect x="22" y="32" width="20" height="4" />
        <rect x="18" y="36" width="28" height="18" />
        <rect x="22" y="54" width="20" height="4" />
        <rect x="26" y="58" width="12" height="4" />
        <rect x="30" y="62" width="4" height="4" />
      </g>
      <g fill="var(--hs-ct-back-pattern, #1A1D38)">
        <rect x="24" y="36" width="16" height="18" />
        <rect x="28" y="32" width="8" height="26" />
      </g>
      <g fill="var(--hs-ct-back-secondary, #FFD23F)">
        <rect x="30" y="35" width="4" height="20" />
        <rect x="22" y="43" width="20" height="4" />
      </g>
      <rect x="29" y="42" width="6" height="6" fill="var(--hs-ct-back-highlight, #FF4D79)" />
      <rect x="31" y="44" width="2" height="2" fill="var(--hs-ct-back-secondary, #FFD23F)" />
    </svg>
  );
}

export const RETRO_ARCADE_DECK: CardDeckDefinition = {
  id: 'retro_arcade',
  name: 'Retro Arcade',
  description:
    'Dark CRT cabinet faces with crisp 8-bit pixel pips, arcade sprites, and neon scanline backs.',
  tags: ['retro', 'pixel', 'dark-table'],
  defaultBack: 'arcade_cabinet',
  palette: {
    faceBg: '#14172A',
    faceBorder: '#3D4775',
    redSuit: '#FF4D79',
    blackSuit: '#4CE0FF',
    fourColorDiamond: '#60a5fa',
    fourColorClub: '#34d399',
    goldAccent: '#FFD23F',
    goldSoft: 'rgba(255, 210, 63, 0.16)',
    frameStroke: 'rgba(76, 224, 255, 0.36)',
    cornerFont: 'var(--hs-font-mono)',
  },
  renderSuitPip: renderPixelSuitPip,
  renderCourtArt: renderRetroCourtSvg,
  renderJokerArt: renderPixelJokerSvg,
  renderCardBack: (pattern: CardBackId) =>
    pattern === 'arcade_cabinet' ? renderArcadeCabinetBack() : renderSharedCardBack(pattern),
};
