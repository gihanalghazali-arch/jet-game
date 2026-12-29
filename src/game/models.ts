import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { GEM_META, type GemType } from './types';

export interface PlayerRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  haloRing: THREE.Mesh;
  visorGlow: THREE.Mesh;
  shieldSphere: THREE.Mesh;
  compassArrow: THREE.Group;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  shadowMesh: THREE.Mesh;
  thrusterGlow: THREE.Mesh;
}

export interface GemRig {
  group: THREE.Group;
  crystal: THREE.Mesh;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh | null;
  shadowMesh: THREE.Mesh;
  glowSprite: THREE.Sprite;
  beam: THREE.Mesh;
  type: GemType;
}

export interface PendulumRig {
  group: THREE.Group;
  pivot: THREE.Group;
  bladeTipLocal: THREE.Vector3;
  bladeMat: THREE.MeshStandardMaterial;
}

export interface SpikeRig {
  group: THREE.Group;
  spikeGroup: THREE.Group;
  telegraphMat: THREE.MeshStandardMaterial;
}

export interface SentinelRig {
  group: THREE.Group;
  shell: THREE.Group;
  collar: THREE.Mesh;
  eyeMat: THREE.MeshStandardMaterial;
  warningRing: THREE.Mesh;
}

export interface ExitPortalRig {
  group: THREE.Group;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  vortexMat: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshBasicMaterial;
  beaconMesh: THREE.Mesh;
  portalLight: THREE.PointLight;
}

