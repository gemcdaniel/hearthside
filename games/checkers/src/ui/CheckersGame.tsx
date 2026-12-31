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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHECKERS_SCHEMA_VERSION, parseCheckersLaunchMode } from '../metadata';
import type {
  CheckersCell,
  CheckersGameState,
  CheckersMove,
  CheckersOptions,
  CheckersSaveState,
  CheckersSeat,
  CheckersSeatSnapshot,
} from '../types';
import { createCheckersWasmClient, type CheckersWasmClient } from '../wasm/checkersWasmClient';
import './checkers.css';

export interface CheckersGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => CheckersWasmClient;
}

type CheckersRules = {
  forcedJump: boolean;
  flyingKings: boolean;
};

const CK_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random'] as const,
  rules: { forcedJump: true as boolean, flyingKings: false as boolean } satisfies CheckersRules,
};

const CK_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { forcedJump: false as boolean, flyingKings: false as boolean } satisfies CheckersRules,
};

function cellKey(c: CheckersCell): string {
  return `${c.row},${c.col}`;
}

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): CheckersSeat[] {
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

function CrownIcon() {
  return (
    <svg viewBox="0 0 24 24" className="hs-ck-crown" aria-hidden="true" focusable="false">
      <path
        d="M3 18L5 8l4.5 4L12 5l2.5 7L19 8l2 10H3z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckersGame({ services, initialMode, wasmClientFactory }: CheckersGameProps) {
  const launch = useMemo(() => parseCheckersLaunchMode(initialMode), [initialMode]);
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
    'checkers',
    CK_DEFAULT_PRESET,
    CK_CHILD_DEFAULTS,
  );
  const options: CheckersOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<CheckersGameState | null>(null);
  const [history, setHistory] = useState<readonly CheckersGameState[]>([]);
  const [snapshot, setSnapshot] = useState<CheckersSeatSnapshot | null>(null);
  const [selectedCell, setSelectedCell] = useState<CheckersCell | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<CheckersWasmClient | null>(null);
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
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createCheckersWasmClient();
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
    async (st: CheckersGameState, hist: readonly CheckersGameState[]) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: CheckersSaveState = {
        state: st,
        history: hist,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: CHECKERS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'checkers',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `checkers:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Move ${st.moveCount} · ${st.capturedCount[0]}–${st.capturedCount[1]}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: CheckersGameState, events: readonly string[]) => {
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
      st: CheckersGameState,
      hist: readonly CheckersGameState[],
      persist = true,
      pnp = false,
    ) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setHistory(hist);
      setSnapshot(snap);
      setSelectedCell(null);
      if (st.phase === 'finished' && recordedMatchRef.current !== `ck-${st.seed}`) {
        recordedMatchRef.current = `ck-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `checkers-solo-${st.seed}`,
            gameId: 'checkers',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: {
              kingsCrowned: st.kingsCrowned[0] ?? 0,
              multiJumps: st.multiJumps[0] ?? 0,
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
        const parsed = JSON.parse(env.payload) as CheckersSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        if (parsed.options) {
          updateRules({
            forcedJump: Boolean(parsed.options.forcedJump),
            flyingKings: Boolean(parsed.options.flyingKings),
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
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Checkers.');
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
      const seats: CheckersSeat[] = [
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

  const playMoveSolo = useCallback(
    async (mv: CheckersMove) => {
      const pnp = mode === 'pass_and_play';
      if (!gameState || gameState.phase !== 'playing') return;
      if (!pnp && gameState.turn !== 0) return;
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, {
          type: 'move',
          path: mv.path,
        });
        if (mv.promotes) audio.playKingCrown();
        else audio.playPieceSlide();
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(res.state, [...history, gameState], !pnp, pnp);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Illegal move.');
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
            active.characterId ?? 'barnaby',
            active.difficulty ?? 'medium',
          );
          if (cancelled) return;
          const res = await getClient().applyAction(gameState, active.index, act);
          if (cancelled) return;
          if (res.state.lastMove?.promotes) audio.playKingCrown();
          else audio.playPieceSlide();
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

  const cardRoom = useCardRoom<CheckersSeatSnapshot>({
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
      if (activeSnap.lastMove?.promotes) audio.playKingCrown();
      else audio.playPieceSlide();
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
      title: 'Checkers',
      summary: 'Capture opponent pieces by jumping diagonally and crown Kings on the far row.',
      activeHouseRules: [
        options.forcedJump ? 'Forced Jump: On' : 'Forced Jump: Off (Casual)',
        options.flyingKings ? 'Flying Kings: On' : 'Flying Kings: Off (Standard)',
      ],
      sections: [
        {
          heading: 'Movement & Jumps',
          bullets: [
            'Regular pieces move diagonally forward one square.',
            'Chain multi-jumps in a single turn whenever another capture is available.',
            'Reaching the opposite back row promotes your piece to a King (ending the turn if mid-chain).',
          ],
        },
        {
          heading: 'How to Win',
          bullets: [
            'Capture all opponent pieces or leave them with no legal moves.',
            '40 moves without a capture ends in a Draw.',
          ],
        },
      ],
    }),
    [options.flyingKings, options.forcedJump],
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
          gameId: 'checkers',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Checkers room.');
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
        testId="checkers-setup"
        title="Checkers"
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
            { id: 'dark', label: 'Dark (2nd)' },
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
            <span className="hs-ct-setup-label">Forced Jump</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.forcedJump}
                onClick={() => updateRules({ forcedJump: !options.forcedJump })}
              >
                {options.forcedJump ? 'Forced: On' : 'Forced: Off'}
              </button>
            </div>
            <span className="hs-ct-setup-label">Flying Kings</span>
            <div className="hs-ct-setup-pills">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.flyingKings}
                onClick={() => updateRules({ flyingKings: !options.flyingKings })}
              >
                {options.flyingKings ? 'Flying: On' : 'Flying: Off'}
              </button>
            </div>
          </div>
        }
      />
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="checkers-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Checkers Online</h2>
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
            <button
              type="button"
              className="hs-ct-pill-btn"
              aria-pressed={options.forcedJump}
              onClick={() => updateRules({ forcedJump: !options.forcedJump })}
            >
              {options.forcedJump ? 'Forced Jump: On' : 'Forced Jump: Off'}
            </button>
            <button
              type="button"
              className="hs-ct-pill-btn"
              aria-pressed={options.flyingKings}
              onClick={() => updateRules({ flyingKings: !options.flyingKings })}
            >
              {options.flyingKings ? 'Flying Kings: On' : 'Flying Kings: Off'}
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
          title="Checkers"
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
          Setting up Checkers board…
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
  const legalMoves = activeSnap.legalMoves ?? [];

  const movableOrigins = new Set(legalMoves.map((m) => cellKey(m.path[0]!)));
  const selectedMoves = selectedCell
    ? legalMoves.filter((m) => cellKey(m.path[0]!) === cellKey(selectedCell))
    : [];
  const destMap = new Map<string, CheckersMove>();
  for (const mv of selectedMoves) {
    const end = mv.path[mv.path.length - 1]!;
    destMap.set(cellKey(end), mv);
  }

  const lastSet = new Set<string>();
  if (activeSnap.lastMove) {
    for (const c of activeSnap.lastMove.path) {
      lastSet.add(cellKey(c));
    }
  }

  const handleSquareClick = (r: number, c: number) => {
    if (!isMyTurn) return;
    const key = `${r},${c}`;
    const moveToDest = destMap.get(key);
    if (moveToDest) {
      if (isOnline) {
        cardRoom.sendAction({ type: 'move', path: moveToDest.path });
        setSelectedCell(null);
      } else {
        void playMoveSolo(moveToDest);
      }
      return;
    }
    if (movableOrigins.has(key)) {
      setSelectedCell(
        selectedCell && selectedCell.row === r && selectedCell.col === c
          ? null
          : { row: r, col: c },
      );
    } else {
      setSelectedCell(null);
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
        ? `${activeName}'s Turn (${activeSnap.turn === 0 ? 'Red' : 'Dark'}${activeSnap.mustJump ? ' · Jump!' : ''})`
        : isMyTurn
          ? activeSnap.mustJump
            ? 'Jump!'
            : 'Your Turn'
          : `${oppSeat.displayName}…`;

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const oppRoomSeat = isOnline ? cardRoom.room?.seats[oppSeat.index] : undefined;

  return (
    <BoardTableShell
      ariaLabel="Checkers table"
      title="Checkers"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
        scoreLabel: `Cap: ${activeSnap.capturedCount[oppSeat.index] ?? 0}`,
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
          <span
            className={`hs-ck-swatch ${viewerSeat === 0 ? 'hs-ck-piece-red' : 'hs-ck-piece-dark'}`}
            aria-hidden="true"
          />
          <span>You ({viewerSeat === 0 ? 'Red' : 'Charcoal'})</span>
          <span className="hs-bt-pill">Cap: {activeSnap.capturedCount[viewerSeat] ?? 0}</span>
        </>
      }
    >
      <div className="hs-ck-wrap">
        <div className="hs-ck-frame">
          <div
            className="hs-ck-board"
            role="group"
            aria-label="Checkers 8 by 8 board"
            data-testid="checkers-board"
          >
            {Array.from({ length: 8 }).map((_, r) =>
              Array.from({ length: 8 }).map((__, c) => {
                const isDark = (r + c) % 2 === 1;
                const val = activeSnap.board[r * 8 + c] ?? 0;
                const key = `${r},${c}`;
                const isSelected = Boolean(
                  selectedCell && selectedCell.row === r && selectedCell.col === c,
                );
                const destMove = destMap.get(key);
                const isJumpDest = Boolean(destMove && destMove.captured.length > 0);
                const isMovable = isMyTurn && movableOrigins.has(key);
                const pieceLabel =
                  val === 1
                    ? 'Red piece'
                    : val === 2
                      ? 'Red King'
                      : val === 3
                        ? 'Charcoal piece'
                        : val === 4
                          ? 'Charcoal King'
                          : 'empty';
                return (
                  <button
                    key={key}
                    type="button"
                    className={`hs-ck-sq ${isDark ? 'hs-ck-sq-dark' : 'hs-ck-sq-light'}`}
                    data-row={r}
                    data-col={c}
                    data-piece={val}
                    data-selected={isSelected ? 'true' : undefined}
                    data-dest={destMove ? 'true' : undefined}
                    data-movable={isMovable ? 'true' : undefined}
                    data-last={lastSet.has(key) && !isSelected ? 'true' : undefined}
                    disabled={!isDark || (!isMovable && !destMove)}
                    aria-label={`Row ${r + 1} Col ${c + 1}, ${pieceLabel}${destMove ? (isJumpDest ? ', jump destination' : ', move destination') : isMovable ? ', selectable' : ''}`}
                    onClick={() => handleSquareClick(r, c)}
                  >
                    {val > 0 ? (
                      <span
                        className={`hs-ck-piece ${val <= 2 ? 'hs-ck-piece-red' : 'hs-ck-piece-dark'}`}
                      >
                        {val === 2 || val === 4 ? <CrownIcon /> : null}
                      </span>
                    ) : null}
                    {destMove ? (
                      <span
                        className={`hs-ck-dest-dot${isJumpDest ? ' hs-ck-dest-jump' : ''}`}
                        aria-hidden="true"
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
