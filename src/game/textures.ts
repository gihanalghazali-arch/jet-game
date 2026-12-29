import * as THREE from 'three';

export interface ProceduralTextureSet {
  wallAlbedo: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  wallRoughness: THREE.CanvasTexture;
  wallCapAlbedo: THREE.CanvasTexture;
  floorAlbedo: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  floorRoughness: THREE.CanvasTexture;
  mesaAlbedo: THREE.CanvasTexture;
  bronzeAlbedo: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  particleGlow: THREE.CanvasTexture;
  warningStripe: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createWallTextures(anisotropy: number) {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const rand = seededRand(1337);

  // Base mortar fill
  aCtx.fillStyle = '#8b7355';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#f2f2f2';
  rCtx.fillRect(0, 0, size, size);

  // Ashlar sandstone courses
  const rows = 6;
  const rowH = size / rows;
  const mortar = 7;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = r % 2 === 0 ? 3 : 4;
    const offset = r % 2 === 0 ? 0 : size / 8;
    for (let c = -1; c <= cols; c++) {
      const bw = size / cols;
      const x = c * bw + offset;

      const warmth = rand();
      const baseR = Math.round(196 + (warmth - 0.5) * 32);
      const baseG = Math.round(162 + (warmth - 0.5) * 26);
      const baseB = Math.round(115 + (warmth - 0.5) * 20);

      // Block body
      const bx = x + mortar * 0.5;
      const by = y + mortar * 0.5;
      const bWidth = bw - mortar;
      const bHeight = rowH - mortar;

      const grad = aCtx.createLinearGradient(bx, by, bx, by + bHeight);
      grad.addColorStop(0, `rgb(${Math.min(255, baseR + 12)},${Math.min(255, baseG + 10)},${Math.min(255, baseB + 8)})`);
      grad.addColorStop(1, `rgb(${baseR - 14},${baseG - 12},${baseB - 10})`);
      aCtx.fillStyle = grad;
      aCtx.fillRect(bx, by, bWidth, bHeight);

      // Carved frieze band along row 1 (upper decorative geometric band)
      if (r === 1) {
        aCtx.strokeStyle = 'rgba(92, 70, 42, 0.38)';
        aCtx.lineWidth = 2.5;
        aCtx.strokeRect(bx + 8, by + 10, bWidth - 16, bHeight - 20);
        // Inner teal-verdigris temple inlay accent
        aCtx.fillStyle = 'rgba(54, 128, 118, 0.35)';
        aCtx.fillRect(bx + 14, by + bHeight * 0.42, bWidth - 28, bHeight * 0.16);
      }

      // Sedimentary horizontal streaks
      for (let s = 0; s < 5; s++) {
        const sy = by + rand() * bHeight;
        aCtx.fillStyle = rand() > 0.5 ? 'rgba(255, 240, 210, 0.08)' : 'rgba(110, 76, 42, 0.09)';
        aCtx.fillRect(bx, sy, bWidth, 1.5 + rand() * 3.5);
      }

      // Bump height
      const bv = Math.round(170 + (rand() - 0.5) * 40);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(bx + 2, by + 2, bWidth - 4, bHeight - 4);
      // Slight bevel edge
      bCtx.strokeStyle = `rgb(${bv + 28},${bv + 28},${bv + 28})`;
      bCtx.lineWidth = 3;
      bCtx.strokeRect(bx + 3, by + 3, bWidth - 6, bHeight - 6);

      // Roughness variation (sandstone stays matte 0.72..0.92)
      const rv = Math.round(190 + (rand() - 0.5) * 35);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(bx, by, bWidth, bHeight);
    }
  }

  // Fine stone grain speckles + lower weathering gradient
  for (let i = 0; i < 4200; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const sz = 1 + rand() * 2.5;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,244,220,0.09)' : 'rgba(68,48,28,0.1)';
    aCtx.fillRect(px, py, sz, sz);
    const g = rand() > 0.5 ? 210 : 120;
    bCtx.fillStyle = `rgba(${g},${g},${g},0.16)`;
    bCtx.fillRect(px, py, sz, sz);
  }

  // Bottom damp moss/shadow band for grounding
  const bottomGrad = aCtx.createLinearGradient(0, size * 0.72, 0, size);
  bottomGrad.addColorStop(0, 'rgba(65, 58, 38, 0)');
  bottomGrad.addColorStop(1, 'rgba(42, 38, 26, 0.42)');
  aCtx.fillStyle = bottomGrad;
  aCtx.fillRect(0, size * 0.72, size, size * 0.28);

  return {
    wallAlbedo: configureTexture(albedoC, true, anisotropy),
    wallBump: configureTexture(bumpC, false, anisotropy),
    wallRoughness: configureTexture(roughC, false, anisotropy),
  };
}

function createWallCapTexture(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(404);
  ctx.fillStyle = '#c9ae82';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(104, 80, 50, 0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.strokeStyle = 'rgba(54, 128, 118, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, size - 52, size - 52);

  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,248,230,0.09)' : 'rgba(90,68,42,0.08)';
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  return configureTexture(c, true, anisotropy);
}