export function buildPlayerModel(textures: ProceduralTextureSet): PlayerRig {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xf4ece0,
    roughness: 0.34,
    metalness: 0.08,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x1b222c,
    roughness: 0.22,
    metalness: 0.65,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a14a,
    map: textures.bronzeAlbedo,
    roughness: 0.28,
    metalness: 0.88,
  });
  const verdigrisMat = new THREE.MeshStandardMaterial({
    color: 0x2f8f83,
    roughness: 0.6,
    metalness: 0.25,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
    roughness: 0.15,
    metalness: 0.1,
  });

  // 1. Lower sculpted hover plinth / twin foot skis (grounded near y = 0.08)
  const skiGeo = new THREE.BoxGeometry(0.18, 0.11, 0.56);
  const leftSki = new THREE.Mesh(skiGeo, obsidianMat);
  leftSki.position.set(-0.22, 0.1, 0.02);
  leftSki.castShadow = true;
  const rightSki = new THREE.Mesh(skiGeo, obsidianMat);
  rightSki.position.set(0.22, 0.1, 0.02);
  rightSki.castShadow = true;
  bodyGroup.add(leftSki, rightSki);

  // Brass ski tips
  const tipGeo = new THREE.ConeGeometry(0.11, 0.22, 4);
  tipGeo.rotateX(Math.PI / 2);
  tipGeo.rotateZ(Math.PI / 4);
  const tipL = new THREE.Mesh(tipGeo, brassMat);
  tipL.position.set(-0.22, 0.11, 0.36);
  const tipR = new THREE.Mesh(tipGeo, brassMat);
  tipR.position.set(0.22, 0.11, 0.36);
  bodyGroup.add(tipL, tipR);

  // 2. Thruster energy core underneath torso
  const thrusterGlow = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.32, 8),
    new THREE.MeshBasicMaterial({ color: 0x45e3cf, transparent: true, opacity: 0.8 })
  );
  thrusterGlow.rotation.x = Math.PI;
  thrusterGlow.position.set(0, 0.26, 0);
  bodyGroup.add(thrusterGlow);

  // 3. Primary silhouette: tapered lathe torso (ceramic tunic)
  const torsoPts = [
    new THREE.Vector2(0.0, 0.28),
    new THREE.Vector2(0.32, 0.35),
    new THREE.Vector2(0.38, 0.72),
    new THREE.Vector2(0.31, 1.08),
    new THREE.Vector2(0.2, 1.2),
    new THREE.Vector2(0.0, 1.22),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), ceramicMat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // 4. Equatorial brass belt & teal sash cape
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.045, 10, 24), brassMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.68;
  bodyGroup.add(belt);

  const sashShape = new THREE.Shape();
  sashShape.moveTo(-0.22, 0);
  sashShape.lineTo(0.22, 0);
  sashShape.lineTo(0.3, -0.58);
  sashShape.lineTo(0, -0.44);
  sashShape.lineTo(-0.3, -0.58);
  sashShape.closePath();
  const sashGeo = new THREE.ExtrudeGeometry(sashShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2,
  });
  const cape = new THREE.Mesh(sashGeo, verdigrisMat);
  cape.position.set(0, 1.06, -0.34);
  cape.rotation.x = 0.24;
  cape.castShadow = true;
  bodyGroup.add(cape);

  // 5. Articulated shoulder pauldrons
  const pauldronGeo = new THREE.SphereGeometry(0.18, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const pL = new THREE.Mesh(pauldronGeo, brassMat);
  pL.position.set(-0.41, 0.98, 0);
  pL.rotation.z = 0.5;
  pL.castShadow = true;
  const pR = new THREE.Mesh(pauldronGeo, brassMat);
  pR.position.set(0.41, 0.98, 0);
  pR.rotation.z = -0.5;
  pR.castShadow = true;
  bodyGroup.add(pL, pR);

  // 6. Head dome + obsidian visor + luminous eye slit facing +Z
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 14), ceramicMat);
  head.position.set(0, 1.4, 0);
  head.castShadow = true;
  bodyGroup.add(head);

  const helmCrest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.42), brassMat);
  helmCrest.position.set(0, 1.63, -0.02);
  helmCrest.castShadow = true;
  bodyGroup.add(helmCrest);

  const visorBand = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.265, 0.15, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9), obsidianMat);
  visorBand.position.set(0, 1.41, 0.01);
  bodyGroup.add(visorBand);

  const visorGlow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.055, 0.07), visorMat);
  visorGlow.position.set(0, 1.41, 0.26);
  bodyGroup.add(visorGlow);

  // 7. Spinning sun compass halo mounted on back
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.032, 8, 24), brassMat);
  haloRing.position.set(0, 1.24, -0.34);
  bodyGroup.add(haloRing);

  // 8. Shield sphere overlay (visible only when Sapphire shield is active)
  const shieldSphere = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.06, 2),
    new THREE.MeshPhysicalMaterial({
      color: 0x60a5fa,
      emissive: 0x2563eb,
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      wireframe: false,
    })
  );
  shieldSphere.position.y = 0.9;
  shieldSphere.visible = false;
  shieldSphere.renderOrder = 3;
  group.add(shieldSphere);

  // 9. Diegetic directional compass chevron hovering gently in front of feet
  const compassArrow = new THREE.Group();
  compassArrow.position.y = 0.12;
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.36);
  arrowShape.lineTo(0.24, -0.1);
  arrowShape.lineTo(0, 0.04);
  arrowShape.lineTo(-0.24, -0.1);
  arrowShape.closePath();
  const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    bevelSegments: 1,
  });
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMesh = new THREE.Mesh(
    arrowGeo,
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.7,
    })
  );
  arrowMesh.position.z = 1.2;
  compassArrow.add(arrowMesh);
  group.add(compassArrow);

  // 10. Ground contact shadow plane
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 1.45),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  group.add(shadowMesh);

  return {
    group,
    bodyGroup,
    haloRing,
    visorGlow,
    shieldSphere,
    compassArrow,
    hitFlashMaterials: [ceramicMat, verdigrisMat],
    shadowMesh,
    thrusterGlow,
  };
}

