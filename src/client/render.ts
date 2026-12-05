// Original canvas art for Daily Delve: a dark torch-lit dungeon in warm
// gold. Everything is drawn in code — no external assets.
import type { Dungeon } from '../shared/dungeon';

export type Particle = {
  x: number; // tile coordinates (float)
  y: number;
  vx: number; // tiles per second
  vy: number;
  life: number; // ms remaining
  maxLife: number;
  color: string;
  size: number; // fraction of a tile
};

export type RenderView = {
  player: { x: number; y: number };
  guard: { x: number; y: number };
  collectedGems: ReadonlySet<string>;
  sprungTraps: ReadonlySet<string>;
  particles: Particle[];
  flash: number; // 0..1 red damage flash
  time: number; // ms, drives idle animation
};

/** Deterministic per-tile shade variation, 0..1. */
const tileShade = (x: number, y: number): number => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

const drawGem = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  time: number,
  seed: number,
): void => {
  const pulse = 1 + 0.12 * Math.sin(time / 280 + seed);
  const rad = r * pulse;
  ctx.beginPath();
  ctx.moveTo(cx, cy - rad);
  ctx.lineTo(cx + rad * 0.7, cy);
  ctx.lineTo(cx, cy + rad);
  ctx.lineTo(cx - rad * 0.7, cy);
  ctx.closePath();
  ctx.fillStyle = '#ffd34d';
  ctx.fill();
  ctx.strokeStyle = '#b8860b';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - rad * 0.2, cy - rad * 0.25, rad * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fill();
};

const drawTrap = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  sprung: boolean,
): void => {
  ctx.beginPath();
  ctx.ellipse(cx, cy, t * 0.3, t * 0.22, 0, 0, Math.PI * 2);
  ctx.fillStyle = sprung ? 'rgba(18,11,8,0.7)' : '#120b08';
  ctx.fill();
  if (!sprung) {
    ctx.fillStyle = '#6b7280';
    for (let i = -1; i <= 1; i++) {
      const sx = cx + i * t * 0.14;
      ctx.beginPath();
      ctx.moveTo(sx - t * 0.05, cy + t * 0.1);
      ctx.lineTo(sx, cy - t * 0.14);
      ctx.lineTo(sx + t * 0.05, cy + t * 0.1);
      ctx.closePath();
      ctx.fill();
    }
  }
};

const drawGuard = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  time: number,
): void => {
  const bob = Math.sin(time / 200) * t * 0.03;
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, t * 0.9);
  glow.addColorStop(0, 'rgba(220,38,38,0.35)');
  glow.addColorStop(1, 'rgba(220,38,38,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - t, cy - t, t * 2, t * 2);

  // Hooded robe.
  ctx.beginPath();
  ctx.moveTo(cx, cy - t * 0.34 + bob);
  ctx.quadraticCurveTo(cx + t * 0.3, cy - t * 0.1 + bob, cx + t * 0.26, cy + t * 0.3);
  ctx.lineTo(cx - t * 0.26, cy + t * 0.3);
  ctx.quadraticCurveTo(cx - t * 0.3, cy - t * 0.1 + bob, cx, cy - t * 0.34 + bob);
  ctx.fillStyle = '#7f1d1d';
  ctx.fill();
  // Hood shadow + glowing eyes.
  ctx.beginPath();
  ctx.arc(cx, cy - t * 0.12 + bob, t * 0.17, 0, Math.PI * 2);
  ctx.fillStyle = '#450a0a';
  ctx.fill();
  ctx.fillStyle = '#fca5a5';
  ctx.beginPath();
  ctx.arc(cx - t * 0.06, cy - t * 0.13 + bob, t * 0.035, 0, Math.PI * 2);
  ctx.arc(cx + t * 0.06, cy - t * 0.13 + bob, t * 0.035, 0, Math.PI * 2);
  ctx.fill();
};

