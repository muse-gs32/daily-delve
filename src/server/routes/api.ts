import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import {
  addDays,
  generateDungeon,
  todayDateString,
  validateRun,
} from '../../shared/dungeon';
import type {
  InitResponse,
  LeaderboardEntry,
  ScoreRequest,
  ScoreResponse,
} from '../../shared/api';

type ErrorResponse = {
  status: 'error';
  message: string;
};

type StreakData = {
  count: number;
  lastDate: string;
};

// Daily boards are only relevant for a few days; expire them so Redis
// does not grow without bound.
const DAILY_TTL_SECONDS = 3 * 24 * 60 * 60;
const LEADERBOARD_LIMIT = 10;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isScoreRequest = (value: unknown): value is ScoreRequest => {
  if (!isRecord(value)) return false;
  return (
    typeof value.moves === 'number' &&
    typeof value.gems === 'number' &&
    typeof value.timeMs === 'number' &&
    typeof value.won === 'boolean' &&
    typeof value.score === 'number'
  );
};

const parseStreak = (raw: string | undefined): StreakData => {
  if (!raw) return { count: 0, lastDate: '' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      typeof parsed.count === 'number' &&
      typeof parsed.lastDate === 'string'
    ) {
      return { count: parsed.count, lastDate: parsed.lastDate };
    }
  } catch {
    // Corrupt streak data: start fresh.
  }
  return { count: 0, lastDate: '' };
};

const leaderboardKey = (date: string): string => `delve:lb:${date}`;

const readLeaderboard = async (
  date: string,
  limit: number,
): Promise<LeaderboardEntry[]> => {
  const rows = await redis.zRange(leaderboardKey(date), 0, limit - 1, {
    reverse: true,
    by: 'rank',
  });
  const names =
    rows.length > 0
      ? await redis.hMGet(
          'delve:names',
          rows.map((row) => row.member),
        )
      : [];
  return rows.map((row, i) => ({
    username: names[i] ?? row.member,
    score: row.score,
    rank: i + 1,
  }));
};

const readRank = async (
  date: string,
  userId: string,
): Promise<number | null> => {
  const rows = await redis.zRange(leaderboardKey(date), 0, -1, {
    reverse: true,
    by: 'rank',
  });
  const index = rows.findIndex((row) => row.member === userId);
  return index >= 0 ? index + 1 : null;
};

const readUsername = async (): Promise<string | null> => {
  if (context.username) return context.username;
  try {
    return (await reddit.getCurrentUsername()) ?? null;
  } catch {
    return null;
  }
};

export const api = new Hono();

api.get('/init', async (c) => {
  const { postId, userId } = context;

  if (!postId) {
    console.error('API Init Error: postId not found in devvit context');
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required but missing from context',
      },
      400,
    );
  }

  try {
    const date = todayDateString();
    const dungeon = generateDungeon(date);
    const [username, leaderboard, playersToday] = await Promise.all([
      readUsername(),
      readLeaderboard(date, LEADERBOARD_LIMIT),
      redis.zCard(leaderboardKey(date)),
    ]);

    let playedToday = false;
    let bestScore: number | null = null;
    let streak = 0;
    if (userId) {
      const bestRaw = await redis.get(`delve:best:${userId}:${date}`);
      if (bestRaw !== undefined) {
        playedToday = true;
        bestScore = parseInt(bestRaw, 10);
      }
      streak = parseStreak(await redis.get(`delve:streak:${userId}`)).count;
    }

    return c.json<InitResponse>({
      type: 'init',
      date,
      seed: dungeon.seed,
      username,
      playedToday,
      bestScore,
      streak,
      leaderboard,
      playersToday,
    });
  } catch (error) {
    console.error(`API Init Error for post ${postId}:`, error);
    let errorMessage = 'Unknown error during initialization';
    if (error instanceof Error) {
      errorMessage = `Initialization failed: ${error.message}`;
    }
    return c.json<ErrorResponse>(
      { status: 'error', message: errorMessage },
      400,
    );
  }
});

api.post('/score', async (c) => {
  const { postId, userId } = context;

  if (!postId) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required',
      },
      400,
    );
  }
  if (!userId) {
    return c.json<ScoreResponse>(
      {
        type: 'score',
        accepted: false,
        bestScore: 0,
        rank: null,
        streak: 0,
        reason: 'Log in to Reddit to save your score',
      },
      401,
    );
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json<ScoreResponse>(
      {
        type: 'score',
        accepted: false,
        bestScore: 0,
        rank: null,
        streak: 0,
        reason: 'Invalid request body',
      },
      400,
    );
  }
  if (!isScoreRequest(body)) {
    return c.json<ScoreResponse>(
      {
        type: 'score',
        accepted: false,
        bestScore: 0,
        rank: null,
        streak: 0,
        reason: 'Invalid score payload',
      },
      400,
    );
  }

  try {
    const date = todayDateString();
    const dungeon = generateDungeon(date);
    const validation = validateRun(dungeon, body);
    if (!validation.valid) {
      return c.json<ScoreResponse>(
        {
          type: 'score',
          accepted: false,
          bestScore: 0,
          rank: null,
          streak: 0,
          reason: validation.reason,
        },
        400,
      );
    }

    const username = await readUsername();
    if (username) {
      await redis.hSet('delve:names', { [userId]: username });
    }

    // Best score of the day (unlimited retries, best counts).
    const bestKey = `delve:best:${userId}:${date}`;
    const prevBestRaw = await redis.get(bestKey);
    const prevBest = prevBestRaw ? parseInt(prevBestRaw, 10) : 0;
    const bestScore = Math.max(prevBest, validation.score);
    await redis.set(bestKey, String(bestScore));
    await redis.expire(bestKey, DAILY_TTL_SECONDS);

    await redis.zAdd(leaderboardKey(date), {
      member: userId,
      score: bestScore,
    });
    await redis.expire(leaderboardKey(date), DAILY_TTL_SECONDS);

    // Streak: consecutive days played. Only the first valid run of the
    // day moves it; a gap resets it to 1.
    const streakKey = `delve:streak:${userId}`;
    const streak = parseStreak(await redis.get(streakKey));
    let newCount: number;
    if (streak.lastDate === date) {
      newCount = streak.count;
    } else if (streak.lastDate === addDays(date, -1)) {
      newCount = streak.count + 1;
    } else {
      newCount = 1;
    }
    await redis.set(
      streakKey,
      JSON.stringify({ count: newCount, lastDate: date }),
    );

    const rank = await readRank(date, userId);
    return c.json<ScoreResponse>({
      type: 'score',
      accepted: true,
      bestScore,
      rank,
      streak: newCount,
      reason: undefined,
    });
  } catch (error) {
    console.error(`API Score Error for post ${postId}:`, error);
    let errorMessage = 'Unknown error while saving the score';
    if (error instanceof Error) {
      errorMessage = `Saving the score failed: ${error.message}`;
    }
    return c.json<ErrorResponse>(
      { status: 'error', message: errorMessage },
      400,
    );
  }
});
