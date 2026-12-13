/**
 * The courses. Levels are built left-to-right with the DSL in `builder.ts`:
 * every call appends terrain and moves the cursor forward.
 *
 * Design rules (enforced by tools/audit.ts):
 *  - sustained climbs stay under ~28 degrees so the bike can power out;
 *  - every gap wider than ~4.5 m gets a launch ramp;
 *  - every launch has enough run-up for the required speed;
 *  - checkpoints sit on flat ground with a run-up after them.
 *
 * Difficulty curve:
 *   0 Proving Grounds  physics sandbox + test rig
 *   1 Dustline Gully   gentle dunes, first jumps
 *   2 Rattler Ridge    climbs, rhythm section, route choice
 *   3 Sierra Dump      moving platforms, crates, spinners
 *   4 Coyote Chasm     big air, narrow bridges, mistakes are fatal
 *   5 Sunset Spine     the long climb home
 */
import { LevelBuilder, type LevelDef, type LevelTheme } from './builder.ts';

const theme = (t: Partial<LevelTheme> & { id: string }): LevelTheme => ({
  skyTop: 0x2a2f52,
  skyMid: 0xc4653f,
  skyLow: 0xf0b45f,
  sun: 0xffe0a0,
  sunGlow: 0xff9d4d,
  far: 0x5b4a63,
  mid: 0x6d4f43,
  near: 0x3d2f2c,
  dirt: 0x4c3826,
  dirtDark: 0x2c2018,
  crust: 0xe0a35c,
  haze: 0xf0b45f,
  starOpacity: 0,
  ...t,
});

export const THEMES: Record<string, LevelTheme> = {
  sunset: theme({ id: 'sunset' }),
  canyon: theme({
    id: 'canyon',
    skyTop: 0x3a2b48,
    skyMid: 0xd96a3c,
    skyLow: 0xf7c66b,
    sun: 0xfff0c0,
    far: 0x6b3f45,
    mid: 0x8a4a35,
    near: 0x4a2a24,
    dirt: 0x5a2f22,
    dirtDark: 0x301812,
    crust: 0xe8a05a,
  }),
  industrial: theme({
    id: 'industrial',
    skyTop: 0x4a4658,
    skyMid: 0x9c8a72,
    skyLow: 0xd9c39a,
    sun: 0xfff3d0,
    sunGlow: 0xffcf87,
    far: 0x6a6172,
    mid: 0x6b5b4e,
    near: 0x3b332f,
    dirt: 0x50463a,
    dirtDark: 0x2a251f,
    crust: 0xc3a878,
    haze: 0xd9c39a,
  }),
  chasm: theme({
    id: 'chasm',
    skyTop: 0x141c33,
    skyMid: 0x4b4a72,
    skyLow: 0xe0784a,
    sun: 0xffd9a0,
    sunGlow: 0xff7b3d,
    far: 0x3b3a5c,
    mid: 0x4a3550,
    near: 0x241d2a,
    dirt: 0x3a3040,
    dirtDark: 0x1d1824,
    crust: 0xd08a5a,
    starOpacity: 0.5,
  }),
  dusk: theme({
    id: 'dusk',
    skyTop: 0x101026,
    skyMid: 0x53305e,
    skyLow: 0xf0803f,
    sun: 0xffeeaa,
    sunGlow: 0xff6a2a,
    far: 0x2e2340,
    mid: 0x3d2b3e,
    near: 0x1c1524,
    dirt: 0x352a35,
    dirtDark: 0x1a1420,
    crust: 0xe09a58,
    starOpacity: 0.75,
  }),
  proving: theme({
    id: 'proving',
    skyTop: 0x1d2b33,
    skyMid: 0x4c6b74,
    skyLow: 0xd7c9a5,
    sun: 0xfff6e0,
    sunGlow: 0xa9d0d8,
    far: 0x3d4f58,
    mid: 0x46565c,
    near: 0x2b3538,
    dirt: 0x4a4f4a,
    dirtDark: 0x262a28,
    crust: 0xbfc3ae,
    haze: 0xa9b6b3,
  }),
};

