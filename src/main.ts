import './styles.css';
import { GameAudio } from './core/audio.ts';
import { Input } from './core/input.ts';
import { Progress } from './core/progress.ts';
import { Game } from './game/game.ts';
import { Scene } from './render/scene.ts';
import { UI } from './ui/ui.ts';

const appEl = document.getElementById('app')!;
const uiEl = document.getElementById('ui')!;

const scene = new Scene();
await scene.init(appEl);

const progress = new Progress();
const input = new Input();
const audio = new GameAudio();

const ui = new UI(uiEl, {
  onPlay: () => {
    const campaign = game.levelList.length - 1; // last entry is the test track
    const start = Math.min(Math.max(0, progress.unlocked - 1), campaign - 1);
    game.startLevel(start);
  },
  onSelectLevel: (i) => game.startLevel(i),
  onRestart: () => game.startLevel(game.currentLevelIndex),
  onResume: () => game.resume(),
  onQuit: () => game.quitToMenu(),
  onNext: () => game.nextLevel(),
  onVolume: (v) => {
    progress.setVolume(v);
    audio.setVolume(v);
  },
  onMute: (m) => {
    progress.setMuted(m);
    audio.setMuted(m);
  },
  onBike: (id) => {
    game.setBike(id);
    audio.uiClick();
  },
  onControls: () => ui.showScreen('controls'),
  onBack: () => ui.showScreen('menu'),
  onReset: () => {
    progress.reset();
    game.refreshCards();
    ui.setVolume(progress.settings.volume, progress.settings.muted);
    audio.setVolume(progress.settings.volume);
    audio.setMuted(progress.settings.muted);
  },
});

const game = new Game(scene, ui, input, audio, progress);
game.showMenu();

// Audio needs a user gesture before it can start.
const unlock = () => void audio.unlock();
window.addEventListener('pointerdown', unlock, { once: true });
window.addEventListener('keydown', unlock, { once: true });

scene.app.ticker.add(() => {
  game.frame(scene.app.ticker.deltaMS);
});

// Handy for debugging from the console / automated checks.
(window as unknown as { dustline: unknown }).dustline = { game, scene, ui, progress, audio };
