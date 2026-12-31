import {
  BoardTableSetup,
  BoardTableShell,
  CardTableLobby,
  PassAndPlayCurtain,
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
import { DOMINOES_SCHEMA_VERSION, parseDominoesLaunchMode } from '../metadata';
import type {
  DominoAction,
  DominoEnd,
  DominoGameState,
  DominoMode,
  DominoOptions,
  DominoSaveState,
  DominoSeat,
  DominoSeatSnapshot,
  DominoTargetScore,
} from '../types';
import { createDominoesWasmClient, type DominoesWasmClient } from '../wasm/dominoesWasmClient';
import { DominoChain } from './DominoChain';
import { DominoTileSvg } from './DominoTileSvg';
import './dominoes.css';

export interface DominoesGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => DominoesWasmClient;
}

type DominoRules = {
  mode: DominoMode;
  targetScore: DominoTargetScore;
};

const DOM_DEFAULT_PRESET = {
  opponentCount: 1,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: {
    mode: 'draw' as DominoMode,
    targetScore: 100 as DominoTargetScore,
  } satisfies DominoRules,
};

const DOM_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    mode: 'draw' as DominoMode,
    targetScore: 0 as DominoTargetScore,
  } satisfies DominoRules,
};

function buildSoloSeats(
  hostName: string,
  hostAvatarId: string,
  hostAccent: string,
  setup: TableSetupConfig,
): DominoSeat[] {
  const count = Math.max(1, Math.min(3, setup.opponents.length));
  const cids = resolveRandomOpponents(setup.opponents, count);
  const seats: DominoSeat[] = [
    {
      index: 0,
      kind: 'human',
      displayName: hostName,
      avatarId: hostAvatarId,
      accentColor: hostAccent,
    },
  ];
  for (let i = 0; i < cids.length; i++) {
    const cid = cids[i]!;
    const meta = getCharacterById(cid);
    seats.push({
      index: i + 1,
      kind: 'cpu',
      displayName: meta.name,
      characterId: cid,
      difficulty: setup.difficulty,
    });
  }
  return seats;
}

