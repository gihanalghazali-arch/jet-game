import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  MAX_PILOTS_PER_ROOM,
  PILOT_MAX_HULL,
  VALID_MAP_IDS,
  VALID_SKIN_IDS,
  sanitizeCallsign,
  sanitizeRoomCode,
  type ClientToServerMessage,
  type NetMapId,
  type NetSkinId,
  type PilotNetState,
  type RoomSummary,
  type ServerToClientMessage,
} from './src/jet/netProtocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_ROOMS = 64;
const TICK_MS = 50; // 20 Hz server authoritative simulation & snapshot tick
const RESPAWN_SECONDS = 3.2;

interface ServerPilot extends PilotNetState {
  socket: WebSocket;
  roomId: string;
  lastMoveAt: number;
  lastCannonAt: number;
  lastMissileAt: number;
  lastFlareAt: number;
  lastRingHealAt: number;
  lastMsgWindowStart: number;
  msgCountInWindow: number;
  aliveFlag: boolean;
}

interface ServerProjectile {
  id: number;
  roomId: string;
  ownerId: string;
  ownerCallsign: string;
  weapon: 'cannon' | 'missile';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  targetId: string | null;
  life: number;
}

interface ServerRoom {
  id: string;
  mapId: NetMapId;
  roomCode: string;
  pilots: Map<string, ServerPilot>;
  projectiles: ServerProjectile[];
}

const rooms = new Map<string, ServerRoom>();
const socketToPilot = new WeakMap<WebSocket, ServerPilot>();
let nextProjectileId = 1;
let nextKillId = 1;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function asFinite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function isValidMapId(v: unknown): v is NetMapId {
  return typeof v === 'string' && (VALID_MAP_IDS as readonly string[]).includes(v);
}

function isValidSkinId(v: unknown): v is NetSkinId {
  return typeof v === 'string' && (VALID_SKIN_IDS as readonly string[]).includes(v);
}

function randomSpawn(slotIndex: number): { x: number; y: number; z: number; yaw: number } {
  const angle = slotIndex * 1.17 + Math.random() * 0.45;
  const radius = 340 + (slotIndex % 3) * 85;
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius - 80;
  const y = 148 + (slotIndex % 3) * 20;
  const yaw = Math.atan2(x, z + 80); // Face inward toward canyon center
  return { x, y, z, yaw };
}

function toPublicPilot(p: ServerPilot): PilotNetState {
  return {
    id: p.id,
    callsign: p.callsign,
    skinId: p.skinId,
    x: Number(p.x.toFixed(2)),
    y: Number(p.y.toFixed(2)),
    z: Number(p.z.toFixed(2)),
    yaw: Number(p.yaw.toFixed(4)),
    pitch: Number(p.pitch.toFixed(4)),
    roll: Number(p.roll.toFixed(4)),
    speed: Number(p.speed.toFixed(1)),
    boosting: p.boosting,
    hull: p.hull,
    maxHull: p.maxHull,
    kills: p.kills,
    deaths: p.deaths,
    alive: p.alive,
    respawnIn: Number(Math.max(0, p.respawnIn).toFixed(1)),
  };
}

function sendJson(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: ServerRoom, msg: ServerToClientMessage, excludeId?: string): void {
  const payload = JSON.stringify(msg);
  for (const pilot of room.pilots.values()) {
    if (excludeId && pilot.id === excludeId) continue;
    if (pilot.socket.readyState === WebSocket.OPEN) {
      pilot.socket.send(payload);
    }
  }
}

function removePilotFromRoom(pilot: ServerPilot): void {
  const room = rooms.get(pilot.roomId);
  if (!room) return;
  if (!room.pilots.has(pilot.id)) return;
  room.pilots.delete(pilot.id);
  broadcastRoom(room, {
    type: 'pilotLeft',
    playerId: pilot.id,
    callsign: pilot.callsign,
  });
  if (room.pilots.size === 0) {
    rooms.delete(room.id);
  }
}

function checkRateLimit(pilot: ServerPilot, now: number): boolean {
  if (now - pilot.lastMsgWindowStart >= 1000) {
    pilot.lastMsgWindowStart = now;
    pilot.msgCountInWindow = 0;
  }
  pilot.msgCountInWindow++;
  return pilot.msgCountInWindow <= 60;
}

