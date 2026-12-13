/**
 * Turns a LevelDef into physics: ground chains, crates, moving platforms,
 * spinners, fuel sensors, checkpoints and the finish gate.
 */
import {
  Body,
  Box,
  ChainShape,
  Circle,
  RevoluteJoint,
  Vec2,
  World,
  type Fixture,
} from 'planck';
import { MASK, WORLD } from '../core/params.ts';
import type { Island, LevelDef, PropDef } from '../level/builder.ts';
import type { Tag } from './contacts.ts';

export interface Pickup {
  pos: Vec2;
  body: Body;
  fixture: Fixture;
  collected: boolean;
  /** Animation phase offset so canisters don't pulse in lockstep. */
  phase: number;
}

export interface PropEntry {
  def: PropDef;
  body: Body;
  joint?: RevoluteJoint;
  home: Vec2;
  /** True once a crate has been smashed. */
  broken?: boolean;
  id?: number;
}

export class Terrain {
  readonly bodies: Body[] = [];
  readonly pickups: Pickup[] = [];
  readonly props: PropEntry[] = [];
  readonly sensors: { body: Body; tag: Tag }[] = [];
  private movers: { entry: PropEntry; def: Extract<PropDef, { kind: 'mover' }>; period: number }[] = [];
  private time = 0;
  private nextCrateId = 1;

  constructor(world: World, level: LevelDef) {
    for (const island of level.islands) this.addIsland(world, island);

    for (const def of level.props) {
      switch (def.kind) {
        case 'crate':
          this.addCrates(world, def);
          break;
        case 'mover':
          this.addMover(world, def);
          break;
        case 'rotor':
          this.addRotor(world, def);
          break;
        case 'beam':
          this.addBeam(world, def);
          break;
      }
    }

    level.pickups.forEach((p, i) => {
      const body = world.createBody({ type: "static", position: p });
      const fixture = body.createFixture(new Circle(0.46), {
        isSensor: true,
        filterCategoryBits: WORLD.category.pickup,
        filterMaskBits: MASK.pickup,
        userData: { kind: 'pickup', index: i } satisfies Tag,
      });
      this.pickups.push({ pos: new Vec2(p.x, p.y), body, fixture, collected: false, phase: i * 1.7 });
      this.bodies.push(body);
    });

    level.checkpoints.forEach((p, i) => {
      const body = world.createBody({ type: "static", position: new Vec2(p.x, p.y + 3) });
      body.createFixture(new Box(0.8, 3.2), {
        isSensor: true,
        filterCategoryBits: WORLD.category.pickup,
        filterMaskBits: MASK.pickup,
        userData: { kind: 'checkpoint', index: i } satisfies Tag,
      });
      this.bodies.push(body);
      this.sensors.push({ body, tag: { kind: 'checkpoint', index: i } });
    });

    const finish = world.createBody({ type: "static", position: new Vec2(level.finishX, level.finishY + 3) });
    finish.createFixture(new Box(0.6, 3.4), {
      isSensor: true,
      filterCategoryBits: WORLD.category.pickup,
      filterMaskBits: MASK.pickup,
      userData: { kind: 'finish' } satisfies Tag,
    });
    this.bodies.push(finish);
    this.sensors.push({ body: finish, tag: { kind: 'finish' } });
  }

  private addIsland(world: World, island: Island) {
    const body = world.createBody({ type: "static", position: new Vec2(0, 0) });
    const chain = new ChainShape(island.points.map((p) => new Vec2(p.x, p.y)), false);
    // Ghost vertices smooth the two chain ends so wheels don't catch on a lip.
    const first = island.points[0];
    const second = island.points[1] ?? first;
    const last = island.points[island.points.length - 1];
    const prev = island.points[island.points.length - 2] ?? last;
    chain.setPrevVertex(new Vec2(first.x - (second.x - first.x) * 0.2, first.y - (second.y - first.y) * 0.2));
    chain.setNextVertex(new Vec2(last.x + (last.x - prev.x) * 0.2, last.y + (last.y - prev.y) * 0.2));
    body.createFixture(chain, {
      friction: island.friction,
      restitution: island.restitution,
      filterCategoryBits: WORLD.category.terrain,
      filterMaskBits: MASK.terrain,
      userData: { kind: 'terrain', surface: island.kind } satisfies Tag,
    });

    this.bodies.push(body);
  }

