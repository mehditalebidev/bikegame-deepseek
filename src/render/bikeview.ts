/**
 * Vector artwork for the bike and rider. Everything is drawn from the physics
 * body transforms each frame, so suspension travel, wheel spin and rider pose
 * are all real.
 */
import type { Graphics } from 'pixi.js';
import type { Body } from 'planck';
import { RIG, type Bike } from '../physics/bike.ts';
import type { BikePreset } from '../core/params.ts';

export interface BikeVisualState {
  lean: number;
  throttle: number;
  brake: number;
  grounded: boolean;
  /** 0..1 wheelspin, used to make the rear tyre look loose. */
  slip: number;
}

const TAU = Math.PI * 2;

function rot(x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

export function drawWheel(g: Graphics, body: Body, radius: number, paint: BikePreset['paint'], slip: number) {
  const p = body.getPosition();
  const a = body.getAngle();
  const pt = (x: number, y: number): [number, number] => {
    const [rx, ry] = rot(x, y, a);
    return [p.x + rx, p.y + ry];
  };
  // Tyre
  g.circle(p.x, p.y, radius);
  g.fill({ color: 0x15151a });
  // Knobbly tread
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * TAU;
    const o = pt(Math.cos(t) * (radius - 0.01), Math.sin(t) * (radius - 0.01));
    const inr = pt(Math.cos(t + 0.06) * (radius - 0.075), Math.sin(t + 0.06) * (radius - 0.075));
    g.moveTo(o[0], o[1]);
    g.lineTo(inr[0], inr[1]);
    g.stroke({ width: 0.035, color: 0x35353d });
  }
  // Rim + spokes
  g.circle(p.x, p.y, radius * 0.6);
  g.fill({ color: 0x8f8b93 });
  g.circle(p.x, p.y, radius * 0.6);
  g.stroke({ width: 0.025, color: 0x2c2c33 });
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * TAU;
    const o = pt(Math.cos(t) * radius * 0.56, Math.sin(t) * radius * 0.56);
    g.moveTo(p.x, p.y);
    g.lineTo(o[0], o[1]);
    g.stroke({ width: 0.014, color: 0x5d5a63, alpha: 0.9 });
  }
  // Brake disc + hub
  g.circle(p.x, p.y, radius * 0.3);
  g.stroke({ width: 0.03, color: 0xb8b4bc, alpha: 0.85 });
  g.circle(p.x, p.y, radius * 0.13);
  g.fill({ color: 0x2f2f36 });
  void paint;
  if (slip > 0.4) {
    g.circle(p.x, p.y, radius * 1.03);
    g.stroke({ width: 0.03, color: 0xffe6b0, alpha: (slip - 0.4) * 0.6 });
  }
}

