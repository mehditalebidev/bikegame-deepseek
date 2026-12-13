import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://127.0.0.1:5174/', { waitUntil: 'load' });
await p.waitForTimeout(1400);
// tutorial on first ride
await p.evaluate(() => window.dustline.game.startLevel(0));
await p.waitForTimeout(1200);
await p.screenshot({ path: '/tmp/opencode/final-tutorial.png' });
// fail screen
await p.evaluate(() => { const g = window.dustline.game; g.startLevel(0); g.debugSetFuel(0.3); });
for (let i = 0; i < 12; i++) { await p.waitForTimeout(600); if (await p.evaluate(() => window.dustline.game.debugInfo.phase === 'failed')) break; }
await p.screenshot({ path: '/tmp/opencode/final-fail.png' });
// pause screen
await p.evaluate(() => window.dustline.game.startLevel(1));
await p.waitForTimeout(600);
await p.keyboard.press('Escape');
await p.waitForTimeout(600);
await p.screenshot({ path: '/tmp/opencode/final-pause.png' });
// level select
await p.evaluate(() => { window.dustline.game.quitToMenu(); window.dustline.ui.showScreen('levels'); });
await p.waitForTimeout(500);
await p.screenshot({ path: '/tmp/opencode/final-levels.png' });
await b.close();
