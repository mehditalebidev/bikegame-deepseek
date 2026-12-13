/** Small helpers shared by the bike and the game's contact dispatcher. */
import { type Contact, type Fixture } from 'planck';

/** userData tag we hang off every fixture in the game. */
export type Tag =
  | { kind: 'terrain'; surface: string }
  | { kind: 'bike'; part: string; end?: string }
  | { kind: 'pickup'; index: number }
  | { kind: 'checkpoint'; index: number }
  | { kind: 'finish' }
  | { kind: 'crate'; id: number }
  | { kind: 'mover' }
  | { kind: 'rotor' }
  | { kind: 'beam' }
  | { kind: 'ragdoll' };

export function tag(f: Fixture | null | undefined): Tag | null {
  if (!f) return null;
  return (f.getUserData() as Tag | undefined) ?? null;
}

/** The fixture on the other side of a contact. */
export function other(contact: Contact, f: Fixture): Fixture {
  return contact.getFixtureA() === f ? contact.getFixtureB() : contact.getFixtureA();
}

/**
 * Closing speed of a contact along its normal, in m/s (>= 0 when approaching).
 * `normal` points from fixture A to fixture B, so the pair approaches when the
 * relative velocity of the other body opposes that direction.
 */
export function approachSpeed(contact: Contact, ourFixture: Fixture): number {
  const world = contact.getWorldManifold(null);
  if (!world || world.pointCount === 0) return 0;
  const n = world.normal;
  const p = world.points[0];
  const a = contact.getFixtureA();
  const b = contact.getFixtureB();
  const va = a.getBody().getLinearVelocityFromWorldPoint(p);
  const vb = b.getBody().getLinearVelocityFromWorldPoint(p);
  const relX = a === ourFixture ? vb.x - va.x : va.x - vb.x;
  const relY = a === ourFixture ? vb.y - va.y : va.y - vb.y;
  return Math.max(0, -(relX * n.x + relY * n.y));
}
