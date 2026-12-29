import * as THREE from 'three';
import type { JetMapConfig } from './types';

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * True Ridged Multifractal Noise (used identically for GPU vertex displacement AND flight collision checks!)
 */
export function ridgedFbm(x: number, z: number, seed: number): number {
  let sum = 0;
  let freq = 1.0;
  let amp = 0.55;
  let weight = 1.0;
  for (let i = 0; i < 5; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 19.3) * 2.0 - 1.0;
    let signal = 1.0 - Math.abs(n);
    signal = signal * signal * weight;
    weight = Math.min(1.0, Math.max(0.15, signal * 1.85));
    sum += signal * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

export const TERRAIN_SIZE = 2800;

export function sampleTerrainHeight(x: number, z: number, map: JetMapConfig): number {
  const dist = Math.hypot(x, z);
  // Central dogfight canyon basin stays lower for thrilling weaving, outer peaks tower dramatically
  const basin = Math.min(1.0, Math.max(0.0, (dist - 160) / 520));
  const rim = Math.min(1.0, Math.max(0.0, (dist - 760) / 480));
  const r = ridgedFbm(x * 0.0024, z * 0.0024, map.seed);
  const detail = ridgedFbm(x * 0.0075 + 14, z * 0.0075 - 9, map.seed + 71);
  // Carve sinuous canyon corridor along Z axis so title flythrough & low-altitude runs feel epic!
  const canyonCenter = Math.sin(z * 0.0032) * 145;
  const canyonDist = Math.abs(x - canyonCenter);
  const canyonCarve = 1.0 - Math.exp(-(canyonDist * canyonDist) / (190 * 190));

  const base = -62 + r * 148 * (0.38 + basin * 0.72) * (0.45 + 0.55 * canyonCarve);
  const peaks = detail * 28 * basin + rim * 120 * r;
  return base + peaks;
}

export interface TerrainRig {
  group: THREE.Group;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  dispose: () => void;
}

export function buildRidgedTerrain(
  map: JetMapConfig,
  rockAlbedo: THREE.CanvasTexture,
  rockBump: THREE.CanvasTexture,
  waterNormal: THREE.CanvasTexture,
  segments: number
): TerrainRig {
  const group = new THREE.Group();

  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const lowC = new THREE.Color(map.lowColor);
  const midC = new THREE.Color(map.midColor);
  const ridgeC = new THREE.Color(map.ridgeColor);
  const peakC = new THREE.Color(map.peakColor);
  const tmpC = new THREE.Color();

  // Pass 1: Vertex Displacement using Ridged Multifractal Noise
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = sampleTerrainHeight(x, z, map);
    pos.setY(i, y);
  }
  geo.computeVertexNormals();

  // Pass 2: Slope & Altitude Color Blending + Curvature Ridge Edge Wear
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = nrm.getY(i);
    const slope = 1.0 - ny; // 0 flat, 1 vertical cliff
    const hNorm = Math.min(1, Math.max(0, (y - map.waterLevel) / 145));

    if (hNorm < 0.25) {
      tmpC.copy(lowC).lerp(midC, hNorm / 0.25);
    } else if (hNorm < 0.65) {
      tmpC.copy(midC).lerp(ridgeC, (hNorm - 0.25) / 0.4);
    } else {
      tmpC.copy(ridgeC).lerp(peakC, (hNorm - 0.65) / 0.35);
    }

    // Exposed sheer cliffs show darker strata; sharp sunlit ridges get crisp highlight wear
    if (slope > 0.32) {
      tmpC.lerp(midC, Math.min(0.8, (slope - 0.32) * 1.9));
    }
    if (hNorm > 0.72 && ny > 0.65) {
      tmpC.lerp(peakC, 0.75);
    }

    colors[i * 3] = tmpC.r;
    colors[i * 3 + 1] = tmpC.g;
    colors[i * 3 + 2] = tmpC.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: rockAlbedo,
    bumpMap: rockBump,
    bumpScale: 1.4,
    roughness: 0.9,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Shimmering basin sea/river water plane
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: map.waterHex,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.14,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.88,
  });
  const waterGeo = new THREE.PlaneGeometry(TERRAIN_SIZE * 1.2, TERRAIN_SIZE * 1.2);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = map.waterLevel;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  return {
    group,
    terrainMesh,
    waterMesh,
    dispose() {
      geo.dispose();
      terrainMat.dispose();
      waterGeo.dispose();
      waterMat.dispose();
    },
  };
}
