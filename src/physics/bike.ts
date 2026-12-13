/**
 * The motorcycle: chassis + rider, two wheels, two suspension joints.
 *
 * Everything is driven through the physics engine:
 *  - the engine is a motor on the REAR WheelJoint, so the equal-and-opposite
 *    reaction torque on the chassis produces wheelies for free;
 *  - braking is the same motor resisting rotation, which pitches the bike forward
 *    (nose dives, stoppies, rear wheel lift);
 *  - A/D apply real torque to the chassis: on the ground that shifts weight between
 *    the wheels, in the air it rotates the whole machine.
 */
import {
  Body,
  Box,
  Circle,
  Contact,
  PolygonShape,
  Vec2,
  WheelJoint,
  World,
  type Fixture,
  type Vec2Value,
} from 'planck';
import { CRASH, MASK, PART, WORLD, type BikePreset } from '../core/params.ts';
import { other, tag } from './contacts.ts';

export interface BikeInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 lean back (counter clockwise) .. +1 lean forward */
  lean: number;
}

export interface CrashEvent {
  reason: 'head' | 'impact' | 'landing' | 'rollover';
  speed: number;
  /** World point where it happened (for particles / camera shake). */
  point: Vec2;
}

/** Chassis-local layout. Kept here so body + renderer stay in sync. */
export const RIG = {
  wheelBaseHalf: 0.71,
  /** Wheel centres hang this far below the chassis origin. */
  axleDrop: 0.3,
  /** Convex frame hull (CCW — required by Box2D). */
  frameHull: [
    [-0.36, -0.3],
    [0.52, -0.28],
    [0.7, -0.07],
    [0.4, 0.09],
    [-0.06, 0.13],
    [-0.5, 0.02],
    [-0.68, -0.16],
  ] as const,
  riderHull: [
    [0.12, 0.06],
    [0.22, 0.44],
    [0.18, 0.86],
    [-0.05, 0.92],
    [-0.24, 0.5],
    [-0.3, 0.02],
  ] as const,
  head: { x: 0.02, y: 1.03, r: 0.17 },
  /** Fork/steering head, used for drawing. */
  bar: { x: 0.42, y: 0.34 },
};

export class Bike {
  readonly preset: BikePreset;
  chassis: Body;
  rearWheel: Body;
  frontWheel: Body;
  private rearJoint: WheelJoint;
  private frontJoint: WheelJoint;
  private parts = new Map<Fixture, string>();
  private wheelContacts = new Map<Fixture, number>();
  /** Number of non-sensor fixtures of the bike touching anything right now. */
  private touching = 0;
  /** Highest wheel-to-ground closing speed seen this frame (m/s). */
  impactThisFrame = 0;
  /** Total impulse the engine delivered this frame, used for audio/particles. */
  driveLoad = 0;
  /** Wheelspin amount 0..1 (rear wheel slipping against the ground). */
  slip = 0;
  private invertedTime = 0;
  private grace = 0;

