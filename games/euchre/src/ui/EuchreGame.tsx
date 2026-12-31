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
  type Suit,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseEuchreLaunchMode } from '../metadata';
import {
  codeToCard,
  createOfflineBanter,
  effectiveSuit,
  formatSuitLabel,
  sortEuchreHandCodes,
  type EuchreAction,
  type EuchreGameState,
  type EuchreRoundSummary,
  type EuchreSaveState,
  type EuchreSeat,
  type EuchreSeatSnapshot,
} from '../types';
import { createEuchreWasmClient, type EuchreWasmClient } from '../wasm/euchreWasmClient';
import './euchre.css';
import { HandSummaryModal } from './HandSummaryModal';
import { MatchEndModal } from './MatchEndModal';

export interface EuchreGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
}

const ALL_SUITS: readonly Suit[] = ['C', 'D', 'S', 'H'];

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

function computeLegalCardsLocal(state: EuchreGameState, seatIndex: number): string[] {
  if (state.activeSeat !== seatIndex) {
    return [];
  }
  const hand = state.hands[seatIndex] ?? [];
  if (state.phase === 'dealer_discard') {
    return [...hand];
  }
  if (state.phase !== 'playing' || hand.length === 0) {
    return [];
  }
  if (state.currentTrick.cards.length === 0) {
    return [...hand];
  }
  const leadSuit = state.currentTrick.leadSuit;
  const matching = hand.filter(
    (code) => effectiveSuit(codeToCard(code), state.trumpSuit) === leadSuit,
  );
  return matching.length > 0 ? matching : [...hand];
}

function buildSnapshotFromSoloState(
  state: EuchreGameState,
  viewerSeat: number,
): EuchreSeatSnapshot {
  const turnedSuit = codeToCard(state.turnedCard).suit;
  const legalCallSuits =
    state.phase === 'bid_round_2' && state.activeSeat === viewerSeat
      ? ALL_SUITS.filter((s) => s !== turnedSuit)
      : [];
  const canPass =
    state.activeSeat === viewerSeat &&
    (state.phase === 'bid_round_1' ||
      (state.phase === 'bid_round_2' &&
        !(state.stickTheDealer && viewerSeat === state.dealerSeat && state.bidPasses === 3)));

  return {
    phase: state.phase,
    handNumber: state.handNumber,
    dealerSeat: state.dealerSeat,
    viewerSeat,
    activeSeat: state.activeSeat,
    turnedCard: state.turnedCard,
    trumpSuit: state.trumpSuit,
    makerSeat: state.makerSeat,
    makerTeam: state.makerTeam,
    goingAlone: state.goingAlone,
    sittingOutSeat: state.sittingOutSeat,
    myHand: state.hands[viewerSeat] ?? [],
    legalCards: computeLegalCardsLocal(state, viewerSeat),
    legalCallSuits,
    canPass,
    canOrderUp: state.phase === 'bid_round_1' && state.activeSeat === viewerSeat,
    canNextHand: state.phase === 'hand_summary',
    currentTrick: state.currentTrick,
    lastTrick: state.lastTrick,
    trickNumber: state.trickNumber,
    tricksWon: state.tricksWon,
    teamScores: state.teamScores,
    lastHandResult: state.lastHandResult,
    targetScore: state.targetScore,
    stickTheDealer: state.stickTheDealer,
    seats: state.seats.map((s, idx) => ({
      index: s.index,
      team: idx % 2,
      kind: s.kind,
      userId: s.userId,
      characterId: s.characterId,
      displayName: s.displayName,
      difficulty: s.difficulty,
      connected: s.connected,
      expression: s.expression,
      handCount: state.hands[idx]?.length ?? 0,
      sittingOut: idx === state.sittingOutSeat,
    })),
    canCallFarmersHand:
      Boolean(state.farmersHand) &&
      !state.farmersHandUsed &&
      state.phase === 'bid_round_1' &&
      state.activeSeat === viewerSeat &&
      (state.hands[viewerSeat] ?? []).filter((code) => {
        const r = codeToCard(code).rank;
        return r === 9 || r === 10;
      }).length >= 3 &&
      (state.hands[viewerSeat] ?? []).every((code) => codeToCard(code).rank < 11),
    farmersHand: Boolean(state.farmersHand),
    winnerTeam: state.winnerTeam,
    turnCount: state.turnCount,
  };
}

