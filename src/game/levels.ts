import { MAP_THEMES, type GemType, type MapId, type MapThemeConfig } from './types';

export interface CellCoord {
  r: number;
  c: number;
}

export interface GemSpawn {
  r: number;
  c: number;
  type: GemType;
}

export interface KeySpawn {
  r: number;
  c: number;
}

export interface PendulumSpawn {
  r: number;
  c: number;
  axis: 'x' | 'z';
  speed: number;
  phase: number;
}

export interface SpikeSpawn {
  r: number;
  c: number;
  cycle: number;
  phase: number;
}

export interface SentinelSpawn {
  startR: number;
  startC: number;
  endR: number;
  endC: number;
  speed: number;
}

export interface BoulderSpawn {
  startR: number;
  startC: number;
  endR: number;
  endC: number;
  speed: number;
}

export interface UrnSpawn {
  r: number;
  c: number;
}

export interface TorchSpawn {
  r: number;
  c: number;
}

export interface MazeLayout {
  stage: number;
  theme: MapThemeConfig;
  rows: number;
  cols: number;
  cellSize: number;
  wallHeight: number;
  walls: number[][];
  start: CellCoord;
  exit: CellCoord;
  gems: GemSpawn[];
  gemsRequired: number;
  keys: KeySpawn[];
  keysRequired: number;
  pendulums: PendulumSpawn[];
  spikes: SpikeSpawn[];
  sentinels: SentinelSpawn[];
  boulders: BoulderSpawn[];
  urns: UrnSpawn[];
  monsterSpawns: CellCoord[];
  braziers: TorchSpawn[];
}

function seededRand(seed: number): () => number {
  let s = Math.abs(seed * 2654435761) % 2147483647;
  if (s <= 0) s = 1337;
  return () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function gridToWorld(r: number, c: number, rows: number, cols: number, cellSize: number): { x: number; z: number } {
  return {
    x: (c - (cols - 1) / 2) * cellSize,
    z: (r - (rows - 1) / 2) * cellSize,
  };
}

export function worldToGrid(x: number, z: number, rows: number, cols: number, cellSize: number): { r: number; c: number } {
  return {
    r: z / cellSize + (rows - 1) / 2,
    c: x / cellSize + (cols - 1) / 2,
  };
}

function bfsDistances(walls: number[][], start: CellCoord): number[][] {
  const rows = walls.length;
  const cols = walls[0].length;
  const dist = Array.from({ length: rows }, () => Array(cols).fill(-1));
  const queue: CellCoord[] = [start];
  dist[start.r][start.c] = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const [dr, dc] of dirs) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && walls[nr][nc] === 0 && dist[nr][nc] === -1) {
        dist[nr][nc] = dist[cur.r][cur.c] + 1;
        queue.push({ r: nr, c: nc });
      }
    }
  }
  return dist;
}

export function getMapTheme(stageOrId: number | MapId): MapThemeConfig {
  if (typeof stageOrId === 'string') {
    return MAP_THEMES.find((m) => m.id === stageOrId) ?? MAP_THEMES[0];
  }
  const idx = Math.min(MAP_THEMES.length - 1, Math.max(0, stageOrId - 1));
  return MAP_THEMES[idx];
}

