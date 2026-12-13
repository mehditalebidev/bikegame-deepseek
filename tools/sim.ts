/**
 * Headless physics harness.
 *
 *   node tools/sim.ts             # drive every level with a simple autopilot
 *   node tools/sim.ts gully       # one level, verbose trace
 *   node tools/sim.ts --climb     # can the bike climb these slopes from a stop?
 *   node tools/sim.ts --pitch     # wheelie / stoppie / air-rotation behaviour
 *   node tools/sim.ts --fuzz      # random-input stress test for physics blowups
 *
 * Everything runs the same physics, contact dispatch and fuel model as the real
 * game, so handling can be tuned without a browser.
 */
import { ChainShape, Vec2, World, type Contact } from 'planck';
import { BIKE_PRESETS, WORLD } from '../src/core/params.ts';
import { Bike, type BikeInput } from '../src/physics/bike.ts';
import { Terrain } from '../src/physics/terrain.ts';
import { allLevels, testLevel } from '../src/level/levels.ts';
import type { LevelDef } from '../src/level/builder.ts';
import { burnRate } from '../src/game/fuel.ts';

const DT = WORLD.fixedDt;

let fixtureIds = new WeakMap<object, number>();
let nextFixtureId = 1;
function keyOf(c: Contact): string {
  const a = c.getFixtureA();
  const b = c.getFixtureB();
  for (const f of [a, b]) if (!fixtureIds.has(f)) fixtureIds.set(f, nextFixtureId++);
  return `${fixtureIds.get(a)}-${fixtureIds.get(b)}`;
}
const levels: LevelDef[] = [testLevel(), ...allLevels()];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A flat (or sloped) test strip plus a bike, with contact bookkeeping. */
class Harness {
  world: World;
  bike: Bike;
  terrain: Terrain | null;
  level: LevelDef | null;
  private seen = new Set<string>();

  constructor(
    presetId: string,
    level: LevelDef | null,
    spawn: { x: number; y: number; angle?: number },
    rampDeg = 0
  ) {
    const preset = BIKE_PRESETS.find((p) => p.id === presetId)!;
    this.world = new World({ gravity: new Vec2(0, -WORLD.gravity) });
    this.level = level;
    this.terrain = level ? new Terrain(this.world, level) : null;
    if (!level) {
      const body = this.world.createBody({ type: 'static', position: new Vec2(0, 0) });
      const pts = [];
      const tan = Math.tan((rampDeg * Math.PI) / 180);
      for (let i = 0; i <= 1400; i++) {
        const x = i * 0.5 - 20;
        pts.push(new Vec2(x, x * tan));
      }
      body.createFixture(new ChainShape(pts, false), { friction: 0.95, filterCategoryBits: 1, filterMaskBits: 0xffff });
    }
    this.bike = new Bike(this.world, preset, { x: spawn.x, y: spawn.y, angle: spawn.angle ?? 0 });
  }

  /** Fixture-pair keys, so recycled Contact objects cannot confuse us. */
  private keys = new Map<string, Contact>();
  private touching = new Set<string>();
  /** Keys that started touching during the last step. */
  newContacts: string[] = [];

  step(input: BikeInput, engineOn = true) {
    this.bike.update(DT, input, engineOn, this.world);
    this.world.step(DT, WORLD.velocityIterations, WORLD.positionIterations);
    this.terrain?.update(DT);
    this.touching.clear();
    this.keys.clear();
    for (let c = this.world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching()) continue;
      const key = keyOf(c);
      this.touching.add(key);
      this.keys.set(key, c);
    }
    this.newContacts.length = 0;
    for (const key of this.touching) {
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.newContacts.push(key);
      const c = this.keys.get(key);
      if (c) this.bike.onBeginContact(c);
    }
    for (const key of [...this.seen]) if (!this.touching.has(key)) this.seen.delete(key);
  }

  contactByKey(key: string): Contact | undefined {
    return this.keys.get(key);
  }

  get pitchDeg() {
    return (this.bike.angle * 180) / Math.PI;
  }
}

