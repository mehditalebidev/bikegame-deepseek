/**
 * DOM user interface: HUD, menus, overlays. The canvas stays untouched behind it.
 */
import { formatTime, type LevelRecord } from '../core/progress.ts';
import { BIKE_PRESETS } from '../core/params.ts';

export interface LevelCard {
  id: string;
  name: string;
  subtitle: string;
  locked: boolean;
  record?: LevelRecord;
  targetTime: number;
}

export interface HudState {
  levelName: string;
  time: number;
  fuel: number;
  fuelMax: number;
  speedKmh: number;
  cans: number;
  cansTotal: number;
  progress: number;
  checkpoints: number[];
  reachedCheckpoints: number;
  alive: boolean;
}

export interface CompleteStats {
  levelName: string;
  time: number;
  bestTime?: number;
  stars: number;
  starDetail: { time: boolean; clean: boolean; fuel: boolean };
  crashes: number;
  fuelLeft: number;
  cans: number;
  cansTotal: number;
  targetTime: number;
  hasNext: boolean;
}

export interface Handlers {
  onPlay: () => void;
  onSelectLevel: (index: number) => void;
  onRestart: () => void;
  onResume: () => void;
  onQuit: () => void;
  onNext: () => void;
  onVolume: (v: number) => void;
  onMute: (m: boolean) => void;
  onBike: (id: string) => void;
  onControls: () => void;
  onBack: () => void;
  onReset: () => void;
}

export type ScreenName = 'menu' | 'levels' | 'controls' | 'settings' | 'pause' | 'fail' | 'complete' | 'none';

export class UI {
  private root: HTMLElement;
  private handlers: Handlers;
  private hud: HTMLElement;
  private screens = new Map<string, HTMLElement>();
  private els!: {
    time: HTMLElement;
    fuelFill: HTMLElement;
    fuelBar: HTMLElement;
    fuelValue: HTMLElement;
    speed: HTMLElement;
    cans: HTMLElement;
    levelName: HTMLElement;
    levelSub: HTMLElement;
    progressFill: HTMLElement;
    progressTrack: HTMLElement;
    hint: HTMLElement;
    menuBike: HTMLElement;
    settingsBike: HTMLElement;
    levelGrid: HTMLElement;
    volume: HTMLInputElement;
    mute: HTMLInputElement;
    completeTitle: HTMLElement;
    completeBody: HTMLElement;
    completeStars: HTMLElement;
    completeNext: HTMLButtonElement;
    failTitle: HTMLElement;
    failBody: HTMLElement;
    pauseSub: HTMLElement;
  };
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private tutorialEl: HTMLElement;
  private flashEl: HTMLElement;
  private current: ScreenName = 'menu';
  private tutorialTimer = 0;

  constructor(root: HTMLElement, handlers: Handlers) {
    this.root = root;
    this.handlers = handlers;
    root.innerHTML = TEMPLATES;
    this.hud = root.querySelector('#hud')!;
    this.toastEl = root.querySelector('#toast')!;
    this.tutorialEl = root.querySelector('#tutorial')!;
    this.flashEl = root.querySelector('#flash')!;
    for (const el of root.querySelectorAll<HTMLElement>('.screen')) {
      this.screens.set(el.dataset.screen!, el);
    }
    this.els = {
      time: root.querySelector('#hud-time')!,
      fuelFill: root.querySelector('#hud-fuel-fill')!,
      fuelBar: root.querySelector('#hud-fuel-bar')!,
      fuelValue: root.querySelector('#hud-fuel-value')!,
      speed: root.querySelector('#hud-speed')!,
      cans: root.querySelector('#hud-cans')!,
      levelName: root.querySelector('#hud-level-name')!,
      levelSub: root.querySelector('#hud-level-sub')!,
      progressFill: root.querySelector('#hud-progress-fill')!,
      progressTrack: root.querySelector('#hud-progress-track')!,
      hint: root.querySelector('#hint')!,
      menuBike: root.querySelector('#menu-bike')!,
      settingsBike: root.querySelector('#settings-bike')!,
      levelGrid: root.querySelector('#level-grid')!,
      volume: root.querySelector('#volume') as HTMLInputElement,
      mute: root.querySelector('#mute') as HTMLInputElement,
      completeTitle: root.querySelector('#complete-title')!,
      completeBody: root.querySelector('#complete-body')!,
      completeStars: root.querySelector('#complete-stars')!,
      completeNext: root.querySelector('#btn-complete-next') as HTMLButtonElement,
      failTitle: root.querySelector('#fail-title')!,
      failBody: root.querySelector('#fail-body')!,
      pauseSub: root.querySelector('#pause-sub')!,
    };
    this.bind();
  }

