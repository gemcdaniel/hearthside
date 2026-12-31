import {
  BoardTableSetup,
  BoardTableShell,
  CardTableLobby,
  createOfflineBanter,
  getCardGamesSettings,
  getCharacterById,
  recordSoloCardMatch,
  resolveRandomOpponents,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type HowToPlayContent,
  type PassAndPlayPlayerConfig,
  type TableSetupConfig,
} from '@hearthside/board-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { REVERSI_SCHEMA_VERSION, parseReversiLaunchMode } from '../metadata';
import type {
  ReversiGameState,
  ReversiOpeningStyle,
  ReversiOptions,
  ReversiSaveState,
  ReversiSeat,
  ReversiSeatSnapshot,
} from '../types';
import { createReversiWasmClient, type ReversiWasmClient } from '../wasm/reversiWasmClient';
import './reversi.css';

export interface ReversiGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => ReversiWasmClient;
}

type ReversiRules = {
  openingStyle: ReversiOpeningStyle;
  showHints: boolean;
};

const RV_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random'] as const,
  rules: {
    openingStyle: 'cross' as ReversiOpeningStyle,
    showHints: true as boolean,
  } satisfies ReversiRules,
};

const RV_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    openingStyle: 'cross' as ReversiOpeningStyle,
    showHints: true as boolean,
  } satisfies ReversiRules,
};

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): ReversiSeat[] {
  const cid = resolveRandomOpponents(setup.opponents, 1)[0]!;
  const meta = getCharacterById(cid);
  return [
    {
      index: 0,
      kind: 'human',
      displayName: hostName,
      avatarId: hostAvatarId,
      accentColor: hostAccent,
    },
    {
      index: 1,
      kind: 'cpu',
      displayName: meta.name,
      characterId: cid,
      difficulty: setup.difficulty,
    },
  ];
}