/** Frame, bodywork, rider. `lean` shifts the rider's weight forward/back. */
export function drawBike(g: Graphics, bike: Bike, state: BikeVisualState) {
  const chassis = bike.chassis;
  const cp = chassis.getPosition();
  const ca = chassis.getAngle();
  const paint = bike.preset.paint;
  const r = bike.preset.wheelRadius;

  const toWorld = (x: number, y: number): [number, number] => {
    const [rx, ry] = rot(x, y, ca);
    return [cp.x + rx, cp.y + ry];
  };
  const path = (pts: readonly (readonly number[])[], close = true) => {
    const w = pts.map(([x, y]) => toWorld(x, y));
    g.poly(w.flat());
    void close;
  };

  const rw = bike.rearWheel.getPosition();
  const fw = bike.frontWheel.getPosition();
  const barWorld = toWorld(RIG.bar.x, RIG.bar.y);
  const rv = bike.rearWheel.getAngularVelocity();

  // --- swingarm, chain, fork -------------------------------------------
  const pivot = toWorld(-0.22, -0.2);
  g.moveTo(pivot[0], pivot[1]);
  g.lineTo(rw.x, rw.y);
  g.stroke({ width: 0.12, color: 0x30303a, cap: 'round' });
  g.moveTo(pivot[0], pivot[1]);
  g.lineTo(rw.x, rw.y);
  g.stroke({ width: 0.05, color: 0x16161c, cap: 'round' });
  // chain line
  const sprocket = toWorld(-0.2, -0.22);
  g.moveTo(sprocket[0], sprocket[1]);
  g.lineTo(rw.x, rw.y - r * 0.2);
  g.stroke({ width: 0.025, color: 0x6e6a72, alpha: 0.8 });

  const headTube = toWorld(0.5, 0.24);
  g.moveTo(headTube[0], headTube[1]);
  g.lineTo(fw.x, fw.y);
  g.stroke({ width: 0.12, color: paint.rim, cap: 'round' });
  g.moveTo(headTube[0], headTube[1]);
  g.lineTo(fw.x, fw.y);
  g.stroke({ width: 0.05, color: 0x2a2a32, cap: 'round' });

  // --- bodywork ---------------------------------------------------------
  // front fender
  const ff = [
    [0.42, 0.16],
    [0.66, 0.2],
    [0.78, 0.12],
    [0.62, 0.06],
    [0.42, 0.06],
  ] as const;
  path(ff);
  g.fill({ color: paint.frame });
  path(ff);
  g.stroke({ width: 0.03, color: 0x1c1a1f });

  // frame hull
  path(RIG.frameHull);
  g.fill({ color: paint.frame });
  path(RIG.frameHull);
  g.stroke({ width: 0.05, color: 0x1c1a1f, join: 'round' });

  // radiator shroud highlight
  const shroud = [
    [0.22, 0.12],
    [0.5, 0.14],
    [0.44, -0.02],
    [0.2, -0.04],
  ] as const;
  path(shroud);
  g.fill({ color: paint.accent, alpha: 0.9 });

  // engine + skid plate
  const eng = [
    [-0.18, -0.24],
    [0.2, -0.24],
    [0.22, -0.02],
    [-0.16, -0.04],
  ] as const;
  path(eng);
  g.fill({ color: 0x2b2b33 });
  path(eng);
  g.stroke({ width: 0.035, color: 0x14141a });
  // cooling fins
  for (let i = 0; i < 4; i++) {
    const y = -0.2 + i * 0.05;
    const a0 = toWorld(-0.12, y);
    const a1 = toWorld(0.16, y);
    g.moveTo(a0[0], a0[1]);
    g.lineTo(a1[0], a1[1]);
    g.stroke({ width: 0.02, color: 0x4b4b55, alpha: 0.9 });
  }

  // exhaust
  const x0 = toWorld(-0.34, -0.14);
  const x1 = toWorld(-0.92, 0.04);
  g.moveTo(x0[0], x0[1]);
  g.lineTo(x1[0], x1[1]);
  g.stroke({ width: 0.1, color: 0x9a9aa2, cap: 'round' });
  g.moveTo(x0[0], x0[1]);
  g.lineTo(x1[0], x1[1]);
  g.stroke({ width: 0.045, color: 0xd2d2da, cap: 'round', alpha: 0.7 });
  g.circle(x1[0], x1[1], 0.075);
  g.fill({ color: 0x3c3c44 });

  // seat
  const seat = [
    [-0.52, 0.06],
    [-0.02, 0.16],
    [0.06, 0.1],
    [-0.5, -0.02],
  ] as const;
  path(seat);
  g.fill({ color: 0x22222a });

  // rear fender
  const rf = [
    [-0.56, 0.08],
    [-0.78, 0.14],
    [-0.86, 0.06],
    [-0.66, 0.0],
    [-0.54, -0.02],
  ] as const;
  path(rf);
  g.fill({ color: paint.frame });
  path(rf);
  g.stroke({ width: 0.03, color: 0x1c1a1f });

  // handlebar + triple clamp
  const hb = toWorld(0.44, 0.44);
  g.moveTo(barWorld[0], barWorld[1]);
  g.lineTo(hb[0], hb[1]);
  g.stroke({ width: 0.075, color: 0x2b2b31, cap: 'round' });
  const gripA = toWorld(0.34, 0.42);
  const gripB = toWorld(0.56, 0.46);
  g.moveTo(gripA[0], gripA[1]);
  g.lineTo(gripB[0], gripB[1]);
  g.stroke({ width: 0.05, color: 0x121216, cap: 'round' });

  // --- rider ------------------------------------------------------------
  const lean = state.lean;
  const weight = Math.max(-1, Math.min(1, lean * 0.8 + (state.brake - state.throttle) * 0.35));
  const hipPivot = { x: -0.22, y: 0.06 };
  const torso = [
    [-0.32, 0.02],
    [-0.3, 0.46],
    [-0.2, 0.78],
    [0.12, 0.84],
    [0.22, 0.5],
    [0.1, 0.06],
  ] as const;
  const shift = (x: number, y: number, amount: number): [number, number] => {
    const ang = -amount * 0.28;
    const dx = x - hipPivot.x;
    const dy = y - hipPivot.y;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return toWorld(hipPivot.x + dx * c - dy * s, hipPivot.y + dx * s + dy * c);
  };
  const torsoWorld = torso.map(([x, y]) => shift(x, y, weight));
  g.poly(torsoWorld.flat());
  g.fill({ color: paint.rider });
  g.poly(torsoWorld.flat());
  g.stroke({ width: 0.04, color: 0x14161f, join: 'round' });
  // jersey stripe
  const st0 = shift(-0.24, 0.3, weight);
  const st1 = shift(0.16, 0.36, weight);
  g.moveTo(st0[0], st0[1]);
  g.lineTo(st1[0], st1[1]);
  g.stroke({ width: 0.07, color: paint.accent, alpha: 0.85 });

  // legs
  const hip = shift(-0.22, 0.08, weight);
  const knee = shift(0.12 - weight * 0.06, -0.06, weight);
  const peg = toWorld(-0.08, -0.26);
  g.moveTo(hip[0], hip[1]);
  g.lineTo(knee[0], knee[1]);
  g.lineTo(peg[0], peg[1]);
  g.stroke({ width: 0.12, color: paint.rider, cap: 'round', join: 'round' });
  g.moveTo(hip[0], hip[1]);
  g.lineTo(knee[0], knee[1]);
  g.lineTo(peg[0], peg[1]);
  g.stroke({ width: 0.05, color: 0x14161f, cap: 'round', join: 'round' });
  // boot
  g.circle(peg[0], peg[1], 0.075);
  g.fill({ color: 0x1a1a20 });

  // arms
  const shoulder = shift(-0.04, 0.74, weight);
  const elbow = shift(0.24, 0.6 - weight * 0.04, weight);
  g.moveTo(shoulder[0], shoulder[1]);
  g.lineTo(elbow[0], elbow[1]);
  g.lineTo(barWorld[0], barWorld[1]);
  g.stroke({ width: 0.1, color: paint.rider, cap: 'round', join: 'round' });
  g.moveTo(shoulder[0], shoulder[1]);
  g.lineTo(elbow[0], elbow[1]);
  g.lineTo(barWorld[0], barWorld[1]);
  g.stroke({ width: 0.04, color: 0x14161f, cap: 'round', join: 'round' });

  // helmet + peak
  const helmet = shift(RIG.head.x, RIG.head.y, weight);
  const hr = RIG.head.r * 1.02;
  g.circle(helmet[0], helmet[1], hr);
  g.fill({ color: paint.accent });
  g.circle(helmet[0], helmet[1], hr);
  g.stroke({ width: 0.035, color: 0x14161f });
  const visor = shift(RIG.head.x + 0.05, RIG.head.y - 0.04, weight);
  g.circle(visor[0], visor[1], hr * 0.62);
  g.fill({ color: 0x161a24, alpha: 0.92 });
  const peakA = shift(RIG.head.x + 0.06, RIG.head.y + 0.16, weight);
  const peakB = shift(RIG.head.x + 0.3, RIG.head.y + 0.2, weight);
  const peakC = shift(RIG.head.x + 0.08, RIG.head.y + 0.04, weight);
  g.poly([peakA[0], peakA[1], peakB[0], peakB[1], peakC[0], peakC[1]]);
  g.fill({ color: paint.accent });
  g.poly([peakA[0], peakA[1], peakB[0], peakB[1], peakC[0], peakC[1]]);
  g.stroke({ width: 0.025, color: 0x14161f });

  // --- wheels -----------------------------------------------------------
  drawWheel(g, bike.rearWheel, r, paint, state.slip);
  drawWheel(g, bike.frontWheel, r, paint, state.slip * 0.4);
  void rv;
}

