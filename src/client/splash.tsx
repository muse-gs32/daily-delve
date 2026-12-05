import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { useCallback, useEffect, useState } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { InitResponse } from '../shared/api';
import { isInitResponse } from '../shared/api';

type SplashState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: InitResponse };

export const Splash = () => {
  const [state, setState] = useState<SplashState>({ status: 'loading' });

  // All state updates happen inside fetch callbacks (never synchronously
  // in the effect body), which keeps React's effect rules happy.
  const load = useCallback((): void => {
    fetch('/api/init')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: unknown) => {
        if (!isInitResponse(data)) throw new Error('Unexpected response');
        setState({ status: 'ready', data });
      })
      .catch((err: unknown) => {
        setState({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Could not load today’s dungeon',
        });
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const top3 =
    state.status === 'ready' ? state.data.leaderboard.slice(0, 3) : [];

  return (
    <div className="flex relative flex-col justify-center items-center min-h-screen gap-3 bg-[#171208] px-4 py-6 text-[#f5e6c8]">
      <div className="flex flex-col items-center gap-1">
        <div className="text-4xl leading-none">🕯️</div>
        <h1 className="text-3xl font-bold tracking-wide text-[#f5b942]">
          Daily Delve
        </h1>
        <p className="text-sm text-[#c9b48a]">
          {state.status === 'ready'
            ? `Today’s dungeon · ${state.data.date}`
            : 'A new dungeon every day'}
        </p>
      </div>

      {state.status === 'loading' && (
        <p className="text-sm text-[#c9b48a]">Lighting the torches…</p>
      )}

      {state.status === 'error' && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-sm text-red-300">{state.message}</p>
          <button
            className="rounded-full bg-[#f5b942] px-4 py-2 text-sm font-bold text-[#171208] cursor-pointer"
            onClick={() => {
              setState({ status: 'loading' });
              load();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <div className="flex w-full max-w-[340px] flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#2b2118] px-2 py-2">
              <div className="text-lg leading-none">🔥</div>
              <div className="mt-1 text-base font-bold">
                {state.data.streak}
              </div>
              <div className="text-[11px] text-[#c9b48a]">day streak</div>
            </div>
            <div className="rounded-xl bg-[#2b2118] px-2 py-2">
              <div className="text-lg leading-none">🏆</div>
              <div className="mt-1 text-base font-bold">
                {state.data.bestScore ?? '—'}
              </div>
              <div className="text-[11px] text-[#c9b48a]">
                {state.data.playedToday ? 'your best today' : 'not played yet'}
              </div>
            </div>
            <div className="rounded-xl bg-[#2b2118] px-2 py-2">
              <div className="text-lg leading-none">👥</div>
              <div className="mt-1 text-base font-bold">
                {state.data.playersToday}
              </div>
              <div className="text-[11px] text-[#c9b48a]">delvers today</div>
            </div>
          </div>

          <div className="rounded-xl bg-[#2b2118] px-3 py-2">
            <div className="text-xs font-bold tracking-wide text-[#c9b48a]">
              TODAY’S TOP 3
            </div>
            {top3.length === 0 ? (
              <p className="mt-1 text-sm">
                No scores yet — be the first to clear it.
              </p>
            ) : (
              <ol className="mt-1 text-sm">
                {top3.map((entry) => (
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
            )}
          </div>

          <p className="text-center text-xs text-[#c9b48a]">
            💎 +100 &nbsp;·&nbsp; 🪤 −1 ❤️ &nbsp;·&nbsp; 👮 caught = run over
            &nbsp;·&nbsp; 🚪 exit +500
          </p>
        </div>
      )}

      <button
        className="mt-1 flex items-center justify-center rounded-full bg-[#f5b942] px-8 py-3 text-base font-bold text-[#171208] cursor-pointer transition-colors hover:bg-[#ffd34d]"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        {state.status === 'ready' && state.data.playedToday
          ? 'Tap to Play Again'
          : 'Tap to Play'}
      </button>

      <p className="text-xs text-[#8a7a5c]">
        {context.username
          ? `Hey u/${context.username} — same dungeon for everyone today.`
          : 'Same dungeon for everyone today.'}
      </p>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>,
);
