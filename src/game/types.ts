export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type GemType = 'emerald' | 'sapphire' | 'amber' | 'ruby';

export type SkinId = 'sunstone' | 'obsidian' | 'jade' | 'solar';

export type MapId = 'temple' | 'frost' | 'obsidian' | 'abyss';

export type FpsTarget = 30 | 60 | 120;

export interface SkinConfig {
  id: SkinId;
  name: string;
  tagline: string;
  primaryHex: number;
  secondaryHex: number;
  accentHex: number;
  visorHex: number;
  swatchPrimary: string;
  swatchAccent: string;
  swatchGlow: string;
}

export const FREE_SKINS: SkinConfig[] = [
  {
    id: 'sunstone',
    name: 'Sunstone Nomad',
    tagline: 'Ivory · Brass · Teal',
    primaryHex: 0xf4ece0,
    secondaryHex: 0xd9a14a,
    accentHex: 0x2f8f83,
    visorHex: 0xfbbf24,
    swatchPrimary: '#f4ece0',
    swatchAccent: '#d9a14a',
    swatchGlow: '#2ec4b6',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Warden',
    tagline: 'Basalt · Ember · Bronze',
    primaryHex: 0x22252b,
    secondaryHex: 0x9c6644,
    accentHex: 0xe63946,
    visorHex: 0xff5a1f,
    swatchPrimary: '#22252b',
    swatchAccent: '#e63946',
    swatchGlow: '#ff6b2b',
  },
  {
    id: 'jade',
    name: 'Jade Phantom',
    tagline: 'Jade · Silver · Mint',
    primaryHex: 0x1b4d45,
    secondaryHex: 0xdbeafe,
    accentHex: 0x45e3cf,
    visorHex: 0x7ae5d7,
    swatchPrimary: '#1b4d45',
    swatchAccent: '#45e3cf',
    swatchGlow: '#99f6e4',
  },
  {
    id: 'solar',
    name: 'Solar Sovereign',
    tagline: 'Gold · Lapis · Sunfire',
    primaryHex: 0xe09f3e,
    secondaryHex: 0x1e3a8a,
    accentHex: 0xfde047,
    visorHex: 0xfff7c2,
    swatchPrimary: '#e09f3e',
    swatchAccent: '#1e3a8a',
    swatchGlow: '#fde047',
  },
];

export interface MapThemeConfig {
  id: MapId;
  stage: number;
  name: string;
  difficulty: 'Normal' | 'Challenging' | 'Hard' | 'Extreme Finale';
  gridSize: number;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyLow: string;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  wallTint: number;
  capTint: number;
  floorTint: number;
  plinthTint: number;
  mesaTint: number;
  particleColor: number;
  particleMode: 'dust' | 'snow' | 'ember' | 'spore';
  monsterCount: number;
  keyCount: number;
  gemCount: number;
  accentCss: string;
}

export const MAP_THEMES: MapThemeConfig[] = [
  {
    id: 'temple',
    stage: 1,
    name: 'Sunstone Temple',
    difficulty: 'Normal',
    gridSize: 13,
    skyTop: '#3a6ea5',
    skyMid: '#89b4d8',
    skyHorizon: '#ebd1ad',
    skyLow: '#9c734c',
    bgHex: 0xc9dceb,
    fogHex: 0xd8cbb8,
    fogDensity: 0.011,
    hemiSky: 0x9ec5eb,
    hemiGround: 0x8f6239,
    keyColor: 0xfff1d0,
    keyIntensity: 2.2,
    rimColor: 0x7fb4e6,
    wallTint: 0xffffff,
    capTint: 0xe2c79a,
    floorTint: 0xd0c2ae,
    plinthTint: 0x8d7253,
    mesaTint: 0xd9b991,
    particleColor: 0xffe8b8,
    particleMode: 'dust',
    monsterCount: 1,
    keyCount: 2,
    gemCount: 8,
    accentCss: '#e09f3e',
  },
  {
    id: 'frost',
    stage: 2,
    name: 'Frost Citadel',
    difficulty: 'Challenging',
    gridSize: 15,
    skyTop: '#1e3a5f',
    skyMid: '#5a8ab0',
    skyHorizon: '#d7e8f5',
    skyLow: '#6f8ea8',
    bgHex: 0xb7d2e8,
    fogHex: 0xc8dceb,
    fogDensity: 0.014,
    hemiSky: 0xdbeafe,
    hemiGround: 0x4b6378,
    keyColor: 0xeef6ff,
    keyIntensity: 2.1,
    rimColor: 0x60a5fa,
    wallTint: 0xd6e6f2,
    capTint: 0xeff6ff,
    floorTint: 0xb0c8de,
    plinthTint: 0x4d6276,
    mesaTint: 0xd8e8f5,
    particleColor: 0xeff6ff,
    particleMode: 'snow',
    monsterCount: 1,
    keyCount: 3,
    gemCount: 10,
    accentCss: '#60a5fa',
  },
  {
    id: 'obsidian',
    stage: 3,
    name: 'Obsidian Vault',
    difficulty: 'Hard',
    gridSize: 17,
    skyTop: '#1f161a',
    skyMid: '#4c261d',
    skyHorizon: '#9c4324',
    skyLow: '#2a1612',
    bgHex: 0x3b1f1a,
    fogHex: 0x47251c,
    fogDensity: 0.016,
    hemiSky: 0xc26a48,
    hemiGround: 0x2a1815,
    keyColor: 0xffa66b,
    keyIntensity: 2.25,
    rimColor: 0xe63946,
    wallTint: 0x5c5354,
    capTint: 0x87543c,
    floorTint: 0x4b4342,
    plinthTint: 0x2b2121,
    mesaTint: 0x4f2c22,
    particleColor: 0xff7b29,
    particleMode: 'ember',
    monsterCount: 1,
    keyCount: 4,
    gemCount: 12,
    accentCss: '#f97316',
  },
  {
    id: 'abyss',
    stage: 4,
    name: 'Abyssal Sanctum',
    difficulty: 'Extreme Finale',
    gridSize: 19,
    skyTop: '#0d191e',
    skyMid: '#183738',
    skyHorizon: '#2a6660',
    skyLow: '#0e1b1c',
    bgHex: 0x152c2e,
    fogHex: 0x193536,
    fogDensity: 0.017,
    hemiSky: 0x5eead4,
    hemiGround: 0x182628,
    keyColor: 0xc4fff6,
    keyIntensity: 1.9,
    rimColor: 0x2ec4b6,
    wallTint: 0x627c7a,
    capTint: 0x439c8e,
    floorTint: 0x415654,
    plinthTint: 0x1d2b2b,
    mesaTint: 0x1f3636,
    particleColor: 0x5eead4,
    particleMode: 'spore',
    monsterCount: 2, // DOUBLE fast monsters in the hard finale!
    keyCount: 5,
    gemCount: 14,
    accentCss: '#2ec4b6',
  },
];

