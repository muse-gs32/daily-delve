# Daily Delve

**A new dungeon every day, the same dungeon for everyone.** Daily Delve is a
small daily puzzle game that lives inside a Reddit post. Each day it builds a
fresh 9×9 dungeon from that day's date, so every player in the community
faces the exact same maze, the same traps, and the same patrolling guard.
Play it in under a minute, compare your score with the day's leaderboard,
and come back tomorrow for a new dungeon.

## Who it is for

Anyone who likes a quick daily puzzle. There is nothing to install and
nothing to pay for: if you can see the post in your feed, you can play.
Scores, streaks, and the leaderboard are all part of the game, so it works
best in a community where people enjoy comparing results and talking about
the day's dungeon in the comments.

## How to play

1. **Tap "Tap to Play"** on the post in your feed. The game opens right
   there on Reddit.
2. **Move through the dungeon** to reach the glowing exit. Tap a square
   next to you, swipe, or use the arrow keys / WASD on a keyboard.
3. **Collect gems** along the way. Each gem is worth 100 points.
4. **Watch out for traps and the guard.** Stepping on a trap costs you a
   heart. The guard patrols the middle row — if it catches you, the run
   ends, but your best score for the day is kept.
5. **Reach the exit to finish.** Your score is gems × 100, plus a bonus
   for finishing and for finishing fast, minus a small penalty for each
   move you took.
6. **Play again as much as you like.** You get unlimited tries each day;
   only your best score counts.
7. **Check your streak and the leaderboard.** Playing on consecutive days
   builds a streak, and the top 10 scores of the day are shown on the
   leaderboard. After a run you can copy a short result card (moves,
   gems, score, streak) and paste it into the comments to share it.

The dungeon gets a little harder as the month goes on: more traps appear,
and the guard patrols faster later in the month.

## Important things to know

- **One dungeon per day.** The dungeon changes at midnight UTC. Your score,
  streak, and leaderboard are all tied to that day's dungeon.
- **Everyone plays the same dungeon.** Because the maze is generated from
  the date, there is no advantage to playing earlier or later in the day.
- **Scores are checked on the server.** When you finish a run, the server
  rebuilds that day's dungeon and checks that your result is actually
  possible before it counts. Impossible scores are rejected.
- **Your data stays minimal.** The game stores only your Reddit user ID,
  your best score for the day, your streak, and your place on the daily
  leaderboard. Daily leaderboards are kept for 3 days and then removed.
  There are no ads, no purchases, and no chat or messaging inside the game.
- **It is free.** There is nothing to buy, and no account or sign-up
  beyond your Reddit account.

## For moderators: how to run it in your subreddit

- **Install the app** on your subreddit from its app listing. As soon as
  it is installed, it creates the first Daily Delve post for you
  automatically.
- **Create a new daily post** any time from the subreddit menu: choose
  "Create a new post" (labelled "Daily Delve"). Only moderators see this
  menu item. Each post is that day's dungeon; players open it from the
  feed and play inline.
- **No configuration is needed.** There are no settings to fill in and
  nothing to schedule — the dungeon, scoring, streaks, and leaderboard
  are all handled by the app itself.
- **Posting cadence:** one post per day is the intended rhythm, since the
  dungeon is the same all day. Older posts keep working, but their
  leaderboard belongs to the day they were played.

## For developers: build and deploy

You only need this section if you want to run or change the code yourself.

- **Requirements:** Node.js 24 or newer.
- **Install:** `npm install`
- **Playtest on Reddit:** `npm run dev`
- **Build:** `npm run build`
- **Upload a new version:** `npm run deploy` (runs the type check and
  linter first, then uploads)
- **Submit for review:** `npm run launch` (uploads, then publishes)
- **Check types and lint:** `npm run test:types` and `npm run lint`

The app is built with Devvit Web, React, Vite, and Tailwind on the front
end, and a Hono server with Redis on the back end. The dungeon generator
and scoring rules live in `src/shared/dungeon.ts`, so the client and the
server always agree on what a valid run looks like.

## Support

Questions or problems? Post in r/Devvit or on the hackathon discussion
forum for Reddit's Game of the Day. Daily Delve was built for that
hackathon; the submission deadline is December 9, 2026.