export function generateMazeLevel(stage: number, runSeed = 1, mapIdOverride?: MapId): MazeLayout {
  const theme = mapIdOverride ? getMapTheme(mapIdOverride) : getMapTheme(stage);
  const dim = stage > MAP_THEMES.length ? Math.min(21, theme.gridSize + 2) : theme.gridSize;
  const rows = dim;
  const cols = dim;
  const cellSize = 4.2;
  const wallHeight = 3.2;
  const rand = seededRand(stage * 131 + runSeed * 353 + theme.gridSize * 29);

  // Initialize all walls
  const walls: number[][] = Array.from({ length: rows }, () => Array(cols).fill(1));
  const start: CellCoord = { r: 1, c: 1 };
  walls[start.r][start.c] = 0;

  // Randomized iterative DFS carving 2-cell steps
  const stack: CellCoord[] = [start];
  const stepDirs = [
    [0, 2],
    [2, 0],
    [0, -2],
    [-2, 0],
  ];

  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const neighbors: Array<{ nr: number; nc: number; mr: number; mc: number }> = [];
    for (const [dr, dc] of stepDirs) {
      const nr = top.r + dr;
      const nc = top.c + dc;
      if (nr > 0 && nr < rows - 1 && nc > 0 && nc < cols - 1 && walls[nr][nc] === 1) {
        neighbors.push({ nr, nc, mr: top.r + dr / 2, mc: top.c + dc / 2 });
      }
    }
    if (neighbors.length === 0) {
      stack.pop();
    } else {
      const pick = neighbors[Math.floor(rand() * neighbors.length)];
      walls[pick.mr][pick.mc] = 0;
      walls[pick.nr][pick.nc] = 0;
      stack.push({ r: pick.nr, c: pick.nc });
    }
  }

  // Carve extra loops so players can juke the fast chasing monsters on big maps!
  const extraLoops = Math.floor(dim * 1.45);
  let carved = 0;
  let attempts = 0;
  while (carved < extraLoops && attempts < 360) {
    attempts++;
    const r = 1 + Math.floor(rand() * (rows - 2));
    const c = 1 + Math.floor(rand() * (cols - 2));
    if (walls[r][c] !== 1) continue;
    const hOpen = walls[r][c - 1] === 0 && walls[r][c + 1] === 0;
    const vOpen = walls[r - 1][c] === 0 && walls[r + 1][c] === 0;
    if (hOpen !== vOpen) {
      walls[r][c] = 0;
      carved++;
    }
  }

  // Find farthest reachable cell for Exit Portal
  const distFromStart = bfsDistances(walls, start);
  let exit: CellCoord = { r: rows - 2, c: cols - 2 };
  let maxDist = -1;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (distFromStart[r][c] > maxDist) {
        maxDist = distFromStart[r][c];
        exit = { r, c };
      }
    }
  }

  const openCells: CellCoord[] = [];
  const deadEnds: CellCoord[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (walls[r][c] !== 0) continue;
      if ((r === start.r && c === start.c) || (r === exit.r && c === exit.c)) continue;
      openCells.push({ r, c });
      const openNeighbors =
        (walls[r - 1][c] === 0 ? 1 : 0) +
        (walls[r + 1][c] === 0 ? 1 : 0) +
        (walls[r][c - 1] === 0 ? 1 : 0) +
        (walls[r][c + 1] === 0 ? 1 : 0);
      if (openNeighbors === 1 && distFromStart[r][c] >= 3) {
        deadEnds.push({ r, c });
      }
    }
  }

  const usedKey = new Set<string>([`${start.r},${start.c}`, `${exit.r},${exit.c}`]);

  // Place Hidden Keys deeply in dead ends first, then far corners
  const keys: KeySpawn[] = [];
  const keyTarget = Math.min(theme.keyCount + (stage > 4 ? 1 : 0), 6);
  const keyPool = [
    ...deadEnds.sort((a, b) => distFromStart[b.r][b.c] - distFromStart[a.r][a.c] + (rand() - 0.5) * 3),
    ...openCells
      .filter((c) => distFromStart[c.r][c.c] >= Math.floor(maxDist * 0.35))
      .sort(() => rand() - 0.5),
  ];

  for (const cand of keyPool) {
    if (keys.length >= keyTarget) break;
    const k = `${cand.r},${cand.c}`;
    if (usedKey.has(k)) continue;
    if (keys.some((ex) => Math.hypot(ex.r - cand.r, ex.c - cand.c) < 3.4)) continue;
    keys.push({ r: cand.r, c: cand.c });
    usedKey.add(k);
  }

  // Place Gems spaced nicely across the big map with guaranteed early gem near start
  const gems: GemSpawn[] = [];
  const gemTypes: GemType[] = ['emerald', 'sapphire', 'amber', 'ruby'];
  const gemTarget = Math.min(openCells.length - keys.length - 6, theme.gemCount);

  const nearGems = openCells.filter((c) => distFromStart[c.r][c.c] >= 1 && distFromStart[c.r][c.c] <= 3 && !usedKey.has(`${c.r},${c.c}`));
  if (nearGems.length > 0) {
    const first = nearGems[Math.floor(rand() * nearGems.length)];
    gems.push({ r: first.r, c: first.c, type: 'emerald' });
    usedKey.add(`${first.r},${first.c}`);
  }

  const gemCandidates = openCells
    .filter((c) => distFromStart[c.r][c.c] >= 2 && !usedKey.has(`${c.r},${c.c}`))
    .map((cell) => ({ cell, score: distFromStart[cell.r][cell.c] * 0.35 + rand() * 6 }))
    .sort((a, b) => b.score - a.score);

  for (let pass = 0; pass < 2 && gems.length < gemTarget; pass++) {
    const spacing = pass === 0 ? 2.4 : 1.25;
    for (const item of gemCandidates) {
      if (gems.length >= gemTarget) break;
      const k = `${item.cell.r},${item.cell.c}`;
      if (usedKey.has(k)) continue;
      if (gems.some((g) => Math.hypot(g.r - item.cell.r, g.c - item.cell.c) < spacing)) continue;
      gems.push({ r: item.cell.r, c: item.cell.c, type: gemTypes[gems.length % gemTypes.length] });
      usedKey.add(k);
    }
  }

  const gemsRequired = Math.max(gems.length - (stage >= 3 ? 2 : 1), Math.ceil(gems.length * 0.8));

  // Protect start & adjacent tiles from traps
  const trapBlocked = new Set<string>([`${start.r},${start.c}`, `${exit.r},${exit.c}`]);
  for (const [dr, dc] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [2, 0],
    [0, 2],
  ]) {
    trapBlocked.add(`${start.r + dr},${start.c + dc}`);
  }

  // Swinging Pendulums
  const pendulums: PendulumSpawn[] = [];
  const pCands: Array<{ r: number; c: number; axis: 'x' | 'z' }> = [];
  for (const cell of openCells) {
    if (trapBlocked.has(`${cell.r},${cell.c}`) || distFromStart[cell.r][cell.c] < 3) continue;
    const nsWall = walls[cell.r - 1][cell.c] === 1 && walls[cell.r + 1][cell.c] === 1;
    const ewOpen = walls[cell.r][cell.c - 1] === 0 && walls[cell.r][cell.c + 1] === 0;
    const ewWall = walls[cell.r][cell.c - 1] === 1 && walls[cell.r][cell.c + 1] === 1;
    const nsOpen = walls[cell.r - 1][cell.c] === 0 && walls[cell.r + 1][cell.c] === 0;
    if (nsWall && ewOpen) pCands.push({ r: cell.r, c: cell.c, axis: 'z' });
    else if (ewWall && nsOpen) pCands.push({ r: cell.r, c: cell.c, axis: 'x' });
  }
  pCands.sort(() => rand() - 0.5);
  const maxPendulums = Math.min(pCands.length, 3 + stage * 2);
  for (const cand of pCands) {
    if (pendulums.length >= maxPendulums) break;
    if (pendulums.some((p) => Math.hypot(p.r - cand.r, p.c - cand.c) < 2.4)) continue;
    pendulums.push({
      r: cand.r,
      c: cand.c,
      axis: cand.axis,
      speed: 1.65 + Math.min(1.4, (stage - 1) * 0.28) + rand() * 0.25,
      phase: rand() * Math.PI * 2,
    });
    trapBlocked.add(`${cand.r},${cand.c}`);
  }

  // Spike Grates
  const spikes: SpikeSpawn[] = [];
  const sCands = openCells
    .filter((c) => !trapBlocked.has(`${c.r},${c.c}`) && !usedKey.has(`${c.r},${c.c}`) && distFromStart[c.r][c.c] >= 3)
    .sort(() => rand() - 0.5);
  const maxSpikes = Math.min(sCands.length, 4 + stage * 3);
  for (const cand of sCands) {
    if (spikes.length >= maxSpikes) break;
    if (spikes.some((s) => Math.hypot(s.r - cand.r, s.c - cand.c) < 2.1)) continue;
    spikes.push({
      r: cand.r,
      c: cand.c,
      cycle: Math.max(2.2, 3.6 - (stage - 1) * 0.3) + rand() * 0.35,
      phase: rand() * 3.5,
    });
    trapBlocked.add(`${cand.r},${cand.c}`);
  }

  // Corridor segments for Sentinels & Rolling Physics Boulders
  const segments: Array<{ startR: number; startC: number; endR: number; endC: number; len: number }> = [];
  for (let r = 1; r < rows - 1; r++) {
    let c = 1;
    while (c < cols - 1) {
      if (walls[r][c] === 0) {
        const s = c;
        while (c < cols - 1 && walls[r][c] === 0) c++;
        if (c - s >= 4 && !(r === start.r && s <= start.c + 2)) {
          segments.push({ startR: r, startC: s, endR: r, endC: c - 1, len: c - s });
        }
      } else c++;
    }
  }
  for (let c = 1; c < cols - 1; c++) {
    let r = 1;
    while (r < rows - 1) {
      if (walls[r][c] === 0) {
        const s = r;
        while (r < rows - 1 && walls[r][c] === 0) r++;
        if (r - s >= 4 && !(c === start.c && s <= start.r + 2)) {
          segments.push({ startR: s, startC: c, endR: r - 1, endC: c, len: r - s });
        }
      } else r++;
    }
  }
  segments.sort((a, b) => b.len - a.len + (rand() - 0.5) * 3);

  const sentinels: SentinelSpawn[] = [];
  const boulders: BoulderSpawn[] = [];
  const maxSentinels = Math.min(4, 1 + Math.floor(stage * 0.9));
  const maxBoulders = Math.min(3, Math.floor((stage + 1) * 0.8));

  for (const seg of segments) {
    const midR = (seg.startR + seg.endR) * 0.5;
    const midC = (seg.startC + seg.endC) * 0.5;
    if (boulders.length < maxBoulders && seg.len >= 5) {
      if (!boulders.some((b) => Math.hypot((b.startR + b.endR) * 0.5 - midR, (b.startC + b.endC) * 0.5 - midC) < 4.5)) {
        boulders.push({
          startR: seg.startR,
          startC: seg.startC,
          endR: seg.endR,
          endC: seg.endC,
          speed: 5.8 + stage * 0.85,
        });
        continue;
      }
    }
    if (sentinels.length < maxSentinels) {
      if (!sentinels.some((s) => Math.hypot((s.startR + s.endR) * 0.5 - midR, (s.startC + s.endC) * 0.5 - midC) < 3.6)) {
        sentinels.push({
          startR: seg.startR,
          startC: seg.startC,
          endR: seg.endR,
          endC: seg.endC,
          speed: 2.8 + stage * 0.55,
        });
      }
    }
  }

  // Interactive shatterable physics urns along corridors
  const urns: UrnSpawn[] = [];
  const urnCands = openCells
    .filter((c) => !usedKey.has(`${c.r},${c.c}`) && !trapBlocked.has(`${c.r},${c.c}`) && distFromStart[c.r][c.c] >= 1)
    .sort(() => rand() - 0.5);
  const maxUrns = Math.min(urnCands.length, 10 + stage * 4);
  for (let i = 0; i < maxUrns; i++) {
    urns.push({ r: urnCands[i].r, c: urnCands[i].c });
  }

  // Monster Spawns (1 far near exit on Maps 1-3, 2 flanking wings on Abyssal Sanctum hard finale!)
  const monsterSpawns: CellCoord[] = [exit];
  if (theme.monsterCount >= 2 || stage >= 4) {
    // Pick a second far cell in the opposite quadrant from both start & exit
    let bestCell: CellCoord = { r: rows - 2, c: 1 };
    let bestScore = -1;
    for (const cell of openCells) {
      const ds = distFromStart[cell.r][cell.c];
      const de = Math.hypot(cell.r - exit.r, cell.c - exit.c);
      if (ds < Math.floor(maxDist * 0.45)) continue;
      const sc = ds * 0.6 + de * 1.4;
      if (sc > bestScore) {
        bestScore = sc;
        bestCell = cell;
      }
    }
    monsterSpawns.push(bestCell);
  }

  // Decorative wall-cap braziers
  const braziers: TorchSpawn[] = [];
  for (let r = 0; r < rows; r += 2) {
    for (let c = 0; c < cols; c += 2) {
      if (walls[r][c] === 1 && (r === 0 || r === rows - 1 || c === 0 || c === cols - 1 || (r % 4 === 0 && c % 4 === 0))) {
        braziers.push({ r, c });
      }
    }
  }

  return {
    stage,
    theme,
    rows,
    cols,
    cellSize,
    wallHeight,
    walls,
    start,
    exit,
    gems,
    gemsRequired,
    keys,
    keysRequired: keys.length,
    pendulums,
    spikes,
    sentinels,
    boulders,
    urns,
    monsterSpawns,
    braziers,
  };
}
