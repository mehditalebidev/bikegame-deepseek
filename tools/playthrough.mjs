/** Plays the game through the real UI for a while and reports state + errors. */
import { chromium } from 'playwright-core';
const URL = process.env.URL || 'http://127.0.0.1:5174/';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
await p.goto(URL, { waitUntil: 'load' });
await p.waitForTimeout(1500);
await p.locator('#btn-play').click();
await p.waitForTimeout(500);
// drive with real key holds, leaning to stay upright
await p.keyboard.down('w');
for (let i = 0; i < 24; i++) {
  await p.waitForTimeout(1000);
  const d = await p.evaluate(() => window.dustline.game.debugInfo);
  if (i % 6 === 0) console.log(`t=${d.time.toFixed(0)}s x=${d.x.toFixed(0)} speed=${d.speed} fuel=${d.fuel} cans=${d.cans} phase=${d.phase}`);
  if (d.phase === 'crashed') { await p.keyboard.press(' '); await p.waitForTimeout(800); }
  if (d.phase === 'failed') { await p.locator('#btn-fail-restart').click(); await p.waitForTimeout(600); }
  if (d.phase === 'complete') { console.log('completed in', d.time.toFixed(1), 's'); break; }
}
await p.keyboard.up('w');
const final = await p.evaluate(() => window.dustline.game.debugInfo);
console.log('final:', JSON.stringify(final));
console.log('errors:', JSON.stringify(errors.slice(0, 5)));
await p.screenshot({ path: '/tmp/opencode/playthrough.png' });
await b.close();
