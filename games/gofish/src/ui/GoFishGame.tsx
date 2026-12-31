import {
  CardBack,
  CardTableLobby,
  CardTableShell,
  CPU_CHARACTERS,
  getCardGamesSettings,
  PlayerHand,
  recordSoloCardMatch,
  seatToChoreographyAnchor,
  TableSetup,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type Card,
  type CharacterId,
  type HowToPlayContent,
  type Rank,
  type SeatDisplayInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseGoFishLaunchMode } from '../metadata';
import {
  codeToCard,
  createOfflineBanter,
  formatRankPlural,
  formatTurnEvent,
  sortHandCodes,
  type GoFishAskAction,
  type GoFishGameState,
  type GoFishRoundSummary,
  type GoFishSaveState,
  type GoFishSeat,
  type GoFishSeatSnapshot,
} from '../types';
import { createGoFishWasmClient, type GoFishWasmClient } from '../wasm/goFishWasmClient';
import './gofish.css';
import { RoundEndModal } from './RoundEndModal';

export interface GoFishGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

function pickCpuRoster(config: TableSetupConfig): { id: CharacterId; name: string }[] {
  const used = new Set<CharacterId>();
  const picks: { id: CharacterId; name: string }[] = [];
  for (const sel of config.opponents) {
    if (sel !== 'random') {
      const found = CPU_CHARACTERS.find((c) => c.id === sel);
      if (found) {
        used.add(found.id);
        picks.push({ id: found.id, name: found.name });
        continue;
      }
    }
    const available = CPU_CHARACTERS.filter((c) => !used.has(c.id));
    const pool = available.length > 0 ? available : CPU_CHARACTERS;
    const chosen = pool[Math.floor(Math.random() * pool.length)] ?? CPU_CHARACTERS[0]!;
    used.add(chosen.id);
    picks.push({ id: chosen.id, name: chosen.name });
  }
  return picks;
}

function buildSnapshotFromSoloState(
  state: GoFishGameState,
  viewerSeat: number,
): GoFishSeatSnapshot {
  const myHand = state.hands[viewerSeat] ?? [];
  const isTurn = state.status === 'playing' && state.activeSeat === viewerSeat;
  const targetSeats: number[] = [];
  const rankSet = new Set<Rank>();
  const actions: GoFishAskAction[] = [];

  if (isTurn) {
    for (let i = 0; i < state.seats.length; i++) {
      if (i !== viewerSeat && (state.hands[i]?.length ?? 0) > 0) {
        targetSeats.push(i);
      }
    }
    for (const code of myHand) {
      rankSet.add(codeToCard(code).rank);
    }
  }
  const ranks = [...rankSet].sort((a, b) => a - b);
  for (const t of targetSeats) {
    for (const r of ranks) {
      actions.push({ targetSeat: t, rank: r });
    }
  }

  return {
    status: state.status,
    viewerSeat,
    activeSeat: state.activeSeat,
    pondCount: state.pond.length,
    goAgainOnWish: state.goAgainOnWish ?? true,
    emptyHandDrawCount: state.emptyHandDrawCount ?? 1,
    myHand,
    legalMoves: { targetSeats, ranks, actions },
    seats: state.seats.map((s, idx) => ({
      index: s.index,
      kind: s.kind,
      userId: s.userId,
      characterId: s.characterId,
      displayName: s.displayName,
      difficulty: s.difficulty,
      connected: s.connected,
      expression: s.expression,
      handCount: state.hands[idx]?.length ?? 0,
      books: state.books[idx] ?? [],
    })),
    winnerSeats: state.winnerSeats,
    turnCount: state.turnCount,
    lastEvent: state.lastEvent,
  };
}

const GF_DEFAULT_PRESET = {
  opponentCount: 3,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: { goAgainOnWish: true, emptyHandDrawCount: 1 as 1 | 3 },
};

const GF_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { goAgainOnWish: true, emptyHandDrawCount: 3 as 1 | 3 },
};

