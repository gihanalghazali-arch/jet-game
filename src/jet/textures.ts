import * as THREE from 'three';
import type { JetSkinConfig } from './types';

export interface JetPbrTextures {
  hullAlbedo: THREE.CanvasTexture;
  hullNormal: THREE.CanvasTexture;
  hullRoughness: THREE.CanvasTexture;
  hullMetalness: THREE.CanvasTexture;
  nozzleAlbedo: THREE.CanvasTexture;
  nozzleRoughness: THREE.CanvasTexture;
  roundelDecal: THREE.CanvasTexture;
  numberDecal: THREE.CanvasTexture;
  warningDecal: THREE.CanvasTexture;
  scorchDecal: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  cloudPuff: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  updateSkinTextures: (skin: JetSkinConfig) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function configureTex(tex: THREE.CanvasTexture, srgb: boolean, aniso: number, repeat = 1): THREE.CanvasTexture {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function paintHullAlbedo(canvas: HTMLCanvasElement, skin: JetSkinConfig): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  // Base composite RAM skin
  ctx.fillStyle = skin.hullHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle tonal panel variation for realism
  const panels = [
    [0, 0, 128, 170, 0.04],
    [128, 0, 180, 170, -0.05],
    [308, 0, 204, 170, 0.03],
    [0, 170, 210, 180, -0.04],
    [210, 170, 160, 180, 0.05],
    [370, 170, 142, 180, -0.03],
    [0, 350, 256, 162, 0.02],
    [256, 350, 256, 162, -0.05],
  ] as const;

  for (const [x, y, pw, ph, shade] of panels) {
    ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade})` : `rgba(0,0,0,${-shade})`;
    ctx.fillRect(x, y, pw, ph);
  }

  // Tactical squadron accent stripe band
  ctx.fillStyle = skin.stripeHex;
  ctx.globalAlpha = 0.82;
  ctx.fillRect(0, 212, w, 26);
  ctx.fillRect(0, 246, w, 8);
  ctx.globalAlpha = 1.0;

  // Panel seam lines & heavy rivets
  ctx.strokeStyle = 'rgba(10,14,20,0.52)';
  ctx.lineWidth = 2;
  for (const [x, y, pw, ph] of panels) {
    ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
  }

  // Procedural EDGE WEAR: chipped bare aluminum along panel seams and rivets!
  ctx.strokeStyle = skin.wearHex;
  ctx.lineWidth = 1.5;
  for (const [x, y, pw, ph] of panels) {
    for (let i = 0; i < 18; i++) {
      const rx = x + Math.random() * pw;
      const edgeTop = Math.random() < 0.5 ? y + 2 + Math.random() * 5 : y + ph - 2 - Math.random() * 5;
      ctx.globalAlpha = 0.25 + Math.random() * 0.48;
      ctx.fillStyle = skin.wearHex;
      ctx.fillRect(rx, edgeTop, 3 + Math.random() * 14, 1.5 + Math.random() * 2.2);
    }
    // Rivet line wear
    for (let vx = x + 12; vx < x + pw - 8; vx += 18) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.arc(vx, y + 8, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skin.wearHex;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(vx, y + 6.5, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1.0;

  // Longitudinal airflow oil & exhaust grime streaks
  for (let i = 0; i < 42; i++) {
    const sx = Math.random() * w;
    const sy = Math.random() * h;
    const len = 35 + Math.random() * 90;
    const grad = ctx.createLinearGradient(sx, sy, sx, sy + len);
    grad.addColorStop(0, 'rgba(15,18,24,0.22)');
    grad.addColorStop(1, 'rgba(15,18,24,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, sy, 1.5 + Math.random() * 3.5, len);
  }
}

function paintNumberDecal(canvas: HTMLCanvasElement, skin: JetSkinConfig): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = skin.stripeHex;
  ctx.fillRect(16, 18, 224, 10);
  ctx.fillRect(16, 228, 224, 10);
  ctx.font = '700 132px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0e141c';
  ctx.fillText(skin.code, 132, 134);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(skin.code, 128, 130);
}

function heightToNormal(heightCanvas: HTMLCanvasElement, strength = 2.6): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [nc, nCtx] = makeCanvas(w, h);
  const dst = nCtx.createImageData(w, h);
  const out = dst.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dst, 0, 0);
  return new THREE.CanvasTexture(nc);
}

export function createJetTextures(renderer: THREE.WebGLRenderer, initialSkin: JetSkinConfig): JetPbrTextures {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 1. Hull Albedo (512x512)
  const [hullC] = makeCanvas(512, 512);
  paintHullAlbedo(hullC, initialSkin);
  const hullAlbedo = configureTex(new THREE.CanvasTexture(hullC), true, aniso, 1);

  // 2. Hull Height -> Normal Map + Roughness Map + Metalness Map (with bright bare-metal edge wear!)
  const [hC, hCtx] = makeCanvas(512, 512);
  hCtx.fillStyle = '#888';
  hCtx.fillRect(0, 0, 512, 512);
  hCtx.strokeStyle = '#1d1d1d';
  hCtx.lineWidth = 4;
  for (const [x, y, pw, ph] of [
    [0, 0, 128, 170],
    [128, 0, 180, 170],
    [308, 0, 204, 170],
    [0, 170, 210, 180],
    [210, 170, 160, 180],
    [370, 170, 142, 180],
    [0, 350, 256, 162],
    [256, 350, 256, 162],
  ]) {
    hCtx.strokeRect(x + 2, y + 2, pw - 4, ph - 4);
    // Rivet indents
    hCtx.fillStyle = '#2e2e2e';
    for (let vx = x + 12; vx < x + pw - 8; vx += 18) {
      hCtx.beginPath();
      hCtx.arc(vx, y + 8, 2.2, 0, Math.PI * 2);
      hCtx.fill();
    }
  }
  const hullNormal = configureTex(heightToNormal(hC, 2.8), false, aniso, 1);

  const [rC, rCtx] = makeCanvas(512, 512);
  rCtx.fillStyle = '#8a8a8a'; // matte-satin RAM coating base (~0.54)
  rCtx.fillRect(0, 0, 512, 512);
  // Glossy edge-wear scratches (~0.18 roughness)
  rCtx.fillStyle = '#303030';
  for (let i = 0; i < 160; i++) {
    rCtx.fillRect(Math.random() * 512, Math.random() * 512, 6 + Math.random() * 24, 2 + Math.random() * 3);
  }
  const hullRoughness = configureTex(new THREE.CanvasTexture(rC), false, aniso, 1);

  const [mC, mCtx] = makeCanvas(512, 512);
  mCtx.fillStyle = '#686868'; // painted composite metalness (~0.4)
  mCtx.fillRect(0, 0, 512, 512);
  // Bare exposed alloy along wear spots (~0.95 metalness)
  mCtx.fillStyle = '#f2f2f2';
  for (let i = 0; i < 120; i++) {
    mCtx.fillRect(Math.random() * 512, Math.random() * 512, 4 + Math.random() * 20, 2);
  }
  const hullMetalness = configureTex(new THREE.CanvasTexture(mC), false, aniso, 1);

  // 3. Titanium Heat-Tinted Exhaust Nozzle
  const [nC, nCtx] = makeCanvas(256, 256);
  const nGrad = nCtx.createLinearGradient(0, 0, 0, 256);
  nGrad.addColorStop(0.0, '#444b55');
  nGrad.addColorStop(0.35, '#594f63');
  nGrad.addColorStop(0.68, '#7a593d');
  nGrad.addColorStop(1.0, '#1e2228');
  nCtx.fillStyle = nGrad;
  nCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    nCtx.fillStyle = 'rgba(0,0,0,0.42)';
    nCtx.fillRect(x, 0, 3, 256);
    nCtx.fillStyle = 'rgba(255,255,255,0.12)';
    nCtx.fillRect(x + 3, 0, 2, 256);
  }
  const nozzleAlbedo = configureTex(new THREE.CanvasTexture(nC), true, aniso, 1);

  const [nrC, nrCtx] = makeCanvas(256, 256);
  nrCtx.fillStyle = '#505050';
  nrCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    nrCtx.fillStyle = i % 2 === 0 ? '#383838' : '#787878';
    nrCtx.fillRect(Math.random() * 256, 0, 3, 256);
  }
  const nozzleRoughness = configureTex(new THREE.CanvasTexture(nrC), false, aniso, 1);

  // 4. Procedural Squadron Decals (transparent)
  const [rdC, rdCtx] = makeCanvas(256, 256);
  rdCtx.clearRect(0, 0, 256, 256);
  rdCtx.save();
  rdCtx.translate(128, 128);
  rdCtx.fillStyle = '#0f172a';
  rdCtx.beginPath();
  rdCtx.arc(0, 0, 108, 0, Math.PI * 2);
  rdCtx.fill();
  rdCtx.strokeStyle = '#f8fafc';
  rdCtx.lineWidth = 10;
  rdCtx.beginPath();
  rdCtx.arc(0, 0, 96, 0, Math.PI * 2);
  rdCtx.stroke();
  rdCtx.fillStyle = '#38bdf8';
  rdCtx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 74 : 30;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) rdCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else rdCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  rdCtx.closePath();
  rdCtx.fill();
  rdCtx.restore();
  const roundelDecal = new THREE.CanvasTexture(rdC);
  roundelDecal.colorSpace = THREE.SRGBColorSpace;
  roundelDecal.anisotropy = aniso;

  const [numC] = makeCanvas(256, 256);
  paintNumberDecal(numC, initialSkin);
  const numberDecal = new THREE.CanvasTexture(numC);
  numberDecal.colorSpace = THREE.SRGBColorSpace;
  numberDecal.anisotropy = aniso;

  const [wC, wCtx] = makeCanvas(256, 128);
  wCtx.clearRect(0, 0, 256, 128);
  wCtx.fillStyle = '#f59e0b';
  wCtx.beginPath();
  wCtx.moveTo(16, 18);
  wCtx.lineTo(220, 64);
  wCtx.lineTo(16, 110);
  wCtx.lineTo(44, 64);
  wCtx.closePath();
  wCtx.fill();
  wCtx.fillStyle = '#111827';
  wCtx.font = '700 28px "Chakra Petch", sans-serif';
  wCtx.textAlign = 'center';
  wCtx.fillText('RESCUE', 102, 74);
  const warningDecal = new THREE.CanvasTexture(wC);
  warningDecal.colorSpace = THREE.SRGBColorSpace;
  warningDecal.anisotropy = aniso;

  const [scC, scCtx] = makeCanvas(128, 128);
  const scGrad = scCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  scGrad.addColorStop(0.0, 'rgba(10,10,12,0.88)');
  scGrad.addColorStop(0.45, 'rgba(30,22,18,0.45)');
  scGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
  scCtx.fillStyle = scGrad;
  scCtx.fillRect(0, 0, 128, 128);
  const scorchDecal = new THREE.CanvasTexture(scC);
  scorchDecal.colorSpace = THREE.SRGBColorSpace;

  // 5. Stratified Canyon / Mountain Rock PBR Texture
  const [rkC, rkCtx] = makeCanvas(512, 512);
  rkCtx.fillStyle = '#9aa0a8';
  rkCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 3) {
    const shade = 120 + Math.sin(y * 0.08) * 32 + (Math.random() - 0.5) * 28;
    rkCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    rkCtx.fillRect(0, y, 512, 3);
  }
  for (let i = 0; i < 650; i++) {
    const s = 90 + Math.random() * 140;
    rkCtx.fillStyle = `rgba(${s},${s},${s},0.22)`;
    rkCtx.fillRect(Math.random() * 512, Math.random() * 512, 8 + Math.random() * 34, 4 + Math.random() * 12);
  }
  const rockAlbedo = configureTex(new THREE.CanvasTexture(rkC), true, aniso, 16);
  const rockBump = configureTex(new THREE.CanvasTexture(rkC), false, aniso, 16);

  // 6. Soft volumetric cloud puff texture
  const [cpC, cpCtx] = makeCanvas(256, 256);
  cpCtx.clearRect(0, 0, 256, 256);
  const puffs = [
    [128, 130, 88, 0.58],
    [82, 146, 62, 0.52],
    [176, 142, 66, 0.5],
    [110, 96, 58, 0.45],
    [154, 102, 52, 0.42],
  ];
  for (const [px, py, pr, op] of puffs) {
    const g = cpCtx.createRadialGradient(px, py - pr * 0.15, pr * 0.08, px, py, pr);
    g.addColorStop(0.0, `rgba(255,255,255,${op})`);
    g.addColorStop(0.55, `rgba(240,245,255,${op * 0.55})`);
    g.addColorStop(1.0, 'rgba(220,232,248,0)');
    cpCtx.fillStyle = g;
    cpCtx.beginPath();
    cpCtx.arc(px, py, pr, 0, Math.PI * 2);
    cpCtx.fill();
  }
  const cloudPuff = new THREE.CanvasTexture(cpC);
  cloudPuff.colorSpace = THREE.SRGBColorSpace;

  // 7. GPU soft spark/smoke sprite
  const [psC, psCtx] = makeCanvas(64, 64);
  const pg = psCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pg.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  pg.addColorStop(0.38, 'rgba(255,255,255,0.68)');
  pg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  psCtx.fillStyle = pg;
  psCtx.fillRect(0, 0, 64, 64);
  const particleSoft = new THREE.CanvasTexture(psC);
  particleSoft.colorSpace = THREE.SRGBColorSpace;

  // 8. Water ripple normal map
  const [wtC, wtCtx] = makeCanvas(256, 256);
  wtCtx.fillStyle = '#808080';
  wtCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 14 + Math.random() * 44;
    wtCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    wtCtx.beginPath();
    wtCtx.ellipse(x, y, w, 4 + Math.random() * 5, 0, 0, Math.PI * 2);
    wtCtx.fill();
  }
  const waterNormal = configureTex(heightToNormal(wtC, 1.8), false, aniso, 12);

  return {
    hullAlbedo,
    hullNormal,
    hullRoughness,
    hullMetalness,
    nozzleAlbedo,
    nozzleRoughness,
    roundelDecal,
    numberDecal,
    warningDecal,
    scorchDecal,
    rockAlbedo,
    rockBump,
    cloudPuff,
    particleSoft,
    waterNormal,
    updateSkinTextures(skin: JetSkinConfig) {
      paintHullAlbedo(hullC, skin);
      hullAlbedo.needsUpdate = true;
      paintNumberDecal(numC, skin);
      numberDecal.needsUpdate = true;
    },
    dispose() {
      hullAlbedo.dispose();
      hullNormal.dispose();
      hullRoughness.dispose();
      hullMetalness.dispose();
      nozzleAlbedo.dispose();
      nozzleRoughness.dispose();
      roundelDecal.dispose();
      numberDecal.dispose();
      warningDecal.dispose();
      scorchDecal.dispose();
      rockAlbedo.dispose();
      rockBump.dispose();
      cloudPuff.dispose();
      particleSoft.dispose();
      waterNormal.dispose();
    },
  };
}
