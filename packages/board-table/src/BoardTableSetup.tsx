import {
  HowToPlayDrawer,
  TableSetup,
  type CpuDifficulty,
  type HowToPlayContent,
  type OpponentSlotSelection,
  type SavedMatchBannerInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import './board-table.css';

export type BoardPlayMode = 'solo' | 'pass_and_play' | 'online';

export interface PassAndPlayPawnOption {
  readonly id: string;
  readonly label: string;
}

export interface PassAndPlayPlayerConfig {
  readonly name: string;
  readonly pawnId: string;
}

export interface PassAndPlaySetupConfig {
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly defaultPlayerCount: number;
  readonly defaultFirstPlayerName?: string;
  readonly pawnOptions?: readonly PassAndPlayPawnOption[];
  readonly uniquePawns?: boolean;
  readonly renderPawnPreview?: (pawnId: string) => ReactNode;
  readonly confirmLabel?: string;
  readonly onStartPassAndPlay: (players: readonly PassAndPlayPlayerConfig[]) => void;
}

export interface BoardTableSetupProps {
  readonly testId: string;
  readonly title: string;
  readonly defaultDifficulty: CpuDifficulty;
  readonly initialOpponents: readonly OpponentSlotSelection[];
  readonly minOpponents?: number;
  readonly maxOpponents?: number;
  readonly defaultOpponentCount?: number;
  readonly initialMode?: BoardPlayMode;
  readonly passAndPlay?: PassAndPlaySetupConfig;
  readonly resetKey?: number;
  readonly onResetDefaults?: () => void;
  readonly rulesSlot?: ReactNode;
  readonly soloRulesSlot?: ReactNode;
  readonly passAndPlayRulesSlot?: ReactNode;
  readonly savedMatch?: SavedMatchBannerInfo | null;
  readonly howToPlay?: HowToPlayContent;
  readonly errorMsg?: string | null;
  readonly busy?: boolean;
  readonly isGuest?: boolean;
  readonly confirmLabel?: string;
  readonly onExit: () => void;
  readonly onStartSolo: (config: TableSetupConfig) => void;
  readonly onOpenOnline?: () => void;
}

function buildDefaultPlayers(
  count: number,
  firstPlayerName: string | undefined,
  pawnOptions: readonly PassAndPlayPawnOption[] | undefined,
): PassAndPlayPlayerConfig[] {
  return Array.from({ length: count }, (_, idx) => ({
    name: idx === 0 && firstPlayerName ? firstPlayerName : `Player ${idx + 1}`,
    pawnId: pawnOptions?.[idx % Math.max(1, pawnOptions.length)]?.id ?? `pawn-${idx + 1}`,
  }));
}

export function BoardTableSetup({
  testId,
  title,
  defaultDifficulty,
  initialOpponents,
  minOpponents = 1,
  maxOpponents = 1,
  defaultOpponentCount = 1,
  initialMode = 'solo',
  passAndPlay,
  resetKey,
  onResetDefaults,
  rulesSlot,
  soloRulesSlot,
  passAndPlayRulesSlot,
  savedMatch,
  howToPlay,
  errorMsg,
  busy = false,
  isGuest = false,
  confirmLabel = 'Start Game',
  onExit,
  onStartSolo,
  onOpenOnline,
}: BoardTableSetupProps) {
  const [howToOpen, setHowToOpen] = useState(false);
  const [playMode, setPlayMode] = useState<BoardPlayMode>(
    initialMode === 'pass_and_play' && passAndPlay
      ? 'pass_and_play'
      : initialMode === 'online' && !isGuest && onOpenOnline
        ? 'online'
        : 'solo',
  );

  const pnpMin = passAndPlay?.minPlayers ?? 2;
  const pnpMax = passAndPlay?.maxPlayers ?? 4;
  const pnpDefault = Math.max(pnpMin, Math.min(pnpMax, passAndPlay?.defaultPlayerCount ?? pnpMin));
  const [pnpCount, setPnpCount] = useState(pnpDefault);
  const [pnpPlayers, setPnpPlayers] = useState<PassAndPlayPlayerConfig[]>(() =>
    buildDefaultPlayers(pnpMax, passAndPlay?.defaultFirstPlayerName, passAndPlay?.pawnOptions),
  );

  const prevPawnOptionsRef = useRef<readonly PassAndPlayPawnOption[] | undefined>(
    passAndPlay?.pawnOptions,
  );
  const pawnOptionsKey = passAndPlay?.pawnOptions?.map((p) => p.id).join(',') ?? '';
  useEffect(() => {
    const opts = passAndPlay?.pawnOptions;
    if (!opts || opts.length === 0) {
      prevPawnOptionsRef.current = opts;
      return;
    }
    const prevOpts = prevPawnOptionsRef.current;
    prevPawnOptionsRef.current = opts;
    setPnpPlayers((prev) => {
      const used = new Set<string>();
      const valid = new Set(opts.map((p) => p.id));
      return prev.map((player, idx) => {
        if (valid.has(player.pawnId) && (!passAndPlay.uniquePawns || !used.has(player.pawnId))) {
          used.add(player.pawnId);
          return player;
        }
        const prevSlot = prevOpts ? prevOpts.findIndex((p) => p.id === player.pawnId) : -1;
        const preferredSlot = prevSlot >= 0 ? prevSlot : idx;
        const mappedCandidate = opts[preferredSlot % opts.length]?.id;
        let nextPawnId = mappedCandidate ?? player.pawnId;
        if (passAndPlay.uniquePawns && used.has(nextPawnId)) {
          nextPawnId = opts.find((p) => !used.has(p.id))?.id ?? nextPawnId;
        }
        used.add(nextPawnId);
        return {
          ...player,
          pawnId: nextPawnId,
        };
      });
    });
  }, [pawnOptionsKey]);

  const showModeTabs = Boolean(passAndPlay);

  function handleStartPassAndPlay() {
    if (!passAndPlay) {
      return;
    }
    const trimmed = pnpPlayers.slice(0, pnpCount).map((p, idx) => ({
      name: p.name.trim() || `Player ${idx + 1}`,
      pawnId: p.pawnId,
    }));
    passAndPlay.onStartPassAndPlay(trimmed);
  }

  return (
    <div
      className={`hs-bt-setup-screen${passAndPlay ? ' hs-bt-setup-screen-wide' : ''}`}
      data-testid={testId}
    >
      <div className="hs-bt-setup-topbar">
        <button type="button" className="hs-bt-btn" onClick={onExit}>
          ← Play
        </button>
        <h2 className="hs-bt-setup-title">{title} Setup</h2>
        {howToPlay ? (
          <button
            type="button"
            className="hs-bt-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        ) : (
          <span />
        )}
      </div>

      {errorMsg ? (
        <p className="hs-bt-error" role="alert">
          {errorMsg}
        </p>
      ) : null}

      {savedMatch ? (
        <div
          className="hs-bt-resume-banner"
          role="region"
          aria-label="In-progress match"
          data-testid="setup-resume-banner"
        >
          <div className="hs-bt-resume-meta">
            <strong className="hs-bt-resume-title">In-Progress Match</strong>
            <span className="hs-bt-resume-desc">
              {savedMatch.modeLabel}
              {savedMatch.progressLabel ? ` · ${savedMatch.progressLabel}` : ''}
            </span>
          </div>
          <div className="hs-bt-resume-actions">
            <button type="button" className="hs-bt-btn" onClick={savedMatch.onDiscard}>
              Discard
            </button>
            <button
              type="button"
              className="hs-bt-btn hs-bt-btn-primary"
              onClick={savedMatch.onResume}
            >
              Resume Match
            </button>
          </div>
        </div>
      ) : null}

      {showModeTabs ? (
        <div className="hs-bt-mode-tabs" role="tablist" aria-label="Play mode">
          <button
            type="button"
            role="tab"
            aria-selected={playMode === 'solo'}
            className={`hs-bt-btn hs-bt-mode-tab${playMode === 'solo' ? ' hs-bt-btn-primary' : ''}`}
            onClick={() => setPlayMode('solo')}
          >
            Solo vs. CPU
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={playMode === 'pass_and_play'}
            className={`hs-bt-btn hs-bt-mode-tab${playMode === 'pass_and_play' ? ' hs-bt-btn-primary' : ''}`}
            onClick={() => setPlayMode('pass_and_play')}
          >
            Pass &amp; Play
          </button>
          {!isGuest && onOpenOnline ? (
            <button
              type="button"
              role="tab"
              aria-selected={false}
              className="hs-bt-btn hs-bt-mode-tab"
              onClick={onOpenOnline}
            >
              Online Family Tables
            </button>
          ) : null}
        </div>
      ) : null}

      {playMode === 'pass_and_play' && passAndPlay ? (
        <div className="hs-bt-pnp-card" role="region" aria-label="Pass and Play setup">
          <div className="hs-bt-pnp-top">
            <div className="hs-bt-pnp-group">
              <span className="hs-bt-pnp-label">Players (Same Device)</span>
              <div className="hs-bt-pnp-pills" role="group" aria-label="Player count">
                {Array.from({ length: pnpMax - pnpMin + 1 }, (_, i) => pnpMin + i).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`hs-bt-btn${pnpCount === n ? ' hs-bt-btn-primary' : ''}`}
                    aria-pressed={pnpCount === n}
                    onClick={() => setPnpCount(n)}
                  >
                    {n} Players
                  </button>
                ))}
              </div>
            </div>
            {onResetDefaults ? (
              <button type="button" className="hs-bt-btn" onClick={onResetDefaults}>
                Reset Rules
              </button>
            ) : null}
          </div>

          <div className="hs-bt-pnp-players-grid">
            {Array.from({ length: pnpCount }, (_, idx) => {
              const player = pnpPlayers[idx] ?? {
                name: `Player ${idx + 1}`,
                pawnId: passAndPlay.pawnOptions?.[idx]?.id ?? `pawn-${idx + 1}`,
              };
              return (
                <div key={idx} className="hs-bt-pnp-player-row">
                  <label className="hs-bt-pnp-name-label" htmlFor={`pnp-name-${idx}`}>
                    Seat {idx + 1}
                  </label>
                  <input
                    id={`pnp-name-${idx}`}
                    type="text"
                    className="hs-bt-pnp-input"
                    maxLength={18}
                    value={player.name}
                    placeholder={`Player ${idx + 1}`}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setPnpPlayers((prev) =>
                        prev.map((curr, i) => (i === idx ? { ...curr, name: nextName } : curr)),
                      );
                    }}
                  />
                  {passAndPlay.pawnOptions && passAndPlay.pawnOptions.length > 0 ? (
                    <div
                      className="hs-bt-pnp-pawns"
                      role="group"
                      aria-label={`Seat ${idx + 1} pawn`}
                    >
                      {passAndPlay.pawnOptions.map((pawn) => {
                        const selected = player.pawnId === pawn.id;
                        const otherIdx = passAndPlay.uniquePawns
                          ? pnpPlayers
                              .slice(0, pnpCount)
                              .findIndex((other, i) => i !== idx && other.pawnId === pawn.id)
                          : -1;
                        const otherSeatNumber = otherIdx >= 0 ? otherIdx + 1 : undefined;
                        return (
                          <button
                            key={pawn.id}
                            type="button"
                            className={`hs-bt-pnp-pawn-btn${selected ? ' hs-bt-pnp-pawn-selected' : ''}${otherSeatNumber !== undefined ? ' hs-bt-pnp-pawn-taken' : ''}`}
                            aria-label={`${pawn.label} for Seat ${idx + 1}`}
                            aria-pressed={selected}
                            data-taken-by={otherSeatNumber}
                            title={
                              otherSeatNumber !== undefined
                                ? `Swap with Seat ${otherSeatNumber}`
                                : pawn.label
                            }
                            onClick={() => {
                              setPnpPlayers((prev) => {
                                const prevPawn = prev[idx]?.pawnId;
                                return prev.map((curr, i) => {
                                  if (i === idx) {
                                    return { ...curr, pawnId: pawn.id };
                                  }
                                  if (
                                    passAndPlay.uniquePawns &&
                                    curr.pawnId === pawn.id &&
                                    prevPawn
                                  ) {
                                    return { ...curr, pawnId: prevPawn };
                                  }
                                  return curr;
                                });
                              });
                            }}
                          >
                            {passAndPlay.renderPawnPreview
                              ? passAndPlay.renderPawnPreview(pawn.id)
                              : pawn.label.slice(0, 1)}
                            {otherSeatNumber !== undefined ? (
                              <span className="hs-bt-pnp-pawn-badge" aria-hidden="true">
                                S{otherSeatNumber}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {rulesSlot ? <div className="hs-bt-pnp-rules">{rulesSlot}</div> : null}
          {passAndPlayRulesSlot ? (
            <div className="hs-bt-pnp-rules">{passAndPlayRulesSlot}</div>
          ) : null}

          <div className="hs-bt-pnp-actions">
            <button
              type="button"
              className="hs-bt-btn hs-bt-btn-primary hs-bt-pnp-start"
              disabled={busy}
              onClick={handleStartPassAndPlay}
            >
              {busy ? 'Starting…' : (passAndPlay.confirmLabel ?? confirmLabel)}
            </button>
          </div>
        </div>
      ) : (
        <TableSetup
          title={title}
          minOpponents={minOpponents}
          maxOpponents={maxOpponents}
          defaultOpponentCount={defaultOpponentCount}
          defaultDifficulty={defaultDifficulty}
          initialOpponents={initialOpponents}
          resetKey={resetKey}
          onResetDefaults={onResetDefaults}
          rulesSlot={
            soloRulesSlot || rulesSlot ? (
              <>
                {rulesSlot}
                {soloRulesSlot}
              </>
            ) : undefined
          }
          confirmLabel={busy ? 'Starting…' : confirmLabel}
          onStart={onStartSolo}
        />
      )}

      {!showModeTabs && !isGuest && onOpenOnline ? (
        <div className="hs-bt-online-bar">
          <span className="hs-bt-online-label">Play Online with Family</span>
          <button type="button" className="hs-bt-btn hs-bt-btn-primary" onClick={onOpenOnline}>
            Host / Join Table
          </button>
        </div>
      ) : null}

      {howToPlay ? (
        <HowToPlayDrawer open={howToOpen} content={howToPlay} onClose={() => setHowToOpen(false)} />
      ) : null}
    </div>
  );
}
