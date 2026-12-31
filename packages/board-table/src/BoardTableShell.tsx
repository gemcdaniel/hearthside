import {
  EXPRESSION_FRAME_INDEX,
  getCharacterById,
  HowToPlayDrawer,
  SeatAnchoredBanter,
  type BanterMessage,
  type CharacterId,
  type Expression,
  type HowToPlayContent,
  type TableAudioQuickControls,
} from '@hearthside/card-table';
import { Avatar } from '@hearthside/ui';
import { useState, type ReactNode } from 'react';
import './board-table.css';

const DIFFICULTY_LABELS: Readonly<Record<string, string>> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export interface BoardOpponentInfo {
  readonly seatIndex: number;
  readonly kind: 'human' | 'cpu';
  readonly displayName: string;
  readonly characterId?: CharacterId;
  readonly difficulty?: string;
  readonly expression?: Expression;
  readonly isActiveTurn?: boolean;
  readonly statusLabel?: string;
  readonly scoreLabel?: string;
  readonly connected?: boolean;
  readonly canHostTakeover?: boolean;
}

export interface BoardTableShellProps {
  readonly ariaLabel: string;
  readonly title: string;
  readonly turnLabel: string;
  readonly opponent: BoardOpponentInfo;
  readonly playerStatus?: ReactNode;
  readonly activeBanter?: BanterMessage | null;
  readonly speakingSeatIndex?: number | null;
  readonly isVoicePlaying?: boolean;
  readonly captionsEnabled?: boolean;
  readonly cpuBanterEnabled?: boolean;
  readonly howToPlay?: HowToPlayContent;
  readonly audioControls?: TableAudioQuickControls;
  readonly systemNotice?: string | null;
  readonly banner?: string | null;
  readonly canUndo?: boolean;
  readonly onUndo?: () => void;
  readonly onNewGame?: () => void;
  readonly newGameLabel?: string;
  readonly onExit: () => void;
  readonly onHostTakeoverSeat?: (seatIndex: number) => void;
  readonly onDismissBanter?: (id: string) => void;
  readonly children: ReactNode;
}

