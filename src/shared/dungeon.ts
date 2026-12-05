// Seeded RNG + deterministic daily dungeon generator for Daily Delve.
//
// Everything in this file is pure and deterministic: the same UTC date
// string always produces the same dungeon, on the client and on the server.
// The client regenerates the dungeon locally from the date; the server
// regenerates it to validate submitted scores.
//
// NOTE: this module intentionally has no relative imports. The unit test
// runs under `node --experimental-strip-types`, which cannot resolve
// extensionless relative imports, while `tsc --build` (Bundler resolution)
// forbids `.ts` extension imports — so shared code the test touches must
// live in this single file.

export type Tile = 'wall' | 'floor' | 'gem' | 'trap' | 'exit';

export type Pos = { x: number; y: number };

export type Dungeon = {
  date: string;
  seed: number;
  size: number;
  tiles: Tile[][];
  playerStart: Pos;
  exit: Pos;
  guardPath: Pos[];
  guardInterval: number;
  gemCount: number;
  trapCount: number;
  shortestPath: number;
};

export type RunInput = {
  moves: number;
  gems: number;
  timeMs: number;
  won: boolean;
  score: number;
};

export type ScoreBreakdown = {
  gemPoints: number;
  exitBonus: number;
  timeBonus: number;
  movesPenalty: number;
  total: number;
};

export type ValidationResult = {
  valid: boolean;
  reason: string | undefined;
  score: number;
};

const SIZE = 9;
const GEM_TARGET = 5;
const EXIT_BONUS = 500;
const MAX_TIME_BONUS = 300;
const TIME_BONUS_PER_SECOND = 5;
const MOVE_PENALTY = 2;

const DIRS: Pos[] = [
  { x: 0, y: -1 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
];

/** mulberry32: small fast seeded PRNG. Returns a function yielding [0, 1). */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** FNV-1a hash of a string to a uint32 seed. */
export const hashSeed = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** UTC date string (YYYY-MM-DD) for a Date, defaulting to now. */
export const todayDateString = (now: Date = new Date()): string =>
  now.toISOString().slice(0, 10);

/** Day of the month (1-31) for a YYYY-MM-DD date string. */
export const dayOfMonth = (date: string): number => Number(date.slice(8, 10));

/** YYYY-MM-DD string `days` after (or before, if negative) `date`. */
export const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Shortest walkable path length between two tiles, or -1 if unreachable. */
export const pathLength = (
  tiles: Tile[][],
  from: Pos,
  to: Pos,
): number => {
  const size = tiles.length;
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue: { pos: Pos; dist: number }[] = [{ pos: from, dist: 0 }];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (current.pos.x === to.x && current.pos.y === to.y) {
      return current.dist;
    }
    for (const d of DIRS) {
      const nx = current.pos.x + d.x;
      const ny = current.pos.y + d.y;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const row = tiles[ny];
      const tile = row ? row[nx] : undefined;
      if (tile === undefined || tile === 'wall') continue;
      const key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ pos: { x: nx, y: ny }, dist: current.dist + 1 });
    }
  }
  return -1;
};

/**
 * Generate the dungeon for a UTC date string.
 *
 * Layout: 9x9, border walls, player starts at (1,1), exit at (7,7).
 * The guard patrols row 4 back and forth. Difficulty ramps with the day
 * of the month: more traps and a faster guard later in the month.
 */