const drawPlayer = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
): void => {
  // Warm lamp glow.
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, t * 0.8);
  glow.addColorStop(0, 'rgba(255,190,80,0.4)');
  glow.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - t, cy - t, t * 2, t * 2);

  // Shadow.
  ctx.beginPath();
  ctx.ellipse(cx, cy + t * 0.3, t * 0.26, t * 0.1, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  // Body (tunic).
  ctx.beginPath();
  ctx.arc(cx, cy + t * 0.08, t * 0.26, 0, Math.PI * 2);
  ctx.fillStyle = '#c98a3d';
  ctx.fill();
  // Head.
  ctx.beginPath();
  ctx.arc(cx, cy - t * 0.14, t * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#f3c98a';
  ctx.fill();
  // Gold helmet.
  ctx.beginPath();
  ctx.arc(cx, cy - t * 0.16, t * 0.21, Math.PI, 0);
  ctx.fillStyle = '#f5b942';
  ctx.fill();
  ctx.fillRect(cx - t * 0.21, cy - t * 0.18, t * 0.42, t * 0.05);
  // Lamp dot on the helmet.
  ctx.beginPath();
  ctx.arc(cx, cy - t * 0.34, t * 0.05, 0, Math.PI * 2);
  ctx.fillStyle = '#fff7cc';
  ctx.fill();
};

export const drawDungeon = (
  ctx: CanvasRenderingContext2D,
  size: number,
  dpr: number,
  dungeon: Dungeon,
  view: RenderView,
): void => {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = dungeon.size;
  const t = size / n;

  ctx.fillStyle = '#0d0906';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const tile = dungeon.tiles[y] ? dungeon.tiles[y]?.[x] : undefined;
      if (tile === undefined) continue;
      const px = x * t;
      const py = y * t;
      if (tile === 'wall') {
        ctx.fillStyle = '#171009';
        ctx.fillRect(px, py, t, t);
        ctx.fillStyle = '#3a2b18';
        ctx.fillRect(px + 1, py + 1, t - 2, t * 0.28);
        ctx.fillStyle = '#0a0603';
        ctx.fillRect(px, py + t * 0.78, t, t * 0.22);
      } else {
        const shade = tileShade(x, y);
        ctx.fillStyle = (x + y) % 2 === 0 ? '#2b2118' : '#271e15';
        ctx.fillRect(px, py, t, t);
        ctx.fillStyle = `rgba(0,0,0,${0.05 + shade * 0.08})`;
        ctx.fillRect(px + t * 0.2, py + t * 0.3, t * 0.12, t * 0.12);
        ctx.fillRect(px + t * 0.65, py + t * 0.6, t * 0.1, t * 0.1);
      }
    }
  }

  // Exit: glowing golden doorway.
  const ex = dungeon.exit;
  const exCx = (ex.x + 0.5) * t;
  const exCy = (ex.y + 0.5) * t;
  const exitGlow = ctx.createRadialGradient(exCx, exCy, 2, exCx, exCy, t * 1.1);
  exitGlow.addColorStop(0, 'rgba(255,200,90,0.55)');
  exitGlow.addColorStop(1, 'rgba(255,200,90,0)');
  ctx.fillStyle = exitGlow;
  ctx.fillRect(exCx - t * 1.1, exCy - t * 1.1, t * 2.2, t * 2.2);
  ctx.fillStyle = '#7c4a12';
  roundRect(ctx, exCx - t * 0.26, exCy - t * 0.32, t * 0.52, t * 0.72, t * 0.2);
  ctx.fill();
  ctx.fillStyle = '#ffd97a';
  roundRect(ctx, exCx - t * 0.18, exCy - t * 0.24, t * 0.36, t * 0.56, t * 0.14);
  ctx.fill();

  // Gems and traps.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const tile = dungeon.tiles[y] ? dungeon.tiles[y]?.[x] : undefined;
      const cx = (x + 0.5) * t;
      const cy = (y + 0.5) * t;
      if (tile === 'gem' && !view.collectedGems.has(`${x},${y}`)) {
        drawGem(ctx, cx, cy, t * 0.24, view.time, x * 1.3 + y * 2.1);
      } else if (tile === 'trap') {
        drawTrap(ctx, cx, cy, t, view.sprungTraps.has(`${x},${y}`));
      }
    }
  }

  // Guard, then player.
  drawGuard(
    ctx,
    (view.guard.x + 0.5) * t,
    (view.guard.y + 0.5) * t,
    t,
    view.time,
  );
  drawPlayer(ctx, (view.player.x + 0.5) * t, (view.player.y + 0.5) * t, t);

  // Particles.
  for (const p of view.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc((p.x + 0.5) * t, (p.y + 0.5) * t, p.size * t, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Torchlight: darkness everywhere except a warm pool around the player.
  const pcx = (view.player.x + 0.5) * t;
  const pcy = (view.player.y + 0.5) * t;
  const vignette = ctx.createRadialGradient(
    pcx,
    pcy,
    t * 0.8,
    pcx,
    pcy,
    size * 0.72,
  );
  vignette.addColorStop(0, 'rgba(8,5,2,0)');
  vignette.addColorStop(0.55, 'rgba(8,5,2,0.18)');
  vignette.addColorStop(1, 'rgba(8,5,2,0.62)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, size, size);

  // Damage flash.
  if (view.flash > 0) {
    ctx.fillStyle = `rgba(220,38,38,${view.flash * 0.25})`;
    ctx.fillRect(0, 0, size, size);
  }
};