/** 0 — Proving Grounds: the physics test rig. Also reachable from the menu. */
export function buildProvingGrounds(): LevelDef {
  const b = new LevelBuilder('proving', {
    name: 'Proving Grounds',
    subtitle: 'Physics test rig — flat, bumps, climbs, jumps, a narrow pad.',
    targetTime: 99,
    theme: THEMES.proving,
    spawnY: 0,
  });
  b.flat(18);
  b.fuelLine(2, 4, 2, 1.0);
  // small bumps
  b.whoops(13, 4, 0.34);
  b.flat(6);
  b.fuelLine(1, 0, 3, 1.0);
  // steep hill climb (about 24 degrees) and back down
  b.line(11, 4.9);
  b.flat(5);
  b.ease(9, -4.9);
  b.flat(8);
  // short jump: small lip, 6.5 m gap
  b.jump(6.5, { angle: 24, ramp: 4.5, drop: 0.9 });
  b.flat(10);
  b.checkpoint();
  // rhythm bumps
  b.whoops(16, 5, 0.4);
  b.flat(7);
  b.fuelLine(2, 3.5, 2, 1.0);
  // large jump: 15 m with a proper lip and a long run-up
  b.jump(15, { angle: 34, ramp: 6, drop: 2.6 });
  b.fuelArc(3, 14, 2.6, 8);
  b.ease(10, -0.4).flat(9);
  b.checkpoint();
  // narrow landing pad, then a hop
  b.wall(-1.8).flat(4.6);
  b.hop(4.5, 0.4);
  b.ease(8, -3.2).flat(13);
  b.fuelLine(2, 4, 2.5, 1.0);
  // long steep descent into a run-up
  b.ease(14, -6);
  b.flat(14).fuelLine(1, 0, 3, 1);
  b.jump(14, { angle: 32, ramp: 5.5, drop: 2.2 });
  b.fuelArc(4, 16, 3.0, 8);
  b.ease(9, -4).flat(16);
  b.kill(-30);
  return b.build();
}

/** 1 — Dustline Gully. Gentle rolling dunes that teach throttle control and jumping. */
export function buildDustlineGully(): LevelDef {
  const b = new LevelBuilder('gully', {
    name: 'Dustline Gully',
    subtitle: 'Warm-up. Rolling dunes, a couple of booters, wide landings.',
    targetTime: 42,
    theme: THEMES.sunset,
  });
  b.flat(18);
  b.fuelLine(2, 5, 3, 1.0);
  b.hill(19, 2.1);
  b.flat(5);
  b.hill(16, 1.5);
  b.whoops(14, 3, 0.4);
  b.flat(11).fuelLine(1, 0, 3, 1.0);
  // first booter
  b.jump(7, { angle: 24, ramp: 5, drop: 1.5 });
  b.fuelArc(2, 9, 2.0, 6);
  b.ease(9, -1.0).flat(7);
  b.checkpoint();
  // rolling descent
  b.hill(14, -1.6);
  b.flat(5).fuelLine(1, 0, 2.5, 1.0);
  b.whoops(16, 4, 0.45, 0);
  b.flat(7);
  // table top with a can on the deck
  b.jump(9, { angle: 26, ramp: 5, drop: 1.7 });
  b.flat(6);
  b.fuelArc(2, 8, 1.8, 4);
  b.checkpoint();
  // climb out of the gully
  b.ease(11, 2.8);
  b.flat(6);
  b.line(8, 0.6);
  b.fuel(0, 1);
  // narrow ridge with a hole (short hop only)
  b.wall(-1.6).flat(10);
  b.hop(4.5, 0.5);
  b.flat(10);
  b.fuelArc(2, 7, 1.6, 3.5);
  b.jump(7.5, { angle: 24, ramp: 4, drop: 1.2 });
  b.ease(10, -3.4).flat(8);
  b.checkpoint();
  b.fuelLine(2, 3.5, 2.5, 1.0);
  // finish booter
  b.jump(11, { angle: 28, ramp: 5.5, drop: 2.0 });
  b.fuelArc(3, 12, 2.6, 6);
  b.ease(8, -2.4).flat(20);
  b.kill(-35);
  return b.build();
}

/** 2 — Rattler Ridge. Steeper, a rhythm section, a crate wall and a high line. */
export function buildRattlerRidge(): LevelDef {
  const b = new LevelBuilder('ridge', {
    name: 'Rattler Ridge',
    subtitle: 'Steep pitches and a mean rhythm section. Crate walls give way.',
    targetTime: 95,
    theme: THEMES.canyon,
  });
  b.flat(16);
  b.fuelLine(1, 0, 3, 1.0);
  // climb out of camp (two pitches, a ledge to reset on)
  b.line(10, 3.2);
  b.flat(5).fuelLine(1, 0, 3, 1.0);
  b.line(9, 3.4);
  b.flat(8);
  b.checkpoint();
  // crate wall: smash through or hop over
  b.crates(3, 2, { forward: 4, size: 0.46, lift: 0 });
  b.flat(11);
  b.fuelLine(1, 0, 4, 1.0);
  // rhythm section
  b.whoops(20, 6, 0.45);
  b.flat(7);
  b.fuelArc(2, 8, 1.8, 4);
  b.checkpoint();
  // steep drop into a bowl then a hard climb out
  b.wall(-3.2);
  b.ease(9, -2.6);
  b.flat(11).fuelLine(2, 4, 2, 1.0);
  b.line(12, 4.4);
  b.flat(6);
  // gap jump over the gully
  b.jump(12.5, { angle: 30, ramp: 5.5, drop: 2.1 });
  b.fuelArc(3, 13, 2.6, 7);
  b.ease(9, -1.2).flat(7);
  b.checkpoint();
  // high line: a shelf you can only reach with speed
  b.jump(7.5, { angle: 34, ramp: 5, drop: -0.9 });
  b.flat(16);
  b.fuelArc(3, 7, 1.6, 0);
  b.fuelLine(2, 4, 2, 1.0);
  b.wall(-2.0).flat(11);
  b.hop(4.5, 0.6);
  b.ease(9, -3.6).flat(8);
  b.fuelLine(1, 0, 3, 1.0);
  // final descent
  b.ease(12, -3.0);
  b.whoops(12, 3, 0.34);
  b.flat(5);
  b.jump(10, { angle: 26, ramp: 5, drop: 1.8 });
  b.fuelArc(3, 11, 2.4, 6);
  b.ease(8, -2.0).flat(20);
  b.kill(-38);
  return b.build();
}