  constructor(world: World, preset: BikePreset, spawn: { x: number; y: number; angle: number }) {
    this.preset = preset;
    const filter = {
      filterCategoryBits: WORLD.category.bike,
      filterMaskBits: MASK.bike,
    };

    this.chassis = world.createBody({
      type: 'dynamic',
      position: new Vec2(spawn.x, spawn.y),
      angle: spawn.angle,
      bullet: true,
      angularDamping: 0.05,
      // The player's vehicle must never be put to sleep by the solver: a sleeping
      // body ignores motor torque and can hang motionless in mid air.
      allowSleep: false,
    });

    const hull = this.chassis.createFixture(this.poly(RIG.frameHull), {
      density: preset.bodyDensity,
      friction: 0.45,
      restitution: 0.06,
      userData: { kind: 'bike', part: PART.frame },
      ...filter,
    });
    this.parts.set(hull, PART.frame);

    const rider = this.chassis.createFixture(this.poly(RIG.riderHull), {
      density: preset.bodyDensity * 0.55,
      friction: 0.4,
      restitution: 0.02,
      userData: { kind: 'bike', part: PART.rider },
      ...filter,
    });
    this.parts.set(rider, PART.rider);

    const head = this.chassis.createFixture(
      new Circle(new Vec2(RIG.head.x, RIG.head.y), RIG.head.r),
      {
        density: preset.bodyDensity * 0.2,
        friction: 0.3,
        restitution: 0.05,
        userData: { kind: 'bike', part: PART.head },
        ...filter,
      }
    );
    this.parts.set(head, PART.head);

    const r = preset.wheelRadius;
    this.rearWheel = world.createDynamicBody({
      type: 'dynamic',
      position: new Vec2(spawn.x - RIG.wheelBaseHalf, spawn.y - RIG.axleDrop),
      bullet: true,
      angularDamping: preset.wheelAngularDamping,
      allowSleep: false,
    });
    const rearF = this.rearWheel.createFixture(new Circle(r), {
      density: preset.wheelDensity,
      friction: preset.rearFriction,
      restitution: 0.08,
      userData: { kind: 'bike', part: PART.wheel, end: 'rear' },
      ...filter,
    });
    this.parts.set(rearF, PART.wheel);
    this.wheelContacts.set(rearF, 0);

    this.frontWheel = world.createDynamicBody({
      type: 'dynamic',
      position: new Vec2(spawn.x + RIG.wheelBaseHalf, spawn.y - RIG.axleDrop),
      bullet: true,
      angularDamping: preset.wheelAngularDamping,
      allowSleep: false,
    });
    const frontF = this.frontWheel.createFixture(new Circle(r), {
      density: preset.wheelDensity,
      friction: preset.frontFriction,
      restitution: 0.08,
      userData: { kind: 'bike', part: PART.wheel, end: 'front' },
      ...filter,
    });
    this.parts.set(frontF, PART.wheel);
    this.wheelContacts.set(frontF, 0);

    const suspension = {
      frequencyHz: preset.suspensionHz,
      dampingRatio: preset.suspensionDamping,
      enableMotor: true,
      maxMotorTorque: 0,
      motorSpeed: 0,
      collideConnected: false,
    };
    this.rearJoint = world.createJoint(
      new WheelJoint(
        { ...suspension },
        this.chassis,
        this.rearWheel,
        new Vec2(this.rearWheel.getPosition().x, this.rearWheel.getPosition().y),
        new Vec2(0, 1)
      )
    )!;
    this.frontJoint = world.createJoint(
      new WheelJoint(
        { ...suspension },
        this.chassis,
        this.frontWheel,
        new Vec2(this.frontWheel.getPosition().x, this.frontWheel.getPosition().y),
        new Vec2(0.06, 1)
      )
    )!;
  }

  private poly(pts: readonly (readonly number[])[]) {
    return new PolygonShape(pts.map(([x, y]) => new Vec2(x, y)) as Vec2Value[]);
  }

  /** Suspension compression in metres (0 = fully extended). */
  get rearTravel(): number {
    return Math.max(0, this.rearJoint.getJointTranslation());
  }
  get frontTravel(): number {
    return Math.max(0, this.frontJoint.getJointTranslation());
  }

  get position(): Vec2 {
    return this.chassis.getPosition();
  }

  get angle(): number {
    return this.chassis.getAngle();
  }

  /** Chassis up-vector dotted with world up: 1 upright, -1 upside down. */
  get uprightness(): number {
    return Math.cos(this.chassis.getAngle());
  }

  get grounded(): boolean {
    for (const n of this.wheelContacts.values()) if (n > 0) return true;
    return false;
  }

  /** Individual wheel contact, used for weight-transfer logic and testing. */
  wheelDown(which: 'rear' | 'front'): boolean {
    for (const [f, n] of this.wheelContacts) {
      const end = (f.getUserData() as { end?: string } | undefined)?.end;
      if (end === which && n > 0) return true;
    }
    return false;
  }

