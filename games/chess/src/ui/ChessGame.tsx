import {
  BoardTableSetup,
  BoardTableShell,
  CardTableLobby,
  createOfflineBanter,
  getCardGamesSettings,
  getCharacterById,
  recordSoloCardMatch,
  useCardRoom,
  useCardTableRuntime,
  useTablePreset,
  type BanterMessage,
  type CharacterId,
  type HowToPlayContent,
  type OpponentSlotSelection,
  type PassAndPlayPlayerConfig,
  type TableSetupConfig,
} from '@hearthside/board-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChessPiece,
  decodePieceValue,
  describePiece,
  type ChessPieceKind,
} from '../components/ChessPieces';
import { CHESS_SCHEMA_VERSION, parseChessLaunchMode } from '../metadata';
import type {
  ChessAction,
  ChessGameState,
  ChessOptions,
  ChessPlayAs,
  ChessPromotionPiece,
  ChessSaveState,
  ChessSeat,
  ChessSeatSnapshot,
} from '../types';
import { createChessWasmClient, type ChessWasmClient } from '../wasm/chessWasmClient';
import './chess.css';

export interface ChessGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => ChessWasmClient;
}

type ChessRules = {
  playAs: ChessPlayAs;
  moveHints: boolean;
  allowUndo: boolean;
};

const CH_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['nana_ruth'] as const,
  rules: {
    playAs: 'white' as ChessPlayAs,
    moveHints: true as boolean,
    allowUndo: true as boolean,
  } satisfies ChessRules,
};

const CH_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    playAs: 'white' as ChessPlayAs,
    moveHints: true as boolean,
    allowUndo: true as boolean,
  } satisfies ChessRules,
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const PROMO_CHOICES: readonly { readonly code: ChessPromotionPiece; readonly label: string }[] = [
  { code: 'q', label: 'Queen' },
  { code: 'r', label: 'Rook' },
  { code: 'b', label: 'Bishop' },
  { code: 'n', label: 'Knight' },
];

function squareName(sq: number): string {
  const r = Math.floor(sq / 8);
  const c = sq % 8;
  return `${FILES[c] ?? 'a'}${8 - r}`;
}

function buildSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): ChessSeat[] {
  const sel: OpponentSlotSelection = setup.opponents[0] ?? 'random';
  const pool: CharacterId[] = [
    'nana_ruth',
    'zorp',
    'pip',
    'aurelia',
    'barnaby',
    'leo',
    'captain_sal',
    'maya',
  ];
  const cid: CharacterId = sel !== 'random' ? sel : pool[Math.floor(Math.random() * pool.length)]!;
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

export function ChessGame({ services, initialMode, wasmClientFactory }: ChessGameProps) {
  const launch = useMemo(() => parseChessLaunchMode(initialMode), [initialMode]);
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
    'chess',
    CH_DEFAULT_PRESET,
    CH_CHILD_DEFAULTS,
  );
  const options: ChessOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<ChessGameState | null>(null);
  const [history, setHistory] = useState<readonly ChessGameState[]>([]);
  const [snapshot, setSnapshot] = useState<ChessSeatSnapshot | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [selectedSq, setSelectedSq] = useState<number | null>(null);
  const [dragFromSq, setDragFromSq] = useState<number | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: number; to: number } | null>(null);
  const [flipBetweenTurns, setFlipBetweenTurns] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<ChessWasmClient | null>(null);
  const selectedByPointerDownRef = useRef<number | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createChessWasmClient();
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
    async (st: ChessGameState, hist: readonly ChessGameState[]) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const save: ChessSaveState = {
        state: st,
        history: hist,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: CHESS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'chess',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `chess:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Move ${st.fullMoveNumber}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanterEvents = useCallback(
    (st: ChessGameState, events: readonly string[]) => {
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

  const playMoveFoley = useCallback(
    (st: ChessGameState, wasCapture: boolean) => {
      if (st.inCheck) {
        audio.playChessCheck();
      } else if (wasCapture) {
        audio.playChessCapture();
      } else {
        audio.playChessMove();
      }
    },
    [audio],
  );

  const syncSnapshot = useCallback(
    async (st: ChessGameState, hist: readonly ChessGameState[], persist = true, pnp = false) => {
      const snap = await getClient().snapshotForSeat(st, pnp ? st.turn : 0);
      setGameState(st);
      setHistory(hist);
      setSnapshot(snap);
      setSelectedSq(null);
      setPendingPromo(null);
      if (st.phase === 'finished' && recordedMatchRef.current !== `ch-${st.seed}`) {
        recordedMatchRef.current = `ch-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `chess-solo-${st.seed}`,
            gameId: 'chess',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: {
              ...(st.winnerSeat === 0 && st.checkmates[0] ? { checkmates: 1 } : {}),
              ...(st.promotions[0] ? { promotions: st.promotions[0] } : {}),
              ...(st.castles[0] ? { castles: 1 } : {}),
              ...(st.queenCaptures[0] ? { queenCaptures: st.queenCaptures[0] } : {}),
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
        const parsed = JSON.parse(env.payload) as ChessSaveState | null;
        if (!parsed?.state || parsed.state.phase === 'finished') return;
        await syncSnapshot(parsed.state, parsed.history ?? [], false);
        if (active) setMode('solo');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launch.mode, launch.roomCode, services.storage, syncSnapshot]);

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
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Chess.');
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
      const firstIdx = players[1]?.pawnId === 'white' ? 1 : 0;
      const secondIdx = firstIdx === 0 ? 1 : 0;
      const seats: ChessSeat[] = [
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
        const res = await getClient().newGame(seed, seats, { ...options, playAs: 'white' });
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

  const applySoloAction = useCallback(
    async (action: ChessAction, isCapture = false) => {
      if (!gameState) return;
      const pnp = mode === 'pass_and_play';
      const actor = pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, action);
        if (action.type === 'move') {
          playMoveFoley(res.state, isCapture);
        }
        if (!pnp) emitBanterEvents(res.state, res.events);
        await syncSnapshot(
          res.state,
          action.type === 'move' ? [...history, gameState] : history,
          !pnp,
          pnp,
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid move.');
      }
    },
    [emitBanterEvents, gameState, getClient, history, mode, playMoveFoley, syncSnapshot],
  );

  const handleUndo = useCallback(async () => {
    if (history.length === 0) return;
    if (mode === 'pass_and_play') {
      const target = history[history.length - 1]!;
      await syncSnapshot(target, history.slice(0, -1), false, true);
      return;
    }
    // Roll back to the most recent state where it is seat 0's turn (full player+CPU ply pair).
    let targetIdx = history.length - 1;
    while (targetIdx > 0 && history[targetIdx]?.turn !== 0) {
      targetIdx--;
    }
    const target = history[targetIdx]!;
    await syncSnapshot(target, history.slice(0, targetIdx));
  }, [history, mode, syncSnapshot]);

  const cpuRuntimeRef = useRef({
    gameState,
    history,
    getClient,
    playMoveFoley,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  });
  cpuRuntimeRef.current = {
    gameState,
    history,
    getClient,
    playMoveFoley,
    emitBanterEvents,
    syncSnapshot,
    waitBeforeCpuTurn,
    getCpuTurnDelayMs,
  };

  useEffect(() => {
    const st = cpuRuntimeRef.current.gameState;
    if (mode !== 'solo' || !st || st.phase !== 'playing') return;
    const active = st.seats[st.turn];
    if (!active || active.kind !== 'cpu') return;
    let cancelled = false;
    const delay = fastBots
      ? 40
      : Math.min(480, Math.max(350, cpuRuntimeRef.current.getCpuTurnDelayMs()));
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!fastBots) {
            await Promise.race([
              cpuRuntimeRef.current.waitBeforeCpuTurn(),
              new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
            ]);
          }
          if (cancelled) return;
          const rt = cpuRuntimeRef.current;
          const live = rt.gameState;
          if (!live || live.phase !== 'playing') return;
          const liveSeat = live.seats[live.turn];
          if (!liveSeat || liveSeat.kind !== 'cpu') return;
          const act = await rt
            .getClient()
            .computeBotAction(
              live,
              liveSeat.index,
              liveSeat.characterId ?? 'nana_ruth',
              liveSeat.difficulty ?? 'medium',
            );
          if (cancelled) return;
          const prevCap = (live.capturedByWhite?.length ?? 0) + (live.capturedByBlack?.length ?? 0);
          const res = await rt.getClient().applyAction(live, liveSeat.index, act);
          if (cancelled) return;
          const nextCap =
            (res.state.capturedByWhite?.length ?? 0) + (res.state.capturedByBlack?.length ?? 0);
          if (act.type === 'move') rt.playMoveFoley(res.state, nextCap > prevCap);
          rt.emitBanterEvents(res.state, res.events);
          await rt.syncSnapshot(res.state, rt.history);
        } catch (err) {
          if (!cancelled) {
            console.error('[Chess CPU] failed to compute or apply move:', err);
            setErrorMsg(err instanceof Error ? `CPU error: ${err.message}` : 'CPU failed to move.');
          }
        }
      })();
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fastBots, gameState?.moveCount, gameState?.phase, gameState?.seed, gameState?.turn, mode]);

  const cardRoom = useCardRoom<ChessSeatSnapshot>({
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
    const prevTurn = prevOnlineTurnRef.current;
    prevOnlineTurnRef.current = activeSnap.turn;
    if (
      prevTurn !== null &&
      prevTurn !== activeSnap.viewerSeat &&
      activeSnap.turn === activeSnap.viewerSeat &&
      activeSnap.phase === 'playing'
    ) {
      if (activeSnap.inCheck) audio.playChessCheck();
      else audio.playTurnPing();
    }
  }, [activeSnap, audio, isOnline]);

  const sendAction = useCallback(
    async (action: ChessAction, isCapture = false) => {
      if (isOnline) {
        cardRoom.sendAction(action);
      } else {
        await applySoloAction(action, isCapture);
      }
    },
    [applySoloAction, cardRoom, isOnline],
  );

  const activeBanter = isOnline ? cardRoom.activeBanter : soloBanter;
  useEffect(() => {
    if (activeBanter && activeBanter.id !== lastEnqueuedBanterRef.current) {
      lastEnqueuedBanterRef.current = activeBanter.id;
      banterQueue.enqueue(activeBanter);
    }
  }, [activeBanter, banterQueue]);

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'Chess',
      summary: 'Checkmate the opposing King using classic Staunton pieces and special rules.',
      activeHouseRules: [
        `Play As: ${options.playAs === 'random' ? 'Random' : options.playAs === 'black' ? 'Black' : 'White'}`,
        options.moveHints ? 'Move Hints: On' : 'Move Hints: Off',
        options.allowUndo ? 'Solo Undo: On' : 'Solo Undo: Off',
      ],
      sections: [
        {
          heading: 'Special Moves',
          bullets: [
            'Castling: Move your unmoved King 2 squares toward an unmoved Rook with no pieces between and never through or out of check.',
            'En Passant: Capture an enemy pawn immediately after its 2-square opening push.',
            'Promotion: Choose Queen, Rook, Bishop, or Knight when a pawn reaches the far rank.',
          ],
        },
        {
          heading: 'Endgame & Draws',
          bullets: [
            'Checkmate wins immediately. Stalemate (no legal moves, not in check) is a draw.',
            'Insufficient material, threefold repetition, and 50 quiet moves also draw.',
          ],
        },
      ],
    }),
    [options],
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
          gameId: 'chess',
          seatCount: 2,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Chess room.');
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
      <div className="hs-ch-setup-screen">
        <BoardTableSetup
          testId="chess-setup"
          title="Chess"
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
              { id: 'white', label: 'White (1st)' },
              { id: 'black', label: 'Black (2nd)' },
            ],
            confirmLabel: 'Start Pass & Play',
            onStartPassAndPlay: (players) => void startPassAndPlay(players),
          }}
          passAndPlayRulesSlot={
            <div className="hs-ct-setup-group">
              <span className="hs-ct-setup-label">Board Orientation</span>
              <div className="hs-ct-setup-pills">
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={flipBetweenTurns}
                  onClick={() => setFlipBetweenTurns((v) => !v)}
                >
                  Flip Board Between Turns: {flipBetweenTurns ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          }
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
              <span className="hs-ct-setup-label">Play As</span>
              <div className="hs-ct-setup-pills">
                {(['white', 'black', 'random'] as const).map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.playAs === color}
                    onClick={() => updateRules({ playAs: color })}
                  >
                    {color === 'white' ? 'White' : color === 'black' ? 'Black' : 'Random'}
                  </button>
                ))}
              </div>
              <div className="hs-ct-setup-pills">
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.moveHints}
                  onClick={() => updateRules({ moveHints: !options.moveHints })}
                >
                  Move Hints: {options.moveHints ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className="hs-ct-pill-btn"
                  aria-pressed={options.allowUndo}
                  onClick={() => updateRules({ allowUndo: !options.allowUndo })}
                >
                  Undo Move: {options.allowUndo ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          }
        />
      </div>
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="chess-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Chess Online</h2>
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
            {(['white', 'black', 'random'] as const).map((color) => (
              <button
                key={color}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={options.playAs === color}
                onClick={() => updateRules({ playAs: color })}
              >
                {color === 'white' ? 'White' : color === 'black' ? 'Black' : 'Random'}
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
          title="Chess"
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
          Setting up Chessboard…
        </p>
      </div>
    );
  }

  const isPassAndPlay = mode === 'pass_and_play';
  const viewerSeat = activeSnap.viewerSeat;
  const oppSeatIdx = 1 - viewerSeat;
  const oppSeat = activeSnap.seats[oppSeatIdx] ?? activeSnap.seats[1]!;
  const viewerIsWhite = activeSnap.whiteSeat === viewerSeat;
  const flipBoard = isPassAndPlay
    ? flipBetweenTurns && activeSnap.turn !== activeSnap.whiteSeat
    : !viewerIsWhite;
  const isMyTurn = isPassAndPlay
    ? activeSnap.phase === 'playing'
    : activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat;
  const legalMoves = isMyTurn ? (activeSnap.legalMoves ?? []) : [];
  const board = activeSnap.board ?? [];

  const movesFromSelected =
    selectedSq !== null ? legalMoves.filter((m) => m.from === selectedSq) : [];
  const destMap = new Map<number, (typeof legalMoves)[number]>();
  for (const m of movesFromSelected) {
    destMap.set(m.to, m);
  }
  const legalSources = new Set(legalMoves.map((m) => m.from));

  const attemptMove = (from: number, to: number) => {
    const matches = legalMoves.filter((m) => m.from === from && m.to === to);
    if (matches.length === 0) return false;
    if (matches.some((m) => m.promotion)) {
      setPendingPromo({ from, to });
      return true;
    }
    const move = matches[0]!;
    void sendAction({ type: 'move', from, to }, Boolean(move.isCapture));
    return true;
  };

  const handleSquareClick = (sqIdx: number) => {
    if (!isMyTurn || pendingPromo) return;
    if (selectedByPointerDownRef.current === sqIdx) {
      selectedByPointerDownRef.current = null;
      return;
    }
    selectedByPointerDownRef.current = null;
    if (selectedSq !== null && destMap.has(sqIdx)) {
      attemptMove(selectedSq, sqIdx);
      return;
    }
    if (legalSources.has(sqIdx)) {
      setSelectedSq((prev) => (prev === sqIdx ? null : sqIdx));
    } else {
      setSelectedSq(null);
    }
  };

  const rows = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const myCaptured = viewerIsWhite
    ? (activeSnap.capturedByWhite ?? [])
    : (activeSnap.capturedByBlack ?? []);
  const oppCaptured = viewerIsWhite
    ? (activeSnap.capturedByBlack ?? [])
    : (activeSnap.capturedByWhite ?? []);
  const myAdv = viewerIsWhite ? activeSnap.materialAdvantage : -activeSnap.materialAdvantage;

  const activeName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const activeColorLabel = activeSnap.turn === activeSnap.whiteSeat ? 'White' : 'Black';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? activeSnap.isTie
        ? 'Draw'
        : isPassAndPlay
          ? `${winnerName} Wins!`
          : activeSnap.winnerSeat === viewerSeat
            ? 'You Win!'
            : `${oppSeat.displayName} Wins`
      : isPassAndPlay
        ? `${activeName}'s Move (${activeColorLabel}${activeSnap.inCheck ? ' · Check!' : ''})`
        : isMyTurn
          ? activeSnap.inCheck
            ? 'In Check!'
            : 'Your Move'
          : `${oppSeat.displayName}…`;

  return (
    <BoardTableShell
      ariaLabel="Chess table"
      title="Chess"
      turnLabel={turnLabel}
      opponent={{
        seatIndex: oppSeat.index,
        kind: oppSeat.kind,
        displayName: oppSeat.displayName,
        characterId: oppSeat.characterId,
        difficulty: oppSeat.difficulty,
        isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
        scoreLabel: viewerIsWhite ? 'Black' : 'White',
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
      canUndo={
        !isOnline && options.allowUndo && history.length > 0 && activeSnap.phase === 'playing'
      }
      onUndo={!isOnline && options.allowUndo ? () => void handleUndo() : undefined}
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
        <div className="hs-ch-online-actions">
          <span>You ({viewerIsWhite ? 'White' : 'Black'})</span>
          {activeSnap.phase === 'playing' &&
          activeSnap.drawOfferedBy >= 0 &&
          activeSnap.drawOfferedBy !== viewerSeat ? (
            <>
              <button
                type="button"
                className="hs-bt-btn hs-bt-btn-primary"
                onClick={() => void sendAction({ type: 'accept_draw' })}
              >
                Accept Draw
              </button>
              <button
                type="button"
                className="hs-bt-btn"
                onClick={() => void sendAction({ type: 'decline_draw' })}
              >
                Decline
              </button>
            </>
          ) : isOnline && activeSnap.phase === 'playing' ? (
            <>
              {isMyTurn && activeSnap.drawOfferedBy < 0 ? (
                <button
                  type="button"
                  className="hs-bt-btn"
                  onClick={() => void sendAction({ type: 'offer_draw' })}
                >
                  Offer Draw
                </button>
              ) : null}
              <button
                type="button"
                className="hs-bt-btn"
                onClick={() => void sendAction({ type: 'resign' })}
              >
                Resign
              </button>
            </>
          ) : null}
        </div>
      }
    >
      <div className="hs-ch-wrap">
        {/* Opponent captured pieces & material */}
        <div className="hs-ch-captured-bar" role="group" aria-label="Captured pieces">
          <div className="hs-ch-captured-row">
            {oppCaptured.map((code, i) => (
              <ChessPiece
                key={`opp-${i}`}
                kind={code as ChessPieceKind}
                color={viewerIsWhite ? 'w' : 'b'}
                className="hs-ch-cap-icon"
              />
            ))}
            {myAdv < 0 ? <span className="hs-ch-mat-badge">+{Math.abs(myAdv)}</span> : null}
          </div>
          <div className="hs-ch-captured-row">
            {myCaptured.map((code, i) => (
              <ChessPiece
                key={`me-${i}`}
                kind={code as ChessPieceKind}
                color={viewerIsWhite ? 'b' : 'w'}
                className="hs-ch-cap-icon"
              />
            ))}
            {myAdv > 0 ? <span className="hs-ch-mat-badge">+{myAdv}</span> : null}
          </div>
        </div>

        <div className="hs-ch-frame">
          <div
            className="hs-ch-board"
            role="group"
            aria-label="Chess 8 by 8 board"
            data-testid="chess-board"
            data-orientation={flipBoard ? 'black' : 'white'}
          >
            {rows.map((r, visR) =>
              cols.map((c, visC) => {
                const sqIdx = r * 8 + c;
                const val = board[sqIdx] ?? 0;
                const piece = decodePieceValue(val);
                const isDark = (r + c) % 2 === 1;
                const isSelected = selectedSq === sqIdx;
                const destMove = destMap.get(sqIdx);
                const isDest = Boolean(destMove);
                const isLast =
                  activeSnap.lastMove?.from === sqIdx || activeSnap.lastMove?.to === sqIdx;
                const isCheckedKing = activeSnap.inCheck && activeSnap.checkedKingSquare === sqIdx;
                const isInteractive = isMyTurn && (legalSources.has(sqIdx) || isDest);
                const name = squareName(sqIdx);
                const pieceDesc = describePiece(val);
                const label = `${name}${pieceDesc ? ` ${pieceDesc}` : ' empty'}${isDest ? (destMove?.isCapture ? ', capture' : ', move here') : ''}`;

                return (
                  <button
                    key={sqIdx}
                    type="button"
                    className={`hs-ch-sq${isDark ? ' hs-ch-sq-dark' : ''}${isLast ? ' hs-ch-sq-last' : ''}${isSelected ? ' hs-ch-sq-selected' : ''}${isCheckedKing ? ' hs-ch-sq-check' : ''}`}
                    disabled={!isInteractive}
                    data-square={name}
                    data-index={sqIdx}
                    data-rank={visC === 0 ? String(8 - r) : undefined}
                    data-file={visR === 7 ? FILES[c] : undefined}
                    data-legal-dest={isDest ? 'true' : undefined}
                    data-checked={isCheckedKing ? 'true' : undefined}
                    aria-label={label}
                    onClick={() => handleSquareClick(sqIdx)}
                    onPointerDown={() => {
                      if (isMyTurn && legalSources.has(sqIdx)) {
                        setDragFromSq(sqIdx);
                        if (selectedSq !== sqIdx) {
                          selectedByPointerDownRef.current = sqIdx;
                          setSelectedSq(sqIdx);
                        }
                      }
                    }}
                    onPointerUp={() => {
                      if (dragFromSq !== null && dragFromSq !== sqIdx) {
                        attemptMove(dragFromSq, sqIdx);
                      }
                      setDragFromSq(null);
                    }}
                  >
                    {piece ? <ChessPiece kind={piece.kind} color={piece.color} /> : null}
                    {options.moveHints && isDest ? (
                      destMove?.isCapture ? (
                        <span className="hs-ch-hint-ring" aria-hidden="true" />
                      ) : (
                        <span className="hs-ch-hint-dot" aria-hidden="true" />
                      )
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </div>

        {pendingPromo ? (
          <div
            className="hs-ch-promo-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Choose promotion piece"
          >
            <div className="hs-ch-promo-card">
              <h3 className="hs-ch-promo-title">Promote Pawn</h3>
              <div className="hs-ch-promo-row">
                {PROMO_CHOICES.map((ch) => (
                  <button
                    key={ch.code}
                    type="button"
                    className="hs-ch-promo-btn"
                    aria-label={`Promote to ${ch.label}`}
                    onClick={() => {
                      const target = pendingPromo;
                      setPendingPromo(null);
                      const isCap = Boolean(
                        legalMoves.find((m) => m.from === target.from && m.to === target.to)
                          ?.isCapture,
                      );
                      void sendAction(
                        {
                          type: 'move',
                          from: target.from,
                          to: target.to,
                          promotion: ch.code,
                        },
                        isCap,
                      );
                    }}
                  >
                    <ChessPiece kind={ch.code} color={viewerIsWhite ? 'w' : 'b'} />
                  </button>
                ))}
              </div>
              <button type="button" className="hs-bt-btn" onClick={() => setPendingPromo(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </BoardTableShell>
  );
}