export function ReversiGame({ services, initialMode, wasmClientFactory }: ReversiGameProps) {
  const launch = useMemo(() => parseReversiLaunchMode(initialMode), [initialMode]);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = useMemo(() => getCardGamesSettings(services.settings), [services.settings]);
  const {
    audio,
    audioControls,
    banterQueue,
    captionsEnabled,
    effectiveAdultBanter,
    getCpuTurnDelayMs,
    waitBeforeCpuTurn,
  } = useCardTableRuntime(services, cardSettings);
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'reversi',
    RV_DEFAULT_PRESET,
    RV_CHILD_DEFAULTS,
  );
  const options: ReversiOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<ReversiGameState | null>(null);
  const [history, setHistory] = useState<readonly ReversiGameState[]>([]);
  const [snapshot, setSnapshot] = useState<ReversiSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<ReversiWasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const prevOnlineMoveCountRef = useRef<number>(0);

  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createReversiWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const persistSolo = useCallback(
    async (st: ReversiGameState, hist: readonly ReversiGameState[]) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: ReversiSaveState = {
        state: st,
        history: hist,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: REVERSI_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'reversi',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `reversi:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Dark ${st.discCounts[0]} · Light ${st.discCounts[1]}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: ReversiGameState, events: readonly string[]) => {
      if (events.length === 0 || !cardSettings.cpuBanterEnabled) return;
      const cpuSeat = st.seats.find((s) => s.kind === 'cpu' && s.characterId);
      if (!cpuSeat || !cpuSeat.characterId) return;
      const msg = createOfflineBanter(
        cpuSeat.index,
        cpuSeat.characterId,
        events[events.length - 1]!,
        banterSeqRef.current++,
        effectiveAdultBanter,
        'board',
      );
      setSoloBanter({ ...msg, speakerName: cpuSeat.displayName });
    },
    [cardSettings.cpuBanterEnabled, effectiveAdultBanter],
  );

  const syncSnapshot = useCallback(
    async (
      st: ReversiGameState,
      hist: readonly ReversiGameState[],
      persist = true,
      pnp = false,
    ) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setHistory(hist);
      setSnapshot(snap);
      if (st.phase === 'finished' && recordedMatchRef.current !== `rv-${st.seed}`) {
        recordedMatchRef.current = `rv-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `reversi-solo-${st.seed}`,
            gameId: 'reversi',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: {
              cornersTaken: st.cornersTaken[0] ?? 0,
              bigFlips: st.bigFlips[0] ?? 0,
            },
          });
        }
      }
      if (persist && !pnp) {
        await persistSolo(st, hist);
      }
    },
    [audio, getClient, persistSolo, services],
  );

  useEffect(() => {
    if (launch.mode === 'online' || launch.mode === 'pass_and_play' || launch.roomCode) return;
    let active = true;
    void services.storage
      .loadSave<string>('solo')
      .then(async (env) => {
        if (!active || !env || typeof env.payload !== 'string') return;
        const parsed = JSON.parse(env.payload) as ReversiSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        if (parsed.options) {
          updateRules({
            openingStyle: parsed.options.openingStyle === 'parallel' ? 'parallel' : 'cross',
            showHints: Boolean(parsed.options.showHints),
          });
        }
        await syncSnapshot(parsed.state, parsed.history ?? [], false);
        if (active) setMode('solo');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launch.mode, launch.roomCode, services.storage, syncSnapshot, updateRules]);

  const startSolo = useCallback(
    async (cfg: TableSetupConfig) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      savePreset({
        opponentCount: 1,
        difficulty: cfg.difficulty,
        opponents: cfg.opponents,
        rules: options,
      });
      await audio.unlock();
      const seats = buildSeats(
        services.activeProfile.name || 'You',
        services.activeProfile.avatarId,
        services.activeProfile.accentColor,
        cfg,
      );
      try {
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const res = await getClient().newGame(seed, seats, options);
        setMode('solo');
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Reversi.');
      } finally {
        setBusy(false);
      }
    },
    [
      audio,
      busy,
      emitBanterEvents,
      getClient,
      options,
      savePreset,
      services.activeProfile,
      syncSnapshot,
    ],
  );

  const startPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      await audio.unlock();
      const firstIdx = players[1]?.pawnId === 'dark' ? 1 : 0;
      const secondIdx = firstIdx === 0 ? 1 : 0;
      const seats: ReversiSeat[] = [
        {
          index: 0,
          kind: 'human',
          displayName: players[firstIdx]?.name || 'Player 1',
          avatarId: services.activeProfile.avatarId,
          accentColor: services.activeProfile.accentColor,
        },
        {
          index: 1,
          kind: 'human',
          displayName: players[secondIdx]?.name || 'Player 2',
          avatarId: services.activeProfile.avatarId,
          accentColor: services.activeProfile.accentColor,
        },
      ];
      try {
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const res = await getClient().newGame(seed, seats, options);
        setMode('pass_and_play');
        await syncSnapshot(res.state, [], false, true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options, services.activeProfile, syncSnapshot],
  );

  const placeSolo = useCallback(
    async (row: number, col: number) => {
      const pnp = mode === 'pass_and_play';
      if (!gameState || gameState.phase !== 'playing') return;
      if (!pnp && gameState.turn !== 0) return;
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, { type: 'place', row, col });
        audio.playTileFlip();
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, [...history, gameState], !pnp, pnp);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid move.');
      }
    },
    [audio, emitBanterEvents, gameState, getClient, history, mode, syncSnapshot],
  );

  const handleUndo = useCallback(async () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1]!;
    const pnp = mode === 'pass_and_play';
    await syncSnapshot(prev, history.slice(0, -1), !pnp, pnp);
  }, [history, mode, syncSnapshot]);

  useEffect(() => {
    if (mode !== 'solo' || !gameState || gameState.phase !== 'playing') return;
    const active = gameState.seats[gameState.turn];
    if (!active || active.kind !== 'cpu') return;
    const delay = fastBots ? 40 : getCpuTurnDelayMs();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!fastBots) await waitBeforeCpuTurn();
          if (cancelled) return;
          const act = await getClient().computeBotAction(
            gameState,
            active.index,
            active.characterId ?? 'maya',
            active.difficulty ?? 'medium',
          );
          if (cancelled) return;
          const res = await getClient().applyAction(gameState, active.index, act);
          if (cancelled) return;
          audio.playTileFlip();
          emitBanterEvents(res.state, res.events);
          await syncSnapshot(res.state, history);
        } catch {
          // Ignore stale state on unmount.
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    audio,
    emitBanterEvents,
    fastBots,
    gameState,
    getClient,
    getCpuTurnDelayMs,
    history,
    mode,
    syncSnapshot,
    waitBeforeCpuTurn,
  ]);

  const cardRoom = useCardRoom<ReversiSeatSnapshot>({
    roomCode: onlineCode,
    enabled: Boolean(
      onlineCode && (mode === 'online_lobby' || mode === 'online_playing') && !isGuest,
    ),
  });

  useEffect(() => {
    if (
      mode === 'online_lobby' &&
      (cardRoom.room?.status === 'playing' || cardRoom.room?.status === 'finished')
    ) {
      setMode('online_playing');
    }
  }, [cardRoom.room?.status, mode]);

  const activeSnap = mode === 'online_playing' ? (cardRoom.room?.driverState ?? null) : snapshot;
  const isOnline = mode === 'online_playing';

  useEffect(() => {
    if (!isOnline || !activeSnap) {
      prevOnlineTurnRef.current = null;
      return;
    }
    if (activeSnap.moveCount > prevOnlineMoveCountRef.current) {
      audio.playTileFlip();
    }
    prevOnlineMoveCountRef.current = activeSnap.moveCount;
    const prevTurn = prevOnlineTurnRef.current;
    prevOnlineTurnRef.current = activeSnap.turn;
    if (
      prevTurn !== null &&
      prevTurn !== activeSnap.viewerSeat &&
      activeSnap.turn === activeSnap.viewerSeat &&
      activeSnap.phase === 'playing'
    ) {
      audio.playTurnPing();
    }
  }, [activeSnap, audio, isOnline]);

  const activeBanter = isOnline ? cardRoom.activeBanter : soloBanter;
  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'Reversi',
      summary: 'Place a disc to bracket and flip rival discs in all 8 directions.',
      activeHouseRules: [
        `Opening: ${options.openingStyle === 'parallel' ? 'Parallel' : 'Standard Cross'}`,
        options.showHints ? 'Legal Move Hints: On' : 'Legal Move Hints: Off',
      ],
      sections: [
        {
          heading: 'Bracketing & Passes',
          bullets: [
            'Every move must flank at least one line of opponent discs horizontally, vertically, or diagonally.',
            'If a player has no legal moves, their turn is automatically passed.',
          ],
        },
        {
          heading: 'Winning',
          bullets: [
            'When the board fills or neither player can move, the most discs wins (equal count is a Tie).',
          ],
        },
      ],
    }),
    [options.openingStyle, options.showHints],
  );

  const handleHostOnline = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/card-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          gameId: 'reversi',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Reversi room.');
      const data = (await res.json()) as { room: { code: string } };
      setOnlineCode(data.room.code);
      setMode('online_lobby');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to host room.');
    } finally {
      setBusy(false);
    }
  }, [busy, cardSettings.cpuSpeed, cardSettings.tieSpeedToBanter, effectiveAdultBanter, options]);

  if (mode === 'setup') {
    return (
      <BoardTableSetup
        testId="reversi-setup"
        title="Reversi"
        defaultDifficulty={preset.difficulty}
        initialOpponents={preset.opponents}
        initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
        savedMatch={
          gameState && snapshot && gameState.phase !== 'finished'
            ? {
                modeLabel: gameState.seats.every((s) => s.kind === 'human')
                  ? 'Pass & Play'
                  : 'Solo vs. CPU',
                progressLabel: `Move ${gameState.moveCount}`,
                onResume: () =>
                  setMode(
                    gameState.seats.every((s) => s.kind === 'human') ? 'pass_and_play' : 'solo',
                  ),
                onDiscard: () => {
                  setGameState(null);
                  setSnapshot(null);
                  setHistory([]);
                  void services.storage.deleteSave('solo').catch(() => {});
                },
              }
            : null
        }
        passAndPlay={{
          minPlayers: 2,
          maxPlayers: 2,
          defaultPlayerCount: 2,
          defaultFirstPlayerName: services.activeProfile.name || 'Player 1',
          uniquePawns: true,
          pawnOptions: [
            { id: 'dark', label: 'Dark (1st)' },
            { id: 'light', label: 'Light (2nd)' },
          ],
          confirmLabel: 'Start Pass & Play',
          onStartPassAndPlay: (players) => void startPassAndPlay(players),
        }}
        resetKey={resetKey}
        onResetDefaults={resetToDefaults}
        howToPlay={howToPlay}
        errorMsg={errorMsg}
        busy={busy}
        isGuest={isGuest}
        onExit={services.onExitToLibrary}
        onStartSolo={(cfg) => void startSolo(cfg)}
        onOpenOnline={() => {
          setErrorMsg(null);
          setMode('online_entry');
        }}
        rulesSlot={
          <div className="hs-ct-setup-group">
            <span className="hs-ct-setup-label">Opening Style</span>
            <div className="hs-ct-setup-pills">
              {(
                [
                  { id: 'cross', label: 'Standard Cross' },
                  { id: 'parallel', label: 'Parallel' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.openingStyle === opt.id}
                  onClick={() => updateRules({ openingStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="hs-ct-setup-label">Legal Move Hints</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.showHints}
                onClick={() => updateRules({ showHints: !options.showHints })}
              >
                {options.showHints ? 'Hints: On' : 'Hints: Off'}
              </button>
            </div>
          </div>
        }
      />
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="reversi-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Reversi Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Host a 1v1 Table</strong>
          <div className="hs-ct-setup-pills">
            {(['cross', 'parallel'] as const).map((op) => (
              <button
                key={op}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.openingStyle === op}
                onClick={() => updateRules({ openingStyle: op })}
              >
                {op === 'cross' ? 'Standard Cross' : 'Parallel'}
              </button>
            ))}
            <button
              type="button"
              className="hs-ct-pill-btn"
              aria-pressed={options.showHints}
              onClick={() => updateRules({ showHints: !options.showHints })}
            >
              {options.showHints ? 'Hints: On' : 'Hints: Off'}
            </button>
          </div>
          <button
            type="button"
            className="hs-bt-btn hs-bt-btn-primary"
            disabled={busy}
            onClick={() => void handleHostOnline()}
          >
            {busy ? 'Creating…' : 'Host Table'}
          </button>
        </div>
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Join with Code</strong>
          <div className="hs-bt-header-left">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="K7M4P2"
              aria-label="Room code"
              maxLength={8}
              className="hs-bt-btn"
              style={{ maxWidth: '160px' }}
            />
            <button
              type="button"
              className="hs-bt-btn hs-bt-btn-primary"
              disabled={joinCode.replace(/[^A-Za-z0-9]/g, '').length !== 6}
              onClick={() => {
                setOnlineCode(joinCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
                setMode('online_lobby');
              }}
            >
              Join Table
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'online_lobby') {
    return (
      <div className="hs-bt-setup-screen">
        <CardTableLobby
          title="Reversi"
          room={cardRoom.room}
          connectionStatus={cardRoom.connectionStatus}
          isGuest={isGuest}
          onConfigureCpu={cardRoom.configureCpu}
          onSwapSeat={(target) => cardRoom.swapSeat(target)}
          onStart={cardRoom.startGame}
          onLeave={() => {
            cardRoom.leave();
            setOnlineCode(null);
            setMode('setup');
          }}
          onPlaySolo={() => setMode('setup')}
        />
      </div>
    );
  }

  if (!activeSnap) {
    return (
      <div className="hs-bt-setup-screen">
        <p className="hs-bt-notice" role="status">
          Setting up Reversi board…
        </p>
      </div>
    );
  }

  const isPassAndPlay = mode === 'pass_and_play';
  const viewerSeat = activeSnap.viewerSeat;
  const oppSeat = activeSnap.seats.find((s) => s.index !== viewerSeat) ?? activeSnap.seats[1]!;
  const isMyTurn = isPassAndPlay
    ? activeSnap.phase === 'playing'
    : activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat;
  const legalSet = new Set((activeSnap.legalMoves ?? []).map((m) => `${m.row},${m.col}`));
  const flipDelayMap = new Map<string, number>();
  (activeSnap.lastFlipped ?? []).forEach((cell, idx) => {
    flipDelayMap.set(`${cell.row},${cell.col}`, idx);
  });

  const darkCount = activeSnap.discCounts[0] ?? 0;
  const lightCount = activeSnap.discCounts[1] ?? 0;
  const totalDiscs = Math.max(1, darkCount + lightCount);
  const darkPct = (darkCount / totalDiscs) * 100;
  const lightPct = (lightCount / totalDiscs) * 100;

  const activeName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? activeSnap.isTie
        ? 'Tie!'
        : isPassAndPlay
          ? `${winnerName} Wins!`
          : activeSnap.winnerSeat === viewerSeat
            ? 'You Win!'
            : `${oppSeat.displayName} Wins`
      : isPassAndPlay
        ? `${activeName}'s Turn (${activeSnap.turn === 0 ? 'Dark' : 'Light'})`
        : isMyTurn
          ? activeSnap.lastTurnPassed
            ? 'Go Again!'
            : 'Your Turn'
          : `${oppSeat.displayName}…`;

  return (
    <BoardTableShell
      ariaLabel="Reversi table"
      title="Reversi"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
        scoreLabel: `${activeSnap.discCounts[oppSeat.index] ?? 0} discs`,
        connected: isOnline ? cardRoom.room?.seats[oppSeat.index]?.connected : undefined,
        canHostTakeover: Boolean(
          isOnline &&
          Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) &&
          activeSnap.phase !== 'finished' &&
          oppSeat.kind === 'human' &&
          cardRoom.room?.seats[oppSeat.index] &&
          !cardRoom.room.seats[oppSeat.index]!.connected,
        ),
      }}
      onDismissBanter={(id) => {
        banterQueue.dismiss(id);
        if (isOnline) {
          cardRoom.dismissBanter(id);
        } else {
          setSoloBanter((curr) => (curr?.id === id ? null : curr));
        }
      }}
      activeBanter={banterQueue.activeBanter}
      speakingSeatIndex={banterQueue.speakingSeatIndex}
      isVoicePlaying={banterQueue.isVoicePlaying}
      captionsEnabled={captionsEnabled}
      cpuBanterEnabled={cardSettings.cpuBanterEnabled}
      howToPlay={howToPlay}
      audioControls={audioControls}
      systemNotice={isOnline ? cardRoom.systemNotice : null}
      banner={errorMsg ?? activeSnap.lastBanner}
      canUndo={!isOnline && history.length > 0 && activeSnap.phase === 'playing'}
      onUndo={!isOnline ? () => void handleUndo() : undefined}
      onNewGame={() => {
        if (isOnline) {
          cardRoom.leave();
          setOnlineCode(null);
        }
        setMode('setup');
      }}
      onExit={() => {
        if (isOnline) {
          cardRoom.leave();
          setOnlineCode(null);
        }
        services.onExitToLibrary();
      }}
      onHostTakeoverSeat={
        isOnline
          ? (seatIndex) => {
              void cardRoom.takeoverSeatWithCpu(seatIndex).catch(() => {});
            }
          : undefined
      }
      playerStatus={
        <>
          <span
            className={`hs-rv-swatch ${viewerSeat === 0 ? 'hs-rv-disc-dark' : 'hs-rv-disc-light'}`}
            aria-hidden="true"
          />
          <span>You ({viewerSeat === 0 ? 'Dark' : 'Light'})</span>
          <span className="hs-bt-pill">{activeSnap.discCounts[viewerSeat] ?? 0} discs</span>
        </>
      }
    >
      <div className="hs-rv-wrap">
        <div className="hs-rv-meter" aria-label={`Score Dark ${darkCount}, Light ${lightCount}`}>
          <div className="hs-rv-meter-labels">
            <span>Dark {darkCount}</span>
            <span>Light {lightCount}</span>
          </div>
          <div className="hs-rv-bar" aria-hidden="true">
            <div className="hs-rv-bar-dark" style={{ width: `${darkPct}%` }} />
            <div className="hs-rv-bar-light" style={{ width: `${lightPct}%` }} />
          </div>
        </div>

        <div className="hs-rv-frame">
          <div
            className="hs-rv-board"
            role="group"
            aria-label="Reversi 8 by 8 board"
            data-testid="reversi-board"
          >
            {Array.from({ length: 8 }).map((_, r) =>
              Array.from({ length: 8 }).map((__, c) => {
                const key = `${r},${c}`;
                const val = activeSnap.board[r * 8 + c] ?? 0;
                const isLegal = isMyTurn && legalSet.has(key);
                const isLast = activeSnap.lastMove?.row === r && activeSnap.lastMove?.col === c;
                const flipDelay = flipDelayMap.get(key);
                const shouldFlip = flipDelay !== undefined;
                return (
                  <button
                    key={key}
                    type="button"
                    className="hs-rv-sq"
                    data-row={r}
                    data-col={c}
                    data-disc={val}
                    data-legal={isLegal ? 'true' : undefined}
                    data-last={isLast ? 'true' : undefined}
                    disabled={!isLegal}
                    aria-label={`Row ${r + 1} Col ${c + 1}${val === 0 ? (isLegal ? ', legal move' : ', empty') : val === 1 ? ', Dark disc' : ', Light disc'}`}
                    onClick={() => {
                      if (!isLegal) return;
                      if (isOnline) {
                        cardRoom.sendAction({ type: 'place', row: r, col: c });
                      } else {
                        void placeSolo(r, c);
                      }
                    }}
                  >
                    {val > 0 ? (
                      <span
                        className={`hs-rv-disc ${val === 1 ? 'hs-rv-disc-dark' : 'hs-rv-disc-light'}${shouldFlip ? ' hs-rv-disc-flip' : ''}`}
                        style={
                          shouldFlip ? ({ '--flip-delay': flipDelay } as CSSProperties) : undefined
                        }
                      />
                    ) : isLegal && options.showHints ? (
                      <span className="hs-rv-hint-dot" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </div>
    </BoardTableShell>
  );
}