function groundY(level: LevelDef, x: number): number | null {
  for (const island of level.islands) {
    for (let i = 0; i < island.points.length - 1; i++) {
      const a = island.points[i];
      const b = island.points[i + 1];
      if (Math.abs(b.x - a.x) < 1e-3) continue; // vertical faces have no single height
      if ((x >= a.x && x <= b.x) || (x <= a.x && x >= b.x)) {
        const t = (x - a.x) / (b.x - a.x);
        return a.y + (b.y - a.y) * t;
      }
    }
  }
  return null;
}

function slopeAt(level: LevelDef, x: number): number {
  const a = groundY(level, x - 1.2);
  const b = groundY(level, x + 1.2);
  if (a === null || b === null) return 0;
  return Math.atan2(b - a, 2.4);
}

function islandPointsNear(level: LevelDef, x: number): string {
  const out: string[] = [];
  for (const island of level.islands) {
    const pts = island.points.filter((p) => p.x > x - 6 && p.x < x + 6);
    if (pts.length) out.push(pts.map((p) => `(${p.x.toFixed(1)},${p.y.toFixed(1)})`).join(' '));
  }
  return out.join(' | ');
}

function countContacts(h: Harness): string {
  const out: string[] = [];
  for (let c = h.world.getContactList(); c; c = c.getNext()) {
    if (!c.isTouching()) continue;
    const a = c.getFixtureA().getUserData() as { kind?: string; part?: string; end?: string } | undefined;
    const b = c.getFixtureB().getUserData() as { kind?: string; part?: string; end?: string } | undefined;
    out.push(`${a?.kind}${a?.part ?? a?.end ?? ''}<->${b?.kind}${b?.part ?? b?.end ?? ''}`);
  }
  return out.join(' ') || 'none';
}

