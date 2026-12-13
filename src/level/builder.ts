/**
 * Level construction DSL.
 *
 * A level is an ordered list of terrain features plus props, fuel and checkpoints.
 * The builder walks a cursor (x, y) from the spawn point to the finish line and
 * emits:
 *   - `islands`: polylines of ground. Between two islands there is a hole.
 *   - `props`:   crates, moving platforms, spinners.
 *   - `pickups`: fuel canisters.
 *   - `checkpoints`.
 *
 * Everything is deterministic, so levels are just code and easy to iterate on.
 */
import { Vec2 } from 'planck';

export type SurfaceKind = 'dirt' | 'rock' | 'sand' | 'metal';

export interface Island {
  points: Vec2[];
  kind: SurfaceKind;
  friction: number;
  restitution: number;
}

export type PropDef =
  | { kind: 'crate'; x: number; y: number; cols: number; rows: number; size: number }
  | { kind: 'mover'; x: number; y: number; w: number; h: number; dx: number; dy: number; period: number; phase: number }
  | { kind: 'rotor'; x: number; y: number; length: number; speed: number; phase: number }
  | { kind: 'beam'; x: number; y: number; length: number; angle: number };

export interface LevelTheme {
  id: string;
  skyTop: number;
  skyMid: number;
  skyLow: number;
  sun: number;
  sunGlow: number;
  far: number;
  mid: number;
  near: number;
  dirt: number;
  dirtDark: number;
  crust: number;
  haze: number;
  starOpacity: number;
}

export interface LevelDef {
  id: string;
  name: string;
  subtitle: string;
  /** Seconds that earn the gold time bonus star. */
  targetTime: number;
  spawn: { x: number; y: number };
  killY: number;
  islands: Island[];
  props: PropDef[];
  pickups: Vec2[];
  checkpoints: Vec2[];
  finishX: number;
  finishY: number;
  length: number;
  theme: LevelTheme;
  startFuel: number;
}

export interface LevelOpts {
  name: string;
  subtitle: string;
  targetTime: number;
  startFuel?: number;
  theme: LevelTheme;
  spawnY?: number;
  kind?: SurfaceKind;
}

const STEP = 0.5; // metres between generated terrain samples

export class LevelBuilder {
  x = 0;
  y = 0;
  readonly id: string;
  readonly islands: Island[] = [];
  readonly props: PropDef[] = [];
  readonly pickups: Vec2[] = [];
  readonly checkpoints: Vec2[] = [];
  private cur: Vec2[] = [];
  private kind: SurfaceKind;
  private friction: number;
  private restitution = 0.02;
  private opts: LevelOpts;

  constructor(id: string, opts: LevelOpts) {
    this.id = id;
    this.opts = opts;
    this.kind = opts.kind ?? 'dirt';
    this.friction = kindFriction(this.kind);
    this.y = opts.spawnY ?? 0;
    this.cur.push(new Vec2(0, this.y));
  }

  // ---------------------------------------------------------------- surfaces

  private open(x = this.x, y = this.y) {
    this.x = x;
    this.y = y;
    this.cur = [new Vec2(x, y)];
  }

  /** Start a new piece of ground `width` metres away (optionally at a new height). */
  gap(width: number, rise = 0): this {
    this.seal();
    this.open(this.x + width, this.y + rise);
    return this;
  }

  /** Seal the current polyline into an island. */
  private seal() {
    if (this.cur.length > 1) {
      this.islands.push({
        points: this.cur.map((p) => new Vec2(p.x, p.y)),
        kind: this.kind,
        friction: this.friction,
        restitution: this.restitution,
      });
    }
    this.cur = [];
  }