  private addCrates(world: World, def: Extract<PropDef, { kind: 'crate' }>) {
    const s = def.size;
    for (let c = 0; c < def.cols; c++) {
      for (let r = 0; r < def.rows; r++) {
        const x = def.x + c * (s + 0.03);
        const y = def.y + r * (s + 0.03);
        const body = world.createBody({ type: "dynamic", position: new Vec2(x, y), angle: 0 });
        body.createFixture(new Box(s / 2, s / 2), {
          density: 55,
          friction: 0.6,
          restitution: 0.05,
          filterCategoryBits: WORLD.category.prop,
          filterMaskBits: MASK.prop,
          userData: { kind: 'crate', id: this.nextCrateId } satisfies Tag,
        });
        this.props.push({ def, body, home: new Vec2(x, y), id: this.nextCrateId++ });
      }
    }
  }

  private addMover(world: World, def: Extract<PropDef, { kind: 'mover' }>) {
    const body = world.createBody({ type: "kinematic", position: new Vec2(def.x, def.y) });
    body.createFixture(new Box(def.w / 2, def.h / 2), {
      friction: 1.0,
      restitution: 0,
      filterCategoryBits: WORLD.category.prop,
      filterMaskBits: MASK.prop,
      userData: { kind: 'mover' } satisfies Tag,
    });
    const entry: PropEntry = { def, body, home: new Vec2(def.x, def.y) };
    this.props.push(entry);
    this.movers.push({ entry, def, period: def.period });
  }

  private addRotor(world: World, def: Extract<PropDef, { kind: 'rotor' }>) {
    const anchor = new Vec2(def.x, def.y);
    const hub = world.createBody({ type: "static", position: anchor });
    const bar = world.createBody({ type: "dynamic", position: new Vec2(anchor.x + def.length / 2, anchor.y) });
    // A sensor: the arm never shoves the bike around (which could pin it in
    // place), it simply kills anything it touches. Timing gates, not bulldozers.
    bar.createFixture(new Box(def.length / 2, 0.16), {
      density: 260,
      friction: 0.5,
      restitution: 0,
      isSensor: true,
      filterCategoryBits: WORLD.category.prop,
      filterMaskBits: MASK.prop | WORLD.category.bike | WORLD.category.ragdoll,
      userData: { kind: 'rotor' } satisfies Tag,
    });
    const joint = world.createJoint(
      new RevoluteJoint(
        {
          enableMotor: true,
          maxMotorTorque: 26000,
          motorSpeed: def.speed,
        },
        hub,
        bar,
        anchor
      )
    )!;
    void hub;
    this.props.push({ def, body: bar, joint, home: new Vec2(anchor.x, anchor.y) });
  }

  private addBeam(world: World, def: Extract<PropDef, { kind: 'beam' }>) {
    const body = world.createBody({ type: "static", position: new Vec2(def.x, def.y), angle: def.angle });
    body.createFixture(new Box(def.length / 2, 0.14), {
      friction: 0.8,
      restitution: 0,
      filterCategoryBits: WORLD.category.prop,
      filterMaskBits: MASK.prop,
      userData: { kind: 'beam' } satisfies Tag,
    });
    this.props.push({ def, body, home: new Vec2(def.x, def.y) });
  }

  update(dt: number) {
    this.time += dt;
    for (const m of this.movers) {
      const { def, entry } = m;
      const w = (Math.PI * 2) / m.period;
      const t = this.time * w + def.phase;
      const ox = (def.dx / 2) * Math.sin(t);
      const oy = (def.dy / 2) * Math.sin(t);
      const x = entry.home.x + ox;
      const y = entry.home.y + oy;
      // Feed the derivative as velocity too, so anything riding the platform is carried.
      entry.body.setLinearVelocity(new Vec2((def.dx / 2) * w * Math.cos(t), (def.dy / 2) * w * Math.cos(t)));
      entry.body.setTransform(new Vec2(x, y), 0);
    }
  }

  /** Remove a crate from the world (returns its position so debris can be spawned). */
  smash(entry: PropEntry): Vec2 {
    entry.broken = true;
    const pos = entry.body.getPosition();
    entry.body.getWorld().destroyBody(entry.body);
    return new Vec2(pos.x, pos.y);
  }

  collect(pickup: Pickup) {
    pickup.collected = true;
    pickup.body.getWorld().destroyBody(pickup.body);
  }

  destroy(world: World) {
    for (const b of this.bodies) world.destroyBody(b);
    for (const p of this.props) {
      if (!p.broken && p.body.isDynamic()) {
        world.destroyBody(p.body);
      } else if (!p.broken) {
        world.destroyBody(p.body);
      }
    }
    for (const p of this.pickups) if (!p.collected) world.destroyBody(p.body);
  }
}



