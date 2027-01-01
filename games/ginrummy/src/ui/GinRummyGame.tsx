import {
  CardBack,
  CardTableLobby,
  CardTableShell,
  CPU_CHARACTERS,
  getCardGamesSettings,
  PlayerHand,
  PlayingCard,
  recordSoloCardMatch,
  seatToChoreographyAnchor,
  TableSetup,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type CharacterId,
  type HowToPlayContent,
  type SeatDisplayInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseGinRummyLaunchMode } from '../metadata';
import {
  codeToCard,
  createOfflineBanter,
  sortGinRummyHand,
  type GinRummyAction,
  type GinRummyGameState,
  type GinRummyRoundSummary,
  type GinRummySaveState,
  type GinRummySeat,
  type GinRummySeatSnapshot,
  type GinRummyVariant,
  type HandSortMode,
} from '../types';
import { createGinRummyWasmClient, type GinRummyWasmClient } from '../wasm/ginRummyWasmClient';
import { HandSummaryModal } from './HandSummaryModal';
import { MatchEndModal } from './MatchEndModal';
import './ginrummy.css';

export interface GinRummyGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

function pickCpuOpponent(config: TableSetupConfig): { id: CharacterId; name: string } {
  const sel = config.opponents[0];
  if (sel && sel !== 'random') {
    const found = CPU_CHARACTERS.find((c) => c.id === sel);
    if (found) {
      return { id: found.id, name: found.name };
    }
  }
  const chosen =
    CPU_CHARACTERS[Math.floor(Math.random() * CPU_CHARACTERS.length)] ?? CPU_CHARACTERS[0]!;
  return { id: chosen.id, name: chosen.name };
}

const GR_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random'] as const,
  rules: { targetScore: 100 as 50 | 100, variant: 'standard' as GinRummyVariant },
};

const GR_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { targetScore: 50 as 50 | 100, variant: 'standard' as GinRummyVariant },
};

