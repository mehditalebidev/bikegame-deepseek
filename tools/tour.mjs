/** Visual tour: screenshots of each level at several points. */
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://127.0.0.1:5174/', { waitUntil: 'load' });
await p.waitForTimeout(1000);
const levels = await p.evaluate(() => window.dustline.game.levelList.map(l => ({ id: l.id, name: l.name, length: l.finishX, cans: l.pickups.length, cps: l.checkpoints.map(c => c.x) })));
console.log(JSON.stringify(levels, null, 0));
const only = process.env.LVL;
for (let i = 0; i < levels.length; i++) {
  if (only !== undefined && String(i) !== only) continue;
  const lvl = levels[i];
  const spots = process.env.XS ? process.env.XS.split(',').map(Number) : [0.08, 0.3, 0.55, 0.8].map(f => Math.round(lvl.length * f));
  for (const x of spots) {
    await p.evaluate(([idx, px]) => {
      const g = window.dustline.game;
      g.startLevel(idx);
      const y = g.debugGroundY(px) + 1.0;
      g.debugTeleport(px, y);
      g.debugSnapCamera();
      window.dustline.ui.hideTutorial();
    }, [i, x]);
    await p.waitForTimeout(500);
    await p.evaluate(() => window.dustline.game.debugSnapCamera());
    await p.waitForTimeout(250);
    await p.screenshot({ path: `/tmp/opencode/tour-${i}-${x}.png` });
    console.log('shot', i, lvl.id, x);
  }
}
await b.close();