function handleJoin(ws: WebSocket, msg: Extract<ClientToServerMessage, { type: 'join' }>): void {
  const existing = socketToPilot.get(ws);
  if (existing) {
    removePilotFromRoom(existing);
  }

  const mapId: NetMapId = isValidMapId(msg.mapId) ? msg.mapId : 'azure_peaks';
  const skinId: NetSkinId = isValidSkinId(msg.skinId) ? msg.skinId : 'valkyrie';
  const roomCode = sanitizeRoomCode(msg.roomCode);
  const roomId = `${mapId}:${roomCode}`;

  let room = rooms.get(roomId);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      sendJson(ws, { type: 'error', message: 'All sky sectors are currently full. Try again shortly.' });
      return;
    }
    room = { id: roomId, mapId, roomCode, pilots: new Map(), projectiles: [] };
    rooms.set(roomId, room);
  }

  if (room.pilots.size >= MAX_PILOTS_PER_ROOM) {
    sendJson(ws, { type: 'error', message: 'This airspace room is full (16/16 pilots). Try another room code.' });
    return;
  }

  const playerId = crypto.randomUUID();
  const shortTag = playerId.slice(0, 4).toUpperCase();
  const callsign = sanitizeCallsign(msg.callsign) || `ACE-${shortTag}`;
  const spawn = randomSpawn(room.pilots.size);

  const pilot: ServerPilot = {
    id: playerId,
    socket: ws,
    roomId,
    callsign,
    skinId,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    roll: 0,
    speed: 126,
    boosting: false,
    hull: PILOT_MAX_HULL,
    maxHull: PILOT_MAX_HULL,
    kills: 0,
    deaths: 0,
    alive: true,
    respawnIn: 0,
    lastMoveAt: 0,
    lastCannonAt: 0,
    lastMissileAt: 0,
    lastFlareAt: 0,
    lastRingHealAt: 0,
    lastMsgWindowStart: Date.now(),
    msgCountInWindow: 0,
    aliveFlag: true,
  };

  room.pilots.set(playerId, pilot);
  socketToPilot.set(ws, pilot);

  const pilotsList = Array.from(room.pilots.values()).map(toPublicPilot);
  sendJson(ws, {
    type: 'welcome',
    playerId,
    roomId,
    mapId,
    roomCode,
    pilots: pilotsList,
    spawn,
  });

  broadcastRoom(
    room,
    {
      type: 'pilotJoined',
      pilot: toPublicPilot(pilot),
    },
    playerId
  );
}