function propsNear(level: LevelDef, x: number): string {
  return level.props
    .filter((p) => p.x > x - 8 && p.x < x + 8)
    .map((p) => `${p.kind}@${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');
}

interface PilotState {
  unstick: number;
  lastX: number;
  sinceProgress: number;
}

/** Distance from x to the end of the island it is standing on, or null. */
function distanceToGap(level: LevelDef, x: number): number | null {
  for (const island of level.islands) {
    const first = island.points[0];
    const last = island.points[island.points.length - 1];
    if (x >= first.x - 0.5 && x <= last.x) return last.x - x;
  }
  return null;
}

/** Reasonable rider: full gas, PD pitch control, commits to jumps, backs up if stuck. */
function autopilot(bike: Bike, level: LevelDef, st: PilotState, dt: number): BikeInput {
  const angle = Math.atan2(Math.sin(bike.angle), Math.cos(bike.angle));
  const speed = bike.forwardSpeed;
  const x = bike.position.x;
  const grounded = bike.grounded;

  if (x > st.lastX + 0.4) {
    st.lastX = x;
    st.sinceProgress = 0;
  } else {
    st.sinceProgress += dt;
  }
  if (st.sinceProgress > 3.5 && grounded && Math.abs(speed) < 1.2) {
    st.unstick = 0.9;
    st.sinceProgress = 0;
  }
  if (st.unstick > 0) {
    st.unstick -= dt;
    return { throttle: 0, brake: 1, lean: -0.3 };
  }

  const nearSlope = slopeAt(level, x + 1.6);
  const farSlope = slopeAt(level, x + clamp(speed * 0.6, 3, 11));
  const targetPitch = clamp(grounded ? nearSlope : farSlope, -0.3, 0.4);
  const omega = bike.chassis.getAngularVelocity();
  const err = targetPitch - angle;
  // PD on pitch. Positive lean input = nose down, so the command is negated:
  // a nose-high bike (err < 0) must be leaned forward (positive input).
  let lean = clamp(-(err * (grounded ? 1.6 : 2.2) + omega * (grounded ? 0.18 : 0.35)), -0.95, 0.95);
  if (grounded && angle > 0.4) lean = Math.max(lean, 0.6);
  // Lost the front on a climb: ease it back down, gently.
  if (grounded && !bike.wheelDown('front') && speed < 6) lean = Math.max(lean, 0.35);

  const toGap = distanceToGap(level, x);
  const committing = toGap !== null && toGap < 3 + Math.max(0, speed) * 0.5;

  let throttle = 1;
  let brake = 0;
  if (!committing && grounded && speed > 15.5 && nearSlope < -0.5) {
    brake = 0.7;
    throttle = 0;
  }
  if (!grounded && speed < 2.5) throttle = 0.7;
  return { throttle, brake, lean };
}

interface RunResult {
  finished: boolean;
  outOfFuel: boolean;
  reachedX: number;
  time: number;
  crashes: number;
  fuelLeft: number;
  maxSpeed: number;
  stuckAt: number | null;
  nan: boolean;
  fell: boolean;
}

function runLevel(level: LevelDef, presetId: string, verbose: boolean): RunResult {
  const h = new Harness(presetId, level, { x: level.spawn.x + 1.5, y: level.spawn.y + 1.4 });
  const { bike } = h;
  const preset = bike.preset;
  let fuel = level.startFuel;
  let crashes = 0;
  let crashCooldown = 0;
  let time = 0;
  let maxSpeed = 0;
  let lastProgress = 0;
  let lastProgressTime = 0;
  let stuckAt: number | null = null;
  let nan = false;
  let fell = false;
  const pilot: PilotState = { unstick: 0, lastX: 0, sinceProgress: 0 };
  const checkpoints = [new Vec2(level.spawn.x + 1.5, level.spawn.y + 1.4), ...level.checkpoints.slice()];

  const reasons: Record<string, number> = {};
  const handleCrash = (reason: string) => {
    if (crashCooldown > 0) return;
    crashes++;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    crashCooldown = 1.2;
    fuel = Math.max(fuel, 42);
    if (verbose) console.log(`  crash #${crashes} (${reason}) at x=${bike.position.x.toFixed(1)} t=${time.toFixed(1)}`);
    const spot = [...checkpoints].reverse().find((c) => c.x <= bike.position.x) ?? checkpoints[0];
    bike.teleport(spot.x + 0.5, spot.y + 1.3, 0);
    bike.spawnGrace(0.8);
  };

  let outOfFuel = false;
  while (time < 400) {
    const input = autopilot(bike, level, pilot, DT);
    fuel -= burnRate(input.throttle, bike.driveLoad, preset.fuelEconomy) * DT;
    if (fuel <= 0) {
      fuel = 0;
      outOfFuel = true;
      break;
    }
    h.step(input, true);
    crashCooldown -= DT;
    time += DT;

    for (const key of h.newContacts) {
      if (crashCooldown > 0) break;
      const c = h.contactByKey(key);
      if (!c) continue;
      const ev = bike.onBeginContact(c);
      if (ev) handleCrash(ev.reason);
    }
    const rollover = bike.checkRollover();
    if (rollover && crashCooldown <= 0) handleCrash(rollover.reason);

    // Buried rescue, mirroring the game: wedged in terrain = crash + respawn.
    if (bike.touchingSomething && crashCooldown <= 0) {
      const buried = (x: number, y: number, m: number) => {
        const s = groundY(level, x);
        return s !== null && y < s - m;
      };
      const c = bike.position;
      const rw = bike.rearWheel.getPosition();
      const fw = bike.frontWheel.getPosition();
      if (buried(c.x, c.y, 0.4) || buried(rw.x, rw.y, 0.25) || buried(fw.x, fw.y, 0.25)) handleCrash('fell');
    }

    for (const p of h.terrain?.pickups ?? []) {
      if (!p.collected && Math.hypot(bike.position.x - p.pos.x, bike.position.y - p.pos.y) < 1.15) {
        h.terrain!.collect(p);
        fuel = Math.min(100, fuel + 26);
      }
    }

    const pos = bike.position;
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      nan = true;
      break;
    }
    maxSpeed = Math.max(maxSpeed, bike.speedKmh);
    if (pos.y < level.killY + 2) {
      fell = true;
      handleCrash('fell');
    }
    if (pos.x > lastProgress + 0.6) {
      lastProgress = pos.x;
      lastProgressTime = time;
    } else if (time - lastProgressTime > 6 && stuckAt === null) {
      stuckAt = pos.x;
      if (verbose) {
        console.log(`  stuck at x=${pos.x.toFixed(1)} y=${pos.y.toFixed(1)} t=${time.toFixed(1)} v=${bike.forwardSpeed.toFixed(2)} angle=${bike.angle.toFixed(2)}`);
        console.log('  nearby terrain points:', islandPointsNear(level, pos.x));
        console.log('  nearby props:', propsNear(level, pos.x));
        console.log('  awake:', bike.chassis.isAwake(), bike.rearWheel.isAwake(), 'vel:', bike.chassis.getLinearVelocity().x.toFixed(3), bike.chassis.getLinearVelocity().y.toFixed(3));
        console.log('  touching:', bike.touchingSomething, 'upright:', bike.uprightness.toFixed(2), 'grace:', (bike as unknown as { grace: number }).grace);
        console.log('  rear:', bike.rearWheel.getPosition().x.toFixed(2), bike.rearWheel.getPosition().y.toFixed(2), 'front:', bike.frontWheel.getPosition().x.toFixed(2), bike.frontWheel.getPosition().y.toFixed(2));
        console.log('  contacts:', countContacts(h));
      }
      lastProgressTime = time;
    }
    if (verbose && Math.round(time * 2) % 6 === 0 && Math.abs(time * 2 - Math.round(time * 2)) < 0.01) {
      console.log(
        `  t=${time.toFixed(1)} x=${pos.x.toFixed(1)} y=${pos.y.toFixed(1)} v=${bike.speedKmh.toFixed(0)}km/h fuel=${fuel.toFixed(0)} ${bike.grounded ? 'ground' : 'AIR'}`
      );
    }
    if (pos.x >= level.finishX - 1) break;
  }

  if (verbose || crashes > 5) console.log('  crash reasons:', JSON.stringify(reasons));
  return {
    finished: bike.position.x >= level.finishX - 1,
    outOfFuel,
    reachedX: bike.position.x,
    time,
    crashes,
    fuelLeft: fuel,
    maxSpeed,
    stuckAt,
    nan,
    fell,
  };
}