export function buildGemModel(type: GemType, textures: ProceduralTextureSet): GemRig {
  const meta = GEM_META[type];
  const group = new THREE.Group();

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: meta.hex,
    emissive: meta.emissive,
    emissiveIntensity: 0.85,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    flatShading: true,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: type === 'sapphire' ? 0xdbeafe : type === 'ruby' ? 0x262626 : 0xf0c264,
    roughness: type === 'ruby' ? 0.25 : 0.2,
    metalness: 0.92,
  });

  // Distinct crystal silhouette per gem type
  let crystalGeo: THREE.BufferGeometry;
  if (type === 'emerald') {
    crystalGeo = new THREE.OctahedronGeometry(0.46, 0);
    crystalGeo.scale(0.88, 1.38, 0.88);
  } else if (type === 'sapphire') {
    crystalGeo = new THREE.IcosahedronGeometry(0.44, 0);
    crystalGeo.scale(0.95, 1.2, 0.95);
  } else if (type === 'amber') {
    crystalGeo = new THREE.DodecahedronGeometry(0.43, 0);
  } else {
    // Ruby faceted bipyramid
    crystalGeo = new THREE.OctahedronGeometry(0.5, 0);
    crystalGeo.scale(1.05, 1.25, 1.05);
  }

  const crystal = new THREE.Mesh(crystalGeo, crystalMat);
  crystal.position.y = 1.25;
  crystal.castShadow = true;
  group.add(crystal);

  // Orbiting filigree rings
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.032, 8, 28), goldMat);
  ringA.position.y = 1.25;
  ringA.rotation.x = Math.PI * 0.38;
  group.add(ringA);

  let ringB: THREE.Mesh | null = null;
  if (type === 'sapphire' || type === 'ruby') {
    ringB = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.025, 8, 28), goldMat);
    ringB.position.y = 1.25;
    ringB.rotation.y = Math.PI * 0.5;
    ringB.rotation.x = -Math.PI * 0.28;
    group.add(ringB);
  }

  // Carved stone altar pedestal grounded at y = 0
  const pedestalMat = new THREE.MeshStandardMaterial({
    color: 0x8e7c63,
    roughness: 0.85,
    metalness: 0.05,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, 0.16, 8), pedestalMat);
  base.position.y = 0.08;
  base.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.03, 6, 16), goldMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.16;
  group.add(base, trim);

  // Subtle vertical light shaft beam so gems read clearly across corridors
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.42, 3.6, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: meta.hex,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  beam.position.y = 1.9;
  group.add(beam);

  // Luminous soft glow halo sprite
  const glowSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.particleGlow,
      color: meta.hex,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glowSprite.position.y = 1.25;
  glowSprite.scale.set(1.9, 1.9, 1);
  group.add(glowSprite);

  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  group.add(shadowMesh);

  return { group, crystal, ringA, ringB, shadowMesh, glowSprite, beam, type };
}

export function buildPendulumObstacle(axis: 'x' | 'z', cellSize: number, textures: ProceduralTextureSet): PendulumRig {
  const group = new THREE.Group();
  if (axis === 'x') {
    group.rotation.y = Math.PI / 2;
  }

  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xa67c3c,
    map: textures.bronzeAlbedo,
    roughness: 0.34,
    metalness: 0.85,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x6e5d49,
    roughness: 0.88,
    metalness: 0.05,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0x3f1212,
    emissiveIntensity: 0.15,
    roughness: 0.18,
    metalness: 0.94,
  });

  // Floor hazard stripe track
  const track = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, cellSize - 0.18),
    new THREE.MeshStandardMaterial({
      map: textures.warningStripe,
      roughness: 0.85,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  track.rotation.x = -Math.PI / 2;
  track.position.y = 0.025;
  track.receiveShadow = true;
  group.add(track);

  // Twin overhead stone support brackets anchored into corridor walls
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, cellSize + 0.1), stoneMat);
  beam.position.y = 3.25;
  beam.castShadow = true;
  group.add(beam);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 12), bronzeMat);
  hub.rotation.x = Math.PI / 2;
  hub.position.y = 3.15;
  group.add(hub);

  // Pivoting pendulum arm
  const pivot = new THREE.Group();
  pivot.position.y = 3.15;
  group.add(pivot);

  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.25, 10), bronzeMat);
  rod.position.y = -1.12;
  rod.castShadow = true;
  pivot.add(rod);

  // Crescent axe blade extruded shape
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, -0.35);
  bladeShape.quadraticCurveTo(0.85, -0.05, 0.95, 0.45);
  bladeShape.quadraticCurveTo(0.35, 0.25, 0, 0.28);
  bladeShape.quadraticCurveTo(-0.35, 0.25, -0.95, 0.45);
  bladeShape.quadraticCurveTo(-0.85, -0.05, 0, -0.35);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 2,
  });
  bladeGeo.center();
  bladeGeo.rotateY(Math.PI / 2);

  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.y = -2.28;
  blade.castShadow = true;
  pivot.add(blade);

  // Decorative bronze boss center
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.22, 10), bronzeMat);
  boss.rotation.z = Math.PI / 2;
  boss.position.y = -2.18;
  pivot.add(boss);

  return {
    group,
    pivot,
    bladeTipLocal: new THREE.Vector3(0, -2.28, 0),
    bladeMat,
  };
}

