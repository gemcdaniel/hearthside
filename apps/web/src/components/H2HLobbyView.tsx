import {
  formatRoomCodeDisplay,
  isAvatarId,
  isProfileAccentId,
  type RoomConnectionStatus,
  type RoomDifficulty,
  type RoomErrorPayload,
  type RoomSnapshot,
  type RoomWordtilesMode,
} from '@hearthside/game-core';
import { WORDSEARCH_THEMES } from '@hearthside/game-wordsearch';
import { useEffect, useState } from 'react';
import { ProfileAvatar } from './ProfileAvatar';

export interface H2HLobbyViewProps {
  readonly roomCode: string;
  readonly room: RoomSnapshot | null;
  readonly localRemoteProfileId: string;
  readonly connectionStatus: RoomConnectionStatus;
  readonly lastError: RoomErrorPayload | null;
  readonly terminalError: RoomErrorPayload | null;
  readonly onSetReady: (ready: boolean) => void;
  readonly onUpdateSettings: (updates: {
    readonly difficulty?: RoomDifficulty;
    readonly hintsAllowed?: boolean;
    readonly wordtilesMode?: RoomWordtilesMode;
    readonly hardMode?: boolean;
    readonly wordsearchTheme?: string;
  }) => void;
  readonly onStartMatch: () => void;
  readonly onLeave: () => void;
}

