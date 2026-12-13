/** Local-storage progression: unlocked levels, best times, settings. */

export interface LevelRecord {
  bestTime: number;
  stars: number;
  crashes: number;
}

export interface Settings {
  volume: number;
  muted: boolean;
  bike: string;
}

interface SaveData {
  unlocked: number;
  records: Record<string, LevelRecord>;
  settings: Settings;
}

const KEY = 'dustline-mx.save.v1';

const DEFAULTS: SaveData = {
  unlocked: 1,
  records: {},
  settings: { volume: 0.7, muted: false, bike: 'trailfox' },
};

export class Progress {
  data: SaveData;

  constructor() {
    this.data = load();
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* private mode — progression just will not persist */
    }
  }

  get unlocked() {
    return this.data.unlocked;
  }

  get settings() {
    return this.data.settings;
  }

  record(levelId: string, time: number, stars: number, crashes: number) {
    const prev = this.data.records[levelId];
    if (!prev || time < prev.bestTime) {
      this.data.records[levelId] = { bestTime: time, stars: Math.max(stars, prev?.stars ?? 0), crashes };
    } else {
      prev.stars = Math.max(prev.stars, stars);
    }
    this.save();
  }

  get(levelId: string): LevelRecord | undefined {
    return this.data.records[levelId];
  }

  unlock(index: number) {
    if (index + 1 > this.data.unlocked) {
      this.data.unlocked = Math.min(99, index + 1);
      this.save();
    }
  }

  setBike(id: string) {
    this.data.settings.bike = id;
    this.save();
  }

  setVolume(v: number) {
    this.data.settings.volume = Math.max(0, Math.min(1, v));
    this.save();
  }

  setMuted(m: boolean) {
    this.data.settings.muted = m;
    this.save();
  }

  reset() {
    this.data = structuredClone(DEFAULTS);
    this.save();
  }
}

function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      unlocked: parsed.unlocked ?? 1,
      records: parsed.records ?? {},
      settings: { ...DEFAULTS.settings, ...(parsed.settings ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '--:--';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
}