export function buildSpikeObstacle(textures: ProceduralTextureSet): SpikeRig {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x3b332b,
    map: textures.bronzeAlbedo,
    roughness: 0.65,
    metalness: 0.55,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.24,
    metalness: 0.9,
  });
  const telegraphMat = new THREE.MeshStandardMaterial({
    color: 0x5c2b16,
    emissive: 0xd9480f,
    emissiveIntensity: 0.08,
    roughness: 0.5,
    metalness: 0.3,
  });

  // Recessed floor plate
  const plate = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 2.55), frameMat);
  plate.position.y = 0.04;
  plate.receiveShadow = true;
  group.add(plate);

  // Telegraph glowing ember inset slots
  const glowBorder = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), telegraphMat);
  glowBorder.rotation.x = -Math.PI / 2;
  glowBorder.position.y = 0.085;
  group.add(glowBorder);

  // 3x3 array of iron spikes that rise cleanly from the grate
  const spikeGroup = new THREE.Group();
  const spikeGeo = new THREE.ConeGeometry(0.14, 1.18, 4);
  const offsets = [-0.68, 0, 0.68];
  for (const ox of offsets) {
    for (const oz of offsets) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.08, 6), frameMat);
      collar.position.set(ox, 0.1, oz);
      group.add(collar);

      const spike = new THREE.Mesh(spikeGeo, ironMat);
      spike.position.set(ox, 0.59, oz);
      spike.rotation.y = Math.PI / 4;
      spike.castShadow = true;
      spikeGroup.add(spike);
    }
  }
  spikeGroup.position.y = -1.1; // retracted initially
  group.add(spikeGroup);

  return { group, spikeGroup, telegraphMat };
}

