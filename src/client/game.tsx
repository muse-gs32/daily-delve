import './index.css';

import { showToast } from '@devvit/web/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  InitResponse,
  LeaderboardEntry,
  ScoreRequest,
} from '../shared/api';
import { isInitResponse, isScoreResponse } from '../shared/api';
import {
  buildShareCard,
  computeScore,
  generateDungeon,
  scoreBreakdown,
} from '../shared/dungeon';
import type { Dungeon, Pos, ScoreBreakdown } from '../shared/dungeon';
import { drawDungeon } from './render';
import type { Particle, RenderView } from './render';

type Phase = 'loading' | 'ready' | 'playing' | 'won' | 'lost';

type HudState = {
  gems: number;
  gemTotal: number;
  hearts: number;
  moves: number;
  timeMs: number;
  phase: Phase;
};

type ResultState = {
  won: boolean;
  score: number;
  breakdown: ScoreBreakdown;
  moves: number;
  gems: number;
  timeMs: number;
  bestScore: number | null;
  rank: number | null;
  streak: number;
  submitted: boolean;
};

type MutableGame = {
  dungeon: Dungeon | null;
  phase: Phase;
  player: Pos;
  playerFrom: Pos;
  playerTo: Pos;
  animStart: number;
  guardPos: Pos;
  guardFrom: Pos;
  guardTo: Pos;
  guardAnimStart: number;
  guardIndex: number;
  guardDir: 1 | -1;
  collected: Set<string>;
  sprung: Set<string>;
  hearts: number;
  moves: number;
  startedAt: number | null;
  endedAt: number | null;
  visited: Pos[];
  particles: Particle[];
  flash: number;
};

const ANIM_MS = 130;
const MAX_HEARTS = 3;

const freshGame = (dungeon: Dungeon | null): MutableGame => {
  const start = dungeon ? dungeon.playerStart : { x: 1, y: 1 };
  const guardStart =
    dungeon && dungeon.guardPath[0] ? dungeon.guardPath[0] : { x: 1, y: 4 };
  return {
    dungeon,
    phase: dungeon ? 'ready' : 'loading',
    player: start,
    playerFrom: start,
    playerTo: start,
    animStart: 0,
    guardPos: guardStart,
    guardFrom: guardStart,
    guardTo: guardStart,
    guardAnimStart: 0,
    guardIndex: 0,
    guardDir: 1,
    collected: new Set(),
    sprung: new Set(),
    hearts: MAX_HEARTS,
    moves: 0,
    startedAt: null,
    endedAt: null,
    visited: [start],
    particles: [],
    flash: 0,
  };
};

const formatTime = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

const spawnParticles = (
  g: MutableGame,
  at: Pos,
  color: string,
  count: number,
): void => {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.4;
    g.particles.push({
      x: at.x,
      y: at.y,
      vx: Math.cos(angle) * 1.6,
      vy: Math.sin(angle) * 1.6 - 0.8,
      life: 500,
      maxLife: 500,
      color,
      size: 0.09,
    });
  }
};