function handleMessage(ws: WebSocket, raw: RawData): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return;
  const msg = parsed as ClientToServerMessage;
  const now = Date.now();

  if (msg.type === 'ping') {
    sendJson(ws, { type: 'pong', t: asFinite(msg.t, now) });
    return;
  }

  if (msg.type === 'join') {
    handleJoin(ws, msg);
    return;
  }

  const pilot = socketToPilot.get(ws);
  if (!pilot) return;
  const room = rooms.get(pilot.roomId);
  if (!room) return;
  if (!checkRateLimit(pilot, now)) return;

  switch (msg.type) {
    case 'move': {
      if (!pilot.alive || now - pilot.lastMoveAt < 25) return;
      pilot.lastMoveAt = now;
      pilot.x = clamp(asFinite(msg.x, pilot.x), -1100, 1100);
      pilot.y = clamp(asFinite(msg.y, pilot.y), -50, 420);
      pilot.z = clamp(asFinite(msg.z, pilot.z), -1150, 1050);
      pilot.yaw = clamp(asFinite(msg.yaw, pilot.yaw), -Math.PI * 8, Math.PI * 8);
      pilot.pitch = clamp(asFinite(msg.pitch, pilot.pitch), -1.4, 1.4);
      pilot.roll = clamp(asFinite(msg.roll, pilot.roll), -2.2, 2.2);
      pilot.speed = clamp(asFinite(msg.speed, 126), 40, 310);
      pilot.boosting = Boolean(msg.boosting);
      break;
    }

    case 'setSkin': {
      if (!isValidSkinId(msg.skinId)) return;
      pilot.skinId = msg.skinId;
      broadcastRoom(room, { type: 'pilotSkin', playerId: pilot.id, skinId: msg.skinId });
      break;
    }

    case 'fireCannon': {
      if (!pilot.alive || now - pilot.lastCannonAt < 70) return;
      pilot.lastCannonAt = now;
      const dx = asFinite(msg.dx, 0);
      const dy = asFinite(msg.dy, 0);
      const dz = asFinite(msg.dz, -1);
      const len = Math.hypot(dx, dy, dz) || 1;
      const ndx = dx / len;
      const ndy = dy / len;
      const ndz = dz / len;
      const spd = clamp(asFinite(msg.speed, 580), 320, 820);
      // Anchor projectile near authoritative pilot position to prevent teleport shots
      const sx = pilot.x + ndx * 5;
      const sy = pilot.y + ndy * 5;
      const sz = pilot.z + ndz * 5;

      room.projectiles.push({
        id: nextProjectileId++,
        roomId: room.id,
        ownerId: pilot.id,
        ownerCallsign: pilot.callsign,
        weapon: 'cannon',
        x: sx,
        y: sy,
        z: sz,
        vx: ndx * spd,
        vy: ndy * spd,
        vz: ndz * spd,
        speed: spd,
        targetId: null,
        life: 1.6,
      });

      broadcastRoom(
        room,
        {
          type: 'eventFire',
          shooterId: pilot.id,
          weapon: 'cannon',
          x: sx,
          y: sy,
          z: sz,
          dx: ndx,
          dy: ndy,
          dz: ndz,
          speed: spd,
          targetId: null,
        },
        pilot.id
      );
      break;
    }

    case 'fireMissile': {
      if (!pilot.alive || now - pilot.lastMissileAt < 650) return;
      pilot.lastMissileAt = now;
      const dx = asFinite(msg.dx, 0);
      const dy = asFinite(msg.dy, 0);
      const dz = asFinite(msg.dz, -1);
      const len = Math.hypot(dx, dy, dz) || 1;
      const ndx = dx / len;
      const ndy = dy / len;
      const ndz = dz / len;
      const spd = clamp(asFinite(msg.speed, 340), 220, 520);
      const targetId =
        typeof msg.targetId === 'string' && msg.targetId !== pilot.id && room.pilots.has(msg.targetId)
          ? msg.targetId
          : null;
      const sx = pilot.x + ndx * 6;
      const sy = pilot.y - 1.2 + ndy * 6;
      const sz = pilot.z + ndz * 6;

      room.projectiles.push({
        id: nextProjectileId++,
        roomId: room.id,
        ownerId: pilot.id,
        ownerCallsign: pilot.callsign,
        weapon: 'missile',
        x: sx,
        y: sy,
        z: sz,
        vx: ndx * spd,
        vy: ndy * spd,
        vz: ndz * spd,
        speed: spd,
        targetId,
        life: 6.2,
      });

      broadcastRoom(
        room,
        {
          type: 'eventFire',
          shooterId: pilot.id,
          weapon: 'missile',
          x: sx,
          y: sy,
          z: sz,
          dx: ndx,
          dy: ndy,
          dz: ndz,
          speed: spd,
          targetId,
        },
        pilot.id
      );
      break;
    }

    case 'flare': {
      if (!pilot.alive || now - pilot.lastFlareAt < 2500) return;
      pilot.lastFlareAt = now;
      // Authoritatively break missile locks targeting this pilot
      for (const proj of room.projectiles) {
        if (proj.weapon === 'missile' && proj.targetId === pilot.id) {
          proj.targetId = null;
          proj.vx += (Math.random() - 0.5) * 90;
          proj.vy += (Math.random() - 0.5) * 50;
        }
      }
      broadcastRoom(
        room,
        { type: 'eventFlare', playerId: pilot.id, x: pilot.x, y: pilot.y, z: pilot.z },
        pilot.id
      );
      break;
    }

    case 'ringHeal': {
      if (!pilot.alive || now - pilot.lastRingHealAt < 5000) return;
      pilot.lastRingHealAt = now;
      pilot.hull = Math.min(pilot.maxHull, pilot.hull + 1);
      break;
    }
  }
}

