import {
  CARD_GAMES_SETTINGS_KEY,
  formatSanctuaryDate,
  HowToPlayDrawer,
  PlayingCard,
  getCardGamesSettings,
  parseCardCode,
  recordSoloFreeCellRun,
  useCardTableRuntime,
  type HowToPlayContent,
} from '@hearthside/card-table';
import { updateGameSettings, type ShellServices } from '@hearthside/game-core';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  FREECELL_SCHEMA_VERSION,
  getLocalDateYYYYMMDD,
  parseFreeCellLaunchMode,
} from '../metadata';
import {
  FREECELL_STATS_SCHEMA_VERSION,
  applyFreeCellCompletionToStats,
  createEmptyFreeCellStats,
  normalizeFreeCellStats,
} from '../stats';
import type {
  FreeCellGameState,
  FreeCellHint,
  FreeCellMove,
  FreeCellPile,
  FreeCellSaveState,
  FreeCellSnapshotBundle,
  FreeCellStats,
} from '../types';
import { createFreeCellWasmClient, type FreeCellWasmClient } from '../wasm/freecellWasmClient';
import './freecell.css';

export interface FreeCellGameProps {
  readonly services: ShellServices;
  readonly initialMode?: string;
  readonly wasmClientFactory?: () => FreeCellWasmClient;
}

const SUIT_GLYPHS: Readonly<Record<string, string>> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
};

const RANK_VAL: Readonly<Record<string, number>> = {
  A: 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
};

function isRedCode(code: string): boolean {
  const s = code.slice(-1);
  return s === 'H' || s === 'D';
}

function rankOf(code: string): number {
  return RANK_VAL[code.slice(0, -1)] ?? 0;
}

function suitOf(code: string): string {
  return code.slice(-1);
}

function isAlternatingRun(cards: readonly string[]): boolean {
  for (let i = 0; i < cards.length - 1; i++) {
    const a = cards[i]!;
    const b = cards[i + 1]!;
    if (isRedCode(a) === isRedCode(b)) return false;
    if (rankOf(a) !== rankOf(b) + 1) return false;
  }
  return cards.length > 0;
}