function climbTest() {
  console.log('slope   speed@3s  topSpeed  dist@6s   (rider leans forward to keep the front down)');
  for (const deg of [10, 15, 20, 25, 30, 35, 40]) {
    const rad = (deg * Math.PI) / 180;
    const h = new Harness('trailfox', null, { x: 1, y: 1.2, angle: rad }, deg);
    h.bike.teleport(1, 1 * Math.tan(rad) + 1.2, rad);
    let best = 0;
    let v3 = 0;
    for (let i = 0; i < 120 * 6; i++) {
      h.step({ throttle: 1, brake: 0, lean: 0.3 });
      best = Math.max(best, h.bike.forwardSpeed);
      if (i === 360) v3 = h.bike.forwardSpeed;
    }
    const dx = h.bike.position.x - 1;
    console.log(
      `${deg.toString().padStart(3)}deg  ${v3.toFixed(2).padStart(7)}  ${best.toFixed(2).padStart(8)}  ${dx.toFixed(1).padStart(7)}${dx < 0 ? '  SLIDES BACK' : ''}`
    );
  }
  return 0;
}

/** Wheelies, stoppies and airborne rotation, per machine. */
function pitchTest() {
  const cases: { name: string; throttle: number; lean: number; spinUp?: boolean }[] = [
    { name: 'throttle only', throttle: 1, lean: 0 },
    { name: 'throttle + lean back', throttle: 1, lean: -1 },
    { name: 'lean back only', throttle: 0, lean: -1 },
    { name: 'throttle + lean fwd', throttle: 1, lean: 1 },
    { name: 'stoppie (accel+brake)', throttle: 0, lean: 0, spinUp: true },
  ];
  for (const presetId of ['trailfox', 'wisp', 'mule']) {
    const h = new Harness(presetId, null, { x: 1.5, y: 1.2 });
    console.log(`--- ${h.bike.preset.name}  mass=${h.bike.chassis.getMass().toFixed(0)}kg inertia=${h.bike.chassis.getInertia().toFixed(1)}`);
    for (const c of cases) {
      h.bike.teleport(1.5, 1.2, 0);
      let maxPitch = 0;
      let minPitch = 0;
      let t30 = 0;
      let maxRear = 0;
      for (let i = 0; i < 120 * 4; i++) {
        const spinUp = Boolean(c.spinUp && i < 300);
        const brake = c.spinUp ? (i > 300 ? 1 : 0) : 0;
        h.step({ throttle: spinUp ? 1 : c.throttle, brake, lean: c.lean });
        const a = h.pitchDeg;
        if (a > maxPitch) maxPitch = a;
        if (a < minPitch) minPitch = a;
        if (!t30 && a > 30) t30 = i / 120;
        maxRear = Math.max(maxRear, h.bike.rearTravel);
      }
      console.log(
        `  ${c.name.padEnd(22)} maxPitch=${maxPitch.toFixed(0).padStart(4)}deg  minPitch=${minPitch.toFixed(0).padStart(4)}deg  30deg@${t30 ? t30.toFixed(2) + 's' : '  -  '}  endPitch=${h.pitchDeg.toFixed(0)}deg`
      );
    }
    // air rotation: drop from height with lean input
    for (const lean of [-1, 1]) {
      h.bike.teleport(40, 30, 0);
      let rate = 0;
      for (let i = 0; i < 60; i++) {
        h.step({ throttle: 0, brake: 0, lean });
      }
      rate = h.bike.chassis.getAngularVelocity();
      h.bike.teleport(40, 30, 0);
      for (let i = 0; i < 60; i++) h.step({ throttle: 0, brake: 0, lean });
      console.log(
        `  air lean ${lean < 0 ? 'back ' : 'fwd  '} 1s rotation = ${(((h.bike.angle * 180) / Math.PI) * 1).toFixed(0)}deg  (rate ${rate.toFixed(2)} rad/s)`
      );
    }
  }
  return 0;
}