/** 3 — Sierra Dump. Industrial: moving platforms, spinners and stackable junk. */
export function buildSierraDump(): LevelDef {
  const b = new LevelBuilder('dump', {
    name: 'Sierra Dump',
    subtitle: 'Somebody left the machinery running. Ride the platforms, dodge the arms.',
    targetTime: 85,
    theme: THEMES.industrial,
  });
  b.flat(16);
  b.fuelLine(1, 0, 3, 1.0);
  b.crates(2, 2, { forward: 6, size: 0.44 });
  b.flat(20);
  // first gap: the moving platform ferry (ride it or clear the pit)
  b.wall(-1.2);
  b.hop(9.5, 4.0);
  b.mover({ forward: -5.5, lift: 1.2, w: 3.6, h: 0.5, dx: 0, dy: 5.5, period: 6 });
  b.flat(12);
  b.fuelLine(2, 3, 2, 1.0);
  b.checkpoint();
  // ramp up to the sorting deck
  b.jump(9, { angle: 30, ramp: 6, drop: 0.4 });
  b.flat(9);
  b.fuelArc(2, 8, 1.8, 3.5);
  b.rotor({ forward: 7, length: 4.6, speed: 1.05 });
  b.flat(11);
  b.fuelLine(1, 0, 3, 1.0);
  b.checkpoint();
  // crate gauntlet + descending shelves (short hops between ledges)
  b.crates(3, 1, { forward: 5, size: 0.46 });
  b.flat(8);
  b.wall(-2.2).flat(10);
  b.hop(4, 0.7);
  b.flat(10).fuelArc(2, 7, 1.5, 3);
  b.wall(-2.4).flat(10);
  b.hop(4, 0.7);
  b.flat(11);
  b.fuelLine(2, 4, 2, 1.0);
  b.checkpoint();
  // two spinners with a jump between them
  b.rotor({ forward: 8, length: 5.2, speed: -1.15 });
  b.flat(18);
  b.jump(11, { angle: 30, ramp: 5.5, drop: 2.2 });
  b.fuelArc(3, 12, 2.4, 6);
  b.ease(9, -1.4).flat(8);
  b.rotor({ forward: 7, length: 4.4, speed: 1.3 });
  b.flat(13);
  b.fuelLine(2, 4, 2, 1.0);
  b.checkpoint();
  // the long conveyor home
  b.line(12, 2.6);
  b.flat(9);
  b.mover({ forward: 7, lift: 0.9, w: 4.2, h: 0.5, dx: 9, dy: 0, period: 5, phase: 1.2 });
  b.flat(7);
  b.fuelArc(2, 6, 1.6, 2.5);
  b.wall(-1.4).flat(6);
  b.ease(10, -2.4);
  b.whoops(12, 3, 0.32);
  b.flat(5);
  b.jump(10.5, { angle: 28, ramp: 5.5, drop: 2.0 });
  b.fuelArc(3, 11, 2.4, 6);
  b.ease(8, -2.2).flat(20);
  b.kill(-42);
  return b.build();
}

