import {
  CARD_GAMES_SETTINGS_KEY,
  CardBack,
  getCardGamesSettings,
  formatSanctuaryDate,
  HowToPlayDrawer,
  parseCardCode,
  PlayingCard,
  recordSoloSolitaireRun,
  useTableAudio,
  type Card,
  type HowToPlayContent,
  type Suit,
} from '@hearthside/card-table';
import { updateGameSettings, type ShellServices } from '@hearthside/game-core';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  createEmptySolitaireStats,
  normalizeSolitaireStats,
  parseSolitaireLaunchMode,
  SOLITAIRE_SCHEMA_VERSION,
  SOLITAIRE_STATS_SCHEMA_VERSION,
} from '../metadata';
import {
  FOUNDATION_SUITS,
  type SolitaireAction,
  type SolitaireGameState,
  type SolitaireHint,
  type SolitaireOptions,
  type SolitaireSaveState,
  type SolitaireStats,
  type SolitaireTableauCard,
} from '../types';
import { createSolitaireWasmClient, type SolitaireWasmClient } from '../wasm/solitaireWasmClient';
import { SolitaireSetup } from './SolitaireSetup';
import './solitaire.css';

export interface SolitaireGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => SolitaireWasmClient;
}

const SUIT_GLYPHS: Readonly<Record<Suit, string>> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
};

const SUIT_LABELS: Readonly<Record<Suit, string>> = {
  S: 'Spades',
  H: 'Hearts',
  C: 'Clubs',
  D: 'Diamonds',
};

const DEFAULT_OPTIONS: SolitaireOptions = {
  drawCount: 1,
  scoringMode: 'standard',
  winnable: true,
};

