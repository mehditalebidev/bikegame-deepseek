/** Artwork for terrain, props, pickups and gates. */
import type { Graphics } from 'pixi.js';
import type { Body } from 'planck';
import type { LevelDef, LevelTheme, PropDef } from '../level/builder.ts';
import type { Terrain } from '../physics/terrain.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lighten(color: number, amount: number): number {
  const r = Math.min(255, ((color >> 16) & 0xff) + amount * 255);
  const g = Math.min(255, ((color >> 8) & 0xff) + amount * 255);
  const b = Math.min(255, (color & 0xff) + amount * 255);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/** Solid ground: layered fills so the terrain reads as earth, not a line. */
export function drawTerrain(g: Graphics, level: LevelDef, theme: LevelTheme) {
  let lowest = Infinity;
  for (const island of level.islands) for (const p of island.points) lowest = Math.min(lowest, p.y);
  const bottom = lowest - 9;

  for (const island of level.islands) {
    const pts = island.points;
    const rock = island.kind === 'rock';
    const metal = island.kind === 'metal';
    const base = metal ? 0x4a4a52 : rock ? theme.dirtDark : theme.dirtDark;
    const mid = metal ? 0x5c5c66 : rock ? lighten(theme.dirt, 0.02) : theme.dirt;

    // Body of the ground.
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      g.poly([a.x, a.y, b.x, b.y, b.x, bottom, a.x, bottom]);
      g.fill({ color: base });
    }
    // Strata: bands that follow the surface, getting darker with depth.
    const strata = [
      { depth: 2.6, color: mid },
      { depth: 6.5, color: lighten(base, 0.035) },
      { depth: 13, color: lighten(base, -0.015) },
    ];
    for (const layer of strata) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        // Depth increases downward (world +y is up).
        g.poly([a.x, a.y, b.x, b.y, b.x, b.y - layer.depth, a.x, a.y - layer.depth]);
        g.fill({ color: layer.color, alpha: layer === strata[0] ? 1 : 0.6 });
      }
    }
    // Rock lenses deep in the ground for texture.
    const rockRnd = mulberry32(Math.round(pts[0].x * 7 + 11));
    for (let i = 0; i < pts.length - 1; i += 2) {
      const a = pts[i];
      const b = pts[i + 1];
      if (rockRnd() > 0.55) continue;
      const t = rockRnd();
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t - 2 - rockRnd() * 6;
      const w = 0.6 + rockRnd() * 1.8;
      const h = 0.3 + rockRnd() * 0.7;
      g.ellipse(x, y, w, h);
      g.fill({ color: lighten(base, 0.06), alpha: 0.5 });
    }
    // Sunlit crust.
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke({ width: 0.16, color: theme.crust, alpha: metal ? 0.35 : 0.9, join: 'round', cap: 'round' });
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke({ width: 0.05, color: lighten(theme.crust, 0.18), alpha: metal ? 0.2 : 0.55, join: 'round' });

    // Deterministic scatter: pebbles, cracks, outcrops.
    const rnd = mulberry32(
      Math.round(pts[0].x * 31 + pts[0].y * 17 + pts.length * 7 + (island.kind.charCodeAt(0) || 1))
    );
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.floor(segLen / 1.1));
      for (let k = 0; k < n; k++) {
        const t = (k + rnd() * 0.9) / n;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        const roll = rnd();
        if (roll < 0.3) {
          const s = 0.05 + rnd() * 0.12;
          g.circle(x, y - s * 0.4, s);
          g.fill({ color: lighten(mid, 0.12), alpha: 0.7 });
        } else if (roll < 0.42) {
          const s = 0.12 + rnd() * 0.3;
          const verts: number[] = [];
          const sides = 5;
          for (let v = 0; v < sides; v++) {
            const ang = (v / sides) * Math.PI * 2 + rnd();
            verts.push(x + Math.cos(ang) * s * (0.7 + rnd() * 0.5), y - s * 0.3 + Math.sin(ang) * s * 0.5);
          }
          g.poly(verts);
          g.fill({ color: lighten(mid, 0.06), alpha: 0.85 });
        } else if (roll < 0.5) {
          const d = 0.4 + rnd() * 0.9;
          g.moveTo(x, y + 0.05);
          g.lineTo(x + (rnd() - 0.5) * 0.3, y + d);
          g.stroke({ width: 0.035, color: lighten(base, -0.04), alpha: 0.5 });
        }
      }
    }
  }
}