/** 4 — Coyote Chasm. Real air time. Every landing is a decision. */
export function buildCoyoteChasm(): LevelDef {
  const b = new LevelBuilder('chasm', {
    name: 'Coyote Chasm',
    subtitle: 'Big air over very deep holes. Commit or turn back.',
    targetTime: 62,
    theme: THEMES.chasm,
  });
  b.flat(30);
  b.fuelLine(1, 0, 3, 1.0);
  // first chasm: 16 m of nothing
  b.jump(16, { angle: 32, ramp: 6, drop: 2.3 });
  b.fuelArc(3, 16, 3.0, 8);
  b.ease(10, -2.0).flat(9);
  b.checkpoint();
  // stepping stones with cans on top
  b.hop(4, 0.5).flat(11);
  b.fuel(2, 1.1);
  b.hop(4, 0.4).flat(11);
  b.fuel(2, 1.1);
  b.hop(4, 0.4).flat(10);
  b.checkpoint();
  b.fuelLine(2, 4, 2, 1.0);
  // narrow bridge high above the floor
  b.flat(6);
  b.jump(6, { angle: 30, ramp: 5, drop: -0.7 });
  b.flat(12).fuelArc(2, 6, 1.4, 2);
  b.rotor({ forward: 7, length: 4.8, speed: 0.95 });
  b.flat(5).wall(-1.8).flat(11);
  b.hop(4.5, 0.4).flat(6);
  b.checkpoint();
  // the backflip booter: steep lip, tall cans, long flight
  b.ease(9, -3.2);
  b.flat(16).fuelLine(2, 4, 2, 1.0);
  b.jump(16, { angle: 40, ramp: 4.5, drop: 2.9 });
  b.fuelArc(5, 15, 3.6, 7);
  b.ease(12, -3.0).flat(10);
  b.checkpoint();
  // canyon run: rough, fast, downhill
  b.whoops(18, 4, 0.42, -0.3);
  b.flat(7).fuelLine(1, 0, 3, 1.0);
  b.line(10, -1.6);
  b.flat(14);
  b.hop(4.5, 0.4).flat(9);
  b.fuelArc(2, 8, 1.8, 3.5);
  b.checkpoint();
  // final double
  b.jump(12, { angle: 30, ramp: 5.5, drop: 2.4 });
  b.fuelArc(3, 12, 2.6, 6);
  b.flat(12);
  b.jump(11, { angle: 28, ramp: 4.5, drop: 2.0 });
  b.fuelArc(3, 11, 2.4, 6);
  b.ease(9, -2.6).flat(22);
  b.kill(-48);
  return b.build();
}

/** 5 — Sunset Spine. The long climb, then the ride home in the dark. */
export function buildSunsetSpine(): LevelDef {
  const b = new LevelBuilder('spine', {
    name: 'Sunset Spine',
    subtitle: 'Climb the switchbacks, keep the tank alive, finish in the last light.',
    targetTime: 75,
    theme: THEMES.dusk,
    startFuel: 100,
  });
  b.flat(18);
  b.fuelLine(1, 0, 3, 1.0);
  // switchback climb
  b.line(11, 3.4);
  b.flat(4).fuelLine(1, 0, 3, 1.0);
  b.ease(8, -1.2);
  b.line(12, 4.0);
  b.flat(6);
  b.checkpoint();
  // shelf road with a hole in it
  b.flat(8).fuelArc(2, 6, 1.4, 2.5);
  b.hop(4.5, 0.5).flat(6);
  b.wall(-2.6).flat(5);
  b.jump(7, { angle: 26, ramp: 4, drop: 1.0 });
  b.flat(8);
  b.fuelLine(2, 4, 2, 1.0);
  b.checkpoint();
  // machine yard: platform lift and a spinner
  b.rotor({ forward: 7, length: 5.0, speed: -1.05 });
  b.flat(19);
  b.jump(10.5, { angle: 30, ramp: 6, drop: 0.8 });
  b.mover({ forward: 4, lift: 0.8, w: 3.6, h: 0.5, dx: 0, dy: 6.5, period: 6.5 });
  b.flat(9);
  b.fuelArc(2, 7, 1.6, 3);
  b.checkpoint();
  // the ridge: a long climb with rhythm bumps
  b.line(13, 4.6);
  b.whoops(16, 4, 0.4);
  b.flat(8).fuelLine(1, 0, 3.5, 1.0);
  b.line(10, 3.2);
  b.flat(6);
  b.checkpoint();
  b.crates(2, 2, { forward: 6, size: 0.46 });
  b.flat(11);
  b.fuelArc(2, 7, 1.5, 3);
  // summit run: fast, exposed, one giant final gap
  b.ease(12, -3.6);
  b.jump(15.5, { angle: 36, ramp: 5.5, drop: 2.6 });
  b.fuelArc(4, 16, 3.4, 7);
  b.ease(11, -2.4).flat(14);
  b.checkpoint();
  b.whoops(14, 3, 0.34, -0.4);
  b.flat(9).fuelLine(2, 4, 2, 1.0);
  b.jump(11.5, { angle: 28, ramp: 5, drop: 2.2 });
  b.fuelArc(3, 12, 2.6, 6);
  b.ease(9, -2.6).flat(24);
  b.kill(-52);
  return b.build();
}

export function allLevels(): LevelDef[] {
  return [
    buildDustlineGully(),
    buildRattlerRidge(),
    buildSierraDump(),
    buildCoyoteChasm(),
    buildSunsetSpine(),
  ];
}

export function testLevel(): LevelDef {
  return buildProvingGrounds();
}
