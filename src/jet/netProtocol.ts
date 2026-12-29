export type GameMode = 'offline' | 'online';

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export type NetMapId = 'azure_peaks' | 'crimson_canyon' | 'glacier_twilight';
export type NetSkinId = 'valkyrie' | 'crimson_ace' | 'solar_viper' | 'phantom';

export interface PilotNetState {
  id: string;
  callsign: string;
  skinId: NetSkinId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  boosting: boolean;
  hull: number;
  maxHull: number;
  kills: number;
  deaths: number;
  alive: boolean;
  respawnIn: number;
}

export interface RoomSummary {
  roomId: string;
  mapId: NetMapId;
  roomCode: string;
  pilotCount: number;
  maxPilots: number;
}

export interface KillFeedItem {
  id: number;
  killer: string;
  victim: string;
  weapon: 'cannon' | 'missile';
  ts: number;
}

export type ClientToServerMessage =
  | {
      type: 'join';
      callsign: string;
      mapId: NetMapId;
      roomCode: string;
      skinId: NetSkinId;
    }
  | {
      type: 'move';
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      roll: number;
      speed: number;
      boosting: boolean;
    }
  | {
      type: 'fireCannon';
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      speed: number;
    }
  | {
      type: 'fireMissile';
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      speed: number;
      targetId: string | null;
    }
  | {
      type: 'flare';
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'ringHeal';
      ringIndex: number;
    }
  | {
      type: 'setSkin';
      skinId: NetSkinId;
    }
  | {
      type: 'ping';
      t: number;
    };

export type ServerToClientMessage =
  | {
      type: 'welcome';
      playerId: string;
      roomId: string;
      mapId: NetMapId;
      roomCode: string;
      pilots: PilotNetState[];
      spawn: { x: number; y: number; z: number; yaw: number };
    }
  | {
      type: 'snapshot';
      pilots: PilotNetState[];
      ts: number;
    }
  | {
      type: 'pilotJoined';
      pilot: PilotNetState;
    }
  | {
      type: 'pilotLeft';
      playerId: string;
      callsign: string;
    }
  | {
      type: 'pilotSkin';
      playerId: string;
      skinId: NetSkinId;
    }
  | {
      type: 'eventFire';
      shooterId: string;
      weapon: 'cannon' | 'missile';
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      speed: number;
      targetId: string | null;
    }
  | {
      type: 'eventFlare';
      playerId: string;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'eventHit';
      victimId: string;
      attackerId: string;
      weapon: 'cannon' | 'missile';
      damage: number;
      hull: number;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'eventKill';
      id: number;
      killerId: string;
      killerCallsign: string;
      victimId: string;
      victimCallsign: string;
      weapon: 'cannon' | 'missile';
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'eventRespawn';
      playerId: string;
      x: number;
      y: number;
      z: number;
      yaw: number;
      hull: number;
    }
  | {
      type: 'pong';
      t: number;
    }
  | {
      type: 'error';
      message: string;
    };

export const VALID_MAP_IDS: readonly NetMapId[] = ['azure_peaks', 'crimson_canyon', 'glacier_twilight'];
export const VALID_SKIN_IDS: readonly NetSkinId[] = ['valkyrie', 'crimson_ace', 'solar_viper', 'phantom'];
export const MAX_PILOTS_PER_ROOM = 16;
export const PILOT_MAX_HULL = 5;

export function sanitizeCallsign(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[^a-zA-Z0-9\-_ ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 14)
    .toUpperCase();
  return cleaned;
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return 'PUBLIC';
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9\-]+/g, '')
    .slice(0, 14);
  return cleaned || 'PUBLIC';
}