function stepServerTick(): void {
  const dt = TICK_MS / 1000;

  for (const room of rooms.values()) {
    if (room.pilots.size === 0) {
      rooms.delete(room.id);
      continue;
    }

    // 1. Update respawns
    for (const pilot of room.pilots.values()) {
      if (!pilot.alive) {
        pilot.respawnIn -= dt;
        if (pilot.respawnIn <= 0) {
          const spawn = randomSpawn(Math.floor(Math.random() * 16));
          pilot.x = spawn.x;
          pilot.y = spawn.y;
          pilot.z = spawn.z;
          pilot.yaw = spawn.yaw;
          pilot.pitch = 0;
          pilot.roll = 0;
          pilot.hull = pilot.maxHull;
          pilot.alive = true;
          pilot.respawnIn = 0;
          broadcastRoom(room, {
            type: 'eventRespawn',
            playerId: pilot.id,
            x: spawn.x,
            y: spawn.y,
            z: spawn.z,
            yaw: spawn.yaw,
            hull: pilot.hull,
          });
        }
      }
    }

    // 2. Step authoritative projectiles & validate hits
    for (let i = room.projectiles.length - 1; i >= 0; i--) {
      const p = room.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        room.projectiles.splice(i, 1);
        continue;
      }

      if (p.weapon === 'missile' && p.targetId) {
        const target = room.pilots.get(p.targetId);
        if (target && target.alive) {
          const tx = target.x - p.x;
          const ty = target.y - p.y;
          const tz = target.z - p.z;
          const tLen = Math.hypot(tx, ty, tz) || 1;
          const curLen = Math.hypot(p.vx, p.vy, p.vz) || 1;
          const blend = Math.min(1, dt * 4.4);
          let nvx = (p.vx / curLen) * (1 - blend) + (tx / tLen) * blend;
          let nvy = (p.vy / curLen) * (1 - blend) + (ty / tLen) * blend;
          let nvz = (p.vz / curLen) * (1 - blend) + (tz / tLen) * blend;
          const nLen = Math.hypot(nvx, nvy, nvz) || 1;
          p.vx = (nvx / nLen) * p.speed;
          p.vy = (nvy / nLen) * p.speed;
          p.vz = (nvz / nLen) * p.speed;
        }
      }

      const prevX = p.x;
      const prevY = p.y;
      const prevZ = p.z;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const hitRad = p.weapon === 'missile' ? 26 : 19;
      let hit = false;

      // Closest-point-on-segment distance check avoids fast cannon tunneling
      const segX = p.x - prevX;
      const segY = p.y - prevY;
      const segZ = p.z - prevZ;
      const segLenSq = segX * segX + segY * segY + segZ * segZ;

      for (const target of room.pilots.values()) {
        if (target.id === p.ownerId || !target.alive) continue;
        let t = 0;
        if (segLenSq > 0.0001) {
          t = clamp(
            ((target.x - prevX) * segX + (target.y - prevY) * segY + (target.z - prevZ) * segZ) / segLenSq,
            0,
            1
          );
        }
        const cx = prevX + segX * t;
        const cy = prevY + segY * t;
        const cz = prevZ + segZ * t;
        const d = Math.hypot(target.x - cx, target.y - cy, target.z - cz);

        if (d <= hitRad) {
          hit = true;
          const dmg = p.weapon === 'missile' ? 3 : 1;
          target.hull = Math.max(0, target.hull - dmg);

          broadcastRoom(room, {
            type: 'eventHit',
            victimId: target.id,
            attackerId: p.ownerId,
            weapon: p.weapon,
            damage: dmg,
            hull: target.hull,
            x: target.x,
            y: target.y,
            z: target.z,
          });

          if (target.hull <= 0) {
            target.alive = false;
            target.deaths++;
            target.respawnIn = RESPAWN_SECONDS;
            const attacker = room.pilots.get(p.ownerId);
            if (attacker) attacker.kills++;
            broadcastRoom(room, {
              type: 'eventKill',
              id: nextKillId++,
              killerId: p.ownerId,
              killerCallsign: attacker ? attacker.callsign : p.ownerCallsign,
              victimId: target.id,
              victimCallsign: target.callsign,
              weapon: p.weapon,
              x: target.x,
              y: target.y,
              z: target.z,
            });
          }
          break;
        }
      }

      if (hit) {
        room.projectiles.splice(i, 1);
      }
    }

    // 3. Broadcast authoritative room snapshot
    const snapshotPilots = Array.from(room.pilots.values()).map(toPublicPilot);
    broadcastRoom(room, {
      type: 'snapshot',
      pilots: snapshotPilots,
      ts: Date.now(),
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    let totalPilots = 0;
    for (const r of rooms.values()) totalPilots += r.pilots.size;
    res.json({ ok: true, rooms: rooms.size, pilots: totalPilots });
  });

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = [];
    for (const room of rooms.values()) {
      if (room.pilots.size === 0) continue;
      list.push({
        roomId: room.id,
        mapId: room.mapId,
        roomCode: room.roomCode,
        pilotCount: room.pilots.size,
        maxPilots: MAX_PILOTS_PER_ROOM,
      });
    }
    list.sort((a, b) => b.pilotCount - a.pilotCount);
    res.json({ rooms: list });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });

  wss.on('connection', (ws) => {
    ws.on('pong', () => {
      const p = socketToPilot.get(ws);
      if (p) p.aliveFlag = true;
    });

    ws.on('message', (data) => handleMessage(ws, data));

    ws.on('close', () => {
      const p = socketToPilot.get(ws);
      if (p) removePilotFromRoom(p);
    });

    ws.on('error', () => {
      const p = socketToPilot.get(ws);
      if (p) removePilotFromRoom(p);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const p = socketToPilot.get(ws);
      if (p) {
        if (!p.aliveFlag) {
          removePilotFromRoom(p);
          ws.terminate();
          continue;
        }
        p.aliveFlag = false;
      }
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }
  }, 25000);

  const simInterval = setInterval(stepServerTick, TICK_MS);

  server.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(simInterval);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Strike Horizon server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
