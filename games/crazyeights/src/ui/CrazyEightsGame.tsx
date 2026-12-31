import {
  CardBack,
  CardTableLobby,
  CardTableShell,
  CPU_CHARACTERS,
  getCardGamesSettings,
  isRedSuit,
  PlayerHand,
  PlayingCard,
  recordSoloCardMatch,
  seatToChoreographyAnchor,
  SUIT_NAMES,
  TableSetup,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type Card,
  type CharacterId,
  type HowToPlayContent,
  type SeatDisplayInfo,
  type Suit,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseCrazyEightsLaunchMode } from '../metadata';
import {
  cardToCode,
  codeToCard,
  createOfflineBanter,
  type CrazyEightsAction,
  type CrazyEightsGameState,
  type CrazyEightsRoundSummary,
  type CrazyEightsSaveState,
  type CrazyEightsSeat,
  type CrazyEightsSeatSnapshot,
  type DrawRule,
} from '../types';
import {
  createCrazyEightsWasmClient,
  type CrazyEightsWasmClient,
} from '../wasm/crazyEightsWasmClient';
import './crazyeights.css';
import { RoundEndModal } from './RoundEndModal';
import { SuitPickerModal } from './SuitPickerModal';

export interface CrazyEightsGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

const SUIT_SYMBOLS: Readonly<Record<Suit, string>> = {
  C: '♣',
  D: '♦',
  H: '♥',
  S: '♠',
};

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
  state: CrazyEightsGameState,
  viewerSeat: number,
): CrazyEightsSeatSnapshot {
  const topCode = state.discard[state.discard.length - 1] ?? '2C';
  const top = codeToCard(topCode);
  const myHand = state.hands[viewerSeat] ?? [];
  const phase = state.phase ?? (state.status === 'finished' ? 'finished' : 'playing');
  const isPlayingPhase = state.status === 'playing' && phase === 'playing';
  const playableCards =
    isPlayingPhase && state.activeSeat === viewerSeat
      ? myHand.filter((code) => {
          const c = codeToCard(code);
          return c.rank === 8 || c.suit === state.activeSuit || c.rank === top.rank;
        })
      : [];
  const hasDrawSource = state.stock.length > 0 || state.discard.length > 1;
  const canDraw =
    isPlayingPhase &&
    state.activeSeat === viewerSeat &&
    (state.drawRule === 'draw_until_playable'
      ? playableCards.length === 0 && hasDrawSource
      : !state.drawnThisTurn && hasDrawSource);
  const canPass =
    isPlayingPhase &&
    state.activeSeat === viewerSeat &&
    (state.drawRule === 'draw_until_playable'
      ? playableCards.length === 0 && !hasDrawSource
      : state.drawnThisTurn || !hasDrawSource);

  const winnerSeats =
    state.winnerSeats && state.winnerSeats.length > 0
      ? state.winnerSeats
      : state.winnerSeat >= 0
        ? [state.winnerSeat]
        : [];

  return {
    status: state.status,
    phase,
    viewerSeat,
    activeSeat: isPlayingPhase ? state.activeSeat : -1,
    activeSuit: state.activeSuit,
    topDiscard: topCode,
    stockCount: state.stock.length,
    discardCount: state.discard.length,
    drawRule: state.drawRule,
    drawnThisTurn: state.drawnThisTurn && state.activeSeat === viewerSeat,
    myHand,
    legalMoves: { playableCards, canDraw, canPass },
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
      score: state.scores[idx] ?? 0,
      totalScore: state.totalScores?.[idx] ?? 0,
    })),
    winnerSeat: state.winnerSeat,
    winnerSeats,
    isTie: winnerSeats.length > 1,
    targetScore: state.targetScore ?? 0,
    handNumber: state.handNumber ?? 1,
    handPointsAwarded: state.handPointsAwarded ?? 0,
    lastHandWinnerSeat: state.lastHandWinnerSeat ?? -1,
    totalScores: state.totalScores,
    canNextHand: state.phase === 'hand_summary',
    turnCount: state.turnCount,
    finishReason: state.finishReason,
  };
}

