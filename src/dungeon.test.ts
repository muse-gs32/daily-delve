// Unit tests for the deterministic dungeon generator.
//
// NOTE: this file lives at src/ (not src/shared/) on purpose. It imports
// the shared module with an explicit `.ts` extension, which Node's type
// stripping requires — but `tsc --build` (Bundler resolution, no
// allowImportingTsExtensions) rejects `.ts` extension imports, so the test
// must stay outside every tsconfig include. It is still picked up by
// `npm run test:unit` (`node --test "src/**/*.test.ts"`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  computeScore,
  dayOfMonth,
  generateDungeon,
  pathLength,
  validateRun,
} from './shared/dungeon.ts';

test('same date produces an identical dungeon', () => {
  const a = generateDungeon('2026-11-29');
  const b = generateDungeon('2026-11-29');
  assert.deepEqual(a, b);
});

test('different dates produce different dungeons', () => {
  const a = generateDungeon('2026-11-29');
  const b = generateDungeon('2026-12-15');
  assert.notEqual(a.seed, b.seed);
  assert.notDeepEqual(a.tiles, b.tiles);
});

test('dungeon is solvable and every gem is reachable', () => {
  for (const date of ['2026-11-29', '2026-12-01', '2026-12-31', '2027-01-05']) {
    const dungeon = generateDungeon(date);
    assert.ok(
      dungeon.shortestPath > 0,
      `${date}: exit must be reachable, got ${dungeon.shortestPath}`,
    );
    assert.equal(
      pathLength(dungeon.tiles, dungeon.playerStart, dungeon.exit),
      dungeon.shortestPath,
    );
    let gems = 0;
    for (let y = 0; y < dungeon.size; y++) {
      for (let x = 0; x < dungeon.size; x++) {
        if (dungeon.tiles[y]?.[x] === 'gem') {
          gems += 1;
          assert.ok(
            pathLength(dungeon.tiles, dungeon.playerStart, { x, y }) >= 0,
            `${date}: gem at (${x},${y}) must be reachable`,
          );
        }
      }
    }
    assert.equal(gems, dungeon.gemCount);
    assert.ok(dungeon.gemCount > 0, `${date}: dungeon should have gems`);
  }
});

test('difficulty ramps with the day of the month', () => {
  const early = generateDungeon('2026-12-01');
  const late = generateDungeon('2026-12-31');
  assert.ok(late.trapCount > early.trapCount);
  assert.ok(late.guardInterval <= early.guardInterval);
  assert.equal(early.guardInterval, 3);
  assert.equal(late.guardInterval, 1);
  // Guard patrols a clear row of walkable tiles (gems/traps may sit on
  // it, but never walls).
  for (const cell of late.guardPath) {
    assert.notEqual(late.tiles[cell.y]?.[cell.x], 'wall');
  }
});

test('score formula and server validation', () => {
  const dungeon = generateDungeon('2026-11-29');
  const legit = {
    moves: dungeon.shortestPath,
    gems: dungeon.gemCount,
    timeMs: 30_000,
    won: true,
    score: 0,
  };
  legit.score = computeScore(legit);
  const ok = validateRun(dungeon, legit);
  assert.equal(ok.valid, true);

  // More gems than the dungeon contains.
  assert.equal(
    validateRun(dungeon, { ...legit, gems: dungeon.gemCount + 1 }).valid,
    false,
  );
  // Score that does not match the formula.
  assert.equal(
    validateRun(dungeon, { ...legit, score: legit.score + 1 }).valid,
    false,
  );
  // A win in fewer moves than the shortest path.
  assert.equal(
    validateRun(dungeon, {
      ...legit,
      moves: dungeon.shortestPath - 1,
      score: computeScore({ ...legit, moves: dungeon.shortestPath - 1 }),
    }).valid,
    false,
  );
  // An impossibly fast win.
  assert.equal(
    validateRun(dungeon, { ...legit, timeMs: 10 }).valid,
    false,
  );
});

test('date helpers', () => {
  assert.equal(dayOfMonth('2026-11-29'), 29);
  assert.equal(addDays('2026-11-29', 1), '2026-11-30');
  assert.equal(addDays('2026-11-30', -1), '2026-11-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
