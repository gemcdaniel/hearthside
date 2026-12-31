import {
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
  type LastTrickData,
  type SeatDisplayInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseHeartsLaunchMode } from '../metadata';
import {
  codeToCard,
  createOfflineBanter,
  formatPassDirection,
  sortHeartsHandCodes,
  type HeartsAction,
  type HeartsGameState,
  type HeartsMoonMode,
  type HeartsRoundSummary,
  type HeartsSaveState,
  type HeartsSeat,
  type HeartsSeatSnapshot,
} from '../types';
import { createHeartsWasmClient, type HeartsWasmClient } from '../wasm/heartsWasmClient';
import { HandSummaryModal } from './HandSummaryModal';
import './hearts.css';
import { MatchEndModal } from './MatchEndModal';

export interface HeartsGameProps {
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

function isPointCardCode(code: string): boolean {
  const c = codeToCard(code);
  return c.suit === 'H' || (c.suit === 'S' && c.rank === 12);
}

function computeLegalCardsLocal(state: HeartsGameState, seatIndex: number): string[] {
  if (state.phase !== 'playing' || state.activeSeat !== seatIndex) {
    return [];
  }
  const hand = state.hands[seatIndex] ?? [];
  if (hand.length === 0) {
    return [];
  }
  if (state.currentTrick.cards.length === 0) {
    if (state.trickNumber === 1 && hand.includes('2C')) {
      return ['2C'];
    }
    if (!state.heartsBroken) {
      const nonHearts = hand.filter((code) => codeToCard(code).suit !== 'H');
      if (nonHearts.length > 0) {
        return nonHearts;
      }
    }
    return [...hand];
  }

  const leadSuit = state.currentTrick.leadSuit;
  const matching = hand.filter((code) => codeToCard(code).suit === leadSuit);
  if (matching.length > 0) {
    if (state.trickNumber === 1) {
      const safe = matching.filter((code) => !isPointCardCode(code));
      if (safe.length > 0) {
        return safe;
      }
    }
    return matching;
  }
  if (state.trickNumber === 1) {
    const safe = hand.filter((code) => !isPointCardCode(code));
    if (safe.length > 0) {
      return safe;
    }
  }
  return [...hand];
}

function buildSnapshotFromSoloState(
  state: HeartsGameState,
  viewerSeat: number,
): HeartsSeatSnapshot {
  const myHand = state.hands[viewerSeat] ?? [];
  return {
    phase: state.phase,
    handNumber: state.handNumber,
    passDirection: state.passDirection,
    viewerSeat,
    activeSeat: state.activeSeat,
    myHand,
    receivedPass: state.phase !== 'passing' ? (state.receivedPasses[viewerSeat] ?? []) : undefined,
    hasSubmittedPass: Boolean(state.passSubmitted[viewerSeat]),
    legalCards: computeLegalCardsLocal(state, viewerSeat),
    canNextHand: state.phase === 'hand_summary',
    currentTrick: state.currentTrick,
    lastTrick: state.lastTrick,
    trickNumber: state.trickNumber,
    heartsBroken: state.heartsBroken,
    handPoints: state.handPoints,
    totalScores: state.totalScores,
    moonShooterSeat: state.moonShooterSeat,
    targetScore: state.targetScore,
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
      handPoints: state.handPoints[idx] ?? 0,
      totalScore: state.totalScores[idx] ?? 0,
      hasSubmittedPass: Boolean(state.passSubmitted[idx]),
    })),
    jackWinnerSeat: state.jackWinnerSeat ?? -1,
    jackOfDiamonds: state.jackOfDiamonds ?? false,
    moonMode: state.moonMode ?? 'add_others',
    winnerSeats: state.winnerSeats,
    turnCount: state.turnCount,
  };
}

