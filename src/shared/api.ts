export type LeaderboardEntry = {
  username: string;
  score: number;
  rank: number;
};

export type InitResponse = {
  type: 'init';
  date: string;
  seed: number;
  username: string | null;
  playedToday: boolean;
  bestScore: number | null;
  streak: number;
  leaderboard: LeaderboardEntry[];
  playersToday: number;
};

export type ScoreRequest = {
  moves: number;
  gems: number;
  timeMs: number;
  won: boolean;
  score: number;
};

export type ScoreResponse = {
  type: 'score';
  accepted: boolean;
  bestScore: number;
  rank: number | null;
  streak: number;
  reason: string | undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Runtime guard for fetch responses, so clients never cast JSON. */
export const isInitResponse = (value: unknown): value is InitResponse => {
  if (!isRecord(value)) return false;
  return (
    value.type === 'init' &&
    typeof value.date === 'string' &&
    typeof value.seed === 'number' &&
    (value.username === null || typeof value.username === 'string') &&
    typeof value.playedToday === 'boolean' &&
    (value.bestScore === null || typeof value.bestScore === 'number') &&
    typeof value.streak === 'number' &&
    Array.isArray(value.leaderboard) &&
    typeof value.playersToday === 'number'
  );
};

/** Runtime guard for fetch responses, so clients never cast JSON. */
export const isScoreResponse = (value: unknown): value is ScoreResponse => {
  if (!isRecord(value)) return false;
  return (
    value.type === 'score' &&
    typeof value.accepted === 'boolean' &&
    typeof value.bestScore === 'number' &&
    (value.rank === null || typeof value.rank === 'number') &&
    typeof value.streak === 'number' &&
    (value.reason === undefined || typeof value.reason === 'string')
  );
};