function formatMMSS(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface SelectedSource {
  readonly fromPile: FreeCellPile;
  readonly fromIndex: number;
  readonly cardIndex: number;
  readonly cards: readonly string[];
}

interface DragState extends SelectedSource {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly x: number;
  readonly y: number;
  readonly moved: boolean;
}

export function FreeCellGame({ services, initialMode, wasmClientFactory }: FreeCellGameProps) {
  const launch = useMemo(() => parseFreeCellLaunchMode(initialMode), [initialMode]);
  const todayDate = useMemo(() => getLocalDateYYYYMMDD(), []);
  const cardSettings = useMemo(() => getCardGamesSettings(services.settings), [services.settings]);
  const { audio } = useCardTableRuntime(services, cardSettings);
  const deckId = cardSettings.cardFaceStyle;

  const [screen, setScreen] = useState<'setup' | 'playing'>('setup');
  const [safeAutoMove, setSafeAutoMove] = useState(true);
  const [bundle, setBundle] = useState<FreeCellSnapshotBundle | null>(null);
  const [slotKey, setSlotKey] = useState<string>('solo');
  const [matchId, setMatchId] = useState<string>('');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stats, setStats] = useState<FreeCellStats>(() => createEmptyFreeCellStats());
  const [selected, setSelected] = useState<SelectedSource | null>(null);
  const [hint, setHint] = useState<FreeCellHint | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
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

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audio.engine.updateConfig({ sfxEnabled: !next });
  };
  const [busy, setBusy] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tableauHeight, setTableauHeight] = useState<number>(420);
  const [tableauWidth, setTableauWidth] = useState<number>(360);

  const clientRef = useRef<FreeCellWasmClient | null>(null);
  const tableauRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const timerStartRef = useRef<number>(Date.now());
  const recordedWinRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoLaunchRef = useRef(false);

  const getClient = useCallback(() => {
    if (!clientRef.current) {
      clientRef.current = wasmClientFactory ? wasmClientFactory() : createFreeCellWasmClient();
    }
    return clientRef.current;
  }, [wasmClientFactory]);

  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  // Load local stats.
  useEffect(() => {
    let active = true;
    void services.storage
      .loadStats<unknown>()
      .then((env) => {
        if (!active || !env) return;
        setStats(normalizeFreeCellStats(env.stats));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [services.storage]);

  // Measure tableau height/width so cascading cards NEVER clip or hide the top-bar strip.
  useEffect(() => {
    if (screen !== 'playing' || !tableauRef.current) return;
    const el = tableauRef.current;
    const measure = () => {
      if (el.clientHeight > 0) setTableauHeight(el.clientHeight);
      if (el.clientWidth > 0) setTableauWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [screen]);

  // Live timer while playing.
  useEffect(() => {
    if (screen !== 'playing' || !bundle || bundle.state.won) return;
    timerStartRef.current = Date.now() - elapsedMs;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - timerStartRef.current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [screen, bundle?.state.won, matchId]);

  const persistSave = useCallback(
    async (next: FreeCellSnapshotBundle, slot: string, mId: string, ms: number) => {
      if (next.state.won) {
        if (!slot.startsWith('daily:')) {
          await services.storage.deleteSave(slot).catch(() => {});
        } else {
          const save: FreeCellSaveState = {
            saved: next.saved,
            state: next.state,
            elapsedMs: ms,
            dailyDate: next.state.dailyDate,
            matchId: mId,
          };
          await services.storage
            .saveGame({
              schemaVersion: FREECELL_SCHEMA_VERSION,
              profileId: services.activeProfile.id,
              gameId: 'freecell',
              slot,
              updatedAt: new Date().toISOString(),
              summary: {
                puzzleId: `freecell:daily:${next.state.dailyDate ?? todayDate}`,
                completed: true,
                elapsedMs: ms,
                filledCells: next.state.moves,
                progressLabel: `Solved · ${next.state.moves} moves`,
              },
              payload: JSON.stringify(save),
            })
            .catch(() => {});
        }
        return;
      }
      const save: FreeCellSaveState = {
        saved: next.saved,
        state: next.state,
        elapsedMs: ms,
        dailyDate: next.state.dailyDate,
        matchId: mId,
      };
      await services.storage
        .saveGame({
          schemaVersion: FREECELL_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'freecell',
          slot,
          updatedAt: new Date().toISOString(),
          summary: {
            puzzleId: next.state.dailyDate
              ? `freecell:daily:${next.state.dailyDate}`
              : `freecell:${next.state.seed}`,
            completed: false,
            elapsedMs: ms,
            filledCells: next.state.moves,
            progressLabel: `${next.state.moves} moves`,
          },
          payload: JSON.stringify(save),
        })
        .catch(() => {});
    },
    [services.activeProfile.id, services.storage, todayDate],
  );

  const handleWinIfNeeded = useCallback(
    async (st: FreeCellGameState, mId: string, ms: number) => {
      if (!st.won || recordedWinRef.current === mId) return;
      recordedWinRef.current = mId;
      setAutoRunning(false);
      audio.playChime();
      const updated = applyFreeCellCompletionToStats(stats, {
        won: true,
        moves: st.moves,
        elapsedMs: ms,
        dailyDate: st.dailyDate,
      });
      setStats(updated);
      await services.storage
        .saveStats({
          schemaVersion: FREECELL_STATS_SCHEMA_VERSION,
          profileId: services.activeProfile.id,
          gameId: 'freecell',
          updatedAt: new Date().toISOString(),
          stats: updated,
        })
        .catch(() => {});
      recordSoloFreeCellRun(services, {
        matchId: mId,
        dailyDate: st.dailyDate,
        dealSeed: String(st.seed),
        won: true,
        moves: st.moves,
        elapsedMs: ms,
        autoCompleted: st.autoCompleted,
      });
    },
    [audio, services, stats],
  );

  const commitBundle = useCallback(
    async (next: FreeCellSnapshotBundle, slot = slotKey, mId = matchId, ms = elapsedMs) => {
      setBundle(next);
      setSelected(null);
      setHint(null);
      if (next.state.lastMessage) showToast(next.state.lastMessage);
      await persistSave(next, slot, mId, ms);
      await handleWinIfNeeded(next.state, mId, ms);
    },
    [elapsedMs, handleWinIfNeeded, matchId, persistSave, showToast, slotKey],
  );

  const startFreePlay = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    await audio.unlock();
    try {
      const seed = Math.floor(Math.random() * 1_000_000) + 1;
      const next = await getClient().newGame(seed, seed, safeAutoMove);
      const mId = `freecell-solo-${seed}-${Date.now()}`;
      setSlotKey('solo');
      setMatchId(mId);
      setElapsedMs(0);
      timerStartRef.current = Date.now();
      recordedWinRef.current = null;
      setScreen('playing');
      await commitBundle(next, 'solo', mId, 0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to deal FreeCell.');
    } finally {
      setBusy(false);
    }
  }, [audio, busy, commitBundle, getClient, safeAutoMove]);

  const startDailyDeal = useCallback(
    async (dateStr = todayDate) => {
      if (busy) return;
      setBusy(true);
      setErrorMsg(null);
      await audio.unlock();
      try {
        const slot = `daily:${dateStr}:daily`;
        const savedEnv = await services.storage.loadSave<string>(slot).catch(() => null);
        if (savedEnv && typeof savedEnv.payload === 'string') {
          const parsed = JSON.parse(savedEnv.payload) as FreeCellSaveState | null;
          if (parsed?.saved && parsed.state && !parsed.state.won) {
            const hydrated = await getClient().importState(parsed.saved);
            setSlotKey(slot);
            setMatchId(parsed.matchId || `freecell-daily-${dateStr}`);
            setElapsedMs(parsed.elapsedMs ?? 0);
            timerStartRef.current = Date.now() - (parsed.elapsedMs ?? 0);
            setScreen('playing');
            setBundle(hydrated);
            return;
          }
        }
        const next = await getClient().newDailyGame(dateStr, safeAutoMove);
        const mId = `freecell-daily-${dateStr}`;
        setSlotKey(slot);
        setMatchId(mId);
        setElapsedMs(0);
        timerStartRef.current = Date.now();
        recordedWinRef.current = null;
        setScreen('playing');
        await commitBundle(next, slot, mId, 0);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start Daily FreeCell.');
      } finally {
        setBusy(false);
      }
    },
    [audio, busy, commitBundle, getClient, safeAutoMove, services.storage, todayDate],
  );

  // Resume saved solo game or auto-launch daily when launched via Daily Puzzles strip.
  useEffect(() => {
    if (autoLaunchRef.current) return;
    autoLaunchRef.current = true;
    if (initialMode?.startsWith('daily')) {
      void startDailyDeal(launch.dailyDate ?? todayDate);
      return;
    }
    void services.storage
      .loadSave<string>('solo')
      .then(async (env) => {
        if (!env || typeof env.payload !== 'string') return;
        const parsed = JSON.parse(env.payload) as FreeCellSaveState | null;
        if (!parsed?.saved || !parsed.state || parsed.state.won) return;
        const hydrated = await getClient().importState(parsed.saved);
        setSlotKey('solo');
        setMatchId(parsed.matchId || `freecell-solo-${parsed.state.seed}`);
        setElapsedMs(parsed.elapsedMs ?? 0);
        setSafeAutoMove(hydrated.state.safeAutoMove);
        setBundle(hydrated);
        setScreen('playing');
      })
      .catch(() => {});
  }, [getClient, initialMode, launch.dailyDate, services.storage, startDailyDeal, todayDate]);

  const tryMove = useCallback(
    async (move: FreeCellMove) => {
      if (!bundle || bundle.state.won) return false;
      try {
        const next = await getClient().applyMove(bundle.saved, move);
        audio.playCardSnap();
        await commitBundle(next);
        return true;
      } catch (err) {
        if (err instanceof Error) showToast(err.message);
        return false;
      }
    },
    [audio, bundle, commitBundle, getClient, showToast],
  );

  const smartMoveSource = useCallback(
    async (src: SelectedSource) => {
      if (!bundle || bundle.state.won) return;
      const st = bundle.state;
      const bottomCard = src.cards[0]!;

      // 1. Single card -> matching foundation
      if (src.cards.length === 1) {
        const fi = st.foundationSuits.indexOf(suitOf(bottomCard));
        if (fi >= 0 && rankOf(bottomCard) === (st.foundations[fi]?.length ?? 0) + 1) {
          await tryMove({
            fromPile: src.fromPile,
            fromIndex: src.fromIndex,
            cardIndex: src.cardIndex,
            toPile: 'foundation',
            toIndex: fi,
          });
          return;
        }
      }

      // 2. Non-empty alternating cascade
      for (let to = 0; to < 8; to++) {
        if (src.fromPile === 'cascade' && src.fromIndex === to) continue;
        const col = st.cascades[to] ?? [];
        if (col.length === 0) continue;
        const top = col[col.length - 1]!;
        if (isRedCode(bottomCard) !== isRedCode(top) && rankOf(bottomCard) === rankOf(top) - 1) {
          const ok = await tryMove({
            fromPile: src.fromPile,
            fromIndex: src.fromIndex,
            cardIndex: src.cardIndex,
            toPile: 'cascade',
            toIndex: to,
          });
          if (ok) return;
        }
      }

      // 3. Empty cascade
      for (let to = 0; to < 8; to++) {
        if (src.fromPile === 'cascade' && src.fromIndex === to) continue;
        if ((st.cascades[to]?.length ?? 0) === 0) {
          const ok = await tryMove({
            fromPile: src.fromPile,
            fromIndex: src.fromIndex,
            cardIndex: src.cardIndex,
            toPile: 'cascade',
            toIndex: to,
          });
          if (ok) return;
        }
      }

      // 4. Empty free cell (single card only)
      if (src.cards.length === 1 && src.fromPile !== 'freecell') {
        const fcIdx = st.freeCells.findIndex((c) => c === null);
        if (fcIdx >= 0) {
          await tryMove({
            fromPile: src.fromPile,
            fromIndex: src.fromIndex,
            cardIndex: src.cardIndex,
            toPile: 'freecell',
            toIndex: fcIdx,
          });
        }
      }
    },
    [bundle, tryMove],
  );

  const handleUndo = useCallback(async () => {
    if (!bundle || bundle.state.undoDepth === 0) return;
    setAutoRunning(false);
    try {
      const next = await getClient().undo(bundle.saved);
      audio.playCardDraw();
      await commitBundle(next);
    } catch {
      // Nothing to undo.
    }
  }, [audio, bundle, commitBundle, getClient]);

  const handleHint = useCallback(async () => {
    if (!bundle || bundle.state.won) return;
    try {
      const h = await getClient().getHint(bundle.saved);
      if (h) {
        setHint(h);
        showToast(h.reason);
      } else {
        showToast('No constructive hint available.');
      }
    } catch {
      showToast('Unable to compute hint.');
    }
  }, [bundle, getClient, showToast]);

  const handleToggleSafeAuto = useCallback(async () => {
    const nextEnabled = !safeAutoMove;
    setSafeAutoMove(nextEnabled);
    if (!bundle) return;
    const next = await getClient().setSafeAutoMove(bundle.saved, nextEnabled);
    await commitBundle(next);
  }, [bundle, commitBundle, getClient, safeAutoMove]);

  // Auto-complete stepping loop.
  useEffect(() => {
    if (!autoRunning || !bundle || bundle.state.won) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const next = await getClient().autoCompleteStep(bundle.saved);
          audio.playCardSnap();
          await commitBundle(next);
        } catch {
          setAutoRunning(false);
        }
      })();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [audio, autoRunning, bundle, commitBundle, getClient]);

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = dragRef.current;
    if (!prev || prev.pointerId !== e.pointerId) return;
    const moved = prev.moved || Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY) > 6;
    const next = { ...prev, x: e.clientX, y: e.clientY, moved };
    dragRef.current = next;
    setDrag(next);
  }, []);

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const activeDrag = dragRef.current;
      if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
      dragRef.current = null;
      setDrag(null);
      if (!activeDrag.moved) {
        // Treat crisp tap/click as smart move.
        void smartMoveSource(activeDrag);
        return;
      }
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop-pile]');
      if (!target) {
        setSelected(activeDrag);
        return;
      }
      const toPile = target.getAttribute('data-drop-pile') as FreeCellPile | null;
      const toIdx = Number(target.getAttribute('data-drop-index'));
      if (toPile && Number.isFinite(toIdx)) {
        void tryMove({
          fromPile: activeDrag.fromPile,
          fromIndex: activeDrag.fromIndex,
          cardIndex: activeDrag.cardIndex,
          toPile,
          toIndex: toIdx,
        });
      }
    },
    [smartMoveSource, tryMove],
  );

  const howToPlay: HowToPlayContent = useMemo(
    () => ({
      title: 'FreeCell',
      summary: 'Move all 52 face-up cards into the four suit foundations from Ace to King.',
      activeHouseRules: [
        safeAutoMove ? 'Safe Auto-Move: On' : 'Safe Auto-Move: Off',
        bundle?.state.maxSupermove
          ? `Current Supermove Max: ${bundle.state.maxSupermove}`
          : 'Supermoves Enabled',
      ],
      sections: [
        {
          heading: 'Rules & Supermoves',
          bullets: [
            'Cascades build downward in alternating Red/Black colors. Any card or legal stack may fill an empty column.',
            'Each of the 4 Free Cells holds one card. More open free cells and empty columns expand your max stack move size.',
            'Max stack = (1 + open Free Cells) × 2^(usable empty columns).',
          ],
        },
        {
          heading: 'Controls',
          bullets: [
            'Tap any playable card or alternating stack to smart-move it, or drag & drop directly onto a target.',
            'Use Undo freely (even rolls back safe auto-moves).',
          ],
        },
      ],
    }),
    [bundle?.state.maxSupermove, safeAutoMove],
  );

  const dailySolvedToday = stats.dailySolvedDates.includes(todayDate);

  if (screen === 'setup' || !bundle) {
    return (
      <div className="hs-fc-setup-screen" data-testid="freecell-setup">
        <div className="hs-fc-setup-topbar">
          <button type="button" className="hs-fc-btn" onClick={services.onExitToLibrary}>
            ← Play
          </button>
          <h2 className="hs-fc-setup-title">FreeCell</h2>
          <button
            type="button"
            className="hs-fc-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        </div>

        {errorMsg ? (
          <p className="hs-fc-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div className="hs-fc-setup-grid">
          <section className="hs-fc-setup-card hs-fc-daily-card" aria-label="Daily FreeCell Deal">
            <div className="hs-fc-card-head">
              <div>
                <p className="hs-fc-eyebrow">Shared Family Deal</p>
                <h3 className="hs-fc-card-title">
                  Daily FreeCell · {formatSanctuaryDate(todayDate)}
                </h3>
              </div>
              <span className="hs-fc-badge" data-tone={dailySolvedToday ? 'success' : 'accent'}>
                {dailySolvedToday ? 'Solved' : `${stats.dailyStreak}d Streak`}
              </span>
            </div>
            <p className="hs-fc-card-desc">
              Every family member gets the exact same date-seeded 52-card deal. Solve it cleanly to
              grow your streak and climb the Daily FreeCell leaderboard!
            </p>
            <div className="hs-fc-setup-cta-row">
              <button
                type="button"
                className="hs-fc-btn hs-fc-btn-primary"
                data-testid="freecell-start-daily"
                disabled={busy}
                onClick={() => void startDailyDeal(todayDate)}
              >
                {busy ? 'Dealing…' : dailySolvedToday ? 'Replay Daily Deal' : 'Play Daily Deal'}
              </button>
            </div>
          </section>

          <section className="hs-fc-setup-card" aria-label="Free Play">
            <div className="hs-fc-card-head">
              <div>
                <p className="hs-fc-eyebrow">Offline Card Sanctuary</p>
                <h3 className="hs-fc-card-title">Free Play</h3>
              </div>
              <span className="hs-fc-badge">All 52 Face-Up</span>
            </div>
            <p className="hs-fc-card-desc">
              Fresh random deals with unlimited undo, smart loop-free hints, supermove dragging, and
              auto-complete cascades.
            </p>
            <div className="hs-fc-option-group">
              <span className="hs-fc-option-label">Safe Auto-Send</span>
              <button
                type="button"
                className="hs-fc-pill-btn"
                aria-pressed={safeAutoMove}
                onClick={() => setSafeAutoMove((v) => !v)}
              >
                {safeAutoMove ? 'Auto-Move: On' : 'Auto-Move: Off'}
              </button>
            </div>
            <div className="hs-fc-setup-cta-row">
              <button
                type="button"
                className="hs-fc-btn hs-fc-btn-primary"
                data-testid="freecell-start-freeplay"
                disabled={busy}
                onClick={() => void startFreePlay()}
              >
                {busy ? 'Dealing…' : 'Deal FreeCell'}
              </button>
            </div>
          </section>
        </div>

        <div className="hs-fc-stats-strip" role="group" aria-label="Lifetime FreeCell stats">
          <div className="hs-fc-stat-cell">
            <span className="hs-fc-stat-label">Wins</span>
            <span className="hs-fc-stat-value">{stats.wins}</span>
          </div>
          <div className="hs-fc-stat-cell">
            <span className="hs-fc-stat-label">Best Time</span>
            <span className="hs-fc-stat-value">
              {stats.bestTimeMs !== undefined ? formatMMSS(stats.bestTimeMs) : '—'}
            </span>
          </div>
          <div className="hs-fc-stat-cell">
            <span className="hs-fc-stat-label">Fewest Moves</span>
            <span className="hs-fc-stat-value">{stats.fewestMoves ?? '—'}</span>
          </div>
          <div className="hs-fc-stat-cell">
            <span className="hs-fc-stat-label">Best Streak</span>
            <span className="hs-fc-stat-value">{stats.bestDailyStreak}d</span>
          </div>
        </div>

        <HowToPlayDrawer open={howToOpen} content={howToPlay} onClose={() => setHowToOpen(false)} />
      </div>
    );
  }

  const st = bundle.state;
  const isNarrowMobile = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  const approxCardW = isNarrowMobile
    ? Math.max(38, (tableauWidth - 21) / 8)
    : Math.min(102, Math.max(40, (Math.min(tableauWidth || 880, 960) - 72) / 8));
  const approxCardH = approxCardW * (isNarrowMobile ? 1.44 : 1.4);

  return (
    <section
      className="hs-fc-table"
      aria-label="FreeCell table"
      data-testid="freecell-table"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setDrag(null);
      }}
    >
      <header className="hs-fc-hud">
        <div className="hs-fc-hud-left">
          <button type="button" className="hs-fc-hud-btn" onClick={services.onExitToLibrary}>
            ← Play
          </button>
          <span className="hs-fc-hud-metric">
            {st.dailyDate ? `Daily ${formatSanctuaryDate(st.dailyDate)}` : 'FreeCell'}
          </span>
        </div>

        <div className="hs-fc-hud-stats">
          <span className="hs-fc-hud-metric" data-testid="freecell-timer">
            {formatMMSS(elapsedMs)}
          </span>
          <span className="hs-fc-hud-metric" data-testid="freecell-moves">
            Moves: {st.moves}
          </span>
        </div>

        <div className="hs-fc-hud-actions">
          <button
            type="button"
            className="hs-fc-hud-btn"
            disabled={st.undoDepth === 0}
            onClick={() => void handleUndo()}
          >
            Undo
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            disabled={st.won}
            onClick={() => void handleHint()}
          >
            Hint
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            aria-pressed={safeAutoMove}
            onClick={() => void handleToggleSafeAuto()}
          >
            Auto
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            data-testid="freecell-four-color-toggle"
            aria-label="4-Color deck"
            aria-pressed={fourColorDeck}
            title={fourColorDeck ? 'Switch to 2-color deck' : 'Switch to 4-color deck'}
            onClick={toggleFourColor}
          >
            4-Color
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            onClick={() => {
              setAutoRunning(false);
              setScreen('setup');
            }}
          >
            New
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            aria-label={muted ? 'Muted: unmute audio' : 'SFX: mute audio'}
            aria-pressed={muted}
            onClick={toggleMute}
          >
            {muted ? 'Muted' : 'SFX'}
          </button>
          <button
            type="button"
            className="hs-fc-hud-btn"
            aria-label="How to play"
            onClick={() => setHowToOpen(true)}
          >
            ?
          </button>
        </div>
      </header>

      <div className="hs-fc-felt">
        {/* Upper row: 4 Free Cells + 4 Foundations */}
        <div className="hs-fc-upper">
          {st.freeCells.map((cardCode, idx) => {
            const isHinted = hint?.move.toPile === 'freecell' && hint.move.toIndex === idx;
            const isHintFrom = hint?.move.fromPile === 'freecell' && hint.move.fromIndex === idx;
            const isSelected = selected?.fromPile === 'freecell' && selected.fromIndex === idx;
            return (
              <div
                key={`fc-${idx}`}
                className={`hs-fc-slot-wrap${isHinted || isHintFrom ? ' hs-fc-hint-ring' : ''}${isSelected ? ' hs-fc-selected' : ''}`}
                data-drop-pile="freecell"
                data-drop-index={idx}
              >
                {cardCode ? (
                  <button
                    type="button"
                    className="hs-fc-card-slot"
                    data-testid={`freecell-cell-${idx}`}
                    aria-label={`Free cell ${idx + 1}, ${cardCode}`}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      const nextDrag: DragState = {
                        fromPile: 'freecell',
                        fromIndex: idx,
                        cardIndex: 0,
                        cards: [cardCode],
                        pointerId: e.pointerId,
                        startX: e.clientX,
                        startY: e.clientY,
                        x: e.clientX,
                        y: e.clientY,
                        moved: false,
                      };
                      dragRef.current = nextDrag;
                      setDrag(nextDrag);
                    }}
                  >
                    <PlayingCard
                      card={parseCardCode(cardCode)!}
                      faceStyle={deckId}
                      fourColor={fourColorDeck}
                      className="hs-fc-card-fill"
                    />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hs-fc-slot-btn"
                    data-kind="freecell"
                    data-testid={`freecell-cell-${idx}`}
                    aria-label={`Empty free cell ${idx + 1}`}
                    onClick={() => {
                      if (selected) {
                        void tryMove({
                          fromPile: selected.fromPile,
                          fromIndex: selected.fromIndex,
                          cardIndex: selected.cardIndex,
                          toPile: 'freecell',
                          toIndex: idx,
                        });
                      }
                    }}
                  />
                )}
              </div>
            );
          })}

          {st.foundations.map((pile, idx) => {
            const suit = st.foundationSuits[idx] ?? 'S';
            const top = pile.length > 0 ? pile[pile.length - 1] : null;
            const isHinted = hint?.move.toPile === 'foundation' && hint.move.toIndex === idx;
            return (
              <div
                key={`fd-${idx}`}
                className={`hs-fc-slot-wrap${isHinted ? ' hs-fc-hint-ring' : ''}`}
                data-drop-pile="foundation"
                data-drop-index={idx}
              >
                <button
                  type="button"
                  className="hs-fc-slot-btn"
                  data-kind="foundation"
                  data-testid={`freecell-foundation-${idx}`}
                  aria-label={`Foundation ${SUIT_GLYPHS[suit] ?? suit}, ${pile.length} cards`}
                  onClick={() => {
                    if (selected && selected.cards.length === 1) {
                      void tryMove({
                        fromPile: selected.fromPile,
                        fromIndex: selected.fromIndex,
                        cardIndex: selected.cardIndex,
                        toPile: 'foundation',
                        toIndex: idx,
                      });
                    }
                  }}
                >
                  {top ? (
                    <PlayingCard
                      card={parseCardCode(top)!}
                      faceStyle={deckId}
                      fourColor={fourColorDeck}
                      className="hs-fc-card-fill"
                    />
                  ) : (
                    <span className="hs-fc-watermark" aria-hidden="true">
                      {SUIT_GLYPHS[suit] ?? suit}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Lower 8 face-up cascades with dynamic zero-clipping vertical spacing */}
        <div
          ref={tableauRef}
          className="hs-fc-tableau"
          data-testid="freecell-tableau"
          aria-label="FreeCell tableau columns"
        >
          {st.cascades.map((col, colIdx) => {
            const idealStep = Math.max(22, Math.round(approxCardH * 0.34));
            const maxStep =
              col.length <= 1
                ? 0
                : Math.floor(Math.max(12, tableauHeight - approxCardH - 6) / (col.length - 1));
            const stepY = col.length <= 1 ? 0 : Math.min(idealStep, Math.max(12, maxStep));
            const isHintDest = hint?.move.toPile === 'cascade' && hint.move.toIndex === colIdx;

            return (
              <div
                key={`col-${colIdx}`}
                className={`hs-fc-col${isHintDest ? ' hs-fc-hint-ring' : ''}`}
                data-drop-pile="cascade"
                data-drop-index={colIdx}
                data-testid={`freecell-col-${colIdx}`}
              >
                {col.length === 0 ? (
                  <button
                    type="button"
                    className="hs-fc-slot-btn"
                    aria-label={`Empty column ${colIdx + 1}`}
                    onClick={() => {
                      if (selected) {
                        void tryMove({
                          fromPile: selected.fromPile,
                          fromIndex: selected.fromIndex,
                          cardIndex: selected.cardIndex,
                          toPile: 'cascade',
                          toIndex: colIdx,
                        });
                      }
                    }}
                  />
                ) : (
                  col.map((cardCode, cardIdx) => {
                    const tail = col.slice(cardIdx);
                    const draggable = isAlternatingRun(tail);
                    const isSel =
                      selected?.fromPile === 'cascade' &&
                      selected.fromIndex === colIdx &&
                      cardIdx >= selected.cardIndex;
                    const isHintFrom =
                      hint?.move.fromPile === 'cascade' &&
                      hint.move.fromIndex === colIdx &&
                      cardIdx >= hint.move.cardIndex;
                    const style: CSSProperties = {
                      top: `${cardIdx * stepY}px`,
                      zIndex: cardIdx + 1,
                    };
                    return (
                      <div
                        key={`${colIdx}-${cardIdx}-${cardCode}`}
                        className={`hs-fc-col-item${isSel ? ' hs-fc-selected' : ''}${isHintFrom ? ' hs-fc-hint-ring' : ''}`}
                        style={style}
                        data-card-code={cardCode}
                      >
                        <button
                          type="button"
                          className="hs-fc-card-slot"
                          aria-label={`${cardCode} in column ${colIdx + 1}`}
                          onClick={(e) => {
                            if (
                              selected &&
                              cardIdx === col.length - 1 &&
                              selected.fromIndex !== colIdx
                            ) {
                              e.stopPropagation();
                              void tryMove({
                                fromPile: selected.fromPile,
                                fromIndex: selected.fromIndex,
                                cardIndex: selected.cardIndex,
                                toPile: 'cascade',
                                toIndex: colIdx,
                              });
                            }
                          }}
                          onPointerDown={(e) => {
                            if (!draggable) return;
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                            const nextDrag: DragState = {
                              fromPile: 'cascade',
                              fromIndex: colIdx,
                              cardIndex: cardIdx,
                              cards: tail,
                              pointerId: e.pointerId,
                              startX: e.clientX,
                              startY: e.clientY,
                              x: e.clientX,
                              y: e.clientY,
                              moved: false,
                            };
                            dragRef.current = nextDrag;
                            setDrag(nextDrag);
                          }}
                        >
                          <PlayingCard
                            card={parseCardCode(cardCode)!}
                            faceStyle={deckId}
                            indexLayout="top-bar"
                            fourColor={fourColorDeck}
                            className="hs-fc-card-fill"
                          />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>

        {toast ? (
          <div className="hs-fc-status-toast" role="status" aria-live="polite">
            <span className="hs-fc-status-text">{toast}</span>
          </div>
        ) : null}

        {st.canAutoComplete && !st.won ? (
          <div className="hs-fc-autocomplete-float">
            <button
              type="button"
              className="hs-fc-autocomplete-btn"
              data-testid="freecell-autocomplete-btn"
              disabled={autoRunning}
              onClick={() => setAutoRunning(true)}
            >
              {autoRunning ? 'Completing…' : 'Auto-Complete'}
            </button>
          </div>
        ) : null}
      </div>

      {drag && drag.moved ? (
        <div
          className="hs-fc-drag-ghost"
          style={{
            transform: `translate3d(${drag.x - approxCardW / 2}px, ${drag.y - 24}px, 0)`,
          }}
        >
          {drag.cards.map((c, i) => (
            <div
              key={c}
              style={{ position: i === 0 ? 'relative' : 'absolute', top: i * 24, left: 0 }}
            >
              <PlayingCard
                card={parseCardCode(c)!}
                faceStyle={deckId}
                indexLayout="top-bar"
                fourColor={fourColorDeck}
                className="hs-fc-card-fill"
              />
            </div>
          ))}
        </div>
      ) : null}

      {st.won ? (
        <div
          className="hs-fc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="You won FreeCell"
        >
          <div className="hs-fc-modal-card">
            <h2 className="hs-fc-modal-title">Victory!</h2>
            <p className="hs-fc-card-desc">
              {st.dailyDate
                ? `Daily FreeCell ${st.dailyDate} complete!`
                : 'All 52 cards sent home!'}
            </p>
            <div className="hs-fc-modal-stats">
              <div className="hs-fc-stat-cell">
                <span className="hs-fc-stat-label">Time</span>
                <span className="hs-fc-stat-value">{formatMMSS(elapsedMs)}</span>
              </div>
              <div className="hs-fc-stat-cell">
                <span className="hs-fc-stat-label">Moves</span>
                <span className="hs-fc-stat-value">{st.moves}</span>
              </div>
            </div>
            <div className="hs-fc-modal-actions">
              <button type="button" className="hs-fc-btn" onClick={services.onExitToLibrary}>
                Back to Play
              </button>
              <button
                type="button"
                className="hs-fc-btn hs-fc-btn-primary"
                onClick={() => void startFreePlay()}
              >
                Play Again
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <HowToPlayDrawer open={howToOpen} content={howToPlay} onClose={() => setHowToOpen(false)} />
    </section>
  );
}
