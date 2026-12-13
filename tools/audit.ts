/**
 * Level design audit: finds jumps that need more speed than the run-up can
 * deliver, and slopes the bike cannot climb. Run: node tools/audit.ts
 */
import { allLevels, testLevel } from '../src/level/levels.ts';
import type { LevelDef } from '../src/level/builder.ts';

const G = 10;
/** Rough measured performance of the trail bike on dirt. */
const ACCEL = 4.6; // m/s^2 up to
const VMAX = 14.5; // m/s practical top speed

interface IslandInfo {
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  maxSlopeDeg: number;
  maxSlopeAt: number;
  launchAngleDeg: number;
  entrySlopeDeg: number;
}

function analyseIsland(points: { x: number; y: number }[]): IslandInfo {
  // Sustained climbs only: a short steep ramp (a jump kicker) is fine.
  let maxSlope = 0;
  let maxSlopeAt = points[0].x;
  let runStart = -1;
  let runLen = 0;
  let runSlope = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    if (dx <= 1e-6) continue;
    const s = Math.atan2(b.y - a.y, dx);
    const len = Math.hypot(dx, b.y - a.y);
    if (s > (29 * Math.PI) / 180) {
      if (runStart < 0) {
        runStart = a.x;
        runLen = 0;
        runSlope = s;
      }
      runLen += len;
      runSlope = Math.max(runSlope, s);
    } else {
      if (runLen > 3.5 && runSlope > maxSlope) {
        maxSlope = runSlope;
        maxSlopeAt = runStart;
      }
      runStart = -1;
    }
  }
  if (runLen > 3.5 && runSlope > maxSlope) {
    maxSlope = runSlope;
    maxSlopeAt = runStart;
  }
  const n = points.length;
  const launch = Math.atan2(points[n - 1].y - points[n - 2].y, Math.max(0.001, points[n - 1].x - points[n - 2].x));
  const entry = Math.atan2(points[1].y - points[0].y, Math.max(0.001, points[1].x - points[0].x));
  return {
    startX: points[0].x,
    endX: points[n - 1].x,
    startY: points[0].y,
    endY: points[n - 1].y,
    maxSlopeDeg: (maxSlope * 180) / Math.PI,
    maxSlopeAt,
    launchAngleDeg: (launch * 180) / Math.PI,
    entrySlopeDeg: (entry * 180) / Math.PI,
  };
}

function audit(level: LevelDef) {
  console.log(`\n=== ${level.name} (${level.id})  length=${level.length.toFixed(0)}m target=${level.targetTime}s cans=${level.pickups.length}`);
  const islands = level.islands.map((i) => analyseIsland(i.points));
  let problems = 0;
  islands.forEach((is, i) => {
    if (is.maxSlopeDeg > 29) {
      console.log(
        `  ! island ${i} @x=${is.maxSlopeAt.toFixed(0)} climbs ${is.maxSlopeDeg.toFixed(0)}deg (standstill limit ~30deg)`
      );
      problems++;
    }
  });
  for (let i = 0; i < islands.length - 1; i++) {
    const a = islands[i];
    const b = islands[i + 1];
    const gap = b.startX - a.endX;
    if (gap <= 0.2) continue;
    const drop = a.endY - b.startY;
    // Ballistic range from the lip, landing `drop` metres lower. The wheelbase
    // effectively shortens the gap, and the suspension always pops the nose up a
    // little, so never assume a perfectly flat launch.
    const effectiveGap = Math.max(0.5, gap - 1.4);
    const theta = (Math.max(8, a.launchAngleDeg) * Math.PI) / 180;
    const need = requiredSpeed(effectiveGap, drop, theta);
    // Speed available: assume the run-up is the island length (capped) starting from
    // a standing start unless the island is long or descending.
    const runUp = Math.min(a.endX - a.startX, 45);
    const downhillBoost = Math.max(0, -a.maxSlopeDeg) * 0.06;
    const available = Math.min(VMAX, Math.sqrt(2 * ACCEL * runUp) * (1 + downhillBoost));
    const margin = available - need;
    const flag = margin < 0 ? '  <-- IMPOSSIBLE' : margin < 1.5 ? '  <-- tight' : '';
    if (flag) problems++;
    console.log(
      `  gap ${i}->${i + 1}: ${gap.toFixed(1)}m drop ${drop.toFixed(1)}m lip ${a.launchAngleDeg.toFixed(0)}deg | need ~${need.toFixed(1)}m/s, run-up ${runUp.toFixed(0)}m gives ~${available.toFixed(1)}m/s${flag}`
    );
  }
  const cps = level.checkpoints.map((c) => c.x.toFixed(0)).join(', ');
  console.log(`  checkpoints @ x=${cps}  finish x=${level.finishX.toFixed(0)}  killY=${level.killY}`);
  return problems;
}

/** Speed needed at the lip to clear `gap` metres and land `drop` metres lower. */
function requiredSpeed(gap: number, drop: number, theta: number): number {
  const t = Math.max(0.15, theta);
  // Solve for v: gap = v cos(t) * T, drop = v sin(t) T + 0.5 g T^2
  let lo = 1;
  let hi = 40;
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2;
    const vx = v * Math.cos(t);
    const vy = v * Math.sin(t);
    const time = gap / vx;
    const y = vy * time - 0.5 * G * time * time;
    if (y > -drop) hi = v;
    else lo = v;
  }
  return lo;
}

let total = 0;
for (const level of [testLevel(), ...allLevels()]) total += audit(level);
console.log(`\n${total} design warnings`);