  /** Forward speed in m/s (chassis velocity projected on the chassis forward axis). */
  get forwardSpeed(): number {
    const v = this.chassis.getLinearVelocity();
    const a = this.chassis.getAngle();
    return v.x * Math.cos(a) + v.y * Math.sin(a);
  }

  get speedKmh(): number {
    const v = this.chassis.getLinearVelocity();
    return Math.hypot(v.x, v.y) * 3.6;
  }

  /** Reset all velocities — used when a level (re)starts. */
  freeze() {
    for (const b of [this.chassis, this.rearWheel, this.frontWheel]) {
      b.setLinearVelocity(new Vec2(0, 0));
      b.setAngularVelocity(0);
      b.setAwake(true);
    }
  }

  /** Put the bike back on its wheels at (x, y). */
  teleport(x: number, y: number, angle = 0) {
    const r = this.preset.wheelRadius;
    this.chassis.setTransform(new Vec2(x, y), angle);
    this.rearWheel.setTransform(
      new Vec2(x - Math.cos(angle) * RIG.wheelBaseHalf, y - Math.sin(angle) * RIG.wheelBaseHalf - RIG.axleDrop),
      0
    );
    this.frontWheel.setTransform(
      new Vec2(x + Math.cos(angle) * RIG.wheelBaseHalf, y + Math.sin(angle) * RIG.wheelBaseHalf - RIG.axleDrop),
      0
    );
    void r;
    this.freeze();
  }

  spawnGrace(seconds: number) {
    this.grace = seconds;
  }

  update(dt: number, input: BikeInput, enginePowered: boolean, world?: World) {
    if (world) this.refreshContacts(world);
    const p = this.preset;
    this.grace = Math.max(0, this.grace - dt);
    this.impactThisFrame = 0;
    const grounded = this.grounded;

    // ---- engine -------------------------------------------------------
    const throttle = input.throttle * (enginePowered ? 1 : 0);
    const rpm = Math.abs(this.rearWheel.getAngularVelocity()) / p.maxWheelSpeed;
    // Torque tapers near the top of the rev range, like a real engine.
    const torqueCurve = 1 - 0.45 * Math.min(1, rpm * rpm);
    const brake = input.brake;

    if (throttle > 0.02) {
      // Negative wheel spin = clockwise = driving to the right (+x is forward).
      this.rearJoint.setMotorSpeed(-p.maxWheelSpeed);
      this.rearJoint.setMaxMotorTorque(p.engineTorque * throttle * torqueCurve);
    } else if (brake > 0.02 && this.forwardSpeed < 0.6 && grounded) {
      // On the spot: brake becomes reverse.
      this.rearJoint.setMotorSpeed(p.maxWheelSpeed * 0.42);
      this.rearJoint.setMaxMotorTorque(p.reverseTorque * brake);
    } else {
      this.rearJoint.setMaxMotorTorque(brake > 0.02 ? p.brakeTorqueRear * brake : 0);
      this.rearJoint.setMotorSpeed(0);
    }

    // Front brake (also works in the air: locks the wheel, kills flips).
    this.frontJoint.setMotorSpeed(0);
    this.frontJoint.setMaxMotorTorque(brake > 0.02 ? p.brakeTorqueFront * brake : 0);

    // ---- weight transfer / rotation ----------------------------------
    if (grounded) {
      this.chassis.setAngularDamping(0.05);
      // Positive torque = counter clockwise = front wheel up. Chasing a rate keeps
      // weight transfer punchy without letting the bike loop out instantly.
      const target = -input.lean * p.groundRate;
      const omega = this.chassis.getAngularVelocity();
      const command = (target - omega) * this.chassis.getInertia() * 13;
      if (input.lean !== 0) {
        this.chassis.applyTorque(Math.max(-p.groundLeanTorque, Math.min(p.groundLeanTorque, command)));
      }
    } else {
      this.chassis.setAngularDamping(p.airAngularDamping);
      // Chase a target rotation rate so control is crisp but never instant.
      const target = -input.lean * p.airRate;
      const omega = this.chassis.getAngularVelocity();
      const command = (target - omega) * this.chassis.getInertia() * 8;
      const clamped = Math.max(-p.airTorque, Math.min(p.airTorque, command));
      if (input.lean !== 0) this.chassis.applyTorque(clamped);
      // Cap the spin so flips stay readable.
      const maxOmega = p.airRate * 1.9;
      if (Math.abs(omega) > maxOmega) this.chassis.setAngularVelocity(Math.sign(omega) * maxOmega);
    }

    // Rollover watchdog: upside down on the ground, or nose-dived and stuck,
    // both end the run. Without this a bike balanced on its head can sit there
    // forever, which is worse than crashing.
    const stalled = this.chassis.getLinearVelocity().length() < 1.2;
    const badPitch = this.uprightness < -0.2 || (stalled && this.uprightness < 0.5);
    if (this.touching > 0 && badPitch) {
      this.invertedTime += dt;
    } else if (this.uprightness > 0.7) {
      this.invertedTime = 0;
    }

    // Traction feedback for audio + particles.
    const wheelV = this.rearWheel.getAngularVelocity() * p.wheelRadius;
    let groundLock = 0;
    for (const [f, n] of this.wheelContacts) {
      if (n > 0) groundLock += f.getBody() === this.rearWheel ? 1 : 0.4;
    }
    const surfaceSpeed = Math.abs(wheelV);
    this.slip = Math.max(
      0,
      Math.min(1, (surfaceSpeed - Math.abs(this.forwardSpeed)) / Math.max(2, surfaceSpeed) * 1.6)
    );
    if (!grounded) this.slip = Math.min(1, throttle * 0.9);
    this.driveLoad = throttle * (0.4 + this.slip) * groundLock;
  }

