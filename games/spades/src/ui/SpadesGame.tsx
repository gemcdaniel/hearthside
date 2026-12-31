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
  type LastTrickData,
  type SeatDisplayInfo,
  type TableSetupConfig,
} from '@hearthside/card-table';
import type { ShellServices } from '@hearthside/game-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseSpadesLaunchMode } from '../metadata';
import {
  codeToCard,
  createOfflineBanter,
  formatBidLabel,
  sortSpadesHandCodes,
  type SpadesAction,
  type SpadesGameState,
  type SpadesRoundSummary,
  type SpadesSaveState,
  type SpadesSeat,
  type SpadesSeatSnapshot,
} from '../types';
import { createSpadesWasmClient, type SpadesWasmClient } from '../wasm/spadesWasmClient';
import { HandSummaryModal } from './HandSummaryModal';
import { MatchEndModal } from './MatchEndModal';
import './spades.css';

export interface SpadesGameProps {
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

function computeLegalCardsLocal(state: SpadesGameState, seatIndex: number): string[] {
  if (state.phase !== 'playing' || state.activeSeat !== seatIndex) {
    return [];
  }
  const hand = state.hands[seatIndex] ?? [];
  if (hand.length === 0) {
    return [];
  }
  if (state.currentTrick.cards.length === 0) {
    if (!state.spadesBroken) {
      const nonSpades = hand.filter((code) => codeToCard(code).suit !== 'S');
      if (nonSpades.length > 0) {
        return nonSpades;
      }
    }
    return [...hand];
  }
  const leadSuit = state.currentTrick.leadSuit;
  const matching = hand.filter((code) => codeToCard(code).suit === leadSuit);
  return matching.length > 0 ? matching : [...hand];
}

function buildSnapshotFromSoloState(
  state: SpadesGameState,
  viewerSeat: number,
): SpadesSeatSnapshot {
  return {
    phase: state.phase,
    handNumber: state.handNumber,
    dealerSeat: state.dealerSeat,
    viewerSeat,
    activeSeat: state.activeSeat,
    bids: state.bids,
    myHand: state.hands[viewerSeat] ?? [],
    legalCards: computeLegalCardsLocal(state, viewerSeat),
    canBid: state.phase === 'bidding' && state.activeSeat === viewerSeat,
    canBidBlindNil:
      Boolean(state.blindNilEnabled) &&
      state.phase === 'bidding' &&
      state.activeSeat === viewerSeat &&
      (state.teamScores[viewerSeat % 2] ?? 0) <=
        (state.teamScores[1 - (viewerSeat % 2)] ?? 0) - 100,
    canNextHand: state.phase === 'hand_summary',
    currentTrick: state.currentTrick,
    lastTrick: state.lastTrick,
    trickNumber: state.trickNumber,
    spadesBroken: state.spadesBroken,
    tricksWon: state.tricksWon,
    teamScores: state.teamScores,
    teamBags: state.teamBags,
    bagPenaltyEnabled: state.bagPenaltyEnabled ?? true,
    blindNilEnabled: state.blindNilEnabled ?? false,
    blindNilSeats: state.blindNilSeats,
    lastHandBreakdown: state.lastHandBreakdown,
    targetScore: state.targetScore,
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
      bid: state.bids[idx] ?? -1,
      tricksWon: state.tricksWon[idx] ?? 0,
    })),
    winnerTeam: state.winnerTeam,
    turnCount: state.turnCount,
  };
}

const SP_DEFAULT_PRESET = {
  opponentCount: 3,
  difficulty: 'medium' as const,
  opponents: ['random', 'random', 'random'] as const,
  rules: { targetScore: 500 as 250 | 500, bagPenaltyEnabled: true, blindNilEnabled: false },
};

const SP_CHILD_DEFAULTS = {
  difficulty: 'easy' as const,
  rules: { targetScore: 250 as 250 | 500, bagPenaltyEnabled: true, blindNilEnabled: false },
};

