/** Tiny particle system: dust, smoke, debris, sparks. Drawn into one Graphics. */
import { Graphics } from 'pixi.js';

type Kind = 'dust' | 'smoke' | 'debris' | 'spark' | 'ring';

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  color: number;
  kind: Kind;
  rot: number;
  vr: number;
  gravity: number;
  drag: number;
}

const MAX = 460;

export class Particles {
  private items: P[] = [];

  clear() {
    this.items.length = 0;
  }

  private push(p: P) {
    if (this.items.length >= MAX) this.items.shift();
    this.items.push(p);
  }

  dust(x: number, y: number, vx: number, vy: number, strength = 1, color = 0xd8a86a) {
    const a = Math.random() * Math.PI * 2;
    const sp = (0.6 + Math.random() * 1.8) * strength;
    this.push({
      x,
      y,
      vx: vx * 0.35 + Math.cos(a) * sp,
      vy: vy * 0.2 + Math.abs(Math.sin(a)) * sp * 0.9 + 0.4,
      life: 0.42 + Math.random() * 0.5,
      max: 0.92,
      size: (0.05 + Math.random() * 0.07) * Math.min(1.6, strength),
      grow: 0.16,
      color,
      kind: 'dust',
      rot: 0,
      vr: 0,
      gravity: -1.4,
      drag: 1.6,
    });
  }

  smoke(x: number, y: number, vx: number, vy: number) {
    this.push({
      x,
      y,
      vx: vx + (Math.random() - 0.5) * 0.5,
      vy: vy + 0.6 + Math.random() * 0.5,
      life: 0.7 + Math.random() * 0.6,
      max: 1.3,
      size: 0.1 + Math.random() * 0.08,
      grow: 0.3,
      color: 0x6b6b74,
      kind: 'smoke',
      rot: 0,
      vr: 0,
      gravity: -0.6,
      drag: 1.9,
    });
  }

  landing(x: number, y: number, strength: number, color = 0xd8a86a) {
    const n = Math.min(22, 6 + Math.round(strength * 1.6));
    for (let i = 0; i < n; i++) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      const sp = (1.2 + Math.random() * 3.4) * Math.min(2.4, strength * 0.35);
      this.push({
        x,
        y,
        vx: dir * sp * 0.9,
        vy: Math.abs(sp) * 0.5 + Math.random() * 1.2,
        life: 0.4 + Math.random() * 0.5,
        max: 0.9,
        size: 0.06 + Math.random() * 0.09,
        grow: 0.26,
        color,
        kind: 'dust',
        rot: 0,
        vr: 0,
        gravity: -1.6,
        drag: 1.7,
      });
    }
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.34,
      max: 0.34,
      size: 0.2,
      grow: 5.5,
      color: 0xfff2d0,
      kind: 'ring',
      rot: 0,
      vr: 0,
      gravity: 0,
      drag: 0,
    });
  }

  crash(x: number, y: number, vx: number, vy: number) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 7;
      this.push({
        x,
        y,
        vx: vx * 0.4 + Math.cos(a) * sp,
        vy: vy * 0.4 + Math.abs(Math.sin(a)) * sp + 2,
        life: 0.6 + Math.random() * 0.9,
        max: 1.5,
        size: 0.07 + Math.random() * 0.12,
        grow: 0,
        color: [0xd8a86a, 0x8a6a45, 0xf0c070, 0x5a4a3a][i % 4],
        kind: 'debris',
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 18,
        gravity: -10,
        drag: 0.3,
      });
    }
    for (let i = 0; i < 10; i++) this.smoke(x, y, vx * 0.2, vy * 0.2);
  }

  pickup(x: number, y: number) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      this.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp + 1.5,
        life: 0.4 + Math.random() * 0.5,
        max: 0.9,
        size: 0.05 + Math.random() * 0.07,
        grow: 0,
        color: i % 3 === 0 ? 0xfff0b0 : 0xffb347,
        kind: 'spark',
        rot: 0,
        vr: 0,
        gravity: -3,
        drag: 1.1,
      });
    }
    this.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.42,
      max: 0.42,
      size: 0.3,
      grow: 4.6,
      color: 0xffd070,
      kind: 'ring',
      rot: 0,
      vr: 0,
      gravity: 0,
      drag: 0,
    });
  }

  smash(x: number, y: number) {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 4;
      this.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.abs(Math.sin(a)) * sp + 1.5,
        life: 0.5 + Math.random() * 0.6,
        max: 1.1,
        size: 0.06 + Math.random() * 0.1,
        grow: 0,
        color: i % 2 ? 0xa8763f : 0x7d5528,
        kind: 'debris',
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 16,
        gravity: -9,
        drag: 0.4,
      });
    }
  }

  update(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.items.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.size += p.grow * dt;
    }
  }

  draw(g: Graphics) {
    for (const p of this.items) {
      const t = p.life / p.max;
      if (p.kind === 'debris') {
        const s = p.size;
        g.rect(p.x - s, p.y - s, s * 2, s * 2);
        g.fill({ color: p.color, alpha: Math.min(1, t * 1.6) });
        continue;
      }
      if (p.kind === 'ring') {
        g.circle(p.x, p.y, p.size);
        g.stroke({ width: 0.06 * t + 0.02, color: p.color, alpha: t * 0.55 });
        continue;
      }
      const alpha = p.kind === 'smoke' ? t * 0.26 : t * 0.42;
      g.circle(p.x, p.y, p.size);
      g.fill({ color: p.color, alpha });
    }
  }

  get count() {
    return this.items.length;
  }
}