const EU_DEFAULT_PRESET = {
  opponentCount: 3,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: { targetScore: 10 as 5 | 10, stickTheDealer: true, farmersHand: false },
};

const EU_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { targetScore: 5 as 5 | 10, stickTheDealer: true, farmersHand: false },
};

export function EuchreGame({ services, initialMode }: EuchreGameProps) {
  const launch = parseEuchreLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'euchre',
    EU_DEFAULT_PRESET,
    EU_CHILD_DEFAULTS,
  );
  const targetScore = preset.rules.targetScore;
  const stickTheDealer = preset.rules.stickTheDealer;
  const farmersHand = preset.rules.farmersHand;
  const setTargetScore = useCallback(
    (next: 5 | 10) => updateRules({ targetScore: next }),
    [updateRules],
  );
  const setStickTheDealer = useCallback(
    (next: boolean) => updateRules({ stickTheDealer: next }),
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
  const prevSnapRef = useRef<EuchreSeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [goAloneChecked, setGoAloneChecked] = useState(false);
  const [soloState, setSoloState] = useState<EuchreGameState | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<EuchreWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createEuchreWasmClient();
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
        const parsed = JSON.parse(envelope.payload) as EuchreSaveState | null;
        if (parsed?.state && parsed.state.phase !== 'finished') {
          soloSavedElapsedRef.current = parsed.elapsedMs ?? 0;
          soloElapsedStartRef.current = Date.now();
          setSoloState(parsed.state);
          setTargetScore(parsed.state.targetScore === 5 ? 5 : 10);
          setStickTheDealer(parsed.state.stickTheDealer);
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
    async (next: EuchreGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.phase === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const euchres =
            next.euchres?.[0] ??
            (next.lastHandResult?.euchred && next.lastHandResult.scoringTeam === 0 ? 1 : 0);
          const loneMarches =
            next.loneMarches?.[0] ??
            (next.lastHandResult?.march &&
            next.lastHandResult.goingAlone &&
            next.lastHandResult.scoringTeam === 0
              ? 1
              : 0);
          const highlights: Record<string, number> = {};
          if (euchres > 0) {
            highlights['euchres'] = euchres;
          }
          if (loneMarches > 0) {
            highlights['loneMarches'] = loneMarches;
          }
          recordSoloCardMatch(services, {
            matchId: `solo:euchre:${next.seed}`,
            gameId: 'euchre',
            won: next.winnerTeam === 0,
            highlights: Object.keys(highlights).length > 0 ? highlights : undefined,
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: EuchreSaveState = {
        gameId: 'euchre',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'euchre',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `euchre:${next.seed}`,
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
  const cardRoom = useCardRoom<EuchreSeatSnapshot, EuchreRoundSummary>({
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
    try {
      const cpuPicks = pickCpuRoster(config);
      const seats: EuchreSeat[] = [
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
        rules: { targetScore, stickTheDealer, farmersHand },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, targetScore, stickTheDealer, farmersHand);
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setGoAloneChecked(false);
      setViewMode('solo');
      void persistSoloState(res.state);
      const firstCpu = seats[2]; // partner greets player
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Euchre.');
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
          gameId: 'euchre',
          seatCount: 4,
          options: {
            targetScore,
            stickTheDealer,
            farmersHand,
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

  async function dispatchAction(action: EuchreAction) {
    setErrorMsg(null);
    if (
      action.kind === 'order_up' ||
      action.kind === 'call_trump' ||
      action.kind === 'pass' ||
      action.kind === 'call_farmers_hand' ||
      action.kind === 'next_hand'
    ) {
      setGoAloneChecked(false);
    }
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

  const activeSnapshot: EuchreSeatSnapshot | null = useMemo(() => {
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
    if (prev.phase === 'bid_round_1' && next.phase === 'dealer_discard') {
      void choreography.animateDrawCard(
        'center',
        anchorFor(next.dealerSeat),
        next.dealerSeat === next.viewerSeat,
      );
    } else if (prev.phase === 'dealer_discard' && next.phase === 'playing') {
      void choreography.animatePlayCard(
        anchorFor(prev.dealerSeat),
        'stock',
        codeToCard(prev.turnedCard),
        false,
      );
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
    } else if (next.lastTrick && next.trickNumber > prev.trickNumber) {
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
      <section className="hs-eu-screen" aria-label="Euchre setup">
        <div className="hs-eu-topbar">
          <button type="button" className="hs-eu-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-eu-title">Euchre</h1>
          <span />
        </div>

        {errorMsg ? (
          <p className="hs-eu-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <TableSetup
          title="Solo 2v2 vs. CPU"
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
                    void services.storage.deleteSave('solo').catch(() => {});
                  },
                }
              : null
          }
          rulesSlot={
            <div className="hs-ct-rules-row">
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Target Score</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Match length">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={targetScore === 5}
                    onClick={() => setTargetScore(5)}
                  >
                    5 pts
                  </button>
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={targetScore === 10}
                    onClick={() => setTargetScore(10)}
                  >
                    10 pts
                  </button>
                </div>
              </div>
              <div className="hs-ct-setup-group">
                <span className="hs-ct-setup-label">Stick the Dealer</span>
                <div className="hs-ct-setup-pills" role="group" aria-label="Stick the Dealer">
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={stickTheDealer}
                    onClick={() => setStickTheDealer(true)}
                  >
                    On
                  </button>
                  <button
                    type="button"
                    className="hs-ct-pill-btn"
                    aria-pressed={!stickTheDealer}
                    onClick={() => setStickTheDealer(false)}
                  >
                    Off
                  </button>
                </div>
              </div>
              <label className="hs-ct-rule-toggle">
                <input
                  type="checkbox"
                  checked={farmersHand}
                  onChange={(e) => updateRules({ farmersHand: e.target.checked })}
                />
                <span>Farmer&apos;s Hand Redeal</span>
              </label>
            </div>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-eu-online-card" aria-label="Online multiplayer">
            <h2 className="hs-eu-title">Play 2v2 Online with Family</h2>
            <div className="hs-eu-join-row">
              <button
                type="button"
                className="hs-eu-btn-primary"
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
      <section className="hs-eu-screen" aria-label="Euchre online">
        <div className="hs-eu-topbar">
          <button
            type="button"
            className="hs-eu-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-eu-title">Euchre Online</h1>
          <span />
        </div>

        <div className="hs-eu-online-card">
          <h2 className="hs-eu-title">Host a 2v2 Table (Seats 0&amp;2 vs 1&amp;3)</h2>
          <div className="hs-eu-join-row">
            <div className="hs-ct-setup-pills" role="group" aria-label="Stick the Dealer">
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={stickTheDealer}
                onClick={() => setStickTheDealer(true)}
              >
                Stick Dealer: On
              </button>
              <button
                type="button"
                className="hs-ct-pill-btn"
                aria-pressed={!stickTheDealer}
                onClick={() => setStickTheDealer(false)}
              >
                Stick Dealer: Off
              </button>
            </div>
            <label className="hs-ct-rule-toggle">
              <input
                type="checkbox"
                checked={farmersHand}
                onChange={(e) => updateRules({ farmersHand: e.target.checked })}
              />
              <span>Farmer&apos;s Hand Redeal</span>
            </label>
          </div>
          <div className="hs-eu-join-row" role="group" aria-label="Target score">
            {[5, 10].map((pts) => (
              <button
                key={pts}
                type="button"
                className={targetScore === pts ? 'hs-eu-btn-primary' : 'hs-eu-btn-secondary'}
                aria-pressed={targetScore === pts}
                onClick={() => setTargetScore(pts as 5 | 10)}
              >
                {pts} pts
              </button>
            ))}
            <button
              type="button"
              className="hs-eu-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-eu-online-card">
          <h2 className="hs-eu-title">Join with Code</h2>
          <div className="hs-eu-join-row">
            <input
              type="text"
              className="hs-eu-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-eu-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-eu-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-eu-screen">
        <CardTableLobby
          title="Euchre"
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
  const viewerTeam = viewerSeat % 2;
  const isMyTurn = activeSnapshot.activeSeat === viewerSeat;
  const isDiscard = activeSnapshot.phase === 'dealer_discard' && isMyTurn;
  const isBid1 = activeSnapshot.phase === 'bid_round_1' && isMyTurn;
  const isBid2 = activeSnapshot.phase === 'bid_round_2' && isMyTurn;
  const isPlay = activeSnapshot.phase === 'playing' && isMyTurn;

  const sortedHandCodes = sortEuchreHandCodes(activeSnapshot.myHand, activeSnapshot.trumpSuit);
  const myHandCards = sortedHandCodes.map(codeToCard);
  const legalSet = new Set(activeSnapshot.legalCards);

  const playableIndices = new Set<number>();
  if (isDiscard) {
    sortedHandCodes.forEach((_, idx) => playableIndices.add(idx));
  } else if (isPlay) {
    sortedHandCodes.forEach((code, idx) => {
      if (legalSet.has(code)) {
        playableIndices.add(idx);
      }
    });
  }

  const seatCount = activeSnapshot.seats.length;
  const westIdx = (viewerSeat + 1) % seatCount;
  const northIdx = (viewerSeat + 2) % seatCount;
  const eastIdx = (viewerSeat + 3) % seatCount;

  const viewerIsHost = isOnline ? Boolean(cardRoom.room?.seats[viewerSeat]?.isHost) : true;
  const opponentSeats: SeatDisplayInfo[] = [westIdx, northIdx, eastIdx]
    .map((idx) => activeSnapshot.seats[idx])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => {
      const teamLabel = s.team === viewerTeam ? 'Us' : 'Them';
      const dealerTag = s.index === activeSnapshot.dealerSeat ? ' · D' : '';
      const statusLabel = s.sittingOut ? 'Sitting Out' : `${teamLabel}${dealerTag}`;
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
        statusLabel,
        isActiveTurn: activeSnapshot.activeSeat === s.index,
        expression:
          activeBanter && activeBanter.seatIndex === s.index
            ? activeBanter.expression
            : activeSnapshot.phase === 'finished'
              ? s.team === activeSnapshot.winnerTeam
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

  const ourScore = activeSnapshot.teamScores[viewerTeam] ?? 0;
  const theirScore = activeSnapshot.teamScores[1 - viewerTeam] ?? 0;
  const ourTricks = activeSnapshot.tricksWon[viewerTeam] ?? 0;
  const theirTricks = activeSnapshot.tricksWon[1 - viewerTeam] ?? 0;
  const isBidding =
    activeSnapshot.phase === 'bid_round_1' || activeSnapshot.phase === 'bid_round_2';

  const headerPillText =
    activeSnapshot.phase === 'finished'
      ? 'Match Over'
      : activeSnapshot.phase === 'hand_summary'
        ? `Hand ${activeSnapshot.handNumber} Done`
        : isDiscard
          ? 'Discard 1 Card'
          : isBid1
            ? 'Bid Round 1'
            : isBid2
              ? 'Call Trump'
              : isPlay
                ? 'Your Turn'
                : `${activeSeatMeta?.displayName ?? 'Player'}'s Turn`;

  return (
    <>
      <CardTableShell
        ariaLabel="Euchre table"
        header={
          <div className="hs-eu-topbar">
            <button
              type="button"
              className="hs-eu-btn-secondary"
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
            <h1 className="hs-eu-title">Euchre</h1>
            <span className="hs-eu-turn-pill" data-mine={isMyTurn ? 'true' : undefined}>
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
            title: 'Euchre',
            summary: 'Classic 2v2 partnership trick-taking with a 24-card deck (9–A).',
            activeHouseRules: [
              `Target: ${activeSnapshot.targetScore} pts`,
              activeSnapshot.stickTheDealer ? 'Stick the Dealer: On' : 'Stick the Dealer: Off',
              ...(activeSnapshot.farmersHand ? ["Farmer's Hand Redeal: On"] : []),
            ],
            sections: [
              {
                heading: 'How to Play',
                bullets: [
                  'Order up the turned card or call another suit in Round 2.',
                  'Right Bower (Jack of trump) is highest; Left Bower (same-color Jack) is 2nd.',
                  'Follow the effective lead suit (Left Bower counts as trump).',
                ],
              },
              {
                heading: 'Scoring',
                bullets: [
                  '3–4 tricks = 1 pt · March (5 tricks) = 2 pts · Alone March = 4 pts.',
                  'Euchred (makers take < 3 tricks) = 2 pts to defenders.',
                ],
              },
            ],
          } satisfies HowToPlayContent
        }
        lastTrick={
          activeSnapshot.lastTrick?.cards?.length
            ? ({
                winnerLabel:
                  activeSnapshot.lastTrick.winnerSeat === viewerSeat
                    ? 'You'
                    : activeSnapshot.seats[activeSnapshot.lastTrick.winnerSeat]?.displayName,
                entries: activeSnapshot.lastTrick.cards.map((tp) => ({
                  seatIndex: tp.seat,
                  seatLabel:
                    tp.seat === viewerSeat
                      ? 'You'
                      : (activeSnapshot.seats[tp.seat]?.displayName ?? `Seat ${tp.seat + 1}`),
                  card: codeToCard(tp.card),
                  isWinner: tp.seat === activeSnapshot.lastTrick?.winnerSeat,
                })),
              } satisfies LastTrickData)
            : null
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
          <div className="hs-eu-felt-zone">
            <div className="hs-eu-status-row">
              <span className="hs-eu-status-pill">
                Us {ourScore} ({ourTricks}) · Them {theirScore} ({theirTricks})
              </span>
              {activeSnapshot.trumpSuit ? (
                <span className="hs-eu-status-pill">
                  Trump: {formatSuitLabel(activeSnapshot.trumpSuit)}
                  {activeSnapshot.goingAlone ? ' · Alone' : ''}
                </span>
              ) : null}
            </div>

            {isBidding ? (
              <div className="hs-eu-turned-wrap">
                <PlayingCard
                  card={codeToCard(activeSnapshot.turnedCard)}
                  size="md"
                  faceStyle={cardSettings.cardFaceStyle}
                  ariaLabel="Turned-up kitty card"
                />
                <span className="hs-eu-status-pill">
                  {activeSnapshot.phase === 'bid_round_1' ? 'Order Up Card' : 'Turned Down'}
                </span>
              </div>
            ) : (
              <div className="hs-eu-trick-grid" aria-label="Current trick">
                {[
                  { seat: northIdx, cls: 'hs-eu-slot-north' },
                  { seat: westIdx, cls: 'hs-eu-slot-west' },
                  { seat: eastIdx, cls: 'hs-eu-slot-east' },
                  { seat: viewerSeat, cls: 'hs-eu-slot-south' },
                ].map(({ seat, cls }) => {
                  const code = trickCardForSeat(seat);
                  const sittingOut = seat === activeSnapshot.sittingOutSeat;
                  return (
                    <div key={cls} className={`hs-eu-trick-slot ${cls}`}>
                      {code ? (
                        <PlayingCard
                          card={codeToCard(code)}
                          size="sm"
                          faceStyle={cardSettings.cardFaceStyle}
                        />
                      ) : sittingOut ? (
                        <span className="hs-eu-trick-sitout">Out</span>
                      ) : (
                        <span className="hs-eu-trick-placeholder" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
                <div className="hs-eu-slot-center">
                  {activeSnapshot.phase === 'dealer_discard'
                    ? 'Discard'
                    : `Trick ${Math.max(1, activeSnapshot.trickNumber)}`}
                </div>
              </div>
            )}

            {errorMsg ? (
              <p className="hs-eu-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        footer={
          isBid1 ? (
            <div className="hs-eu-bid-bar" role="region" aria-label="Round 1 bidding">
              <button
                type="button"
                className="hs-eu-btn-primary"
                onClick={() => void dispatchAction({ kind: 'order_up', alone: goAloneChecked })}
              >
                {viewerSeat === activeSnapshot.dealerSeat ? 'Pick It Up' : 'Order Up'}
              </button>
              <button
                type="button"
                className={goAloneChecked ? 'hs-eu-btn-primary' : 'hs-eu-btn-secondary'}
                aria-pressed={goAloneChecked}
                onClick={() => setGoAloneChecked((v) => !v)}
              >
                Go Alone
              </button>
              <button
                type="button"
                className="hs-eu-btn-secondary"
                onClick={() => void dispatchAction({ kind: 'pass' })}
              >
                Pass
              </button>
              {activeSnapshot.canCallFarmersHand ? (
                <button
                  type="button"
                  className="hs-eu-btn-secondary"
                  onClick={() => void dispatchAction({ kind: 'call_farmers_hand' })}
                >
                  Call Farmer&apos;s Hand
                </button>
              ) : null}
            </div>
          ) : isDiscard ? (
            <span className="hs-eu-status-pill" role="status">
              Pick 1 card to discard
            </span>
          ) : isBid2 ? (
            <div className="hs-eu-bid-bar" role="region" aria-label="Round 2 call trump">
              {activeSnapshot.legalCallSuits.map((suit) => (
                <button
                  key={suit}
                  type="button"
                  className="hs-eu-btn-primary"
                  onClick={() =>
                    void dispatchAction({ kind: 'call_trump', suit, alone: goAloneChecked })
                  }
                >
                  {formatSuitLabel(suit)}
                </button>
              ))}
              <button
                type="button"
                className={goAloneChecked ? 'hs-eu-btn-primary' : 'hs-eu-btn-secondary'}
                aria-pressed={goAloneChecked}
                onClick={() => setGoAloneChecked((v) => !v)}
              >
                Go Alone
              </button>
              <button
                type="button"
                className="hs-eu-btn-secondary"
                disabled={!activeSnapshot.canPass}
                onClick={() => void dispatchAction({ kind: 'pass' })}
              >
                {activeSnapshot.canPass ? 'Pass' : 'Stick the Dealer'}
              </button>
            </div>
          ) : undefined
        }
        hand={
          <PlayerHand
            cards={myHandCards}
            faceStyle={cardSettings.cardFaceStyle}
            tapToConfirmMode={cardSettings.tapToConfirm}
            playableIndices={playableIndices}
            disabled={!isDiscard && !isPlay}
            onCardActivate={(_card, index) => {
              const code = sortedHandCodes[index];
              if (!code) {
                return;
              }
              if (isDiscard) {
                void dispatchAction({ kind: 'discard', card: code });
              } else if (isPlay && legalSet.has(code)) {
                void dispatchAction({ kind: 'play_card', card: code });
              }
            }}
          />
        }
      />

      <HandSummaryModal
        open={activeSnapshot.phase === 'hand_summary'}
        handNumber={activeSnapshot.handNumber}
        targetScore={activeSnapshot.targetScore}
        viewerTeam={viewerTeam}
        teamScores={activeSnapshot.teamScores}
        lastHandResult={activeSnapshot.lastHandResult}
        onNextHand={() => void dispatchAction({ kind: 'next_hand' })}
      />

      <MatchEndModal
        open={activeSnapshot.phase === 'finished'}
        winnerTeam={activeSnapshot.winnerTeam}
        teamScores={activeSnapshot.teamScores}
        seats={activeSnapshot.seats}
        viewerTeam={viewerTeam}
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
