import type { ConnectionStatus, GameMode, KillFeedItem } from './netProtocol';

export type JetPhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type JetCameraMode = 'chase' | 'cockpit';

export type FpsTarget = 30 | 60 | 120;

export type JetMapId = 'azure_peaks' | 'crimson_canyon' | 'glacier_twilight';

export type JetSkinId = 'valkyrie' | 'crimson_ace' | 'solar_viper' | 'phantom';

export interface JetSkinConfig {
  id: JetSkinId;
  name: string;
  code: string;
  hullHex: string;
  wingHex: string;
  stripeHex: string;
  wearHex: string;
  canopyTint: number;
  plasmaInner: number;
  plasmaOuter: number;
  swatchPrimary: string;
  swatchAccent: string;
  swatchPlasma: string;
}

export const JET_SKINS: JetSkinConfig[] = [
  {
    id: 'valkyrie',
    name: 'Valkyrie 07',
    code: '07',
    hullHex: '#9aa5b1',
    wingHex: '#4b5563',
    stripeHex: '#f59e0b',
    wearHex: '#dce4ec',
    canopyTint: 0x1b3650,
    plasmaInner: 0xfff7d6,
    plasmaOuter: 0x38bdf8,
    swatchPrimary: '#8a97a6',
    swatchAccent: '#f59e0b',
    swatchPlasma: '#38bdf8',
  },
  {
    id: 'crimson_ace',
    name: 'Crimson Ace',
    code: '12',
    hullHex: '#9f2a2b',
    wingHex: '#252930',
    stripeHex: '#fbbf24',
    wearHex: '#d9c6c2',
    canopyTint: 0x3b2615,
    plasmaInner: 0xfff3c4,
    plasmaOuter: 0xff6b2b,
    swatchPrimary: '#b91c1c',
    swatchAccent: '#fbbf24',
    swatchPlasma: '#ff6b2b',
  },
  {
    id: 'solar_viper',
    name: 'Solar Viper',
    code: '24',
    hullHex: '#c8a97e',
    wingHex: '#243447',
    stripeHex: '#0ea5e9',
    wearHex: '#f2eadc',
    canopyTint: 0x1c2b3a,
    plasmaInner: 0xffffff,
    plasmaOuter: 0xf59e0b,
    swatchPrimary: '#c8a97e',
    swatchAccent: '#0ea5e9',
    swatchPlasma: '#f59e0b',
  },
  {
    id: 'phantom',
    name: 'Phantom Night',
    code: '99',
    hullHex: '#1f2630',
    wingHex: '#141920',
    stripeHex: '#2dd4bf',
    wearHex: '#7d8fa3',
    canopyTint: 0x0f2e30,
    plasmaInner: 0xdffef9,
    plasmaOuter: 0x14b8a6,
    swatchPrimary: '#1f2630',
    swatchAccent: '#2dd4bf',
    swatchPlasma: '#14b8a6',
  },
];

export interface JetMapConfig {
  id: JetMapId;
  name: string;
  subtitle: string;
  sunDir: [number, number, number];
  sunColor: number;
  skyRayleigh: number;
  skyHorizon: string;
  skyZenith: string;
  fogHex: number;
  fogDensity: number;
  lowColor: number;
  midColor: number;
  ridgeColor: number;
  peakColor: number;
  waterHex: number;
  waterLevel: number;
  cloudTint: number;
  gradeTint: [number, number, number];
  accentCss: string;
  seed: number;
}