export function buildSentinelObstacle(textures: ProceduralTextureSet): SentinelRig {
  const group = new THREE.Group();

  const shell = new THREE.Group();
  shell.position.y = 1.05;
  group.add(shell);

  const basaltMat = new THREE.MeshStandardMaterial({
    color: 0x2a2d34,
    roughness: 0.72,
    metalness: 0.2,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc28f42,
    map: textures.bronzeAlbedo,
    roughness: 0.3,
    metalness: 0.88,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff5a5f,
    emissive: 0xe63946,
    emissiveIntensity: 2.2,
    roughness: 0.15,
    metalness: 0.1,
  });

  // Core carved sphere
  const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 1), basaltMat);
  core.castShadow = true;
  shell.add(core);

  // Brass meridian ribs
  const rib1 = new THREE.Mesh(new THREE.TorusGeometry(0.71, 0.045, 8, 24), brassMat);
  const rib2 = new THREE.Mesh(new THREE.TorusGeometry(0.71, 0.045, 8, 24), brassMat);
  rib2.rotation.y = Math.PI / 2;
  shell.add(rib1, rib2);

  // Rotating spiked crown collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 8, 20), brassMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.05;
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 4), basaltMat);
    spike.position.set(Math.cos(angle) * 1.08, 0, Math.sin(angle) * 1.08);
    spike.rotation.z = -Math.PI / 2;
    spike.rotation.y = -angle;
    collar.add(spike);
  }
  group.add(collar);

  // Furnace eye lens facing +Z
  const eyeHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.18, 12), brassMat);
  eyeHousing.rotation.x = Math.PI / 2;
  eyeHousing.position.set(0, 0, 0.65);
  shell.add(eyeHousing);

  const eyeCore = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), eyeMat);
  eyeCore.position.set(0, 0, 0.72);
  shell.add(eyeCore);

  // Floor warning ring
  const warningRing = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.15, 28),
    new THREE.MeshBasicMaterial({
      color: 0xe63946,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  warningRing.rotation.x = -Math.PI / 2;
  warningRing.position.y = 0.03;
  group.add(warningRing);

  return { group, shell, collar, eyeMat, warningRing };
}

export function buildExitPortal(textures: ProceduralTextureSet): ExitPortalRig {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xd3ba8f,
    map: textures.wallCapAlbedo,
    roughness: 0.78,
    metalness: 0.08,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xd49c46,
    map: textures.bronzeAlbedo,
    roughness: 0.25,
    metalness: 0.9,
  });

  // Stepped circular altar dais
  const step1 = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.92, 0.16, 12), stoneMat);
  step1.position.y = 0.08;
  step1.receiveShadow = true;
  const step2 = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.56, 0.14, 12), stoneMat);
  step2.position.y = 0.22;
  step2.receiveShadow = true;
  group.add(step1, step2);

  // Twin carved obelisk pillars flanking the gate
  const pillarGeo = new THREE.BoxGeometry(0.46, 3.2, 0.46);
  const pL = new THREE.Mesh(pillarGeo, stoneMat);
  pL.position.set(-1.35, 1.75, 0);
  pL.castShadow = true;
  const pR = new THREE.Mesh(pillarGeo, stoneMat);
  pR.position.set(1.35, 1.75, 0);
  pR.castShadow = true;
  group.add(pL, pR);

  const capGeo = new THREE.ConeGeometry(0.42, 0.58, 4);
  capGeo.rotateY(Math.PI / 4);
  const capL = new THREE.Mesh(capGeo, bronzeMat);
  capL.position.set(-1.35, 3.64, 0);
  const capR = new THREE.Mesh(capGeo, bronzeMat);
  capR.position.set(1.35, 3.64, 0);
  group.add(capL, capR);

  // Rotating celestial astrolabe rings
  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.075, 12, 32), bronzeMat);
  ringOuter.position.y = 1.68;
  ringOuter.castShadow = true;
  group.add(ringOuter);

  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.045, 10, 28), bronzeMat);
  ringInner.position.y = 1.68;
  group.add(ringInner);

  // Portal energy curtain (locked=amber/slate -> unlocked=vibrant turquoise vortex)
  const vortexMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    emissive: 0x92400e,
    emissiveIntensity: 0.4,
    roughness: 0.15,
    metalness: 0.3,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const vortex = new THREE.Mesh(new THREE.CircleGeometry(0.9, 28), vortexMat);
  vortex.position.y = 1.68;
  group.add(vortex);

  // Tall skyward orienting light beacon visible above maze walls
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.85, 22, 16, 1, true), beaconMat);
  beaconMesh.position.y = 11.2;
  group.add(beaconMesh);

  const portalLight = new THREE.PointLight(0xf59e0b, 1.8, 12, 1.5);
  portalLight.position.set(0, 2.0, 0);
  group.add(portalLight);

  return { group, ringOuter, ringInner, vortexMat, beaconMat, beaconMesh, portalLight };
}

export function buildBrazier(textures: ProceduralTextureSet): { group: THREE.Group; flame: THREE.Mesh } {
  const group = new THREE.Group();
  const bowlMat = new THREE.MeshStandardMaterial({
    color: 0x4c4034,
    map: textures.bronzeAlbedo,
    roughness: 0.45,
    metalness: 0.72,
  });
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.18, 0.36, 8), bowlMat);
  bowl.position.y = 0.18;
  group.add(bowl);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.56, 6),
    new THREE.MeshBasicMaterial({ color: 0xffb703 })
  );
  flame.position.y = 0.58;
  group.add(flame);

  return { group, flame };
}