  private bind() {
    const click = (sel: string, fn: () => void) => {
      const el = this.root.querySelector<HTMLElement>(sel);
      el?.addEventListener('click', () => {
        fn();
      });
    };
    click('#btn-play', () => this.handlers.onPlay());
    click('#btn-levels', () => this.showScreen('levels'));
    click('#btn-controls', () => this.showScreen('controls'));
    click('#btn-settings', () => this.showScreen('settings'));
    click('#btn-levels-back', () => this.showScreen('menu'));
    click('#btn-controls-back', () => this.showScreen('menu'));
    click('#btn-settings-back', () => this.showScreen('menu'));
    click('#btn-pause-resume', () => this.handlers.onResume());
    click('#btn-pause-restart', () => this.handlers.onRestart());
    click('#btn-pause-quit', () => this.handlers.onQuit());
    click('#btn-fail-restart', () => this.handlers.onRestart());
    click('#btn-fail-quit', () => this.handlers.onQuit());
    click('#btn-complete-next', () => this.handlers.onNext());
    click('#btn-complete-restart', () => this.handlers.onRestart());
    click('#btn-complete-quit', () => this.handlers.onQuit());
    click('#btn-reset', () => this.handlers.onReset());
    this.els.volume.addEventListener('input', () => this.handlers.onVolume(Number(this.els.volume.value)));
    this.els.mute.addEventListener('change', () => this.handlers.onMute(this.els.mute.checked));
  }

  // --------------------------------------------------------------- screens
  showScreen(name: ScreenName) {
    for (const [key, el] of this.screens) {
      el.classList.toggle('show', key === name);
    }
    this.current = name;
    this.hud.classList.toggle('show', name === 'none');
  }

  get currentScreen() {
    return this.current;
  }

  setLevels(cards: LevelCard[]) {
    this.els.levelGrid.innerHTML = cards
      .map((c, i) => {
        const stars = c.record ? c.record.stars : 0;
        const starHtml = [0, 1, 2]
          .map((s) => `<span class="${s < stars ? '' : 'off'}">★</span>`)
          .join('');
        const time = c.record ? formatTime(c.record.bestTime) : '—';
        return `<button class="level-card ${c.locked ? 'locked' : ''}" data-level="${i}" ${c.locked ? 'disabled' : ''}>
          <h3>${i + 1}. ${c.name}</h3>
          <p>${c.subtitle}</p>
          <div class="level-meta"><span>${c.locked ? 'Locked' : 'Best ' + time}</span><span class="stars">${starHtml}</span></div>
        </button>`;
      })
      .join('');
    this.els.levelGrid.querySelectorAll<HTMLElement>('[data-level]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.level);
        if (el.classList.contains('locked')) return;
        this.handlers.onSelectLevel(idx);
      });
    });
  }

  setBikeCards() {
    const html = BIKE_PRESETS.map(
      (b) => `<button class="bike-card" data-bike="${b.id}">
        <h3>${b.name}</h3><p>${b.blurb}</p>
      </button>`
    ).join('');
    for (const el of [this.els.menuBike, this.els.settingsBike]) {
      el.innerHTML = html;
      el.querySelectorAll<HTMLElement>('[data-bike]').forEach((card) => {
        card.addEventListener('click', () => this.handlers.onBike(card.dataset.bike!));
      });
    }
  }

  setSelectedBike(id: string) {
    for (const el of [this.els.menuBike, this.els.settingsBike]) {
      el.querySelectorAll<HTMLElement>('[data-bike]').forEach((card) => {
        card.classList.toggle('selected', card.dataset.bike === id);
      });
    }
  }

  setVolume(v: number, muted: boolean) {
    this.els.volume.value = String(v);
    this.els.mute.checked = muted;
  }

  // ------------------------------------------------------------------- HUD
  updateHud(s: HudState) {
    this.els.time.textContent = formatTime(s.time);
    const fuelPct = Math.max(0, Math.min(1, s.fuel / s.fuelMax));
    this.els.fuelFill.style.width = `${fuelPct * 100}%`;
    this.els.fuelValue.textContent = `${Math.max(0, Math.round(s.fuel))}%`;
    this.els.fuelBar.classList.toggle('low', fuelPct < 0.28 && fuelPct > 0.001);
    this.els.fuelBar.classList.toggle('empty', fuelPct <= 0.001);
    this.els.speed.textContent = String(Math.round(s.speedKmh));
    this.els.cans.textContent = `${s.cans}/${s.cansTotal}`;
    this.els.levelName.textContent = s.levelName;
    this.els.progressFill.style.width = `${Math.max(0, Math.min(1, s.progress)) * 100}%`;
    const pins = s.checkpoints
      .map(
        (cp, i) =>
          `<div class="cp-pin ${i < s.reachedCheckpoints ? 'reached' : ''}" style="left:${(cp * 100).toFixed(2)}%"></div>`
      )
      .join('');
    this.els.progressTrack.querySelectorAll('.cp-pin').forEach((e) => e.remove());
    this.els.progressTrack.insertAdjacentHTML('beforeend', pins);
  }

  setHint(text: string) {
    this.els.hint.textContent = text;
    this.els.hint.style.opacity = text ? '1' : '0';
  }

  setLevelInfo(name: string, subtitle: string) {
    this.els.levelName.textContent = name;
    this.els.levelSub.textContent = subtitle;
  }

  showTutorial(seconds = 9) {
    this.tutorialEl.classList.add('show');
    this.tutorialTimer = seconds;
  }

  hideTutorial() {
    this.tutorialEl.classList.remove('show');
    this.tutorialTimer = 0;
  }

  get tutorialVisible() {
    return this.tutorialEl.classList.contains('show');
  }

  tick(dt: number) {
    if (this.tutorialTimer > 0) {
      this.tutorialTimer -= dt;
      if (this.tutorialTimer <= 0) this.hideTutorial();
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
  }

  toast(text: string, seconds = 2) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }

  flash() {
    this.flashEl.classList.remove('hit');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('hit');
  }

  showPause(subtitle: string) {
    this.els.pauseSub.textContent = subtitle;
    this.showScreen('pause');
  }

  showFail(cause: string, body: string) {
    this.els.failTitle.textContent = cause;
    this.els.failBody.textContent = body;
    this.showScreen('fail');
  }

  showComplete(stats: CompleteStats) {
    this.els.completeTitle.textContent = `${stats.levelName} cleared`;
    const rows: string[] = [];
    rows.push(row('Time', `${formatTime(stats.time)} / target ${formatTime(stats.targetTime)}`));
    if (stats.bestTime !== undefined) rows.push(row('Personal best', formatTime(stats.bestTime)));
    rows.push(row('Crashes', String(stats.crashes)));
    rows.push(row('Fuel left', `${Math.round(stats.fuelLeft)}%`));
    rows.push(row('Cans collected', `${stats.cans}/${stats.cansTotal}`));
    this.els.completeBody.innerHTML = `<dl class="kv">${rows.join('')}</dl>`;
    const detail = stats.starDetail;
    this.els.completeStars.innerHTML = [
      star(detail.time, 'Under target time'),
      star(detail.clean, 'No crashes'),
      star(detail.fuel, 'Fuel efficient'),
    ].join('');
    this.els.completeNext.disabled = !stats.hasNext;
    this.els.completeNext.style.opacity = stats.hasNext ? '1' : '0.45';
    this.showScreen('complete');
  }
}