export const JET_MAPS: JetMapConfig[] = [
  {
    id: 'azure_peaks',
    name: 'Azure Peaks',
    subtitle: 'Alpine Ridges · Golden Sun',
    sunDir: [0.58, 0.34, -0.74],
    sunColor: 0xfff0cc,
    skyRayleigh: 1.0,
    skyHorizon: '#ffd6a1',
    skyZenith: '#1d4f8f',
    fogHex: 0xaec8df,
    fogDensity: 0.00072,
    lowColor: 0x26483d,
    midColor: 0x5c6670,
    ridgeColor: 0x8a929b,
    peakColor: 0xeef5fc,
    waterHex: 0x174f78,
    waterLevel: -26,
    cloudTint: 0xfff5e6,
    gradeTint: [1.03, 1.0, 0.96],
    accentCss: '#38bdf8',
    seed: 107,
  },
  {
    id: 'crimson_canyon',
    name: 'Crimson Canyon',
    subtitle: 'Red Mesas · Sunset Haze',
    sunDir: [-0.62, 0.24, -0.75],
    sunColor: 0xffc68f,
    skyRayleigh: 1.25,
    skyHorizon: '#ff965a',
    skyZenith: '#2a335c',
    fogHex: 0xd99268,
    fogDensity: 0.00084,
    lowColor: 0x5c3424,
    midColor: 0x9c4c2f,
    ridgeColor: 0xc26e44,
    peakColor: 0xebb07e,
    waterHex: 0x2c4b59,
    waterLevel: -32,
    cloudTint: 0xffd0ad,
    gradeTint: [1.07, 0.97, 0.92],
    accentCss: '#f97316',
    seed: 283,
  },
  {
    id: 'glacier_twilight',
    name: 'Glacier Twilight',
    subtitle: 'Arctic Spires · Low Horizon',
    sunDir: [0.35, 0.16, -0.92],
    sunColor: 0xcce8ff,
    skyRayleigh: 1.15,
    skyHorizon: '#7bc6e8',
    skyZenith: '#0c1d3d',
    fogHex: 0x3b6587,
    fogDensity: 0.00088,
    lowColor: 0x182b3d,
    midColor: 0x3a5269,
    ridgeColor: 0x7296b5,
    peakColor: 0xe6f4ff,
    waterHex: 0x0e2a42,
    waterLevel: -28,
    cloudTint: 0xbce0f7,
    gradeTint: [0.93, 1.0, 1.08],
    accentCss: '#2dd4bf',
    seed: 419,
  },
];

export interface LeaderboardEntry {
  id: string;
  callsign: string;
  skinId: JetSkinId;
  kills: number;
  deaths: number;
  alive: boolean;
  isSelf: boolean;
}

export interface ProjectedTarget {
  id: number | string;
  kind: 'jet' | 'tower' | 'ring' | 'remote';
  sx: number; // 0..1 normalized screen X
  sy: number; // 0..1 normalized screen Y
  dist: number;
  inFront: boolean;
  locked: boolean;
  locking: boolean;
  hpRatio: number;
  callsign?: string;
}

export interface RadarBlip {
  x: number; // -1..1 relative to jet forward (-Z up)
  y: number;
  kind: 'jet' | 'tower' | 'ring' | 'missile' | 'remote';
}

export interface JetHudSnapshot {
  phase: JetPhase;
  mode: GameMode;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  isBrowserOnline: boolean;
  callsign: string;
  roomCode: string;
  localPlayerId: string | null;
  onlinePilotCount: number;
  respawnTimer: number;
  deaths: number;
  leaderboard: LeaderboardEntry[];
  killFeed: KillFeedItem[];
  mapId: JetMapId;
  mapName: string;
  skinId: JetSkinId;
  cameraMode: JetCameraMode;
  fpsTarget: FpsTarget;
  isMobileDevice: boolean;
  score: number;
  bestScore: number;
  wave: number;
  enemiesRemaining: number;
  kills: number;
  ringsPassed: number;
  hull: number;
  maxHull: number;
  speedKts: number;
  mach: number;
  altitudeFt: number;
  throttle: number; // 0..1
  boostRatio: number; // 0..1
  boosting: boolean;
  missiles: number;
  maxMissiles: number;
  missileReloadRatio: number;
  flares: number;
  maxFlares: number;
  flareCooldownRatio: number;
  pitchDeg: number;
  rollDeg: number;
  headingDeg: number;
  lockProgress: number; // 0..1
  hasLock: boolean;
  incomingMissile: boolean;
  terrainWarning: boolean;
  pointerLocked: boolean;
  muted: boolean;
  contextLost: boolean;
  toast: { id: number; text: string; color: string } | null;
  targets: ProjectedTarget[];
  radarBlips: RadarBlip[];
  hitFlash: { color: string; opacity: number } | null;
}
