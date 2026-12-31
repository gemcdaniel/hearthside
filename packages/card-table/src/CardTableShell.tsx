import type { CardBackId, CardFaceStyleId, TableThemeId } from '@hearthside/ui';
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { CardFlightLayer } from './animations/CardFlightLayer';
import type { CardChoreographyController } from './animations/types';
import { BanterBubble } from './BanterBubble';
import { CharacterPortrait } from './CharacterPortrait';
import { HowToPlayDrawer, type HowToPlayContent } from './HowToPlayDrawer';
import { LastTrickPopover, type LastTrickData } from './LastTrickPopover';
import { OpponentCardFan } from './OpponentCardFan';
import type { BanterMessage, SeatDisplayInfo } from './types';

export interface TableAudioQuickControls {
  readonly sfxEnabled: boolean;
  readonly musicEnabled: boolean;
  readonly voiceEnabled?: boolean;
  readonly captionsEnabled?: boolean;
  readonly onToggleSfx: () => void;
  readonly onToggleMusic: () => void;
  readonly onToggleVoice?: () => void;
  readonly onToggleCaptions?: () => void;
}

export interface CardTableShellProps {
  readonly header?: ReactNode;
  readonly opponents: readonly SeatDisplayInfo[];
  readonly activeBanter?: BanterMessage | null;
  readonly speakingSeatIndex?: number | null;
  readonly isVoicePlaying?: boolean;
  readonly captionsEnabled?: boolean;
  readonly cpuBanterEnabled?: boolean;
  readonly cardBack?: CardBackId;
  readonly tableTheme?: TableThemeId;
  readonly faceStyle?: CardFaceStyleId;
  readonly howToPlay?: HowToPlayContent;
  readonly lastTrick?: LastTrickData | null;
  readonly choreography?: CardChoreographyController;
  readonly audioControls?: TableAudioQuickControls;
  readonly systemNotice?: string | null;
  readonly onHostTakeoverSeat?: (seatIndex: number) => void;
  readonly onDismissBanter?: (messageId: string) => void;
  readonly centerContent: ReactNode;
  readonly hand?: ReactNode;
  readonly footer?: ReactNode;
  readonly ariaLabel?: string;
  readonly className?: string;
}

type CompassPosition = 'north' | 'west' | 'east';

function getOpponentPlacement(
  totalOpponents: number,
  index: number,
): { position: CompassPosition; banterPlacement: 'bottom' | 'left' | 'right' } {
  if (totalOpponents <= 1) {
    return { position: 'north', banterPlacement: 'bottom' };
  }
  if (totalOpponents === 2) {
    return index === 0
      ? { position: 'west', banterPlacement: 'right' }
      : { position: 'east', banterPlacement: 'left' };
  }
  if (index === 0) {
    return { position: 'west', banterPlacement: 'right' };
  }
  if (index === 1) {
    return { position: 'north', banterPlacement: 'bottom' };
  }
  return { position: 'east', banterPlacement: 'left' };
}

interface ComputedBanterOverlay {
  readonly style: CSSProperties | undefined;
  readonly tail: 'top' | 'left' | 'right' | 'none';
  readonly fallbackClass: string;
}

