/**
 * Game loop, rules and state machine.
 *
 * Physics runs on a fixed 120 Hz timestep with a catch-up accumulator; rendering
 * happens once per animation frame. All gameplay rules (fuel, crashes,
 * checkpoints, scoring) live here.
 */
import { Body, Vec2, World, type Contact } from 'planck';
import { CAMERA, CRASH, FUEL, SCORE, VIEW, WORLD, getPreset } from '../core/params.ts';
import type { BikePreset } from '../core/params.ts';
import { Input } from '../core/input.ts';
import { GameAudio } from '../core/audio.ts';
import { Progress } from '../core/progress.ts';
import { Bike, spawnRagdoll } from '../physics/bike.ts';
import { Terrain, type Pickup, type PropEntry } from '../physics/terrain.ts';
import { approachSpeed, tag } from '../physics/contacts.ts';
import { burnRate } from './fuel.ts';
import { Particles } from '../render/particles.ts';
import { Scene, type CameraState } from '../render/scene.ts';
import { drawBike, drawRagdoll } from '../render/bikeview.ts';
import { UI, type LevelCard } from '../ui/ui.ts';
import { allLevels, testLevel } from '../level/levels.ts';
import type { LevelDef } from '../level/builder.ts';

export type Phase = 'menu' | 'playing' | 'paused' | 'crashed' | 'complete' | 'failed';

type Pending =
  | { kind: 'pickup'; pickup: Pickup }
  | { kind: 'smash'; entry: PropEntry }
  | { kind: 'checkpoint'; index: number }
  | { kind: 'finish' }
  | { kind: 'crash'; reason: string; point: Vec2; speed: number };

const CRASH_TEXT: Record<string, string> = {
  rotor: 'Hit by the machinery',
  head: 'You landed on your head',
  impact: 'Slammed into an obstacle',
  landing: 'Bad landing angle',
  rollover: 'Went over the bars',
  fell: 'Swallowed by the canyon',
  fuel: 'Ran out of fuel',
};

export class Game {
  private scene: Scene;
  private ui: UI;
  private input: Input;
  private audio: GameAudio;
  private progress: Progress;

  private world: World = new World({ gravity: new Vec2(0, -WORLD.gravity) });
  private level: LevelDef;
  private levels: LevelDef[] = [...allLevels(), testLevel()];
  private terrain: Terrain | null = null;
  private bike: Bike | null = null;
  private ragdoll: Body | null = null;
  private particles = new Particles();
  private pending: Pending[] = [];

  phase: Phase = 'menu';
  private levelIndex = 0;
  private preset: BikePreset;
  private time = 0;
  private fuel = FUEL.tank;
  private crashes = 0;
  private cans = 0;
  private cansTotal = 0;
  private activeCheckpoint = -1;
  private reached = new Set<number>();
  private respawn = new Vec2(0, 0);
  private stallTimer = 0;
  private crashTimer = 0;
  private lastCrash = '';
  private accumulator = 0;
  private clock = 0;
  private prevWheelImpact = 0;
  private exhaustTimer = 0;
  private smokeTimer = 0;
  private startX = 0;
  private distance = 1;
  private camera = { x: 0, y: 0, vx: 0, vy: 0, zoom: 1, shake: 0, shakeX: 0, shakeY: 0 };
  private lastGrounded = true;
  private fps = 60;
  private frameMs = 16.7;

  constructor(scene: Scene, ui: UI, input: Input, audio: GameAudio, progress: Progress) {
    this.scene = scene;
    this.ui = ui;
    this.input = input;
    this.audio = audio;
    this.progress = progress;
    this.level = this.levels[0];
    this.preset = getPreset(progress.settings.bike);
    this.input.attach();
    this.ui.setBikeCards();
    this.ui.setSelectedBike(this.preset.id);
    this.ui.setVolume(progress.settings.volume, progress.settings.muted);
    this.audio.setVolume(progress.settings.volume);
    this.audio.setMuted(progress.settings.muted);
    this.refreshLevelCards();
  }

  // ------------------------------------------------------------------ setup