function nextSoloBotSeat(state: HeartsGameState): number {
  if (state.phase === 'passing') {
    for (let i = 0; i < state.seats.length; i++) {
      if (state.seats[i]?.kind === 'cpu' && !state.passSubmitted[i]) {
        return i;
      }
    }
    return -1;
  }
  if (state.phase === 'playing') {
    const active = state.activeSeat;
    if (active >= 0 && state.seats[active]?.kind === 'cpu') {
      return active;
    }
  }
  return -1;
}

const HT_DEFAULT_PRESET = {
  opponentCount: 3,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: {
    targetScore: 100 as 50 | 100,
    jackOfDiamonds: false,
    moonMode: 'add_others' as HeartsMoonMode,
  },
};

const HT_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: {
    targetScore: 50 as 50 | 100,
    jackOfDiamonds: false,
    moonMode: 'add_others' as HeartsMoonMode,
  },
};

export function HeartsGame({ services, initialMode }: HeartsGameProps) {
  const launch = parseHeartsLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'hearts',
    HT_DEFAULT_PRESET,
    HT_CHILD_DEFAULTS,
  );
  const targetScore = preset.rules.targetScore;
  const jackOfDiamonds = preset.rules.jackOfDiamonds;
  const moonMode = preset.rules.moonMode;
  const setTargetScore = useCallback(
    (next: 50 | 100) => updateRules({ targetScore: next }),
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
  const prevSnapRef = useRef<HeartsSeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [soloState, setSoloState] = useState<HeartsGameState | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [selectedPassCodes, setSelectedPassCodes] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<HeartsWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createHeartsWasmClient();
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
        const parsed = JSON.parse(envelope.payload) as HeartsSaveState | null;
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

  const persistSoloState = useCallback(
    async (next: HeartsGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.phase === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const isTie = next.winnerSeats.length > 1;
          const inTop = next.winnerSeats.includes(0);
          const moonShots = next.moonShots?.[0] ?? (next.moonShooterSeat === 0 ? 1 : 0);
          recordSoloCardMatch(services, {
            matchId: `solo:hearts:${next.seed}`,
            gameId: 'hearts',
            won: !isTie && inTop,
            tied: isTie && inTop,
            highlights: moonShots > 0 ? { moonShots } : undefined,
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: HeartsSaveState = {
        gameId: 'hearts',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'hearts',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `hearts:${next.seed}`,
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
  const cardRoom = useCardRoom<HeartsSeatSnapshot, HeartsRoundSummary>({
    roomCode: onlineRoomCode,
    enabled: viewMode === 'online_room' && Boolean(onlineRoomCode) && !isGuest,
  });

  // Drive solo CPU turns (passes & trick plays) via WASM Worker.
  useEffect(() => {
    if (viewMode !== 'solo' || !soloState || soloState.phase === 'finished') {
      return;
    }
    const botSeatIdx = nextSoloBotSeat(soloState);
    if (botSeatIdx < 0) {
      return;
    }
    const botSeat = soloState.seats[botSeatIdx];
    if (!botSeat || !botSeat.characterId) {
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
            botSeat.index,
            botSeat.characterId!,
            botSeat.difficulty ?? 'medium',
          );
          if (cancelled) {
            return;
          }
          const res = await client.applyAction(soloState, botSeat.index, act);
          if (cancelled) {
            return;
          }
          setSoloState(res.state);
          void persistSoloState(res.state);
          const ev = res.events[res.events.length - 1];
          if (ev && botSeat.characterId) {
            banterSeqRef.current += 1;
            setSoloBanter(
              createOfflineBanter(
                botSeat.index,
                botSeat.characterId,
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
      const seats: HeartsSeat[] = [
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
        rules: { targetScore, jackOfDiamonds, moonMode },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, targetScore, { jackOfDiamonds, moonMode });
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setSelectedPassCodes([]);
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Hearts.');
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
          gameId: 'hearts',
          seatCount: 4,
          options: {
            targetScore,
            jackOfDiamonds,
            moonMode,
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

  async function dispatchAction(action: HeartsAction) {
    setErrorMsg(null);
    if (viewMode === 'online_room') {
      cardRoom.sendAction(action);
      if (action.kind === 'submit_pass') {
        setSelectedPassCodes([]);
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
      if (action.kind === 'submit_pass' || action.kind === 'next_hand') {
        setSelectedPassCodes([]);
      }
      void persistSoloState(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Move rejected.');
    }
  }

  const activeSnapshot: HeartsSeatSnapshot | null = useMemo(() => {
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
    if (prev.phase === 'passing' && next.phase === 'playing') {
      const passTarget =
        prev.passDirection === 'left'
          ? 'west'
          : prev.passDirection === 'right'
            ? 'east'
            : prev.passDirection === 'across'
              ? 'north'
              : null;
      if (passTarget) {
        void choreography.animatePassCards('south', passTarget, 3);
      }
    }
    if (next.currentTrick.cards.length > prev.currentTrick.cards.length) {
      const latest = next.currentTrick.cards[next.currentTrick.cards.length - 1];
      if (latest) {
        void choreography.animatePlayCard(
          anchorFor(latest.seat),
          'center',
          codeToCard(latest.card),
          true,
        );
      }
    } else if (
      next.lastTrick &&
      (next.trickNumber > prev.trickNumber ||
        (prev.phase === 'playing' && next.phase !== 'playing'))
    ) {
      void choreography.animateTrickSweep(
        anchorFor(next.lastTrick.winnerSeat),
        next.lastTrick.cards.map((tp) => codeToCard(tp.card)),
      );
    }
    if (prev.phase !== 'finished' && next.phase === 'finished') {
      audio.playChime();
    }
  }, [activeSnapshot, audio, choreography, viewMode]);

  // Render Setup screen
  if (viewMode === 'setup') {
    return (
      <section className="hs-ht-screen" aria-label="Hearts setup">
        <div className="hs-ht-topbar">
          <button type="button" className="hs-ht-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-ht-title">Hearts</h1>
          <span />
        </div>

        <div className="hs-ht-target-bar" role="group" aria-label="Target score">
          <span className="hs-ht-label">Match Length</span>
          <div className="hs-ht-header-meta">
            <button
              type="button"
              className={targetScore === 50 ? 'hs-ht-btn-primary' : 'hs-ht-btn-secondary'}
              aria-pressed={targetScore === 50}
              onClick={() => setTargetScore(50)}
            >
              50 pts
            </button>
            <button
              type="button"
              className={targetScore === 100 ? 'hs-ht-btn-primary' : 'hs-ht-btn-secondary'}
              aria-pressed={targetScore === 100}
              onClick={() => setTargetScore(100)}
            >
              100 pts
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-ht-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Solo vs. CPU (4 Players)"
          minOpponents={3}
          maxOpponents={3}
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
                    setSelectedPassCodes([]);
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
                  checked={jackOfDiamonds}
                  onChange={(e) => updateRules({ jackOfDiamonds: e.target.checked })}
                />
                <span>Jack of Diamonds (-10)</span>
              </label>
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Shoot the Moon</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Shoot the Moon mode">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={moonMode === 'add_others'}
                    onClick={() => updateRules({ moonMode: 'add_others' })}
                  >
                    +26 Others
                  </button>
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={moonMode === 'subtract_self'}
                    onClick={() => updateRules({ moonMode: 'subtract_self' })}
                  >
                    -26 Self
                  </button>
                </div>
              </div>
            </>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-ht-online-card" aria-label="Online multiplayer">
            <h2 className="hs-ht-title">Play Online with Family</h2>
            <div className="hs-ht-join-row">
              <button
                type="button"
                className="hs-ht-btn-primary"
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
      <section className="hs-ht-screen" aria-label="Hearts online">
        <div className="hs-ht-topbar">
          <button
            type="button"
            className="hs-ht-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-ht-title">Hearts Online</h1>
          <span />
        </div>

        <div className="hs-ht-online-card">
          <h2 className="hs-ht-title">Host a 4-Player Table</h2>
          <div className="hs-ht-join-row">
            <label className="hs-ct-rule-toggle">
              <input
                type="checkbox"
                checked={jackOfDiamonds}
                onChange={(e) => updateRules({ jackOfDiamonds: e.target.checked })}
              />
              <span>Jack of Diamonds (-10)</span>
            </label>
            <div className="hs-ct-setup-pills" role="group" aria-label="Shoot the Moon mode">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={moonMode === 'add_others'}
                onClick={() => updateRules({ moonMode: 'add_others' })}
              >
                +26 Others
              </button>
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={moonMode === 'subtract_self'}
                onClick={() => updateRules({ moonMode: 'subtract_self' })}
              >
                -26 Self
              </button>
            </div>
          </div>
          <div className="hs-ht-join-row" role="group" aria-label="Target score">
            {[50, 100].map((pts) => (
              <button
                key={pts}
                type="button"
                className={targetScore === pts ? 'hs-ht-btn-primary' : 'hs-ht-btn-secondary'}
                aria-pressed={targetScore === pts}
                onClick={() => setTargetScore(pts as 50 | 100)}
              >
                {pts} pts
              </button>
            ))}
            <button
              type="button"
              className="hs-ht-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-ht-online-card">
          <h2 className="hs-ht-title">Join with Code</h2>
          <div className="hs-ht-join-row">
            <input
              type="text"
              className="hs-ht-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-ht-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-ht-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-ht-screen">
        <CardTableLobby
          title="Hearts"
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
  const isPassing = activeSnapshot.phase === 'passing';
  const isMyPlayTurn =
    activeSnapshot.phase === 'playing' && activeSnapshot.activeSeat === viewerSeat;

  const sortedHandCodes = sortHeartsHandCodes(activeSnapshot.myHand);
  const myHandCards = sortedHandCodes.map(codeToCard);
  const legalSet = new Set(activeSnapshot.legalCards);
  const receivedSet = new Set(
    activeSnapshot.phase === 'playing' &&
      activeSnapshot.trickNumber === 1 &&
      activeSnapshot.currentTrick.cards.length < 4
      ? (activeSnapshot.receivedPass ?? [])
      : [],
  );

  const playableIndices = new Set<number>();
  const selectedIndices = new Set<number>();

  sortedHandCodes.forEach((code, idx) => {
    if (isPassing && !activeSnapshot.hasSubmittedPass) {
      playableIndices.add(idx);
      if (selectedPassCodes.includes(code)) {
        selectedIndices.add(idx);
      }
    } else if (isMyPlayTurn) {
      if (legalSet.has(code)) {
        playableIndices.add(idx);
      }
      if (receivedSet.has(code)) {
        selectedIndices.add(idx);
      }
    } else if (receivedSet.has(code)) {
      selectedIndices.add(idx);
    }
  });

  // Relative compass mapping: viewer = south, +1 = west, +2 = north, +3 = east.
  const seatCount = activeSnapshot.seats.length;
  const westIdx = (viewerSeat + 1) % seatCount;
  const northIdx = (viewerSeat + 2) % seatCount;
  const eastIdx = (viewerSeat + 3) % seatCount;

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const winnerSet = new Set(activeSnapshot.winnerSeats);
  const opponentSeats: SeatDisplayInfo[] = [westIdx, northIdx, eastIdx]
    .map((idx) => activeSnapshot.seats[idx])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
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
          activeSnapshot.phase !== 'finished' &&
          s.kind === 'human' &&
          roomSeat &&
          !roomSeat.connected,
        ),
        statusLabel: isPassing
          ? s.hasSubmittedPass
            ? 'Ready'
            : 'Picking...'
          : `${s.handPoints} / ${s.totalScore} pts`,
        isActiveTurn: activeSnapshot.phase === 'playing' && activeSnapshot.activeSeat === s.index,
        expression:
          activeBanter && activeBanter.seatIndex === s.index
            ? activeBanter.expression
            : activeSnapshot.phase === 'finished'
              ? winnerSet.has(s.index)
                ? 'celebrating'
                : 'shocked'
              : activeSnapshot.activeSeat === s.index
                ? 'thinking'
                : 'idle',
      };
    });
  const activeSeatMeta = activeSnapshot.seats[activeSnapshot.activeSeat];
  const displayTrick =
    activeSnapshot.currentTrick.cards.length > 0
      ? activeSnapshot.currentTrick
      : activeSnapshot.lastTrick;

  function trickCardForSeat(seatIdx: number): string | null {
    const found = displayTrick?.cards.find((tp) => tp.seat === seatIdx);
    return found ? found.card : null;
  }

  function handleHandCardActivate(index: number) {
    const code = sortedHandCodes[index];
    if (!code) {
      return;
    }
    if (isPassing && !activeSnapshot?.hasSubmittedPass) {
      setSelectedPassCodes((prev) => {
        if (prev.includes(code)) {
          return prev.filter((c) => c !== code);
        }
        if (prev.length >= 3) {
          return prev;
        }
        return [...prev, code];
      });
      return;
    }
    if (isMyPlayTurn && legalSet.has(code)) {
      void dispatchAction({ kind: 'play_card', card: code });
    }
  }

  const headerPillText =
    activeSnapshot.phase === 'finished'
      ? 'Match Over'
      : activeSnapshot.phase === 'hand_summary'
        ? `Hand ${activeSnapshot.handNumber} Done`
        : isPassing
          ? formatPassDirection(activeSnapshot.passDirection)
          : isMyPlayTurn
            ? 'Your Turn'
            : `${activeSeatMeta?.displayName ?? 'Player'}'s Turn`;

  const viewerSeatMeta = activeSnapshot.seats[viewerSeat];

  const lastTrickData: LastTrickData | null = activeSnapshot.lastTrick?.cards?.length
    ? {
        winnerLabel:
          activeSnapshot.lastTrick.winnerSeat === viewerSeat
            ? 'You'
            : activeSnapshot.seats[activeSnapshot.lastTrick.winnerSeat]?.displayName,
        points: activeSnapshot.lastTrick.points,
        entries: activeSnapshot.lastTrick.cards.map((tp) => ({
          seatIndex: tp.seat,
          seatLabel:
            tp.seat === viewerSeat
              ? 'You'
              : (activeSnapshot.seats[tp.seat]?.displayName ?? `Seat ${tp.seat + 1}`),
          card: codeToCard(tp.card),
          isWinner: tp.seat === activeSnapshot.lastTrick?.winnerSeat,
        })),
      }
    : null;

  const activeHouseRules: string[] = [`Target: ${activeSnapshot.targetScore} pts`];
  if (activeSnapshot.jackOfDiamonds) {
    activeHouseRules.push('Jack of Diamonds (-10)');
  }
  activeHouseRules.push(
    activeSnapshot.moonMode === 'subtract_self'
      ? 'Shoot the Moon: -26 Self'
      : 'Shoot the Moon: +26 Others',
  );

  const howToPlay: HowToPlayContent = {
    title: 'Hearts',
    summary: 'Avoid taking Hearts and the Queen of Spades. Lowest score wins.',
    activeHouseRules,
    sections: [
      {
        heading: 'How to Play',
        bullets: [
          'Pass 3 cards before each hand (Left, Right, Across, Hold).',
          'Follow the lead suit if you can. 2♣ leads Trick 1.',
          'Hearts cannot be led until broken.',
        ],
      },
      {
        heading: 'Scoring',
        bullets: [
          'Each Heart = 1 pt · Queen of Spades = 13 pts.',
          'Take all 26 points to Shoot the Moon!',
        ],
      },
    ],
  };

  return (
    <>
      <CardTableShell
        ariaLabel="Hearts table"
        header={
          <div className="hs-ht-topbar">
            <button
              type="button"
              className="hs-ht-btn-secondary"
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
            <h1 className="hs-ht-title">Hearts</h1>
            <span
              className="hs-ht-turn-pill"
              data-mine={
                isMyPlayTurn || (isPassing && !activeSnapshot.hasSubmittedPass) ? 'true' : undefined
              }
            >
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
        howToPlay={howToPlay}
        lastTrick={lastTrickData}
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
          <div className="hs-ht-felt-zone">
            <div className="hs-ht-status-row">
              <span className="hs-ht-status-pill">
                Hand {activeSnapshot.handNumber} · You: {viewerSeatMeta?.handPoints ?? 0} /{' '}
                {viewerSeatMeta?.totalScore ?? 0} pts
              </span>
              {activeSnapshot.heartsBroken ? (
                <span className="hs-ht-broken-pill">Hearts Broken</span>
              ) : null}
            </div>

            <div className="hs-ht-trick-grid" aria-label="Current trick">
              {[
                { seat: northIdx, cls: 'hs-ht-slot-north' },
                { seat: westIdx, cls: 'hs-ht-slot-west' },
                { seat: eastIdx, cls: 'hs-ht-slot-east' },
                { seat: viewerSeat, cls: 'hs-ht-slot-south' },
              ].map(({ seat, cls }) => {
                const code = trickCardForSeat(seat);
                return (
                  <div key={cls} className={`hs-ht-trick-slot ${cls}`}>
                    {code ? (
                      <PlayingCard
                        card={codeToCard(code)}
                        size="sm"
                        faceStyle={cardSettings.cardFaceStyle}
                      />
                    ) : (
                      <span className="hs-ht-trick-placeholder" aria-hidden="true" />
                    )}
                  </div>
                );
              })}
              <div className="hs-ht-slot-center">
                {isPassing
                  ? formatPassDirection(activeSnapshot.passDirection)
                  : `Trick ${Math.max(1, activeSnapshot.trickNumber)}`}
              </div>
            </div>

            {errorMsg ? (
              <p className="hs-ht-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        footer={
          isPassing ? (
            <div className="hs-ht-pass-bar">
              {activeSnapshot.hasSubmittedPass ? (
                <span className="hs-ht-status-pill" role="status">
                  Waiting for other players to pass...
                </span>
              ) : (
                <button
                  type="button"
                  className="hs-ht-btn-primary"
                  disabled={selectedPassCodes.length !== 3}
                  onClick={() =>
                    void dispatchAction({ kind: 'submit_pass', cards: selectedPassCodes })
                  }
                >
                  Pass 3 Cards ({selectedPassCodes.length}/3)
                </button>
              )}
            </div>
          ) : undefined
        }
        hand={
          <PlayerHand
            cards={myHandCards}
            faceStyle={cardSettings.cardFaceStyle}
            tapToConfirmMode={isPassing ? 'off' : cardSettings.tapToConfirm}
            playableIndices={playableIndices}
            selectedIndices={selectedIndices.size > 0 ? selectedIndices : undefined}
            disabled={!isMyPlayTurn && !(isPassing && !activeSnapshot.hasSubmittedPass)}
            onCardActivate={(_card, index) => handleHandCardActivate(index)}
          />
        }
      />

      <HandSummaryModal
        open={activeSnapshot.phase === 'hand_summary'}
        handNumber={activeSnapshot.handNumber}
        targetScore={activeSnapshot.targetScore}
        moonShooterSeat={activeSnapshot.moonShooterSeat}
        moonMode={activeSnapshot.moonMode}
        jackWinnerSeat={activeSnapshot.jackWinnerSeat}
        jackOfDiamonds={activeSnapshot.jackOfDiamonds}
        seats={activeSnapshot.seats}
        viewerSeat={viewerSeat}
        onNextHand={() => void dispatchAction({ kind: 'next_hand' })}
      />

      <MatchEndModal
        open={activeSnapshot.phase === 'finished'}
        winnerSeats={activeSnapshot.winnerSeats}
        seats={activeSnapshot.seats}
        viewerSeat={viewerSeat}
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