/** Per-gap validation: drive at each gap from a standing start and see if it clears. */
function gapTest() {
  let failures = 0;
  let total = 0;
  for (const level of levels) {
    const islands = level.islands.map((i) => ({
      startX: i.points[0].x,
      endX: i.points[i.points.length - 1].x,
    }));
    const notes: string[] = [];
    for (let i = 0; i < islands.length - 1; i++) {
      const gap = islands[i + 1].startX - islands[i].endX;
      if (gap < 0.8) continue;
      total++;
      const lipX = islands[i].endX;
      const startX = Math.max(islands[i].startX + 1.5, lipX - 34);
      const h = new Harness('trailfox', level, { x: startX, y: (groundY(level, startX) ?? 0) + 1.3 });
      const st: PilotState = { unstick: 0, lastX: 0, sinceProgress: 0 };
      let ok = false;
      let fell = false;
      for (let step = 0; step < 120 * 14; step++) {
        const input = autopilot(h.bike, level, st, DT);
        h.step(input);
        const p = h.bike.position;
        if (p.x > islands[i + 1].startX + 2.5 && p.y > Math.min(level.killY + 5, (groundY(level, p.x) ?? p.y) - 7)) {
          ok = true;
          break;
        }
        if (p.y < Math.min(level.killY + 5, (groundY(level, p.x) ?? p.y) - 7)) {
          fell = true;
          break;
        }
      }
      if (!ok) {
        failures++;
        notes.push(`gap ${i}@${lipX.toFixed(0)} ${gap.toFixed(1)}m ${fell ? 'FELL' : 'TIMEOUT'}`);
        if (process.env.VERBOSE_GAP) {
          const bx = h.bike.position.x;
          console.log(`   trace: startX=${startX.toFixed(0)} ground=${(groundY(level, startX) ?? 0).toFixed(2)} end=(${bx.toFixed(1)},${h.bike.position.y.toFixed(1)}) v=${h.bike.forwardSpeed.toFixed(1)} grounded=${h.bike.grounded} pitch=${((h.bike.angle * 180) / Math.PI).toFixed(0)}`);
          console.log(`   terrain: x-4=${(groundY(level, bx - 4) ?? 0).toFixed(2)} x-1=${(groundY(level, bx - 1) ?? 0).toFixed(2)} x=${(groundY(level, bx) ?? 0).toFixed(2)} x+1=${(groundY(level, bx + 1) ?? 0).toFixed(2)} x+4=${(groundY(level, bx + 4) ?? 0).toFixed(2)} slopeAhead=${((slopeAt(level, bx + 2) * 180) / Math.PI).toFixed(0)}deg`);
        }
      }
    }
    console.log(`${level.id.padEnd(9)} gaps=${islands.length - 1} ${notes.length ? 'FAIL: ' + notes.join(', ') : 'all clear'}`);
  }
  console.log(`${total - failures}/${total} gaps cleared by the test rider`);
  return failures === 0 ? 0 : 1;
}

