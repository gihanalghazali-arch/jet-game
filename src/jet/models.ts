import * as THREE from 'three';
import { createAfterburnerMaterial } from './shaders';
import type { JetPbrTextures } from './textures';
import type { JetSkinConfig } from './types';

export interface FighterJetRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  leftPlume: THREE.Mesh;
  rightPlume: THREE.Mesh;
  leftPlumeMat: THREE.ShaderMaterial;
  rightPlumeMat: THREE.ShaderMaterial;
  canopyMat: THREE.MeshPhysicalMaterial;
  hullMat: THREE.MeshStandardMaterial;
  wingMat: THREE.MeshStandardMaterial;
  leftWingTip: THREE.Object3D;
  rightWingTip: THREE.Object3D;
  cockpitAnchor: THREE.Object3D;
  muzzleLeft: THREE.Object3D;
  muzzleRight: THREE.Object3D;
  leftNozzleGlow: THREE.PointLight;
}

/**
 * High-poly sculpted composite 5th-gen fighter jet facing -Z (standard Three.js forward!)
 */
export function buildFighterJet(
  textures: JetPbrTextures,
  skin: JetSkinConfig,
  isEnemy = false,
  isRemotePlayer = false
): FighterJetRig {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const hullMat = new THREE.MeshStandardMaterial({
    color: isEnemy ? 0x2d3138 : isRemotePlayer ? new THREE.Color(skin.hullHex) : 0xffffff,
    map: isEnemy || isRemotePlayer ? null : textures.hullAlbedo,
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.hullRoughness,
    metalnessMap: textures.hullMetalness,
    roughness: isEnemy ? 0.44 : isRemotePlayer ? 0.62 : 1.0,
    metalness: isEnemy ? 0.55 : isRemotePlayer ? 0.72 : 0.92,
  });

  const wingMat = new THREE.MeshStandardMaterial({
    color: isEnemy ? 0x7c1d21 : new THREE.Color(skin.wingHex),
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: textures.hullRoughness,
    roughness: 0.78,
    metalness: 0.58,
  });

  const nozzleMat = new THREE.MeshStandardMaterial({
    map: textures.nozzleAlbedo,
    roughnessMap: textures.nozzleRoughness,
    roughness: 0.55,
    metalness: 0.94,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: isEnemy ? 0x450a0a : skin.canopyTint,
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.78,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x151921,
    roughness: 0.42,
    metalness: 0.72,
  });

  const missileMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.3,
    metalness: 0.5,
  });

  // 1. High-poly Lathe Fuselage (nose cone at -Z, twin engine deck at +Z)
  const fusePts = [
    new THREE.Vector2(0.0, 5.2),   // radome tip
    new THREE.Vector2(0.22, 4.4),
    new THREE.Vector2(0.55, 3.1),
    new THREE.Vector2(0.86, 1.5),
    new THREE.Vector2(1.06, 0.0),
    new THREE.Vector2(1.12, -1.6),
    new THREE.Vector2(1.04, -3.4),
    new THREE.Vector2(0.86, -4.4),
    new THREE.Vector2(0.0, -4.55),
  ];
  const fuseGeo = new THREE.LatheGeometry(fusePts, 28);
  fuseGeo.rotateX(-Math.PI / 2); // point tip along -Z
  fuseGeo.scale(1.18, 0.54, 1.0); // sleek stealth pancake cross-section
  const fuselage = new THREE.Mesh(fuseGeo, hullMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  bodyGroup.add(fuselage);

  // Subtle nose radome tip cap
  const noseTip = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.85, 16), darkTrimMat);
  noseTip.rotation.x = -Math.PI / 2;
  noseTip.position.set(0, -0.02, -5.25);
  bodyGroup.add(noseTip);

  // 2. Sculpted Bubble Canopy + Cockpit Interior Frame + Pilot Helmet
  const canopyGeo = new THREE.SphereGeometry(0.62, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  canopyGeo.scale(0.88, 0.92, 2.55);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.34, -1.65);
  canopy.renderOrder = 2;
  bodyGroup.add(canopy);

  const canopyFrame = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.045, 8, 22), darkTrimMat);
  canopyFrame.scale.set(0.88, 0.9, 1.0);
  canopyFrame.rotation.x = Math.PI * 0.42;
  canopyFrame.position.set(0, 0.45, -1.1);
  bodyGroup.add(canopyFrame);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 12),
    new THREE.MeshStandardMaterial({ color: isEnemy ? 0xe11d48 : 0xf8fafc, roughness: 0.25, metalness: 0.4 })
  );
  helmet.position.set(0, 0.52, -1.72);
  bodyGroup.add(helmet);

  // 3. Swept Beveled Delta Main Wings (high-poly extrude!)
  const makeDeltaWing = (side: -1 | 1) => {
    const s = new THREE.Shape();
    s.moveTo(0, -1.55);
    s.lineTo(side * 5.45, 1.55);
    s.lineTo(side * 5.45, 2.55);
    s.lineTo(side * 1.15, 2.95);
    s.lineTo(0, 2.65);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    g.rotateX(Math.PI / 2);
    const wing = new THREE.Mesh(g, hullMat);
    wing.position.set(side * 0.72, 0.04, 0.4);
    wing.castShadow = true;
    wing.receiveShadow = true;
    return wing;
  };
  bodyGroup.add(makeDeltaWing(-1), makeDeltaWing(1));

  // Swept Forward Canards
  const makeCanard = (side: -1 | 1) => {
    const s = new THREE.Shape();
    s.moveTo(0, -0.5);
    s.lineTo(side * 1.95, 0.55);
    s.lineTo(side * 1.65, 1.05);
    s.lineTo(0, 0.65);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 2 });
    g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, wingMat);
    m.position.set(side * 0.62, 0.06, -1.95);
    m.rotation.z = side * 0.08;
    m.castShadow = true;
    return m;
  };
  bodyGroup.add(makeCanard(-1), makeCanard(1));

  // 4. Twin Canted Stealth Vertical Stabilizers
  const makeTail = (side: -1 | 1) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(1.75, 0);
    s.lineTo(2.45, 1.85);
    s.lineTo(1.65, 1.95);
    s.lineTo(0.25, 0.55);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    g.rotateY(-Math.PI / 2);
    const tail = new THREE.Mesh(g, wingMat);
    tail.position.set(side * 1.02, 0.24, 2.05);
    tail.rotation.z = -side * 0.44;
    tail.castShadow = true;
    return tail;
  };
  bodyGroup.add(makeTail(-1), makeTail(1));

  // 5. Twin Side Air Intakes (DSI supersonic cowls)
  for (const side of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.58, 2.6), wingMat);
    intake.position.set(side * 1.06, -0.14, -0.55);
    intake.rotation.y = -side * 0.06;
    intake.castShadow = true;
    bodyGroup.add(intake);
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 0.2), darkTrimMat);
    duct.position.set(side * 1.09, -0.14, -1.82);
    bodyGroup.add(duct);
  }

  // 6. Twin Titanium Thrust-Vectoring Nozzles + Volumetric Mach-Diamond Afterburners!
  const plasmaIn = isEnemy ? 0xffe4e6 : skin.plasmaInner;
  const plasmaOut = isEnemy ? 0xef4444 : skin.plasmaOuter;
  const leftPlumeMat = createAfterburnerMaterial(plasmaIn, plasmaOut);
  const rightPlumeMat = createAfterburnerMaterial(plasmaIn, plasmaOut);

  const nozzleGeo = new THREE.CylinderGeometry(0.42, 0.54, 1.15, 22, 1, true);
  nozzleGeo.rotateX(Math.PI / 2);
  const plumeGeo = new THREE.ConeGeometry(0.42, 4.8, 18, 8, true);
  plumeGeo.rotateX(Math.PI / 2);
  plumeGeo.translate(0, 0, 2.4);

  const makeEngine = (side: -1 | 1, pMat: THREE.ShaderMaterial) => {
    const noz = new THREE.Mesh(nozzleGeo, nozzleMat);
    noz.position.set(side * 0.56, 0.0, 4.15);
    noz.castShadow = true;
    bodyGroup.add(noz);

    const turbine = new THREE.Mesh(new THREE.CircleGeometry(0.38, 16), new THREE.MeshBasicMaterial({ color: plasmaOut }));
    turbine.position.set(side * 0.56, 0.0, 4.1);
    bodyGroup.add(turbine);

    const plume = new THREE.Mesh(plumeGeo, pMat);
    plume.position.set(side * 0.56, 0.0, 4.65);
    bodyGroup.add(plume);
    return plume;
  };
  const leftPlume = makeEngine(-1, leftPlumeMat);
  const rightPlume = makeEngine(1, rightPlumeMat);

  // Wingtip navigation strobes + mounted Sidewinder missiles
  const missileBodyGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.85, 10);
  missileBodyGeo.rotateX(Math.PI / 2);
  const tipGeo = new THREE.ConeGeometry(0.08, 0.3, 10);
  tipGeo.rotateX(-Math.PI / 2);
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.9), darkTrimMat);
    pylon.position.set(side * 4.0, -0.22, 1.25);
    const mBody = new THREE.Mesh(missileBodyGeo, missileMat);
    mBody.position.set(side * 4.0, -0.36, 1.15);
    const mTip = new THREE.Mesh(tipGeo, darkTrimMat);
    mTip.position.set(side * 4.0, -0.36, 0.08);
    bodyGroup.add(pylon, mBody, mTip);

    // Wingtip nav lights (red port / green starboard)
    const nav = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 8, 8),
      new THREE.MeshBasicMaterial({ color: side === -1 ? 0xef4444 : 0x22c55e })
    );
    nav.position.set(side * 6.18, 0.08, 2.38);
    bodyGroup.add(nav);
  }

  // 7. Procedural DECALS (Squadron Roundels, Tail Numbers, Rescue Arrows, Scorch Marks!)
  if (!isEnemy && !isRemotePlayer) {
    const roundelMat = new THREE.MeshBasicMaterial({
      map: textures.roundelDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const rLeft = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), roundelMat);
    rLeft.rotation.x = -Math.PI / 2;
    rLeft.position.set(-3.45, 0.26, 1.75);
    const rRight = rLeft.clone();
    rRight.position.x = 3.45;
    bodyGroup.add(rLeft, rRight);

    const numMat = new THREE.MeshBasicMaterial({
      map: textures.numberDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const nL = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), numMat);
    nL.rotation.y = -Math.PI / 2 + 0.08;
    nL.rotation.x = -0.35;
    nL.position.set(-1.38, 1.1, 3.05);
    const nR = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), numMat);
    nR.rotation.y = Math.PI / 2 - 0.08;
    nR.rotation.x = -0.35;
    nR.position.set(1.38, 1.1, 3.05);
    bodyGroup.add(nL, nR);

    const warnMat = new THREE.MeshBasicMaterial({
      map: textures.warningDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const wL = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.42), warnMat);
    wL.rotation.y = -Math.PI / 2;
    wL.position.set(-0.98, 0.08, -2.1);
    const wR = wL.clone();
    wR.rotation.y = Math.PI / 2;
    wR.position.x = 0.98;
    bodyGroup.add(wL, wR);

    // Exhaust scorch decal along rear spine
    const scorchMat = new THREE.MeshBasicMaterial({
      map: textures.scorchDecal,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), scorchMat);
    sc.rotation.x = -Math.PI / 2;
    sc.position.set(0, 0.42, 3.15);
    bodyGroup.add(sc);
  }

  // Anchor points for contrails, gun muzzles, and cockpit camera
  const leftWingTip = new THREE.Object3D();
  leftWingTip.position.set(-6.18, 0.05, 2.55);
  const rightWingTip = new THREE.Object3D();
  rightWingTip.position.set(6.18, 0.05, 2.55);
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, 0.85, -1.65);
  const muzzleLeft = new THREE.Object3D();
  muzzleLeft.position.set(-1.12, -0.1, -2.1);
  const muzzleRight = new THREE.Object3D();
  muzzleRight.position.set(1.12, -0.1, -2.1);
  bodyGroup.add(leftWingTip, rightWingTip, cockpitAnchor, muzzleLeft, muzzleRight);

  const leftNozzleGlow = new THREE.PointLight(plasmaOut, isEnemy ? 2.5 : 4.5, 24, 1.4);
  leftNozzleGlow.position.set(0, 0.1, 5.2);
  bodyGroup.add(leftNozzleGlow);

  return {
    group,
    bodyGroup,
    leftPlume,
    rightPlume,
    leftPlumeMat,
    rightPlumeMat,
    canopyMat,
    hullMat,
    wingMat,
    leftWingTip,
    rightWingTip,
    cockpitAnchor,
    muzzleLeft,
    muzzleRight,
    leftNozzleGlow,
  };
}