  /** Sample `len` metres of terrain; `h(t)` is the height offset in metres. */
  private curve(len: number, h: (t: number) => number, step = STEP): this {
    const x0 = this.x;
    const y0 = this.y;
    const n = Math.max(1, Math.round(len / step));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      this.cur.push(new Vec2(x0 + len * t, y0 + h(t)));
    }
    this.x = x0 + len;
    this.y = y0 + h(1);
    return this;
  }

  flat(len: number): this {
    return this.curve(len, () => 0, 1.2);
  }

  /** Straight ramp / descent. */
  line(len: number, dh: number, step = STEP): this {
    return this.curve(len, (t) => dh * t, step);
  }

  /** Smooth (cosine) transition to a new height — the "boring but nice" slope. */
  ease(len: number, dh: number, step = STEP): this {
    return this.curve(len, (t) => dh * (1 - Math.cos(Math.PI * t)) * 0.5, step);
  }

  /** Rolling hill that returns to the current height. */
  hill(len: number, height: number): this {
    const h = Math.min(height, len * 0.19);
    return this.curve(len, (t) => h * Math.sin(Math.PI * t), 0.6);
  }

  /** Rhythm section: `count` bumps of `depth` metres. Amplitude is capped so the
   *  bike can still power out of them from a standstill (max ~28 degrees). */
  whoops(len: number, count: number, depth: number, base = 0): this {
    const wave = len / count;
    const maxDepth = wave * 0.07;
    const amp = Math.min(depth, maxDepth);
    return this.curve(len, (t) => base + amp * (0.5 - 0.5 * Math.cos(2 * Math.PI * count * t)), Math.min(0.28, wave / 6));
  }

  /** Concave launch ramp: gentle at the bottom, steep at the lip. */
  kicker(len: number, height: number): this {
    return this.curve(len, (t) => height * t * t, 0.35);
  }

  /** Convex ramp (tables, spines). */
  spine(len: number, height: number): this {
    return this.curve(len, (t) => height * Math.sin(Math.PI * t * 0.5), 0.35);
  }

  /** Staircase. dir = +1 climbs, -1 descends. */
  stairs(count: number, run: number, rise: number, dir = 1): this {
    for (let i = 0; i < count; i++) {
      const x0 = this.x;
      const y0 = this.y;
      this.cur.push(new Vec2(x0 + run, y0));
      this.cur.push(new Vec2(x0 + run, y0 + rise * dir));
      this.x = x0 + run;
      this.y = y0 + rise * dir;
    }
    return this;
  }

  /** Vertical wall of `drop` metres (positive = down) at the cursor. */
  wall(drop: number): this {
    this.cur.push(new Vec2(this.x, this.y + drop));
    this.y += drop;
    return this;
  }

  /** Flat run of `len` at the current height, then a full stop (used for the finish). */
  pad(len: number): this {
    return this.flat(len);
  }

  /**
   * A jump: short launch ramp (lip angle in degrees) then a gap. Landing may be
   * `drop` metres lower. Keeping the lip on every gap is what makes jumps feel
   * deliberate instead of luck.
   */
  jump(gapWidth: number, opts: { angle?: number; ramp?: number; drop?: number } = {}): this {
    const angle = ((opts.angle ?? 26) * Math.PI) / 180;
    const ramp = opts.ramp ?? 4;
    this.kicker(ramp, ramp * Math.tan(angle) * 0.5);
    this.gap(gapWidth, -(opts.drop ?? 0));
    return this;
  }

  /**
   * Short ledge-to-ledge hop. A tiny lip so the bike leaves the edge nose-up
   * instead of dropping flat onto the far wall.
   */
  hop(width: number, drop = 0): this {
    this.kicker(2.2, 0.22);
    return this.gap(width, -drop);
  }

  // ------------------------------------------------------------------ things

  /** Fuel canisters spread in an arc above the current spot (for jumps). */
  fuelArc(count: number, spread: number, height: number, forward = 0): this {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = this.x + forward + spread * (t - 0.5) * 2;
      const arc = Math.sin(Math.PI * t) * height;
      this.pickups.push(new Vec2(x, this.y + 1.1 + arc));
    }
    return this;
  }

  /** Fuel canisters sitting on the ground. */
  fuelLine(count: number, spacing = 3, forward = 1.5, lift = 1.0): this {
    for (let i = 0; i < count; i++) this.pickups.push(new Vec2(this.x + forward + i * spacing, this.y + lift));
    return this;
  }

  fuel(x: number, y: number): this {
    this.pickups.push(new Vec2(x, y));
    return this;
  }

  checkpoint(name?: string): this {
    this.checkpoints.push(new Vec2(this.x, this.y));
    void name;
    return this;
  }

  crates(cols: number, rows: number, opts: { forward?: number; size?: number; lift?: number } = {}): this {
    const size = opts.size ?? 0.44;
    this.props.push({
      kind: 'crate',
      x: this.x + (opts.forward ?? 2),
      y: this.y + size / 2 + (opts.lift ?? 0),
      cols,
      rows,
      size,
    });
    return this;
  }

  /** Kinematic platform sliding between two points. */
  mover(opts: { forward?: number; lift?: number; w?: number; h?: number; dx?: number; dy?: number; period?: number; phase?: number }): this {
    this.props.push({
      kind: 'mover',
      x: this.x + (opts.forward ?? 4),
      y: this.y + (opts.lift ?? 2),
      w: opts.w ?? 3.2,
      h: opts.h ?? 0.4,
      dx: opts.dx ?? 0,
      dy: opts.dy ?? 0,
      period: opts.period ?? 5,
      phase: opts.phase ?? 0,
    });
    return this;
  }

  /**
   * Spinning bar hazard. The hub is placed automatically so the tip sweeps
   * `clearance` metres above the ground: low enough to be a real timing gate,
   * high enough that the bar never digs into the terrain (which would let it
   * bulldoze the bike).
   */
  rotor(opts: { forward?: number; lift?: number; length?: number; speed?: number; phase?: number }): this {
    const length = opts.length ?? 4.2;
    this.props.push({
      kind: 'rotor',
      x: this.x + (opts.forward ?? 4),
      y: this.y + (opts.lift ?? length / 2 + 0.7),
      length,
      speed: opts.speed ?? 1.1,
      phase: opts.phase ?? 0,
    });
    return this;
  }

  kill(y: number): this {
    this.killY = y;
    return this;
  }

  killY = -40;

  build(): LevelDef {
    this.seal();
    return {
      id: this.id,
      name: this.opts.name,
      subtitle: this.opts.subtitle,
      targetTime: this.opts.targetTime,
      spawn: { x: 0, y: this.opts.spawnY ?? 0 },
      killY: this.killY,
      islands: this.islands,
      props: this.props,
      pickups: this.pickups,
      checkpoints: this.checkpoints,
      finishX: this.finishX(),
      finishY: this.finishY(),
      length: this.x,
      theme: this.opts.theme,
      startFuel: this.opts.startFuel ?? 100,
    };
  }

  finishX(): number {
    return this.x;
  }
  finishY(): number {
    return this.y;
  }
}

function kindFriction(kind: SurfaceKind): number {
  switch (kind) {
    case 'rock':
      return 1.05;
    case 'metal':
      return 0.7;
    case 'sand':
      return 0.8;
    default:
      return 0.95;
  }
}