export const generateDungeon = (date: string): Dungeon => {
  const seed = hashSeed(`daily-delve:${date}`);
  const rng = mulberry32(seed);
  const day = dayOfMonth(date);
  const trapTarget = 4 + Math.floor((day - 1) / 5);
  const guardInterval = day <= 10 ? 3 : day <= 20 ? 2 : 1;

  const tiles: Tile[][] = [];
  for (let y = 0; y < SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < SIZE; x++) {
      row.push(
        x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1
          ? 'wall'
          : 'floor',
      );
    }
    tiles.push(row);
  }

  const playerStart: Pos = { x: 1, y: 1 };
  const exit: Pos = { x: SIZE - 2, y: SIZE - 2 };
  const guardPath: Pos[] = [];
  for (let x = 1; x <= SIZE - 2; x++) {
    guardPath.push({ x, y: 4 });
  }

  const setTile = (p: Pos, tile: Tile): void => {
    const row = tiles[p.y];
    if (row) row[p.x] = tile;
  };
  setTile(exit, 'exit');

  // Cells that must stay open: start, exit, their neighbours, and the
  // whole guard patrol row (the guard needs a clear corridor).
  const isReserved = (p: Pos): boolean =>
    (p.x === playerStart.x && p.y === playerStart.y) ||
    (p.x === exit.x && p.y === exit.y) ||
    p.y === 4 ||
    (p.x === 1 && p.y === 2) ||
    (p.x === 2 && p.y === 1) ||
    (p.x === SIZE - 2 && p.y === SIZE - 3) ||
    (p.x === SIZE - 3 && p.y === SIZE - 2);

  // Interior walls: each candidate is kept only if the exit stays
  // reachable from the start, so the dungeon is always solvable.
  let wallsToPlace = 8;
  let attempts = 0;
  while (wallsToPlace > 0 && attempts < 60) {
    attempts += 1;
    const p: Pos = {
      x: 1 + Math.floor(rng() * (SIZE - 2)),
      y: 1 + Math.floor(rng() * (SIZE - 2)),
    };
    if (isReserved(p)) continue;
    const row = tiles[p.y];
    if (!row || row[p.x] !== 'floor') continue;
    row[p.x] = 'wall';
    if (pathLength(tiles, playerStart, exit) < 0) {
      row[p.x] = 'floor';
      continue;
    }
    wallsToPlace -= 1;
  }

  const randomFloor = (exclude: Pos[]): Pos | undefined => {
    const floors: Pos[] = [];
    for (let y = 1; y < SIZE - 1; y++) {
      for (let x = 1; x < SIZE - 1; x++) {
        const tile = tiles[y] ? tiles[y]?.[x] : undefined;
        if (tile !== 'floor') continue;
        if (exclude.some((e) => e.x === x && e.y === y)) continue;
        floors.push({ x, y });
      }
    }
    if (floors.length === 0) return undefined;
    return floors[Math.floor(rng() * floors.length)];
  };

  // Gems: only on floor reachable from the start, so every gem is
  // collectable in principle. A few tries per slot; unreachable
  // candidates are skipped and the slot is retried.
  const placedGems: Pos[] = [];
  for (let i = 0; i < GEM_TARGET; i++) {
    let placed = false;
    for (let tries = 0; tries < 5 && !placed; tries++) {
      const p = randomFloor([playerStart, exit, ...placedGems]);
      if (!p) break;
      if (pathLength(tiles, playerStart, p) < 0) continue;
      setTile(p, 'gem');
      placedGems.push(p);
      placed = true;
    }
  }

  // Traps: any remaining floor; unreachable traps are harmless decoration.
  const placedTraps: Pos[] = [];
  for (let i = 0; i < trapTarget; i++) {
    const p = randomFloor([
      playerStart,
      exit,
      ...placedGems,
      ...placedTraps,
    ]);
    if (!p) break;
    setTile(p, 'trap');
    placedTraps.push(p);
  }

  return {
    date,
    seed,
    size: SIZE,
    tiles,
    playerStart,
    exit,
    guardPath,
    guardInterval,
    gemCount: placedGems.length,
    trapCount: placedTraps.length,
    shortestPath: pathLength(tiles, playerStart, exit),
  };
};

/**
 * Score formula: gems x 100 + exit bonus + time bonus - moves penalty.
 * Time bonus only counts on a win and decays 5 points per second.
 */