export function drawPickup(g: Graphics, x: number, y: number, phase: number, time: number) {
  const bob = Math.sin(time * 2.4 + phase) * 0.12;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.1 + phase);
  const cy = y + bob;

  g.circle(x, cy, 0.75 + pulse * 0.08);
  g.fill({ color: 0xffc250, alpha: 0.1 + pulse * 0.06 });
  g.circle(x, cy, 0.5);
  g.fill({ color: 0xffb347, alpha: 0.16 });

  // Jerry can
  g.roundRect(x - 0.21, cy - 0.26, 0.42, 0.5, 0.07);
  g.fill({ color: 0xffb02e });
  g.roundRect(x - 0.21, cy - 0.26, 0.42, 0.5, 0.07);
  g.stroke({ width: 0.045, color: 0x4a2c08, alpha: 0.85 });
  g.roundRect(x - 0.15, cy - 0.16, 0.3, 0.16, 0.04);
  g.fill({ color: 0xffe9b0, alpha: 0.85 });
  g.moveTo(x - 0.06, cy - 0.26);
  g.lineTo(x - 0.06, cy - 0.36);
  g.lineTo(x + 0.09, cy - 0.36);
  g.stroke({ width: 0.07, color: 0xd88a1c, cap: 'round', join: 'round' });
  // sparkle
  const sa = time * 2 + phase;
  g.circle(x + Math.cos(sa) * 0.34, cy + Math.sin(sa * 1.3) * 0.34, 0.05);
  g.fill({ color: 0xfff3c4, alpha: 0.9 });
}

export function drawCrate(g: Graphics, body: Body, size: number) {
  const p = body.getPosition();
  const a = body.getAngle();
  const h = size / 2;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const pt = (x: number, y: number): [number, number] => [p.x + x * c - y * s, p.y + x * s + y * c];
  const corners = [pt(-h, -h), pt(h, -h), pt(h, h), pt(-h, h)];
  g.poly(corners.flat());
  g.fill({ color: 0xb07a3c });
  g.poly(corners.flat());
  g.stroke({ width: 0.05, color: 0x5c3a17 });
  const d1 = [pt(-h, -h), pt(h, h)];
  const d2 = [pt(h, -h), pt(-h, h)];
  g.moveTo(d1[0][0], d1[0][1]);
  g.lineTo(d1[1][0], d1[1][1]);
  g.moveTo(d2[0][0], d2[0][1]);
  g.lineTo(d2[1][0], d2[1][1]);
  g.stroke({ width: 0.035, color: 0x8a5c28, alpha: 0.8 });
}

