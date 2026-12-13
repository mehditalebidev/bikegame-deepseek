/**
 * Rendering: Pixi scene graph, parallax backdrop, camera and per-frame composition.
 *
 * World space is metres with +y up; the world container is scaled by
 * `pixelsPerMetre * zoom` with a negative y scale so physics coordinates can be
 * used directly.
 */
import { Application, Container, FillGradient, Graphics } from 'pixi.js';
import type { LevelDef, LevelTheme } from '../level/builder.ts';
import type { Terrain } from '../physics/terrain.ts';
import { drawFinish, drawPickup, drawProps, drawStartGate, drawTerrain, drawCheckpoint } from './propsview.ts';

const VIEW_METRES = 15.5;

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
}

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

const RIDGE_PERIOD = 260; // metres

interface RidgeLayer {
  container: Container;
  factor: number;
  factorY: number;
  baseY: number;
  periodPx: number;
}

export class Scene {
  app = new Application();
  private sky = new Graphics();
  private stars = new Graphics();
  private ridges: RidgeLayer[] = [];
  private world = new Container();
  private terrainG = new Graphics();
  private propsG = new Graphics();
  private gatesG = new Graphics();
  private pickupsG = new Graphics();
  private bikeG = new Graphics();
  private particleG = new Graphics();
  private theme: LevelTheme | null = null;
  private level: LevelDef | null = null;
  private ppm = 48;
  width = 0;
  height = 0;
  ready = false;

  async init(container: HTMLElement) {
    await this.app.init({
      background: 0x0b0a10,
      resizeTo: container,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      preference: 'webgl',
    });
    container.appendChild(this.app.canvas);
    const cv = this.app.canvas;
    cv.style.position = 'absolute';
    cv.style.inset = '0';
    cv.style.width = '100%';
    cv.style.height = '100%';
    cv.style.display = 'block';
    cv.style.zIndex = '0';
    this.app.stage.addChild(this.sky, this.stars);
    for (let i = 0; i < 3; i++) {
      const c = new Container();
      this.app.stage.addChild(c);
      this.ridges.push({ container: c, factor: 0.12 + i * 0.16, factorY: 0.06 + i * 0.05, baseY: 0, periodPx: 900 });
    }
    this.app.stage.addChild(this.world);
    this.world.addChild(this.terrainG, this.propsG, this.gatesG, this.pickupsG, this.bikeG, this.particleG);
    this.resize();
    this.ready = true;
  }

  resize() {
    const w = this.app.renderer.width / this.app.renderer.resolution;
    const h = this.app.renderer.height / this.app.renderer.resolution;
    this.width = w;
    this.height = h;
    const metresTall = VIEW_METRES;
    this.ppm = h / metresTall;
    this.drawSky();
    this.drawRidges();
  }