function createFloorTextures(anisotropy: number) {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const rand = seededRand(777);

  // Darker cool-warm travertine grout so sunlit walls pop against floor
  aCtx.fillStyle = '#5c4e3e';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#252525';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const tSize = size / tiles;
  const gap = 8;

  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const tx = x * tSize + gap * 0.5;
      const ty = y * tSize + gap * 0.5;
      const tw = tSize - gap;
      const th = tSize - gap;

      const checker = (x + y) % 2 === 0;
      const v = (rand() - 0.5) * 18;
      const r = Math.round((checker ? 124 : 108) + v);
      const g = Math.round((checker ? 108 : 96) + v * 0.9);
      const b = Math.round((checker ? 89 : 80) + v * 0.8);

      aCtx.fillStyle = `rgb(${r},${g},${b})`;
      aCtx.fillRect(tx, ty, tw, th);

      // Subtle inner carved diamond/frame
      aCtx.strokeStyle = checker ? 'rgba(196, 162, 108, 0.22)' : 'rgba(62, 118, 112, 0.24)';
      aCtx.lineWidth = 2.5;
      aCtx.strokeRect(tx + 12, ty + 12, tw - 24, th - 24);

      const bv = Math.round(180 + (rand() - 0.5) * 28);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(tx + 2, ty + 2, tw - 4, th - 4);

      // Slight sheen on worn stone centers
      const rv = Math.round(checker ? 155 : 175);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(tx, ty, tw, th);
    }
  }

  // Soft corner bronze inlay diamonds
  aCtx.fillStyle = '#c5974b';
  for (let y = 0; y <= tiles; y++) {
    for (let x = 0; x <= tiles; x++) {
      const cx = x * tSize;
      const cy = y * tSize;
      aCtx.save();
      aCtx.translate(cx, cy);
      aCtx.rotate(Math.PI / 4);
      aCtx.fillRect(-5, -5, 10, 10);
      aCtx.restore();
    }
  }

  for (let i = 0; i < 3600; i++) {
    const px = rand() * size;
    const py = rand() * size;
    aCtx.fillStyle = rand() > 0.45 ? 'rgba(235, 210, 170, 0.06)' : 'rgba(30, 22, 15, 0.08)';
    aCtx.fillRect(px, py, 2 + rand() * 2, 2 + rand() * 2);
  }

  return {
    floorAlbedo: configureTexture(albedoC, true, anisotropy),
    floorBump: configureTexture(bumpC, false, anisotropy),
    floorRoughness: configureTexture(roughC, false, anisotropy),
  };
}

function createMesaTexture(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(999);
  ctx.fillStyle = '#b48b60';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 40; i++) {
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(218, 178, 128, 0.25)' : 'rgba(130, 88, 52, 0.22)';
    ctx.fillRect(0, y, size, 4 + rand() * 14);
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,235,200,0.08)' : 'rgba(80,52,28,0.09)';
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  return configureTexture(c, true, anisotropy, 16, 16);
}

function createBronzeTexture(anisotropy: number) {
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(2025);
  ctx.fillStyle = '#8b6a3c';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    const a = 0.04 + rand() * 0.08;
    ctx.fillStyle = rand() > 0.5 ? `rgba(240, 204, 132, ${a})` : `rgba(42, 30, 14, ${a})`;
    ctx.fillRect(0, y, size, 1.5);
  }
  // Subtle verdigris patches
  for (let i = 0; i < 14; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const r = 12 + rand() * 28;
    const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
    grd.addColorStop(0, 'rgba(64, 148, 130, 0.35)');
    grd.addColorStop(1, 'rgba(64, 148, 130, 0)');
    ctx.fillStyle = grd;
    ctx.fillRect(gx - r, gy - r, r * 2, r * 2);
  }
  return configureTexture(c, true, anisotropy);
}

function createContactShadowTexture() {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(10, 8, 6, 0.65)');
  g.addColorStop(0.55, 'rgba(10, 8, 6, 0.25)');
  g.addColorStop(1, 'rgba(10, 8, 6, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createParticleGlowTexture() {
  const size = 64;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,245,220,0.8)');
  g.addColorStop(0.7, 'rgba(255,230,190,0.2)');
  g.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWarningStripeTexture(anisotropy: number) {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#3c3024';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#b45309';
  for (let i = -size; i < size * 2; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 12, 0);
    ctx.lineTo(i + 12 + size, size);
    ctx.lineTo(i + size, size);
    ctx.closePath();
    ctx.fill();
  }
  return configureTexture(c, true, anisotropy);
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const wall = createWallTextures(anisotropy);
  const floor = createFloorTextures(anisotropy);
  const wallCapAlbedo = createWallCapTexture(anisotropy);
  const mesaAlbedo = createMesaTexture(anisotropy);
  const bronzeAlbedo = createBronzeTexture(anisotropy);
  const contactShadow = createContactShadowTexture();
  const particleGlow = createParticleGlowTexture();
  const warningStripe = createWarningStripeTexture(anisotropy);

  const all = [
    wall.wallAlbedo,
    wall.wallBump,
    wall.wallRoughness,
    wallCapAlbedo,
    floor.floorAlbedo,
    floor.floorBump,
    floor.floorRoughness,
    mesaAlbedo,
    bronzeAlbedo,
    contactShadow,
    particleGlow,
    warningStripe,
  ];

  return {
    ...wall,
    wallCapAlbedo,
    ...floor,
    mesaAlbedo,
    bronzeAlbedo,
    contactShadow,
    particleGlow,
    warningStripe,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
