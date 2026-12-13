import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:5174/', { waitUntil: 'load' });
await p.waitForTimeout(1500);
const res = await p.evaluate(async () => {
  const g = window.dustline.game;
  const out = {};
  // level build cost
  let t0 = performance.now();
  for (let i = 0; i < 5; i++) g.startLevel(4);
  out.levelBuildMs = (performance.now() - t0) / 5;
  // physics step cost
  const world = g.world ?? null;
  t0 = performance.now();
  for (let i = 0; i < 600; i++) g.world.step(1/120, 8, 3);
  out.stepMs = (performance.now() - t0) / 600;
  // full frame cost (render + logic) while riding
  g.startLevel(0);
  await new Promise((r) => setTimeout(r, 300));
  t0 = performance.now();
  const frames = 60;
  for (let i = 0; i < frames; i++) {
    await new Promise((r) => requestAnimationFrame(r));
  }
  out.frameMs = (performance.now() - t0) / frames;
  out.particles = g.debugInfo.particles;
  return out;
});
console.log(JSON.stringify(res, null, 1));
await b.close();