export function updateRemoteJetSkin(rig: FighterJetRig, skin: JetSkinConfig): void {
  rig.hullMat.color.set(skin.hullHex);
  rig.wingMat.color.set(skin.wingHex);
  rig.canopyMat.color.setHex(skin.canopyTint);
  rig.leftPlumeMat.uniforms.uInnerColor.value.setHex(skin.plasmaInner);
  rig.leftPlumeMat.uniforms.uOuterColor.value.setHex(skin.plasmaOuter);
  rig.rightPlumeMat.uniforms.uInnerColor.value.setHex(skin.plasmaInner);
  rig.rightPlumeMat.uniforms.uOuterColor.value.setHex(skin.plasmaOuter);
  rig.leftNozzleGlow.color.setHex(skin.plasmaOuter);
}

export function buildFlakTower(textures: JetPbrTextures): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x3f4652,
    normalMap: textures.hullNormal,
    roughness: 0.72,
    metalness: 0.42,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0x9a3412,
    emissiveIntensity: 0.8,
    roughness: 0.35,
    metalness: 0.5,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 8.2, 22, 8), baseMat);
  base.position.y = 11;
  base.castShadow = true;
  base.receiveShadow = true;
  const turret = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.2, 7.6), baseMat);
  turret.position.y = 23.2;
  turret.castShadow = true;
  const barrel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 9.5, 8), accentMat);
  barrel1.rotation.x = Math.PI * 0.25;
  barrel1.position.set(-1.3, 26.2, 2.2);
  const barrel2 = barrel1.clone();
  barrel2.position.x = 1.3;
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 })
  );
  beacon.position.y = 29.2;
  g.add(base, turret, barrel1, barrel2, beacon);
  return g;
}

export function buildSkyRing(): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.TorusGeometry(22, 0.85, 12, 42),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.8,
    })
  );
  const inner = new THREE.Mesh(
    new THREE.TorusGeometry(19.6, 0.35, 8, 36),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.82,
    })
  );
  g.add(outer, inner);
  return g;
}