  /** Called from the world contact dispatcher. Returns a crash if this contact kills. */
  onBeginContact(contact: Contact): CrashEvent | null {
    const a = contact.getFixtureA();
    const b = contact.getFixtureB();
    const ourFixture = this.parts.has(a) ? a : this.parts.has(b) ? b : null;
    if (!ourFixture) return null;
    const part = this.parts.get(ourFixture)!;
    if (part === PART.wheel) {
      const approach = this.approachSpeed(contact, ourFixture);
      if (approach > this.impactThisFrame) this.impactThisFrame = approach;
      if (this.grace <= 0 && approach > 0 && contact.isTouching()) {
        const world = contact.getWorldManifold(null);
        const normal = world?.normal;
        if (
          approach > CRASH.landingSpeed &&
          normal &&
          this.uprightness < CRASH.landingCos
        ) {
          const point =
            world && world.pointCount > 0 ? world.points[0] : this.chassis.getPosition();
          return {
            reason: 'landing',
            speed: approach,
            point: new Vec2(point.x, point.y),
          };
        }
      }
      return null;
    }

    const approach = this.approachSpeed(contact, ourFixture);
    if (this.grace > 0) return null;
    const world = contact.getWorldManifold(null);
    // Spinning machinery is lethal on contact.
    const otherTag = tag(other(contact, ourFixture));
    if (otherTag?.kind === 'rotor') {
      const wp = world && world.pointCount > 0 ? world.points[0] : this.chassis.getPosition();
      return { reason: 'impact', speed: approach, point: new Vec2(wp.x, wp.y) };
    }
    const p =
      world && world.pointCount > 0 ? new Vec2(world.points[0].x, world.points[0].y) : this.chassis.getPosition();
    if (part === PART.head) {
      // A real head strike ends the run. Slow grazes are left to the rollover
      // watchdog, which catches a bike that comes to rest on its head.
      if (approach > CRASH.headSpeed) return { reason: 'head', speed: approach, point: p };
      return null;
    }
    if (approach > CRASH.impactSpeed) return { reason: 'impact', speed: approach, point: p };
    return null;
  }