export const App = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<MutableGame>(freshGame(null));
  const initRef = useRef<InitResponse | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastStepRef = useRef<number>(0);
  const stepRef = useRef<(now: number) => void>(() => {});

  const [hud, setHud] = useState<HudState>({
    gems: 0,
    gemTotal: 0,
    hearts: MAX_HEARTS,
    moves: 0,
    timeMs: 0,
    phase: 'loading',
  });
  const [init, setInit] = useState<InitResponse | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [result, setResult] = useState<ResultState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const syncHud = useCallback((): void => {
    const g = gameRef.current;
    const now = performance.now();
    const timeMs =
      g.startedAt === null
        ? 0
        : g.endedAt !== null
          ? g.endedAt - g.startedAt
          : now - g.startedAt;
    setHud({
      gems: g.collected.size,
      gemTotal: g.dungeon ? g.dungeon.gemCount : 0,
      hearts: g.hearts,
      moves: g.moves,
      timeMs,
      phase: g.phase,
    });
  }, []);

  const applyInit = useCallback(
    (data: InitResponse): void => {
      initRef.current = data;
      setInit(data);
      setLeaderboard(data.leaderboard);
      setLoadError(null);
      gameRef.current = freshGame(generateDungeon(data.date));
      syncHud();
    },
    [syncHud],
  );

  // All state updates happen inside fetch callbacks (never synchronously
  // in the effect body), which keeps React's effect rules happy.
  const loadInit = useCallback((): void => {
    fetch('/api/init')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: unknown) => {
        if (!isInitResponse(data)) throw new Error('Unexpected response');
        applyInit(data);
      })
      .catch((err: unknown) => {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Could not load today’s dungeon',
        );
      });
  }, [applyInit]);

  const refreshStatus = useCallback((): void => {
    fetch('/api/init')
      .then((res) => {
        if (!res.ok) return;
        return res.json();
      })
      .then((data: unknown) => {
        if (!isInitResponse(data)) return;
        initRef.current = data;
        setInit(data);
        setLeaderboard(data.leaderboard);
      })
      .catch(() => {
        // Leaderboard refresh is best-effort; the result screen already
        // shows the submitted score.
      });
  }, []);

  useEffect(() => {
    loadInit();
  }, [loadInit]);

  const submitScore = useCallback(
    async (run: ScoreRequest): Promise<void> => {
      try {
        const res = await fetch('/api/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(run),
        });
        const data: unknown = await res.json();
        if (!res.ok || !isScoreResponse(data)) {
          showToast('Score could not be saved');
          return;
        }
        if (!data.accepted) {
          showToast(data.reason ?? 'Score could not be saved');
          return;
        }
        setResult((prev) =>
          prev
            ? {
                ...prev,
                bestScore: data.bestScore,
                rank: data.rank,
                streak: data.streak,
                submitted: true,
              }
            : prev,
        );
        void refreshStatus();
      } catch {
        showToast('Score could not be saved — check your connection');
      }
    },
    [refreshStatus],
  );

  const endRun = useCallback(
    (won: boolean, now: number): void => {
      const g = gameRef.current;
      const d = g.dungeon;
      if (!d || g.phase !== 'playing') return;
      g.phase = won ? 'won' : 'lost';
      g.endedAt = now;
      const timeMs = g.startedAt === null ? 0 : now - g.startedAt;
      const run = {
        moves: g.moves,
        gems: g.collected.size,
        timeMs,
        won,
      };
      const score = computeScore(run);
      setResult({
        won,
        score,
        breakdown: scoreBreakdown(run),
        moves: g.moves,
        gems: g.collected.size,
        timeMs,
        bestScore: null,
        rank: null,
        streak: initRef.current ? initRef.current.streak : 0,
        submitted: false,
      });
      syncHud();
      void submitScore({ ...run, score });
    },
    [submitScore, syncHud],
  );

  const stepGuard = useCallback((now: number): void => {
    const g = gameRef.current;
    const d = g.dungeon;
    if (!d) return;
    let next = g.guardIndex + g.guardDir;
    if (next >= d.guardPath.length || next < 0) {
      g.guardDir = g.guardDir === 1 ? -1 : 1;
      next = g.guardIndex + g.guardDir;
    }
    const from = d.guardPath[g.guardIndex];
    const to = d.guardPath[next];
    if (!from || !to) return;
    g.guardFrom = from;
    g.guardTo = to;
    g.guardIndex = next;
    g.guardAnimStart = now;
  }, []);

  const arrive = useCallback(
    (now: number): void => {
      const g = gameRef.current;
      const d = g.dungeon;
      if (!d) return;
      g.player = g.playerTo;
      g.animStart = 0;
      const key = `${g.player.x},${g.player.y}`;
      const tile = d.tiles[g.player.y] ? d.tiles[g.player.y]?.[g.player.x] : undefined;
      if (tile === 'gem' && !g.collected.has(key)) {
        g.collected.add(key);
        spawnParticles(g, g.player, '#ffd34d', 10);
      }
      if (tile === 'trap' && !g.sprung.has(key)) {
        g.sprung.add(key);
        g.hearts -= 1;
        g.flash = 1;
        spawnParticles(g, g.player, '#ef4444', 8);
      }
      if (tile === 'exit') {
        endRun(true, now);
        return;
      }
      if (g.guardPos.x === g.player.x && g.guardPos.y === g.player.y) {
        endRun(false, now);
        return;
      }
      if (g.hearts <= 0) {
        endRun(false, now);
        return;
      }
      if (g.moves % d.guardInterval === 0) {
        stepGuard(now);
      }
      syncHud();
    },
    [endRun, stepGuard, syncHud],
  );

  const startMove = useCallback(
    (dx: number, dy: number): void => {
      const g = gameRef.current;
      const d = g.dungeon;
      if (!d || g.phase !== 'playing' || g.animStart > 0) return;
      const nx = g.player.x + dx;
      const ny = g.player.y + dy;
      if (nx < 0 || ny < 0 || nx >= d.size || ny >= d.size) return;
      const tile = d.tiles[ny] ? d.tiles[ny]?.[nx] : undefined;
      if (tile === undefined || tile === 'wall') return;
      if (g.startedAt === null) g.startedAt = performance.now();
      g.playerFrom = g.player;
      g.playerTo = { x: nx, y: ny };
      g.animStart = performance.now();
      g.moves += 1;
      g.visited.push({ x: nx, y: ny });
      syncHud();
    },
    [syncHud],
  );

  const step = useCallback(
    (now: number): void => {
      const g = gameRef.current;
      const dt = Math.min(100, Math.max(0, now - lastStepRef.current));
      lastStepRef.current = now;
      if (g.animStart > 0 && now - g.animStart >= ANIM_MS) {
        arrive(now);
      }
      if (g.guardAnimStart > 0 && now - g.guardAnimStart >= ANIM_MS) {
        g.guardPos = g.guardTo;
        g.guardAnimStart = 0;
        if (
          g.phase === 'playing' &&
          g.guardPos.x === g.playerTo.x &&
          g.guardPos.y === g.playerTo.y
        ) {
          endRun(false, now);
        }
      }
      g.particles = g.particles
        .map((p) => ({
          ...p,
          x: p.x + (p.vx * dt) / 1000,
          y: p.y + (p.vy * dt) / 1000,
          life: p.life - dt,
        }))
        .filter((p) => p.life > 0);
      g.flash = Math.max(0, g.flash - dt / 400);
    },
    [arrive, endRun],
  );

  useEffect(() => {
    stepRef.current = step;
  });

  // Render loop: advance the game and redraw the canvas every frame.
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      const g = gameRef.current;
      const canvas = canvasRef.current;
      if (g.dungeon && canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          stepRef.current(now);
          const t =
            g.animStart > 0
              ? Math.min(1, (now - g.animStart) / ANIM_MS)
              : 1;
          const ease = t * (2 - t);
          const gt =
            g.guardAnimStart > 0
              ? Math.min(1, (now - g.guardAnimStart) / ANIM_MS)
              : 1;
          const gease = gt * (2 - gt);
          const view: RenderView = {
            player: {
              x: g.playerFrom.x + (g.playerTo.x - g.playerFrom.x) * ease,
              y: g.playerFrom.y + (g.playerTo.y - g.playerFrom.y) * ease,
            },
            guard: {
              x: g.guardFrom.x + (g.guardTo.x - g.guardFrom.x) * gease,
              y: g.guardFrom.y + (g.guardTo.y - g.guardFrom.y) * gease,
            },
            collectedGems: g.collected,
            sprungTraps: g.sprung,
            particles: g.particles,
            flash: g.flash,
            time: now,
          };
          const cssSize = canvas.clientWidth;
          drawDungeon(
            ctx,
            cssSize,
            window.devicePixelRatio || 1,
            g.dungeon,
            view,
          );
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Canvas sizing: square, capped, devicePixelRatio-aware.
  useEffect(() => {
    const resize = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      const w = Math.min(wrap.clientWidth, 460);
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${w}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(w * dpr);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  // HUD clock while playing.
  useEffect(() => {
    if (hud.phase !== 'playing') return;
    const id = window.setInterval(() => syncHud(), 250);
    return () => window.clearInterval(id);
  }, [hud.phase, syncHud]);

  // Keyboard controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'arrowup' || key === 'w') {
        e.preventDefault();
        startMove(0, -1);
      } else if (key === 'arrowdown' || key === 's') {
        e.preventDefault();
        startMove(0, 1);
      } else if (key === 'arrowleft' || key === 'a') {
        e.preventDefault();
        startMove(-1, 0);
      } else if (key === 'arrowright' || key === 'd') {
        e.preventDefault();
        startMove(1, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startMove]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    pointerRef.current = { x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 24) {
      if (Math.abs(dx) > Math.abs(dy)) {
        startMove(dx > 0 ? 1 : -1, 0);
      } else {
        startMove(0, dy > 0 ? 1 : -1);
      }
      return;
    }
    const canvas = canvasRef.current;
    const g = gameRef.current;
    if (!canvas || !g.dungeon) return;
    const rect = canvas.getBoundingClientRect();
    const tx = Math.floor(
      ((e.clientX - rect.left) / rect.width) * g.dungeon.size,
    );
    const ty = Math.floor(
      ((e.clientY - rect.top) / rect.height) * g.dungeon.size,
    );
    const ddx = tx - g.playerTo.x;
    const ddy = ty - g.playerTo.y;
    if (Math.abs(ddx) + Math.abs(ddy) === 1) {
      startMove(ddx, ddy);
    }
  };

  const beginRun = (): void => {
    const g = gameRef.current;
    if (!g.dungeon || g.phase !== 'ready') return;
    g.phase = 'playing';
    syncHud();
  };

  const playAgain = (): void => {
    const d = gameRef.current.dungeon;
    gameRef.current = freshGame(d);
    setResult(null);
    syncHud();
  };

  const shareResult = async (): Promise<void> => {
    const g = gameRef.current;
    const d = g.dungeon;
    if (!d || !result) return;
    const text = buildShareCard(
      d.date,
      {
        moves: result.moves,
        gems: result.gems,
        timeMs: result.timeMs,
        won: result.won,
        score: result.score,
      },
      result.streak,
      g.visited,
      d,
    );
    try {
      await navigator.clipboard.writeText(text);
      showToast('Result copied — paste it in the comments!');
    } catch {
      showToast('Copy failed — long-press to copy instead');
    }
  };

  const hearts = '❤️'.repeat(Math.max(0, hud.hearts));

  return (
    <div className="flex min-h-screen flex-col items-center bg-[#171208] px-3 py-4 text-[#f5e6c8]">
      <div className="flex w-full max-w-[480px] flex-col gap-3">
        <header className="flex items-baseline justify-between">
          <h1 className="text-2xl font-bold text-[#f5b942]">🕯️ Daily Delve</h1>
          <span className="text-xs text-[#c9b48a]">
            {init ? init.date : 'loading…'}
          </span>
        </header>

        {loadError && (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-[#2b2118] p-4">
            <p className="text-sm text-red-300">{loadError}</p>
            <button
              className="cursor-pointer rounded-full bg-[#f5b942] px-4 py-2 text-sm font-bold text-[#171208]"
              onClick={() => loadInit()}
            >
              Retry
            </button>
          </div>
        )}

        {!loadError && (
          <>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-[#2b2118] px-1 py-2">
                <div className="text-sm leading-none">💎</div>
                <div className="mt-1 text-sm font-bold">
                  {hud.gems}/{hud.gemTotal}
                </div>
              </div>
              <div className="rounded-xl bg-[#2b2118] px-1 py-2">
                <div className="text-sm leading-none">❤️</div>
                <div className="mt-1 text-sm font-bold">
                  {hearts || '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[#2b2118] px-1 py-2">
                <div className="text-sm leading-none">👣</div>
                <div className="mt-1 text-sm font-bold">{hud.moves}</div>
              </div>
              <div className="rounded-xl bg-[#2b2118] px-1 py-2">
                <div className="text-sm leading-none">⏱️</div>
                <div className="mt-1 text-sm font-bold">
                  {formatTime(hud.timeMs)}
                </div>
              </div>
            </div>

            <div ref={wrapRef} className="relative w-full">
              <canvas
                ref={canvasRef}
                className="block rounded-xl"
                style={{ touchAction: 'none' }}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerCancel={() => {
                  pointerRef.current = null;
                }}
              />
              {hud.phase === 'ready' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-black/70 p-4 text-center">
                  <p className="text-lg font-bold">Today’s dungeon awaits</p>
                  <p className="text-sm text-[#c9b48a]">
                    💎 Grab gems (+100) · 🪤 Traps cost a heart · 👮 The
                    guard patrols the middle row — if it catches you, the run
                    is over · 🚪 Reach the exit (+500)
                  </p>
                  <p className="text-xs text-[#c9b48a]">
                    Tap an adjacent tile, swipe, or use arrow keys / WASD.
                  </p>
                  <button
                    className="cursor-pointer rounded-full bg-[#f5b942] px-6 py-2.5 text-base font-bold text-[#171208] hover:bg-[#ffd34d]"
                    onClick={beginRun}
                  >
                    Start delving
                  </button>
                </div>
              )}
            </div>

            {hud.phase === 'playing' && (
              <div className="mx-auto grid w-[180px] grid-cols-3 gap-1.5">
                <span />
                <button
                  className="cursor-pointer rounded-lg bg-[#2b2118] py-2 text-lg text-[#f5b942] active:bg-[#3a2b18]"
                  onClick={() => startMove(0, -1)}
                  aria-label="Move up"
                >
                  ▲
                </button>
                <span />
                <button
                  className="cursor-pointer rounded-lg bg-[#2b2118] py-2 text-lg text-[#f5b942] active:bg-[#3a2b18]"
                  onClick={() => startMove(-1, 0)}
                  aria-label="Move left"
                >
                  ◀
                </button>
                <button
                  className="cursor-pointer rounded-lg bg-[#2b2118] py-2 text-lg text-[#f5b942] active:bg-[#3a2b18]"
                  onClick={() => startMove(0, 1)}
                  aria-label="Move down"
                >
                  ▼
                </button>
                <button
                  className="cursor-pointer rounded-lg bg-[#2b2118] py-2 text-lg text-[#f5b942] active:bg-[#3a2b18]"
                  onClick={() => startMove(1, 0)}
                  aria-label="Move right"
                >
                  ▶
                </button>
              </div>
            )}

            {result && (
              <div className="flex flex-col gap-3 rounded-xl bg-[#2b2118] p-4">
                <p className="text-center text-xl font-bold">
                  {result.won
                    ? '🏆 You cleared the dungeon!'
                    : '💀 Caught in the dark'}
                </p>
                <p className="text-center text-3xl font-bold text-[#f5b942]">
                  {result.score}
                </p>
                <div className="text-sm">
                  <div className="flex justify-between py-0.5">
                    <span>Gems ({result.gems} × 100)</span>
                    <span>+{result.breakdown.gemPoints}</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span>Exit bonus</span>
                    <span>+{result.breakdown.exitBonus}</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span>Time bonus</span>
                    <span>+{result.breakdown.timeBonus}</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span>Moves penalty ({result.moves} × 2)</span>
                    <span>−{result.breakdown.movesPenalty}</span>
                  </div>
                </div>
                <p className="text-center text-sm text-[#c9b48a]">
                  {result.submitted
                    ? `Saved! Best today: ${result.bestScore ?? result.score}` +
                      (result.rank ? ` · Rank #${result.rank}` : '') +
                      ` · 🔥 Streak ${result.streak}`
                    : 'Saving your score…'}
                </p>
                <div className="flex gap-2">
                  <button
                    className="flex-1 cursor-pointer rounded-full bg-[#f5b942] px-4 py-2.5 text-sm font-bold text-[#171208] hover:bg-[#ffd34d]"
                    onClick={() => void shareResult()}
                  >
                    Share result
                  </button>
                  <button
                    className="flex-1 cursor-pointer rounded-full bg-[#3a2b18] px-4 py-2.5 text-sm font-bold text-[#f5e6c8] hover:bg-[#4a3820]"
                    onClick={playAgain}
                  >
                    Play again
                  </button>
                </div>
                {leaderboard.length > 0 && (
                  <div>
                    <p className="text-xs font-bold tracking-wide text-[#c9b48a]">
                      TODAY’S LEADERBOARD
                    </p>
                    <ol className="mt-1 max-h-48 overflow-y-auto text-sm">
                      {leaderboard.map((entry) => (
                        <li
                          key={`${entry.rank}-${entry.username}`}
                          className={`flex justify-between rounded px-1 py-0.5 ${
                            init && entry.username === init.username
                              ? 'bg-[#f5b942]/20 font-bold'
                              : ''
                          }`}
                        >
                          <span>
                            {entry.rank}. {entry.username}
                          </span>
                          <span className="font-bold text-[#f5b942]">
                            {entry.score}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}

            {!result && leaderboard.length > 0 && (
              <div className="rounded-xl bg-[#2b2118] px-3 py-2">
                <p className="text-xs font-bold tracking-wide text-[#c9b48a]">
                  TODAY’S TOP 3
                </p>
                <ol className="mt-1 text-sm">
                  {leaderboard.slice(0, 3).map((entry) => (
                    <li
                      key={`${entry.rank}-${entry.username}`}
                      className="flex justify-between py-0.5"
                    >
                      <span>
                        {entry.rank}. {entry.username}
                      </span>
                      <span className="font-bold text-[#f5b942]">
                        {entry.score}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