const DIFFICULTIES: readonly { readonly id: RoomDifficulty; readonly label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

const WORDTILES_MODES: readonly { readonly id: RoomWordtilesMode; readonly label: string }[] = [
  { id: '4-letter', label: '4-Letter' },
  { id: '5-letter', label: '5-Letter' },
  { id: '6-letter', label: '6-Letter' },
  { id: 'quordle', label: 'Quordle' },
];

function formatWordtilesModeLabel(mode?: RoomWordtilesMode): string {
  switch (mode) {
    case '4-letter':
      return '4-Letter';
    case '5-letter':
      return '5-Letter';
    case '6-letter':
      return '6-Letter';
    case 'quordle':
      return 'Quordle';
    default:
      return '5-Letter';
  }
}

function formatDifficultyLabel(diff: RoomDifficulty): string {
  switch (diff) {
    case 'easy':
      return 'Easy';
    case 'medium':
      return 'Medium';
    case 'hard':
      return 'Hard';
  }
}

export function H2HLobbyView({
  roomCode,
  room,
  localRemoteProfileId,
  connectionStatus,
  lastError,
  terminalError,
  onSetReady,
  onUpdateSettings,
  onStartMatch,
  onLeave,
}: H2HLobbyViewProps) {
  const [copiedKind, setCopiedKind] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    if (!copiedKind) {
      return;
    }
    const timer = window.setTimeout(() => setCopiedKind(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedKind]);

  const formattedCode = formatRoomCodeDisplay(room?.code ?? roomCode);

  async function handleCopy(kind: 'code' | 'link') {
    const rawCode = room?.code ?? roomCode;
    const text =
      kind === 'code'
        ? rawCode
        : typeof window !== 'undefined'
          ? `${window.location.origin}/?room=${encodeURIComponent(rawCode)}`
          : `/?room=${rawCode}`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKind(kind);
    } catch {
      // Clipboard unavailable in restricted context.
    }
  }

  if (terminalError) {
    return (
      <section className="hs-screen hs-h2h-lobby-screen" aria-label="Head-to-Head Lobby">
        <section className="hs-card hs-h2h-lobby-card" role="alert">
          <p className="hs-eyebrow">Head-to-Head Race</p>
          <h2 className="hs-section-title">Room Unavailable</h2>
          <p className="hs-card-desc">{terminalError.message}</p>
          <div className="hs-btn-group">
            <button type="button" className="hs-btn hs-btn-primary" onClick={onLeave}>
              Back to Play
            </button>
          </div>
        </section>
      </section>
    );
  }

  const localPlayer = room?.players.find((p) => p.profileId === localRemoteProfileId) ?? null;
  const isHost = room?.hostProfileId === localRemoteProfileId;
  const connectedPlayers = room ? room.players.filter((p) => p.connected) : [];
  const minPlayers = room?.minPlayers ?? 2;
  const maxPlayers = room?.maxPlayers ?? 4;
  const allNonHostConnectedReady =
    room !== null &&
    connectedPlayers.length >= minPlayers &&
    connectedPlayers.every((p) => p.isHost || p.ready);
  const canStart = isHost && connectionStatus === 'connected' && allNonHostConnectedReady;

  const statusTone =
    connectionStatus === 'connected'
      ? 'success'
      : connectionStatus === 'reconnecting' || connectionStatus === 'disconnected'
        ? 'warning'
        : 'neutral';
  const statusLabel =
    connectionStatus === 'connected'
      ? 'Connected'
      : connectionStatus === 'reconnecting'
        ? 'Reconnecting…'
        : connectionStatus === 'disconnected'
          ? 'Disconnected'
          : 'Connecting…';

  const openSeats = room ? Math.max(0, maxPlayers - room.players.length) : 0;

  return (
    <section className="hs-screen hs-h2h-lobby-screen" aria-label="Head-to-Head Lobby">
      <div className="hs-h2h-lobby-header">
        <div>
          <p className="hs-eyebrow">Head-to-Head Lobby</p>
          <h2 className="hs-section-title">
            {room?.gameId === 'wordtiles'
              ? 'Word Tiles Race Room'
              : room?.gameId === 'wordsearch'
                ? 'Word Search Race Room'
                : room?.gameId === 'lettergrid'
                  ? 'Letter Grid Race Room'
                  : room?.gameId === 'nonograms'
                    ? 'Nonograms Race Room'
                    : room?.gameId === 'clearings'
                      ? 'Clearings Race Room'
                      : room?.gameId === 'crowns'
                        ? 'Crowns Race Room'
                        : 'Sudoku Race Room'}
          </h2>
        </div>
        <span className="hs-badge" data-tone={statusTone} role="status">
          {statusLabel}
        </span>
      </div>

      <section className="hs-card hs-h2h-code-card" aria-label="Room Code and Invite">
        <div className="hs-h2h-code-row">
          <div>
            <p className="hs-field-label">Room Code</p>
            <p className="hs-h2h-code-value hs-tabular" data-testid="h2h-room-code">
              {formattedCode}
            </p>
          </div>
          <div className="hs-btn-group">
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => void handleCopy('code')}
            >
              {copiedKind === 'code' ? 'Code Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => void handleCopy('link')}
            >
              {copiedKind === 'link' ? 'Link Copied' : 'Copy Invite Link'}
            </button>
          </div>
        </div>
        <p className="hs-card-desc">
          Share this 6-character code or link with up to {maxPlayers} family or friend players.
        </p>
      </section>

      {room ? (
        <>
          <section className="hs-card hs-h2h-rules-card" aria-label="Match Rules">
            <div className="hs-h2h-rules-head">
              <h3 className="hs-card-title">Match Rules</h3>
              {!isHost ? (
                <div className="hs-h2h-rules-badges">
                  {room.gameId === 'wordtiles' ? (
                    <>
                      <span className="hs-badge">
                        {formatWordtilesModeLabel(room.wordtilesMode)}
                      </span>
                      <span className="hs-badge" data-tone={room.hardMode ? 'accent' : 'neutral'}>
                        {room.hardMode ? 'Hard Mode' : 'Standard'}
                      </span>
                    </>
                  ) : room.gameId === 'wordsearch' ? (
                    <>
                      <span className="hs-badge">{formatDifficultyLabel(room.difficulty)}</span>
                      <span className="hs-badge" data-tone="neutral">
                        {room.wordsearchTheme
                          ? (WORDSEARCH_THEMES.find((t) => t.id === room.wordsearchTheme)?.name ??
                            room.wordsearchTheme)
                          : 'Random Theme'}
                      </span>
                    </>
                  ) : room.gameId === 'lettergrid' ? (
                    <>
                      <span className="hs-badge">
                        {room.difficulty === 'hard' ? 'Hard 5×5 · 3m' : 'Easy 4×4 · 2m'}
                      </span>
                    </>
                  ) : room.gameId === 'nonograms' ? (
                    <>
                      <span className="hs-badge">
                        {room.difficulty === 'easy'
                          ? 'Easy 5×5'
                          : room.difficulty === 'hard'
                            ? 'Hard 15×15'
                            : 'Medium 10×10'}
                      </span>
                    </>
                  ) : room.gameId === 'clearings' ? (
                    <>
                      <span className="hs-badge">
                        {room.difficulty === 'easy'
                          ? 'Easy 8×8'
                          : room.difficulty === 'hard'
                            ? 'Hard 16×16'
                            : 'Medium 12×12'}
                      </span>
                    </>
                  ) : room.gameId === 'crowns' ? (
                    <>
                      <span className="hs-badge">
                        {room.difficulty === 'easy'
                          ? 'Easy 6×6'
                          : room.difficulty === 'hard'
                            ? 'Hard 10×10'
                            : 'Medium 8×8'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="hs-badge">{formatDifficultyLabel(room.difficulty)}</span>
                      <span
                        className="hs-badge"
                        data-tone={room.hintsAllowed ? 'success' : 'neutral'}
                      >
                        {room.hintsAllowed ? 'Hints Allowed' : 'Hints Off'}
                      </span>
                    </>
                  )}
                </div>
              ) : null}
            </div>

            {isHost ? (
              room.gameId === 'wordtiles' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Mode</span>
                    <div className="hs-btn-group" role="group" aria-label="Wordtiles race mode">
                      {WORDTILES_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={
                            room.wordtilesMode === m.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.wordtilesMode === m.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ wordtilesMode: m.id })}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Hard Mode</span>
                    <button
                      type="button"
                      className={
                        room.hardMode ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'
                      }
                      aria-pressed={Boolean(room.hardMode)}
                      disabled={connectionStatus !== 'connected'}
                      onClick={() => onUpdateSettings({ hardMode: !room.hardMode })}
                    >
                      {room.hardMode ? 'Hard Mode: ON' : 'Hard Mode: OFF'}
                    </button>
                  </div>
                </div>
              ) : room.gameId === 'wordsearch' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Difficulty</span>
                    <div className="hs-btn-group" role="group" aria-label="Race difficulty">
                      {DIFFICULTIES.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="hs-h2h-rule-group">
                    <span className="hs-field-label">Theme</span>
                    <select
                      aria-label="Word Search race theme"
                      className="hs-select"
                      value={room.wordsearchTheme ?? ''}
                      disabled={connectionStatus !== 'connected'}
                      onChange={(event) =>
                        onUpdateSettings({ wordsearchTheme: event.target.value })
                      }
                    >
                      <option value="">Any / Random</option>
                      {WORDSEARCH_THEMES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : room.gameId === 'lettergrid' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Board Size</span>
                    <div className="hs-btn-group" role="group" aria-label="Lettergrid board size">
                      {(
                        [
                          { id: 'easy', label: 'Easy (4×4 · 2m)' },
                          { id: 'hard', label: 'Hard (5×5 · 3m)' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : room.gameId === 'nonograms' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Board Size</span>
                    <div className="hs-btn-group" role="group" aria-label="Nonograms board size">
                      {(
                        [
                          { id: 'easy', label: 'Easy (5×5)' },
                          { id: 'medium', label: 'Medium (10×10)' },
                          { id: 'hard', label: 'Hard (15×15)' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : room.gameId === 'clearings' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Board Size</span>
                    <div className="hs-btn-group" role="group" aria-label="Clearings board size">
                      {(
                        [
                          { id: 'easy', label: 'Easy (8×8)' },
                          { id: 'medium', label: 'Medium (12×12)' },
                          { id: 'hard', label: 'Hard (16×16)' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : room.gameId === 'crowns' ? (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Board Size</span>
                    <div className="hs-btn-group" role="group" aria-label="Crowns board size">
                      {(
                        [
                          { id: 'easy', label: 'Easy (6×6)' },
                          { id: 'medium', label: 'Medium (8×8)' },
                          { id: 'hard', label: 'Hard (10×10)' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="hs-h2h-host-rules">
                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Difficulty</span>
                    <div className="hs-btn-group" role="group" aria-label="Race difficulty">
                      {DIFFICULTIES.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={
                            room.difficulty === d.id
                              ? 'hs-btn hs-btn-primary'
                              : 'hs-btn hs-btn-secondary'
                          }
                          aria-pressed={room.difficulty === d.id}
                          disabled={connectionStatus !== 'connected'}
                          onClick={() => onUpdateSettings({ difficulty: d.id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="hs-h2h-rule-group">
                    <span className="hs-field-label">Hints</span>
                    <button
                      type="button"
                      className={
                        room.hintsAllowed ? 'hs-btn hs-btn-primary' : 'hs-btn hs-btn-secondary'
                      }
                      aria-pressed={room.hintsAllowed}
                      disabled={connectionStatus !== 'connected'}
                      onClick={() => onUpdateSettings({ hintsAllowed: !room.hintsAllowed })}
                    >
                      {room.hintsAllowed ? 'Hints Allowed: ON' : 'Hints Allowed: OFF'}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <p className="hs-card-desc">
                The room host chooses the match rules before the race starts.
              </p>
            )}
          </section>

          <section className="hs-card hs-h2h-players-card" aria-label="Racers">
            <div className="hs-h2h-rules-head">
              <h3 className="hs-card-title">
                Players ({room.players.length}/{maxPlayers})
              </h3>
              <span className="hs-card-desc">Need at least {minPlayers} ready players</span>
            </div>

            <ul className="hs-h2h-player-list">
              {room.players.map((player) => {
                const avatarId = isAvatarId(player.avatarId) ? player.avatarId : 'fox';
                const accentColor = isProfileAccentId(player.accentColor)
                  ? player.accentColor
                  : 'terracotta';
                const isSelf = player.profileId === localRemoteProfileId;
                return (
                  <li
                    key={player.profileId}
                    className="hs-h2h-player-row"
                    data-self={isSelf ? 'true' : 'false'}
                  >
                    <div className="hs-h2h-player-identity">
                      <ProfileAvatar
                        avatarId={avatarId}
                        accentColor={accentColor}
                        avatarUrl={player.avatarUrl}
                        avatarSource={player.avatarUrl ? 'google' : 'preset'}
                        name={player.nickname}
                        size="md"
                      />
                      <div className="hs-h2h-player-text">
                        <span className="hs-h2h-player-name">
                          {player.nickname}
                          {isSelf ? ' (You)' : ''}
                        </span>
                        <span className="hs-h2h-player-sub">
                          <span
                            className="hs-h2h-conn-dot"
                            data-connected={player.connected ? 'true' : 'false'}
                            aria-hidden="true"
                          />
                          {player.connected ? 'Connected' : 'Reconnecting…'}
                        </span>
                      </div>
                    </div>

                    <div className="hs-h2h-player-badges">
                      {player.isHost ? (
                        <span className="hs-badge" data-tone="accent">
                          Host
                        </span>
                      ) : null}
                      {player.isChild ? <span className="hs-badge">Kid</span> : null}
                      {!player.isHost ? (
                        <span className="hs-badge" data-tone={player.ready ? 'success' : 'neutral'}>
                          {player.ready ? 'Ready' : 'Not Ready'}
                        </span>
                      ) : (
                        <span className="hs-badge" data-tone="success">
                          Ready
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}

              {Array.from({ length: openSeats }, (_, idx) => (
                <li key={`open-${idx}`} className="hs-h2h-player-row hs-h2h-player-open">
                  <span className="hs-card-desc">Waiting for player to join…</span>
                </li>
              ))}
            </ul>
          </section>

          {lastError ? (
            <p className="hs-auth-error" role="alert">
              {lastError.message}
            </p>
          ) : null}

          <div className="hs-h2h-lobby-actions">
            {!isHost && localPlayer ? (
              <button
                type="button"
                className={localPlayer.ready ? 'hs-btn hs-btn-secondary' : 'hs-btn hs-btn-primary'}
                aria-pressed={localPlayer.ready}
                disabled={connectionStatus !== 'connected'}
                onClick={() => onSetReady(!localPlayer.ready)}
              >
                {localPlayer.ready ? 'Not Ready' : 'Ready Up'}
              </button>
            ) : null}

            {isHost ? (
              <button
                type="button"
                className="hs-btn hs-btn-primary"
                disabled={!canStart}
                onClick={onStartMatch}
              >
                Start Race
              </button>
            ) : null}

            <button type="button" className="hs-btn hs-btn-secondary" onClick={onLeave}>
              Leave Room
            </button>
          </div>

          {isHost && !canStart ? (
            <p className="hs-card-desc">
              {connectedPlayers.length < minPlayers
                ? `Share the room code so at least ${minPlayers} players are connected.`
                : 'Waiting for every connected player to tap Ready Up.'}
            </p>
          ) : null}
        </>
      ) : (
        <section className="hs-card" role="status">
          <p className="hs-card-desc">Joining room {formattedCode}…</p>
          <div className="hs-btn-group">
            <button type="button" className="hs-btn hs-btn-secondary" onClick={onLeave}>
              Cancel
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
