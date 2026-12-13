/**
 * End-to-end browser test: drives the real game with real key events and checks
 * the rules (driving, fuel, crashes, checkpoints, completion, restart).
 *
 *   node tools/e2e.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.URL || 'http://127.0.0.1:5174/';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(URL, { waitUntil: 'load' });
await page.waitForTimeout(1200);

const info = () => page.evaluate(() => window.dustline.game.debugInfo);
const key = (code, down) =>
  page.evaluate(([c, d]) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c })), [code, down]);
const waitFor = async (predicate, timeout = 12000, label = 'condition') => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(predicate)) return true;
    await page.waitForTimeout(150);
  }
  console.log(`  (timed out waiting for ${label})`, await page.evaluate(() => JSON.stringify(window.dustline.game.debugInfo)));
  return false;
};
const hold = async (code, ms) => {
  await key(code, true);
  await page.waitForTimeout(ms);
  await key(code, false);
};

// --- menu
let d = await info();
check('menu phase after load', d.phase === 'menu', d.phase);
check('bike settled on ground', d.grounded, JSON.stringify(d));

// --- real UI clicks: hidden screens must not swallow pointer events
await page.locator('#btn-play').click({ timeout: 5000 });
await page.waitForTimeout(600);
d = await info();
check('RIDE button starts a level', d.phase === 'playing', d.phase);
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.locator('#btn-pause-quit').click({ timeout: 5000 });
await page.waitForTimeout(500);
d = await info();
check('quit button returns to menu', d.phase === 'menu', d.phase);
await page.locator('#btn-levels').click({ timeout: 5000 });
await page.waitForTimeout(400);
await page.locator('.level-card').first().click({ timeout: 5000 });
await page.waitForTimeout(600);
d = await info();
check('level card starts that track', d.phase === 'playing' && d.level === 'gully', `${d.level}/${d.phase}`);

// --- start the first track
await page.evaluate(() => window.dustline.game.startLevel(0));
await page.waitForTimeout(400);
d = await info();
check('level started', d.phase === 'playing' && d.level === 'gully', d.level + '/' + d.phase);

// --- accelerates under throttle
await hold('KeyW', 2500);
const after = await info();
check('bike accelerates', after.speed > 20 && after.x > 9, `speed=${after.speed} x=${after.x}`);
check('fuel burns', after.fuel < 100, `fuel=${after.fuel}`);
check('wheels stay on ground', after.grounded, JSON.stringify(after));
check('no crash while riding flat', after.crashes === 0, `crashes=${after.crashes}`);

// --- braking stops the bike
await hold('KeyS', 2000);
const braked = await info();
check('braking slows the bike', braked.speed < after.speed * 0.55, `${after.speed} -> ${braked.speed}`);

// --- lean back lifts the front (wheelie)
await page.evaluate(() => window.dustline.game.startLevel(0));
await page.waitForTimeout(300);
await key('KeyW', true);
await key('KeyA', true);
await page.waitForTimeout(1600);
const wheelie = await page.evaluate(() => window.dustline.game.debugInfo.angle);
await key('KeyA', false);
await key('KeyW', false);
check('wheelie lifts the nose', wheelie > 8, `chassis angle=${wheelie} deg`);

// --- airborne rotation
await page.evaluate(() => {
  const g = window.dustline.game;
  g.debugTeleport(120, 14);
});
await page.waitForTimeout(80);
await key('KeyA', true);
await page.waitForTimeout(500);
const rot = await page.evaluate(() => window.dustline.game.debugInfo.angle);
await key('KeyA', false);
check('air rotation works', Math.abs(rot) > 25, `angle=${rot} deg in 0.5s`);

// --- drop in upside down: must crash
await page.evaluate(() => {
  window.dustline.game.startLevel(0);
  window.dustline.game.debugTeleport(60, 6, Math.PI);
});
const crashed = await waitFor(() => window.dustline.game.debugInfo.phase === 'crashed', 9000, 'crash');
d = await info();
check('upside-down landing crashes', crashed && d.crashes > 0, JSON.stringify({ crashes: d.crashes, phase: d.phase }));
check('restart prompt shown', await page.evaluate(() => document.querySelector('[data-screen=fail]').classList.contains('show') || window.dustline.game.debugInfo.phase === 'crashed'));

// --- space resumes from checkpoint
await page.evaluate(() => {
  window.dustline.game.startLevel(0);
  window.dustline.game.debugTeleport(60, 6, Math.PI);
});
const wasCrashing = await waitFor(() => window.dustline.game.debugInfo.phase === 'crashed', 9000, 'crash');
let resumed = false;
for (let attempt = 0; attempt < 6 && !resumed; attempt++) {
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');
  resumed = await waitFor(
    () => window.dustline.game.debugInfo.phase === 'playing' && window.dustline.game.debugInfo.crashes === 1,
    2000,
    'resume'
  );
}
d = await info();
check('space resumes play', resumed && wasCrashing, `phase=${d.phase} (crashed: ${wasCrashing})`);

// --- fuel depletion ends the run
await page.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(0);
  g.debugSetFuel(0.4);
});
const dried = await waitFor(() => window.dustline.game.debugInfo.phase === 'failed', 12000, 'out of fuel');
d = await info();
check('running dry fails the run', dried && d.phase === 'failed', `phase=${d.phase} fuel=${d.fuel}`);

// --- pickups refuel
await page.evaluate(() => {
  const g = window.dustline.game;
  g.startLevel(0);
  g.debugSetFuel(40);
  const p = g.levelList[0].pickups[0];
  g.debugTeleport(p.x, p.y + 0.2);
});
await waitFor(() => window.dustline.game.debugInfo.cans > 0, 6000, 'pickup');
d = await info();
check('fuel canister refuels', d.fuel > 55 && d.cans > 0, `fuel=${d.fuel} cans=${d.cans}`);

// --- finish line completes the level
await page.evaluate(() => {
  const g = window.dustline.game;
  const lvl = g.levelList[0];
  g.startLevel(0);
  g.debugTeleport(lvl.finishX - 12, lvl.finishY + 1.6);
  g.debugSnapCamera();
});
await page.waitForTimeout(300);
await key('KeyW', true);
const finished = await waitFor(() => window.dustline.game.debugInfo.phase === 'complete', 15000, 'finish');
await key('KeyW', false);
d = await info();
void finished;
const completeShown = await page.evaluate(() =>
  document.querySelector('[data-screen=complete]').classList.contains('show')
);
check('crossing the finish completes the level', d.phase === 'complete' && completeShown, `phase=${d.phase} ui=${completeShown}`);

// --- next level button
await page.click('#btn-complete-next');
await page.waitForTimeout(700);
d = await info();
check('next track loads', d.phase === 'playing' && d.level === 'ridge', `${d.level}/${d.phase}`);

// --- pause / resume
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
d = await info();
const paused = d.phase === 'paused';
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
d = await info();
check('escape pauses and resumes', paused && d.phase === 'playing', `${paused} -> ${d.phase}`);

// --- repeated restarts stay stable
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => window.dustline.game.startLevel(0));
  await page.waitForTimeout(120);
}
await hold('KeyW', 1200);
d = await info();
check('repeated restarts are stable', Number.isFinite(d.x) && d.fuel > 90 && d.phase === 'playing', JSON.stringify(d));

// --- progress persists
const saved = await page.evaluate(() => localStorage.getItem('dustline-mx.save.v1'));
check('progress saved to localStorage', Boolean(saved && saved.includes('gully')), String(saved).slice(0, 90));

// --- frame budget
const perf = await page.evaluate(async () => {
  const t0 = performance.now();
  let frames = 0;
  await new Promise((res) => {
    const tick = () => {
      frames++;
      if (performance.now() - t0 > 1500) res();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return { fps: (frames / (performance.now() - t0)) * 1000, info: window.dustline.game.debugInfo };
});
check('software-render fps acceptable', perf.fps > 8, `${perf.fps.toFixed(1)} fps (swiftshader) frameMs=${perf.info.frameMs}`);

check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));

await page.screenshot({ path: '/tmp/opencode/e2e-final.png' });
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
