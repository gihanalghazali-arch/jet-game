import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { JetSoundEngine } from './audio';
import {
  buildFighterJet,
  buildFlakTower,
  buildSkyRing,
  updateRemoteJetSkin,
  type FighterJetRig,
} from './models';
import { JetMultiplayerClient } from './multiplayer';
import {
  sanitizeCallsign,
  sanitizeRoomCode,
  type ConnectionStatus,
  type GameMode,
  type KillFeedItem,
  type PilotNetState,
  type ServerToClientMessage,
} from './netProtocol';
import { GpuParticleSystem } from './particles';
import {
  createAtmosphereMaterial,
  createVolumetricCloudDeckMaterial,
  MotionBlurColorGradeShader,
} from './shaders';
import { buildRidgedTerrain, sampleTerrainHeight, type TerrainRig } from './terrain';
import { createJetTextures, type JetPbrTextures } from './textures';
import {
  JET_MAPS,
  JET_SKINS,
  type FpsTarget,
  type JetCameraMode,
  type JetHudSnapshot,
  type JetMapConfig,
  type JetMapId,
  type JetPhase,
  type JetSkinConfig,
  type JetSkinId,
  type LeaderboardEntry,
  type ProjectedTarget,
  type RadarBlip,
} from './types';

// Pre-allocated scratch math helpers (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _e1 = new THREE.Euler(0, 0, 0, 'YXZ');
const _proj = new THREE.Vector3();

const STORAGE_BEST = 'strike_horizon_best_score_v1';
const STORAGE_SKIN = 'strike_horizon_skin_v1';
const STORAGE_FPS = 'strike_horizon_fps_v1';
const STORAGE_MODE = 'strike_horizon_mode_v1';
const STORAGE_CALLSIGN = 'strike_horizon_callsign_v1';
const STORAGE_ROOM = 'strike_horizon_room_v1';

interface EnemyJetEntity {
  id: number;
  rig: FighterJetRig;
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  hp: number;
  maxHp: number;
  fireCooldown: number;
  missileCooldown: number;
  orbitPhase: number;
  orbitRadius: number;
  orbitAlt: number;
  aiMode: 'patrol' | 'attack' | 'evade';
  modeTimer: number;
}

interface FlakTowerEntity {
  id: number;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  hp: number;
  maxHp: number;
  fireCooldown: number;
}

interface SkyRingEntity {
  id: number;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  passed: boolean;
  cooldown: number;
}

interface RemotePilotEntity {
  id: string;
  callsign: string;
  skinId: JetSkinId;
  rig: FighterJetRig;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  targetYaw: number;
  targetPitch: number;
  targetRoll: number;
  speed: number;
  boosting: boolean;
  hull: number;
  maxHull: number;
  kills: number;
  deaths: number;
  alive: boolean;
  respawnIn: number;
  contrailAccum: number;
}

interface ProjectileEntity {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  fromPlayer: boolean;
  visualOnly?: boolean;
  ownerId?: string;
  isMissile: boolean;
  targetId: number | string | null;
  targetKind: 'jet' | 'tower' | 'remote' | null;
  smokeAccum: number;
}

interface FlareEntity {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  smokeAccum: number;
}