export function DominoesGame({ services, initialMode, wasmClientFactory }: DominoesGameProps) {
  const launch = useMemo(() => parseDominoesLaunchMode(initialMode), [initialMode]);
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
    'dominoes',
    DOM_DEFAULT_PRESET,
    DOM_CHILD_DEFAULTS,
  );
  const options: DominoOptions = preset.rules;

  const [mode, setMode] = useState<
    'setup' | 'solo' | 'pass_and_play' | 'online_entry' | 'online_lobby' | 'online_playing'
  >(() =>
    launch.roomCode && !isGuest
      ? 'online_lobby'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [gameState, setGameState] = useState<DominoGameState | null>(null);
  const [snapshot, setSnapshot] = useState<DominoSeatSnapshot | null>(null);
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [curtainOpen, setCurtainOpen] = useState(false);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(launch.roomCode ?? '');
  const [onlineCode, setOnlineCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [onlineSeatCount, setOnlineSeatCount] = useState(2);
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<DominoesWasmClient | null>(null);
  const banterSeqRef = useRef(1);
  const lastEnqueuedBanterRef = useRef<string | null>(null);
  const recordedMatchRef = useRef<string | null>(null);
  const prevOnlineTurnRef = useRef<number | null>(null);
  const prevOnlineMoveRef = useRef<number>(0);

  const fastBots =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createDominoesWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  const persistLocal = useCallback(
    async (localMode: 'solo' | 'pass_and_play', st: DominoGameState) => {
      if (st.phase === 'finished') {
        await services.storage.deleteSave(localMode).catch(() => {});
        return;
      }
      const save: DominoSaveState = {
        mode: localMode,
        state: st,
        options: st.options,
        elapsedMs: 0,
      };
      await services.storage
        .saveGame({
          schemaVersion: DOMINOES_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'dominoes',
          slot: localMode,
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `dominoes:${st.seed}`,
            completed: false,
            elapsedMs: 0,
            filledCells: st.moveCount,
            progressLabel: `Round ${st.roundNumber} · ${st.scores.join('–')}`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const emitBanter = useCallback(
    (st: DominoGameState, events: readonly string[]) => {
      if (events.length === 0 || !cardSettings.cpuBanterEnabled) return;
      const cpuSeat =
        st.seats.find((s) => s.index !== 0 && s.kind === 'cpu' && s.characterId) ??
        st.seats.find((s) => s.kind === 'cpu' && s.characterId);
      if (!cpuSeat || !cpuSeat.characterId) return;
      const priority = [
        'domino_round_win',
        'domino_blocked',
        'domino_all_fives',
        'domino_double_play',
        'domino_draw_forced',
        'win_round',
        'game_start',
      ];
      const event = priority.find((p) => events.includes(p)) ?? events[events.length - 1]!;
      const msg = createOfflineBanter(
        cpuSeat.index,
        cpuSeat.characterId,
        event,
        banterSeqRef.current++,
        effectiveAdultBanter,
        'board',
      );
      setSoloBanter({ ...msg, speakerName: cpuSeat.displayName });
    },
    [cardSettings.cpuBanterEnabled, effectiveAdultBanter],
  );

  const syncSnapshot = useCallback(
    async (st: DominoGameState, pnp: boolean, prevTurn?: number, persist = true) => {
      const viewerSeat = pnp ? st.turn : 0;
      const snap = await getClient().snapshotForSeat(st, viewerSeat);
      setGameState(st);
      setSnapshot(snap);
      setSelectedTileId(null);
      if (pnp && st.phase === 'playing' && prevTurn !== undefined && prevTurn !== st.turn) {
        setCurtainOpen(true);
      }
      if (st.phase === 'finished' && recordedMatchRef.current !== `dom-${st.seed}`) {
        recordedMatchRef.current = `dom-${st.seed}`;
        audio.playChime();
        if (!pnp) {
          recordSoloCardMatch(services, {
            matchId: `dominoes-solo-${st.seed}`,
            gameId: 'dominoes',
            won: !st.isTie && st.winnerSeat === 0,
            tied: Boolean(st.isTie),
            highlights: {
              allFivesScored: st.highlights[0]?.['allFivesScored'] ?? 0,
              doublesPlayed: st.highlights[0]?.['doublesPlayed'] ?? 0,
              blockedWins: st.highlights[0]?.['blockedWins'] ?? 0,
            },
          });
        }
      }
      if (persist) {
        await persistLocal(pnp ? 'pass_and_play' : 'solo', st);
      }
    },
    [audio, getClient, persistLocal, services],
  );

  const hasRestoredRef = useRef(false);

  // Restore saved solo or pass_and_play Dominoes match on mount / Resume launch (P0-3).
  useEffect(() => {
    if (hasRestoredRef.current) return;
    hasRestoredRef.current = true;
    if (launch.mode === 'online' || launch.roomCode) return;
    let active = true;
    const slot = launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo';
    void services.storage
      .loadSave<string>(slot)
      .then(async (env) => {
        if (!active || !env || typeof env.payload !== 'string') return;
        let parsed: DominoSaveState | null;
        try {
          parsed = JSON.parse(env.payload) as DominoSaveState | null;
        } catch {
          await services.storage.deleteSave(slot).catch(() => {});
          return;
        }
        const st = parsed?.state;
        if (
          !parsed ||
          !st ||
          st.phase === 'finished' ||
          !Array.isArray(st.seats) ||
          !Array.isArray(st.hands) ||
          !Array.isArray(st.scores)
        ) {
          await services.storage.deleteSave(slot).catch(() => {});
          return;
        }
        if (parsed.options) {
          updateRules({
            mode: parsed.options.mode,
            targetScore: parsed.options.targetScore,
          });
        }
        const isPnp = parsed.mode === 'pass_and_play';
        setCurtainOpen(isPnp && st.phase === 'playing');
        setMode(isPnp ? 'pass_and_play' : 'solo');
        await syncSnapshot(st, isPnp, undefined, false);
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
        opponentCount: cfg.opponents.length,
        difficulty: cfg.difficulty,
        opponents: cfg.opponents,
        rules: options,
      });
      await audio.unlock();
      try {
        const seats = buildSoloSeats(
          services.activeProfile.name || 'You',
          services.activeProfile.avatarId,
          services.activeProfile.accentColor,
          cfg,
        );
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const st = await getClient().newGame(seed, seats, options);
        setCurtainOpen(false);
        setMode('solo');
        await syncSnapshot(st, false);
        emitBanter(st, ['game_start']);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Dominoes.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, emitBanter, getClient, options, savePreset, services.activeProfile, syncSnapshot],
  );

  const startPassAndPlay = useCallback(
    async (players: readonly PassAndPlayPlayerConfig[]) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      recordedMatchRef.current = null;
      await audio.unlock();
      try {
        const seats: DominoSeat[] = players.map((p, idx) => ({
          index: idx,
          kind: 'human',
          displayName: p.name || `Player ${idx + 1}`,
          avatarId: services.activeProfile.avatarId,
          accentColor: services.activeProfile.accentColor,
        }));
        const seed = Math.floor(Math.random() * 1_000_000) + 1;
        const st = await getClient().newGame(seed, seats, options);
        setMode('pass_and_play');
        setCurtainOpen(true);
        await syncSnapshot(st, true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Pass & Play.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options, services.activeProfile, syncSnapshot],
  );

  const applyLocalAction = useCallback(
    async (action: DominoAction) => {
      if (!gameState) return;
      const pnp = mode === 'pass_and_play';
      const actor = action.type === 'next_round' ? 0 : pnp ? gameState.turn : 0;
      setErrorMsg(null);
      try {
        const res = await getClient().applyAction(gameState, actor, action);
        if (action.type === 'play') audio.playDominoClack();
        else if (action.type === 'draw') audio.playDominoDraw();
        if (!pnp) emitBanter(res.state, res.events);
        await syncSnapshot(res.state, pnp, gameState.turn);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Illegal domino move.');
      }
    },
    [audio, emitBanter, gameState, getClient, mode, syncSnapshot],
  );

  // CPU turn loop in Solo mode.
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
          if (act.type === 'play') audio.playDominoClack();
          else if (act.type === 'draw') audio.playDominoDraw();
          emitBanter(res.state, res.events);
          await syncSnapshot(res.state, false, gameState.turn);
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
    emitBanter,
    fastBots,
    gameState,
    getClient,
    getCpuTurnDelayMs,
    mode,
    syncSnapshot,
    waitBeforeCpuTurn,
  ]);

  const cardRoom = useCardRoom<DominoSeatSnapshot>({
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

  const isOnline = mode === 'online_playing';
  const activeSnap = isOnline ? (cardRoom.room?.driverState ?? null) : snapshot;

  useEffect(() => {
    if (!isOnline || !activeSnap) {
      prevOnlineTurnRef.current = null;
      return;
    }
    if (activeSnap.moveCount > prevOnlineMoveRef.current) {
      if (activeSnap.lastMove?.type === 'draw') audio.playDominoDraw();
      else if (activeSnap.lastMove?.type === 'play') audio.playDominoClack();
    }
    prevOnlineMoveRef.current = activeSnap.moveCount;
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
      title: 'Dominoes',
      summary: 'Match pip ends to build the chain and be first to empty your rack.',
      activeHouseRules: [
        `Mode: ${options.mode === 'all_fives' ? 'All Fives' : options.mode === 'block' ? 'Block' : 'Draw'}`,
        `Match Target: ${options.targetScore === 0 ? 'Single Round' : `${options.targetScore} pts`}`,
      ],
      sections: [
        {
          heading: 'Modes',
          bullets: [
            'Draw: Draw from the boneyard until you can play or the boneyard runs empty.',
            'Block: No drawing — pass immediately when no tile fits.',
            'All Fives: Score immediately whenever open chain ends sum to a multiple of 5 (doubles count both halves!).',
          ],
        },
        {
          heading: 'Round End & Blocked Games',
          bullets: [
            'Empty your hand to score the sum of opponents’ remaining pips.',
            'If everyone passes, the lowest remaining pip total wins the net pip difference (ties award 0 pts).',
          ],
        },
      ],
    }),
    [options.mode, options.targetScore],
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
          gameId: 'dominoes',
          seatCount: onlineSeatCount,
          options: {
            ...options,
            cpuSpeed: cardSettings.cpuSpeed,
            tieSpeedToBanter: cardSettings.tieSpeedToBanter,
            adultBanter: effectiveAdultBanter,
          },
        }),
      });
      if (!res.ok) throw new Error('Could not create online Dominoes room.');
      const data = (await res.json()) as { room: { code: string } };
      setOnlineCode(data.room.code);
      setMode('online_lobby');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to host room.');
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    cardSettings.cpuSpeed,
    cardSettings.tieSpeedToBanter,
    effectiveAdultBanter,
    onlineSeatCount,
    options,
  ]);

  if (mode === 'setup') {
    const hasResume = Boolean(gameState && snapshot && gameState.phase !== 'finished');
    const resumeSlot =
      gameState && gameState.seats.every((s) => s.kind === 'human') ? 'pass_and_play' : 'solo';
    return (
      <BoardTableSetup
        testId="dominoes-setup"
        title="Dominoes"
        minOpponents={1}
        maxOpponents={3}
        defaultOpponentCount={preset.opponentCount}
        defaultDifficulty={preset.difficulty}
        initialOpponents={preset.opponents}
        initialMode={launch.mode === 'pass_and_play' ? 'pass_and_play' : 'solo'}
        savedMatch={
          hasResume && gameState
            ? {
                modeLabel: resumeSlot === 'pass_and_play' ? 'Pass & Play' : 'Solo vs. CPU',
                progressLabel: `Round ${gameState.roundNumber} · ${gameState.scores.join('–')}`,
                onResume: () => setMode(resumeSlot),
                onDiscard: () => {
                  setGameState(null);
                  setSnapshot(null);
                  void services.storage.deleteSave(resumeSlot).catch(() => {});
                },
              }
            : null
        }
        passAndPlay={{
          minPlayers: 2,
          maxPlayers: 4,
          defaultPlayerCount: 2,
          defaultFirstPlayerName: services.activeProfile.name || 'Player 1',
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
          <div className="hs-ct-rules-row">
            <div className="hs-ct-setup-group">
              <span className="hs-ct-setup-label">Variant</span>
              <div className="hs-ct-setup-pills">
                {(
                  [
                    { id: 'draw', label: 'Draw' },
                    { id: 'block', label: 'Block' },
                    { id: 'all_fives', label: 'All Fives' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.mode === m.id}
                    onClick={() => updateRules({ mode: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="hs-ct-setup-group">
              <span className="hs-ct-setup-label">Target Score</span>
              <div className="hs-ct-setup-pills">
                {([0, 100, 150] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={options.targetScore === t}
                    onClick={() => updateRules({ targetScore: t })}
                  >
                    {t === 0 ? 'Single Round' : `${t} pts`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        }
      />
    );
  }

  if (mode === 'online_entry' && !isGuest) {
    return (
      <div className="hs-bt-setup-screen" data-testid="dominoes-online-entry">
        <div className="hs-bt-setup-topbar">
          <button type="button" className="hs-bt-btn" onClick={() => setMode('setup')}>
            ← Play
          </button>
          <h2 className="hs-bt-setup-title">Dominoes Online</h2>
          <span />
        </div>
        {errorMsg ? (
          <p className="hs-bt-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        <div className="hs-bt-online-bar-col">
          <strong className="hs-bt-online-label">Seats</strong>
          <div className="hs-ct-setup-pills">
            {[2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={onlineSeatCount === n}
                onClick={() => setOnlineSeatCount(n)}
              >
                {n} Players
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
          title="Dominoes"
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
          Setting up Dominoes table…
        </p>
      </div>
    );
  }

  const isPassAndPlay = mode === 'pass_and_play';
  const viewerSeat = activeSnap.viewerSeat;
  const oppSeat = activeSnap.seats.find((s) => s.index !== viewerSeat) ?? activeSnap.seats[1]!;
  const activePlayerName = activeSnap.seats[activeSnap.turn]?.displayName ?? 'Player';
  const isMyTurn = isPassAndPlay
    ? activeSnap.phase === 'playing' && !curtainOpen
    : activeSnap.phase === 'playing' && activeSnap.turn === viewerSeat;

  const legalMap = new Map<string, readonly DominoEnd[]>();
  for (const lp of activeSnap.legalPlays ?? []) {
    legalMap.set(lp.tileId, lp.ends);
  }
  const selectedEnds = selectedTileId ? (legalMap.get(selectedTileId) ?? []) : [];
  const awaitingEndChoice = isMyTurn && selectedTileId !== null && selectedEnds.length === 2;

  const dispatchAction = (action: DominoAction) => {
    setSelectedTileId(null);
    if (isOnline) {
      cardRoom.sendAction(action);
    } else {
      void applyLocalAction(action);
    }
  };

  const handleTileTap = (tileId: string) => {
    if (!isMyTurn) return;
    const ends = legalMap.get(tileId);
    if (!ends || ends.length === 0) return;
    if (ends.length === 1) {
      dispatchAction({ type: 'play', tileId, end: ends[0] });
    } else {
      setSelectedTileId((prev) => (prev === tileId ? null : tileId));
    }
  };

  const winnerName =
    activeSnap.winnerSeat >= 0
      ? (activeSnap.seats[activeSnap.winnerSeat]?.displayName ?? 'Player')
      : 'Player';
  const turnLabel =
    activeSnap.phase === 'finished'
      ? activeSnap.isTie
        ? 'Match Tied!'
        : `${winnerName} Wins!`
      : activeSnap.phase === 'round_over'
        ? `Round ${activeSnap.roundNumber} Over`
        : isPassAndPlay
          ? `${activePlayerName}'s Turn`
          : activeSnap.turn === viewerSeat
            ? 'Your Turn'
            : `${activePlayerName}…`;

  return (
    <>
      <BoardTableShell
        ariaLabel="Dominoes table"
        title="Dominoes"
        turnLabel={turnLabel}
        opponent={{
          seatIndex: oppSeat.index,
          kind: oppSeat.kind,
          displayName: oppSeat.displayName,
          characterId: oppSeat.characterId,
          difficulty: oppSeat.difficulty,
          isActiveTurn: activeSnap.phase === 'playing' && activeSnap.turn === oppSeat.index,
          scoreLabel:
            activeSnap.seats.length === 2
              ? `${activeSnap.handCounts[oppSeat.index] ?? 0} tiles · ${activeSnap.scores[oppSeat.index] ?? 0} pts`
              : `Round ${activeSnap.roundNumber}`,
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
        playerStatus={
          <span className="hs-bt-pill">
            {activeSnap.seats[viewerSeat]?.displayName ?? 'You'}:{' '}
            {activeSnap.scores[viewerSeat] ?? 0} pts · {activeSnap.handCounts[viewerSeat] ?? 0}{' '}
            tiles · R{activeSnap.roundNumber}
          </span>
        }
      >
        <div className={`hs-dom-wrap${activeSnap.seats.length === 2 ? ' hs-dom-wrap-2p' : ''}`}>
          {activeSnap.seats.length > 2 ? (
            <div className="hs-dom-scoreboard" role="group" aria-label="Scores">
              {activeSnap.seats.map((seat) => (
                <span
                  key={seat.index}
                  data-seat-index={seat.index}
                  className="hs-dom-score-chip"
                  data-active={
                    activeSnap.phase === 'playing' && activeSnap.turn === seat.index
                      ? 'true'
                      : undefined
                  }
                >
                  <span>{seat.displayName}</span>
                  <span>{activeSnap.scores[seat.index] ?? 0} pts</span>
                  <span>({activeSnap.handCounts[seat.index] ?? 0})</span>
                </span>
              ))}
            </div>
          ) : null}

          <DominoChain
            chain={activeSnap.chain ?? []}
            lastTileId={activeSnap.lastMove?.tileId}
            leftEnd={activeSnap.leftEnd}
            rightEnd={activeSnap.rightEnd}
            openEndSum={activeSnap.openEndSum}
            isAllFives={activeSnap.options.mode === 'all_fives'}
            awaitingEndChoice={awaitingEndChoice}
            canPlayLeft={selectedEnds.includes('left')}
            canPlayRight={selectedEnds.includes('right')}
            onChooseEnd={(end) => {
              if (!selectedTileId) return;
              dispatchAction({ type: 'play', tileId: selectedTileId, end });
            }}
          />

          <div className="hs-dom-rack-bar" role="region" aria-label="Your domino rack">
            {curtainOpen && isPassAndPlay ? (
              <div className="hs-dom-curtain-placeholder">
                Waiting for {activePlayerName} to reveal their hand…
              </div>
            ) : (
              <div className="hs-dom-rack-tiles">
                {(activeSnap.myHand ?? []).map((tile) => {
                  const ends = legalMap.get(tile.id);
                  const playable = isMyTurn && Boolean(ends && ends.length > 0);
                  const selected = selectedTileId === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      className="hs-dom-rack-btn"
                      data-testid={`domino-tile-${tile.id}`}
                      data-playable={playable ? 'true' : undefined}
                      aria-pressed={selected}
                      aria-label={`Domino ${tile.low} and ${tile.high}${playable ? ', playable' : ''}`}
                      disabled={!playable}
                      onClick={() => handleTileTap(tile.id)}
                    >
                      <DominoTileSvg
                        a={tile.low}
                        b={tile.high}
                        orientation="vertical"
                        highlighted={selected}
                        className="hs-dom-rack-svg"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            <div className="hs-dom-rack-actions">
              {activeSnap.phase === 'round_over' ? (
                <button
                  type="button"
                  className="hs-bt-btn hs-bt-btn-primary"
                  onClick={() => dispatchAction({ type: 'next_round' })}
                >
                  Next Round
                </button>
              ) : null}
              {activeSnap.options.mode !== 'block' ? (
                <button
                  type="button"
                  className="hs-bt-btn"
                  data-testid="domino-draw-btn"
                  disabled={!isMyTurn || !activeSnap.canDraw}
                  onClick={() => dispatchAction({ type: 'draw' })}
                >
                  Boneyard ({activeSnap.boneyardCount})
                </button>
              ) : null}
              {isMyTurn && activeSnap.canPass ? (
                <button
                  type="button"
                  className="hs-bt-btn hs-bt-btn-primary"
                  data-testid="domino-pass-btn"
                  onClick={() => dispatchAction({ type: 'pass' })}
                >
                  Pass Turn
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </BoardTableShell>

      <PassAndPlayCurtain
        open={isPassAndPlay && curtainOpen && activeSnap.phase === 'playing'}
        nextPlayerName={activePlayerName}
        playerBadge={`Round ${activeSnap.roundNumber}`}
        subtitle={`Pass the device to ${activePlayerName} — Tap to Reveal Hand.`}
        confirmLabel={`I'm ${activePlayerName} — Show Hand`}
        onReady={() => setCurtainOpen(false)}
      />
    </>
  );
}