function todayUTC(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function isConsecutiveDay(prev: string, curr: string): boolean {
  if (!prev) return false;
  const p = Date.parse(`${prev}T00:00:00Z`);
  const c = Date.parse(`${curr}T00:00:00Z`);
  if (!Number.isFinite(p) || !Number.isFinite(c)) return false;
  return c - p === 86_400_000;
}

function klondikeRank(card: Card): number {
  return card.rank === 14 ? 1 : card.rank;
}

function isRed(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

function formatTimer(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatScore(score: number, mode: SolitaireOptions['scoringMode']): string {
  if (mode === 'vegas') {
    return score < 0 ? `-$${Math.abs(score)}` : `$${score}`;
  }
  return String(score);
}

/**
 * Dynamically computes Y-offsets for each card in a tableau column so even an
 * 18-card stack fits cleanly inside `availHeight` without clipping or scrolling.
 */
export function computeColumnOffsets(
  cards: readonly SolitaireTableauCard[],
  availHeight: number,
  cardHeight: number,
): number[] {
  const n = cards.length;
  if (n === 0) return [];
  if (n === 1) return [0];

  const faceDownCount = cards.slice(0, -1).filter((c) => !c.faceUp).length;
  const faceUpCount = n - 1 - faceDownCount;
  const baseDown = Math.max(8, Math.round(cardHeight * 0.13));
  const baseUp = Math.max(22, Math.round(cardHeight * 0.34));
  const maxSpan = Math.max(24, availHeight - cardHeight - 16);
  const desiredSpan = faceDownCount * baseDown + faceUpCount * baseUp;
  const scale = desiredSpan > maxSpan ? maxSpan / desiredSpan : 1;

  const stepDown = Math.max(5, baseDown * scale);
  const stepUp = Math.max(12, baseUp * scale);

  const offsets: number[] = [0];
  let y = 0;
  for (let i = 0; i < n - 1; i++) {
    y += cards[i]?.faceUp ? stepUp : stepDown;
    offsets.push(y);
  }
  return offsets;
}

interface DragSource {
  readonly fromZone: 'waste' | 'tableau' | 'foundation';
  readonly fromIndex: number;
  readonly cardIndex: number;
  readonly cards: readonly Card[];
  readonly startX: number;
  readonly startY: number;
  readonly x: number;
  readonly y: number;
  readonly active: boolean;
}

function canDropOnTableau(st: SolitaireGameState, colIdx: number, lead: Card): boolean {
  const col = st.tableau[colIdx] ?? [];
  if (col.length === 0) {
    return klondikeRank(lead) === 13;
  }
  const top = col[col.length - 1];
  if (!top || !top.faceUp) return false;
  const topCard = parseCardCode(top.card);
  if (!topCard) return false;
  return (
    isRed(lead.suit) !== isRed(topCard.suit) && klondikeRank(lead) === klondikeRank(topCard) - 1
  );
}

function canDropOnFoundation(st: SolitaireGameState, fIdx: number, card: Card): boolean {
  if (FOUNDATION_SUITS[fIdx] !== card.suit) return false;
  const pile = st.foundations[fIdx] ?? [];
  if (pile.length === 0) {
    return klondikeRank(card) === 1;
  }
  const topCode = pile[pile.length - 1];
  const topCard = topCode ? parseCardCode(topCode) : null;
  if (!topCard) return false;
  return klondikeRank(card) === klondikeRank(topCard) + 1;
}

export function SolitaireGame({ services, initialMode, wasmClientFactory }: SolitaireGameProps) {
  const todayDate = useMemo(() => todayUTC(), []);
  const launch = useMemo(() => parseSolitaireLaunchMode(initialMode), [initialMode]);
  const cardSettings = useMemo(() => getCardGamesSettings(services.settings), [services.settings]);
  const audio = useTableAudio({
    sfxEnabled: services.settings.sfxEnabled,
    sfxVolume: services.settings.sfxVolume,
    musicEnabled: services.settings.musicEnabled,
    musicVolume: services.settings.musicVolume,
    holidayMusicMode: cardSettings.holidayMusicMode,
    holidayThemeMode: cardSettings.holidayThemeMode,
    ambientTrack: cardSettings.ambientTrack,
  });

  const [mode, setMode] = useState<'setup' | 'playing'>('setup');
  const [options, setOptions] = useState<SolitaireOptions>(DEFAULT_OPTIONS);
  const [gameState, setGameState] = useState<SolitaireGameState | null>(null);
  const [activeSlot, setActiveSlot] = useState<string>('solo');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [hint, setHint] = useState<SolitaireHint | null>(null);
  const [stats, setStats] = useState<SolitaireStats>(createEmptySolitaireStats);
  const [dailyInProgress, setDailyInProgress] = useState(false);
  const [soloInProgress, setSoloInProgress] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(!services.settings.sfxEnabled);
  const [fourColorDeck, setFourColorDeck] = useState<boolean>(cardSettings.fourColorDeck);

  useEffect(() => {
    setFourColorDeck(cardSettings.fourColorDeck);
  }, [cardSettings.fourColorDeck]);

  const toggleFourColor = useCallback(() => {
    setFourColorDeck((curr) => {
      const next = !curr;
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.fourColorDeck = next ? 'true' : 'false';
      }
      services.onUpdateSettings?.(
        updateGameSettings(services.settings, CARD_GAMES_SETTINGS_KEY, { fourColorDeck: next }),
      );
      return next;
    });
  }, [services]);
  const [autoRunning, setAutoRunning] = useState(false);
  const [personalBestBeat, setPersonalBestBeat] = useState(false);
  const [drag, setDrag] = useState<DragSource | null>(null);
  const [tableauHeight, setTableauHeight] = useState(420);
  const [cardHeight, setCardHeight] = useState(110);

  const tableauRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<SolitaireWasmClient | null>(null);
  const usedAutoRef = useRef(false);
  const recordedWinRef = useRef<string | null>(null);
  const autoLaunchDoneRef = useRef(false);
  const fastMode =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __HEARTHSIDE_FAST_BOTS__?: boolean }).__HEARTHSIDE_FAST_BOTS__);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createSolitaireWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  // Measure live tableau height so tall columns compress dynamically with 0px overflow.
  useEffect(() => {
    if (mode !== 'playing') return;
    const el = tableauRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 80) {
        setTableauHeight(rect.height);
      }
      const w = parseFloat(getComputedStyle(el).getPropertyValue('--sol-card-w'));
      if (Number.isFinite(w) && w > 20) {
        const isMobile = window.innerWidth < 640;
        setCardHeight(w * (isMobile ? 1.44 : 1.42));
      }
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      window.addEventListener('resize', measure);
      return () => {
        ro.disconnect();
        window.removeEventListener('resize', measure);
      };
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [mode]);

  // Load stats & detect resumable Daily/Solo saves.
  useEffect(() => {
    let active = true;
    void (async () => {
      const [rawStats, dailyEnv, soloEnv] = await Promise.all([
        services.storage.loadStats<unknown>().catch(() => null),
        services.storage.loadSave<string>(`daily:${todayDate}`).catch(() => null),
        services.storage.loadSave<string>('solo').catch(() => null),
      ]);
      if (!active) return;
      if (rawStats) {
        setStats(normalizeSolitaireStats(rawStats));
      }
      setDailyInProgress(Boolean(dailyEnv && typeof dailyEnv.payload === 'string'));
      setSoloInProgress(Boolean(soloEnv && typeof soloEnv.payload === 'string'));
    })();
    return () => {
      active = false;
    };
  }, [services.storage, todayDate]);

  // Active game timer (pauses on victory, setup, or help drawer).
  useEffect(() => {
    if (mode !== 'playing' || !gameState || gameState.phase === 'won' || helpOpen) {
      return;
    }
    const start = Date.now() - elapsedMs;
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 500);
    return () => window.clearInterval(timer);
  }, [mode, gameState?.phase, gameState?.seed, helpOpen]);

  const persistGame = useCallback(
    async (slot: string, st: SolitaireGameState, ms: number) => {
      if (st.phase === 'won') {
        await services.storage.deleteSave(slot).catch(() => {});
        return;
      }
      const foundCount = st.foundations.reduce((acc, pile) => acc + pile.length, 0);
      const save: SolitaireSaveState = {
        state: st,
        elapsedMs: ms,
        usedAutoComplete: usedAutoRef.current,
      };
      await services.storage
        .saveGame({
          schemaVersion: SOLITAIRE_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'solitaire',
          slot,
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: st.dailyDate ? `solitaire:daily:${st.dailyDate}` : `solitaire:${st.seed}`,
            completed: false,
            elapsedMs: ms,
            filledCells: foundCount,
            progressLabel: `${foundCount}/52 foundation`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage],
  );

  const finalizeWin = useCallback(
    async (st: SolitaireGameState, ms: number, slot: string) => {
      const winKey = `${slot}:${st.seed}`;
      if (recordedWinRef.current === winKey) return;
      recordedWinRef.current = winKey;
      setAutoRunning(false);
      audio.playChime();
      await services.storage.deleteSave(slot).catch(() => {});

      const prevBest = stats.bestTimeMs;
      const isPB = prevBest === null || ms < prevBest || st.score > stats.highScore;
      setPersonalBestBeat(isPB);

      const solvedDates = new Set(stats.solvedDailyDates);
      let nextStreak = stats.dailyStreak;
      let nextBestStreak = stats.bestDailyStreak;
      let nextLastDaily = stats.lastDailyDate;
      if (st.dailyDate) {
        solvedDates.add(st.dailyDate);
        if (st.dailyDate !== stats.lastDailyDate) {
          nextStreak = isConsecutiveDay(stats.lastDailyDate, st.dailyDate)
            ? stats.dailyStreak + 1
            : 1;
          nextBestStreak = Math.max(nextBestStreak, nextStreak);
          nextLastDaily = st.dailyDate;
        }
      }
      const nextStats: SolitaireStats = {
        gamesPlayed: stats.gamesPlayed + 1,
        wins: stats.wins + 1,
        bestTimeMs: stats.bestTimeMs === null ? ms : Math.min(stats.bestTimeMs, ms),
        fewestMoves: stats.fewestMoves === null ? st.moves : Math.min(stats.fewestMoves, st.moves),
        highScore: Math.max(stats.highScore, st.score),
        dailyStreak: nextStreak,
        bestDailyStreak: nextBestStreak,
        lastDailyDate: nextLastDaily,
        solvedDailyDates: Array.from(solvedDates),
      };
      setStats(nextStats);
      await services.storage
        .saveStats({
          schemaVersion: SOLITAIRE_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'solitaire',
          updatedAt: new Date().toISOString(),
          stats: nextStats,
        })
        .catch(() => {});
      await services.storage
        .recordCompletedPuzzle({
          profileId: services.activeProfile.id,
          gameId: 'solitaire',
          puzzleId: st.dailyDate ? `solitaire:daily:${st.dailyDate}` : `solitaire:${st.seed}`,
          mode: st.dailyDate ? 'daily' : 'standard',
          dailyDate: st.dailyDate,
          elapsedMs: ms,
          hintsUsed: 0,
          completedAt: new Date().toISOString(),
        })
        .catch(() => {});

      recordSoloSolitaireRun(services, {
        matchId: `solitaire-${st.dailyDate ?? 'solo'}-${st.seed}-${st.moves}`,
        dailyDate: st.dailyDate,
        drawCount: st.options.drawCount,
        scoringMode: st.options.scoringMode,
        won: true,
        score: st.score,
        moves: Math.max(1, st.moves),
        elapsedMs: Math.max(0, Math.round(ms)),
        autoComplete: usedAutoRef.current,
      });
    },
    [audio, services, stats],
  );

  const startDailyDeal = useCallback(
    async (dateOverride?: string) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      setHint(null);
      setPersonalBestBeat(false);
      recordedWinRef.current = null;
      usedAutoRef.current = false;
      const targetDate = dateOverride ?? todayDate;
      const slot = `daily:${targetDate}`;
      await audio.unlock();
      try {
        const saved = await services.storage.loadSave<string>(slot).catch(() => null);
        if (saved && typeof saved.payload === 'string') {
          const parsed = JSON.parse(saved.payload) as SolitaireSaveState | null;
          if (parsed?.state && parsed.state.phase === 'playing') {
            setActiveSlot(slot);
            setGameState(parsed.state);
            setElapsedMs(parsed.elapsedMs ?? 0);
            usedAutoRef.current = Boolean(parsed.usedAutoComplete);
            setMode('playing');
            return;
          }
        }
        const dailyOpts: SolitaireOptions = {
          drawCount: options.drawCount,
          scoringMode: 'standard',
          winnable: false,
        };
        const res = await getClient().newGame(1, dailyOpts, targetDate);
        audio.playShuffle();
        setActiveSlot(slot);
        setGameState(res.state);
        setElapsedMs(0);
        setMode('playing');
        setDailyInProgress(true);
        await persistGame(slot, res.state, 0);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not start Daily Solitaire Deal.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options.drawCount, persistGame, services.storage, todayDate],
  );

  const startFreePlay = useCallback(
    async (forceNew = false) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      setHint(null);
      setPersonalBestBeat(false);
      recordedWinRef.current = null;
      usedAutoRef.current = false;
      await audio.unlock();
      try {
        if (!forceNew) {
          const saved = await services.storage.loadSave<string>('solo').catch(() => null);
          if (saved && typeof saved.payload === 'string') {
            const parsed = JSON.parse(saved.payload) as SolitaireSaveState | null;
            if (parsed?.state && parsed.state.phase === 'playing') {
              setActiveSlot('solo');
              setGameState(parsed.state);
              setElapsedMs(parsed.elapsedMs ?? 0);
              usedAutoRef.current = Boolean(parsed.usedAutoComplete);
              setMode('playing');
              return;
            }
          }
        }
        const seed = Math.floor(Math.random() * 900_000) + 1;
        const res = await getClient().newGame(seed, options);
        audio.playShuffle();
        setActiveSlot('solo');
        setGameState(res.state);
        setElapsedMs(0);
        setMode('playing');
        setSoloInProgress(true);
        await persistGame('solo', res.state, 0);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not deal Solitaire game.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, getClient, options, persistGame, services.storage],
  );

  // Direct launch when coming from PlayView Daily Puzzles hero card.
  useEffect(() => {
    if (autoLaunchDoneRef.current) return;
    if (initialMode?.startsWith('daily:')) {
      autoLaunchDoneRef.current = true;
      void startDailyDeal(launch.dailyDate);
    }
  }, [initialMode, launch.dailyDate, startDailyDeal]);

  const dispatchAction = useCallback(
    async (action: SolitaireAction, silent = false) => {
      if (!gameState) return false;
      setErrorMsg(null);
      setHint(null);
      try {
        const res = await getClient().applyAction(gameState, action);
        setGameState(res.state);
        if (!silent) {
          if (res.events.includes('solitaire_draw') || res.events.includes('solitaire_recycle')) {
            audio.playCardDraw();
          } else if (res.events.includes('solitaire_undo')) {
            audio.playCardPass();
          } else {
            audio.playCardSnap();
          }
        }
        if (res.state.phase === 'won') {
          await finalizeWin(res.state, elapsedMs, activeSlot);
        } else {
          await persistGame(activeSlot, res.state, elapsedMs);
        }
        return true;
      } catch {
        return false;
      }
    },
    [activeSlot, audio, elapsedMs, finalizeWin, gameState, getClient, persistGame],
  );

  // Auto-complete staggered cascade.
  useEffect(() => {
    if (!autoRunning || !gameState || gameState.phase !== 'playing') return;
    if (!gameState.canAutoComplete) {
      setAutoRunning(false);
      return;
    }
    const reduced =
      fastMode ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const delay = reduced ? 10 : 75;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await getClient().applyAction(gameState, { type: 'auto_step' });
          audio.playCardSnap();
          setGameState(res.state);
          if (res.state.phase === 'won') {
            await finalizeWin(res.state, elapsedMs, activeSlot);
          } else {
            await persistGame(activeSlot, res.state, elapsedMs);
          }
        } catch {
          setAutoRunning(false);
        }
      })();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    activeSlot,
    audio,
    autoRunning,
    elapsedMs,
    fastMode,
    finalizeWin,
    gameState,
    getClient,
    persistGame,
  ]);

  const handleHint = useCallback(async () => {
    if (!gameState || gameState.phase !== 'playing') return;
    try {
      const nextHint = await getClient().getHint(gameState);
      setHint(nextHint);
      if (!nextHint) {
        setErrorMsg('No constructive moves left — try Undo or New Deal.');
      }
    } catch {
      setErrorMsg('Could not compute a hint right now.');
    }
  }, [gameState, getClient]);

  // Global pointer tracking for smooth drag-and-drop.
  useEffect(() => {
    if (!drag) return;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - drag.startX;
      const dy = ev.clientY - drag.startY;
      const active = drag.active || Math.hypot(dx, dy) > 6;
      setDrag((prev) => (prev ? { ...prev, x: ev.clientX, y: ev.clientY, active } : null));
    };
    const onUp = (ev: PointerEvent) => {
      const current = drag;
      setDrag(null);
      if (!current.active) {
        // Short tap -> one-tap smart move!
        void dispatchAction({
          type: 'smart_move',
          fromZone: current.fromZone,
          fromIndex: current.fromIndex,
          cardIndex: current.cardIndex,
        });
        return;
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const colEl = el?.closest('[data-drop-tableau]') as HTMLElement | null;
      const fEl = el?.closest('[data-drop-foundation]') as HTMLElement | null;
      if (colEl) {
        const toIndex = Number(colEl.getAttribute('data-drop-tableau'));
        if (Number.isFinite(toIndex)) {
          void dispatchAction({
            type: 'move',
            fromZone: current.fromZone,
            fromIndex: current.fromIndex,
            cardIndex: current.cardIndex,
            toZone: 'tableau',
            toIndex,
          });
          return;
        }
      }
      if (fEl && current.cards.length === 1) {
        const toIndex = Number(fEl.getAttribute('data-drop-foundation'));
        if (Number.isFinite(toIndex)) {
          void dispatchAction({
            type: 'move',
            fromZone: current.fromZone,
            fromIndex: current.fromIndex,
            cardIndex: current.cardIndex,
            toZone: 'foundation',
            toIndex,
          });
        }
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dispatchAction, drag]);

  const beginDrag = (
    ev: ReactPointerEvent<HTMLElement>,
    fromZone: DragSource['fromZone'],
    fromIndex: number,
    cardIndex: number,
    cards: readonly Card[],
  ) => {
    if (!gameState || gameState.phase !== 'playing' || autoRunning) return;
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    ev.stopPropagation();
    setDrag({
      fromZone,
      fromIndex,
      cardIndex,
      cards,
      startX: ev.clientX,
      startY: ev.clientY,
      x: ev.clientX,
      y: ev.clientY,
      active: false,
    });
  };

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'Klondike Solitaire',
      summary:
        'Build all four suit foundations from Ace up to King by uncovering and stacking cards.',
      activeHouseRules: [
        `Draw: ${options.drawCount} card${options.drawCount === 3 ? 's' : ''}`,
        `Scoring: ${options.scoringMode === 'vegas' ? 'Vegas (-$52 ante, +$5/card)' : 'Standard'}`,
        options.winnable ? 'Free Play: Winnable Deals' : 'Free Play: Random Deals',
      ],
      sections: [
        {
          heading: 'Moves',
          bullets: [
            'Tableau columns stack descending in alternating Red/Black colors. Only Kings fill empty columns.',
            'Tap any playable card for an instant Smart Move, or drag single cards and face-up stacks.',
            'Pull cards back down from Foundations to Tableau whenever it helps unlock a hidden card.',
          ],
        },
        {
          heading: 'Helpers',
          bullets: [
            'Hint spotlights the highest-priority constructive move without looping.',
            'Unlimited Undo restores the exact board, score, and move count.',
            'Auto-Complete appears once all hidden tableau cards are flipped.',
          ],
        },
      ],
    }),
    [options],
  );

  if (mode === 'setup' || !gameState) {
    return (
      <SolitaireSetup
        todayDate={todayDate}
        dailyInProgress={dailyInProgress}
        dailySolved={stats.solvedDailyDates.includes(todayDate)}
        soloInProgress={soloInProgress}
        options={options}
        stats={stats}
        howToPlay={howToPlay}
        busy={busy}
        errorMsg={errorMsg}
        onChangeOptions={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
        onStartDaily={() => void startDailyDeal(todayDate)}
        onStartFreePlay={() => void startFreePlay(false)}
        onExit={services.onExitToLibrary}
      />
    );
  }

  const activeDragLead = drag?.active ? drag.cards[0] : undefined;
  const wasteLen = gameState.waste.length;
  const visibleWasteCount =
    gameState.options.drawCount === 3
      ? Math.min(wasteLen, Math.max(1, gameState.wasteVisible || 1))
      : wasteLen > 0
        ? 1
        : 0;
  const wasteStart = Math.max(0, wasteLen - visibleWasteCount);
  const wasteSlice = gameState.waste.slice(wasteStart);

  const isHintSource = (zone: string, idx: number, cIdx?: number) => {
    if (!hint || hint.fromZone !== zone || hint.fromIndex !== idx) return false;
    if (cIdx !== undefined && zone === 'tableau') return cIdx >= hint.cardIndex;
    return true;
  };
  const isHintDest = (zone: string, idx: number) =>
    Boolean(hint && hint.toZone === zone && hint.toIndex === idx);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audio.engine.updateConfig({ sfxEnabled: !next });
  };

  return (
    <section
      className="hs-sol-table"
      aria-label="Klondike Solitaire table"
      data-testid="solitaire-table"
    >
      <header className="hs-sol-hud">
        <div className="hs-sol-hud-left">
          <button type="button" className="hs-sol-hud-btn" onClick={services.onExitToLibrary}>
            ← Play
          </button>
          <span className="hs-sol-hud-metric hs-sol-hud-mode">
            {gameState.dailyDate
              ? `Daily ${formatSanctuaryDate(gameState.dailyDate)}`
              : `Draw ${gameState.options.drawCount}`}
          </span>
        </div>

        <div className="hs-sol-hud-stats" aria-label="Scoreboard">
          <span className="hs-sol-hud-metric" data-testid="solitaire-timer">
            {formatTimer(elapsedMs)}
          </span>
          <span className="hs-sol-hud-metric" data-testid="solitaire-moves">
            {gameState.moves} moves
          </span>
          <span className="hs-sol-hud-metric" data-testid="solitaire-score">
            Score: {formatScore(gameState.score, gameState.options.scoringMode)}
          </span>
        </div>

        <div className="hs-sol-hud-actions">
          <button
            type="button"
            className="hs-sol-hud-btn"
            disabled={gameState.history.length === 0 || autoRunning}
            onClick={() => void dispatchAction({ type: 'undo' })}
          >
            Undo
          </button>
          <button
            type="button"
            className="hs-sol-hud-btn"
            disabled={gameState.phase !== 'playing' || autoRunning}
            onClick={() => void handleHint()}
          >
            Hint
          </button>
          <button
            type="button"
            className="hs-sol-hud-btn"
            disabled={busy || autoRunning}
            onClick={() => (gameState.dailyDate ? setMode('setup') : void startFreePlay(true))}
          >
            New Deal
          </button>
          <button
            type="button"
            className="hs-sol-hud-btn"
            data-testid="solitaire-four-color-toggle"
            aria-label="4-Color deck"
            aria-pressed={fourColorDeck}
            title={fourColorDeck ? 'Switch to 2-color deck' : 'Switch to 4-color deck'}
            onClick={toggleFourColor}
          >
            4-Color
          </button>
          <button
            type="button"
            className="hs-sol-hud-btn"
            aria-label={muted ? 'Muted: unmute audio' : 'SFX: mute audio'}
            aria-pressed={muted}
            onClick={toggleMute}
          >
            {muted ? 'Muted' : 'SFX'}
          </button>
          <button
            type="button"
            className="hs-sol-hud-btn"
            aria-label="How to Play"
            onClick={() => setHelpOpen(true)}
          >
            ?
          </button>
        </div>
      </header>

      <div className="hs-sol-felt">
        {/* Upper row: Stock, Waste fan, 4 Foundations */}
        <div className="hs-sol-upper">
          <div className="hs-sol-stock-wrap">
            {gameState.stock.length > 0 ? (
              <>
                <button
                  type="button"
                  className={`hs-sol-card-slot${isHintSource('stock', 0) ? ' hs-sol-hint-ring' : ''}`}
                  data-testid="solitaire-stock"
                  aria-label={`Draw from stock, ${gameState.stock.length} cards remaining`}
                  onClick={() => void dispatchAction({ type: 'draw' })}
                >
                  <CardBack
                    size="md"
                    pattern={cardSettings.cardBack}
                    className="hs-sol-card-fill"
                  />
                </button>
                <span className="hs-sol-stock-count" aria-hidden="true">
                  {gameState.stock.length}
                </span>
              </>
            ) : (
              <button
                type="button"
                className={`hs-sol-slot-btn${isHintSource('waste', 0) && hint?.toZone === 'stock' ? ' hs-sol-hint-ring' : ''}`}
                data-testid="solitaire-stock"
                data-recycle={gameState.canRecycle ? 'true' : undefined}
                disabled={!gameState.canRecycle}
                aria-label={gameState.canRecycle ? 'Recycle waste back to stock' : 'Stock empty'}
                onClick={() => void dispatchAction({ type: 'draw' })}
              />
            )}
          </div>

          <div className="hs-sol-waste-wrap" data-testid="solitaire-waste">
            {wasteSlice.map((code, i) => {
              const card = parseCardCode(code);
              if (!card) return null;
              const isTop = i === wasteSlice.length - 1;
              const offsetPx = i * 16;
              return (
                <div
                  key={`${code}-${wasteStart + i}`}
                  className={`hs-sol-waste-card${isTop && isHintSource('waste', 0) ? ' hs-sol-hint-ring' : ''}`}
                  style={{
                    transform: `translate3d(${offsetPx}px, 0, 0)`,
                    zIndex: i + 1,
                    opacity: drag?.active && drag.fromZone === 'waste' && isTop ? 0.35 : 1,
                  }}
                >
                  {isTop ? (
                    <button
                      type="button"
                      className="hs-sol-card-slot"
                      data-waste-top={code}
                      aria-label={`Waste card ${code}, tap for smart move`}
                      onPointerDown={(ev) => beginDrag(ev, 'waste', 0, wasteLen - 1, [card])}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          void dispatchAction({
                            type: 'smart_move',
                            fromZone: 'waste',
                            fromIndex: 0,
                            cardIndex: wasteLen - 1,
                          });
                        }
                      }}
                    >
                      <PlayingCard
                        card={card}
                        faceStyle={cardSettings.cardFaceStyle}
                        fourColor={fourColorDeck}
                        className="hs-sol-card-fill"
                      />
                    </button>
                  ) : (
                    <PlayingCard
                      card={card}
                      faceStyle={cardSettings.cardFaceStyle}
                      fourColor={fourColorDeck}
                      className="hs-sol-card-fill"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {FOUNDATION_SUITS.map((suit, fIdx) => {
            const pile = gameState.foundations[fIdx] ?? [];
            const topCode = pile[pile.length - 1];
            const topCard = topCode ? parseCardCode(topCode) : null;
            const validDrop = Boolean(
              activeDragLead &&
              drag?.cards.length === 1 &&
              canDropOnFoundation(gameState, fIdx, activeDragLead),
            );
            return (
              <div
                key={suit}
                className={`hs-sol-foundation-slot${validDrop ? ' hs-sol-drop-valid' : ''}${isHintDest('foundation', fIdx) ? ' hs-sol-hint-ring' : ''}`}
                data-fidx={fIdx}
                data-drop-foundation={fIdx}
                data-testid={`solitaire-foundation-${fIdx}`}
              >
                {topCard ? (
                  <button
                    type="button"
                    className="hs-sol-card-slot"
                    aria-label={`${SUIT_LABELS[suit]} foundation ${topCode}`}
                    onPointerDown={(ev) =>
                      beginDrag(ev, 'foundation', fIdx, pile.length - 1, [topCard])
                    }
                  >
                    <PlayingCard
                      card={topCard}
                      faceStyle={cardSettings.cardFaceStyle}
                      fourColor={fourColorDeck}
                      className="hs-sol-card-fill"
                    />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hs-sol-slot-btn"
                    data-suit-outline={suit}
                    data-suit-glyph={SUIT_GLYPHS[suit]}
                    aria-label={`Empty ${SUIT_LABELS[suit]} foundation`}
                    disabled
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Lower area: 7 Tableau columns with dynamic vertical compression */}
        <div ref={tableauRef} className="hs-sol-tableau" data-testid="solitaire-tableau">
          {gameState.tableau.map((col, colIdx) => {
            const offsets = computeColumnOffsets(col, tableauHeight, cardHeight);
            const validDrop = Boolean(
              activeDragLead &&
              !(drag?.fromZone === 'tableau' && drag.fromIndex === colIdx) &&
              canDropOnTableau(gameState, colIdx, activeDragLead),
            );
            return (
              <div
                key={colIdx}
                className={`hs-sol-col${validDrop ? ' hs-sol-drop-valid' : ''}${isHintDest('tableau', colIdx) && col.length === 0 ? ' hs-sol-hint-ring' : ''}`}
                data-drop-tableau={colIdx}
                data-testid={`solitaire-col-${colIdx}`}
              >
                {col.length === 0 ? (
                  <div
                    className="hs-sol-slot-btn"
                    aria-label={`Empty tableau column ${colIdx + 1}, Kings only`}
                  />
                ) : (
                  col.map((tc, cIdx) => {
                    const y = offsets[cIdx] ?? 0;
                    const isDragged = Boolean(
                      drag?.active &&
                      drag.fromZone === 'tableau' &&
                      drag.fromIndex === colIdx &&
                      cIdx >= drag.cardIndex,
                    );
                    const parsedCard = tc.faceUp ? parseCardCode(tc.card) : null;
                    const hintSrc = tc.faceUp && isHintSource('tableau', colIdx, cIdx);
                    const hintTopDest = cIdx === col.length - 1 && isHintDest('tableau', colIdx);
                    const stackCards = tc.faceUp
                      ? col
                          .slice(cIdx)
                          .map((x) => parseCardCode(x.card))
                          .filter((x): x is Card => x !== null)
                      : [];
                    return (
                      <div
                        key={`${colIdx}-${cIdx}-${tc.card}`}
                        className={`hs-sol-col-item${hintSrc || hintTopDest ? ' hs-sol-hint-ring' : ''}`}
                        style={{
                          top: `${y}px`,
                          zIndex: cIdx + 1,
                          opacity: isDragged ? 0.3 : 1,
                        }}
                      >
                        {parsedCard ? (
                          <button
                            type="button"
                            className="hs-sol-card-slot"
                            data-tableau-card={`${colIdx}:${cIdx}:${tc.card}`}
                            aria-label={`Column ${colIdx + 1} ${tc.card}, tap for smart move`}
                            onPointerDown={(ev) =>
                              beginDrag(ev, 'tableau', colIdx, cIdx, stackCards)
                            }
                            onKeyDown={(ev) => {
                              if (ev.key === 'Enter' || ev.key === ' ') {
                                ev.preventDefault();
                                void dispatchAction({
                                  type: 'smart_move',
                                  fromZone: 'tableau',
                                  fromIndex: colIdx,
                                  cardIndex: cIdx,
                                });
                              }
                            }}
                          >
                            <PlayingCard
                              card={parsedCard}
                              faceStyle={cardSettings.cardFaceStyle}
                              indexLayout="top-bar"
                              fourColor={fourColorDeck}
                              className="hs-sol-card-fill"
                            />
                          </button>
                        ) : (
                          <CardBack
                            size="md"
                            pattern={cardSettings.cardBack}
                            className="hs-sol-card-fill"
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>

        {/* Floating non-shifting status toast & Auto-Complete CTA */}
        <div className="hs-sol-status-toast" role="status" aria-live="polite">
          <span className="hs-sol-status-text">
            {errorMsg ?? hint?.description ?? gameState.lastBanner}
          </span>
        </div>
        {gameState.canAutoComplete && gameState.phase === 'playing' && !autoRunning ? (
          <button
            type="button"
            className="hs-sol-autocomplete-btn hs-sol-autocomplete-float"
            onClick={() => {
              usedAutoRef.current = true;
              setAutoRunning(true);
            }}
          >
            Auto-Complete
          </button>
        ) : null}
      </div>

      {/* GPU-accelerated floating drag stack */}
      {drag?.active ? (
        <div
          className="hs-sol-drag-ghost"
          aria-hidden="true"
          style={{
            transform: `translate3d(${drag.x - 36}px, ${drag.y - 24}px, 0)`,
          }}
        >
          {drag.cards.map((card, i) => (
            <div
              key={`ghost-${i}`}
              style={{
                position: 'absolute',
                top: `${i * 22}px`,
                left: 0,
              }}
            >
              <PlayingCard
                card={card}
                faceStyle={cardSettings.cardFaceStyle}
                indexLayout="top-bar"
                fourColor={fourColorDeck}
                className="hs-sol-card-fill"
              />
            </div>
          ))}
        </div>
      ) : null}

      {gameState.phase === 'won' ? (
        <div
          className="hs-sol-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Solitaire Victory"
        >
          <div className="hs-sol-modal-card">
            <p className="hs-sol-eyebrow">
              {gameState.dailyDate ? `Daily Deal · ${gameState.dailyDate}` : 'Free Play'}
            </p>
            <h2 className="hs-sol-modal-title">You Cleared the Table!</h2>
            {personalBestBeat ? (
              <span className="hs-sol-badge" data-tone="success">
                New Personal Best!
              </span>
            ) : null}
            <div className="hs-sol-modal-stats">
              <div className="hs-sol-stat-cell">
                <span className="hs-sol-stat-label">Time</span>
                <strong className="hs-sol-stat-value">{formatTimer(elapsedMs)}</strong>
              </div>
              <div className="hs-sol-stat-cell">
                <span className="hs-sol-stat-label">Moves</span>
                <strong className="hs-sol-stat-value">{gameState.moves}</strong>
              </div>
              <div className="hs-sol-stat-cell">
                <span className="hs-sol-stat-label">Score</span>
                <strong className="hs-sol-stat-value">
                  {formatScore(gameState.score, gameState.options.scoringMode)}
                </strong>
              </div>
            </div>
            <div className="hs-sol-modal-actions">
              <button
                type="button"
                className="hs-sol-btn hs-sol-btn-primary"
                onClick={() => void startFreePlay(true)}
              >
                New Deal
              </button>
              <button type="button" className="hs-sol-btn" onClick={services.onExitToLibrary}>
                Back to Library
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <HowToPlayDrawer open={helpOpen} content={howToPlay} onClose={() => setHelpOpen(false)} />
    </section>
  );
}
