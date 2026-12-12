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
          return (
            <div key={opponent.profileId} className="hs-h2h-opponent-chip">
              <ProfileAvatar avatarId={avatarId} accentColor={accentColor} size="sm" />
              <div className="hs-h2h-opponent-info">
                <div className="hs-h2h-opponent-head">
                  <span className="hs-h2h-opponent-name">{opponent.nickname}</span>
                  <span className="hs-h2h-opponent-stat hs-tabular">
                    {opponent.status === 'finished' && opponent.rank !== undefined
                      ? `#${opponent.rank} · ${formatMMSS(opponent.elapsedMs)}`
                      : opponent.status === 'forfeited'
                        ? 'Left'
                        : !opponent.connected
                          ? 'Offline'
                          : `${pct}%`}
                  </span>
                </div>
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
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