  /**
   * Recompute which wheels are on the ground. Doing this from the live contact
   * list every step is immune to missed begin/end events (Box2D recycles contact
   * objects, so event counters can drift).
   */
  refreshContacts(world: World): void {
    for (const f of this.wheelContacts.keys()) this.wheelContacts.set(f, 0);
    this.touching = 0;
    for (let c = world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching()) continue;
      const a = c.getFixtureA();
      const b = c.getFixtureB();
      const ours = this.parts.has(a) ? a : this.parts.has(b) ? b : null;
      if (!ours) continue;
      const other = ours === a ? b : a;
      if (other.isSensor()) continue;
      this.touching++;
      if (this.wheelContacts.has(ours)) {
        this.wheelContacts.set(ours, (this.wheelContacts.get(ours) ?? 0) + 1);
      }
    }
  }

  /** True while any part of the bike (or rider) is in contact with the world. */
  get touchingSomething(): boolean {
    return this.touching > 0;
  }

  /** Rollover crash check, run once a step. */
  checkRollover(): CrashEvent | null {
    if (this.invertedTime > CRASH.rolloverTime && this.grace <= 0) {
      return { reason: 'rollover', speed: 0, point: this.chassis.getWorldPoint(new Vec2(0, 0.4)) };
    }
    return null;
  }

  /** Closing speed of this contact along its normal, in m/s (>= 0 when approaching). */
  private approachSpeed(contact: Contact, ourFixture: Fixture): number {
    const world = contact.getWorldManifold(null);
    if (!world || world.pointCount === 0) return 0;
    const n = world.normal;
    const point = world.points[0];
    const a = contact.getFixtureA();
    const b = contact.getFixtureB();
    const velA = a.getBody().getLinearVelocityFromWorldPoint(point);
    const velB = b.getBody().getLinearVelocityFromWorldPoint(point);
    // `normal` points A -> B, so the pair approaches when (vOther - vOurs) opposes it.
    const relX = a === ourFixture ? velB.x - velA.x : velA.x - velB.x;
    const relY = a === ourFixture ? velB.y - velA.y : velA.y - velB.y;
    return Math.max(0, -(relX * n.x + relY * n.y));
  }

  destroy(world: World) {
    world.destroyBody(this.chassis);
    world.destroyBody(this.rearWheel);
    world.destroyBody(this.frontWheel);
  }
}

/** Build a detachable rider body for the crash animation. */
export function spawnRagdoll(world: World, preset: BikePreset, from: Bike): Body {
  const pos = from.chassis.getWorldPoint(new Vec2(-0.02, 0.55));
  const body = world.createBody({
    type: 'dynamic',
    position: new Vec2(pos.x, pos.y),
    angle: from.chassis.getAngle(),
    bullet: true,
    angularDamping: 0.25,
    allowSleep: false,
  });
  body.createFixture(new Box(0.2, 0.34), {
    density: preset.bodyDensity * 0.5,
    friction: 0.7,
    restitution: 0.05,
    filterCategoryBits: WORLD.category.ragdoll,
    filterMaskBits: MASK.ragdoll,
    userData: { kind: 'ragdoll' },
  });
  body.createFixture(new Circle(new Vec2(0.02, 0.55), RIG.head.r), {
    density: preset.bodyDensity * 0.18,
    friction: 0.6,
    restitution: 0.1,
    filterCategoryBits: WORLD.category.ragdoll,
    filterMaskBits: MASK.ragdoll,
    userData: { kind: 'ragdoll' },
  });
  const v = from.chassis.getLinearVelocity();
  body.setLinearVelocity(new Vec2(v.x * 0.85 + 1.2, v.y * 0.9 + 2.4));
  body.setAngularVelocity(from.chassis.getAngularVelocity() * 0.7 + 3.4);
  return body;
}