export function GoFishGame({ services, initialMode }: GoFishGameProps) {
  const launch = parseGoFishLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'gofish',
    GF_DEFAULT_PRESET,
    GF_CHILD_DEFAULTS,
  );
  const goAgainOnWish = preset.rules.goAgainOnWish;
  const emptyHandDrawCount = preset.rules.emptyHandDrawCount;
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
  const prevSnapRef = useRef<GoFishSeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [soloState, setSoloState] = useState<GoFishGameState | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedRank, setSelectedRank] = useState<Rank | null>(null);
  const [selectedTargetSeat, setSelectedTargetSeat] = useState<number | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [hostSeatCount, setHostSeatCount] = useState(4);
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<GoFishWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createGoFishWasmClient();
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
        const parsed = JSON.parse(envelope.payload) as GoFishSaveState | null;
        if (parsed?.state && parsed.state.status === 'playing') {
          soloSavedElapsedRef.current = parsed.elapsedMs ?? 0;
          soloElapsedStartRef.current = Date.now();
          setSoloState(parsed.state);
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

  const persistSoloState = useCallback(
    async (next: GoFishGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.status === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const isTie = next.winnerSeats.length > 1;
          const inTop = next.winnerSeats.includes(0);
          recordSoloCardMatch(services, {
            matchId: `solo:gofish:${next.seed}`,
            gameId: 'gofish',
            won: !isTie && inTop,
            tied: isTie && inTop,
            highlights: { booksCompleted: next.books[0]?.length ?? 0 },
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: GoFishSaveState = {
        gameId: 'gofish',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'gofish',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `gofish:${next.seed}`,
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
  const cardRoom = useCardRoom<GoFishSeatSnapshot, GoFishRoundSummary>({
    roomCode: onlineRoomCode,
    enabled: viewMode === 'online_room' && Boolean(onlineRoomCode) && !isGuest,
  });

  // Drive solo CPU turns via WASM Worker.
  useEffect(() => {
    if (viewMode !== 'solo' || !soloState || soloState.status !== 'playing') {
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
    try {
      const cpuPicks = pickCpuRoster(config);
      const seats: GoFishSeat[] = [
        {
          index: 0,
          kind: 'human',
          displayName: services.activeProfile.name || 'You',
          connected: true,
          expression: 'idle',
        },
        ...cpuPicks.map((pick, idx) => ({
          index: idx + 1,
          kind: 'cpu' as const,
          characterId: pick.id,
          displayName: pick.name,
          difficulty: config.difficulty,
          connected: true,
          expression: 'idle' as const,
        })),
      ];
      const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
      savePreset({
        opponentCount: config.opponentCount,
        difficulty: config.difficulty,
        opponents: config.opponents,
        rules: { goAgainOnWish, emptyHandDrawCount },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, { goAgainOnWish, emptyHandDrawCount });
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setSelectedRank(null);
      setSelectedTargetSeat(null);
      setViewMode('solo');
      void persistSoloState(res.state);
      const firstCpu = seats[1];
      if (firstCpu?.characterId) {
        banterSeqRef.current += 1;
        setSoloBanter(
          createOfflineBanter(
            firstCpu.index,
            firstCpu.characterId,
            'game_start',
            banterSeqRef.current,
            false,
            'card',
          ),
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Go Fish.');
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
          gameId: 'gofish',
          seatCount: hostSeatCount,
          options: {
            goAgainOnWish,
            emptyHandDrawCount,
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

  async function dispatchAsk(action: GoFishAskAction) {
    setErrorMsg(null);
    if (viewMode === 'online_room') {
      cardRoom.sendAction(action);
      return;
    }
    if (!soloState) {
      return;
    }
    try {
      const client = getClient();
      const res = await client.applyAction(soloState, 0, action);
      setSoloState(res.state);
      void persistSoloState(res.state);
      const ev = res.events[res.events.length - 1];
      const targetCpu = res.state.seats[action.targetSeat];
      if (ev && targetCpu?.kind === 'cpu' && targetCpu.characterId) {
        const cpuEv = ev === 'win_round' ? 'lose_round' : ev;
        banterSeqRef.current += 1;
        setSoloBanter(
          createOfflineBanter(
            targetCpu.index,
            targetCpu.characterId,
            cpuEv,
            banterSeqRef.current,
            false,
            'card',
          ),
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ask rejected.');
    }
  }

  const activeSnapshot: GoFishSeatSnapshot | null = useMemo(() => {
    if (viewMode === 'online_room' && cardRoom.room?.driverState) {
      return cardRoom.room.driverState;
    }
    if (viewMode === 'solo' && soloState) {
      return buildSnapshotFromSoloState(soloState, 0);
    }
    return null;
  }, [viewMode, cardRoom.room, soloState]);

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

    if (!prev) {
      void choreography.animateShuffle().then(() =>
        choreography.animateDeal(
          next.seats.map((s) => anchorFor(s.index)),
          seatCount === 2 ? 7 : 5,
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
    if (next.lastEvent && next.turnCount !== prev.turnCount) {
      if (next.lastEvent.cardsTransferred > 0) {
        void choreography.animatePassCards(
          anchorFor(next.lastEvent.targetSeat),
          anchorFor(next.lastEvent.askerSeat),
          next.lastEvent.cardsTransferred,
        );
      } else if (next.lastEvent.wentFishing) {
        void choreography.animateDrawCard(
          'stock',
          anchorFor(next.lastEvent.askerSeat),
          next.lastEvent.askerSeat === next.viewerSeat,
        );
      }
      if (next.lastEvent.booksCompleted && next.lastEvent.booksCompleted.length > 0) {
        audio.playChime();
      }
    }
    if (prev.status !== 'finished' && next.status === 'finished') {
      audio.playChime();
    }
  }, [activeSnapshot, audio, choreography, viewMode]);

  // Derived valid selections
  const effectiveRank: Rank | null = useMemo(() => {
    if (!activeSnapshot) {
      return null;
    }
    if (selectedRank !== null && activeSnapshot.legalMoves.ranks.includes(selectedRank)) {
      return selectedRank;
    }
    return activeSnapshot.legalMoves.ranks[0] ?? null;
  }, [activeSnapshot, selectedRank]);

  const effectiveTargetSeat: number | null = useMemo(() => {
    if (!activeSnapshot) {
      return null;
    }
    if (
      selectedTargetSeat !== null &&
      activeSnapshot.legalMoves.targetSeats.includes(selectedTargetSeat)
    ) {
      return selectedTargetSeat;
    }
    return activeSnapshot.legalMoves.targetSeats[0] ?? null;
  }, [activeSnapshot, selectedTargetSeat]);

  // Render Setup screen
  if (viewMode === 'setup') {
    return (
      <section className="hs-gf-screen" aria-label="Go Fish setup">
        <div className="hs-gf-topbar">
          <button type="button" className="hs-gf-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-gf-title">Go Fish</h1>
          <span />
        </div>

        {errorMsg ? (
          <p className="hs-gf-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Solo vs. CPU"
          minOpponents={1}
          maxOpponents={3}
          defaultOpponentCount={preset.opponentCount}
          defaultDifficulty={preset.difficulty}
          initialOpponents={preset.opponents}
          resetKey={resetKey}
          onResetDefaults={resetToDefaults}
          savedMatch={
            soloState && soloState.status !== 'finished'
              ? {
                  modeLabel: 'Solo vs. CPU',
                  progressLabel: `Turn ${soloState.turnCount ?? 0}`,
                  onResume: () => setViewMode('solo'),
                  onDiscard: () => {
                    setSoloState(null);
                    void services.storage.deleteSave('solo').catch(() => {});
                  },
                }
              : null
          }
          rulesSlot={
            <>
              <label className="hs-ct-rule-toggle">
                <input
                  type="checkbox"
                  checked={goAgainOnWish}
                  onChange={(e) => updateRules({ goAgainOnWish: e.target.checked })}
                />
                <span>Go Again on Wish</span>
              </label>
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Empty-Hand Refill</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Empty-hand refill">
                  {([1, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className="hs-ct-pill-btn"
                      aria-pressed={emptyHandDrawCount === cnt}
                      onClick={() => updateRules({ emptyHandDrawCount: cnt })}
                    >
                      {cnt} {cnt === 1 ? 'card' : 'cards'}
                    </button>
                  ))}
                </div>
              </div>
            </>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-gf-online-card" aria-label="Online multiplayer">
            <h2 className="hs-gf-title">Play Online with Family</h2>
            <div className="hs-gf-join-row">
              <button
                type="button"
                className="hs-gf-btn-primary"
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
      <section className="hs-gf-screen" aria-label="Go Fish online">
        <div className="hs-gf-topbar">
          <button
            type="button"
            className="hs-gf-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-gf-title">Go Fish Online</h1>
          <span />
        </div>

        <div className="hs-gf-online-card">
          <h2 className="hs-gf-title">Host a Table</h2>
          <div className="hs-gf-join-row">
            <label className="hs-ct-rule-toggle">
              <input
                type="checkbox"
                checked={goAgainOnWish}
                onChange={(e) => updateRules({ goAgainOnWish: e.target.checked })}
              />
              <span>Go Again on Wish</span>
            </label>
            <div className="hs-ct-setup-pills" role="group" aria-label="Empty-hand refill">
              {([1, 3] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={emptyHandDrawCount === cnt}
                  onClick={() => updateRules({ emptyHandDrawCount: cnt })}
                >
                  Refill: {cnt} {cnt === 1 ? 'card' : 'cards'}
                </button>
              ))}
            </div>
          </div>
          <div className="hs-gf-join-row" role="group" aria-label="Seat count">
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                type="button"
                className={hostSeatCount === count ? 'hs-gf-btn-primary' : 'hs-gf-btn-secondary'}
                aria-pressed={hostSeatCount === count}
                onClick={() => setHostSeatCount(count)}
              >
                {count} Seats
              </button>
            ))}
            <button
              type="button"
              className="hs-gf-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-gf-online-card">
          <h2 className="hs-gf-title">Join with Code</h2>
          <div className="hs-gf-join-row">
            <input
              type="text"
              className="hs-gf-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-gf-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-gf-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-gf-screen">
        <CardTableLobby
          title="Go Fish"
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
  const isMyTurn =
    activeSnapshot.status === 'playing' && activeSnapshot.activeSeat === activeSnapshot.viewerSeat;

  const sortedHandCodes = sortHandCodes(activeSnapshot.myHand);
  const myHandCards: Card[] = sortedHandCodes.map(codeToCard);
  const selectedIndices = new Set<number>();
  const playableIndices = new Set<number>();
  if (isMyTurn) {
    myHandCards.forEach((card, idx) => {
      playableIndices.add(idx);
      if (effectiveRank !== null && card.rank === effectiveRank) {
        selectedIndices.add(idx);
      }
    });
  }

  const viewerIsHost = isOnline
    ? Boolean(cardRoom.room?.seats[activeSnapshot.viewerSeat]?.isHost)
    : true;
  const winnerSet = new Set(activeSnapshot.winnerSeats);
  const opponentSeats: SeatDisplayInfo[] = activeSnapshot.seats
    .filter((s) => s.index !== activeSnapshot.viewerSeat)
    .map((s) => {
      const bookCount = s.books.length;
      const roomSeat = isOnline ? cardRoom.room?.seats[s.index] : undefined;
      return {
        seatIndex: s.index,
        kind: s.kind,
        displayName: s.displayName,
        characterId: s.characterId,
        difficulty: s.difficulty,
        cardCount: s.handCount,
        connected: roomSeat ? roomSeat.connected : s.connected,
        disconnectedAt: roomSeat?.disconnectedAt,
        canHostTakeover: Boolean(
          isOnline &&
          viewerIsHost &&
          activeSnapshot.status === 'playing' &&
          s.kind === 'human' &&
          roomSeat &&
          !roomSeat.connected,
        ),
        statusLabel: bookCount === 1 ? '1 book' : `${bookCount} books`,
        isActiveTurn: activeSnapshot.activeSeat === s.index && activeSnapshot.status === 'playing',
        expression:
          activeBanter && activeBanter.seatIndex === s.index
            ? activeBanter.expression
            : activeSnapshot.status === 'finished'
              ? winnerSet.has(s.index)
                ? 'celebrating'
                : 'shocked'
              : activeSnapshot.activeSeat === s.index
                ? 'thinking'
                : 'idle',
      };
    });
  const activeSeatMeta = activeSnapshot.seats[activeSnapshot.activeSeat];
  const targetSeatMeta =
    effectiveTargetSeat !== null ? activeSnapshot.seats[effectiveTargetSeat] : undefined;
  const canSubmitAsk = isMyTurn && effectiveRank !== null && effectiveTargetSeat !== null;
  const eligibleOpponents = activeSnapshot.seats.filter(
    (s) => s.index !== activeSnapshot.viewerSeat,
  );
  const eventSummary = formatTurnEvent(
    activeSnapshot.lastEvent,
    activeSnapshot.seats,
    activeSnapshot.viewerSeat,
  );

  return (
    <>
      <CardTableShell
        ariaLabel="Go Fish table"
        header={
          <div className="hs-gf-topbar">
            <button
              type="button"
              className="hs-gf-btn-secondary"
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
            <h1 className="hs-gf-title">Go Fish</h1>
            <span className="hs-gf-turn-pill" data-mine={isMyTurn ? 'true' : undefined}>
              {activeSnapshot.status === 'finished'
                ? 'Game Over'
                : isMyTurn
                  ? 'Your Turn'
                  : `${activeSeatMeta?.displayName ?? 'Player'}'s Turn`}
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
            title: 'Go Fish',
            summary: 'Collect 4-of-a-kind books by asking opponents for ranks in your hand.',
            activeHouseRules: [
              (activeSnapshot.goAgainOnWish ?? true)
                ? 'Go Again on Wish: On'
                : 'Go Again on Wish: Off',
              `Empty-Hand Refill: ${activeSnapshot.emptyHandDrawCount ?? 1}`,
            ],
            sections: [
              {
                heading: 'How to Play',
                bullets: [
                  'Pick an opponent and ask for any rank you already hold.',
                  'If they have it, they hand over all matching cards and you go again.',
                  'If not, draw 1 card from the pond.',
                ],
              },
              {
                heading: 'Winning',
                bullets: [
                  'Four cards of the same rank automatically form a book.',
                  'Most books when all 13 are collected wins!',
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
          <div className="hs-gf-felt-zone">
            <div className="hs-gf-center-top">
              <div className="hs-gf-pond-wrap">
                <div
                  className="hs-gf-pond-anchor"
                  role="img"
                  aria-label={`Pond (${activeSnapshot.pondCount} cards remaining)`}
                  ref={(el) => choreography.registerAnchor('stock', el)}
                >
                  <CardBack size="md" pattern={cardSettings.cardBack} />
                  <span className="hs-gf-pond-badge" aria-hidden="true">
                    {activeSnapshot.pondCount}
                  </span>
                </div>
                <span className="hs-gf-pile-label">Pond</span>
              </div>

              <div
                className="hs-gf-books-strip"
                aria-label="Completed books"
                data-seats={activeSnapshot.seats.length}
              >
                {activeSnapshot.seats.map((seat) => (
                  <span
                    key={seat.index}
                    className="hs-gf-book-chip"
                    data-mine={seat.index === activeSnapshot.viewerSeat ? 'true' : undefined}
                  >
                    {seat.index === activeSnapshot.viewerSeat ? 'You' : seat.displayName}:{' '}
                    {seat.books.length}
                  </span>
                ))}
              </div>
            </div>

            <p className="hs-gf-event-pill" role="status" aria-live="polite">
              {eventSummary}
            </p>

            {errorMsg ? (
              <p className="hs-gf-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        footer={
          isMyTurn ? (
            <div className="hs-gf-ask-bar" role="region" aria-label="Ask an opponent">
              <div className="hs-gf-target-row" role="group" aria-label="Choose opponent">
                {eligibleOpponents.map((opp) => {
                  const hasCards = opp.handCount > 0;
                  const isSelected = opp.index === effectiveTargetSeat;
                  return (
                    <button
                      key={opp.index}
                      type="button"
                      className="hs-gf-target-btn"
                      aria-pressed={isSelected}
                      disabled={!hasCards}
                      onClick={() => setSelectedTargetSeat(opp.index)}
                    >
                      {opp.displayName} ({opp.handCount})
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="hs-gf-btn-primary"
                disabled={!canSubmitAsk}
                onClick={() => {
                  if (effectiveTargetSeat !== null && effectiveRank !== null) {
                    void dispatchAsk({ targetSeat: effectiveTargetSeat, rank: effectiveRank });
                  }
                }}
              >
                {canSubmitAsk && targetSeatMeta && effectiveRank !== null
                  ? `Ask ${targetSeatMeta.displayName} for ${formatRankPlural(effectiveRank)}`
                  : 'Select a Card & Player'}
              </button>
            </div>
          ) : undefined
        }
        hand={
          <PlayerHand
            cards={myHandCards}
            faceStyle={cardSettings.cardFaceStyle}
            playableIndices={playableIndices}
            selectedIndices={selectedIndices}
            disabled={!isMyTurn}
            onCardActivate={(card) => setSelectedRank(card.rank)}
          />
        }
      />

      <RoundEndModal
        open={activeSnapshot.status === 'finished'}
        winnerSeats={activeSnapshot.winnerSeats}
        seats={activeSnapshot.seats}
        viewerSeat={activeSnapshot.viewerSeat}
        isHost={viewerIsHost}
        isOnline={isOnline}
        onPlayAgain={() => {
          if (isOnline) {
            cardRoom.rematch();
          } else {
            setSoloState(null);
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