export function GinRummyGame({ services, initialMode }: GinRummyGameProps) {
  const launch = parseGinRummyLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'ginrummy',
    GR_DEFAULT_PRESET,
    GR_CHILD_DEFAULTS,
  );
  const targetScore = preset.rules.targetScore;
  const variant = preset.rules.variant;
  const setTargetScore = useCallback(
    (next: 50 | 100) => updateRules({ targetScore: next }),
    [updateRules],
  );
  const setVariant = useCallback(
    (next: GinRummyVariant) => updateRules({ variant: next }),
    [updateRules],
  );
  const {
    audio,
    choreography,
    audioControls,
    banterQueue,
    captionsEnabled,
    effectiveAdultBanter,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
  } = useCardTableRuntime(services, cardSettings);
  const prevSnapRef = useRef<GinRummySeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [sortMode, setSortMode] = useState<HandSortMode>('melds');
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [soloState, setSoloState] = useState<GinRummyGameState | null>(null);
  const [soloSnapshot, setSoloSnapshot] = useState<GinRummySeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<GinRummyWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createGinRummyWasmClient();
    }
    return clientRef.current;
  }, []);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  // Load any in-progress Solo save from IndexedDB on mount.
  useEffect(() => {
    if (launch.mode === 'online' || launch.roomCode) {
      return;
    }
    let active = true;
    void services.storage
      .loadSave<string>('solo')
      .then((envelope) => {
        if (!active || !envelope || typeof envelope.payload !== 'string') {
          return;
        }
        const parsed = JSON.parse(envelope.payload) as GinRummySaveState | null;
        if (parsed?.state && parsed.state.phase !== 'finished') {
          soloSavedElapsedRef.current = parsed.elapsedMs ?? 0;
          soloElapsedStartRef.current = Date.now();
          setSoloState(parsed.state);
          setTargetScore(parsed.state.targetScore === 50 ? 50 : 100);
          setViewMode('solo');
        }
      })
      .catch(() => {
        // Ignore corrupt save cleanly.
      });
    return () => {
      active = false;
    };
  }, [services.storage]);

  // Compute exact Go WASM snapshot (including optimal melds & deadwood) whenever soloState changes.
  useEffect(() => {
    if (viewMode !== 'solo' || !soloState) {
      return;
    }
    let cancelled = false;
    void getClient()
      .snapshotForSeat(soloState, 0)
      .then((snap) => {
        if (!cancelled) {
          setSoloSnapshot(snap);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to evaluate hand.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, soloState, getClient]);

  const persistSoloState = useCallback(
    async (next: GinRummyGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.phase === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const res = next.lastHandResult;
          const gins =
            next.gins?.[0] ??
            (res && (res.outcome === 'gin' || res.outcome === 'big_gin') && res.scoringSeat === 0
              ? 1
              : 0);
          const undercuts =
            next.undercuts?.[0] ??
            (res && res.outcome === 'undercut' && res.scoringSeat === 0 ? 1 : 0);
          const highlights: Record<string, number> = {};
          if (gins > 0) {
            highlights['gins'] = gins;
          }
          if (undercuts > 0) {
            highlights['undercuts'] = undercuts;
          }
          recordSoloCardMatch(services, {
            matchId: `solo:ginrummy:${next.seed}`,
            gameId: 'ginrummy',
            won: next.winnerSeat === 0,
            highlights: Object.keys(highlights).length > 0 ? highlights : undefined,
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: GinRummySaveState = {
        gameId: 'ginrummy',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'ginrummy',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `ginrummy:${next.seed}`,
            completed: false,
            elapsedMs,
            filledCells: next.turnCount,
            label: 'Solo vs. CPU',
          },
          payload: JSON.stringify(payload),
        })
        .catch(() => {});
    },
    [services.storage, services.activeProfile.id],
  );

  // Server-backed online card room hook.
  const cardRoom = useCardRoom<GinRummySeatSnapshot, GinRummyRoundSummary>({
    roomCode: onlineRoomCode,
    enabled: viewMode === 'online_room' && Boolean(onlineRoomCode) && !isGuest,
  });

  // Drive solo CPU turns via WASM Worker.
  useEffect(() => {
    if (
      viewMode !== 'solo' ||
      !soloState ||
      soloState.phase === 'hand_summary' ||
      soloState.phase === 'finished'
    ) {
      return;
    }
    const activeSeat = soloState.seats[soloState.activeSeat];
    if (!activeSeat || activeSeat.kind !== 'cpu' || !activeSeat.characterId) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await waitBeforeCpuTurn();
          if (cancelled) {
            return;
          }
          const client = getClient();
          const act = await client.computeBotAction(
            soloState,
            activeSeat.index,
            activeSeat.characterId!,
            activeSeat.difficulty ?? 'medium',
          );
          if (cancelled) {
            return;
          }
          const res = await client.applyAction(soloState, activeSeat.index, act);
          if (cancelled) {
            return;
          }
          setSoloState(res.state);
          void persistSoloState(res.state);
          const ev = res.events[res.events.length - 1];
          if (ev && activeSeat.characterId) {
            banterSeqRef.current += 1;
            setSoloBanter(
              createOfflineBanter(
                activeSeat.index,
                activeSeat.characterId,
                ev,
                banterSeqRef.current,
                false,
                'card',
              ),
            );
          }
        } catch (err) {
          if (!cancelled) {
            setErrorMsg(err instanceof Error ? err.message : 'CPU turn failed.');
          }
        }
      })();
    }, getCpuTurnDelayMs());

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewMode, soloState, getClient, persistSoloState]);

  async function handleStartSolo(config: TableSetupConfig) {
    setBusy(true);
    setErrorMsg(null);
    setSelectedCard(null);
    try {
      const opp = pickCpuOpponent(config);
      const seats: GinRummySeat[] = [
        {
          index: 0,
          kind: 'human',
          displayName: services.activeProfile.name || 'You',
          connected: true,
          expression: 'idle',
        },
        {
          index: 1,
          kind: 'cpu',
          characterId: opp.id,
          displayName: opp.name,
          difficulty: config.difficulty,
          connected: true,
          expression: 'idle',
        },
      ];
      const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
      savePreset({
        opponentCount: config.opponentCount,
        difficulty: config.difficulty,
        opponents: config.opponents,
        rules: { targetScore, variant },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, targetScore, variant);
      const snap = await client.snapshotForSeat(res.state, 0);
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setSoloSnapshot(snap);
      setViewMode('solo');
      void persistSoloState(res.state);
      banterSeqRef.current += 1;
      setSoloBanter(
        createOfflineBanter(1, opp.id, 'game_start', banterSeqRef.current, false, 'card'),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Gin Rummy.');
    } finally {
      setBusy(false);
    }
  }

  async function handleHostOnline() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/card-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          gameId: 'ginrummy',
          seatCount: 2,
          options: {
            targetScore,
            variant,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Could not create table (${res.status})`);
      }
      const data = (await res.json()) as { room: { code: string } };
      setOnlineRoomCode(data.room.code);
      setViewMode('online_room');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to host table.');
    } finally {
      setBusy(false);
    }
  }

  function handleJoinOnline() {
    const cleaned = joinCodeInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleaned.length !== 6) {
      setErrorMsg('Enter a 6-character room code.');
      return;
    }
    setErrorMsg(null);
    setOnlineRoomCode(cleaned);
    setViewMode('online_room');
  }

  async function dispatchAction(action: GinRummyAction) {
    setErrorMsg(null);
    if (action.kind !== 'discard' && action.kind !== 'knock') {
      setSelectedCard(null);
    }
    if (viewMode === 'online_room') {
      cardRoom.sendAction(action);
      if (action.kind === 'discard' || action.kind === 'knock') {
        setSelectedCard(null);
      }
      return;
    }
    if (!soloState) {
      return;
    }
    try {
      const client = getClient();
      const res = await client.applyAction(soloState, 0, action);
      setSoloState(res.state);
      if (action.kind === 'discard' || action.kind === 'knock') {
        setSelectedCard(null);
      }
      void persistSoloState(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Move rejected.');
    }
  }

  const activeSnapshot: GinRummySeatSnapshot | null = useMemo(() => {
    if (viewMode === 'online_room' && cardRoom.room?.driverState) {
      return cardRoom.room.driverState;
    }
    if (viewMode === 'solo' && soloSnapshot) {
      return soloSnapshot;
    }
    return null;
  }, [viewMode, cardRoom.room, soloSnapshot]);

  const activeBanter: BanterMessage | null =
    viewMode === 'online_room' ? cardRoom.activeBanter : soloBanter;

  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  useEffect(() => {
    const next = activeSnapshot;
    const prev = prevSnapRef.current;
    prevSnapRef.current = next;
    if (!next) {
      return;
    }
    const seatCount = next.seats.length;
    const anchorFor = (seatIdx: number) =>
      seatToChoreographyAnchor(seatIdx, next.viewerSeat, seatCount);

    if (!prev || next.handNumber > prev.handNumber) {
      void choreography.animateShuffle().then(() =>
        choreography.animateDeal(
          next.seats.map((s) => anchorFor(s.index)),
          5,
        ),
      );
      return;
    }
    if (
      viewMode === 'online_room' &&
      prev.activeSeat !== next.viewerSeat &&
      next.activeSeat === next.viewerSeat
    ) {
      audio.playTurnPing();
    }
    if (next.stockCount < prev.stockCount) {
      void choreography.animateDrawCard(
        'stock',
        anchorFor(prev.activeSeat),
        prev.activeSeat === next.viewerSeat,
      );
    } else if (next.discardCount < prev.discardCount) {
      void choreography.animateDrawCard('discard', anchorFor(prev.activeSeat), true);
    } else if (next.discardCount > prev.discardCount && next.discardTop) {
      void choreography.animatePlayCard(
        anchorFor(prev.activeSeat),
        'discard',
        codeToCard(next.discardTop),
        true,
      );
    }
    if (
      (prev.phase !== 'hand_summary' && next.phase === 'hand_summary') ||
      (prev.phase !== 'finished' && next.phase === 'finished')
    ) {
      audio.playChime();
    }
  }, [activeSnapshot, audio, choreography, viewMode]);

  // Render Setup screen
  if (viewMode === 'setup') {
    return (
      <section className="hs-gr-screen" aria-label="Gin Rummy setup">
        <div className="hs-gr-topbar">
          <button type="button" className="hs-gr-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-gr-title">Gin Rummy</h1>
          <span />
        </div>

        <div className="hs-gr-option-bar" role="group" aria-label="Match length">
          <span className="hs-gr-label">Target Score</span>
          <div className="hs-gr-header-meta">
            <button
              type="button"
              className={targetScore === 50 ? 'hs-gr-btn-primary' : 'hs-gr-btn-secondary'}
              aria-pressed={targetScore === 50}
              onClick={() => setTargetScore(50)}
            >
              50 pts
            </button>
            <button
              type="button"
              className={targetScore === 100 ? 'hs-gr-btn-primary' : 'hs-gr-btn-secondary'}
              aria-pressed={targetScore === 100}
              onClick={() => setTargetScore(100)}
            >
              100 pts
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-gr-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Solo 1v1 vs. CPU"
          minOpponents={1}
          maxOpponents={1}
          defaultOpponentCount={preset.opponentCount}
          defaultDifficulty={preset.difficulty}
          initialOpponents={preset.opponents}
          resetKey={resetKey}
          onResetDefaults={resetToDefaults}
          savedMatch={
            soloState && soloState.phase !== 'finished'
              ? {
                  modeLabel: 'Solo vs. CPU',
                  progressLabel: `Hand ${soloState.handNumber ?? 1}`,
                  onResume: () => setViewMode('solo'),
                  onDiscard: () => {
                    setSoloState(null);
                    void services.storage.deleteSave('solo').catch(() => {});
                  },
                }
              : null
          }
          rulesSlot={
            <div className="hs-ct-setup-group">
              <span className="hs-ct-setup-label">Variant</span>
              <div className="hs-ct-setup-pills" role="group" aria-label="Gin Rummy variant">
                {(
                  [
                    { id: 'standard', label: 'Standard' },
                    { id: 'straight_gin', label: 'Straight Gin' },
                    { id: 'oklahoma', label: 'Oklahoma Gin' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={variant === opt.id}
                    onClick={() => setVariant(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-gr-online-card" aria-label="Online multiplayer">
            <h2 className="hs-gr-title">Play 1v1 Online with Family</h2>
            <div className="hs-gr-join-row">
              <button
                type="button"
                className="hs-gr-btn-primary"
                onClick={() => setViewMode('online_entry')}
              >
                Host / Join Table
              </button>
            </div>
          </section>
        ) : null}
      </section>
    );
  }

  // Render Online Host / Join entry (never shown to guests)
  if (viewMode === 'online_entry' && !isGuest) {
    return (
      <section className="hs-gr-screen" aria-label="Gin Rummy online">
        <div className="hs-gr-topbar">
          <button
            type="button"
            className="hs-gr-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-gr-title">Gin Rummy Online</h1>
          <span />
        </div>

        <div className="hs-gr-online-card">
          <h2 className="hs-gr-title">Host a 1v1 Table</h2>
          <div className="hs-ct-setup-pills" role="group" aria-label="Gin Rummy variant">
            {(
              [
                { id: 'standard', label: 'Standard' },
                { id: 'straight_gin', label: 'Straight Gin' },
                { id: 'oklahoma', label: 'Oklahoma Gin' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={variant === opt.id}
                onClick={() => setVariant(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="hs-gr-join-row" role="group" aria-label="Target score">
            {[50, 100].map((pts) => (
              <button
                key={pts}
                type="button"
                className={targetScore === pts ? 'hs-gr-btn-primary' : 'hs-gr-btn-secondary'}
                aria-pressed={targetScore === pts}
                onClick={() => setTargetScore(pts as 50 | 100)}
              >
                {pts} pts
              </button>
            ))}
            <button
              type="button"
              className="hs-gr-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-gr-online-card">
          <h2 className="hs-gr-title">Join with Code</h2>
          <div className="hs-gr-join-row">
            <input
              type="text"
              className="hs-gr-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-gr-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-gr-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-gr-screen">
        <CardTableLobby
          title="Gin Rummy"
          room={cardRoom.room}
          connectionStatus={cardRoom.connectionStatus}
          isGuest={isGuest}
          onConfigureCpu={cardRoom.configureCpu}
          onSwapSeat={(target) => cardRoom.swapSeat(target)}
          onStart={cardRoom.startGame}
          onLeave={() => {
            cardRoom.leave();
            setOnlineRoomCode(null);
            setViewMode('setup');
          }}
          onPlaySolo={() => setViewMode('setup')}
        />
      </div>
    );
  }

  // Render Active Tabletop
  if (!activeSnapshot) {
    return null;
  }

  const isOnline = viewMode === 'online_room';
  const viewerSeat = activeSnapshot.viewerSeat;
  const oppSeatIdx = 1 - viewerSeat;
  const isMyTurn = activeSnapshot.activeSeat === viewerSeat;
  const isFirstDraw = activeSnapshot.phase === 'first_draw';
  const isDraw = activeSnapshot.phase === 'draw';
  const isDiscard = activeSnapshot.phase === 'discard';

  const { codes: orderedCodes } = sortGinRummyHand(
    activeSnapshot.myHand,
    activeSnapshot.selfEval,
    sortMode,
  );
  const myHandCards = orderedCodes.map(codeToCard);
  const legalDiscardSet = new Set(activeSnapshot.legalDiscards);
  const knockDiscardSet = new Set(activeSnapshot.knockDiscards);
  const ginDiscardSet = new Set(activeSnapshot.ginDiscards ?? []);

  const validSelected = selectedCard && orderedCodes.includes(selectedCard) ? selectedCard : null;
  const selectedIndices = new Set<number>();
  if (validSelected) {
    const idx = orderedCodes.indexOf(validSelected);
    if (idx >= 0) {
      selectedIndices.add(idx);
    }
  }

  const playableIndices = new Set<number>();
  if (isDiscard && isMyTurn) {
    orderedCodes.forEach((code, idx) => {
      if (legalDiscardSet.has(code)) {
        playableIndices.add(idx);
      }
    });
  }

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const oppMeta = activeSnapshot.seats[oppSeatIdx];
  const oppRoomSeat = isOnline && oppMeta ? cardRoom.room?.seats[oppMeta.index] : undefined;
  const opponentSeats: SeatDisplayInfo[] = oppMeta
    ? [
        {
          seatIndex: oppMeta.index,
          kind: oppMeta.kind,
          displayName: oppMeta.displayName,
          characterId: oppMeta.characterId,
          difficulty: oppMeta.difficulty,
          cardCount: oppMeta.handCount,
          connected: oppRoomSeat ? oppRoomSeat.connected : oppMeta.connected,
          disconnectedAt: oppRoomSeat?.disconnectedAt,
          canHostTakeover: Boolean(
            isOnline &&
            viewerIsHost &&
            activeSnapshot.phase !== 'finished' &&
            oppMeta.kind === 'human' &&
            oppRoomSeat &&
            !oppRoomSeat.connected,
          ),
          statusLabel: `${oppMeta.score} pts${oppMeta.index === activeSnapshot.dealerSeat ? ' · D' : ''}`,
          isActiveTurn: activeSnapshot.activeSeat === oppMeta.index,
          expression:
            activeBanter && activeBanter.seatIndex === oppMeta.index
              ? activeBanter.expression
              : activeSnapshot.phase === 'finished'
                ? oppMeta.index === activeSnapshot.winnerSeat
                  ? 'celebrating'
                  : 'shocked'
                : activeSnapshot.activeSeat === oppMeta.index
                  ? 'thinking'
                  : 'idle',
        },
      ]
    : [];
  const myScore = activeSnapshot.scores[viewerSeat] ?? 0;
  const oppScore = activeSnapshot.scores[oppSeatIdx] ?? 0;
  const activeSeatMeta = activeSnapshot.seats[activeSnapshot.activeSeat];

  const canDiscardSelected =
    isDiscard && isMyTurn && Boolean(validSelected && legalDiscardSet.has(validSelected));
  const canKnockSelected =
    isDiscard && isMyTurn && Boolean(validSelected && knockDiscardSet.has(validSelected));

  const headerPillText =
    activeSnapshot.phase === 'finished'
      ? 'Match Over'
      : activeSnapshot.phase === 'hand_summary'
        ? `Hand ${activeSnapshot.handNumber} Done`
        : isMyTurn
          ? isFirstDraw
            ? 'Take or Pass'
            : isDraw
              ? 'Draw a Card'
              : 'Discard / Knock'
          : `${activeSeatMeta?.displayName ?? 'Opponent'}'s Turn`;

  return (
    <>
      <CardTableShell
        ariaLabel="Gin Rummy table"
        header={
          <div className="hs-gr-topbar">
            <button
              type="button"
              className="hs-gr-btn-secondary"
              onClick={() => {
                if (isOnline) {
                  cardRoom.leave();
                  setOnlineRoomCode(null);
                }
                services.onExitToLibrary();
              }}
            >
              Exit
            </button>
            <h1 className="hs-gr-title">Gin Rummy</h1>
            <span className="hs-gr-turn-pill" data-mine={isMyTurn ? 'true' : undefined}>
              {headerPillText}
            </span>
          </div>
        }
        opponents={opponentSeats}
        activeBanter={banterQueue.activeBanter}
        speakingSeatIndex={banterQueue.speakingSeatIndex}
        isVoicePlaying={banterQueue.isVoicePlaying}
        captionsEnabled={captionsEnabled}
        cpuBanterEnabled={cpuBanterEnabled}
        cardBack={cardSettings.cardBack}
        tableTheme={cardSettings.tableTheme}
        faceStyle={cardSettings.cardFaceStyle}
        howToPlay={
          {
            title: 'Gin Rummy',
            summary: 'Form sets and runs to minimize deadwood and knock or go Gin.',
            activeHouseRules: [
              `Target: ${activeSnapshot.targetScore} pts`,
              activeSnapshot.variant === 'oklahoma'
                ? `Oklahoma Gin (Max Knock: ${activeSnapshot.maxKnockDeadwood ?? 10}${activeSnapshot.doublePoints ? ', 2× Spades' : ''})`
                : activeSnapshot.variant === 'straight_gin'
                  ? 'Straight Gin (0 deadwood only)'
                  : 'Standard Gin Rummy (Max Knock: 10)',
            ],
            sections: [
              {
                heading: 'How to Play',
                bullets: [
                  'Draw 1 card from Stock or Discard, then discard 1 card.',
                  'Melds are sets (3–4 same rank) or runs (3+ consecutive same suit).',
                  'Knock when your deadwood is at or below the hand limit.',
                ],
              },
              {
                heading: 'Scoring',
                bullets: [
                  'Knock: difference in deadwood after opponent layoffs.',
                  'Gin: +25 bonus · Big Gin (11 cards melded): +31 · Undercut: +25.',
                ],
              },
            ],
          } satisfies HowToPlayContent
        }
        choreography={choreography}
        audioControls={audioControls}
        systemNotice={isOnline ? cardRoom.systemNotice : null}
        onHostTakeoverSeat={
          isOnline
            ? (seatIndex) => {
                void cardRoom.takeoverSeatWithCpu(seatIndex).catch((err) => {
                  setErrorMsg(err instanceof Error ? err.message : 'CPU takeover failed.');
                });
              }
            : undefined
        }
        onDismissBanter={(id) => {
          banterQueue.dismiss(id);
          if (isOnline) {
            cardRoom.dismissBanter(id);
          } else {
            setSoloBanter((curr) => (curr?.id === id ? null : curr));
          }
        }}
        centerContent={
          <div className="hs-gr-felt-zone">
            <div className="hs-gr-status-row">
              <span className="hs-gr-status-pill">
                You {myScore} · {oppMeta?.displayName ?? 'Opp'} {oppScore} /{' '}
                {activeSnapshot.targetScore}
              </span>
              <span className="hs-gr-status-pill" aria-live="polite">
                Deadwood: {activeSnapshot.selfEval.deadwoodPoints}
              </span>
              {activeSnapshot.variant === 'oklahoma' ? (
                <span className="hs-gr-status-pill">
                  Max Knock: {activeSnapshot.maxKnockDeadwood ?? 10}
                  {activeSnapshot.doublePoints ? ' · 2× Spades' : ''}
                </span>
              ) : activeSnapshot.variant === 'straight_gin' ? (
                <span className="hs-gr-status-pill">Straight Gin</span>
              ) : null}
            </div>

            <div className="hs-gr-piles">
              <div
                className="hs-gr-pile-col"
                ref={(el) => choreography.registerAnchor('stock', el)}
              >
                <button
                  type="button"
                  className="hs-gr-pile-btn"
                  aria-label="Draw from stock"
                  data-draw-ready={
                    isMyTurn && isDraw && activeSnapshot.canDrawStock ? 'true' : undefined
                  }
                  disabled={!activeSnapshot.canDrawStock}
                  onClick={() => void dispatchAction({ kind: 'draw_stock' })}
                >
                  <CardBack size="md" pattern={cardSettings.cardBack} />
                </button>
                <span className="hs-gr-pile-meta">Stock ({activeSnapshot.stockCount})</span>
              </div>

              <div
                className="hs-gr-pile-col"
                ref={(el) => choreography.registerAnchor('discard', el)}
              >
                {activeSnapshot.discardTop ? (
                  <button
                    type="button"
                    className="hs-gr-pile-btn"
                    aria-label={
                      canDiscardSelected && validSelected
                        ? `Discard ${validSelected} onto discard pile`
                        : 'Take top discard'
                    }
                    data-draw-ready={
                      (isMyTurn && (isDraw || isFirstDraw) && activeSnapshot.canDrawDiscard) ||
                      (canDiscardSelected && Boolean(validSelected))
                        ? 'true'
                        : undefined
                    }
                    disabled={
                      !activeSnapshot.canDrawDiscard &&
                      !(canDiscardSelected && Boolean(validSelected))
                    }
                    onClick={() => {
                      if (canDiscardSelected && validSelected) {
                        void dispatchAction({ kind: 'discard', card: validSelected });
                      } else {
                        void dispatchAction({ kind: 'draw_discard' });
                      }
                    }}
                  >
                    <PlayingCard
                      card={codeToCard(activeSnapshot.discardTop)}
                      size="md"
                      faceStyle={cardSettings.cardFaceStyle}
                    />
                  </button>
                ) : (
                  <div className="hs-gr-pile-empty" aria-label="Empty discard pile">
                    Empty
                  </div>
                )}
                <span className="hs-gr-pile-meta">Discard ({activeSnapshot.discardCount})</span>
              </div>
            </div>

            <div className="hs-gr-actions-row">
              {isMyTurn && isFirstDraw ? (
                <>
                  <button
                    type="button"
                    className="hs-gr-btn-primary"
                    disabled={!activeSnapshot.canDrawDiscard}
                    onClick={() => void dispatchAction({ kind: 'draw_discard' })}
                  >
                    Take Upcard
                  </button>
                  <button
                    type="button"
                    className="hs-gr-btn-secondary"
                    disabled={!activeSnapshot.canPassUpcard}
                    onClick={() => void dispatchAction({ kind: 'pass_upcard' })}
                  >
                    Pass Upcard
                  </button>
                </>
              ) : null}

              {isMyTurn && isDraw ? (
                <>
                  <button
                    type="button"
                    className="hs-gr-btn-primary"
                    disabled={!activeSnapshot.canDrawStock}
                    onClick={() => void dispatchAction({ kind: 'draw_stock' })}
                  >
                    Draw Stock
                  </button>
                  <button
                    type="button"
                    className="hs-gr-btn-secondary"
                    disabled={!activeSnapshot.canDrawDiscard}
                    onClick={() => void dispatchAction({ kind: 'draw_discard' })}
                  >
                    Draw Discard
                  </button>
                </>
              ) : null}

              {isMyTurn && isDiscard ? (
                <>
                  {activeSnapshot.canBigGin ? (
                    <button
                      type="button"
                      className="hs-gr-btn-primary"
                      onClick={() => void dispatchAction({ kind: 'knock' })}
                    >
                      Big Gin!
                    </button>
                  ) : null}
                  {canKnockSelected && validSelected && ginDiscardSet.has(validSelected) ? (
                    <button
                      type="button"
                      className="hs-gr-btn-primary"
                      onClick={() => void dispatchAction({ kind: 'knock', card: validSelected })}
                    >
                      Gin!
                    </button>
                  ) : canKnockSelected && validSelected ? (
                    <button
                      type="button"
                      className="hs-gr-btn-primary"
                      onClick={() => void dispatchAction({ kind: 'knock', card: validSelected })}
                    >
                      Knock
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={
                      canKnockSelected || activeSnapshot.canBigGin
                        ? 'hs-gr-btn-secondary'
                        : 'hs-gr-btn-primary'
                    }
                    disabled={!canDiscardSelected || !validSelected}
                    onClick={() => {
                      if (validSelected) {
                        void dispatchAction({ kind: 'discard', card: validSelected });
                      }
                    }}
                  >
                    {validSelected ? `Discard ${validSelected}` : 'Select Card'}
                  </button>
                </>
              ) : null}
            </div>

            <div className="hs-gr-sort-row" role="group" aria-label="Sort hand">
              {(['melds', 'rank', 'suit'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={
                    sortMode === mode
                      ? 'hs-gr-btn-primary hs-gr-btn-sm'
                      : 'hs-gr-btn-secondary hs-gr-btn-sm'
                  }
                  aria-pressed={sortMode === mode}
                  onClick={() => setSortMode(mode)}
                >
                  {mode === 'melds' ? 'Melds' : mode === 'rank' ? 'Rank' : 'Suit'}
                </button>
              ))}
            </div>

            {errorMsg ? (
              <p className="hs-gr-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        hand={
          <PlayerHand
            cards={myHandCards}
            faceStyle={cardSettings.cardFaceStyle}
            playableIndices={isDiscard && isMyTurn ? playableIndices : undefined}
            selectedIndices={selectedIndices}
            disabled={false}
            onCardActivate={(_card, index) => {
              const code = orderedCodes[index];
              if (!code) {
                return;
              }
              setSelectedCard((curr) => (curr === code ? null : code));
            }}
          />
        }
      />

      <HandSummaryModal
        open={activeSnapshot.phase === 'hand_summary'}
        handNumber={activeSnapshot.handNumber}
        targetScore={activeSnapshot.targetScore}
        viewerSeat={viewerSeat}
        scores={activeSnapshot.scores}
        seats={activeSnapshot.seats}
        result={activeSnapshot.lastHandResult}
        onNextHand={() => void dispatchAction({ kind: 'next_hand' })}
      />

      <MatchEndModal
        open={activeSnapshot.phase === 'finished'}
        winnerSeat={activeSnapshot.winnerSeat}
        scores={activeSnapshot.scores}
        seats={activeSnapshot.seats}
        viewerSeat={viewerSeat}
        isHost={viewerIsHost}
        isOnline={isOnline}
        onPlayAgain={() => {
          if (isOnline) {
            cardRoom.rematch();
          } else {
            void services.storage.deleteSave('solo').catch(() => {});
            setSoloState(null);
            setSoloSnapshot(null);
            setViewMode('setup');
          }
        }}
        onBackToPlay={() => {
          if (isOnline) {
            cardRoom.leave();
            setOnlineRoomCode(null);
          } else {
            void services.storage.deleteSave('solo').catch(() => {});
          }
          services.onExitToLibrary();
        }}
      />
    </>
  );
}