export interface ActiveEffectInfo {
  type: GemType;
  label: string;
  remaining: number;
  duration: number;
  color: string;
}

export interface MinimapData {
  rows: number;
  cols: number;
  walls: number[][];
  playerX: number;
  playerZ: number;
  playerYaw: number;
  exitX: number;
  exitZ: number;
  portalUnlocked: boolean;
  gems: Array<{ x: number; z: number; type: GemType; collected: boolean }>;
  keys: Array<{ x: number; z: number; collected: boolean; revealed: boolean }>;
  sentinels: Array<{ x: number; z: number; stunned: boolean }>;
  monsters: Array<{ x: number; z: number; stunned: boolean; chasing: boolean }>;
  boulders: Array<{ x: number; z: number }>;
}

export interface HudSnapshot {
  phase: GamePhase;
  stage: number;
  mapId: MapId;
  mapName: string;
  mapDifficulty: string;
  skinId: SkinId;
  fpsTarget: FpsTarget;
  isMobileDevice: boolean;
  score: number;
  bestScore: number;
  bestStage: number;
  timeElapsed: number;
  hp: number;
  maxHp: number;
  hasShield: boolean;
  gemsCollected: number;
  gemsRequired: number;
  gemsTotal: number;
  keysCollected: number;
  keysRequired: number;
  portalUnlocked: boolean;
  combo: number;
  comboTimer: number;
  dashCooldownRatio: number;
  airJumpReady: boolean;
  muted: boolean;
  contextLost: boolean;
  pointerLocked: boolean;
  compassAngleDeg: number | null;
  compassKind: 'gem' | 'key' | 'exit';
  monsterDistance: number;
  monsterChasing: boolean;
  monsterStunned: boolean;
  monsterCount: number;
  screenFlash: { color: string; opacity: number } | null;
  activeEffects: ActiveEffectInfo[];
  lastEffectToast: { id: number; text: string; color: string } | null;
  stageBonus: number;
  totalGemsRun: number;
  totalKeysRun: number;
  urnsBroken: number;
  damageTakenStage: number;
  minimap: MinimapData | null;
}

export const GEM_META: Record<
  GemType,
  {
    name: string;
    effectLabel: string;
    hex: number;
    css: string;
    emissive: number;
    points: number;
  }
> = {
  emerald: {
    name: 'Emerald',
    effectLabel: 'Speed Surge',
    hex: 0x2ec4b6,
    css: '#2EC4B6',
    emissive: 0x0d7a6f,
    points: 150,
  },
  sapphire: {
    name: 'Sapphire',
    effectLabel: 'Aegis Shield',
    hex: 0x3b82f6,
    css: '#3B82F6',
    emissive: 0x1d4ed8,
    points: 150,
  },
  amber: {
    name: 'Amber',
    effectLabel: 'Time Slow + Magnet',
    hex: 0xf59e0b,
    css: '#F59E0B',
    emissive: 0xb45309,
    points: 175,
  },
  ruby: {
    name: 'Ruby',
    effectLabel: 'Shockwave Nova',
    hex: 0xe63946,
    css: '#E63946',
    emissive: 0x9b1c26,
    points: 200,
  },
};