const CE_DEFAULT_PRESET = {
  opponentCount: 3,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: { drawRule: 'draw_one_then_pass' as DrawRule, targetScore: 0 },
};

const CE_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { drawRule: 'draw_one_then_pass' as DrawRule, targetScore: 0 },
};

const CE_TARGET_OPTIONS = [0, 100, 150, 200] as const;

export function CrazyEightsGame({ services, initialMode }: CrazyEightsGameProps) {
  const launch = parseCrazyEightsLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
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
  const prevSnapRef = useRef<CrazyEightsSeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'crazyeights',
    CE_DEFAULT_PRESET,
    CE_CHILD_DEFAULTS,
  );

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const drawRule = preset.rules.drawRule;
  const targetScore = preset.rules.targetScore;
  const setDrawRule = useCallback(
    (next: DrawRule) => updateRules({ drawRule: next }),
    [updateRules],
  );
  const setTargetScore = useCallback(
    (next: number) => updateRules({ targetScore: next }),
    [updateRules],
  );
  const [soloState, setSoloState] = useState<CrazyEightsGameState | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingEightCode, setPendingEightCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [hostSeatCount, setHostSeatCount] = useState(4);
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<CrazyEightsWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createCrazyEightsWasmClient();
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
        const parsed = JSON.parse(envelope.payload) as CrazyEightsSaveState | null;
        if (parsed?.state && parsed.state.status === 'playing') {
          soloSavedElapsedRef.current = parsed.elapsedMs ?? 0;
          soloElapsedStartRef.current = Date.now();
          setSoloState(parsed.state);
          setDrawRule(parsed.state.drawRule);
          setViewMode('solo');
        }
      })
      .catch(() => {
        // Corrupt save ignored cleanly.
      });
    return () => {
      active = false;
    };
  }, [services.storage]);

  const persistSoloState = useCallback(
    async (next: CrazyEightsGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.status === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const winners =
            next.winnerSeats && next.winnerSeats.length > 0
              ? next.winnerSeats
              : next.winnerSeat >= 0
                ? [next.winnerSeat]
                : [];
          const isTie = winners.length > 1;
          const inTop = winners.includes(0);
          const won = !isTie && inTop;
          recordSoloCardMatch(services, {
            matchId: `solo:crazyeights:${next.seed}`,
            gameId: 'crazyeights',
            won,
            tied: isTie && inTop,
            highlights: won && (next.targetScore ?? 0) > 0 ? { multiRoundWins: 1 } : undefined,
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: CrazyEightsSaveState = {
        gameId: 'crazyeights',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'crazyeights',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `crazyeights:${next.seed}`,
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

  // Server-backed online card room hook (only active when onlineRoomCode is set).
  const cardRoom = useCardRoom<CrazyEightsSeatSnapshot, CrazyEightsRoundSummary>({
    roomCode: onlineRoomCode,
    enabled: viewMode === 'online_room' && Boolean(onlineRoomCode) && !isGuest,
  });

  // Drive solo CPU turns via WASM Worker.
  useEffect(() => {
    if (
      viewMode !== 'solo' ||
      !soloState ||
      soloState.status !== 'playing' ||
      (soloState.phase ?? 'playing') !== 'playing'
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
    try {
      const cpuPicks = pickCpuRoster(config);
      const seats: CrazyEightsSeat[] = [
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
        rules: { drawRule, targetScore },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, drawRule, targetScore);
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setPendingEightCode(null);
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Crazy Eights.');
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
          gameId: 'crazyeights',
          seatCount: hostSeatCount,
          options: {
            drawRule,
            targetScore,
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

  async function dispatchPlayerAction(action: CrazyEightsAction) {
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Move rejected.');
    }
  }

  function handleCardActivate(card: Card, handCodes: readonly string[], index: number) {
    const code = handCodes[index] ?? cardToCode(card);
    if (card.rank === 8) {
      setPendingEightCode(code);
      return;
    }
    void dispatchPlayerAction({ kind: 'play_card', card: code });
  }

  const activeSnapshot: CrazyEightsSeatSnapshot | null = useMemo(() => {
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
    if (next.topDiscard && next.topDiscard !== prev.topDiscard) {
      void choreography.animatePlayCard(
        anchorFor(prev.activeSeat),
        'discard',
        codeToCard(next.topDiscard),
        true,
      );
    } else if (next.stockCount < prev.stockCount) {
      void choreography.animateDrawCard(
        'stock',
        anchorFor(prev.activeSeat),
        prev.activeSeat === next.viewerSeat,
      );
    }
    if (prev.status !== 'finished' && next.status === 'finished') {
      audio.playChime();
    }
  }, [activeSnapshot, audio, choreography, viewMode]);

  // Render Setup screen
  if (viewMode === 'setup') {
    return (
      <section className="hs-ce-screen" aria-label="Crazy Eights setup">
        <div className="hs-ce-topbar">
          <button type="button" className="hs-ce-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-ce-title">Crazy Eights</h1>
          <span />
        </div>

        {errorMsg ? (
          <p className="hs-ce-error" role="alert">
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
            <div className="hs-ct-rules-row">
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Draw Rule</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Draw rule">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={drawRule === 'draw_one_then_pass'}
                    onClick={() => setDrawRule('draw_one_then_pass')}
                  >
                    Draw 1 &amp; Pass
                  </button>
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={drawRule === 'draw_until_playable'}
                    onClick={() => setDrawRule('draw_until_playable')}
                  >
                    Draw Until Playable
                  </button>
                </div>
              </div>
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Match Length</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Target score">
                  {CE_TARGET_OPTIONS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      className="hs-ct-pill-btn"
                      aria-pressed={targetScore === val}
                      onClick={() => setTargetScore(val)}
                    >
                      {val === 0 ? 'Single Hand' : `First to ${val}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-ce-online-card" aria-label="Online multiplayer">
            <h2 className="hs-ce-title">Play Online with Family</h2>
            <div className="hs-ce-join-row">
              <button
                type="button"
                className="hs-ce-btn-primary"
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
      <section className="hs-ce-screen" aria-label="Crazy Eights online">
        <div className="hs-ce-topbar">
          <button
            type="button"
            className="hs-ce-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-ce-title">Crazy Eights Online</h1>
          <span />
        </div>

        <div className="hs-ce-online-card">
          <h2 className="hs-ce-title">Host a Table</h2>
          <div className="hs-ce-join-row" role="group" aria-label="Draw rule">
            <button
              type="button"
              className={
                drawRule === 'draw_one_then_pass' ? 'hs-ce-btn-primary' : 'hs-ce-btn-secondary'
              }
              aria-pressed={drawRule === 'draw_one_then_pass'}
              onClick={() => setDrawRule('draw_one_then_pass')}
            >
              Draw 1 &amp; Pass
            </button>
            <button
              type="button"
              className={
                drawRule === 'draw_until_playable' ? 'hs-ce-btn-primary' : 'hs-ce-btn-secondary'
              }
              aria-pressed={drawRule === 'draw_until_playable'}
              onClick={() => setDrawRule('draw_until_playable')}
            >
              Draw Until Playable
            </button>
          </div>
          <div className="hs-ct-setup-pills" role="group" aria-label="Target score">
            {CE_TARGET_OPTIONS.map((val) => (
              <button
                key={val}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={targetScore === val}
                onClick={() => setTargetScore(val)}
              >
                {val === 0 ? 'Single Hand' : `First to ${val}`}
              </button>
            ))}
          </div>
          <div className="hs-ce-join-row" role="group" aria-label="Seat count">
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                type="button"
                className={hostSeatCount === count ? 'hs-ce-btn-primary' : 'hs-ce-btn-secondary'}
                aria-pressed={hostSeatCount === count}
                onClick={() => setHostSeatCount(count)}
              >
                {count} Seats
              </button>
            ))}
            <button
              type="button"
              className="hs-ce-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-ce-online-card">
          <h2 className="hs-ce-title">Join with Code</h2>
          <div className="hs-ce-join-row">
            <input
              type="text"
              className="hs-ce-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-ce-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-ce-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-ce-screen">
        <CardTableLobby
          title="Crazy Eights"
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

  // Render Active Tabletop (both Solo WASM and Online CardRoom)
  if (!activeSnapshot) {
    return null;
  }

  const isOnline = viewMode === 'online_room';
  const activePhase =
    activeSnapshot.phase ?? (activeSnapshot.status === 'finished' ? 'finished' : 'playing');
  const activeTarget = activeSnapshot.targetScore ?? 0;
  const isHandSummary = activePhase === 'hand_summary';
  const isMyTurn =
    activePhase === 'playing' &&
    activeSnapshot.status === 'playing' &&
    activeSnapshot.activeSeat === activeSnapshot.viewerSeat;
  const topDiscardCard = codeToCard(activeSnapshot.topDiscard);
  const myHandCards = activeSnapshot.myHand.map(codeToCard);
  const playableSet = new Set<number>();
  if (isMyTurn) {
    const legalCodes = new Set(activeSnapshot.legalMoves.playableCards);
    activeSnapshot.myHand.forEach((code, idx) => {
      if (legalCodes.has(code)) {
        playableSet.add(idx);
      }
    });
  }

  const viewerIsHost = isOnline
    ? Boolean(cardRoom.room?.seats[activeSnapshot.viewerSeat]?.isHost)
    : true;
  const opponentSeats: SeatDisplayInfo[] = activeSnapshot.seats
    .filter((s) => s.index !== activeSnapshot.viewerSeat)
    .map((s) => {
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
        isActiveTurn: activeSnapshot.activeSeat === s.index && activeSnapshot.status === 'playing',
        expression:
          activeBanter && activeBanter.seatIndex === s.index
            ? activeBanter.expression
            : activeSnapshot.status === 'finished'
              ? s.index === activeSnapshot.winnerSeat
                ? 'celebrating'
                : 'shocked'
              : activeSnapshot.activeSeat === s.index
                ? 'thinking'
                : 'idle',
      };
    });
  const activeSeatMeta = activeSnapshot.seats[activeSnapshot.activeSeat];
  const activeSuitRed = isRedSuit(activeSnapshot.activeSuit);

  const activeHouseRules: string[] = [];
  if (activeTarget > 0) {
    activeHouseRules.push(`Multi-Round to ${activeTarget}`);
  }
  activeHouseRules.push(
    activeSnapshot.drawRule === 'draw_until_playable' ? 'Draw Until Playable' : 'Draw 1 & Pass',
  );

  const howToPlay: HowToPlayContent = {
    title: 'Crazy Eights',
    summary: 'Be the first to play all cards in your hand by matching suit or rank.',
    activeHouseRules,
    sections: [
      {
        heading: 'How to Play',
        bullets: [
          'Play any card matching the active suit or top discard rank.',
          '8s are wild—play an 8 anytime and choose the next active suit.',
          'If you cannot play, draw from the stock pile.',
        ],
      },
      {
        heading: 'Scoring',
        bullets: [
          '8s = 50 pts · K, Q, J, 10 = 10 pts · Ace = 1 pt · 2–9 = face value.',
          'In multi-round matches, the hand winner earns the sum of opponents’ remaining cards.',
        ],
      },
    ],
  };

  return (
    <>
      <CardTableShell
        ariaLabel="Crazy Eights table"
        header={
          <div className="hs-ce-topbar">
            <button
              type="button"
              className="hs-ce-btn-secondary"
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
            <h1 className="hs-ce-title">Crazy Eights</h1>
            <span className="hs-ce-turn-pill" data-mine={isMyTurn ? 'true' : undefined}>
              {activeSnapshot.status === 'finished'
                ? 'Round Over'
                : isHandSummary
                  ? `Hand ${activeSnapshot.handNumber ?? 1} Done`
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
        howToPlay={howToPlay}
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
          <div className="hs-ce-felt-zone">
            <div className="hs-ce-piles">
              <div className="hs-ce-pile-wrap">
                <div
                  className="hs-ce-draw-anchor"
                  ref={(el) => choreography.registerAnchor('stock', el)}
                >
                  <button
                    type="button"
                    className="hs-ce-draw-btn"
                    disabled={!isMyTurn || !activeSnapshot.legalMoves.canDraw}
                    aria-label={`Draw pile (${activeSnapshot.stockCount} cards remaining)`}
                    onClick={() => void dispatchPlayerAction({ kind: 'draw_card' })}
                  >
                    <CardBack size="md" pattern={cardSettings.cardBack} />
                  </button>
                  <span className="hs-ce-stock-badge" aria-hidden="true">
                    {activeSnapshot.stockCount}
                  </span>
                </div>
                <span className="hs-ce-pile-label">Draw</span>
              </div>

              <div
                className="hs-ce-pile-wrap"
                ref={(el) => choreography.registerAnchor('discard', el)}
              >
                <PlayingCard
                  card={topDiscardCard}
                  size="md"
                  faceStyle={cardSettings.cardFaceStyle}
                  ariaLabel={`Discard pile top card`}
                />
                <span className="hs-ce-pile-label">Discard</span>
              </div>
            </div>

            <div
              className={`hs-ce-active-suit ${activeSuitRed ? 'hs-ce-suit-red' : 'hs-ce-suit-black'}`}
              aria-label={`Active suit ${SUIT_NAMES[activeSnapshot.activeSuit]}`}
            >
              <span aria-hidden="true">{SUIT_SYMBOLS[activeSnapshot.activeSuit]}</span>
              <span>Active Suit: {SUIT_NAMES[activeSnapshot.activeSuit]}</span>
            </div>

            {activeTarget > 0 ? (
              <div className="hs-ce-header-meta" aria-label="Match scoreboard">
                <span className="hs-ce-turn-pill">
                  Hand {activeSnapshot.handNumber ?? 1} · Target {activeTarget}
                </span>
                {activeSnapshot.seats.map((s) => (
                  <span key={s.index} className="hs-ce-pile-label">
                    {s.index === activeSnapshot.viewerSeat ? 'You' : s.displayName}:{' '}
                    {s.totalScore ?? activeSnapshot.totalScores?.[s.index] ?? 0}
                  </span>
                ))}
              </div>
            ) : null}

            {errorMsg ? (
              <p className="hs-ce-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        footer={
          isMyTurn && activeSnapshot.legalMoves.canPass ? (
            <button
              type="button"
              className="hs-ce-btn-secondary"
              onClick={() => void dispatchPlayerAction({ kind: 'pass_turn' })}
            >
              Pass Turn
            </button>
          ) : undefined
        }
        hand={
          <PlayerHand
            cards={myHandCards}
            faceStyle={cardSettings.cardFaceStyle}
            tapToConfirmMode={cardSettings.tapToConfirm}
            playableIndices={playableSet}
            disabled={!isMyTurn}
            onCardActivate={(card, index) => handleCardActivate(card, activeSnapshot.myHand, index)}
          />
        }
      />

      <SuitPickerModal
        open={pendingEightCode !== null}
        onPickSuit={(suit) => {
          const code = pendingEightCode;
          setPendingEightCode(null);
          if (code) {
            void dispatchPlayerAction({ kind: 'play_card', card: code, declaredSuit: suit });
          }
        }}
        onCancel={() => setPendingEightCode(null)}
      />

      <RoundEndModal
        open={activeSnapshot.status === 'finished' || isHandSummary}
        winnerSeat={
          isHandSummary
            ? (activeSnapshot.lastHandWinnerSeat ?? activeSnapshot.winnerSeat)
            : activeSnapshot.winnerSeat
        }
        winnerSeats={activeSnapshot.winnerSeats}
        totalScores={activeSnapshot.totalScores}
        finishReason={activeSnapshot.finishReason}
        seats={activeSnapshot.seats}
        viewerSeat={activeSnapshot.viewerSeat}
        isHost={viewerIsHost}
        isOnline={isOnline}
        isHandSummary={isHandSummary}
        handNumber={activeSnapshot.handNumber ?? 1}
        handPointsAwarded={activeSnapshot.handPointsAwarded ?? 0}
        targetScore={activeTarget}
        onNextHand={() => void dispatchPlayerAction({ kind: 'next_hand' })}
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