export const computeScore = (run: Omit<RunInput, 'score'>): number => {
  const timeBonus = run.won
    ? Math.max(
        0,
        MAX_TIME_BONUS - Math.floor(run.timeMs / 1000) * TIME_BONUS_PER_SECOND,
      )
    : 0;
  return Math.max(
    0,
    run.gems * 100 +
      (run.won ? EXIT_BONUS : 0) +
      timeBonus -
      run.moves * MOVE_PENALTY,
  );
};

export const scoreBreakdown = (run: Omit<RunInput, 'score'>): ScoreBreakdown => {
  const timeBonus = run.won
    ? Math.max(
        0,
        MAX_TIME_BONUS - Math.floor(run.timeMs / 1000) * TIME_BONUS_PER_SECOND,
      )
    : 0;
  return {
    gemPoints: run.gems * 100,
    exitBonus: run.won ? EXIT_BONUS : 0,
    timeBonus,
    movesPenalty: run.moves * MOVE_PENALTY,
    total: computeScore(run),
  };
};

/**
 * Server-side validation: the submitted score must match the formula
 * exactly, and the run must be physically possible in this dungeon
 * (gems within the dungeon's total, a win in no fewer moves than the
 * shortest path, no impossibly fast finish).
 */
export const validateRun = (
  dungeon: Dungeon,
  run: RunInput,
): ValidationResult => {
  const expected = computeScore(run);
  if (run.score !== expected) {
    return {
      valid: false,
      reason: `score mismatch: got ${run.score}, expected ${expected}`,
      score: expected,
    };
  }
  if (!Number.isInteger(run.moves) || run.moves < 0 || run.moves > 1000) {
    return { valid: false, reason: 'moves out of range', score: expected };
  }
  if (
    !Number.isInteger(run.gems) ||
    run.gems < 0 ||
    run.gems > dungeon.gemCount
  ) {
    return {
      valid: false,
      reason: `gems out of range: got ${run.gems}, dungeon has ${dungeon.gemCount}`,
      score: expected,
    };
  }
  if (
    !Number.isInteger(run.timeMs) ||
    run.timeMs < 0 ||
    run.timeMs > 3_600_000
  ) {
    return { valid: false, reason: 'time out of range', score: expected };
  }
  if (run.won) {
    if (run.moves < dungeon.shortestPath) {
      return {
        valid: false,
        reason: `win in ${run.moves} moves, but the shortest path is ${dungeon.shortestPath}`,
        score: expected,
      };
    }
    if (run.timeMs < dungeon.shortestPath * 50) {
      return {
        valid: false,
        reason: 'finished impossibly fast',
        score: expected,
      };
    }
  }
  return { valid: true, reason: undefined, score: expected };
};

/** Emoji-map share card for pasting into the comments. */
export const buildShareCard = (
  date: string,
  run: Omit<RunInput, 'score'> & { score: number },
  streak: number,
  visited: Pos[],
  dungeon: Dungeon,
): string => {
  const lines: string[] = [];
  for (let y = 0; y < dungeon.size; y++) {
    let line = '';
    for (let x = 0; x < dungeon.size; x++) {
      const tile = dungeon.tiles[y] ? dungeon.tiles[y]?.[x] : undefined;
      const stepped = visited.some((p) => p.x === x && p.y === y);
      if (tile === 'wall') line += '🧱';
      else if (tile === 'exit') line += '🚪';
      else if (stepped) line += '👣';
      else if (tile === 'gem') line += '💎';
      else if (tile === 'trap') line += '🪤';
      else line += '⬛';
    }
    lines.push(line);
  }
  const status = run.won ? 'cleared' : 'caught';
  const seconds = Math.round(run.timeMs / 1000);
  return (
    `Daily Delve ${date} — ${status} in ${run.moves} moves, ` +
    `${run.gems} gems, ${seconds}s, score ${run.score}, streak ${streak}\n` +
    lines.join('\n')
  );
};