export function SpadesGame({ services, initialMode }: SpadesGameProps) {
  const launch = parseSpadesLaunchMode(initialMode);
  const isGuest = Boolean(services.activeProfile.isGuest);
  const cardSettings = getCardGamesSettings(services.settings);
  const cpuBanterEnabled = cardSettings.cpuBanterEnabled;
  const { preset, resetKey, savePreset, updateRules, resetToDefaults } = useTablePreset(
    services,
    'spades',
    SP_DEFAULT_PRESET,
    SP_CHILD_DEFAULTS,
  );
  const targetScore = preset.rules.targetScore;
  const bagPenaltyEnabled = preset.rules.bagPenaltyEnabled;
  const blindNilEnabled = preset.rules.blindNilEnabled;
  const setTargetScore = useCallback(
    (next: 250 | 500) => updateRules({ targetScore: next }),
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
  const prevSnapRef = useRef<SpadesSeatSnapshot | null>(null);
  const lastEnqueuedBanterRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<'setup' | 'solo' | 'online_entry' | 'online_room'>(
    launch.roomCode && !isGuest
      ? 'online_room'
      : launch.mode === 'online' && !isGuest
        ? 'online_entry'
        : 'setup',
  );
  const [pendingBid, setPendingBid] = useState(3);
  const [blindNilRevealedHand, setBlindNilRevealedHand] = useState<number | null>(null);
  const [soloState, setSoloState] = useState<SpadesGameState | null>(null);
  const [soloBanter, setSoloBanter] = useState<BanterMessage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(
    launch.roomCode && !isGuest ? launch.roomCode : null,
  );
  const [busy, setBusy] = useState(false);
  const recordedMatchRef = useRef<number | null>(null);

  const clientRef = useRef<SpadesWasmClient | null>(null);
  const banterSeqRef = useRef(0);
  const soloElapsedStartRef = useRef(Date.now());
  const soloSavedElapsedRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = createSpadesWasmClient();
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
        const parsed = JSON.parse(envelope.payload) as SpadesSaveState | null;
        if (parsed?.state && parsed.state.phase !== 'finished') {
          soloSavedElapsedRef.current = parsed.elapsedMs ?? 0;
          soloElapsedStartRef.current = Date.now();
          setSoloState(parsed.state);
          setTargetScore(parsed.state.targetScore === 250 ? 250 : 500);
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
    async (next: SpadesGameState) => {
      const elapsedMs = soloSavedElapsedRef.current + (Date.now() - soloElapsedStartRef.current);
      if (next.phase === 'finished') {
        if (recordedMatchRef.current !== next.seed) {
          recordedMatchRef.current = next.seed;
          const nilsMade =
            next.nilsMade?.[0] ?? (next.bids[0] === 0 && next.tricksWon[0] === 0 ? 1 : 0);
          recordSoloCardMatch(services, {
            matchId: `solo:spades:${next.seed}`,
            gameId: 'spades',
            won: next.winnerTeam === 0,
            highlights: nilsMade > 0 ? { nilsMade } : undefined,
          });
        }
        await services.storage.deleteSave('solo').catch(() => {});
        return;
      }
      const payload: SpadesSaveState = {
        gameId: 'spades',
        schemaVersion: 1,
        state: next,
        elapsedMs,
      };
      await services.storage
        .saveGame({
          schemaVersion: 1,
          profileId: services.activeProfile.id,
          gameId: 'spades',
          slot: 'solo',
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: `spades:${next.seed}`,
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
  const cardRoom = useCardRoom<SpadesSeatSnapshot, SpadesRoundSummary>({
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
      const seats: SpadesSeat[] = [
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
        rules: { targetScore, bagPenaltyEnabled, blindNilEnabled },
      });
      const client = getClient();
      const res = await client.newGame(seed, seats, targetScore, {
        bagPenaltyEnabled,
        blindNilEnabled,
      });
      soloSavedElapsedRef.current = 0;
      soloElapsedStartRef.current = Date.now();
      setSoloState(res.state);
      setPendingBid(3);
      setViewMode('solo');
      void persistSoloState(res.state);
      const partner = seats[2];
      if (partner?.characterId) {
        banterSeqRef.current += 1;
        setSoloBanter(
          createOfflineBanter(
            partner.index,
            partner.characterId,
            'game_start',
            banterSeqRef.current,
            false,
            'card',
          ),
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start Spades.');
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
          gameId: 'spades',
          seatCount: 4,
          options: {
            targetScore,
            bagPenaltyEnabled,
            blindNilEnabled,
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

  async function dispatchAction(action: SpadesAction) {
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

  const activeSnapshot: SpadesSeatSnapshot | null = useMemo(() => {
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
      <section className="hs-sp-screen" aria-label="Spades setup">
        <div className="hs-sp-topbar">
          <button type="button" className="hs-sp-btn-secondary" onClick={services.onExitToLibrary}>
            Back
          </button>
          <h1 className="hs-sp-title">Spades</h1>
          <span />
        </div>

        <div className="hs-sp-option-bar" role="group" aria-label="Match length">
          <span className="hs-sp-label">Target Score</span>
          <div className="hs-sp-header-meta">
            <button
              type="button"
              className={targetScore === 250 ? 'hs-sp-btn-primary' : 'hs-sp-btn-secondary'}
              aria-pressed={targetScore === 250}
              onClick={() => setTargetScore(250)}
            >
              250 pts
            </button>
            <button
              type="button"
              className={targetScore === 500 ? 'hs-sp-btn-primary' : 'hs-sp-btn-secondary'}
              aria-pressed={targetScore === 500}
              onClick={() => setTargetScore(500)}
            >
              500 pts
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-sp-error" role="alert">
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
            <>
              <label className="hs-ct-rule-toggle">
                <input
                  type="checkbox"
                  checked={bagPenaltyEnabled}
                  onChange={(e) => updateRules({ bagPenaltyEnabled: e.target.checked })}
                />
                <span>Sandbag Penalty (-100 at 10 Bags)</span>
              </label>
              <label className="hs-ct-rule-toggle">
                <input
                  type="checkbox"
                  checked={blindNilEnabled}
                  onChange={(e) => updateRules({ blindNilEnabled: e.target.checked })}
                />
                <span>Blind Nil (±200 when trailing by 100+)</span>
              </label>
            </>
          }
          confirmLabel={busy ? 'Starting...' : 'Deal Cards'}
          onStart={(cfg) => void handleStartSolo(cfg)}
        />

        {!isGuest ? (
          <section className="hs-sp-online-card" aria-label="Online multiplayer">
            <h2 className="hs-sp-title">Play 2v2 Online with Family</h2>
            <div className="hs-sp-join-row">
              <button
                type="button"
                className="hs-sp-btn-primary"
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
      <section className="hs-sp-screen" aria-label="Spades online">
        <div className="hs-sp-topbar">
          <button
            type="button"
            className="hs-sp-btn-secondary"
            onClick={() => setViewMode('setup')}
          >
            Back
          </button>
          <h1 className="hs-sp-title">Spades Online</h1>
          <span />
        </div>

        <div className="hs-sp-online-card">
          <h2 className="hs-sp-title">Host a 2v2 Table (Seats 0&amp;2 vs 1&amp;3)</h2>
          <div className="hs-sp-join-row">
            <label className="hs-ct-rule-toggle">
              <input
                type="checkbox"
                checked={bagPenaltyEnabled}
                onChange={(e) => updateRules({ bagPenaltyEnabled: e.target.checked })}
              />
              <span>Sandbag Penalty (-100 at 10 Bags)</span>
            </label>
            <label className="hs-ct-rule-toggle">
              <input
                type="checkbox"
                checked={blindNilEnabled}
                onChange={(e) => updateRules({ blindNilEnabled: e.target.checked })}
              />
              <span>Blind Nil (±200 when trailing by 100+)</span>
            </label>
          </div>
          <div className="hs-sp-join-row" role="group" aria-label="Target score">
            {[250, 500].map((pts) => (
              <button
                key={pts}
                type="button"
                className={targetScore === pts ? 'hs-sp-btn-primary' : 'hs-sp-btn-secondary'}
                aria-pressed={targetScore === pts}
                onClick={() => setTargetScore(pts as 250 | 500)}
              >
                {pts} pts
              </button>
            ))}
            <button
              type="button"
              className="hs-sp-btn-primary"
              disabled={busy}
              onClick={() => void handleHostOnline()}
            >
              {busy ? 'Creating...' : 'Host Table'}
            </button>
          </div>
        </div>

        <div className="hs-sp-online-card">
          <h2 className="hs-sp-title">Join with Code</h2>
          <div className="hs-sp-join-row">
            <input
              type="text"
              className="hs-sp-code-input"
              aria-label="Room code"
              placeholder="K7M4P2"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
            />
            <button type="button" className="hs-sp-btn-primary" onClick={handleJoinOnline}>
              Join Table
            </button>
          </div>
        </div>

        {errorMsg ? (
          <p className="hs-sp-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </section>
    );
  }

  // Render Online Lobby while room status is lobby or connecting
  if (viewMode === 'online_room' && (!cardRoom.room || cardRoom.room.status === 'lobby')) {
    return (
      <div className="hs-sp-screen">
        <CardTableLobby
          title="Spades"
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
  const isBidding = activeSnapshot.phase === 'bidding';
  const isMyTurn = activeSnapshot.activeSeat === viewerSeat;
  const isPlay = activeSnapshot.phase === 'playing' && isMyTurn;

  const sortedHandCodes = sortSpadesHandCodes(activeSnapshot.myHand);
  const myHandCards = sortedHandCodes.map(codeToCard);
  const legalSet = new Set(activeSnapshot.legalCards);

  const playableIndices = new Set<number>();
  if (isPlay) {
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
      const bidTag =
        s.bid >= 0
          ? ` · ${s.bid === 0 ? `${s.tricksWon}/${activeSnapshot.blindNilSeats?.[s.index] ? 'Blind Nil' : 'Nil'}` : `${s.tricksWon}/${s.bid}`}`
          : '';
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
        statusLabel: `${teamLabel}${dealerTag}${bidTag}`,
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

  const isBlindNilDecision =
    isBidding &&
    Boolean(activeSnapshot.canBidBlindNil) &&
    blindNilRevealedHand !== activeSnapshot.handNumber;
  const effectiveBagPenalty = activeSnapshot.bagPenaltyEnabled ?? bagPenaltyEnabled;
  const effectiveBlindNil = activeSnapshot.blindNilEnabled ?? blindNilEnabled;

  const ourScore = activeSnapshot.teamScores[viewerTeam] ?? 0;
  const theirScore = activeSnapshot.teamScores[1 - viewerTeam] ?? 0;
  const ourBags = activeSnapshot.teamBags[viewerTeam] ?? 0;
  const theirBags = activeSnapshot.teamBags[1 - viewerTeam] ?? 0;

  const headerPillText =
    activeSnapshot.phase === 'finished'
      ? 'Match Over'
      : activeSnapshot.phase === 'hand_summary'
        ? `Hand ${activeSnapshot.handNumber} Done`
        : isBidding
          ? isMyTurn
            ? 'Your Bid'
            : `${activeSeatMeta?.displayName ?? 'Player'} Bidding`
          : isPlay
            ? 'Your Turn'
            : `${activeSeatMeta?.displayName ?? 'Player'}'s Turn`;

  return (
    <>
      <CardTableShell
        ariaLabel="Spades table"
        header={
          <div className="hs-sp-topbar">
            <button
              type="button"
              className="hs-sp-btn-secondary"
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
            <h1 className="hs-sp-title">Spades</h1>
            <span className="hs-sp-turn-pill" data-mine={isMyTurn ? 'true' : undefined}>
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
            title: 'Spades',
            summary: 'Bid your team’s tricks with Spades always trump.',
            activeHouseRules: [
              `Target: ${activeSnapshot.targetScore} pts`,
              effectiveBagPenalty ? 'Sandbag Penalty: -100 at 10 bags' : 'Sandbag Penalty: Off',
              ...(effectiveBlindNil ? ['Blind Nil: ±200'] : []),
            ],
            sections: [
              {
                heading: 'How to Play',
                bullets: [
                  'Each player bids 0 (Nil) to 13 tricks. Partner bids combine.',
                  'Follow the lead suit if able. Spades cannot be led until broken.',
                  'Highest Spade wins; otherwise highest card of the lead suit.',
                ],
              },
              {
                heading: 'Scoring',
                bullets: [
                  'Make your bid: bid × 10 pts + 1 pt per overtrick (bag).',
                  'Miss your bid: −bid × 10 pts. Nil bonus/penalty: ±100 pts.',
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
          <div className="hs-sp-felt-zone">
            <div className="hs-sp-status-row">
              <span className="hs-sp-status-pill">
                Us {ourScore} ({ourBags}b) · Them {theirScore} ({theirBags}b)
              </span>
              {activeSnapshot.spadesBroken ? (
                <span className="hs-sp-status-pill">Spades Broken</span>
              ) : null}
            </div>

            {isBidding ? (
              activeSnapshot.canBid ? (
                isBlindNilDecision ? (
                  <div className="hs-sp-bid-panel" role="region" aria-label="Blind Nil decision">
                    <span className="hs-sp-status-pill">
                      Trailing by 100+ pts — cards hidden for Blind Nil!
                    </span>
                    <div className="hs-sp-bid-stepper">
                      <button
                        type="button"
                        className="hs-sp-btn-primary"
                        onClick={() => void dispatchAction({ kind: 'bid_blind_nil' })}
                      >
                        Bid Blind Nil (±200)
                      </button>
                      <button
                        type="button"
                        className="hs-sp-btn-secondary"
                        onClick={() => setBlindNilRevealedHand(activeSnapshot.handNumber)}
                      >
                        Look at Cards (Regular Bid)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="hs-sp-bid-panel" role="region" aria-label="Choose your bid">
                    <div className="hs-sp-bid-stepper">
                      <button
                        type="button"
                        className="hs-sp-btn-secondary"
                        aria-label="Decrease bid"
                        disabled={pendingBid <= 0}
                        onClick={() => setPendingBid((b) => Math.max(0, b - 1))}
                      >
                        −
                      </button>
                      <span className="hs-sp-bid-value" aria-live="polite">
                        {pendingBid === 0 ? 'Nil' : `Bid ${pendingBid}`}
                      </span>
                      <button
                        type="button"
                        className="hs-sp-btn-secondary"
                        aria-label="Increase bid"
                        disabled={pendingBid >= 13}
                        onClick={() => setPendingBid((b) => Math.min(13, b + 1))}
                      >
                        +
                      </button>
                    </div>
                    <div className="hs-sp-bid-stepper">
                      <button
                        type="button"
                        className={pendingBid === 0 ? 'hs-sp-btn-primary' : 'hs-sp-btn-secondary'}
                        aria-pressed={pendingBid === 0}
                        onClick={() => setPendingBid(0)}
                      >
                        Nil
                      </button>
                      <button
                        type="button"
                        className="hs-sp-btn-primary"
                        onClick={() => void dispatchAction({ kind: 'bid', bid: pendingBid })}
                      >
                        Place Bid ({formatBidLabel(pendingBid)})
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <span className="hs-sp-status-pill" role="status">
                  Waiting for {activeSeatMeta?.displayName ?? 'player'} to bid...
                </span>
              )
            ) : (
              <div className="hs-sp-trick-grid" aria-label="Current trick">
                {[
                  { seat: northIdx, cls: 'hs-sp-slot-north' },
                  { seat: westIdx, cls: 'hs-sp-slot-west' },
                  { seat: eastIdx, cls: 'hs-sp-slot-east' },
                  { seat: viewerSeat, cls: 'hs-sp-slot-south' },
                ].map(({ seat, cls }) => {
                  const code = trickCardForSeat(seat);
                  return (
                    <div key={cls} className={`hs-sp-trick-slot ${cls}`}>
                      {code ? (
                        <PlayingCard
                          card={codeToCard(code)}
                          size="sm"
                          faceStyle={cardSettings.cardFaceStyle}
                        />
                      ) : (
                        <span className="hs-sp-trick-placeholder" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
                <div className="hs-sp-slot-center">
                  Trick {Math.max(1, activeSnapshot.trickNumber)}
                </div>
              </div>
            )}

            {errorMsg ? (
              <p className="hs-sp-error" role="alert">
                {errorMsg}
              </p>
            ) : null}
          </div>
        }
        hand={
          isBlindNilDecision ? (
            <div className="hs-sp-bid-stepper" aria-label="Hidden hand for Blind Nil">
              {sortedHandCodes.map((code) => (
                <CardBack key={code} size="sm" pattern={cardSettings.cardBack} />
              ))}
            </div>
          ) : (
            <PlayerHand
              cards={myHandCards}
              faceStyle={cardSettings.cardFaceStyle}
              tapToConfirmMode={isBidding ? 'off' : cardSettings.tapToConfirm}
              playableIndices={isBidding ? undefined : playableIndices}
              disabled={!isPlay && !isBidding}
              onCardActivate={(_card, index) => {
                const code = sortedHandCodes[index];
                if (code && isPlay && legalSet.has(code)) {
                  void dispatchAction({ kind: 'play_card', card: code });
                }
              }}
            />
          )
        }
      />

      <HandSummaryModal
        open={activeSnapshot.phase === 'hand_summary'}
        handNumber={activeSnapshot.handNumber}
        targetScore={activeSnapshot.targetScore}
        viewerTeam={viewerTeam}
        teamScores={activeSnapshot.teamScores}
        teamBags={activeSnapshot.teamBags}
        breakdown={activeSnapshot.lastHandBreakdown}
        onNextHand={() => void dispatchAction({ kind: 'next_hand' })}
      />

      <MatchEndModal
        open={activeSnapshot.phase === 'finished'}
        winnerTeam={activeSnapshot.winnerTeam}
        teamScores={activeSnapshot.teamScores}
        teamBags={activeSnapshot.teamBags}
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