export function CardTableShell({
  header,
  opponents,
  activeBanter = null,
  speakingSeatIndex = null,
  isVoicePlaying = false,
  captionsEnabled = true,
  cpuBanterEnabled = true,
  cardBack,
  tableTheme,
  faceStyle,
  howToPlay,
  lastTrick,
  choreography,
  audioControls,
  systemNotice = null,
  onHostTakeoverSeat,
  onDismissBanter,
  centerContent,
  hand,
  footer,
  ariaLabel = 'Card table',
  className,
}: CardTableShellProps) {
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const seatSlotRefs = useRef<Partial<Record<CompassPosition, HTMLDivElement | null>>>({});
  const banterLayerRef = useRef<HTMLDivElement | null>(null);
  const [banterOverlay, setBanterOverlay] = useState<ComputedBanterOverlay>({
    style: undefined,
    tail: 'top',
    fallbackClass: 'hs-ct-banter-pos-north',
  });
  const visibleOpponents = opponents.slice(0, 3);
  const classes = ['hs-ct-shell', className].filter(Boolean).join(' ');

  let northSeat: SeatDisplayInfo | null = null;
  let westSeat: SeatDisplayInfo | null = null;
  let eastSeat: SeatDisplayInfo | null = null;
  let activeBanterPosition: CompassPosition | null = null;

  visibleOpponents.forEach((seat, idx) => {
    const { position } = getOpponentPlacement(visibleOpponents.length, idx);
    if (position === 'north') northSeat = seat;
    if (position === 'west') westSeat = seat;
    if (position === 'east') eastSeat = seat;
    if (activeBanter && activeBanter.seatIndex === seat.seatIndex) {
      activeBanterPosition = position;
    }
  });

  const updateBanterPosition = useCallback(() => {
    if (!activeBanterPosition) {
      return;
    }
    const anchor = seatSlotRefs.current[activeBanterPosition];
    const fallbackClass = `hs-ct-banter-pos-${activeBanterPosition}`;
    if (!anchor) {
      setBanterOverlay({ style: undefined, tail: 'top', fallbackClass });
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setBanterOverlay({ style: undefined, tail: 'top', fallbackClass });
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxTop = Math.max(52, vh - 110);

    // Mobile & narrow tablet (<960px): globally clamp banter bubbles inside viewport
    // and aim the speech tail straight at the speaking portrait's horizontal center.
    if (vw < 960) {
      const top = Math.max(52, Math.min(rect.bottom + 8, maxTop));
      const bubbleEl = banterLayerRef.current?.querySelector<HTMLElement>('.hs-ct-banter');
      const bubbleWidth =
        bubbleEl && bubbleEl.getBoundingClientRect().width > 0
          ? Math.min(bubbleEl.getBoundingClientRect().width, Math.min(260, vw - 24))
          : Math.min(260, vw - 24);
      const bubbleLeft = (vw - bubbleWidth) / 2;
      const anchorCenterX = rect.left + rect.width / 2;
      const tailLeft = Math.round(
        Math.max(16, Math.min(anchorCenterX - bubbleLeft, Math.max(16, bubbleWidth - 16))),
      );
      setBanterOverlay({
        fallbackClass,
        tail: 'top',
        style: {
          top: `${Math.round(top)}px`,
          left: '50%',
          right: 'auto',
          transform: 'translateX(-50%)',
          maxWidth: 'min(260px, calc(100vw - 24px))',
          '--hs-ct-tail-left': `${tailLeft}px`,
        } as CSSProperties,
      });
      return;
    }

    // Desktop (>=960px): side-anchor North-seat banter beside the portrait so it never
    // drops down over center score pills, Cribbage pegboard, Euchre order-up, or Rummy piles.
    if (activeBanterPosition === 'north') {
      const left = Math.max(12, Math.min(rect.right + 12, vw - 276));
      const top = Math.max(52, Math.min(rect.top + 4, maxTop));
      setBanterOverlay({
        fallbackClass,
        tail: 'left',
        style: {
          top: `${Math.round(top)}px`,
          left: `${Math.round(left)}px`,
          right: 'auto',
          transform: 'none',
        } as CSSProperties,
      });
      return;
    }

    if (activeBanterPosition === 'west') {
      const left = Math.max(12, Math.min(rect.right + 10, vw - 272));
      const top = Math.max(52, Math.min(rect.top + 6, maxTop));
      setBanterOverlay({
        fallbackClass,
        tail: 'left',
        style: {
          top: `${Math.round(top)}px`,
          left: `${Math.round(left)}px`,
          right: 'auto',
          transform: 'none',
        } as CSSProperties,
      });
      return;
    }

    // east
    const right = Math.max(12, Math.min(vw - rect.left + 10, vw - 272));
    const top = Math.max(52, Math.min(rect.top + 6, maxTop));
    setBanterOverlay({
      fallbackClass,
      tail: 'right',
      style: {
        top: `${Math.round(top)}px`,
        right: `${Math.round(right)}px`,
        left: 'auto',
        transform: 'none',
      } as CSSProperties,
    });
  }, [activeBanterPosition]);

  useLayoutEffect(() => {
    updateBanterPosition();
    if (!activeBanterPosition) {
      return;
    }
    window.addEventListener('resize', updateBanterPosition);
    return () => window.removeEventListener('resize', updateBanterPosition);
  }, [activeBanterPosition, activeBanter?.id, visibleOpponents.length, updateBanterPosition]);

  function renderSeat(seat: SeatDisplayInfo | null, position: CompassPosition) {
    if (!seat) {
      return null;
    }
    const isSpeaking = speakingSeatIndex === seat.seatIndex;

    return (
      <div
        className={`hs-ct-opponent-slot hs-ct-opponent-${position}`}
        data-compass-seat={position}
        ref={(el) => {
          seatSlotRefs.current[position] = el;
          if (choreography) {
            choreography.registerAnchor(position, el);
          }
        }}
      >
        <CharacterPortrait
          seat={seat}
          size={visibleOpponents.length >= 3 ? 'sm' : 'md'}
          isSpeaking={isSpeaking}
        />
        {seat.canHostTakeover && onHostTakeoverSeat ? (
          <button
            type="button"
            className="hs-ct-takeover-btn"
            onClick={() => onHostTakeoverSeat(seat.seatIndex)}
          >
            Let CPU Take Over
          </button>
        ) : null}
        <OpponentCardFan count={seat.cardCount} orientation={position} cardBack={cardBack} />
      </div>
    );
  }

  return (
    <section
      className={classes}
      aria-label={ariaLabel}
      data-opponent-count={visibleOpponents.length}
      data-table-theme={tableTheme}
    >
      {header || audioControls || howToPlay || lastTrick ? (
        <header className="hs-ct-header">
          <div className="hs-ct-header-main">{header}</div>
          {audioControls || howToPlay || lastTrick ? (
            <div className="hs-ct-header-actions">
              {lastTrick && lastTrick.entries.length > 0 ? (
                <LastTrickPopover lastTrick={lastTrick} faceStyle={faceStyle} />
              ) : null}
              {howToPlay ? (
                <button
                  type="button"
                  className="hs-ct-header-tool-btn hs-ct-help-btn"
                  aria-label="How to play"
                  onClick={() => setHowToPlayOpen(true)}
                >
                  ?
                </button>
              ) : null}
              {audioControls ? (
                <div className="hs-ct-audio-anchor">
                  <button
                    type="button"
                    className="hs-ct-audio-btn"
                    aria-label="Audio settings"
                    aria-expanded={audioMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setAudioMenuOpen((open) => !open)}
                  >
                    {audioControls.sfxEnabled || audioControls.musicEnabled ? 'Audio' : 'Muted'}
                  </button>
                  {audioMenuOpen ? (
                    <div
                      className="hs-ct-audio-popover"
                      role="menu"
                      aria-label="Quick audio controls"
                    >
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={audioControls.sfxEnabled}
                        className="hs-ct-audio-item"
                        onClick={audioControls.onToggleSfx}
                      >
                        SFX: {audioControls.sfxEnabled ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={audioControls.musicEnabled}
                        className="hs-ct-audio-item"
                        onClick={audioControls.onToggleMusic}
                      >
                        Music: {audioControls.musicEnabled ? 'On' : 'Off'}
                      </button>
                      {audioControls.onToggleVoice ? (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={Boolean(audioControls.voiceEnabled)}
                          className="hs-ct-audio-item"
                          onClick={audioControls.onToggleVoice}
                        >
                          Voices: {audioControls.voiceEnabled ? 'On' : 'Off'}
                        </button>
                      ) : null}
                      {audioControls.onToggleCaptions ? (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={Boolean(audioControls.captionsEnabled)}
                          className="hs-ct-audio-item"
                          onClick={audioControls.onToggleCaptions}
                        >
                          Captions: {audioControls.captionsEnabled ? 'On' : 'Off'}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </header>
      ) : null}

      <div
        className={`hs-ct-table-surface hs-ct-compass-${visibleOpponents.length}`}
        data-compass-layout="true"
      >
        <span className="hs-ct-holiday-filigree hs-ct-filigree-tl" aria-hidden="true" />
        <span className="hs-ct-holiday-filigree hs-ct-filigree-tr" aria-hidden="true" />
        <span className="hs-ct-holiday-filigree hs-ct-filigree-bl" aria-hidden="true" />
        <span className="hs-ct-holiday-filigree hs-ct-filigree-br" aria-hidden="true" />

        {northSeat ? (
          <div className="hs-ct-compass-north" role="group" aria-label="North opponent">
            {renderSeat(northSeat, 'north')}
          </div>
        ) : null}

        {westSeat ? (
          <div className="hs-ct-compass-west" role="group" aria-label="West opponent">
            {renderSeat(westSeat, 'west')}
          </div>
        ) : null}

        <div
          className="hs-ct-center"
          ref={choreography ? (el) => choreography.registerAnchor('center', el) : undefined}
        >
          {centerContent}
        </div>

        {eastSeat ? (
          <div className="hs-ct-compass-east" role="group" aria-label="East opponent">
            {renderSeat(eastSeat, 'east')}
          </div>
        ) : null}
      </div>

      <div
        className="hs-ct-player-zone"
        data-compass-seat="south"
        ref={choreography ? (el) => choreography.registerAnchor('south', el) : undefined}
      >
        {footer ? <div className="hs-ct-footer">{footer}</div> : null}
        {hand ? <div className="hs-ct-hand-wrap">{hand}</div> : null}
      </div>

      {activeBanter && activeBanterPosition ? (
        <div
          className="hs-ct-banter-layer"
          data-testid="banter-overlay"
          data-anchor-seat={activeBanter.seatIndex}
          ref={banterLayerRef}
        >
          <BanterBubble
            message={activeBanter}
            enabled={cpuBanterEnabled}
            captionsEnabled={captionsEnabled}
            isVoicePlaying={isVoicePlaying}
            overlay
            tail={banterOverlay.tail}
            style={banterOverlay.style}
            className={banterOverlay.style ? undefined : banterOverlay.fallbackClass}
            onDismiss={onDismissBanter}
          />
        </div>
      ) : null}

      {systemNotice ? (
        <div className="hs-ct-system-notice" role="status" aria-live="polite">
          {systemNotice}
        </div>
      ) : null}

      {choreography ? (
        <CardFlightLayer flights={choreography.flights} isShuffling={choreography.isShuffling} />
      ) : null}

      {howToPlay ? (
        <HowToPlayDrawer
          open={howToPlayOpen}
          content={howToPlay}
          onClose={() => setHowToPlayOpen(false)}
        />
      ) : null}
    </section>
  );
}