export interface MonsterRig {
  group: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  head: THREE.Group;
  eyeMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  auraRing: THREE.Mesh;
  monsterLight: THREE.PointLight;
}

export function buildBigMonster(textures: ProceduralTextureSet): MonsterRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const obsidianHide = new THREE.MeshStandardMaterial({
    color: 0x1a1718,
    roughness: 0.78,
    metalness: 0.16,
  });
  const armorBronze = new THREE.MeshStandardMaterial({
    color: 0x7c5328,
    map: textures.bronzeAlbedo,
    roughness: 0.34,
    metalness: 0.86,
  });
  const hornMat = new THREE.MeshStandardMaterial({
    color: 0xd9c7a4,
    roughness: 0.48,
    metalness: 0.08,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff2d20,
    emissiveIntensity: 3.0,
    roughness: 0.15,
    metalness: 0.1,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2b,
    emissive: 0xe63946,
    emissiveIntensity: 1.9,
    roughness: 0.25,
    metalness: 0.15,
  });

  // 1. Massive articulated legs (pivoted at hip y = 1.25)
  const makeLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.56, 1.25, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.78, 8), obsidianHide);
    thigh.position.y = -0.35;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.65, 8), armorBronze);
    shin.position.y = -0.88;
    shin.castShadow = true;
    const hoof = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.2, 0.62), obsidianHide);
    hoof.position.set(0, -1.16, 0.14);
    leg.add(thigh, shin, hoof);
    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  body.add(leftLeg, rightLeg);

  // 2. Hulking broad torso
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.56, 0.48, 8), armorBronze);
  pelvis.position.y = 1.32;
  pelvis.castShadow = true;
  body.add(pelvis);

  const chestPts = [
    new THREE.Vector2(0.0, 1.48),
    new THREE.Vector2(0.68, 1.54),
    new THREE.Vector2(0.95, 2.05),
    new THREE.Vector2(1.06, 2.55),
    new THREE.Vector2(0.76, 2.95),
    new THREE.Vector2(0.0, 3.0),
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(chestPts, 10), obsidianHide);
  chest.scale.set(1.08, 1, 0.86);
  chest.castShadow = true;
  body.add(chest);

  // Glowing molten furnace rib core on front chest
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), coreMat);
  core.position.set(0, 2.28, 0.78);
  core.scale.set(1.1, 1.35, 0.45);
  body.add(core);

  // Bronze breastplate straps + spiked pauldrons
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.09, 8, 18), armorBronze);
  strap.rotation.x = Math.PI / 2 - 0.15;
  strap.position.set(0, 2.52, 0);
  body.add(strap);

  const spikeGeo = new THREE.ConeGeometry(0.14, 0.52, 5);
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), armorBronze);
    pauldron.position.set(side * 1.12, 2.66, 0.02);
    pauldron.rotation.z = -side * 0.42;
    pauldron.castShadow = true;
    const sp = new THREE.Mesh(spikeGeo, hornMat);
    sp.position.set(0, 0.48, 0);
    pauldron.add(sp);
    body.add(pauldron);
  }

  // 3. Long menacing arms with curved claws (pivoted at shoulder)
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.18, 2.45, 0.08);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.92, 8), obsidianHide);
    upper.position.y = -0.45;
    upper.castShadow = true;
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.95, 8), armorBronze);
    forearm.position.set(0, -1.16, 0.22);
    forearm.rotation.x = -0.45;
    forearm.castShadow = true;
    const fist = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), obsidianHide);
    fist.position.set(0, -1.55, 0.48);
    // 3 curved claws
    for (let i = -1; i <= 1; i++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.42, 4), hornMat);
      claw.position.set(i * 0.13, -0.22, 0.16);
      claw.rotation.x = Math.PI * 0.72;
      fist.add(claw);
    }
    arm.add(upper, forearm, fist);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  body.add(leftArm, rightArm);

  // 4. Towering Horned Skull Head (peaks ~3.85m above floor, visible over 3.2m walls!)
  const head = new THREE.Group();
  head.position.set(0, 3.06, 0.32);
  body.add(head);

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.68, 0.84), obsidianHide);
  skull.castShadow = true;
  head.add(skull);

  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.56), armorBronze);
  snout.position.set(0, -0.14, 0.52);
  head.add(snout);

  // Sweeping giant curved horns
  for (const side of [-1, 1]) {
    const hCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.36, 0.18, 0.05),
      new THREE.Vector3(side * 0.78, 0.42, 0.25),
      new THREE.Vector3(side * 0.92, 0.88, 0.62),
      new THREE.Vector3(side * 0.68, 1.18, 0.88),
    ]);
    const horn = new THREE.Mesh(new THREE.TubeGeometry(hCurve, 12, 0.1, 7, false), hornMat);
    horn.castShadow = true;
    head.add(horn);
  }

  // Blazing furnace eyes
  const eyeGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.2, 0.08, 0.42);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.2, 0.08, 0.42);
  head.add(eyeL, eyeR);

  // 5. Threat aura ground ring + crimson point light
  const auraRing = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.48, 32),
    new THREE.MeshBasicMaterial({
      color: 0xe63946,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.035;
  group.add(auraRing);

  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.8),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  group.add(shadowMesh);

  const monsterLight = new THREE.PointLight(0xff3b30, 3.2, 11, 1.6);
  monsterLight.position.set(0, 2.4, 0.9);
  body.add(monsterLight);

  return { group, body, leftLeg, rightLeg, leftArm, rightArm, head, eyeMat, coreMat, auraRing, monsterLight };
}

