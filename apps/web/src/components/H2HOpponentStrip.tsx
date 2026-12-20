import {
  formatRoomCodeDisplay,
  isAvatarId,
  isProfileAccentId,
  type RoomConnectionStatus,
  type RoomErrorPayload,
  type RoomSnapshot,
} from '@hearthside/game-core';
import { ProfileAvatar } from './ProfileAvatar';

export interface H2HOpponentStripProps {
  readonly room: RoomSnapshot;
  readonly localRemoteProfileId: string;
  readonly connectionStatus: RoomConnectionStatus;
  readonly lastError?: RoomErrorPayload | null;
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

export function H2HOpponentStrip({
  room,
  localRemoteProfileId,
  connectionStatus,
  lastError,
}: H2HOpponentStripProps) {
  const opponents = room.players.filter((p) => p.profileId !== localRemoteProfileId);

  return (
    <section
      className="hs-h2h-strip"
      aria-label="Live Opponent Progress"
      data-testid="h2h-opponent-strip"
    >
      <div className="hs-h2h-strip-meta">
        <span className="hs-badge hs-tabular">{formatRoomCodeDisplay(room.code)}</span>
        {connectionStatus === 'reconnecting' || connectionStatus === 'connecting' ? (
          <span className="hs-badge" data-tone="warning" role="status">
            Reconnecting…
          </span>
        ) : connectionStatus === 'disconnected' ? (
          <span className="hs-badge" data-tone="warning" role="status">
            Disconnected
          </span>
        ) : lastError ? (
          <span className="hs-badge" data-tone="warning" role="status">
            {lastError.message}
          </span>
        ) : null}
      </div>

      <div className="hs-h2h-strip-opponents">
        {opponents.map((opponent) => {
          const avatarId = isAvatarId(opponent.avatarId) ? opponent.avatarId : 'fox';
          const accentColor = isProfileAccentId(opponent.accentColor)
            ? opponent.accentColor
            : 'terracotta';
          const pct = Math.max(0, Math.min(100, opponent.progress));
          const isWordtiles = room.gameId === 'wordtiles';
          const isWordsearch = room.gameId === 'wordsearch';
          const isLettergrid = room.gameId === 'lettergrid';
          const isClearings = room.gameId === 'clearings';
          const isCrowns = room.gameId === 'crowns';
          const maxG = opponent.maxGuesses ?? room.wordtilesPuzzle?.maxGuesses ?? 6;
          const usedG = opponent.guessesUsed ?? 0;
          const totalWords = opponent.totalWords ?? room.wordsearchPuzzle?.words.length ?? 0;
          const foundWords = opponent.foundCount ?? 0;
          const lgScore = opponent.score ?? 0;
          const lgWords = opponent.wordsFound ?? 0;

          let statText = `${pct}%`;
          if (opponent.status === 'finished' && opponent.rank !== undefined) {
            statText = isWordtiles
              ? `#${opponent.rank} · ${usedG}/${maxG}`
              : isLettergrid
                ? `#${opponent.rank} · ${lgScore} pts`
                : `#${opponent.rank} · ${formatMMSS(opponent.elapsedMs)}`;
          } else if (opponent.status === 'dnf') {
            statText = isClearings ? 'DNF · Hit mine' : `DNF · ${usedG}/${maxG}`;
          } else if (opponent.status === 'forfeited') {
            statText = 'Left';
          } else if (!opponent.connected) {
            statText = 'Offline';
          } else if (isWordtiles) {
            statText = `${usedG}/${maxG}`;
          } else if (isWordsearch && totalWords > 0) {
            statText = `${foundWords}/${totalWords} words`;
          } else if (isLettergrid) {
            statText = `${lgScore} pts · ${lgWords}w`;
          } else if (isCrowns && (room.crownsPuzzle?.size ?? 0) > 0) {
            statText = `${foundWords}/${room.crownsPuzzle!.size} crowns`;
          }

          return (
            <div key={opponent.profileId} className="hs-h2h-opponent-chip">
              <ProfileAvatar
                avatarId={avatarId}
                accentColor={accentColor}
                avatarUrl={opponent.avatarUrl}
                avatarSource={opponent.avatarUrl ? 'google' : 'preset'}
                name={opponent.nickname}
                size="sm"
              />
              <div className="hs-h2h-opponent-info">
                <div className="hs-h2h-opponent-head">
                  <span className="hs-h2h-opponent-name">{opponent.nickname}</span>
                  <span className="hs-h2h-opponent-stat hs-tabular">{statText}</span>
                </div>
                {isWordtiles ? (
                  <div
                    className="hs-h2h-pip-grid"
                    role="img"
                    aria-label={`${opponent.nickname}: ${usedG} of ${maxG} guesses`}
                  >
                    {(opponent.pips ?? []).map((row, rowIdx) => (
                      <div key={rowIdx} className="hs-h2h-pip-row">
                        {row.map((st, colIdx) => (
                          <span key={colIdx} className="hs-h2h-pip" data-state={st} />
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className="hs-h2h-progress-track"
                    role="progressbar"
                    aria-label={`${opponent.nickname} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                  >
                    <div
                      className="hs-h2h-progress-fill"
                      data-finished={opponent.status === 'finished' ? 'true' : 'false'}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