export class JetGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: JetHudSnapshot) => void;
  private isSoftwareGl: boolean;
  private isMobileDevice: boolean;
  private fpsTarget: FpsTarget = 120;
  private dynamicScale = 1.0;
  private emaFrameMs = 16.6;
  private scaleCheckAccum = 0;
  private lastRenderTime = 0;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private textures: JetPbrTextures;
  private sound = new JetSoundEngine();

  // Lighting & Atmosphere
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyDome: THREE.Mesh | null = null;
  private skyMat: THREE.ShaderMaterial | null = null;
  private cloudDeckLow: THREE.Mesh | null = null;
  private cloudDeckHigh: THREE.Mesh | null = null;
  private cloudMatLow: THREE.ShaderMaterial | null = null;
  private cloudMatHigh: THREE.ShaderMaterial | null = null;
  private cloudSpritesGroup = new THREE.Group();
  private worldGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private terrainRig: TerrainRig | null = null;
  private particles: GpuParticleSystem;

  // Supersonic 3D speed lines rushing past canopy
  private speedLines: THREE.LineSegments;
  private speedLinePos: Float32Array;
  private readonly SPEED_LINE_COUNT = 64;

  // Entities
  private playerRig: FighterJetRig;
  private enemies: EnemyJetEntity[] = [];
  private towers: FlakTowerEntity[] = [];
  private rings: SkyRingEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private flares: FlareEntity[] = [];
  private nextEntityId = 1;

  // Shared projectile geometries & materials (zero per-shot allocations)
  private playerBulletGeo = new THREE.CylinderGeometry(0.18, 0.18, 12, 6);
  private playerBulletMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private enemyBulletMat = new THREE.MeshBasicMaterial({ color: 0xff4d4f });
  private missileGeo = new THREE.CylinderGeometry(0.32, 0.38, 4.2, 8);
  private missileMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private enemyMissileMat = new THREE.MeshBasicMaterial({ color: 0xff6b2b });

  // Game state
  private phase: JetPhase = 'title';
  private mode: GameMode = 'offline';
  private connectionStatus: ConnectionStatus = 'offline';
  private connectionError: string | null = null;
  private isBrowserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private callsign = `ACE-${Math.floor(100 + Math.random() * 899)}`;
  private roomCode = 'PUBLIC';
  private localPlayerId: string | null = null;
  private deaths = 0;
  private respawnTimer = 0;
  private remotePilots = new Map<string, RemotePilotEntity>();
  private killFeed: KillFeedItem[] = [];
  private netClient: JetMultiplayerClient;
  private netMoveAccum = 0;

  private mapId: JetMapId = 'azure_peaks';
  private activeMap: JetMapConfig = JET_MAPS[0];
  private skinId: JetSkinId = 'valkyrie';
  private cameraMode: JetCameraMode = 'chase';
  private score = 0;
  private bestScore = 0;
  private wave = 1;
  private kills = 0;
  private ringsPassed = 0;
  private hull = 5;
  private readonly maxHull = 5;

  // Player flight physics
  private jetPos = new THREE.Vector3(0, 120, 120);
  private jetYaw = 0;
  private jetPitch = 0;
  private jetRoll = 0;
  private jetSpeed = 120;
  private throttle = 0.6;
  private boostEnergy = 1.0;
  private boosting = false;
  private camShake = 0;
  private currentFov = 68;
  private contrailAccum = 0;
  private gunCooldown = 0;
  private gunSide = 1;
  private missiles = 6;
  private readonly maxMissiles = 6;
  private missileReload = 0;
  private readonly MISSILE_RELOAD_TIME = 4.2;
  private flaresLeft = 4;
  private readonly maxFlares = 4;
  private flareCooldown = 0;

  // Lock-on targeting
  private lockTargetId: number | string | null = null;
  private lockTargetKind: 'jet' | 'tower' | 'remote' | null = null;
  private lockProgress = 0;
  private lastLockBeep = 0;
  private incomingMissile = false;
  private terrainWarning = false;

  // Flash / Toast
  private flashColor = new THREE.Color(0xffffff);
  private flashAmount = 0;
  private toast: { id: number; text: string; color: string } | null = null;
  private toastSeq = 0;
  private toastTimer = 0;

  // Inputs
  private keys = new Set<string>();
  private steerInputX = 0; // -1..1 from mouse/touch
  private steerInputY = 0; // -1..1 from mouse/touch
  private virtualFire = false;
  private pointerLocked = false;
  private draggingTouch = false;
  private touchOriginX = 0;
  private touchOriginY = 0;
  private steerPointerId: number | null = null;
  private contextLost = false;

  // Loop
  private frameId = 0;
  private disposed = false;
  private lastFrameTime = 0;
  private animTime = 0;
  private hudEmitAccum = 0;
  private waveClearDelay = 0;

  constructor(container: HTMLElement, onHudUpdate: (snap: JetHudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Detect device tier
    this.isMobileDevice = (() => {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
      const hasTouch = (navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 900;
      return mobileUa || coarse || hasTouch;
    })();
    this.fpsTarget = this.isMobileDevice ? 60 : 120;

    try {
      this.bestScore = Number(localStorage.getItem(STORAGE_BEST) || '0') || 0;
      const savedSkin = localStorage.getItem(STORAGE_SKIN) as JetSkinId | null;
      if (savedSkin && JET_SKINS.some((s) => s.id === savedSkin)) this.skinId = savedSkin;
      const savedFps = Number(localStorage.getItem(STORAGE_FPS));
      if (savedFps === 30 || savedFps === 60 || savedFps === 120) this.fpsTarget = savedFps;
      const savedMode = localStorage.getItem(STORAGE_MODE);
      if (savedMode === 'online' || savedMode === 'offline') this.mode = savedMode;
      const savedCallsign = sanitizeCallsign(localStorage.getItem(STORAGE_CALLSIGN));
      if (savedCallsign) this.callsign = savedCallsign;
      const savedRoom = localStorage.getItem(STORAGE_ROOM);
      if (savedRoom) this.roomCode = sanitizeRoomCode(savedRoom);
    } catch {
      // ignore storage errors
    }

    this.netClient = new JetMultiplayerClient({
      onStatus: (status, err) => {
        this.connectionStatus = status;
        this.connectionError = err ?? null;
        this.emitHud();
      },
      onMessage: (msg) => this.handleNetMessage(msg),
    });

    // Strict GPU software renderer detection
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.playerBulletGeo.rotateX(Math.PI / 2);
    this.missileGeo.rotateX(Math.PI / 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobileDevice,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = this.isMobileDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xaec8df, 0.00072);

    this.camera = new THREE.PerspectiveCamera(68, w / h, 0.5, 4200);
    this.camera.rotation.order = 'YXZ';

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);

    // 3-point atmospheric sunlight rig
    this.hemiLight = new THREE.HemisphereLight(0xaad4ff, 0x45515e, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 2.5);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = this.isMobileDevice ? 1024 : 2048;
    this.sunLight.shadow.mapSize.height = this.isMobileDevice ? 1024 : 2048;
    const sd = 85;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.textures = createJetTextures(this.renderer, this.getSkin());

    // GPU Particle System (explosions, smoke, flares, contrails!)
    const maxPts = this.isMobileDevice ? 900 : 1800;
    this.particles = new GpuParticleSystem(maxPts, this.textures.particleSoft);
    this.scene.add(this.particles.points);

    // 3D Supersonic Speed Streaks
    this.speedLinePos = new Float32Array(this.SPEED_LINE_COUNT * 6);
    const slGeo = new THREE.BufferGeometry();
    slGeo.setAttribute('position', new THREE.BufferAttribute(this.speedLinePos, 3));
    const slMat = new THREE.LineBasicMaterial({
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.speedLines = new THREE.LineSegments(slGeo, slMat);
    this.speedLines.frustumCulled = false;
    this.initSpeedLines();
    this.scene.add(this.speedLines);

    this.scene.add(this.worldGroup);
    this.scene.add(this.cloudSpritesGroup);
    this.scene.add(this.fxGroup);

    // Build player high-poly sculpted fighter jet
    this.playerRig = buildFighterJet(this.textures, this.getSkin(), false);
    this.scene.add(this.playerRig.group);

    // Setup Post-Processing Pipeline (Bloom + Motion Blur + Color Grading!) on Hardware GPUs
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, w / 2), Math.max(1, h / 2)),
        0.34,
        0.48,
        0.92
      );
      this.composer.addPass(this.bloomPass);
      this.gradePass = new ShaderPass(MotionBlurColorGradeShader);
      this.composer.addPass(this.gradePass);
    }

    this.applyPerformanceProfile(true);
    this.loadMap(this.mapId, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    const now = performance.now();
    this.lastFrameTime = now;
    this.lastRenderTime = now;
    this.emitHud();
    this.scheduleNextFrame();
  }

  private getSkin(): JetSkinConfig {
    return JET_SKINS.find((s) => s.id === this.skinId) ?? JET_SKINS[0];
  }

  private initSpeedLines(): void {
    for (let i = 0; i < this.SPEED_LINE_COUNT; i++) {
      this.resetSpeedLine(i);
    }
  }

  private resetSpeedLine(i: number): void {
    const angle = Math.random() * Math.PI * 2;
    const rad = 12 + Math.random() * 48;
    const dist = 40 + Math.random() * 140;
    const idx = i * 6;
    const x = this.jetPos.x + Math.cos(angle) * rad;
    const y = this.jetPos.y + Math.sin(angle) * rad * 0.65;
    const z = this.jetPos.z - dist;
    this.speedLinePos[idx] = x;
    this.speedLinePos[idx + 1] = y;
    this.speedLinePos[idx + 2] = z;
    this.speedLinePos[idx + 3] = x;
    this.speedLinePos[idx + 4] = y;
    this.speedLinePos[idx + 5] = z + 18;
  }

  private buildHdriFromSky(map: JetMapConfig, sunVec: THREE.Vector3): void {
    // Synthesize true HDRI environment map from our Atmospheric Scattering dome!
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 16, 12),
      createAtmosphereMaterial(sunVec, map.skyHorizon, map.skyZenith, map.sunColor)
    );
    envScene.add(envDome);
    const groundBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshBasicMaterial({ color: map.lowColor, side: THREE.DoubleSide })
    );
    groundBounce.rotation.x = Math.PI / 2;
    groundBounce.position.y = -4;
    envScene.add(groundBounce);

    const nextRt = this.pmremGenerator.fromScene(envScene, 0.02);
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    this.envRenderTarget = nextRt;
    this.scene.environment = nextRt.texture;

    envDome.geometry.dispose();
    (envDome.material as THREE.Material).dispose();
    groundBounce.geometry.dispose();
    (groundBounce.material as THREE.Material).dispose();
  }

  private clearEntities(): void {
    const removeAndDispose = (obj: THREE.Object3D) => {
      this.fxGroup.remove(obj);
      this.worldGroup.remove(obj);
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          const m = c as THREE.Mesh;
          if (
            m.geometry !== this.playerBulletGeo &&
            m.geometry !== this.missileGeo
          ) {
            m.geometry.dispose();
          }
          const mat = m.material;
          if (
            mat !== this.playerBulletMat &&
            mat !== this.enemyBulletMat &&
            mat !== this.missileMat &&
            mat !== this.enemyMissileMat
          ) {
            if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
            else mat.dispose();
          }
        }
      });
    };
    this.enemies.forEach((e) => removeAndDispose(e.rig.group));
    this.remotePilots.forEach((rp) => removeAndDispose(rp.rig.group));
    this.towers.forEach((t) => removeAndDispose(t.mesh));
    this.rings.forEach((r) => removeAndDispose(r.mesh));
    this.projectiles.forEach((p) => this.fxGroup.remove(p.mesh));
    this.enemies = [];
    this.remotePilots.clear();
    this.towers = [];
    this.rings = [];
    this.projectiles = [];
    this.flares = [];
  }

  private loadMap(id: JetMapId, keepTitle: boolean): void {
    this.mapId = id;
    this.activeMap = JET_MAPS.find((m) => m.id === id) ?? JET_MAPS[0];
    const map = this.activeMap;

    // Clear previous terrain & sky
    this.clearEntities();
    if (this.terrainRig) {
      this.worldGroup.remove(this.terrainRig.group);
      this.terrainRig.dispose();
      this.terrainRig = null;
    }
    if (this.skyDome) {
      this.scene.remove(this.skyDome);
      this.skyDome.geometry.dispose();
      this.skyMat?.dispose();
    }
    if (this.cloudDeckLow) {
      this.scene.remove(this.cloudDeckLow);
      this.cloudDeckLow.geometry.dispose();
      this.cloudMatLow?.dispose();
    }
    if (this.cloudDeckHigh) {
      this.scene.remove(this.cloudDeckHigh);
      this.cloudDeckHigh.geometry.dispose();
      this.cloudMatHigh?.dispose();
    }
    while (this.cloudSpritesGroup.children.length > 0) {
      const ch = this.cloudSpritesGroup.children[0] as THREE.Sprite;
      this.cloudSpritesGroup.remove(ch);
      ch.material.dispose();
    }

    const sunVec = new THREE.Vector3(...map.sunDir).normalize();

    // 1. Atmospheric Scattering Sky Dome
    this.skyMat = createAtmosphereMaterial(sunVec, map.skyHorizon, map.skyZenith, map.sunColor);
    this.skyMat.uniforms.uRayleighScale.value = map.skyRayleigh;
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(2900, 32, 20), this.skyMat);
    this.scene.add(this.skyDome);

    // 2. Synthesize HDRI Environment Map from Sky Scattering
    this.buildHdriFromSky(map, sunVec);

    // 3. Horizon Fog & Color Grading Biome Tint
    this.scene.fog = new THREE.FogExp2(map.fogHex, map.fogDensity);
    this.sunLight.color.setHex(map.sunColor);
    this.hemiLight.color.setHex(map.cloudTint);
    this.hemiLight.groundColor.setHex(map.lowColor);
    if (this.gradePass) {
      this.gradePass.uniforms.uGradeTint.value.set(...map.gradeTint);
    }

    // 4. High-Poly Ridged Multifractal Displaced Terrain
    const terrainSegs = this.isMobileDevice ? 110 : 156;
    this.terrainRig = buildRidgedTerrain(
      map,
      this.textures.rockAlbedo,
      this.textures.rockBump,
      this.textures.waterNormal,
      terrainSegs
    );
    this.worldGroup.add(this.terrainRig.group);

    // 5. Dual Volumetric FBM Cloud Decks
    this.cloudMatLow = createVolumetricCloudDeckMaterial(sunVec, map.cloudTint, map.skyHorizon);
    this.cloudMatLow.uniforms.uOpacity.value = 0.56;
    this.cloudDeckLow = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), this.cloudMatLow);
    this.cloudDeckLow.rotation.x = -Math.PI / 2;
    this.cloudDeckLow.position.y = 265;
    this.scene.add(this.cloudDeckLow);

    this.cloudMatHigh = createVolumetricCloudDeckMaterial(sunVec, map.cloudTint, map.skyZenith);
    this.cloudMatHigh.uniforms.uOpacity.value = 0.42;
    this.cloudDeckHigh = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200), this.cloudMatHigh);
    this.cloudDeckHigh.rotation.x = -Math.PI / 2;
    this.cloudDeckHigh.position.y = 410;
    this.scene.add(this.cloudDeckHigh);

    // 6. Volumetric Cumulus Cloud Clusters to scream right through!
    const clusterCount = this.isMobileDevice ? 18 : 28;
    for (let i = 0; i < clusterCount; i++) {
      const ang = (i / clusterCount) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 160 + Math.random() * 760;
      const cy = 115 + Math.random() * 145;
      const puffs = 3;
      for (let p = 0; p < puffs; p++) {
        const spMat = new THREE.SpriteMaterial({
          map: this.textures.cloudPuff,
          color: map.cloudTint,
          transparent: true,
          opacity: 0.42 + Math.random() * 0.2,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(spMat);
        sp.position.set(
          Math.cos(ang) * dist + (Math.random() - 0.5) * 85,
          cy + (Math.random() - 0.5) * 28,
          Math.sin(ang) * dist + (Math.random() - 0.5) * 85
        );
        const s = 95 + Math.random() * 85;
        sp.scale.set(s * 1.45, s * 0.85, 1);
        this.cloudSpritesGroup.add(sp);
      }
    }

    // Spawn Mach Boost Sky Rings along the canyon corridor
    for (let i = 0; i < 4; i++) {
      const z = -220 - i * 165;
      const x = Math.sin(z * 0.0032) * 145 + (i % 2 === 0 ? 40 : -40);
      const y = Math.max(sampleTerrainHeight(x, z, map) + 52, 85 + (i % 2) * 25);
      const mesh = buildSkyRing();
      mesh.position.set(x, y, z);
      this.worldGroup.add(mesh);
      this.rings.push({ id: this.nextEntityId++, mesh, pos: new THREE.Vector3(x, y, z), passed: false, cooldown: 0 });
    }

    if (this.mode === 'offline' || keepTitle) {
      this.spawnWave(1);
    }
    this.resetPlayerFlight();

    if (keepTitle) {
      this.phase = 'title';
      this.sound.setEngineState(false, 0, false);
    }
    this.emitHud();
  }

  private resetPlayerFlight(): void {
    this.jetPos.set(0, 118, 220);
    this.jetYaw = 0;
    this.jetPitch = 0;
    this.jetRoll = 0;
    this.jetSpeed = 128;
    this.throttle = 0.65;
    this.boostEnergy = 1.0;
    this.boosting = false;
    this.missiles = this.maxMissiles;
    this.missileReload = 0;
    this.flaresLeft = this.maxFlares;
    this.flareCooldown = 0;
    this.lockTargetId = null;
    this.lockTargetKind = null;
    this.lockProgress = 0;
    this.incomingMissile = false;
    this.terrainWarning = false;
    this.steerInputX = 0;
    this.steerInputY = 0;
    this.playerRig.group.position.copy(this.jetPos);
    this.playerRig.group.rotation.set(0, 0, 0, 'YXZ');
  }

  private spawnWave(waveNum: number): void {
    this.wave = waveNum;
    const enemyCount = 3 + waveNum * 2;
    const towerCount = Math.min(5, 2 + Math.floor(waveNum * 0.7));

    for (let i = 0; i < enemyCount; i++) {
      const ang = (i / enemyCount) * Math.PI * 2;
      const dist = 360 + (i % 3) * 140;
      const ex = Math.cos(ang) * dist;
      const ez = Math.sin(ang) * dist - 120;
      const ey = Math.max(sampleTerrainHeight(ex, ez, this.activeMap) + 85, 130 + Math.random() * 90);
      const rig = buildFighterJet(this.textures, this.getSkin(), true);
      rig.group.position.set(ex, ey, ez);
      this.worldGroup.add(rig.group);
      this.enemies.push({
        id: this.nextEntityId++,
        rig,
        pos: new THREE.Vector3(ex, ey, ez),
        yaw: ang + Math.PI,
        pitch: 0,
        roll: 0,
        speed: 78 + waveNum * 6 + Math.random() * 14,
        hp: 2 + Math.floor(waveNum / 2),
        maxHp: 2 + Math.floor(waveNum / 2),
        fireCooldown: 1.5 + Math.random() * 2.0,
        missileCooldown: 6.0 + Math.random() * 6.0,
        orbitPhase: ang,
        orbitRadius: 230 + Math.random() * 260,
        orbitAlt: ey,
        aiMode: 'patrol',
        modeTimer: 2 + Math.random() * 3,
      });
    }

    // Place flak towers flush on ridged peaks
    if (this.towers.length === 0) {
      for (let i = 0; i < towerCount; i++) {
        const ang = (i / towerCount) * Math.PI * 2 + 0.5;
        const r = 240 + (i % 2) * 180;
        const tx = Math.cos(ang) * r;
        const tz = Math.sin(ang) * r - 120;
        const ty = Math.max(this.activeMap.waterLevel + 4, sampleTerrainHeight(tx, tz, this.activeMap));
        const mesh = buildFlakTower(this.textures);
        mesh.position.set(tx, ty - 2, tz);
        this.worldGroup.add(mesh);
        this.towers.push({
          id: this.nextEntityId++,
          mesh,
          pos: new THREE.Vector3(tx, ty + 20, tz),
          hp: 3,
          maxHp: 3,
          fireCooldown: 2.5 + Math.random() * 2.5,
        });
      }
    }
  }

  // ---- Public API called from React UI ----

  public setSkin(id: JetSkinId): void {
    this.sound.unlock();
    this.skinId = id;
    this.sound.playUiClick();
    try {
      localStorage.setItem(STORAGE_SKIN, id);
    } catch {
      // ignore
    }
    const skin = this.getSkin();
    this.textures.updateSkinTextures(skin);
    this.playerRig.wingMat.color.set(skin.wingHex);
    this.playerRig.canopyMat.color.setHex(skin.canopyTint);
    this.playerRig.leftPlumeMat.uniforms.uInnerColor.value.setHex(skin.plasmaInner);
    this.playerRig.leftPlumeMat.uniforms.uOuterColor.value.setHex(skin.plasmaOuter);
    this.playerRig.rightPlumeMat.uniforms.uInnerColor.value.setHex(skin.plasmaInner);
    this.playerRig.rightPlumeMat.uniforms.uOuterColor.value.setHex(skin.plasmaOuter);
    this.playerRig.leftNozzleGlow.color.setHex(skin.plasmaOuter);
    if (this.mode === 'online' && this.connectionStatus === 'connected') {
      this.netClient.send({ type: 'setSkin', skinId: id });
    }
    this.emitHud();
  }

  public setMode(mode: GameMode): void {
    this.sound.unlock();
    this.sound.playUiClick();
    this.mode = mode;
    if (mode === 'offline') {
      this.netClient.disconnect();
      this.connectionError = null;
    }
    try {
      localStorage.setItem(STORAGE_MODE, mode);
    } catch {
      // ignore
    }
    this.emitHud();
  }

  public setCallsign(raw: string): void {
    this.callsign = sanitizeCallsign(raw);
    try {
      localStorage.setItem(STORAGE_CALLSIGN, this.callsign);
    } catch {
      // ignore
    }
    this.emitHud();
  }

  public setRoomCode(raw: string): void {
    this.roomCode = raw.toUpperCase().replace(/[^A-Z0-9\-]+/g, '').slice(0, 14);
    try {
      localStorage.setItem(STORAGE_ROOM, this.roomCode || 'PUBLIC');
    } catch {
      // ignore
    }
    this.emitHud();
  }

  public switchToOfflineAndPlay(): void {
    this.mode = 'offline';
    this.netClient.disconnect();
    this.connectionError = null;
    try {
      localStorage.setItem(STORAGE_MODE, 'offline');
    } catch {
      // ignore
    }
    this.startGame(this.mapId);
  }

  public selectMap(id: JetMapId): void {
    this.sound.unlock();
    this.sound.playUiClick();
    this.loadMap(id, this.phase === 'title');
  }

  public setFpsTarget(target: FpsTarget): void {
    this.sound.unlock();
    this.fpsTarget = target;
    this.sound.playUiClick();
    try {
      localStorage.setItem(STORAGE_FPS, String(target));
    } catch {
      // ignore
    }
    this.applyPerformanceProfile(true);
    this.emitHud();
  }

  private getBasePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const dpr = window.devicePixelRatio || 1;
    if (this.fpsTarget === 30) return 1;
    if (this.fpsTarget === 60) return this.isMobileDevice ? Math.min(dpr, 1.35) : Math.min(dpr, 1.75);
    return this.isMobileDevice ? Math.min(dpr, 1.15) : Math.min(dpr, 1.6);
  }

  private applyPerformanceProfile(resetScale: boolean): void {
    if (resetScale) {
      this.dynamicScale = 1.0;
      this.emaFrameMs = 1000 / this.fpsTarget;
      this.scaleCheckAccum = 0;
    }
    const pr = Math.max(0.7, this.getBasePixelRatio() * this.dynamicScale);
    this.renderer.setPixelRatio(pr);
    const wantShadows = !this.isSoftwareGl && this.fpsTarget !== 30;
    this.renderer.shadowMap.enabled = wantShadows;
    this.sunLight.castShadow = wantShadows;
    if (wantShadows) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.composer) {
      this.composer.setPixelRatio(pr);
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = !this.isSoftwareGl && this.fpsTarget !== 30;
    }
  }

  public startGame(mapId?: JetMapId): void {
    this.sound.unlock();
    this.score = 0;
    this.kills = 0;
    this.deaths = 0;
    this.respawnTimer = 0;
    this.ringsPassed = 0;
    this.hull = this.maxHull;
    this.waveClearDelay = 0;
    this.killFeed = [];
    this.toast = null;
    const chosenMap = mapId ?? this.mapId;
    this.loadMap(chosenMap, false);
    this.phase = 'playing';
    this.playerRig.bodyGroup.visible = this.cameraMode === 'chase';
    this.sound.setEngineState(true, this.throttle, false);

    if (this.mode === 'online') {
      if (!this.isBrowserOnline) {
        this.connectionStatus = 'error';
        this.connectionError = 'No internet connection. Switch to Offline Solo to fly immediately.';
        this.pushToast('Offline — Switch to Solo', '#f59e0b');
      } else {
        this.netClient.connect({
          callsign: this.callsign || `ACE-${Math.floor(100 + Math.random() * 899)}`,
          mapId: chosenMap,
          roomCode: this.roomCode || 'PUBLIC',
          skinId: this.skinId,
        });
        this.pushToast(`Connecting · Room ${sanitizeRoomCode(this.roomCode)}`, '#38bdf8');
      }
    } else {
      this.netClient.disconnect();
      this.localPlayerId = null;
      this.pushToast('Offline Solo · Wave 1', '#38bdf8');
    }
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.keys.clear();
      this.virtualFire = false;
      this.sound.setEngineState(false, 0, false);
      try {
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      } catch {
        // ignore
      }
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.sound.unlock();
      this.phase = 'playing';
      this.lastFrameTime = performance.now();
      this.sound.setEngineState(true, this.throttle, this.boosting);
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.keys.clear();
    this.virtualFire = false;
    this.respawnTimer = 0;
    this.localPlayerId = null;
    this.netClient.disconnect();
    this.sound.setEngineState(false, 0, false);
    try {
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    } catch {
      // ignore
    }
    this.loadMap(this.mapId, true);
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'chase' ? 'cockpit' : 'chase';
    this.playerRig.bodyGroup.visible = this.cameraMode === 'chase';
    this.sound.playUiClick();
    this.emitHud();
  }

  public toggleMute(): void {
    this.sound.unlock();
    this.sound.toggleMute();
    this.sound.setEngineState(this.phase === 'playing', this.throttle, this.boosting);
    this.emitHud();
  }

  public setVirtualFire(firing: boolean): void {
    this.sound.unlock();
    this.virtualFire = firing;
  }

  public setVirtualBoost(active: boolean): void {
    this.sound.unlock();
    if (active) this.keys.add('ShiftLeft');
    else this.keys.delete('ShiftLeft');
  }

  public fireMissile(): void {
    this.sound.unlock();
    if (this.phase !== 'playing' || this.missiles <= 0 || this.respawnTimer > 0) return;
    this.missiles--;
    this.sound.playMissileLaunch();
    this.camShake = Math.max(this.camShake, 0.45);
    this.flashColor.setHex(0xffedd5);
    this.flashAmount = Math.max(this.flashAmount, 0.14);

    _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(this.jetPos).addScaledVector(_fwd, 6).add(new THREE.Vector3(0, -1.2, 0));
    mesh.quaternion.copy(this.playerRig.group.quaternion);
    this.fxGroup.add(mesh);

    const lockedTargetId = this.lockProgress >= 0.99 ? this.lockTargetId : null;
    const lockedTargetKind = this.lockProgress >= 0.99 ? this.lockTargetKind : null;
    const launchSpeed = this.jetSpeed + 210;

    this.projectiles.push({
      mesh,
      pos: mesh.position.clone(),
      vel: _fwd.clone().multiplyScalar(launchSpeed),
      life: 6.5,
      fromPlayer: true,
      visualOnly: this.mode === 'online',
      isMissile: true,
      targetId: lockedTargetId,
      targetKind: lockedTargetKind,
      smokeAccum: 0,
    });

    if (this.mode === 'online' && this.connectionStatus === 'connected') {
      this.netClient.send({
        type: 'fireMissile',
        x: mesh.position.x,
        y: mesh.position.y,
        z: mesh.position.z,
        dx: _fwd.x,
        dy: _fwd.y,
        dz: _fwd.z,
        speed: launchSpeed,
        targetId: lockedTargetKind === 'remote' && typeof lockedTargetId === 'string' ? lockedTargetId : null,
      });
    }
    this.emitHud();
  }

  public deployFlares(): void {
    this.sound.unlock();
    if (this.phase !== 'playing' || this.flaresLeft <= 0 || this.flareCooldown > 0 || this.respawnTimer > 0) return;
    this.flaresLeft--;
    this.flareCooldown = 3.2;
    this.sound.playFlare();
    this.pushToast('Countermeasure Flares', '#fde047');

    // Break lock on incoming enemy missiles!
    for (const p of this.projectiles) {
      if (!p.fromPlayer && p.isMissile && (p.targetId === -1 || p.targetId === this.localPlayerId)) {
        p.targetId = null;
        p.vel.x += (Math.random() - 0.5) * 90;
        p.vel.y += (Math.random() - 0.5) * 50;
      }
    }

    if (this.mode === 'online' && this.connectionStatus === 'connected') {
      this.netClient.send({ type: 'flare', x: this.jetPos.x, y: this.jetPos.y, z: this.jetPos.z });
    }

    for (let i = 0; i < 6; i++) {
      this.flares.push({
        pos: this.jetPos.clone(),
        vel: new THREE.Vector3((Math.random() - 0.5) * 48, -14 - Math.random() * 20, (Math.random() - 0.5) * 48),
        life: 1.6,
        smokeAccum: 0,
      });
    }
    this.emitHud();
  }

  private pushToast(text: string, color: string): void {
    this.toastSeq++;
    this.toast = { id: this.toastSeq, text, color };
    this.toastTimer = 2.4;
  }

  private updateBest(): void {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem(STORAGE_BEST, String(this.bestScore));
      } catch {
        // ignore
      }
    }
  }

  // ---- Input Binding ----

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    this.sound.unlock();

    if (code === 'KeyM' && !e.repeat) { this.toggleMute(); return; }
    if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'paused') this.togglePause();
      return;
    }
    if (this.phase === 'title' && (code === 'Enter' || code === 'Space') && !e.repeat) {
      this.startGame();
      return;
    }
    if ((this.phase === 'gameover' || this.phase === 'victory') && code === 'Enter' && !e.repeat) {
      this.startGame();
      return;
    }
    if (this.phase !== 'playing') return;

    if (code === 'KeyF' && !e.repeat) this.fireMissile();
    if ((code === 'KeyC' || code === 'KeyE') && !e.repeat) this.deployFlares();
    if (code === 'KeyV' && !e.repeat) this.toggleCameraMode();
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    if (e.button === 2) {
      this.fireMissile();
      return;
    }
    if (e.pointerType === 'touch') {
      this.draggingTouch = true;
      this.steerPointerId = e.pointerId;
      this.touchOriginX = e.clientX;
      this.touchOriginY = e.clientY;
    } else if (e.button === 0) {
      this.virtualFire = true;
      if (!this.pointerLocked && this.renderer.domElement.requestPointerLock) {
        try {
          const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // smooth cursor fallback
        }
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    if (this.pointerLocked) {
      this.steerInputX = THREE.MathUtils.clamp(this.steerInputX + e.movementX * 0.0042, -1, 1);
      this.steerInputY = THREE.MathUtils.clamp(this.steerInputY + e.movementY * 0.0042, -1, 1);
      return;
    }
    if (this.draggingTouch && e.pointerId === this.steerPointerId) {
      this.steerInputX = THREE.MathUtils.clamp((e.clientX - this.touchOriginX) / 85, -1, 1);
      this.steerInputY = THREE.MathUtils.clamp((e.clientY - this.touchOriginY) / 85, -1, 1);
      return;
    }
    // Gentle non-locked mouse steering across screen
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    this.steerInputX = THREE.MathUtils.clamp(nx * 1.15, -1, 1);
    this.steerInputY = THREE.MathUtils.clamp(ny * 1.15, -1, 1);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.steerPointerId) {
      this.draggingTouch = false;
      this.steerPointerId = null;
      this.steerInputX = 0;
      this.steerInputY = 0;
    }
    if (e.button === 0 && e.pointerType !== 'touch') {
      this.virtualFire = false;
    }
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.virtualFire = false;
    this.draggingTouch = false;
    this.steerPointerId = null;
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, w / 2), Math.max(1, h / 2));
    }
    this.applyPerformanceProfile(false);
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.emitHud();
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.emitHud();
  };

  private onBrowserOnline = (): void => {
    this.isBrowserOnline = true;
    this.emitHud();
  };

  private onBrowserOffline = (): void => {
    this.isBrowserOnline = false;
    if (this.mode === 'online' && this.phase === 'playing') {
      this.pushToast('Connection Lost · Switch to Offline', '#f59e0b');
    }
    this.emitHud();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('online', this.onBrowserOnline);
    window.addEventListener('offline', this.onBrowserOffline);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  // ---- Multiplayer Sync Handlers ----

  private upsertRemotePilot(state: PilotNetState): void {
    if (state.id === this.localPlayerId) {
      this.hull = state.hull;
      this.kills = state.kills;
      this.deaths = state.deaths;
      if (!state.alive && this.respawnTimer <= 0) {
        this.respawnTimer = Math.max(0.1, state.respawnIn);
        this.playerRig.bodyGroup.visible = false;
      }
      return;
    }

    let existing = this.remotePilots.get(state.id);
    if (!existing) {
      const skin = JET_SKINS.find((s) => s.id === state.skinId) ?? JET_SKINS[0];
      const rig = buildFighterJet(this.textures, skin, false, true);
      rig.group.position.set(state.x, state.y, state.z);
      rig.group.rotation.set(state.pitch, state.yaw, state.roll, 'YXZ');
      rig.bodyGroup.visible = state.alive;
      this.worldGroup.add(rig.group);
      existing = {
        id: state.id,
        callsign: state.callsign,
        skinId: state.skinId,
        rig,
        pos: new THREE.Vector3(state.x, state.y, state.z),
        targetPos: new THREE.Vector3(state.x, state.y, state.z),
        yaw: state.yaw,
        pitch: state.pitch,
        roll: state.roll,
        targetYaw: state.yaw,
        targetPitch: state.pitch,
        targetRoll: state.roll,
        speed: state.speed,
        boosting: state.boosting,
        hull: state.hull,
        maxHull: state.maxHull,
        kills: state.kills,
        deaths: state.deaths,
        alive: state.alive,
        respawnIn: state.respawnIn,
        contrailAccum: 0,
      };
      this.remotePilots.set(state.id, existing);
      return;
    }

    if (existing.skinId !== state.skinId) {
      existing.skinId = state.skinId;
      const skin = JET_SKINS.find((s) => s.id === state.skinId) ?? JET_SKINS[0];
      updateRemoteJetSkin(existing.rig, skin);
    }
    existing.callsign = state.callsign;
    existing.targetPos.set(state.x, state.y, state.z);
    existing.targetYaw = state.yaw;
    existing.targetPitch = state.pitch;
    existing.targetRoll = state.roll;
    existing.speed = state.speed;
    existing.boosting = state.boosting;
    existing.hull = state.hull;
    existing.maxHull = state.maxHull;
    existing.kills = state.kills;
    existing.deaths = state.deaths;
    existing.alive = state.alive;
    existing.respawnIn = state.respawnIn;
    existing.rig.bodyGroup.visible = state.alive;
  }

  private removeRemotePilot(id: string): void {
    const rp = this.remotePilots.get(id);
    if (!rp) return;
    this.worldGroup.remove(rp.rig.group);
    rp.rig.group.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const m = c as THREE.Mesh;
        m.geometry.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat.dispose();
      }
    });
    this.remotePilots.delete(id);
    if (this.lockTargetId === id) {
      this.lockTargetId = null;
      this.lockTargetKind = null;
      this.lockProgress = 0;
    }
  }

  private handleNetMessage(msg: ServerToClientMessage): void {
    if (this.disposed || this.mode !== 'online') return;

    switch (msg.type) {
      case 'welcome': {
        this.localPlayerId = msg.playerId;
        this.jetPos.set(msg.spawn.x, msg.spawn.y, msg.spawn.z);
        this.jetYaw = msg.spawn.yaw;
        this.jetPitch = 0;
        this.jetRoll = 0;
        this.playerRig.group.position.copy(this.jetPos);
        this.playerRig.group.rotation.set(0, this.jetYaw, 0, 'YXZ');
        this.remotePilots.forEach((_v, id) => this.removeRemotePilot(id));
        for (const p of msg.pilots) {
          this.upsertRemotePilot(p);
        }
        this.pushToast(`Live · Room ${msg.roomCode} (${msg.pilots.length} Pilots)`, '#2dd4bf');
        this.emitHud();
        break;
      }

      case 'snapshot': {
        const activeIds = new Set<string>();
        for (const p of msg.pilots) {
          activeIds.add(p.id);
          this.upsertRemotePilot(p);
        }
        for (const id of Array.from(this.remotePilots.keys())) {
          if (!activeIds.has(id)) this.removeRemotePilot(id);
        }
        break;
      }

      case 'pilotJoined': {
        if (msg.pilot.id !== this.localPlayerId) {
          this.upsertRemotePilot(msg.pilot);
          this.pushToast(`${msg.pilot.callsign} Joined`, '#2dd4bf');
        }
        break;
      }

      case 'pilotLeft': {
        this.removeRemotePilot(msg.playerId);
        this.pushToast(`${msg.callsign} Left`, '#94a3b8');
        break;
      }

      case 'pilotSkin': {
        const rp = this.remotePilots.get(msg.playerId);
        if (rp) {
          rp.skinId = msg.skinId;
          const skin = JET_SKINS.find((s) => s.id === msg.skinId) ?? JET_SKINS[0];
          updateRemoteJetSkin(rp.rig, skin);
        }
        break;
      }

      case 'eventFire': {
        if (msg.shooterId === this.localPlayerId) break;
        const isMissile = msg.weapon === 'missile';
        const mesh = new THREE.Mesh(
          isMissile ? this.missileGeo : this.playerBulletGeo,
          isMissile ? this.enemyMissileMat : this.enemyBulletMat
        );
        mesh.position.set(msg.x, msg.y, msg.z);
        _v1.set(msg.x + msg.dx * 10, msg.y + msg.dy * 10, msg.z + msg.dz * 10);
        mesh.lookAt(_v1);
        this.fxGroup.add(mesh);
        this.projectiles.push({
          mesh,
          pos: new THREE.Vector3(msg.x, msg.y, msg.z),
          vel: new THREE.Vector3(msg.dx * msg.speed, msg.dy * msg.speed, msg.dz * msg.speed),
          life: isMissile ? 6.2 : 1.6,
          fromPlayer: false,
          visualOnly: true,
          ownerId: msg.shooterId,
          isMissile,
          targetId: msg.targetId,
          targetKind: msg.targetId ? 'remote' : null,
          smokeAccum: 0,
        });
        if (isMissile && msg.targetId === this.localPlayerId) {
          this.pushToast('Incoming Missile · Press C Flares', '#ef4444');
        }
        break;
      }

      case 'eventFlare': {
        if (msg.playerId === this.localPlayerId) break;
        for (const p of this.projectiles) {
          if (p.isMissile && p.targetId === msg.playerId) {
            p.targetId = null;
            p.vel.x += (Math.random() - 0.5) * 90;
            p.vel.y += (Math.random() - 0.5) * 50;
          }
        }
        for (let i = 0; i < 5; i++) {
          this.flares.push({
            pos: new THREE.Vector3(msg.x, msg.y, msg.z),
            vel: new THREE.Vector3((Math.random() - 0.5) * 44, -14 - Math.random() * 18, (Math.random() - 0.5) * 44),
            life: 1.5,
            smokeAccum: 0,
          });
        }
        break;
      }

      case 'eventHit': {
        this.particles.burstExplosion(msg.x, msg.y, msg.z, msg.weapon === 'missile' ? 40 : 14, msg.weapon === 'missile' ? 1.0 : 0.42);
        if (msg.victimId === this.localPlayerId) {
          this.hull = msg.hull;
          this.sound.playHit();
          this.camShake = Math.max(this.camShake, msg.weapon === 'missile' ? 1.6 : 0.9);
          this.flashColor.setHex(0xef4444);
          this.flashAmount = Math.max(this.flashAmount, 0.35);
        } else if (msg.attackerId === this.localPlayerId) {
          this.sound.playHit();
        }
        break;
      }

      case 'eventKill': {
        this.killFeed.unshift({
          id: msg.id,
          killer: msg.killerCallsign,
          victim: msg.victimCallsign,
          weapon: msg.weapon,
          ts: performance.now(),
        });
        if (this.killFeed.length > 5) this.killFeed.pop();
        this.sound.playExplosion(1.15);
        this.particles.burstExplosion(msg.x, msg.y, msg.z, 68, 1.5);
        if (msg.victimId === this.localPlayerId) {
          this.deaths++;
          this.respawnTimer = 3.2;
          this.hull = 0;
          this.playerRig.bodyGroup.visible = false;
          this.sound.setEngineState(false, 0, false);
          this.pushToast(`Downed by ${msg.killerCallsign}`, '#f87171');
        } else if (msg.killerId === this.localPlayerId) {
          this.score += 500;
          this.updateBest();
          this.camShake = Math.max(this.camShake, 0.4);
          this.flashColor.setHex(0xfde68a);
          this.flashAmount = Math.max(this.flashAmount, 0.16);
          this.pushToast(`Splash ${msg.victimCallsign} · +500`, '#fbbf24');
        }
        this.emitHud();
        break;
      }

      case 'eventRespawn': {
        if (msg.playerId === this.localPlayerId) {
          this.jetPos.set(msg.x, msg.y, msg.z);
          this.jetYaw = msg.yaw;
          this.jetPitch = 0;
          this.jetRoll = 0;
          this.hull = msg.hull;
          this.missiles = this.maxMissiles;
          this.flaresLeft = this.maxFlares;
          this.boostEnergy = 1.0;
          this.respawnTimer = 0;
          this.playerRig.bodyGroup.visible = this.cameraMode === 'chase';
          this.sound.setEngineState(this.phase === 'playing', this.throttle, false);
          this.sound.playRingBoost();
          this.pushToast('Respawned · Weapons Free', '#2dd4bf');
          this.emitHud();
        } else {
          const rp = this.remotePilots.get(msg.playerId);
          if (rp) {
            rp.pos.set(msg.x, msg.y, msg.z);
            rp.targetPos.set(msg.x, msg.y, msg.z);
            rp.yaw = msg.yaw;
            rp.targetYaw = msg.yaw;
            rp.hull = msg.hull;
            rp.alive = true;
            rp.rig.bodyGroup.visible = true;
          }
        }
        break;
      }
    }
  }

  // ---- Combat & Simulation ----

  private fireCannonRound(): void {
    if (this.respawnTimer > 0) return;
    this.gunSide *= -1;
    this.sound.playCannon();
    const muzzle = this.gunSide < 0 ? this.playerRig.muzzleLeft : this.playerRig.muzzleRight;
    muzzle.getWorldPosition(_v1);
    _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    const mesh = new THREE.Mesh(this.playerBulletGeo, this.playerBulletMat);
    mesh.position.copy(_v1);
    mesh.quaternion.copy(this.playerRig.group.quaternion);
    this.fxGroup.add(mesh);

    const shotSpeed = this.jetSpeed + 460;
    this.projectiles.push({
      mesh,
      pos: _v1.clone(),
      vel: _fwd.clone().multiplyScalar(shotSpeed),
      life: 1.65,
      fromPlayer: true,
      visualOnly: this.mode === 'online',
      isMissile: false,
      targetId: null,
      targetKind: null,
      smokeAccum: 0,
    });

    if (this.mode === 'online' && this.connectionStatus === 'connected') {
      this.netClient.send({
        type: 'fireCannon',
        x: _v1.x,
        y: _v1.y,
        z: _v1.z,
        dx: _fwd.x,
        dy: _fwd.y,
        dz: _fwd.z,
        speed: shotSpeed,
      });
    }

    // Tiny muzzle flash GPU particle
    this.particles.emit(
      _v1.x, _v1.y, _v1.z,
      _fwd.x * 20, _fwd.y * 20, _fwd.z * 20,
      0.09, 3.2, 0.5,
      1.0, 0.95, 0.65,
      1.0, 0.55, 0.1
    );
  }

  private damagePlayer(dmg: number, msg?: string): void {
    if (this.phase !== 'playing') return;
    this.hull = Math.max(0, this.hull - dmg);
    this.sound.playHit();
    this.camShake = Math.max(this.camShake, 1.35);
    this.flashColor.setHex(0xef4444);
    this.flashAmount = Math.max(this.flashAmount, 0.36);
    if (msg) this.pushToast(msg, '#f87171');
    if (this.hull <= 0) {
      this.phase = 'gameover';
      this.sound.setEngineState(false, 0, false);
      this.sound.playExplosion(1.4);
      this.particles.burstExplosion(this.jetPos.x, this.jetPos.y, this.jetPos.z, 72, 1.5);
      this.updateBest();
      try {
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    this.emitHud();
  }

  private stepSimulation(dt: number): void {
    this.animTime += dt;
    this.particles.update(this.animTime, this.container.clientHeight);

    // Animate volumetric clouds & shimmering ocean normal flow
    if (this.cloudMatLow) this.cloudMatLow.uniforms.uTime.value = this.animTime;
    if (this.cloudMatHigh) this.cloudMatHigh.uniforms.uTime.value = this.animTime * 0.72;
    this.textures.waterNormal.offset.x += dt * 0.015;
    this.textures.waterNormal.offset.y += dt * 0.01;

    // Smoothly decay flash & toast
    if (this.flashAmount > 0.001) this.flashAmount = Math.max(0, this.flashAmount - dt * 1.9);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast = null;
    }

    // Animate sky rings
    for (const r of this.rings) {
      r.mesh.rotation.z += dt * 0.75;
      if (r.cooldown > 0) r.cooldown -= dt;
    }

    // Prune stale kill feed items
    if (this.killFeed.length > 0) {
      const nowPerf = performance.now();
      while (this.killFeed.length > 0 && nowPerf - this.killFeed[this.killFeed.length - 1].ts > 9000) {
        this.killFeed.pop();
      }
    }

    if (this.phase === 'title') {
      // Epic live orbiting showcase flying over ridged peaks & volumetric clouds!
      const t = this.animTime * 0.22;
      const rx = Math.sin(t) * 185;
      const rz = Math.cos(t) * 185 - 80;
      const ry = Math.max(sampleTerrainHeight(rx, rz, this.activeMap) + 85, 132 + Math.sin(t * 1.7) * 18);
      this.jetPos.set(rx, ry, rz);
      this.jetYaw = t + Math.PI / 2;
      this.jetRoll = 0.42;
      this.jetPitch = Math.cos(t * 1.7) * 0.1;
      this.playerRig.bodyGroup.visible = true;
      this.playerRig.group.position.copy(this.jetPos);
      this.playerRig.group.rotation.set(this.jetPitch, this.jetYaw, this.jetRoll, 'YXZ');
      this.updateJetPlumes(this.playerRig, 0.78);

      // Orbit hero camera cleanly behind and slightly to the flank of the sculpted jet
      _v1.set(16, 6.2, 24).applyEuler(_e1.set(this.jetPitch * 0.3, this.jetYaw, 0, 'YXZ'));
      this.camera.position.copy(this.jetPos).add(_v1);
      this.camera.lookAt(this.jetPos);
      this.updateSunShadowAnchor();
      if (this.gradePass) {
        this.gradePass.uniforms.uBlurStrength.value = 0.0;
        this.gradePass.uniforms.uChromaAmount.value = 0.0;
      }
      return;
    }

    // Keep live online remote aircraft smoothly animated even while paused
    if (this.mode === 'online') {
      this.updateRemotePilots(dt);
    }

    if (this.phase !== 'playing') {
      this.updateJetPlumes(this.playerRig, 0.2);
      if (this.gradePass) {
        this.gradePass.uniforms.uFlashColor.value.copy(this.flashColor);
        this.gradePass.uniforms.uFlashAmount.value = this.flashAmount;
      }
      return;
    }

    // Online downed respawn orbit camera
    if (this.mode === 'online' && this.respawnTimer > 0) {
      this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      const t = this.animTime * 0.85;
      this.camera.position.set(
        this.jetPos.x + Math.cos(t) * 65,
        this.jetPos.y + 34,
        this.jetPos.z + Math.sin(t) * 65
      );
      this.camera.lookAt(this.jetPos);
      this.updateProjectiles(dt);
      this.updateFlares(dt);
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
      return;
    }

    // ---- Active Dogfighting Controls & Aerodynamics ----
    let pitchCmd = -this.steerInputY;
    let rollCmd = -this.steerInputX;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rollCmd = Math.min(1, rollCmd + 1.1);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rollCmd = Math.max(-1, rollCmd - 1.1);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitchCmd = Math.max(-1, pitchCmd - 0.85);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitchCmd = Math.min(1, pitchCmd + 0.85);

    if (this.pointerLocked) {
      this.steerInputX = THREE.MathUtils.damp(this.steerInputX, 0, 5.2, dt);
      this.steerInputY = THREE.MathUtils.damp(this.steerInputY, 0, 5.2, dt);
    }

    // Afterburner Boost
    const wantBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (wantBoost && this.boostEnergy > 0.08) {
      this.boosting = true;
      this.boostEnergy = Math.max(0, this.boostEnergy - dt * 0.34);
    } else {
      this.boosting = false;
      this.boostEnergy = Math.min(1.0, this.boostEnergy + dt * 0.16);
    }

    const targetThrottle = this.boosting ? 1.0 : 0.65;
    this.throttle = THREE.MathUtils.damp(this.throttle, targetThrottle, 4.5, dt);
    const targetSpeed = this.boosting ? 255 : 126;
    this.jetSpeed = THREE.MathUtils.damp(this.jetSpeed, targetSpeed, 3.2, dt);
    this.sound.setEngineState(true, this.throttle, this.boosting);

    // Smooth responsive aircraft rotation (frame-rate independent!)
    this.jetRoll = THREE.MathUtils.damp(this.jetRoll, THREE.MathUtils.clamp(rollCmd * 1.12, -1.18, 1.18), 5.6, dt);
    this.jetYaw += Math.sin(this.jetRoll) * 1.52 * dt;
    this.jetPitch = THREE.MathUtils.damp(
      this.jetPitch,
      THREE.MathUtils.clamp(this.jetPitch + pitchCmd * 1.38 * dt, -0.92, 0.92),
      8.0,
      dt
    );
    // Gentle horizon pitch auto-trim when no vertical command
    if (Math.abs(pitchCmd) < 0.05) {
      this.jetPitch = THREE.MathUtils.damp(this.jetPitch, 0, 0.65, dt);
    }

    this.playerRig.group.rotation.set(this.jetPitch, this.jetYaw, this.jetRoll, 'YXZ');
    _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    this.jetPos.addScaledVector(_fwd, this.jetSpeed * dt);

    // Soft atmospheric combat perimeter turn-back (natural canyon mountain rim!)
    const horizDist = Math.hypot(this.jetPos.x, this.jetPos.z + 80);
    if (horizDist > 920) {
      const backYaw = Math.atan2(this.jetPos.x, this.jetPos.z + 80);
      let dYaw = backYaw - this.jetYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.jetYaw += dYaw * Math.min(1, dt * 2.1);
    }

    // Real Ridged Terrain Height Collision & Pull-Up Warning!
    const groundY = Math.max(this.activeMap.waterLevel, sampleTerrainHeight(this.jetPos.x, this.jetPos.z, this.activeMap));
    this.terrainWarning = this.jetPos.y < groundY + 42;
    if (this.jetPos.y < groundY + 9) {
      this.jetPos.y = groundY + 12;
      this.jetPitch = Math.max(this.jetPitch, 0.35);
      if (this.mode === 'offline') {
        this.damagePlayer(1, 'Terrain Scrape!');
      } else {
        this.camShake = Math.max(this.camShake, 0.85);
        this.pushToast('Pull Up — Terrain Warning', '#f59e0b');
      }
    }
    this.jetPos.y = Math.min(395, this.jetPos.y);

    this.playerRig.group.position.copy(this.jetPos);
    this.updateJetPlumes(this.playerRig, this.boosting ? 1.45 : 0.68);

    // Wingtip contrails + afterburner spark GPU particles
    this.contrailAccum += dt;
    if (this.contrailAccum >= 0.025) {
      this.contrailAccum = 0;
      const trailIntensity = Math.abs(this.jetRoll) > 0.35 || this.boosting ? 1 : 0.5;
      if (trailIntensity > 0.6) {
        this.playerRig.leftWingTip.getWorldPosition(_v1);
        this.playerRig.rightWingTip.getWorldPosition(_v2);
        this.particles.emit(_v1.x, _v1.y, _v1.z, 0, 0, 0, 0.9, 1.3, 4.2, 0.9, 0.95, 1.0, 0.7, 0.85, 1.0);
        this.particles.emit(_v2.x, _v2.y, _v2.z, 0, 0, 0, 0.9, 1.3, 4.2, 0.9, 0.95, 1.0, 0.7, 0.85, 1.0);
      }
      if (this.boosting) {
        _v3.copy(this.jetPos).addScaledVector(_fwd, -5.6);
        this.particles.emit(
          _v3.x + (Math.random() - 0.5) * 0.8,
          _v3.y + (Math.random() - 0.5) * 0.6,
          _v3.z + (Math.random() - 0.5) * 0.8,
          -_fwd.x * 55, -_fwd.y * 55, -_fwd.z * 55,
          0.35, 3.8, 1.0,
          1.0, 0.92, 0.65,
          0.25, 0.65, 1.0
        );
      }
    }

    // Weapons Cooldowns & Rotary Cannon
    if (this.gunCooldown > 0) this.gunCooldown -= dt;
    if (this.flareCooldown > 0) this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    if (this.missiles < this.maxMissiles) {
      this.missileReload += dt;
      if (this.missileReload >= this.MISSILE_RELOAD_TIME) {
        this.missileReload = 0;
        this.missiles++;
      }
    }
    if ((this.keys.has('Space') || this.virtualFire) && this.gunCooldown <= 0) {
      this.gunCooldown = 0.085;
      this.fireCannonRound();
    }

    // Sky Ring Mach Boost Pass
    for (let ri = 0; ri < this.rings.length; ri++) {
      const r = this.rings[ri];
      if (r.cooldown <= 0 && this.jetPos.distanceTo(r.pos) < 28) {
        r.cooldown = 14;
        this.ringsPassed++;
        this.score += 350;
        this.boostEnergy = 1.0;
        this.hull = Math.min(this.maxHull, this.hull + 1);
        if (this.mode === 'online' && this.connectionStatus === 'connected') {
          this.netClient.send({ type: 'ringHeal', ringIndex: ri });
        }
        this.sound.playRingBoost();
        this.flashColor.setHex(0x38bdf8);
        this.flashAmount = Math.max(this.flashAmount, 0.22);
        this.pushToast('Mach Gate · Boost Refilled +350', '#38bdf8');
        this.updateBest();
      }
    }

    // Broadcast flight telemetry to server at 20 Hz when online
    if (this.mode === 'online' && this.connectionStatus === 'connected') {
      this.netMoveAccum += dt;
      if (this.netMoveAccum >= 0.05) {
        this.netMoveAccum = 0;
        this.netClient.send({
          type: 'move',
          x: this.jetPos.x,
          y: this.jetPos.y,
          z: this.jetPos.z,
          yaw: this.jetYaw,
          pitch: this.jetPitch,
          roll: this.jetRoll,
          speed: this.jetSpeed,
          boosting: this.boosting,
        });
      }
    }

    this.updateLockOn(dt);
    if (this.mode === 'offline') {
      this.updateEnemies(dt);
      this.updateTowers(dt);
    }
    this.updateProjectiles(dt);
    this.updateFlares(dt);
    this.updateSpeedLines(dt);
    this.updateCamera(dt);
    this.updateSunShadowAnchor();

    // Post-Processing Motion Blur + Color Grading uniforms
    if (this.gradePass) {
      const speedNorm = THREE.MathUtils.clamp((this.jetSpeed - 120) / 135, 0, 1);
      this.gradePass.uniforms.uBlurStrength.value = THREE.MathUtils.damp(
        this.gradePass.uniforms.uBlurStrength.value,
        speedNorm * 0.075,
        6,
        dt
      );
      this.gradePass.uniforms.uChromaAmount.value = THREE.MathUtils.damp(
        this.gradePass.uniforms.uChromaAmount.value,
        speedNorm * 0.011,
        6,
        dt
      );
      this.gradePass.uniforms.uFlashColor.value.copy(this.flashColor);
      this.gradePass.uniforms.uFlashAmount.value = this.flashAmount;
    }

    // Check Wave Clear (Offline Solo)
    if (this.mode === 'offline' && this.enemies.length === 0) {
      this.waveClearDelay += dt;
      if (this.waveClearDelay >= 1.8) {
        this.waveClearDelay = 0;
        this.score += 500 * this.wave;
        this.hull = Math.min(this.maxHull, this.hull + 1);
        this.missiles = this.maxMissiles;
        this.flaresLeft = this.maxFlares;
        this.sound.playWaveClear();
        this.pushToast(`Wave ${this.wave + 1} Incoming · Hull Repaired`, '#2dd4bf');
        this.spawnWave(this.wave + 1);
        this.updateBest();
      }
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateRemotePilots(dt: number): void {
    const smooth = 1 - Math.exp(-11.5 * dt);
    const lerpAngle = (cur: number, target: number, t: number) => {
      let d = target - cur;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return cur + d * t;
    };

    for (const rp of this.remotePilots.values()) {
      if (!rp.alive) continue;
      // Slight dead-reckoning drift + smooth interpolation between 20 Hz ticks
      rp.pos.lerp(rp.targetPos, smooth);
      rp.yaw = lerpAngle(rp.yaw, rp.targetYaw, smooth);
      rp.pitch = lerpAngle(rp.pitch, rp.targetPitch, smooth);
      rp.roll = lerpAngle(rp.roll, rp.targetRoll, smooth);
      rp.rig.group.position.copy(rp.pos);
      rp.rig.group.rotation.set(rp.pitch, rp.yaw, rp.roll, 'YXZ');
      this.updateJetPlumes(rp.rig, rp.boosting ? 1.45 : 0.72);

      rp.contrailAccum += dt;
      if (rp.contrailAccum >= 0.05 && (rp.boosting || Math.abs(rp.roll) > 0.4)) {
        rp.contrailAccum = 0;
        rp.rig.leftWingTip.getWorldPosition(_v1);
        rp.rig.rightWingTip.getWorldPosition(_v2);
        this.particles.emit(_v1.x, _v1.y, _v1.z, 0, 0, 0, 0.75, 1.2, 3.8, 0.9, 0.95, 1.0, 0.6, 0.8, 1.0);
        this.particles.emit(_v2.x, _v2.y, _v2.z, 0, 0, 0, 0.75, 1.2, 3.8, 0.9, 0.95, 1.0, 0.6, 0.8, 1.0);
      }
    }
  }

  private updateJetPlumes(rig: FighterJetRig, intensity: number): void {
    rig.leftPlumeMat.uniforms.uTime.value = this.animTime;
    rig.leftPlumeMat.uniforms.uIntensity.value = intensity;
    rig.rightPlumeMat.uniforms.uTime.value = this.animTime + 0.5;
    rig.rightPlumeMat.uniforms.uIntensity.value = intensity;
    const lenScale = 0.65 + intensity * 0.72 + Math.sin(this.animTime * 48) * 0.05;
    rig.leftPlume.scale.set(1, 1, lenScale);
    rig.rightPlume.scale.set(1, 1, lenScale);
    rig.leftNozzleGlow.intensity = 2.4 + intensity * 3.8;
  }

  private updateLockOn(dt: number): void {
    _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    let bestId: number | string | null = null;
    let bestKind: 'jet' | 'tower' | 'remote' | null = null;
    let bestDot = 0.9; // tight forward cone

    if (this.mode === 'online') {
      for (const rp of this.remotePilots.values()) {
        if (!rp.alive) continue;
        const dist = _v1.copy(rp.pos).sub(this.jetPos).length();
        if (dist > 1050) continue;
        const dot = _v1.normalize().dot(_fwd);
        if (dot > bestDot) {
          bestDot = dot;
          bestId = rp.id;
          bestKind = 'remote';
        }
      }
    } else {
      for (const e of this.enemies) {
        const dist = _v1.copy(e.pos).sub(this.jetPos).length();
        if (dist > 950) continue;
        const dot = _v1.normalize().dot(_fwd);
        if (dot > bestDot) {
          bestDot = dot;
          bestId = e.id;
          bestKind = 'jet';
        }
      }
      for (const t of this.towers) {
        const dist = _v1.copy(t.pos).sub(this.jetPos).length();
        if (dist > 850) continue;
        const dot = _v1.normalize().dot(_fwd);
        if (dot > bestDot) {
          bestDot = dot;
          bestId = t.id;
          bestKind = 'tower';
        }
      }
    }

    if (bestId !== null && bestId === this.lockTargetId) {
      const prev = this.lockProgress;
      this.lockProgress = Math.min(1.0, this.lockProgress + dt * 0.95);
      if (prev < 1.0 && this.lockProgress >= 1.0) {
        this.sound.playLockBeep(true);
      } else if (this.lockProgress < 1.0 && this.animTime - this.lastLockBeep > 0.34) {
        this.lastLockBeep = this.animTime;
        this.sound.playLockBeep(false);
      }
    } else {
      this.lockTargetId = bestId;
      this.lockTargetKind = bestKind;
      this.lockProgress = 0;
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      e.modeTimer -= dt;
      const dist = e.pos.distanceTo(this.jetPos);
      if (e.modeTimer <= 0) {
        e.modeTimer = 3 + Math.random() * 4;
        e.aiMode = dist < 240 ? 'evade' : Math.random() < 0.65 ? 'attack' : 'patrol';
      }

      if (e.aiMode === 'attack') {
        _v1.copy(this.jetPos);
      } else if (e.aiMode === 'evade') {
        _v1.set(
          this.jetPos.x + Math.sin(this.animTime + e.orbitPhase) * 320,
          Math.max(120, this.jetPos.y + 50),
          this.jetPos.z + Math.cos(this.animTime + e.orbitPhase) * 320
        );
      } else {
        e.orbitPhase += dt * 0.25;
        _v1.set(
          Math.cos(e.orbitPhase) * e.orbitRadius,
          e.orbitAlt + Math.sin(e.orbitPhase * 2) * 32,
          Math.sin(e.orbitPhase) * e.orbitRadius - 100
        );
      }

      _v2.copy(_v1).sub(e.pos);
      const desiredYaw = Math.atan2(-_v2.x, -_v2.z);
      let dYaw = desiredYaw - e.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      e.yaw += THREE.MathUtils.clamp(dYaw, -1.6 * dt, 1.6 * dt);
      e.roll = THREE.MathUtils.damp(e.roll, THREE.MathUtils.clamp(-dYaw * 1.4, -0.95, 0.95), 4.0, dt);

      const desiredPitch = THREE.MathUtils.clamp(Math.atan2(_v2.y, Math.hypot(_v2.x, _v2.z)), -0.55, 0.55);
      e.pitch = THREE.MathUtils.damp(e.pitch, desiredPitch, 2.5, dt);

      e.rig.group.rotation.set(e.pitch, e.yaw, e.roll, 'YXZ');
      _fwd.set(0, 0, -1).applyQuaternion(e.rig.group.quaternion);
      e.pos.addScaledVector(_fwd, e.speed * dt);

      const gy = Math.max(this.activeMap.waterLevel, sampleTerrainHeight(e.pos.x, e.pos.z, this.activeMap));
      if (e.pos.y < gy + 36) e.pos.y = gy + 36;
      e.rig.group.position.copy(e.pos);
      this.updateJetPlumes(e.rig, 0.72);

      // Enemy cannon & occasional missile
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && dist < 520 && Math.abs(dYaw) < 0.35) {
        e.fireCooldown = 1.6 + Math.random() * 1.4;
        const m = new THREE.Mesh(this.playerBulletGeo, this.enemyBulletMat);
        m.position.copy(e.pos).addScaledVector(_fwd, 6);
        m.quaternion.copy(e.rig.group.quaternion);
        this.fxGroup.add(m);
        this.projectiles.push({
          mesh: m,
          pos: m.position.clone(),
          vel: _fwd.clone().multiplyScalar(320),
          life: 2.2,
          fromPlayer: false,
          isMissile: false,
          targetId: null,
          targetKind: null,
          smokeAccum: 0,
        });
      }

      e.missileCooldown -= dt;
      if (e.missileCooldown <= 0 && dist < 640 && dist > 160 && Math.abs(dYaw) < 0.45) {
        e.missileCooldown = 12 + Math.random() * 8;
        const m = new THREE.Mesh(this.missileGeo, this.enemyMissileMat);
        m.position.copy(e.pos).addScaledVector(_fwd, 6);
        m.quaternion.copy(e.rig.group.quaternion);
        this.fxGroup.add(m);
        this.projectiles.push({
          mesh: m,
          pos: m.position.clone(),
          vel: _fwd.clone().multiplyScalar(210),
          life: 5.5,
          fromPlayer: false,
          isMissile: true,
          targetId: -1, // locks player
          targetKind: null,
          smokeAccum: 0,
        });
        this.pushToast('Missile Warning · Press C Flares', '#ef4444');
      }
    }
  }

  private updateTowers(dt: number): void {
    for (const t of this.towers) {
      t.fireCooldown -= dt;
      const dist = t.pos.distanceTo(this.jetPos);
      if (t.fireCooldown <= 0 && dist < 620) {
        t.fireCooldown = 3.2 + Math.random() * 2.4;
        _v1.copy(this.jetPos).sub(t.pos).normalize();
        const m = new THREE.Mesh(this.playerBulletGeo, this.enemyBulletMat);
        m.position.copy(t.pos).addScaledVector(_v1, 8);
        m.lookAt(this.jetPos);
        this.fxGroup.add(m);
        this.projectiles.push({
          mesh: m,
          pos: m.position.clone(),
          vel: _v1.clone().multiplyScalar(270),
          life: 2.8,
          fromPlayer: false,
          isMissile: false,
          targetId: null,
          targetKind: null,
          smokeAccum: 0,
        });
      }
    }
  }

  private updateProjectiles(dt: number): void {
    this.incomingMissile = false;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      // Homing missile steering
      if (p.isMissile) {
        p.smokeAccum += dt;
        if (p.smokeAccum >= 0.03) {
          p.smokeAccum = 0;
          this.particles.emit(
            p.pos.x, p.pos.y, p.pos.z,
            (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6,
            0.85, 2.2, 7.2,
            1.0, 0.9, 0.72,
            0.55, 0.6, 0.68
          );
        }

        let targetPos: THREE.Vector3 | null = null;
        if (p.fromPlayer && p.targetId !== null) {
          if (p.targetKind === 'remote' && typeof p.targetId === 'string') {
            const rp = this.remotePilots.get(p.targetId);
            targetPos = rp && rp.alive ? rp.pos : null;
          } else if (p.targetKind === 'jet') {
            targetPos = this.enemies.find((e) => e.id === p.targetId)?.pos ?? null;
          } else if (p.targetKind === 'tower') {
            targetPos = this.towers.find((t) => t.id === p.targetId)?.pos ?? null;
          }
        } else if (!p.fromPlayer && p.targetId === -1) {
          targetPos = this.jetPos;
          this.incomingMissile = true;
        } else if (!p.fromPlayer && typeof p.targetId === 'string') {
          if (p.targetId === this.localPlayerId) {
            targetPos = this.jetPos;
            this.incomingMissile = true;
          } else {
            const rp = this.remotePilots.get(p.targetId);
            targetPos = rp && rp.alive ? rp.pos : null;
          }
        }

        if (targetPos) {
          const spd = p.vel.length();
          _v1.copy(targetPos).sub(p.pos).normalize();
          p.vel.normalize().lerp(_v1, Math.min(1, dt * (p.fromPlayer ? 5.2 : 2.9))).normalize().multiplyScalar(spd);
          _v2.copy(p.pos).add(p.vel);
          p.mesh.lookAt(_v2);
        }
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      let remove = p.life <= 0 || p.pos.y < sampleTerrainHeight(p.pos.x, p.pos.z, this.activeMap);

      if (!remove && !p.visualOnly && p.fromPlayer) {
        const hitRad = p.isMissile ? 22 : 14;
        // Check enemy jets
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          if (p.pos.distanceTo(e.pos) < hitRad) {
            remove = true;
            e.hp -= p.isMissile ? 4 : 1;
            this.particles.burstExplosion(p.pos.x, p.pos.y, p.pos.z, p.isMissile ? 52 : 16, p.isMissile ? 1.2 : 0.45);
            if (e.hp <= 0) {
              this.kills++;
              this.score += 400;
              this.updateBest();
              this.sound.playExplosion(1.1);
              this.particles.burstExplosion(e.pos.x, e.pos.y, e.pos.z, 64, 1.45);
              this.camShake = Math.max(this.camShake, 0.42);
              this.flashColor.setHex(0xffe0b2);
              this.flashAmount = Math.max(this.flashAmount, 0.14);
              this.worldGroup.remove(e.rig.group);
              this.enemies.splice(ei, 1);
              this.pushToast('Splash One · +400', '#fbbf24');
            } else {
              this.sound.playHit();
            }
            break;
          }
        }
        // Check flak towers
        if (!remove) {
          for (let ti = this.towers.length - 1; ti >= 0; ti--) {
            const t = this.towers[ti];
            if (p.pos.distanceTo(t.pos) < (p.isMissile ? 26 : 18)) {
              remove = true;
              t.hp -= p.isMissile ? 3 : 1;
              this.particles.burstExplosion(p.pos.x, p.pos.y, p.pos.z, p.isMissile ? 44 : 14, p.isMissile ? 1.0 : 0.4);
              if (t.hp <= 0) {
                this.score += 600;
                this.updateBest();
                this.sound.playExplosion(1.25);
                this.particles.burstExplosion(t.pos.x, t.pos.y, t.pos.z, 60, 1.5);
                this.worldGroup.remove(t.mesh);
                this.towers.splice(ti, 1);
                this.pushToast('Flak Tower Destroyed · +600', '#f97316');
              }
              break;
            }
          }
        }
      } else if (!remove && !p.visualOnly && !p.fromPlayer) {
        if (p.pos.distanceTo(this.jetPos) < (p.isMissile ? 13 : 9)) {
          remove = true;
          this.particles.burstExplosion(p.pos.x, p.pos.y, p.pos.z, 26, 0.7);
          this.damagePlayer(p.isMissile ? 2 : 1, p.isMissile ? 'Missile Impact!' : 'Flak Hit!');
        }
      }

      if (remove) {
        if (p.isMissile) this.sound.playExplosion(0.65);
        this.fxGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateFlares(dt: number): void {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      f.vel.y -= 18 * dt;
      f.pos.addScaledVector(f.vel, dt);
      f.smokeAccum += dt;
      if (f.smokeAccum >= 0.04) {
        f.smokeAccum = 0;
        this.particles.emit(f.pos.x, f.pos.y, f.pos.z, 0, 2, 0, 0.55, 5.2, 1.8, 1.0, 0.98, 0.75, 1.0, 0.65, 0.25);
      }
      if (f.life <= 0) this.flares.splice(i, 1);
    }
  }

  private updateSpeedLines(dt: number): void {
    const mat = this.speedLines.material as THREE.LineBasicMaterial;
    const boostAlpha = THREE.MathUtils.clamp((this.jetSpeed - 135) / 115, 0, 0.45);
    mat.opacity = THREE.MathUtils.damp(mat.opacity, boostAlpha, 6, dt);
    if (mat.opacity < 0.01) return;

    _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
    _right.set(1, 0, 0).applyQuaternion(this.playerRig.group.quaternion);
    _up.set(0, 1, 0).applyQuaternion(this.playerRig.group.quaternion);

    const arr = this.speedLinePos;
    const len = 14 + (this.jetSpeed - 110) * 0.14;
    for (let i = 0; i < this.SPEED_LINE_COUNT; i++) {
      const idx = i * 6;
      arr[idx] -= _fwd.x * this.jetSpeed * dt * 2.2;
      arr[idx + 1] -= _fwd.y * this.jetSpeed * dt * 2.2;
      arr[idx + 2] -= _fwd.z * this.jetSpeed * dt * 2.2;
      arr[idx + 3] = arr[idx] - _fwd.x * len;
      arr[idx + 4] = arr[idx + 1] - _fwd.y * len;
      arr[idx + 5] = arr[idx + 2] - _fwd.z * len;

      const dSq =
        (arr[idx] - this.jetPos.x) ** 2 +
        (arr[idx + 1] - this.jetPos.y) ** 2 +
        (arr[idx + 2] - this.jetPos.z) ** 2;
      if (dSq > 260 * 260 || _v1.set(arr[idx] - this.jetPos.x, arr[idx + 1] - this.jetPos.y, arr[idx + 2] - this.jetPos.z).dot(_fwd) < -24) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 11 + Math.random() * 44;
        const ahead = 80 + Math.random() * 140;
        const px = this.jetPos.x + _fwd.x * ahead + _right.x * Math.cos(ang) * rad + _up.x * Math.sin(ang) * rad * 0.7;
        const py = this.jetPos.y + _fwd.y * ahead + _right.y * Math.cos(ang) * rad + _up.y * Math.sin(ang) * rad * 0.7;
        const pz = this.jetPos.z + _fwd.z * ahead + _right.z * Math.cos(ang) * rad + _up.z * Math.sin(ang) * rad * 0.7;
        arr[idx] = px; arr[idx + 1] = py; arr[idx + 2] = pz;
        arr[idx + 3] = px - _fwd.x * len; arr[idx + 4] = py - _fwd.y * len; arr[idx + 5] = pz - _fwd.z * len;
      }
    }
    (this.speedLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateCamera(dt: number): void {
    let sx = 0;
    let sy = 0;
    if (this.camShake > 0.01) {
      sx = (Math.random() - 0.5) * this.camShake;
      sy = (Math.random() - 0.5) * this.camShake;
      this.camShake = THREE.MathUtils.damp(this.camShake, 0, 7.5, dt);
    } else {
      this.camShake = 0;
    }

    if (this.cameraMode === 'cockpit') {
      this.playerRig.cockpitAnchor.getWorldPosition(_v1);
      this.camera.position.set(_v1.x + sx * 0.2, _v1.y + sy * 0.2, _v1.z);
      this.camera.quaternion.copy(this.playerRig.group.quaternion);
    } else {
      // Dynamic silky chase camera with subtle lag behind high-G banks
      _v1.set(0, 5.8, 22.5).applyQuaternion(_q1.setFromEuler(_e1.set(this.jetPitch * 0.65, this.jetYaw, this.jetRoll * 0.35, 'YXZ')));
      _v2.copy(this.jetPos).add(_v1);
      const t = 1 - Math.exp(-12.5 * dt);
      this.camera.position.lerp(_v2, t);
      _fwd.set(0, 0, -1).applyQuaternion(this.playerRig.group.quaternion);
      _v3.copy(this.jetPos).addScaledVector(_fwd, 60);
      this.camera.position.x += sx * 0.6;
      this.camera.position.y += sy * 0.6;
      this.camera.lookAt(_v3);
    }

    const targetFov = this.boosting ? 84 : 68;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 5.5, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateSunShadowAnchor(): void {
    const sunDir = _v1.set(...this.activeMap.sunDir).normalize();
    this.sunLight.position.copy(this.jetPos).addScaledVector(sunDir, 180);
    this.sunLight.target.position.copy(this.jetPos);
  }

  private emitHud(): void {
    if (this.disposed) return;

    const targets: ProjectedTarget[] = [];
    const radarBlips: RadarBlip[] = [];
    const radarRange = 650;
    const cosY = Math.cos(this.jetYaw);
    const sinY = Math.sin(this.jetYaw);

    const pushTarget = (
      id: number | string,
      kind: 'jet' | 'tower' | 'ring' | 'remote',
      pos: THREE.Vector3,
      hpRatio: number,
      callsign?: string
    ) => {
      const dist = pos.distanceTo(this.jetPos);
      // Radar coords (rotated into jet heading frame: up = -Z forward)
      const dx = pos.x - this.jetPos.x;
      const dz = pos.z - this.jetPos.z;
      const rx = (dx * cosY - dz * sinY) / radarRange;
      const ry = (dx * sinY + dz * cosY) / radarRange;
      if (Math.hypot(rx, ry) <= 1.0) {
        radarBlips.push({ x: rx, y: ry, kind });
      }

      if (kind === 'ring' && dist > 620) return;
      _proj.copy(pos).project(this.camera);
      const inFront = _proj.z < 1.0;
      const sx = THREE.MathUtils.clamp((_proj.x + 1) * 0.5, 0.04, 0.96);
      const sy = THREE.MathUtils.clamp((1 - _proj.y) * 0.5, 0.06, 0.94);
      targets.push({
        id,
        kind,
        sx,
        sy,
        dist: Math.round(dist),
        inFront,
        locked: this.lockTargetId === id && this.lockProgress >= 1.0,
        locking: this.lockTargetId === id && this.lockProgress > 0 && this.lockProgress < 1.0,
        hpRatio,
        callsign,
      });
    };

    if (this.mode === 'online') {
      for (const rp of this.remotePilots.values()) {
        if (rp.alive) pushTarget(rp.id, 'remote', rp.pos, rp.hull / rp.maxHull, rp.callsign);
      }
    } else {
      for (const e of this.enemies) pushTarget(e.id, 'jet', e.pos, e.hp / e.maxHp);
      for (const t of this.towers) pushTarget(t.id, 'tower', t.pos, t.hp / t.maxHp);
    }
    for (const r of this.rings) {
      if (r.cooldown <= 0) pushTarget(r.id, 'ring', r.pos, 1);
    }
    for (const p of this.projectiles) {
      if (!p.fromPlayer && p.isMissile && (p.targetId === -1 || p.targetId === this.localPlayerId)) {
        const dx = p.pos.x - this.jetPos.x;
        const dz = p.pos.z - this.jetPos.z;
        const rx = (dx * cosY - dz * sinY) / radarRange;
        const ry = (dx * sinY + dz * cosY) / radarRange;
        if (Math.hypot(rx, ry) <= 1.0) radarBlips.push({ x: rx, y: ry, kind: 'missile' });
      }
    }

    const leaderboard: LeaderboardEntry[] = [];
    if (this.mode === 'online') {
      leaderboard.push({
        id: this.localPlayerId ?? 'self',
        callsign: this.callsign || 'YOU',
        skinId: this.skinId,
        kills: this.kills,
        deaths: this.deaths,
        alive: this.respawnTimer <= 0,
        isSelf: true,
      });
      for (const rp of this.remotePilots.values()) {
        leaderboard.push({
          id: rp.id,
          callsign: rp.callsign,
          skinId: rp.skinId,
          kills: rp.kills,
          deaths: rp.deaths,
          alive: rp.alive,
          isSelf: false,
        });
      }
      leaderboard.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    }

    const heading = ((-this.jetYaw * 180) / Math.PI) % 360;
    const speedKts = Math.round(this.jetSpeed * 2.85);
    const mach = Number((speedKts / 661).toFixed(2));

    this.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      connectionStatus: this.connectionStatus,
      connectionError: this.connectionError,
      isBrowserOnline: this.isBrowserOnline,
      callsign: this.callsign,
      roomCode: this.roomCode,
      localPlayerId: this.localPlayerId,
      onlinePilotCount: this.mode === 'online' ? 1 + this.remotePilots.size : 0,
      respawnTimer: Number(this.respawnTimer.toFixed(1)),
      deaths: this.deaths,
      leaderboard,
      killFeed: [...this.killFeed],
      mapId: this.mapId,
      mapName: this.activeMap.name,
      skinId: this.skinId,
      cameraMode: this.cameraMode,
      fpsTarget: this.fpsTarget,
      isMobileDevice: this.isMobileDevice,
      score: this.score,
      bestScore: this.bestScore,
      wave: this.wave,
      enemiesRemaining: this.mode === 'online' ? this.remotePilots.size : this.enemies.length,
      kills: this.kills,
      ringsPassed: this.ringsPassed,
      hull: this.hull,
      maxHull: this.maxHull,
      speedKts,
      mach,
      altitudeFt: Math.max(0, Math.round((this.jetPos.y - this.activeMap.waterLevel) * 14)),
      throttle: this.throttle,
      boostRatio: this.boostEnergy,
      boosting: this.boosting,
      missiles: this.missiles,
      maxMissiles: this.maxMissiles,
      missileReloadRatio: this.missiles >= this.maxMissiles ? 1 : this.missileReload / this.MISSILE_RELOAD_TIME,
      flares: this.flaresLeft,
      maxFlares: this.maxFlares,
      flareCooldownRatio: 1 - this.flareCooldown / 3.2,
      pitchDeg: Math.round((this.jetPitch * 180) / Math.PI),
      rollDeg: Math.round((this.jetRoll * 180) / Math.PI),
      headingDeg: Math.round((heading + 360) % 360),
      lockProgress: this.lockProgress,
      hasLock: this.lockProgress >= 1.0,
      incomingMissile: this.incomingMissile,
      terrainWarning: this.terrainWarning,
      pointerLocked: this.pointerLocked,
      muted: this.sound.isMuted(),
      contextLost: this.contextLost,
      toast: this.toast,
      targets,
      radarBlips,
      hitFlash:
        this.flashAmount > 0.01 && !this.gradePass
          ? { color: `#${this.flashColor.getHexString()}`, opacity: this.flashAmount }
          : null,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) this.frameId = window.setTimeout(poll, 5);
      else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) this.afterDraw(this.tick);
    else this.frameId = requestAnimationFrame(this.tick);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();

    if (!this.isSoftwareGl) {
      const targetIntervalMs = 1000 / this.fpsTarget - 1.4;
      const since = now - this.lastRenderTime;
      if (since < targetIntervalMs) {
        this.scheduleNextFrame();
        return;
      }
      this.lastRenderTime = now;

      if (this.phase === 'playing' && !this.contextLost && since < 120) {
        this.emaFrameMs = this.emaFrameMs * 0.9 + since * 0.1;
        this.scaleCheckAccum += since;
        if (this.scaleCheckAccum >= 950) {
          this.scaleCheckAccum = 0;
          const budget = 1000 / this.fpsTarget;
          if (this.emaFrameMs > budget * 1.25 && this.dynamicScale > 0.72) {
            this.dynamicScale = Math.max(0.72, Number((this.dynamicScale - 0.08).toFixed(2)));
            this.applyPerformanceProfile(false);
          } else if (this.emaFrameMs < budget * 0.92 && this.dynamicScale < 1.0) {
            this.dynamicScale = Math.min(1.0, Number((this.dynamicScale + 0.05).toFixed(2)));
            this.applyPerformanceProfile(false);
          }
        }
      }
    }

    const dt = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0.001), 0.05);
    this.lastFrameTime = now;

    if (!this.contextLost) {
      this.stepSimulation(dt);
      if (this.composer && !this.isSoftwareGl) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('online', this.onBrowserOnline);
    window.removeEventListener('offline', this.onBrowserOffline);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.netClient.dispose();
    this.sound.dispose();
    this.clearEntities();
    if (this.terrainRig) this.terrainRig.dispose();
    this.particles.dispose();
    this.textures.dispose();
    this.speedLines.geometry.dispose();
    (this.speedLines.material as THREE.Material).dispose();
    this.playerBulletGeo.dispose();
    this.playerBulletMat.dispose();
    this.enemyBulletMat.dispose();
    this.missileGeo.dispose();
    this.missileMat.dispose();
    this.enemyMissileMat.dispose();
    if (this.envRenderTarget) this.envRenderTarget.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
