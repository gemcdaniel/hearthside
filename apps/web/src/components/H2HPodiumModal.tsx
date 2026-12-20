import {
  formatRoomCodeDisplay,
  isAvatarId,
  isProfileAccentId,
  type RoomConnectionStatus,
  type RoomPlayerSnapshot,
  type RoomSnapshot,
} from '@hearthside/game-core';
import { useFocusTrap } from '@hearthside/ui';
import { useId, useRef } from 'react';
import { ProfileAvatar } from './ProfileAvatar';

export interface H2HPodiumModalProps {
  readonly open: boolean;
  readonly room: RoomSnapshot;
  readonly localRemoteProfileId: string;
  readonly connectionStatus: RoomConnectionStatus;
  readonly onRematch: () => void;
  readonly onLeaveToPlay: () => void;
}

function formatMMSS(elapsedMs?: number): string {
  if (elapsedMs === undefined || !Number.isFinite(elapsedMs)) {
    return '00:00';
  }
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function compareStandings(a: RoomPlayerSnapshot, b: RoomPlayerSnapshot): number {
  const rankA = a.status === 'finished' && a.rank !== undefined ? a.rank : Number.MAX_SAFE_INTEGER;
  const rankB = b.status === 'finished' && b.rank !== undefined ? b.rank : Number.MAX_SAFE_INTEGER;
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  if (a.status !== b.status) {
    if (a.status === 'dnf') return b.status === 'forfeited' ? -1 : 1;
    if (b.status === 'dnf') return a.status === 'forfeited' ? 1 : -1;
    if (a.status === 'active') return -1;
    if (b.status === 'active') return 1;
  }
  if ((b.score ?? 0) !== (a.score ?? 0)) {
    return (b.score ?? 0) - (a.score ?? 0);
  }
  if ((b.wordsFound ?? 0) !== (a.wordsFound ?? 0)) {
    return (b.wordsFound ?? 0) - (a.wordsFound ?? 0);
  }
  if (b.progress !== a.progress) {
    return b.progress - a.progress;
  }
  return a.nickname.localeCompare(b.nickname);
}

export function H2HPodiumModal({
  open,
  room,
  localRemoteProfileId,
  connectionStatus,
  onRematch,
  onLeaveToPlay,
}: H2HPodiumModalProps) {
  const modalRef = useRef<HTMLElement>(null);
  const titleId = useId();

  useFocusTrap(modalRef, {
    active: open,
    onEscape: onLeaveToPlay,
  });

  if (!open) {
    return null;
  }

  const ordered = [...room.players].sort(compareStandings);
  const isHost = room.hostProfileId === localRemoteProfileId;
  const localPlayer = room.players.find((p) => p.profileId === localRemoteProfileId);
  const matchFinished = room.state === 'finished';
  const isWordtiles = room.gameId === 'wordtiles';
  const isWordsearch = room.gameId === 'wordsearch';
  const isLettergrid = room.gameId === 'lettergrid';
  const isNonograms = room.gameId === 'nonograms';
  const isClearings = room.gameId === 'clearings';
  const isCrowns = room.gameId === 'crowns';
  const revealedTargets = room.myWordtiles?.targets ?? [];
  const totalWords = room.wordsearchPuzzle?.words.length ?? 0;
  const lgBreakdown = room.lettergridBreakdown;
  const ngPuzzle = room.nonogramsPuzzle;

  return (
    <div className="hs-modal-backdrop" role="presentation">
      <section
        ref={modalRef}
        className="hs-modal hs-h2h-podium-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="hs-h2h-podium-body">
          <p className="hs-eyebrow hs-tabular">Room {formatRoomCodeDisplay(room.code)}</p>
          <h2 id={titleId} className="hs-section-title">
            {matchFinished
              ? 'Race Results'
              : localPlayer?.status === 'dnf'
                ? isClearings
                  ? 'Hit a Mine'
                  : 'Out of Guesses'
                : isWordtiles
                  ? 'Word Solved!'
                  : isLettergrid
                    ? 'Submitted!'
                    : isClearings
                      ? 'Clearing Complete!'
                      : isCrowns
                        ? 'All Crowns Placed!'
                        : 'Puzzle Solved!'}
          </h2>
          <p className="hs-card-desc">
            {isWordtiles
              ? `${room.wordtilesMode ?? '5-letter'} · ${room.hardMode ? 'Hard Mode' : 'Standard'}`
              : isWordsearch
                ? `${room.difficulty.slice(0, 1).toUpperCase() + room.difficulty.slice(1)}${room.wordsearchPuzzle?.themeName ? ` · ${room.wordsearchPuzzle.themeName}` : ''}`
                : isLettergrid
                  ? `${room.difficulty === 'hard' ? 'Hard 5×5 · 3m' : 'Easy 4×4 · 2m'}`
                  : isNonograms
                    ? `${room.difficulty === 'easy' ? 'Easy 5×5' : room.difficulty === 'hard' ? 'Hard 15×15' : 'Medium 10×10'}${ngPuzzle?.title ? ` · ${ngPuzzle.title}` : ''}`
                    : isClearings
                      ? `${room.difficulty === 'easy' ? 'Easy 8×8' : room.difficulty === 'hard' ? 'Hard 16×16' : 'Medium 12×12'}`
                      : isCrowns
                        ? `${room.difficulty === 'easy' ? 'Easy 6×6' : room.difficulty === 'hard' ? 'Hard 10×10' : 'Medium 8×8'}`
                        : `${room.difficulty.slice(0, 1).toUpperCase() + room.difficulty.slice(1)} · ${room.hintsAllowed ? 'Hints Allowed' : 'No Hints'}`}
          </p>

          {isNonograms &&
          ngPuzzle?.solution &&
          ngPuzzle.solution.length === ngPuzzle.size * ngPuzzle.size ? (
            <div
              className="hs-ng-reveal-frame"
              role="img"
              aria-label={
                ngPuzzle.title
                  ? `Completed pixel art picture: ${ngPuzzle.title}`
                  : 'Completed pixel art picture'
              }
              style={{
                width: 'min(10rem, 42vw)',
                aspectRatio: '1 / 1',
                margin: '0 auto',
                padding: '0.5rem',
                borderRadius: 'var(--hs-radius-md)',
                background: 'var(--hs-surface-sunken)',
                border: '1px solid var(--hs-border)',
              }}
            >
              <svg
                viewBox={`0 0 ${ngPuzzle.size} ${ngPuzzle.size}`}
                style={{ width: '100%', height: '100%', display: 'block' }}
                shapeRendering="crispEdges"
              >
                {ngPuzzle.solution.map((filled, idx) => {
                  if (!filled) {
                    return null;
                  }
                  const r = Math.floor(idx / ngPuzzle.size);
                  const c = idx % ngPuzzle.size;
                  return (
                    <rect
                      key={idx}
                      x={c}
                      y={r}
                      width={1}
                      height={1}
                      style={{ fill: 'var(--hs-ng-cell-filled)' }}
                    />
                  );
                })}
              </svg>
            </div>
          ) : null}

          {isWordtiles && revealedTargets.length > 0 ? (
            <div className="hs-h2h-targets-reveal" aria-label="Target word">
              <span className="hs-field-label">
                {revealedTargets.length > 1 ? 'Words' : 'Word'}
              </span>
              <span className="hs-h2h-targets-text hs-tabular">{revealedTargets.join(' · ')}</span>
            </div>
          ) : null}

          <ol className="hs-h2h-podium-list" aria-label="Standings">
            {ordered.map((player) => {
              const avatarId = isAvatarId(player.avatarId) ? player.avatarId : 'fox';
              const accentColor = isProfileAccentId(player.accentColor)
                ? player.accentColor
                : 'terracotta';
              const isSelf = player.profileId === localRemoteProfileId;
              return (
                <li
                  key={player.profileId}
                  className="hs-h2h-podium-row"
                  data-self={isSelf ? 'true' : 'false'}
                >
                  <div className="hs-h2h-podium-left">
                    <span
                      className="hs-badge hs-tabular"
                      data-tone={player.rank === 1 ? 'success' : 'neutral'}
                    >
                      {player.status === 'finished' && player.rank !== undefined
                        ? `#${player.rank}`
                        : player.status === 'dnf'
                          ? 'DNF'
                          : player.status === 'forfeited'
                            ? '—'
                            : '•••'}
                    </span>
                    <ProfileAvatar
                      avatarId={avatarId}
                      accentColor={accentColor}
                      avatarUrl={player.avatarUrl}
                      avatarSource={player.avatarUrl ? 'google' : 'preset'}
                      name={player.nickname}
                      size="sm"
                    />
                    <span className="hs-h2h-podium-name">
                      {player.nickname}
                      {isSelf ? ' (You)' : ''}
                    </span>
                  </div>
                  <span className="hs-h2h-podium-time hs-tabular">
                    {player.status === 'finished'
                      ? isWordtiles
                        ? `${player.guessesUsed ?? 0}/${player.maxGuesses ?? room.wordtilesPuzzle?.maxGuesses ?? 6} · ${formatMMSS(player.elapsedMs)}`
                        : isLettergrid
                          ? `${player.score ?? 0} pts · ${player.wordsFound ?? 0}w`
                          : formatMMSS(player.elapsedMs)
                      : player.status === 'dnf'
                        ? `DNF (${player.guessesUsed ?? 0}/${player.maxGuesses ?? room.wordtilesPuzzle?.maxGuesses ?? 6})`
                        : player.status === 'forfeited'
                          ? 'Left race'
                          : isWordtiles
                            ? `Racing… (${player.guessesUsed ?? 0}/${player.maxGuesses ?? room.wordtilesPuzzle?.maxGuesses ?? 6})`
                            : isWordsearch && totalWords > 0
                              ? `Racing… (${player.foundCount ?? 0}/${player.totalWords ?? totalWords})`
                              : isLettergrid
                                ? `Racing… (${player.score ?? 0} pts · ${player.wordsFound ?? 0}w)`
                                : `Racing… (${player.progress}%)`}
                  </span>
                </li>
              );
            })}
          </ol>

          {isLettergrid && matchFinished && lgBreakdown ? (
            <section
              className="hs-h2h-lg-breakdown"
              aria-label="Unique and Shared Words Breakdown"
              tabIndex={0}
              style={{
                boxSizing: 'border-box',
                width: '100%',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
                padding: '0.75rem',
                borderRadius: 'var(--hs-radius-md)',
                background: 'var(--hs-surface-sunken)',
                border: '1px solid var(--hs-border)',
                maxHeight: '14rem',
                overflowY: 'auto',
              }}
            >
              <p className="hs-field-label" style={{ margin: 0 }}>
                Words Breakdown ({lgBreakdown.totalPossibleWords} possible)
              </p>
              {lgBreakdown.players.map((pb) => (
                <div
                  key={pb.profileId}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}
                >
                  <strong style={{ fontSize: '0.85rem', color: 'var(--hs-text)' }}>
                    {pb.nickname} — {pb.uniqueWords.length} unique, {pb.sharedWords.length} shared
                  </strong>
                  {pb.uniqueWords.length > 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--hs-text-muted)' }}>
                      Unique: {pb.uniqueWords.map((w) => `${w.word} (+${w.score})`).join(', ')}
                    </span>
                  ) : null}
                </div>
              ))}
              {lgBreakdown.topMissedWords.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <strong style={{ fontSize: '0.82rem', color: 'var(--hs-text-muted)' }}>
                    Top Missed
                  </strong>
                  <span style={{ fontSize: '0.8rem', color: 'var(--hs-text-muted)' }}>
                    {lgBreakdown.topMissedWords.map((w) => `${w.word} (+${w.score})`).join(', ')}
                  </span>
                </div>
              ) : null}
            </section>
          ) : null}

          {connectionStatus === 'reconnecting' ? (
            <p className="hs-card-desc" role="status">
              Reconnecting for live standings…
            </p>
          ) : connectionStatus === 'disconnected' ? (
            <p className="hs-card-desc" role="status">
              Disconnected from live room.
            </p>
          ) : !matchFinished && localPlayer?.status === 'finished' ? (
            <p className="hs-card-desc" role="status">
              Waiting for other racers to finish…
            </p>
          ) : matchFinished && !isHost ? (
            <p className="hs-card-desc" role="status">
              Waiting for host to start a rematch…
            </p>
          ) : null}

          <div className="hs-btn-group">
            {isHost && matchFinished ? (
              <button
                type="button"
                className="hs-btn hs-btn-primary"
                disabled={connectionStatus !== 'connected'}
                onClick={onRematch}
              >
                Rematch
              </button>
            ) : null}
            <button type="button" className="hs-btn hs-btn-secondary" onClick={onLeaveToPlay}>
              Back to Play
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