export interface FpHandsRig {
  group: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  crystalMesh: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  primaryMat: THREE.MeshStandardMaterial;
  secondaryMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
}

export function buildFirstPersonHands(
  skin: { primaryHex: number; secondaryHex: number; accentHex: number; visorHex: number },
  textures: ProceduralTextureSet
): FpHandsRig {
  const group = new THREE.Group();

  const primaryMat = new THREE.MeshStandardMaterial({
    color: skin.primaryHex,
    roughness: 0.36,
    metalness: 0.14,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: skin.secondaryHex,
    map: textures.bronzeAlbedo,
    roughness: 0.25,
    metalness: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: skin.accentHex,
    roughness: 0.45,
    metalness: 0.35,
  });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: skin.visorHex,
    emissive: skin.visorHex,
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.2,
  });

  const makeArm = (side: -1 | 1) => {
    const hand = new THREE.Group();
    hand.position.set(side * 0.42, -0.34, -0.58);
    // Forearm bracer
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, 0.42, 8), primaryMat);
    bracer.rotation.x = Math.PI * 0.42;
    bracer.position.set(0, -0.02, 0.08);
    // Cuff band
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.015, 6, 16), secondaryMat);
    cuff.rotation.x = Math.PI * 0.08;
    cuff.position.set(0, 0.01, -0.02);
    // Sculpted palm/knuckle guard
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.13), secondaryMat);
    fist.position.set(0, 0.03, -0.14);
    const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.025, 0.08), accentMat);
    inlay.position.set(0, 0.072, -0.14);
    hand.add(bracer, cuff, fist, inlay);
    return hand;
  };

  const leftHand = makeArm(-1);
  const rightHand = makeArm(1);
  // Small levitating enchanted crystal charm above left gauntlet
  const crystalMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), crystalMat);
  crystalMesh.position.set(0, 0.14, -0.15);
  leftHand.add(crystalMesh);

  group.add(leftHand, rightHand);
  return { group, leftHand, rightHand, crystalMesh, crystalMat, primaryMat, secondaryMat, accentMat };
}

