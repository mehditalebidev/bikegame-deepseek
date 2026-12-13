import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://127.0.0.1:5174/', { waitUntil: 'load' });
await p.waitForTimeout(1500);
const key = (code, down) => p.evaluate(([c, d]) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c })), [code, down]);

// 1: chasm big jump, mid air
await p.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(3);
  const lvl = g.levelList[3];
  g.debugSetFuel(72);
  const lip = 78;
  g.debugTeleport(lip - 26, g.debugGroundY(lip - 26) + 1.2);
  g.debugSnapCamera();
});
await key('KeyW', true);
await p.waitForTimeout(2600);
await p.screenshot({ path: '/tmp/opencode/final-jump.png' });
await key('KeyW', false);
console.log('jump', await p.evaluate(() => JSON.stringify(window.dustline.game.debugInfo)));

// 2: crash + ragdoll
await p.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(3);
  g.debugTeleport(60, 5, Math.PI * 0.9);
});
await p.waitForTimeout(2200);
await p.screenshot({ path: '/tmp/opencode/final-crash.png' });
console.log('crash', await p.evaluate(() => JSON.stringify(window.dustline.game.debugInfo)));

// 3: dump machinery, low fuel
await p.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(2);
  g.debugSetFuel(14);
  g.debugTeleport(150, g.debugGroundY(150) + 1.2);
  g.debugSnapCamera();
});
await p.waitForTimeout(900);
await p.screenshot({ path: '/tmp/opencode/final-dump.png' });

// 4: checkpoint + tutorial on the first track
await p.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(0);
  g.debugTeleport(100, g.debugGroundY(100) + 1.2);
  g.debugSnapCamera();
});
await p.waitForTimeout(900);
await p.screenshot({ path: '/tmp/opencode/final-gully.png' });
await b.close();