/** Crashing rider: torso + helmet tumbling on its own. */
export function drawRagdoll(g: Graphics, body: Body, preset: BikePreset) {
  const p = body.getPosition();
  const a = body.getAngle();
  const toWorld = (x: number, y: number): [number, number] => {
    const [rx, ry] = rot(x, y, a);
    return [p.x + rx, p.y + ry];
  };
  const t0 = toWorld(-0.2, -0.34);
  const t1 = toWorld(0.2, -0.34);
  const t2 = toWorld(0.2, 0.34);
  const t3 = toWorld(-0.2, 0.34);
  g.poly([t0[0], t0[1], t1[0], t1[1], t2[0], t2[1], t3[0], t3[1]]);
  g.fill({ color: preset.paint.rider });
  g.poly([t0[0], t0[1], t1[0], t1[1], t2[0], t2[1], t3[0], t3[1]]);
  g.stroke({ width: 0.04, color: 0x14161f, join: 'round' });
  const head = toWorld(0.02, 0.55);
  g.circle(head[0], head[1], RIG.head.r);
  g.fill({ color: preset.paint.accent });
  g.circle(head[0], head[1], RIG.head.r);
  g.stroke({ width: 0.035, color: 0x14161f });
  const visor = toWorld(0.12, 0.52);
  g.circle(visor[0], visor[1], RIG.head.r * 0.55);
  g.fill({ color: 0x161a24, alpha: 0.9 });
}