  private refreshLevelCards() {
    const cards: LevelCard[] = this.levels.map((l, i) => ({
      id: l.id,
      name: l.name,
      subtitle: l.subtitle,
      // The last entry is the physics sandbox: always available.
      locked: i > this.progress.unlocked && i < this.levels.length - 1,
      record: this.progress.get(l.id),
      targetTime: l.targetTime,
    }));
    this.ui.setLevels(cards);
  }

  /** Level 0..4 are the campaign; the last entry is the physics test track. */
  startLevel(index: number, opts: { keepFuel?: boolean } = {}) {
    const level = this.levels[Math.max(0, Math.min(this.levels.length - 1, index))];
    this.levelIndex = index;
    this.level = level;
    this.preset = getPreset(this.progress.settings.bike);
    this.world = new World({ gravity: new Vec2(0, -WORLD.gravity) });
    this.world.setWarmStarting(true);
    this.world.setContinuousPhysics(true);
    this.terrain = new Terrain(this.world, level);
    this.bike = new Bike(this.world, this.preset, {
      x: level.spawn.x + 1.6,
      y: level.spawn.y + 1.4,
      angle: 0,
    });
    this.ragdoll = null;
    this.particles.clear();
    this.pending.length = 0;
    this.time = 0;
    this.fuel = opts.keepFuel ? this.fuel : level.startFuel;
    this.crashes = 0;
    this.cans = 0;
    this.cansTotal = level.pickups.length;
    this.activeCheckpoint = -1;
    this.reached.clear();
    this.respawn.set(level.spawn.x + 1.6, level.spawn.y + 1.4);
    this.stallTimer = 0;
    this.crashTimer = 0;
    this.lastCrash = '';
    this.startX = level.spawn.x;
    this.distance = Math.max(1, level.finishX - level.spawn.x);
    this.camera.x = level.spawn.x;
    this.camera.y = level.spawn.y + 2;
    this.camera.vx = 0;
    this.camera.vy = 0;
    this.camera.shake = 0;
    this.phase = 'playing';
    this.input.clear();
    this.world.on('begin-contact', (c) => this.onBeginContact(c));
    this.ui.showScreen('none');
    this.ui.setLevelInfo(level.name, level.subtitle);
    this.scene.setLevel(level, this.terrain);
    this.ui.setHint('Press W to ride');
    if (level.id === 'gully' && !this.progress.get(level.id)) this.ui.showTutorial(10);
    else this.ui.hideTutorial();
    void this.audio.unlock();
  }

  // ------------------------------------------------------------- main frame

  frame(deltaMs: number) {
    const dt = Math.min(0.05, deltaMs / 1000);
    this.frameMs += (deltaMs - this.frameMs) * 0.1;
    this.fps = 1000 / Math.max(1, this.frameMs);
    this.clock += dt;
    this.ui.tick(dt);
    this.input.update(dt);
    this.handleGlobalKeys();

    if (this.phase === 'playing' || this.phase === 'crashed') {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= WORLD.fixedDt && steps < WORLD.maxStepsPerFrame) {
        this.step(WORLD.fixedDt);
        this.accumulator -= WORLD.fixedDt;
        steps++;
      }
      if (this.accumulator > WORLD.fixedDt * WORLD.maxStepsPerFrame) this.accumulator = 0;
      this.frameLogic(dt);
    }

