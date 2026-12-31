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
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { CONNECTFOUR_SCHEMA_VERSION, parseConnectFourLaunchMode } from '../metadata';
import type {
  ConnectFourBoardSize,
  ConnectFourGameState,
  ConnectFourOptions,
  ConnectFourSaveState,
  ConnectFourSeat,
  ConnectFourSeatSnapshot,
} from '../types';
import {
  createConnectFourWasmClient,
  type ConnectFourWasmClient,
} from '../wasm/connectFourWasmClient';
import './connectfour.css';

export interface ConnectFourGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => ConnectFourWasmClient;
}

type ConnectFourRules = {
  boardSize: ConnectFourBoardSize;
  winLength: 4;
};

const C4_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random'] as const,
  rules: {
    boardSize: 'standard' as ConnectFourBoardSize,
    winLength: 4 as const,
  } satisfies ConnectFourRules,
};

const C4_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    boardSize: 'standard' as ConnectFourBoardSize,
    winLength: 4 as const,
  } satisfies ConnectFourRules,
};

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): ConnectFourSeat[] {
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

export function ConnectFourGame({
  services,
  initialMode,
  wasmClientFactory,
}: ConnectFourGameProps) {
  const launch = useMemo(() => parseConnectFourLaunchMode(initialMode), [initialMode]);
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
    'connectfour',
    C4_DEFAULT_PRESET,
    C4_CHILD_DEFAULTS,
  );
  const options: ConnectFourOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<ConnectFourGameState | null>(null);
  const [history, setHistory] = useState<readonly ConnectFourGameState[]>([]);
  const [snapshot, setSnapshot] = useState<ConnectFourSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [hoverCol, setHoverCol] = useState<number>(3);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<ConnectFourWasmClient | null>(null);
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
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createConnectFourWasmClient();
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
    async (st: ConnectFourGameState, hist: readonly ConnectFourGameState[]) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: ConnectFourSaveState = {
        state: st,
        history: hist,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: CONNECTFOUR_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'connectfour',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `connectfour:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Move ${st.moveCount} · ${st.cols}×${st.rows}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: ConnectFourGameState, events: readonly string[]) => {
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
      st: ConnectFourGameState,
      hist: readonly ConnectFourGameState[],
      persist = true,
      pnp = false,
    ) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setHistory(hist);
      setSnapshot(snap);
      if (st.phase === 'finished' && recordedMatchRef.current !== `c4-${st.seed}`) {
        recordedMatchRef.current = `c4-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `connectfour-solo-${st.seed}`,
            gameId: 'connectfour',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: !st.isTie && st.winnerSeat === 0 ? { fourInARowWins: 1 } : undefined,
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
        const parsed = JSON.parse(env.payload) as ConnectFourSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        if (parsed.options) {
          updateRules({
            boardSize: parsed.options.boardSize === 'wide' ? 'wide' : 'standard',
            winLength: 4,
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
        setHoverCol(Math.floor(res.state.cols / 2));
        setMode('solo');
        emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Connect Four.');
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
      const firstIdx = players[1]?.pawnId === 'red' ? 1 : 0;
      const secondIdx = firstIdx === 0 ? 1 : 0;
      const seats: ConnectFourSeat[] = [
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
        setHoverCol(Math.floor(res.state.cols / 2));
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

  const dropSolo = useCallback(
    async (col: number) => {
      const pnp = mode === 'pass_and_play';
      if (!gameState || gameState.phase !== 'playing') return;
      if (!pnp && gameState.turn !== 0) return;
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, { type: 'drop', col });
        audio.playDiscDrop();
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, [...history, gameState], !pnp, pnp);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Column is full.');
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
            active.characterId ?? 'zorp',
            active.difficulty ?? 'medium',
          );
          if (cancelled) return;
          const res = await getClient().applyAction(gameState, active.index, act);
          if (cancelled) return;
          audio.playDiscDrop();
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

  const cardRoom = useCardRoom<ConnectFourSeatSnapshot>({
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
      audio.playDiscDrop();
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
      title: 'Connect Four',
      summary: 'Drop discs into columns to connect four of your color in a line.',
      activeHouseRules: [
        `Board: ${options.boardSize === 'wide' ? 'Wide 8×7' : 'Standard 7×6'}`,
        'Win Length: 4 in a row',
      ],
      sections: [
        {
          heading: 'How to Win',
          bullets: [
            'Take turns dropping one disc into any non-full column.',
            'First player to connect 4 horizontally, vertically, or diagonally wins.',
            'Filling the entire rack without a line ends in a Draw.',
          ],
        },
        {
          heading: 'Controls',
          bullets: ['Tap or click a column, or use Left/Right arrows and Enter to drop.'],
        },
      ],
    }),
    [options.boardSize],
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
          gameId: 'connectfour',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Connect Four room.');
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
        testId="connectfour-setup"
        title="Connect Four"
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
            { id: 'red', label: 'Red (1st)' },
            { id: 'gold', label: 'Gold (2nd)' },
          ],
          renderPawnPreview: (id) => (
            <span
              className={id === 'red' ? 'hs-c4-disc hs-c4-disc-red' : 'hs-c4-disc hs-c4-disc-gold'}
              style={{ width: 24, height: 24, display: 'inline-block', borderRadius: '50%' }}
              aria-hidden="true"
            />
          ),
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
            <span className="hs-ct-setup-label">Board Size</span>
            <div className="hs-ct-setup-pills">
              {(
                [
                  { id: 'standard', label: 'Standard 7×6' },
                  { id: 'wide', label: 'Wide 8×7' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.boardSize === opt.id}
                  onClick={() => updateRules({ boardSize: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
      />
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="connectfour-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Connect Four Online</h2>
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
            {(['standard', 'wide'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.boardSize === sz}
                onClick={() => updateRules({ boardSize: sz })}
              >
                {sz === 'standard' ? 'Standard 7×6' : 'Wide 8×7'}
              </button>
            ))}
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
          title="Connect Four"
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
          Setting up Connect Four rack…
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
  const winSet = new Set(activeSnap.winningCells.map((c) => `${c.row},${c.col}`));
  const myDiscClass = viewerSeat === 0 ? 'hs-c4-disc-red' : 'hs-c4-disc-gold';
  const oppDiscClass = viewerSeat === 0 ? 'hs-c4-disc-gold' : 'hs-c4-disc-red';

  const handleColDrop = (col: number) => {
    if (!isMyTurn) return;
    if (isOnline) {
      cardRoom.sendAction({ type: 'drop', col });
    } else {
      void dropSolo(col);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isMyTurn) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setHoverCol((c) => Math.max(0, c - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setHoverCol((c) => Math.min(activeSnap.cols - 1, c + 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleColDrop(hoverCol);
    }
  };

  const activeName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? activeSnap.isTie
        ? 'Draw!'
        : isPassAndPlay
          ? `${winnerName} Wins!`
          : activeSnap.winnerSeat === viewerSeat
            ? 'You Win!'
            : `${oppSeat.displayName} Wins`
      : isPassAndPlay
        ? `${activeName}'s Turn (${activeSnap.turn === 0 ? 'Red' : 'Gold'})`
        : isMyTurn
          ? 'Your Turn'
          : `${oppSeat.displayName}…`;

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const oppRoomSeat = isOnline ? cardRoom.room?.seats[oppSeat.index] : undefined;

  return (
    <BoardTableShell
      ariaLabel="Connect Four table"
      title="Connect Four"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
        scoreLabel: viewerSeat === 0 ? 'Gold' : 'Red',
        connected: oppRoomSeat?.connected,
        canHostTakeover: Boolean(
          isOnline &&
          viewerIsHost &&
          activeSnap.phase !== 'finished' &&
          oppSeat.kind === 'human' &&
          oppRoomSeat &&
          !oppRoomSeat.connected,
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
          <span className={`hs-c4-swatch ${myDiscClass}`} aria-hidden="true" />
          <span>You ({viewerSeat === 0 ? 'Red' : 'Gold'})</span>
          <span className="hs-bt-pill">Move {activeSnap.moveCount}</span>
          <span className={`hs-c4-swatch ${oppDiscClass}`} aria-hidden="true" />
        </>
      }
    >
      <div className="hs-c4-wrap" onKeyDown={handleKeyDown}>
        <div
          className="hs-c4-frame"
          style={
            {
              '--c4-cols': activeSnap.cols,
              '--c4-rows': activeSnap.rows,
            } as CSSProperties
          }
        >
          <div className="hs-c4-preview-row" aria-hidden="true">
            {Array.from({ length: activeSnap.cols }).map((_, col) => {
              const colFull = activeSnap.board[col] !== 0;
              return (
                <button
                  key={col}
                  type="button"
                  tabIndex={-1}
                  className="hs-c4-col-btn"
                  data-active={isMyTurn && !colFull && hoverCol === col ? 'true' : 'false'}
                  disabled={!isMyTurn || colFull}
                  onMouseEnter={() => setHoverCol(col)}
                  onClick={() => handleColDrop(col)}
                >
                  <span className={`hs-c4-preview-disc ${myDiscClass}`} />
                </button>
              );
            })}
          </div>

          <div
            className="hs-c4-grid"
            role="group"
            aria-label={`Connect Four ${activeSnap.cols} by ${activeSnap.rows} board`}
            data-testid="connectfour-board"
          >
            {Array.from({ length: activeSnap.rows }).map((_, r) =>
              Array.from({ length: activeSnap.cols }).map((__, c) => {
                const val = activeSnap.board[r * activeSnap.cols + c] ?? 0;
                const colFull = activeSnap.board[c] !== 0;
                const isWin = winSet.has(`${r},${c}`);
                const isLast = activeSnap.lastMove?.row === r && activeSnap.lastMove?.col === c;
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    className="hs-c4-cell"
                    data-row={r}
                    data-col={c}
                    data-disc={val}
                    data-winning={isWin ? 'true' : undefined}
                    disabled={!isMyTurn || colFull}
                    aria-label={`Column ${c + 1}, Row ${activeSnap.rows - r}${val === 0 ? ', empty' : val === 1 ? ', Red disc' : ', Gold disc'}${isWin ? ', winning' : ''}`}
                    onMouseEnter={() => setHoverCol(c)}
                    onFocus={() => setHoverCol(c)}
                    onClick={() => handleColDrop(c)}
                  >
                    {val > 0 ? (
                      <span
                        className={`hs-c4-disc ${val === 1 ? 'hs-c4-disc-red' : 'hs-c4-disc-gold'}${isLast ? ' hs-c4-disc-drop' : ''}${isWin ? ' hs-c4-disc-win' : ''}`}
                        style={{ '--drop-rows': r + 1 } as CSSProperties}
                      />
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