export function applySkinColors(
  playerRig: PlayerRig,
  fpHands: FpHandsRig,
  skin: { primaryHex: number; secondaryHex: number; accentHex: number; visorHex: number }
): void {
  fpHands.primaryMat.color.setHex(skin.primaryHex);
  fpHands.secondaryMat.color.setHex(skin.secondaryHex);
  fpHands.accentMat.color.setHex(skin.accentHex);
  fpHands.crystalMat.color.setHex(skin.visorHex);
  fpHands.crystalMat.emissive.setHex(skin.visorHex);

  // Sync third-person title/victory hero skin too
  if (playerRig.hitFlashMaterials[0]) playerRig.hitFlashMaterials[0].color.setHex(skin.primaryHex);
  if (playerRig.hitFlashMaterials[1]) playerRig.hitFlashMaterials[1].color.setHex(skin.accentHex);
  const vMat = playerRig.visorGlow.material as THREE.MeshStandardMaterial;
  vMat.color.setHex(skin.visorHex);
  vMat.emissive.setHex(skin.visorHex);
}

export interface KeyRig {
  group: THREE.Group;
  keyBody: THREE.Group;
  halo: THREE.Mesh;
}

export function buildHiddenKeyModel(textures: ProceduralTextureSet): KeyRig {
  const group = new THREE.Group();
  const keyBody = new THREE.Group();
  keyBody.position.y = 1.05;
  group.add(keyBody);

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xd97706,
    emissiveIntensity: 0.75,
    map: textures.bronzeAlbedo,
    roughness: 0.18,
    metalness: 0.94,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0xfff7c2,
    emissive: 0xfbbf24,
    emissiveIntensity: 1.5,
    roughness: 0.1,
    metalness: 0.2,
  });

  // Ornate bow ring
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 8, 20), goldMat);
  bow.position.y = 0.36;
  const centerGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), gemMat);
  centerGem.position.y = 0.36;
  // Fluted vertical shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.85, 8), goldMat);
  shaft.position.y = -0.2;
  // Bitted teeth
  const tooth1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.05), goldMat);
  tooth1.position.set(0.12, -0.44, 0);
  const tooth2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.05), goldMat);
  tooth2.position.set(0.09, -0.58, 0);
  // Subtle wing guards
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.08), goldMat);
  guard.position.y = 0.06;

  keyBody.add(bow, centerGem, shaft, tooth1, tooth2, guard);

  // Faint low halo ring (no skyward beam, so keys stay cleverly hidden!)
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.56, 20),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.04;
  group.add(halo);

  return { group, keyBody, halo };
}

export interface BoulderRig {
  group: THREE.Group;
  sphere: THREE.Group;
}

export function buildBoulderModel(textures: ProceduralTextureSet): BoulderRig {
  const group = new THREE.Group();
  const sphere = new THREE.Group();
  sphere.position.y = 1.15;
  group.add(sphere);

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6e6257,
    map: textures.wallAlbedo,
    bumpMap: textures.wallBump,
    bumpScale: 0.16,
    roughness: 0.88,
    metalness: 0.06,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x9c7236,
    map: textures.bronzeAlbedo,
    roughness: 0.35,
    metalness: 0.85,
  });

  const ball = new THREE.Mesh(new THREE.DodecahedronGeometry(1.12, 1), rockMat);
  ball.castShadow = true;
  ball.receiveShadow = true;
  const band1 = new THREE.Mesh(new THREE.TorusGeometry(1.13, 0.06, 8, 22), bandMat);
  const band2 = new THREE.Mesh(new THREE.TorusGeometry(1.13, 0.06, 8, 22), bandMat);
  band2.rotation.y = Math.PI / 2;
  sphere.add(ball, band1, band2);

  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.03;
  group.add(shadowMesh);

  return { group, sphere };
}

export function buildUrnModel(textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  const clayMat = new THREE.MeshStandardMaterial({
    color: 0xb66a3c,
    roughness: 0.72,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xc99642,
    map: textures.bronzeAlbedo,
    roughness: 0.3,
    metalness: 0.82,
  });
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.42, 0.34),
    new THREE.Vector2(0.36, 0.68),
    new THREE.Vector2(0.2, 0.86),
    new THREE.Vector2(0.26, 0.98),
    new THREE.Vector2(0.18, 0.98),
  ];
  const vessel = new THREE.Mesh(new THREE.LatheGeometry(pts, 12), clayMat);
  vessel.castShadow = true;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.032, 6, 16), rimMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.48;
  group.add(vessel, band);
  return group;
}