  private drawSky() {
    if (!this.theme) return;
    const t = this.theme;
    const g = this.sky;
    g.clear();
    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: t.skyTop },
        { offset: 0.55, color: t.skyMid },
        { offset: 1, color: t.skyLow },
      ],
    });
    g.rect(0, 0, this.width, this.height);
    g.fill(grad);
    // Sun / moon with glow.
    const sx = this.width * 0.72;
    const sy = this.height * 0.34;
    for (let i = 5; i >= 1; i--) {
      g.circle(sx, sy, 26 + i * 30);
      g.fill({ color: t.sunGlow, alpha: 0.05 + (5 - i) * 0.012 });
    }
    g.circle(sx, sy, 40);
    g.fill({ color: t.sun, alpha: 0.95 });
    // Haze band at the horizon.
    const hz = this.height * 0.62;
    const haze = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: t.haze },
        { offset: 1, color: t.haze },
      ],
    });
    g.rect(0, hz - this.height * 0.1, this.width, this.height * 0.16);
    g.fill({ color: t.haze, alpha: 0.12 });
    void haze;

    const stars = this.stars;
    stars.clear();
    if (t.starOpacity > 0.01) {
      const rnd = mulberry32(1337);
      for (let i = 0; i < 90; i++) {
        const x = rnd() * this.width;
        const y = rnd() * this.height * 0.6;
        const r = rnd() * 1.6 + 0.4;
        stars.circle(x, y, r);
        stars.fill({ color: 0xffffff, alpha: (0.25 + rnd() * 0.6) * t.starOpacity });
      }
    }
  }

  private drawRidges() {
    if (!this.theme) return;
    const t = this.theme;
    const colors = [t.far, t.mid, t.near];
    const amp = [0.075, 0.1, 0.13];
    const freq = [1, 2, 3];
    this.ridges.forEach((layer, idx) => {
      layer.container.removeChildren();
      layer.periodPx = RIDGE_PERIOD * this.ppm * (0.5 + idx * 0.25);
      layer.baseY = this.height * (0.5 + idx * 0.06);
      const rnd = mulberry32(4242 + idx * 91);
      const phase = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
      const heights = [amp[idx], amp[idx] * 0.45, amp[idx] * 0.22];
      const ridgeY = (u: number) => {
        let y = 0;
        for (let k = 0; k < 3; k++) {
          y += heights[k] * Math.sin(2 * Math.PI * freq[k] * u + phase[k]);
        }
        return y;
      };
      const drawTile = (tile: Graphics, offset: number) => {
        const W = layer.periodPx;
        const pts: number[] = [];
        const steps = 60;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          pts.push(offset + u * W, ridgeY(u) * this.height);
        }
        pts.push(offset + W, this.height * 1.2);
        pts.push(offset, this.height * 1.2);
        tile.poly(pts);
        tile.fill({ color: colors[idx], alpha: idx === 2 ? 0.95 : 0.8 });
        // a lighter rim on the ridge line
        tile.moveTo(offset, ridgeY(0) * this.height);
        for (let i = 1; i <= steps; i++) {
          const u = i / steps;
          tile.lineTo(offset + u * W, ridgeY(u) * this.height);
        }
        tile.stroke({ width: 1.5, color: colors[idx], alpha: 0.0 });
      };
      for (let k = -2; k <= 2; k++) {
        const tile = new Graphics();
        drawTile(tile, k * layer.periodPx);
        layer.container.addChild(tile);
      }
      layer.container.y = layer.baseY;
    });
  }

  setLevel(level: LevelDef, terrain: Terrain) {
    this.level = level;
    this.theme = level.theme;
    this.drawSky();
    this.drawRidges();

    this.terrainG.clear();
    drawTerrain(this.terrainG, level, level.theme);

    this.gatesG.clear();
    drawStartGate(this.gatesG, level);
    drawFinish(this.gatesG, level, level.theme);
    level.checkpoints.forEach((c) => drawCheckpoint(this.gatesG, c.x, c.y, false));
    void terrain;
  }

  /** Redraw everything that changes per frame. */
  render(
    camera: CameraState,
    opts: {
      terrain: Terrain;
      time: number;
      activeCheckpoint: number;
      drawBike: (g: Graphics) => void;
      drawParticles: (g: Graphics) => void;
      crashed: boolean;
    }
  ) {
    const s = this.ppm * camera.zoom;
    this.world.scale.set(s, -s);
    this.world.position.set(
      this.width / 2 - camera.x * s + camera.shakeX,
      this.height / 2 + camera.y * s + camera.shakeY
    );

    this.ridges.forEach((layer) => {
      const shift = -camera.x * layer.factor * s;
      const wrapped = ((shift % layer.periodPx) + layer.periodPx) % layer.periodPx;
      layer.container.x = wrapped - layer.periodPx * 2;
      layer.container.y = layer.baseY + camera.y * layer.factorY * s * 0.35;
    });

    this.propsG.clear();
    drawProps(this.propsG, opts.terrain, opts.time);

    this.pickupsG.clear();
    for (const p of opts.terrain.pickups) {
      if (p.collected) continue;
      drawPickup(this.pickupsG, p.pos.x, p.pos.y, p.phase, opts.time);
    }

    this.gatesG.clear();
    if (this.level) {
      drawStartGate(this.gatesG, this.level);
      drawFinish(this.gatesG, this.level, this.level.theme);
      this.level.checkpoints.forEach((c, i) =>
        drawCheckpoint(this.gatesG, c.x, c.y, i === opts.activeCheckpoint)
      );
    }

    this.bikeG.clear();
    opts.drawBike(this.bikeG);

    this.particleG.clear();
    opts.drawParticles(this.particleG);
  }
}