export function BoardTableShell({
  ariaLabel,
  title,
  turnLabel,
  opponent,
  playerStatus,
  activeBanter,
  speakingSeatIndex,
  isVoicePlaying = false,
  captionsEnabled = true,
  cpuBanterEnabled = true,
  howToPlay,
  audioControls,
  systemNotice,
  banner,
  canUndo = false,
  onUndo,
  onNewGame,
  newGameLabel = 'New Game',
  onExit,
  onHostTakeoverSeat,
  onDismissBanter,
  children,
}: BoardTableShellProps) {
  const [howToOpen, setHowToOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [opponentBarEl, setOpponentBarEl] = useState<HTMLDivElement | null>(null);
  const showBanter =
    Boolean(cpuBanterEnabled && captionsEnabled && activeBanter) &&
    activeBanter?.seatIndex === opponent.seatIndex;
  const isSpeaking =
    speakingSeatIndex !== null &&
    speakingSeatIndex !== undefined &&
    speakingSeatIndex === opponent.seatIndex;

  return (
    <section className="hs-bt-shell" aria-label={ariaLabel}>
      <header className="hs-bt-header">
        <div className="hs-bt-header-left">
          <button type="button" className="hs-bt-btn" onClick={onExit}>
            Exit
          </button>
          <h1 className="hs-bt-title">{title}</h1>
        </div>

        <div className="hs-bt-header-right">
          <span className="hs-bt-pill hs-bt-pill-accent">{turnLabel}</span>
          {howToPlay ? (
            <button
              type="button"
              className="hs-bt-btn"
              aria-label="How to play"
              onClick={() => setHowToOpen(true)}
            >
              ?
            </button>
          ) : null}
          {audioControls ? (
            <div className="hs-bt-audio-wrap">
              <button
                type="button"
                className="hs-bt-btn"
                aria-label="Audio settings"
                aria-expanded={audioOpen}
                onClick={() => setAudioOpen((v) => !v)}
              >
                Audio
              </button>
              {audioOpen ? (
                <div className="hs-bt-audio-popover" role="dialog" aria-label="Table audio">
                  <div className="hs-bt-audio-row">
                    <span>Sound FX</span>
                    <button
                      type="button"
                      className="hs-bt-btn"
                      aria-pressed={audioControls.sfxEnabled}
                      onClick={audioControls.onToggleSfx}
                    >
                      {audioControls.sfxEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                  <div className="hs-bt-audio-row">
                    <span>Music</span>
                    <button
                      type="button"
                      className="hs-bt-btn"
                      aria-pressed={audioControls.musicEnabled}
                      onClick={audioControls.onToggleMusic}
                    >
                      {audioControls.musicEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                  {audioControls.onToggleVoice ? (
                    <div className="hs-bt-audio-row">
                      <span>Voices</span>
                      <button
                        type="button"
                        className="hs-bt-btn"
                        aria-pressed={Boolean(audioControls.voiceEnabled)}
                        onClick={audioControls.onToggleVoice}
                      >
                        {audioControls.voiceEnabled ? 'On' : 'Off'}
                      </button>
                    </div>
                  ) : null}
                  {audioControls.onToggleCaptions ? (
                    <div className="hs-bt-audio-row">
                      <span>Captions</span>
                      <button
                        type="button"
                        className="hs-bt-btn"
                        aria-pressed={Boolean(audioControls.captionsEnabled)}
                        onClick={audioControls.onToggleCaptions}
                      >
                        {audioControls.captionsEnabled ? 'On' : 'Off'}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      <div
        ref={setOpponentBarEl}
        className="hs-bt-opponent-bar"
        role="group"
        aria-label={`Opponent: ${opponent.displayName}`}
        data-active={opponent.isActiveTurn ? 'true' : 'false'}
      >
        {(() => {
          const cpuMeta =
            opponent.kind === 'cpu' && opponent.characterId
              ? getCharacterById(opponent.characterId)
              : null;
          const expression =
            showBanter && activeBanter
              ? activeBanter.expression
              : (opponent.expression ?? (opponent.isActiveTurn ? 'thinking' : 'idle'));
          const frameIndex = EXPRESSION_FRAME_INDEX[expression];
          const diffLabel =
            opponent.kind === 'cpu'
              ? ((opponent.difficulty ? DIFFICULTY_LABELS[opponent.difficulty] : undefined) ??
                'CPU')
              : opponent.connected === false
                ? 'Disconnected'
                : 'Family';
          const centerStatus =
            opponent.statusLabel ??
            (opponent.isActiveTurn && opponent.kind === 'cpu' ? 'Thinking…' : null);

          return (
            <>
              <div className="hs-bt-opponent-id">
                {cpuMeta ? (
                  <div className="hs-bt-opponent-avatar">
                    <div
                      className="hs-bt-opponent-sprite"
                      role="img"
                      aria-label={`${opponent.displayName} (${expression})`}
                      data-character-id={cpuMeta.id}
                      data-expression={expression}
                      data-speaking={isSpeaking ? 'true' : undefined}
                      style={{
                        backgroundImage: `url(${cpuMeta.spriteUrl})`,
                        backgroundPosition: `${frameIndex * 25}% 8%`,
                      }}
                    />
                  </div>
                ) : (
                  <div className="hs-bt-opponent-avatar-fallback">
                    <Avatar name={opponent.displayName} size="sm" />
                  </div>
                )}
                <div className="hs-bt-opponent-meta">
                  <span className="hs-bt-opponent-name">{opponent.displayName}</span>
                  <span className="hs-bt-opponent-diff">{diffLabel}</span>
                </div>
              </div>

              <div className="hs-bt-opponent-center">
                {centerStatus ? (
                  <span className="hs-bt-opponent-status">{centerStatus}</span>
                ) : null}
              </div>

              <div className="hs-bt-opponent-right">
                {opponent.scoreLabel ? (
                  <span className="hs-bt-pill">{opponent.scoreLabel}</span>
                ) : null}
                {opponent.canHostTakeover && onHostTakeoverSeat ? (
                  <button
                    type="button"
                    className="hs-bt-btn"
                    onClick={() => onHostTakeoverSeat(opponent.seatIndex)}
                  >
                    Use CPU
                  </button>
                ) : null}
              </div>
            </>
          );
        })()}
      </div>

      {showBanter && activeBanter ? (
        <SeatAnchoredBanter
          anchorEl={opponentBarEl}
          message={activeBanter}
          enabled={cpuBanterEnabled}
          captionsEnabled={captionsEnabled}
          isVoicePlaying={isVoicePlaying && isSpeaking}
          preferredSide="left"
          testId="banter-overlay"
          onDismiss={onDismissBanter}
        />
      ) : null}

      <div className="hs-bt-stage">
        {systemNotice ? (
          <p className="hs-bt-notice hs-bt-system-toast" role="status">
            {systemNotice}
          </p>
        ) : null}
        {children}
      </div>

      <div className="hs-bt-banner-slot">
        {banner ? (
          <p className="hs-bt-notice" role="status">
            {banner}
          </p>
        ) : null}
      </div>

      <footer className="hs-bt-footer">
        <div className="hs-bt-footer-status">{playerStatus}</div>
        <div className="hs-bt-footer-actions">
          {onUndo ? (
            <button type="button" className="hs-bt-btn" disabled={!canUndo} onClick={onUndo}>
              Undo
            </button>
          ) : null}
          {onNewGame ? (
            <button type="button" className="hs-bt-btn hs-bt-btn-primary" onClick={onNewGame}>
              {newGameLabel}
            </button>
          ) : null}
        </div>
      </footer>

      {howToPlay ? (
        <HowToPlayDrawer open={howToOpen} content={howToPlay} onClose={() => setHowToOpen(false)} />
      ) : null}
    </section>
  );
}