export function drawProps(g: Graphics, terrain: Terrain, time: number) {
  for (const entry of terrain.props) {
    const def: PropDef = entry.def;
    if (def.kind === 'crate') {
      if (!entry.broken) drawCrate(g, entry.body, def.size);
      continue;
    }
    const p = entry.body.getPosition();
    const a = entry.body.getAngle();
    const c = Math.cos(a);
    const s = Math.sin(a);
    const pt = (x: number, y: number): [number, number] => [p.x + x * c - y * s, p.y + x * s + y * c];

    if (def.kind === 'mover') {
      const w = def.w / 2;
      const h = def.h / 2;
      const box = [pt(-w, -h), pt(w, -h), pt(w, h), pt(-w, h)];
      g.poly(box.flat());
      g.fill({ color: 0x6f7480 });
      g.poly(box.flat());
      g.stroke({ width: 0.06, color: 0x2c2f36 });
      // hazard stripes
      for (let i = -2; i <= 2; i++) {
        const x = i * (def.w / 5);
        const s0 = pt(x - 0.16, h);
        const s1 = pt(x + 0.16, h);
        const s2 = pt(x + 0.3, h - 0.14);
        const s3 = pt(x, h - 0.14);
        g.poly([s0[0], s0[1], s1[0], s1[1], s2[0], s2[1], s3[0], s3[1]]);
        g.fill({ color: 0xe0b23c, alpha: 0.9 });
      }
      // piston line back to the anchor
      g.moveTo(p.x, p.y);
      g.lineTo(entry.home.x, entry.home.y);
      g.stroke({ width: 0.05, color: 0x3a3d44, alpha: 0.5 });
      continue;
    }

    if (def.kind === 'rotor' || def.kind === 'beam') {
      const len = def.length;
      const h = def.kind === 'rotor' ? 0.16 : 0.14;
      const box = [pt(-len / 2, -h), pt(len / 2, -h), pt(len / 2, h), pt(-len / 2, h)];
      g.poly(box.flat());
      g.fill({ color: def.kind === 'rotor' ? 0x8a3a2c : 0x6a4a2c });
      g.poly(box.flat());
      g.stroke({ width: 0.05, color: 0x241612 });
      for (let i = -2; i <= 2; i++) {
        const x = (i * len) / 5;
        const s0 = pt(x - 0.2, h);
        const s1 = pt(x + 0.2, h);
        g.moveTo(s0[0], s0[1]);
        g.lineTo(s1[0], s1[1]);
        g.stroke({ width: 0.06, color: 0xe8c05a, alpha: 0.8 });
      }
      if (def.kind === 'rotor') {
        g.circle(entry.home.x, entry.home.y, 0.26);
        g.fill({ color: 0x4a4a52 });
        g.circle(entry.home.x, entry.home.y, 0.12);
        g.fill({ color: 0x9aa0aa });
      }
      continue;
    }
    void time;
  }
}

export function drawCheckpoint(g: Graphics, x: number, y: number, active: boolean) {
  const pole = 3.4;
  g.moveTo(x, y);
  g.lineTo(x, y + pole);
  g.stroke({ width: 0.11, color: 0xcfcfd6 });
  const flagColor = active ? 0x5cd67a : 0xd8d8de;
  g.poly([x, y + pole, x, y + pole - 1.0, x + 1.3, y + pole - 0.5]);
  g.fill({ color: flagColor });
  g.poly([x, y + pole, x, y + pole - 1.0, x + 1.3, y + pole - 0.5]);
  g.stroke({ width: 0.05, color: 0x2a2a30, alpha: 0.6 });
  if (active) {
    g.circle(x, y + 0.1, 0.9);
    g.stroke({ width: 0.08, color: 0x5cd67a, alpha: 0.5 });
  }
}

export function drawFinish(g: Graphics, level: LevelDef, theme: LevelTheme) {
  const x = level.finishX;
  const y = level.finishY;
  const h = 4.6;
  for (const px of [x - 0.2, x + 0.2]) {
    g.moveTo(px, y);
    g.lineTo(px, y + h);
    g.stroke({ width: 0.16, color: 0xdcdce2 });
  }
  const cols = 8;
  const rows = 3;
  const w = 3.4;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const dark = (c + r) % 2 === 0;
      g.rect(x - w / 2 + (c * w) / cols, y + h - 1.2 + (r * 1.2) / rows, w / cols, 1.2 / rows);
      g.fill({ color: dark ? 0x22222a : 0xf4f4f8, alpha: 0.95 });
    }
  }
  g.rect(x - w / 2, y + h - 1.2, w, 1.2);
  g.stroke({ width: 0.06, color: 0x1a1a20 });
  g.circle(x, y + h + 0.4, 0.3);
  g.fill({ color: theme.sun, alpha: 0.5 });
}

/** Distance/progress markers painted on the ground. */
export function drawStartGate(g: Graphics, level: LevelDef) {
  const x = level.spawn.x;
  const y = level.spawn.y;
  g.moveTo(x - 1.2, y);
  g.lineTo(x - 1.2, y + 3.2);
  g.moveTo(x + 1.2, y);
  g.lineTo(x + 1.2, y + 3.2);
  g.stroke({ width: 0.12, color: 0xdcdce2 });
  g.rect(x - 1.3, y + 3.2, 2.6, 0.5);
  g.fill({ color: 0xe4562a });
}