function fuzz() {
  const seeds = 12;
  let ok = 0;
  for (let s = 0; s < seeds; s++) {
    let rnd = 12345 + s * 7919;
    const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const level = testLevel();
    const h = new Harness('trailfox', level, { x: 1.5, y: 1.4 });
    let input: BikeInput = { throttle: 0, brake: 0, lean: 0 };
    let maxPenetration = 0;
    let stable = true;
    for (let i = 0; i < 120 * 90; i++) {
      if (i % 20 === 0) {
        input = { throttle: rand(), brake: rand() > 0.85 ? 1 : 0, lean: Math.round(rand() * 2 - 1) };
        h.bike.teleport(
          h.bike.position.x + (rand() - 0.4) * 0.5,
          Math.max(h.bike.position.y, (groundY(level, h.bike.position.x) ?? 0) + 0.6),
          0
        );
      }
      h.step(input);
      const p = h.bike.position;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(h.bike.angle)) {
        console.log(`  seed ${s}: NaN state at step ${i}`);
        stable = false;
        break;
      }
      if (Math.abs(h.bike.chassis.getAngularVelocity()) > 60 || h.bike.speedKmh > 400) {
        console.log(`  seed ${s}: runaway velocity (v=${h.bike.speedKmh.toFixed(0)}, w=${h.bike.chassis.getAngularVelocity().toFixed(1)})`);
        stable = false;
        break;
      }
      const g = groundY(level, p.x);
      if (g !== null) maxPenetration = Math.max(maxPenetration, g - p.y);
    }
    if (maxPenetration > 1.5) {
      console.log(`  seed ${s}: sank ${maxPenetration.toFixed(2)}m into terrain`);
      stable = false;
    }
    if (stable) ok++;
  }
  console.log(`fuzz: ${ok}/${seeds} runs stable`);
  return ok === seeds ? 0 : 1;
}

const args = process.argv.slice(2);
if (args.includes('--gaps')) process.exit(gapTest());
if (args.includes('--pitch')) process.exit(pitchTest());
if (args.includes('--climb')) process.exit(climbTest());
if (args.includes('--fuzz')) process.exit(fuzz());

const only = args.find((a) => !a.startsWith('--'));
const verbose = Boolean(only);
let problems = 0;
for (const level of levels) {
  if (only && !level.id.includes(only)) continue;
  const preset = args.includes('--mule') ? 'mule' : args.includes('--wisp') ? 'wisp' : 'trailfox';
  const r = runLevel(level, preset, verbose);
  const status = r.nan ? 'NAN' : r.finished ? 'FINISH' : r.outOfFuel ? 'DRY' : 'DNF';
  const pct = ((r.reachedX / level.length) * 100).toFixed(0);
  const flag = !r.finished || r.nan ? '  <-- problem' : '';
  if (flag) problems++;
  console.log(
    `${level.id.padEnd(9)} ${status.padEnd(7)} t=${r.time.toFixed(1)}s crashes=${r.crashes} fuel=${Math.round(r.fuelLeft)} topSpeed=${r.maxSpeed.toFixed(0)}km/h` +
      ` reached=${pct}%` +
      (r.stuckAt !== null ? ` stuckAt=${r.stuckAt.toFixed(0)}` : '') +
      (r.fell ? ' (fell through world)' : '') +
      flag
  );
}
process.exit(problems ? 1 : 0);
