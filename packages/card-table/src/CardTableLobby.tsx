import { useState, type ReactNode } from 'react';
import { CharacterPortrait } from './CharacterPortrait';
import { CPU_CHARACTERS } from './characters';
import type { CpuDifficulty, OpponentSlotSelection } from './types';
import type { CardRoomConnectionStatus, CardRoomSnapshot } from './useCardRoom';

export interface CardTableLobbyPawnOption {
  readonly id: string;
  readonly label: string;
}

export interface CardTableLobbyProps {
  readonly title: string;
  readonly room: CardRoomSnapshot | null;
  readonly connectionStatus: CardRoomConnectionStatus;
  readonly isGuest?: boolean;
  readonly pawnOptions?: readonly CardTableLobbyPawnOption[];
  readonly renderPawnPreview?: (pawnId: string) => ReactNode;
  readonly onSelectPawn?: (pawnId: string, seatIndex: number) => void;
  readonly onConfigureCpu?: (
    seatIndex: number,
    characterId: OpponentSlotSelection,
    difficulty: CpuDifficulty,
  ) => void;
  readonly onSwapSeat?: (targetSeat: number) => void;
  readonly onStart?: () => void;
  readonly onLeave?: () => void;
  readonly onPlaySolo?: () => void;
}

const DIFFICULTIES: readonly { readonly id: CpuDifficulty; readonly label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

export function formatCardRoomCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function CardTableLobby({
  title,
  room,
  connectionStatus,
  isGuest = false,
  pawnOptions,
  renderPawnPreview,
  onSelectPawn,
  onConfigureCpu,
  onSwapSeat,
  onStart,
  onLeave,
  onPlaySolo,
}: CardTableLobbyProps) {
  const [copied, setCopied] = useState(false);

  if (isGuest) {
    return (
      <section className="hs-ct-lobby" aria-label={`${title} offline mode`}>
        <h2 className="hs-ct-setup-title">{title}</h2>
        <p className="hs-ct-lobby-note">
          Online multiplayer tables require signing in with an approved household account. You can
          still play Solo vs. CPU offline anytime.
        </p>
        {onPlaySolo ? (
          <div className="hs-ct-lobby-actions">
            <button type="button" className="hs-ct-start-btn" onClick={onPlaySolo}>
              Play Solo vs. CPU
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  if (!room) {
    return (
      <section className="hs-ct-lobby" aria-label={`${title} lobby`}>
        <h2 className="hs-ct-setup-title">{title}</h2>
        <p className="hs-ct-lobby-note" role="status" aria-live="polite">
          {connectionStatus === 'reconnecting'
            ? 'Reconnecting to table...'
            : 'Connecting to table...'}
        </p>
        {onLeave ? (
          <div className="hs-ct-lobby-actions">
            <button type="button" className="hs-ct-setup-close" onClick={onLeave}>
              Leave
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  const viewerSeat = room.seats[room.viewerSeat];
  const isHost = Boolean(viewerSeat?.isHost);
  const formattedCode = formatCardRoomCode(room.code);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(room!.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="hs-ct-lobby" aria-label={`${title} lobby`}>
      <div className="hs-ct-lobby-header">
        <div>
          <h2 className="hs-ct-setup-title">{title}</h2>
          <p className="hs-ct-lobby-status" role="status" aria-live="polite">
            {connectionStatus === 'reconnecting'
              ? 'Reconnecting...'
              : `${room.seats.filter((s) => s.kind === 'human').length} human · ${room.seats.filter((s) => s.kind === 'cpu').length} CPU`}
          </p>
        </div>

        <div className="hs-ct-lobby-code-box">
          <span className="hs-ct-lobby-code" aria-label={`Room code ${room.code}`}>
            {formattedCode}
          </span>
          <button type="button" className="hs-ct-pill-btn" onClick={() => void handleCopy()}>
            {copied ? 'Copied' : 'Copy Code'}
          </button>
        </div>
      </div>

      <div className="hs-ct-lobby-seats" role="list" aria-label="Table seats">
        {room.seats.map((seat) => {
          const isViewer = seat.index === room.viewerSeat;
          const isCpu = seat.kind === 'cpu';
          const selectedChar: OpponentSlotSelection = seat.randomCharacter
            ? 'random'
            : (seat.characterId ?? 'random');

          return (
            <div
              key={seat.index}
              role="listitem"
              className="hs-ct-lobby-seat"
              data-seat-index={seat.index}
              data-seat-kind={seat.kind}
            >
              <div className="hs-ct-lobby-seat-top">
                <CharacterPortrait
                  size="sm"
                  seat={{
                    seatIndex: seat.index,
                    kind: seat.kind,
                    displayName: seat.displayName,
                    characterId: seat.characterId,
                    difficulty: seat.difficulty,
                    avatarUrl: seat.avatarUrl,
                    cardCount: 0,
                    statusLabel: seat.isHost
                      ? 'Host'
                      : seat.connected
                        ? 'Seated'
                        : 'Reconnecting...',
                  }}
                />
                {!isViewer && isCpu && onSwapSeat ? (
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    onClick={() => onSwapSeat(seat.index)}
                  >
                    Move Here
                  </button>
                ) : null}
              </div>

              {pawnOptions && pawnOptions.length > 0 ? (
                (isViewer || (isHost && isCpu)) && onSelectPawn ? (
                  <div
                    className="hs-ct-lobby-pawns"
                    role="group"
                    aria-label={`Choose piece for Seat ${seat.index + 1}`}
                  >
                    {pawnOptions.map((pawn) => {
                      const selected = seat.pawnId === pawn.id;
                      const holder = room.seats.find(
                        (other) => other.index !== seat.index && other.pawnId === pawn.id,
                      );
                      const heldByHuman = Boolean(holder && holder.kind === 'human');
                      const disabled = heldByHuman && !isHost;
                      const titleText = holder
                        ? disabled
                          ? `${pawn.label} (taken by Seat ${holder.index + 1})`
                          : `${pawn.label} (swap with Seat ${holder.index + 1})`
                        : pawn.label;

                      return (
                        <button
                          key={pawn.id}
                          type="button"
                          className={`hs-ct-lobby-pawn-btn${selected ? ' hs-ct-lobby-pawn-selected' : ''}${holder ? ' hs-ct-lobby-pawn-taken' : ''}`}
                          aria-label={`${pawn.label} for Seat ${seat.index + 1}`}
                          aria-pressed={selected}
                          disabled={disabled}
                          title={titleText}
                          data-taken-by={holder ? holder.index + 1 : undefined}
                          onClick={() => onSelectPawn(pawn.id, seat.index)}
                        >
                          {renderPawnPreview ? renderPawnPreview(pawn.id) : pawn.label.slice(0, 1)}
                          {holder ? (
                            <span className="hs-ct-lobby-pawn-badge" aria-hidden="true">
                              S{holder.index + 1}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : seat.pawnId ? (
                  <div
                    className="hs-ct-lobby-pawn-readonly"
                    aria-label={`Seat ${seat.index + 1} piece: ${pawnOptions.find((p) => p.id === seat.pawnId)?.label ?? seat.pawnId}`}
                  >
                    {renderPawnPreview
                      ? renderPawnPreview(seat.pawnId)
                      : (pawnOptions.find((p) => p.id === seat.pawnId)?.label ?? seat.pawnId)}
                    <span className="hs-ct-lobby-field-label">
                      {pawnOptions.find((p) => p.id === seat.pawnId)?.label ?? seat.pawnId}
                    </span>
                  </div>
                ) : null
              ) : null}

              {isHost && isCpu && onConfigureCpu ? (
                <div className="hs-ct-lobby-cpu-controls">
                  <label className="hs-ct-lobby-field">
                    <span className="hs-ct-lobby-field-label">Seat {seat.index + 1} CPU</span>
                    <select
                      aria-label={`Seat ${seat.index + 1} character`}
                      value={selectedChar}
                      onChange={(event) =>
                        onConfigureCpu(
                          seat.index,
                          event.target.value as OpponentSlotSelection,
                          seat.difficulty,
                        )
                      }
                    >
                      <option value="random">Random CPU</option>
                      {CPU_CHARACTERS.map((char) => (
                        <option key={char.id} value={char.id}>
                          {char.name} ({char.playstyleLabel})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="hs-ct-lobby-field">
                    <span className="hs-ct-lobby-field-label">Difficulty</span>
                    <select
                      aria-label={`Seat ${seat.index + 1} difficulty`}
                      value={seat.difficulty}
                      onChange={(event) =>
                        onConfigureCpu(
                          seat.index,
                          selectedChar,
                          event.target.value as CpuDifficulty,
                        )
                      }
                    >
                      {DIFFICULTIES.map((diff) => (
                        <option key={diff.id} value={diff.id}>
                          {diff.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="hs-ct-lobby-actions">
        {onLeave ? (
          <button type="button" className="hs-ct-setup-close" onClick={onLeave}>
            Leave
          </button>
        ) : null}
        {isHost && onStart ? (
          <button type="button" className="hs-ct-start-btn" onClick={onStart}>
            Start Table
          </button>
        ) : (
          <span className="hs-ct-lobby-note">Waiting for host to start the table...</span>
        )}
      </div>
    </section>
  );
}