    this.render(dt);
    this.input.endFrame();
  }

  private handleGlobalKeys() {
    if (this.phase === 'menu') return;
    if (this.input.wasPressed('Escape')) {
      if (this.phase === 'playing' || this.phase === 'crashed') this.pause();
      else if (this.phase === 'paused') this.resume();
      else if (this.phase === 'complete' || this.phase === 'failed') this.quitToMenu();
    }
    if (this.phase === 'playing' && this.input.wasPressed('KeyR')) this.startLevel(this.levelIndex);
    if (this.phase === 'crashed') {
      if (this.crashTimer > 0.6 && (this.input.wasPressed('Space') || this.input.wasPressed('Enter') || this.input.wasPressed('KeyR'))) {
        if (this.input.wasPressed('KeyR')) this.startLevel(this.levelIndex);
        else this.respawnAtCheckpoint();
      }
    }
    if (this.phase === 'failed' && this.input.wasPressed('Space')) this.startLevel(this.levelIndex);
  }

  /** Build the showcase state shown behind the main menu. */
  showMenu() {
    this.startLevel(0);
    this.ui.hideTutorial();
    this.settle(0.9);
    this.phase = 'menu';
    this.audio.silence();
    this.refreshLevelCards();
    this.ui.showScreen('menu');
  }

  /** Let the bike drop onto its wheels without any input (menu backdrop). */
  private settle(seconds: number) {
    const steps = Math.round(seconds / WORLD.fixedDt);
    for (let i = 0; i < steps; i++) {
      this.bike?.update(WORLD.fixedDt, { throttle: 0, brake: 0, lean: 0 }, false, this.world);
      this.world.step(WORLD.fixedDt, WORLD.velocityIterations, WORLD.positionIterations);
    }
    this.bike?.freeze();
  }

  refreshCards() {
    this.refreshLevelCards();
  }

  get currentLevelIndex() {
    return this.levelIndex;
  }

  pause() {
    this.ui.hideTutorial();
    this.phase = 'paused';
    this.audio.silence();
    this.ui.showPause(`${this.level.name} · ${this.cans}/${this.cansTotal} cans · ${Math.round(this.fuel)}% fuel`);
  }

  resume() {
    this.phase = 'playing';
    this.accumulator = 0;
    this.input.clear();
    this.ui.showScreen('none');
  }

  quitToMenu() {
    this.phase = 'menu';
    this.audio.silence();
    this.refreshLevelCards();
    this.ui.showScreen('menu');
  }

  // ---------------------------------------------------------------- physics

  private step(dt: number) {
    const bike = this.bike!;
    const throttle = this.phase === 'playing' ? this.input.throttle : 0;
    const brake = this.phase === 'playing' ? this.input.brake : 0;
    const lean = this.phase === 'playing' ? this.input.lean : 0;
    const powered = this.fuel > 0 && this.stallTimer <= 0;
    bike.update(dt, { throttle, brake, lean }, powered, this.world);
    this.world.step(dt, WORLD.velocityIterations, WORLD.positionIterations);
    this.terrain?.update(dt);
    this.drainPending();
  }

  private onBeginContact(contact: Contact) {
    const bike = this.bike;
    if (!bike || this.phase !== 'playing') return;
    const a = contact.getFixtureA();
    const b = contact.getFixtureB();
    const ta = tag(a);
    const tb = tag(b);
    const bikeFixture = ta?.kind === 'bike' ? a : tb?.kind === 'bike' ? b : null;
    const otherFixture = bikeFixture === a ? b : a;
    const otherTag = bikeFixture === a ? tb : ta;

    if (bikeFixture) {
      const crash = bike.onBeginContact(contact);
      if (crash) this.pending.push({ kind: 'crash', reason: crash.reason, point: crash.point, speed: crash.speed });
      if (otherTag?.kind === 'crate') {
        const speed = approachSpeed(contact, bikeFixture);
        if (speed > 3.2) {
          const entry = this.terrain?.props.find((p) => p.body === otherFixture.getBody());
          if (entry && !entry.broken) this.pending.push({ kind: 'smash', entry });
        }
      }
    }

    for (const [fixture, t] of [
      [a, ta],
      [b, tb],
    ] as const) {
      if (!t) continue;
      const isBike = t.kind === 'bike';
      if (t.kind === 'pickup' && bikeFixture) {
        const p = this.terrain?.pickups[t.index];
        if (p && !p.collected) this.pending.push({ kind: 'pickup', pickup: p });
        void isBike;
      } else if (t.kind === 'checkpoint' && bikeFixture) {
        this.pending.push({ kind: 'checkpoint', index: t.index });
      } else if (t.kind === 'finish' && bikeFixture) {
        this.pending.push({ kind: 'finish' });
      }
      void fixture;
    }
  }

  private drainPending() {
    if (!this.pending.length) return;
    const items = this.pending;
    this.pending = [];
    for (const item of items) {
      switch (item.kind) {
        case 'pickup': {
          const p = item.pickup;
          if (p.collected) break;
          this.terrain?.collect(p);
          this.fuel = Math.min(FUEL.tank, this.fuel + FUEL.pickupValue);
          this.cans++;
          if (this.stallTimer > 0) {
            this.stallTimer = 0;
            this.ui.toast('Fuel! Engine back on');
          }
          this.audio.pickup();
          this.particles.pickup(p.pos.x, p.pos.y);
          this.ui.toast(`+${FUEL.pickupValue}% fuel`);
          break;
        }
        case 'smash': {
          if (item.entry.broken) break;
          const pos = this.terrain?.smash(item.entry);
          if (pos) {
            this.particles.smash(pos.x, pos.y);
            this.audio.smash();
            this.camera.shake = Math.max(this.camera.shake, 0.12);
          }
          break;
        }
        case 'checkpoint': {
          if (this.reached.has(item.index)) break;
          this.reached.add(item.index);
          this.activeCheckpoint = Math.max(this.activeCheckpoint, item.index);
          const cp = this.level.checkpoints[item.index];
          this.respawn.set(cp.x, cp.y + 1.4);
          this.ui.toast(`Checkpoint ${item.index + 1}/${this.level.checkpoints.length}`);
          this.audio.uiClick();
          break;
        }
        case 'finish':
          this.completeLevel();
          break;
        case 'crash':
          this.triggerCrash(item.reason, item.point, item.speed);
          break;
      }
    }
  }

  /** Per-frame gameplay logic (runs once per rendered frame, not per substep). */
  private frameLogic(dt: number) {
    const bike = this.bike;
    const terrain = this.terrain;
    if (!bike || !terrain) return;

    if (this.phase === 'playing') {
      this.time += dt;
      // fuel
      const burn = burnRate(this.input.throttle, bike.driveLoad, this.preset.fuelEconomy);
      this.fuel -= burn * dt;
      if (this.fuel <= 0) {
        this.fuel = 0;
        if (this.stallTimer <= 0) {
          this.stallTimer = FUEL.stallGrace;
          this.audio.stall();
          this.ui.toast('Out of fuel! Coast to a stop or find a can');
        } else {
          this.stallTimer -= dt;
          if (this.stallTimer <= 0) this.failLevel('fuel');
        }
      }

      const rollover = bike.checkRollover();
      if (rollover) this.triggerCrash(rollover.reason, rollover.point, 0);

      // Safety net: a chain surface is two-sided, so a hard enough impact can
      // squeeze a wheel through it. If the bike ends up under the ground and is
      // still in contact with something, treat it as a crash instead of leaving
      // the player buried alive.
      if (bike.touchingSomething) {
        const buried = (x: number, y: number, margin: number) => {
          const s = this.groundY(x);
          return s !== null && y < s - margin;
        };
        const chassis = bike.position;
        const rear = bike.rearWheel.getPosition();
        const front = bike.frontWheel.getPosition();
        if (
          buried(chassis.x, chassis.y, 0.4) ||
          buried(rear.x, rear.y, 0.25) ||
          buried(front.x, front.y, 0.25)
        ) {
          this.triggerCrash('fell', chassis, 0);
        }
      }

      if (bike.position.y < this.level.killY) {
        this.triggerCrash('fell', bike.position, 0);
      }

      // tutorial dismissal
      if (this.ui.tutorialVisible && this.input.throttle > 0.4) this.ui.hideTutorial();

      // audio
      const rpm = Math.min(1.2, Math.abs(bike.rearWheel.getAngularVelocity()) / this.preset.maxWheelSpeed);
      this.audio.setEngine(rpm, Math.max(this.input.throttle, bike.driveLoad * 0.6), Math.min(1, Math.abs(bike.forwardSpeed) / 14), true);
      this.audio.setBrake(this.input.brake, Math.abs(bike.forwardSpeed));
    } else {
      this.audio.setEngine(0, 0, 0, false);
      this.audio.setBrake(0, 0);
    }

    // wheel impact feedback
    const impact = bike.impactThisFrame;
    if (impact > 1.4 && impact > this.prevWheelImpact * 0.5) {
      const wheel = bike.rearWheel;
      const p = wheel.getPosition();
      this.particles.landing(p.x, p.y - this.preset.wheelRadius * 0.8, impact, this.level.theme.crust);
      this.audio.land(Math.min(1, impact / 9));
      if (impact > 5) this.camera.shake = Math.max(this.camera.shake, Math.min(0.4, impact * 0.035));
    }
    this.prevWheelImpact = impact;

    // dust, smoke, speed effects
    const rear = bike.rearWheel.getPosition();
    const grounded = bike.grounded;
    if (grounded && (bike.slip > 0.25 || Math.abs(bike.forwardSpeed) > 5)) {
      const amount = Math.max(bike.slip, Math.min(1, Math.abs(bike.forwardSpeed) / 16));
      this.particles.dust(
        rear.x - 0.2,
        rear.y - this.preset.wheelRadius * 0.7,
        -bike.chassis.getLinearVelocity().x * 0.4,
        0.4,
        0.6 + amount * 0.9,
        this.level.theme.crust
      );
    }
    this.smokeTimer -= dt;
    if (this.input.throttle > 0.5 && this.smokeTimer <= 0 && this.fuel > 0) {
      this.smokeTimer = 0.09;
      const ex = bike.chassis.getWorldPoint(new Vec2(-0.9, 0.02));
      this.particles.smoke(ex.x, ex.y, -1.4 - Math.random(), 0.6);
    }
    if (!grounded && !this.lastGrounded) {
      this.exhaustTimer -= dt;
      if (this.exhaustTimer <= 0 && this.input.throttle > 0.5) {
        this.exhaustTimer = 0.14;
        const ex = bike.chassis.getWorldPoint(new Vec2(-0.9, 0.02));
        this.particles.smoke(ex.x, ex.y, -0.6, 0.4);
      }
    }
    this.lastGrounded = grounded;

    // crash sequence
    if (this.phase === 'crashed') {
      this.crashTimer += dt;
      if (this.crashTimer > CRASH.ragdollTime && !this.ui.currentScreen.startsWith('fail')) {
        this.ui.showFail(CRASH_TEXT[this.lastCrash] ?? 'Crashed', 'Press Space to retry from the last checkpoint, or R to restart the track');
      }
    }

    this.particles.update(dt);
    this.updateCamera(dt);
    this.updateHud();
  }

  private updateCamera(dt: number) {
    const bike = this.bike!;
    const v = bike.chassis.getLinearVelocity();
    const targetX = bike.position.x + Math.max(-3, Math.min(CAMERA.lookAheadMax, v.x * CAMERA.lookAheadFactor));
    const targetY = bike.position.y + v.y * CAMERA.verticalLead + VIEW.cameraBias;
    const k = CAMERA.stiffness;
    const c = 2 * Math.sqrt(k) * CAMERA.damping;
    this.camera.vx += ((targetX - this.camera.x) * k - this.camera.vx * c) * dt;
    this.camera.vy += ((targetY - this.camera.y) * k - this.camera.vy * c) * dt;
    this.camera.x += this.camera.vx * dt;
    this.camera.y += this.camera.vy * dt;
    // never lose sight of the bike vertically
    const dy = bike.position.y - this.camera.y;
    if (dy > 6) {
      this.camera.y += (dy - 6) * Math.min(1, dt * 8);
      this.camera.vy *= 0.6;
    } else if (dy < -7) {
      this.camera.y += (dy + 7) * Math.min(1, dt * 8);
      this.camera.vy *= 0.6;
    }

    const speed = Math.abs(bike.forwardSpeed);
    const targetZoom = Math.max(CAMERA.minZoom, Math.min(CAMERA.maxZoom, 1 - speed * CAMERA.speedZoom));
    this.camera.zoom += (targetZoom - this.camera.zoom) * Math.min(1, dt * 2.5);

    this.camera.shake = Math.max(0, this.camera.shake - dt * 1.6);
    const s = this.camera.shake;
    this.camera.shakeX = (Math.random() - 0.5) * s * 60;
    this.camera.shakeY = (Math.random() - 0.5) * s * 60;
  }

  private updateHud() {
    const bike = this.bike!;
    const progress = Math.max(0, Math.min(1, (bike.position.x - this.startX) / this.distance));
    const cpFractions = this.level.checkpoints.map((c) => Math.max(0, Math.min(1, (c.x - this.startX) / this.distance)));
    this.ui.updateHud({
      levelName: this.level.name,
      time: this.time,
      fuel: this.fuel,
      fuelMax: FUEL.tank,
      speedKmh: bike.speedKmh,
      cans: this.cans,
      cansTotal: this.cansTotal,
      progress,
      checkpoints: cpFractions,
      reachedCheckpoints: this.reached.size,
      alive: this.phase !== 'crashed',
    });
    if (this.phase === 'playing' && this.fuel <= 0) this.ui.setHint('Out of fuel — find a canister!');
    else if (this.phase === 'playing' && this.ui.tutorialVisible) this.ui.setHint('');
    else if (this.phase === 'playing') this.ui.setHint('');
    else if (this.phase === 'crashed') this.ui.setHint('Space — retry from checkpoint   ·   R — restart track');
  }

  // ----------------------------------------------------------------- events

  private triggerCrash(reason: string, point: Vec2, speed: number) {
    if (this.phase !== 'playing') return;
    const bike = this.bike!;
    this.ui.hideTutorial();
    this.phase = 'crashed';
    this.crashTimer = 0;
    this.crashes++;
    this.lastCrash = reason;
    this.camera.shake = 0.5;
    this.audio.crash();
    this.particles.crash(point.x, point.y, bike.chassis.getLinearVelocity().x, bike.chassis.getLinearVelocity().y);
    this.ui.flash();
    this.ragdoll = spawnRagdoll(this.world, this.preset, bike);
    void speed;
  }

  respawnAtCheckpoint() {
    const bike = this.bike!;
    if (this.ragdoll) {
      this.world.destroyBody(this.ragdoll);
      this.ragdoll = null;
    }
    bike.teleport(this.respawn.x, this.respawn.y, 0);
    bike.spawnGrace(CRASH.spawnGrace);
    this.fuel = Math.max(this.fuel, FUEL.tank * FUEL.respawnFraction);
    this.stallTimer = 0;
    this.phase = 'playing';
    this.accumulator = 0;
    this.input.clear();
    this.ui.showScreen('none');
    this.ui.toast('Back on the bike');
  }

  private completeLevel() {
    if (this.phase !== 'playing') return;
    this.ui.hideTutorial();
    this.phase = 'complete';
    this.audio.complete();
    this.audio.silence();
    const detail = {
      time: this.time <= this.level.targetTime,
      clean: this.crashes === 0,
      fuel: this.fuel >= FUEL.tank * SCORE.fuelStarFraction,
    };
    const stars = Number(detail.time) + Number(detail.clean) + Number(detail.fuel);
    this.progress.record(this.level.id, this.time, stars, this.crashes);
    const isCampaign = this.levelIndex < allLevels().length;
    if (isCampaign) this.progress.unlock(this.levelIndex);
    this.refreshLevelCards();
    this.ui.showComplete({
      levelName: this.level.name,
      time: this.time,
      bestTime: this.progress.get(this.level.id)?.bestTime,
      stars,
      starDetail: detail,
      crashes: this.crashes,
      fuelLeft: this.fuel,
      cans: this.cans,
      cansTotal: this.cansTotal,
      targetTime: this.level.targetTime,
      hasNext: this.levelIndex + 1 < this.levels.length,
    });
  }

  private failLevel(cause: string) {
    this.ui.hideTutorial();
    this.phase = 'failed';
    this.audio.silence();
    this.ui.showFail(CRASH_TEXT[cause] ?? 'Run over', 'The tank is dry — press Space or Retry to start again');
  }

  // ----------------------------------------------------------------- render

  private render(dt: number) {
    const bike = this.bike;
    const terrain = this.terrain;
    if (!bike || !terrain) {
      this.scene.render(this.cameraState(), {
        terrain: this.terrain ?? new Terrain(this.world, this.level),
        time: this.clock,
        activeCheckpoint: -1,
        drawBike: () => {},
        drawParticles: () => {},
        crashed: false,
      });
      return;
    }
    const lean = this.phase === 'playing' ? this.input.lean : 0;
    const crashed = this.phase === 'crashed' || this.phase === 'failed';
    void dt;
    this.scene.render(this.cameraState(), {
      terrain,
      time: this.clock,
      activeCheckpoint: this.activeCheckpoint,
      drawBike: (g) => {
        if (!crashed || this.phase === 'failed') {
          drawBike(g, bike, {
            lean,
            throttle: this.input.throttle,
            brake: this.input.brake,
            grounded: bike.grounded,
            slip: bike.slip,
          });
        }
        if (this.ragdoll) drawRagdoll(g, this.ragdoll, this.preset);
      },
      drawParticles: (g) => this.particles.draw(g),
      crashed,
    });
  }

  private cameraState(): CameraState {
    return {
      x: this.camera.x,
      y: this.camera.y,
      zoom: this.camera.zoom,
      shakeX: this.camera.shakeX,
      shakeY: this.camera.shakeY,
    };
  }

  // ------------------------------------------------------------------ input

  /** Called by main when a menu button needs the game to know. */
  selectLevel(index: number) {
    this.startLevel(index);
  }

  nextLevel() {
    if (this.levelIndex + 1 < this.levels.length) this.startLevel(this.levelIndex + 1);
    else this.quitToMenu();
  }

  setBike(id: string) {
    this.progress.setBike(id);
    this.preset = getPreset(id);
    this.ui.setSelectedBike(id);
    if (this.phase === 'menu') {
      /* takes effect next start */
    }
  }

  /** Test/debug hooks: used by the automated harness and handy in the console. */
  debugTeleport(x: number, y: number, angle = 0) {
    this.bike?.teleport(x, y, angle);
    this.bike?.spawnGrace(0.2);
  }

  /** Terrain surface height at x, or null in a gap. */
  groundY(x: number): number | null {
    for (const island of this.level.islands) {
      for (let i = 0; i < island.points.length - 1; i++) {
        const a = island.points[i];
        const b = island.points[i + 1];
        // Vertical faces have no single height: skip them, the neighbouring
        // segments describe the real surface.
        if (Math.abs(b.x - a.x) < 1e-3) continue;
        if ((x >= a.x && x <= b.x) || (x <= a.x && x >= b.x)) {
          const t = (x - a.x) / (b.x - a.x);
          return a.y + (b.y - a.y) * t;
        }
      }
    }
    return null;
  }

  /** Snap the camera straight onto the bike (test helper). */
  debugSnapCamera() {
    const bike = this.bike;
    if (!bike) return;
    this.camera.x = bike.position.x;
    this.camera.y = bike.position.y + VIEW.cameraBias;
    this.camera.vx = 0;
    this.camera.vy = 0;
  }

  /** Terrain height at x for the current level (test helper). */
  debugGroundY(x: number): number {
    return this.groundY(x) ?? 0;
  }

  debugSetFuel(v: number) {
    this.fuel = v;
  }

  get debugInfo() {
    const bike = this.bike;
    return {
      phase: this.phase,
      fps: Math.round(this.fps),
      frameMs: Number(this.frameMs.toFixed(2)),
      level: this.level.id,
      x: bike ? Number(bike.position.x.toFixed(2)) : 0,
      y: bike ? Number(bike.position.y.toFixed(2)) : 0,
      speed: bike ? Number(bike.speedKmh.toFixed(1)) : 0,
      fuel: Number(this.fuel.toFixed(1)),
      crashes: this.crashes,
      cans: this.cans,
      time: Number(this.time.toFixed(2)),
      grounded: bike?.grounded ?? false,
      stall: Number(this.stallTimer.toFixed(2)),
      angle: bike ? Number(((bike.angle * 180) / Math.PI).toFixed(1)) : 0,
      particles: this.particles.count,
    };
  }

  get levelList() {
    return this.levels;
  }
}