function row(k: string, v: string) {
  return `<dt>${k}</dt><dd>${v}</dd>`;
}

function star(on: boolean, title: string) {
  return `<span class="${on ? '' : 'off'}" title="${title}">★</span>`;
}

const TEMPLATES = /* html */ `
<div id="hud" class="layer">
  <div class="hud-row">
    <div class="panel">
      <div class="level-title" id="hud-level-name">Level</div>
      <div class="level-sub" id="hud-level-sub"></div>
      <div class="progress-track" id="hud-progress-track">
        <div class="progress-fill" id="hud-progress-fill"></div>
      </div>
    </div>
    <div class="panel" style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
      <div class="stat"><span class="label">Time</span><span class="value" id="hud-time">0:00.00</span></div>
      <div class="stat"><span class="label">Fuel cans</span><span class="value" id="hud-cans">0/0</span></div>
    </div>
  </div>
  <div class="hud-bottom">
    <div class="panel fuel-wrap">
      <div class="fuel-head"><span class="label" style="letter-spacing:.14em;color:var(--muted);font-size:.75em">Fuel</span><span class="value" id="hud-fuel-value">100%</span></div>
      <div class="fuel-bar" id="hud-fuel-bar"><div class="fuel-fill" id="hud-fuel-fill"></div></div>
    </div>
    <div class="hints" id="hint"></div>
    <div class="panel speedo">
      <div class="num" id="hud-speed">0</div>
      <div class="unit">KM/H</div>
    </div>
  </div>
</div>

<div class="screen layer" data-screen="menu">
  <div class="card">
    <h1 class="logo">Dustline MX</h1>
    <p class="tagline">Physics motocross · ride the line · keep the tank alive</p>
    <div class="btn-row">
      <button class="btn primary" id="btn-play">Ride</button>
      <button class="btn" id="btn-levels">Tracks</button>
      <button class="btn" id="btn-controls">Controls</button>
      <button class="btn" id="btn-settings">Settings</button>
    </div>
    <div class="section-title">Machine</div>
    <div class="bike-grid" id="menu-bike"></div>
  </div>
</div>

<div class="screen layer" data-screen="levels">
  <div class="card">
    <h1 class="logo" style="font-size:1.8em">Tracks</h1>
    <p class="tagline">Finish a track to unlock the next one</p>
    <div class="grid" id="level-grid"></div>
    <div class="btn-row"><button class="btn ghost" id="btn-levels-back">Back</button></div>
  </div>
</div>

<div class="screen layer" data-screen="controls">
  <div class="card">
    <h1 class="logo" style="font-size:1.8em">Controls</h1>
    <div class="keys">
      <div class="key-row"><kbd>W</kbd><kbd>↑</kbd><span>Throttle</span></div>
      <div class="key-row"><kbd>S</kbd><kbd>↓</kbd><span>Brake / reverse</span></div>
      <div class="key-row"><kbd>A</kbd><kbd>←</kbd><span>Lean back — lift the front wheel</span></div>
      <div class="key-row"><kbd>D</kbd><kbd>→</kbd><span>Lean forward — pin the front down</span></div>
      <div class="key-row"><kbd>Space</kbd><span>Restart after a crash</span></div>
      <div class="key-row"><kbd>R</kbd><span>Restart the track</span></div>
      <div class="key-row"><kbd>Esc</kbd><span>Pause</span></div>
    </div>
    <div class="section-title">Rider's notes</div>
    <dl class="kv">
      <dt>Wheelies</dt><dd>Throttle + lean back on the ground</dd>
      <dt>Air control</dt><dd>Lean back for a backflip, forward to bring the nose down</dd>
      <dt>Landings</dt><dd>Match the slope — landing sideways or upside down hurts</dd>
      <dt>Fuel</dt><dd>Canisters are your only fuel. Idling burns it too.</dd>
      <dt>Checkpoints</dt><dd>Flags you pass let you retry from there after a crash</dd>
    </dl>
    <div class="btn-row"><button class="btn ghost" id="btn-controls-back">Back</button></div>
  </div>
</div>

<div class="screen layer" data-screen="settings">
  <div class="card">
    <h1 class="logo" style="font-size:1.8em">Settings</h1>
    <div class="section-title">Sound</div>
    <div class="slider-row">
      <span style="min-width:70px">Volume</span>
      <input type="range" id="volume" min="0" max="1" step="0.05" />
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="mute" /> Mute</label>
    </div>
    <div class="section-title">Machine</div>
    <div class="bike-grid" id="settings-bike"></div>
    <div class="section-title">Progress</div>
    <div class="btn-row"><button class="btn ghost" id="btn-reset">Reset all progress</button></div>
    <div class="btn-row"><button class="btn ghost" id="btn-settings-back">Back</button></div>
  </div>
</div>

<div class="screen layer" data-screen="pause">
  <div class="card" style="max-width:520px">
    <h1 class="logo" style="font-size:1.8em">Paused</h1>
    <p class="tagline" id="pause-sub"></p>
    <div class="btn-row">
      <button class="btn primary" id="btn-pause-resume">Resume</button>
      <button class="btn" id="btn-pause-restart">Restart</button>
      <button class="btn ghost" id="btn-pause-quit">Quit to menu</button>
    </div>
  </div>
</div>

<div class="screen layer" data-screen="fail">
  <div class="card" style="max-width:560px">
    <h1 class="result-big bad" id="fail-title">Crashed</h1>
    <p class="tagline" id="fail-body"></p>
    <div class="btn-row">
      <button class="btn primary" id="btn-fail-restart">Retry</button>
      <button class="btn ghost" id="btn-fail-quit">Quit to menu</button>
    </div>
  </div>
</div>

<div class="screen layer" data-screen="complete">
  <div class="card" style="max-width:620px">
    <h1 class="result-big good" id="complete-title">Cleared</h1>
    <div class="star-row" id="complete-stars"></div>
    <div id="complete-body"></div>
    <div class="btn-row">
      <button class="btn primary" id="btn-complete-next">Next track</button>
      <button class="btn" id="btn-complete-restart">Ride again</button>
      <button class="btn ghost" id="btn-complete-quit">Menu</button>
    </div>
  </div>
</div>

<div class="center-hint layer" id="center-hint" style="display:none"></div>
<div class="toast" id="toast"></div>
<div class="tutorial" id="tutorial">
  <div class="key-row"><kbd>W</kbd><span>Throttle</span></div>
  <div class="key-row"><kbd>S</kbd><span>Brake</span></div>
  <div class="key-row"><kbd>A</kbd><kbd>D</kbd><span>Lean / rotate</span></div>
  <div class="key-row"><kbd>Esc</kbd><span>Pause</span></div>
</div>
<div class="flash" id="flash"></div>
<div class="vignette"></div>
`;
