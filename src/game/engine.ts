import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import { generateMazeLevel, getMapTheme, gridToWorld, worldToGrid, type MazeLayout } from './levels';
import {
  applySkinColors,
  buildBigMonster,
  buildBoulderModel,
  buildBrazier,
  buildExitPortal,
  buildFirstPersonHands,
  buildGemModel,
  buildHiddenKeyModel,
  buildPendulumObstacle,
  buildPlayerModel,
  buildSentinelObstacle,
  buildSpikeObstacle,
  buildUrnModel,
  type BoulderRig,
  type ExitPortalRig,
  type FpHandsRig,
  type GemRig,
  type KeyRig,
  type MonsterRig,
  type PendulumRig,
  type PlayerRig,
  type SentinelRig,
  type SpikeRig,
} from './models';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  FREE_SKINS,
  GEM_META,
  MAP_THEMES,
  type ActiveEffectInfo,
  type FpsTarget,
  type GamePhase,
  type GemType,
  type HudSnapshot,
  type MapId,
  type MapThemeConfig,
  type SkinId,
} from './types';

// Pre-allocated scratch math helpers (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

const STORAGE_BEST_SCORE = 'sunstone_labyrinth_best_score_v1';
const STORAGE_BEST_STAGE = 'sunstone_labyrinth_best_stage_v1';
const STORAGE_SKIN = 'sunstone_labyrinth_skin_v1';
const STORAGE_FPS = 'sunstone_labyrinth_fps_v1';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
  restitution: number;
  rotSpeed: number;
  angle: number;
}

interface Shockwave {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxScale: number;
}

interface GemEntity {
  rig: GemRig;
  x: number;
  z: number;
  vx: number;
  vz: number;
  collected: boolean;
  bobOffset: number;
  type: GemType;
}

interface KeyEntity {
  rig: KeyRig;
  x: number;
  z: number;
  collected: boolean;
  revealed: boolean;
  bobOffset: number;
}

interface UrnEntity {
  mesh: THREE.Group;
  x: number;
  z: number;
  broken: boolean;
}

interface BoulderEntity {
  rig: BoulderRig;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  x: number;
  z: number;
  speed: number;
  dir: 1 | -1;
  rollAngle: number;
  axis: 'x' | 'z';
}

interface PendulumEntity {
  rig: PendulumRig;
  x: number;
  z: number;
  axis: 'x' | 'z';
  speed: number;
  phase: number;
  angle: number;
  worldBladePos: THREE.Vector3;
}

interface SpikeEntity {
  rig: SpikeRig;
  x: number;
  z: number;
  cycle: number;
  phase: number;
  extended: number;
  telegraphing: boolean;
  telegraphedThisCycle: boolean;
}

interface SentinelEntity {
  rig: SentinelRig;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  x: number;
  z: number;
  speed: number;
  t: number;
  dir: 1 | -1;
  stunTimer: number;
}

interface BrazierEntity {
  flame: THREE.Mesh;
  phase: number;
}

interface MonsterEntity {
  rig: MonsterRig;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  baseSpeed: number;
  chaseSpeed: number;
  chasing: boolean;
  roarCooldown: number;
  stunTimer: number;
  stridePhase: number;
  lastStepSign: number;
  repathTimer: number;
  targetX: number;
  targetZ: number;
  attackCooldown: number;
}

export class MazeGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private sound = new SoundEngine();

  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fxFlashLight: THREE.PointLight;
  private fxFlashIntensity = 0;

  // Sky & weather atmosphere
  private skyMat: THREE.MeshBasicMaterial | null = null;
  private skyTex: THREE.CanvasTexture | null = null;
  private mesaMat: THREE.MeshStandardMaterial | null = null;
  private monoMat: THREE.MeshStandardMaterial | null = null;
  private weatherPoints: THREE.Points | null = null;
  private weatherGeo: THREE.BufferGeometry | null = null;
  private weatherMat: THREE.PointsMaterial | null = null;
  private weatherMode: MapThemeConfig['particleMode'] = 'dust';
  private readonly WEATHER_COUNT = 260;
  private activeWeatherCount = 260;
  private lightningTimer = 7.0;
  private lightningFlash = 0;

  // Performance / frame-rate target (mobile 60 FPS, laptop 120 FPS, battery 30 FPS)
  private isMobileDevice = false;
  private fpsTarget: FpsTarget = 120;
  private dynamicScale = 1.0;
  private emaFrameMs = 16.6;
  private scaleCheckAccum = 0;
  private lastRenderTime = 0;
  private activeShadowMapSize = 1024;

  // Reusable BFS scratch arrays (zero GC spikes during monster pathfinding)
  private bfsVisited = new Uint8Array(0);
  private bfsParent = new Int16Array(0);
  private bfsQueue: number[] = [];

  private levelGroup = new THREE.Group();
  private environmentGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private layout: MazeLayout | null = null;
  private exitRig: ExitPortalRig | null = null;
  private playerRig: PlayerRig;
  private fpHands: FpHandsRig;

  // Dynamic entities
  private gems: GemEntity[] = [];
  private hiddenKeys: KeyEntity[] = [];
  private urns: UrnEntity[] = [];
  private boulders: BoulderEntity[] = [];
  private pendulums: PendulumEntity[] = [];
  private spikes: SpikeEntity[] = [];
  private sentinels: SentinelEntity[] = [];
  private braziers: BrazierEntity[] = [];
  private monsters: MonsterEntity[] = [];

  // Particle pool (InstancedMesh with physics bounce!)
  private readonly MAX_PARTICLES = 320;
  private particles: Particle[] = [];
  private particleMesh: THREE.InstancedMesh;
  private shockwaves: Shockwave[] = [];

  // Game state & customization
  private phase: GamePhase = 'title';
  private stage = 1;
  private selectedMapId: MapId = 'temple';
  private activeMapId: MapId = 'temple';
  private skinId: SkinId = 'sunstone';
  private runSeed = 1;
  private score = 0;
  private bestScore = 0;
  private bestStage = 1;
  private timeElapsed = 0;
  private totalGemsRun = 0;
  private totalKeysRun = 0;
  private urnsBroken = 0;
  private stageBonus = 0;
  private damageTakenStage = 0;

  // Player physics
  private playerX = 0;
  private playerY = 0;
  private playerZ = 0;
  private playerVx = 0;
  private playerVy = 0;
  private playerVz = 0;
  private playerYaw = 0;
  private playerRadius = 0.56;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private airJumpReady = true;
  private dashTimer = 0;
  private dashCooldown = 0;
  private readonly DASH_COOLDOWN_MAX = 1.35;
  private dashDirX = 0;
  private dashDirZ = 1;
  private stepAccum = 0;
  private handSwing = 0;
  private handRecoil = 0;
  private handDashThrust = 0;

  // Combat / stats
  private hp = 3;
  private readonly maxHp = 3;
  private hasShield = false;
  private invulnTimer = 0;
  private hitstopTimer = 0;
  private combo = 0;
  private comboTimer = 0;
  private readonly COMBO_WINDOW = 5.5;
  private gemsCollected = 0;
  private keysCollected = 0;
  private portalUnlocked = false;

  // Active gem effects & screen flash
  private speedBoostTimer = 0;
  private readonly SPEED_BOOST_DURATION = 6.5;
  private timeSlowTimer = 0;
  private readonly TIME_SLOW_DURATION = 6.5;
  private rubyNovaTimer = 0;
  private readonly RUBY_NOVA_DURATION = 2.0;
  private lastEffectToast: { id: number; text: string; color: string } | null = null;
  private toastSeq = 0;
  private toastTimer = 0;
  private screenFlashColor = '#ffffff';
  private screenFlashOpacity = 0;

  // Camera (First-Person)
  private camYaw = 0;
  private camPitch = -0.04;
  private camShake = 0;
  private titleOrbitAngle = 0.6;
  private currentFov = 72;
  private headBobPhase = 0;
  private landDip = 0;
  private isDraggingCamera = false;
  private dragPointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private compassAngleDeg: number | null = null;
  private compassKind: 'gem' | 'key' | 'exit' = 'gem';
  private monsterDistance = 999;

  // Inputs
  private keys = new Set<string>();
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private contextLost = false;

  // Loop
  private frameId = 0;
  private disposed = false;
  private lastFrameTime = 0;
  private animTime = 0;
  private hudEmitAccum = 0;
  private minimapEmitAccum = 0;
  private cachedMinimap: HudSnapshot['minimap'] = null;
  private pmremGenerator: THREE.PMREMGenerator;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Detect mobile/touch device class to default to 60 FPS (mobile) vs 120 FPS (laptop/desktop)
    this.isMobileDevice = (() => {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
      const hasTouch = (navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 900;
      return mobileUa || coarse || hasTouch;
    })();
    this.fpsTarget = this.isMobileDevice ? 60 : 120;

    // Load saved progress, free skin & frame-rate preference from localStorage
    try {
      this.bestScore = Number(localStorage.getItem(STORAGE_BEST_SCORE) || '0') || 0;
      this.bestStage = Number(localStorage.getItem(STORAGE_BEST_STAGE) || '1') || 1;
      const savedSkin = localStorage.getItem(STORAGE_SKIN) as SkinId | null;
      if (savedSkin && FREE_SKINS.some((s) => s.id === savedSkin)) {
        this.skinId = savedSkin;
      }
      const savedFps = Number(localStorage.getItem(STORAGE_FPS));
      if (savedFps === 30 || savedFps === 60 || savedFps === 120) {
        this.fpsTarget = savedFps;
      }
    } catch {
      // ignore storage errors
    }

    // Detect software WebGL strictly from renderer string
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

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobileDevice,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = this.isMobileDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc9dceb);
    this.scene.fog = new THREE.FogExp2(0xd8cbb8, 0.011);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

    this.camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 240);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x9ec5eb, 0x8f6239, 0.95);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d0, 2.2);
    this.keyLight.position.set(22, 34, 18);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.activeShadowMapSize = this.isMobileDevice ? 1024 : 1536;
    this.keyLight.shadow.mapSize.width = this.activeShadowMapSize;
    this.keyLight.shadow.mapSize.height = this.activeShadowMapSize;
    const d = this.isMobileDevice ? 22 : 26;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 96;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7fb4e6, 0.65);
    this.rimLight.position.set(-20, 14, -22);
    this.scene.add(this.rimLight);

    this.fxFlashLight = new THREE.PointLight(0xffffff, 0, 16, 1.4);
    this.fxFlashLight.position.set(0, 2, 0);
    this.scene.add(this.fxFlashLight);

    this.textures = createProceduralTextures(this.renderer);

    this.scene.add(this.environmentGroup);
    this.scene.add(this.levelGroup);
    this.scene.add(this.fxGroup);

    this.buildOutdoorBackdrop();
    this.buildWeatherSystem();

    // Pooled physical particle bursts (shards bounce & spin on flagstones!)
    const partGeo = new THREE.OctahedronGeometry(0.18, 0);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, this.MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.fxGroup.add(this.particleMesh);
    for (let i = 0; i < this.MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        size: 1,
        color: new THREE.Color(1, 1, 1),
        gravity: 11,
        restitution: 0.42,
        rotSpeed: 4,
        angle: 0,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    // Pooled shockwaves
    const swGeo = new THREE.TorusGeometry(1.0, 0.085, 8, 36);
    swGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(swGeo, mat);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.shockwaves.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.5,
        maxScale: 3.5,
      });
    }

    // Build player rig (visible in title/victory/gameover) & first-person gauntlet hands
    this.playerRig = buildPlayerModel(this.textures);
    this.scene.add(this.playerRig.group);

    const activeSkin = this.getSkinConfig();
    this.fpHands = buildFirstPersonHands(activeSkin, this.textures);
    this.fpHands.group.visible = false;
    this.camera.add(this.fpHands.group);
    applySkinColors(this.playerRig, this.fpHands, activeSkin);

    // Apply initial mobile 60 FPS / laptop 120 FPS rendering profile
    this.applyPerformanceProfile(true);

    // Load initial live maze preview
    this.runSeed = Math.floor(Math.random() * 10000) + 1;
    this.loadStage(1, true, this.selectedMapId);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    const bootNow = performance.now();
    this.lastFrameTime = bootNow;
    this.lastRenderTime = bootNow;
    this.emitHud(true);
    this.scheduleNextFrame();
  }

  private getSkinConfig() {
    return FREE_SKINS.find((s) => s.id === this.skinId) ?? FREE_SKINS[0];
  }

  private buildOutdoorBackdrop(): void {
    this.mesaMat = new THREE.MeshStandardMaterial({
      map: this.textures.mesaAlbedo,
      color: 0xd9b991,
      roughness: 0.94,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), this.mesaMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3.8;
    ground.receiveShadow = true;
    this.environmentGroup.add(ground);

    this.skyMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(195, 24, 16), this.skyMat);
    this.environmentGroup.add(skyDome);

    const count = 42;
    const monoGeo = new THREE.CylinderGeometry(3.4, 5.8, 30, 7);
    this.monoMat = new THREE.MeshStandardMaterial({
      color: 0xc2986b,
      roughness: 0.92,
      metalness: 0.04,
    });
    const inst = new THREE.InstancedMesh(monoGeo, this.monoMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.09;
      const dist = 66 + (i % 5) * 16;
      const hScale = 0.6 + ((i * 7) % 10) * 0.14;
      const rScale = 0.78 + ((i * 3) % 7) * 0.24;
      dummy.position.set(Math.cos(angle) * dist, -3.8 + hScale * 11, Math.sin(angle) * dist);
      dummy.rotation.y = i * 0.85;
      dummy.scale.set(rScale, hScale, rScale * (0.8 + (i % 3) * 0.2));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    this.environmentGroup.add(inst);
  }

  private buildWeatherSystem(): void {
    const positions = new Float32Array(this.WEATHER_COUNT * 3);
    for (let i = 0; i < this.WEATHER_COUNT; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 52;
      positions[i * 3 + 1] = Math.random() * 14;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 52;
    }
    this.weatherGeo = new THREE.BufferGeometry();
    this.weatherGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.weatherMat = new THREE.PointsMaterial({
      color: 0xffe8b8,
      size: 0.34,
      map: this.textures.particleGlow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.weatherPoints = new THREE.Points(this.weatherGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    this.scene.add(this.weatherPoints);
  }

  private applyThemeAtmosphere(theme: MapThemeConfig): void {
    this.scene.background = new THREE.Color(theme.bgHex);
    this.scene.fog = new THREE.FogExp2(theme.fogHex, theme.fogDensity);
    this.hemiLight.color.setHex(theme.hemiSky);
    this.hemiLight.groundColor.setHex(theme.hemiGround);
    this.keyLight.color.setHex(theme.keyColor);
    this.keyLight.intensity = theme.keyIntensity;
    this.rimLight.color.setHex(theme.rimColor);
    if (this.mesaMat) this.mesaMat.color.setHex(theme.mesaTint);
    if (this.monoMat) this.monoMat.color.setHex(theme.wallTint).multiplyScalar(0.82);

    // Update procedural sky gradient texture
    if (this.skyTex) this.skyTex.dispose();
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sCtx = skyCanvas.getContext('2d')!;
    const grad = sCtx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, theme.skyTop);
    grad.addColorStop(0.42, theme.skyMid);
    grad.addColorStop(0.68, theme.skyHorizon);
    grad.addColorStop(0.86, theme.skyLow);
    grad.addColorStop(1.0, theme.skyLow);
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 4, 256);
    this.skyTex = new THREE.CanvasTexture(skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    if (this.skyMat) {
      this.skyMat.map = this.skyTex;
      this.skyMat.needsUpdate = true;
    }

    this.weatherMode = theme.particleMode;
    if (this.weatherMat) {
      this.weatherMat.color.setHex(theme.particleColor);
      this.weatherMat.size = theme.particleMode === 'snow' ? 0.36 : theme.particleMode === 'ember' ? 0.28 : 0.32;
      this.weatherMat.opacity = theme.particleMode === 'dust' ? 0.45 : 0.78;
    }
  }

  private clearLevel(): void {
    while (this.levelGroup.children.length > 0) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          const mat = m.material;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
          else if (mat) mat.dispose();
        } else if ((obj as THREE.Sprite).isSprite) {
          (obj as THREE.Sprite).material.dispose();
        }
      });
    }
    this.gems = [];
    this.hiddenKeys = [];
    this.urns = [];
    this.boulders = [];
    this.pendulums = [];
    this.spikes = [];
    this.sentinels = [];
    this.braziers = [];
    this.monsters = [];
    this.exitRig = null;
  }

  private loadStage(stage: number, keepTitlePhase = false, mapIdOverride?: MapId): void {
    this.clearLevel();
    this.stage = stage;
    this.layout = generateMazeLevel(stage, this.runSeed, mapIdOverride);
    const { theme, rows, cols, cellSize, wallHeight, walls, start, exit } = this.layout;
    this.activeMapId = theme.id;
    this.applyThemeAtmosphere(theme);

    const totalW = cols * cellSize;
    const totalD = rows * cellSize;

    // Monumental stepped plinth
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(totalW + 5.8, 3.8, totalD + 5.8),
      new THREE.MeshStandardMaterial({
        color: theme.plinthTint,
        roughness: 0.9,
        metalness: 0.05,
      })
    );
    plinth.position.y = -1.91;
    plinth.receiveShadow = true;
    this.levelGroup.add(plinth);

    // Flagstone Floor
    this.textures.floorAlbedo.repeat.set(cols * 0.5, rows * 0.5);
    this.textures.floorBump.repeat.set(cols * 0.5, rows * 0.5);
    this.textures.floorRoughness.repeat.set(cols * 0.5, rows * 0.5);
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(totalW, totalD),
      new THREE.MeshStandardMaterial({
        map: this.textures.floorAlbedo,
        color: theme.floorTint,
        bumpMap: this.textures.floorBump,
        bumpScale: 0.08,
        roughnessMap: this.textures.floorRoughness,
        roughness: 0.85,
        metalness: 0.08,
      })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.levelGroup.add(floorMesh);

    // Instanced Maze Walls
    let wallCount = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (walls[r][c] === 1) wallCount++;
      }
    }
    const wallInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(cellSize, wallHeight, cellSize),
      new THREE.MeshStandardMaterial({
        map: this.textures.wallAlbedo,
        color: theme.wallTint,
        bumpMap: this.textures.wallBump,
        bumpScale: 0.12,
        roughnessMap: this.textures.wallRoughness,
        roughness: 0.88,
        metalness: 0.06,
      }),
      wallCount
    );
    wallInst.castShadow = !this.isSoftwareGl;
    wallInst.receiveShadow = true;

    const capInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(cellSize + 0.14, 0.24, cellSize + 0.14),
      new THREE.MeshStandardMaterial({
        map: this.textures.wallCapAlbedo,
        color: theme.capTint,
        roughness: 0.72,
        metalness: 0.12,
      }),
      wallCount
    );
    capInst.castShadow = !this.isSoftwareGl;
    capInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (walls[r][c] !== 1) continue;
        const pos = gridToWorld(r, c, rows, cols, cellSize);
        dummy.position.set(pos.x, wallHeight * 0.5, pos.z);
        dummy.updateMatrix();
        wallInst.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(pos.x, wallHeight + 0.1, pos.z);
        dummy.updateMatrix();
        capInst.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    wallInst.instanceMatrix.needsUpdate = true;
    wallInst.computeBoundingSphere();
    capInst.instanceMatrix.needsUpdate = true;
    capInst.computeBoundingSphere();
    this.levelGroup.add(wallInst, capInst);

    // Braziers
    for (let i = 0; i < this.layout.braziers.length; i++) {
      const b = this.layout.braziers[i];
      const pos = gridToWorld(b.r, b.c, rows, cols, cellSize);
      const rig = buildBrazier(this.textures);
      rig.group.position.set(pos.x, wallHeight + 0.22, pos.z);
      if (theme.id === 'frost') (rig.flame.material as THREE.MeshBasicMaterial).color.setHex(0x60a5fa);
      else if (theme.id === 'abyss') (rig.flame.material as THREE.MeshBasicMaterial).color.setHex(0x2ec4b6);
      this.levelGroup.add(rig.group);
      this.braziers.push({ flame: rig.flame, phase: i * 1.37 });
    }

    // Start pad
    const startPos = gridToWorld(start.r, start.c, rows, cols, cellSize);
    const startRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 24),
      new THREE.MeshStandardMaterial({
        color: 0xd49c46,
        emissive: 0x7a541a,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.8,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    startRing.rotation.x = -Math.PI / 2;
    startRing.position.set(startPos.x, 0.028, startPos.z);
    this.levelGroup.add(startRing);

    // Exit Portal
    const exitPos = gridToWorld(exit.r, exit.c, rows, cols, cellSize);
    this.exitRig = buildExitPortal(this.textures);
    this.exitRig.group.position.set(exitPos.x, 0, exitPos.z);
    this.levelGroup.add(this.exitRig.group);

    // Gems
    for (let i = 0; i < this.layout.gems.length; i++) {
      const gs = this.layout.gems[i];
      const gp = gridToWorld(gs.r, gs.c, rows, cols, cellSize);
      const rig = buildGemModel(gs.type, this.textures);
      rig.group.position.set(gp.x, 0, gp.z);
      this.levelGroup.add(rig.group);
      this.gems.push({ rig, x: gp.x, z: gp.z, vx: 0, vz: 0, collected: false, bobOffset: i * 0.9, type: gs.type });
    }

    // Hidden Keys (tucked deep in dead ends!)
    for (let i = 0; i < this.layout.keys.length; i++) {
      const ks = this.layout.keys[i];
      const kp = gridToWorld(ks.r, ks.c, rows, cols, cellSize);
      const rig = buildHiddenKeyModel(this.textures);
      rig.group.position.set(kp.x, 0, kp.z);
      this.levelGroup.add(rig.group);
      this.hiddenKeys.push({ rig, x: kp.x, z: kp.z, collected: false, revealed: false, bobOffset: i * 1.4 });
    }

    // Interactive Breakable Physics Urns
    for (const u of this.layout.urns) {
      const up = gridToWorld(u.r, u.c, rows, cols, cellSize);
      const ox = (Math.random() - 0.5) * 1.4;
      const oz = (Math.random() - 0.5) * 1.4;
      const mesh = buildUrnModel(this.textures);
      mesh.position.set(up.x + ox, 0, up.z + oz);
      this.levelGroup.add(mesh);
      this.urns.push({ mesh, x: up.x + ox, z: up.z + oz, broken: false });
    }

    // Rolling Physics Boulders
    for (const b of this.layout.boulders) {
      const p0 = gridToWorld(b.startR, b.startC, rows, cols, cellSize);
      const p1 = gridToWorld(b.endR, b.endC, rows, cols, cellSize);
      const rig = buildBoulderModel(this.textures);
      rig.group.position.set(p0.x, 0, p0.z);
      this.levelGroup.add(rig.group);
      const axis: 'x' | 'z' = Math.abs(p1.x - p0.x) > Math.abs(p1.z - p0.z) ? 'x' : 'z';
      this.boulders.push({
        rig,
        startX: p0.x,
        startZ: p0.z,
        endX: p1.x,
        endZ: p1.z,
        x: p0.x,
        z: p0.z,
        speed: b.speed,
        dir: 1,
        rollAngle: 0,
        axis,
      });
    }

    // Pendulums
    for (const p of this.layout.pendulums) {
      const pp = gridToWorld(p.r, p.c, rows, cols, cellSize);
      const rig = buildPendulumObstacle(p.axis, cellSize, this.textures);
      rig.group.position.set(pp.x, 0, pp.z);
      this.levelGroup.add(rig.group);
      this.pendulums.push({
        rig,
        x: pp.x,
        z: pp.z,
        axis: p.axis,
        speed: p.speed,
        phase: p.phase,
        angle: 0,
        worldBladePos: new THREE.Vector3(pp.x, 0.9, pp.z),
      });
    }

    // Spike Grates
    for (const s of this.layout.spikes) {
      const sp = gridToWorld(s.r, s.c, rows, cols, cellSize);
      const rig = buildSpikeObstacle(this.textures);
      rig.group.position.set(sp.x, 0, sp.z);
      this.levelGroup.add(rig.group);
      this.spikes.push({ rig, x: sp.x, z: sp.z, cycle: s.cycle, phase: s.phase, extended: 0, telegraphing: false, telegraphedThisCycle: false });
    }

    // Sentinels
    for (const sn of this.layout.sentinels) {
      const p0 = gridToWorld(sn.startR, sn.startC, rows, cols, cellSize);
      const p1 = gridToWorld(sn.endR, sn.endC, rows, cols, cellSize);
      const rig = buildSentinelObstacle(this.textures);
      rig.group.position.set(p0.x, 0, p0.z);
      this.levelGroup.add(rig.group);
      this.sentinels.push({ rig, startX: p0.x, startZ: p0.z, endX: p1.x, endZ: p1.z, x: p0.x, z: p0.z, speed: sn.speed, t: 0.5, dir: 1, stunTimer: 0 });
    }

    // Big Fast Monsters (1 on Maps 1–3, 2 on Abyssal Sanctum hard finale!)
    for (let i = 0; i < this.layout.monsterSpawns.length; i++) {
      const mc = this.layout.monsterSpawns[i];
      const mp = gridToWorld(mc.r, mc.c, rows, cols, cellSize);
      const mRig = buildBigMonster(this.textures);
      mRig.group.position.set(mp.x, 0, mp.z);
      // Tint second monster emerald-abyssal in hard finale for unmistakable threat identity
      if (i === 1) {
        mRig.eyeMat.color.setHex(0x2ec4b6);
        mRig.eyeMat.emissive.setHex(0x14b8a6);
        mRig.coreMat.emissive.setHex(0x0d9488);
        mRig.monsterLight.color.setHex(0x2ec4b6);
      }
      this.levelGroup.add(mRig.group);
      const hardBoost = stage >= 4 ? 1.15 : 1.0;
      this.monsters.push({
        rig: mRig,
        x: mp.x,
        z: mp.z,
        yaw: 0,
        radius: 0.92,
        baseSpeed: (7.5 + Math.min(3.1, (stage - 1) * 0.72)) * hardBoost - i * 0.55,
        chaseSpeed: (10.8 + Math.min(3.4, (stage - 1) * 0.8)) * hardBoost - i * 0.5,
        chasing: false,
        roarCooldown: i * 2.0,
        stunTimer: 0,
        stridePhase: i * 1.9,
        lastStepSign: 1,
        repathTimer: i * 0.11,
        targetX: mp.x,
        targetZ: mp.z,
        attackCooldown: 0,
      });
    }

    // Reset player transform & state
    this.playerX = startPos.x;
    this.playerY = 0;
    this.playerZ = startPos.z;
    this.playerVx = 0;
    this.playerVy = 0;
    this.playerVz = 0;
    this.grounded = true;
    this.airJumpReady = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.hitstopTimer = 0;
    this.gemsCollected = 0;
    this.keysCollected = 0;
    this.portalUnlocked = false;
    this.speedBoostTimer = 0;
    this.timeSlowTimer = 0;
    this.rubyNovaTimer = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.damageTakenStage = 0;
    this.stageBonus = 0;
    this.headBobPhase = 0;
    this.landDip = 0;
    this.handRecoil = 0;
    this.handDashThrust = 0;
    this.screenFlashOpacity = 0;
    this.monsterDistance = this.monsters.length > 0 ? Math.hypot(this.monsters[0].x - startPos.x, this.monsters[0].z - startPos.z) : 999;

    // Face player down first open corridor
    this.playerYaw = 0;
    const dirs = [
      { dr: 1, dc: 0, yaw: 0 },
      { dr: -1, dc: 0, yaw: Math.PI },
      { dr: 0, dc: 1, yaw: Math.PI / 2 },
      { dr: 0, dc: -1, yaw: -Math.PI / 2 },
    ];
    for (const d of dirs) {
      if (walls[start.r + d.dr]?.[start.c + d.dc] === 0) {
        this.playerYaw = d.yaw;
        break;
      }
    }
    this.camYaw = this.playerYaw + Math.PI;
    this.camPitch = -0.04;
    this.playerRig.group.position.set(this.playerX, 0, this.playerZ);
    this.playerRig.bodyGroup.rotation.y = this.playerYaw;
    applySkinColors(this.playerRig, this.fpHands, this.getSkinConfig());

    if (!keepTitlePhase) {
      this.playerRig.group.visible = false;
      this.fpHands.group.visible = true;
      this.phase = 'playing';
      this.camera.position.set(this.playerX, 1.68, this.playerZ);
      this.camera.rotation.set(this.camPitch, this.camYaw, 0, 'YXZ');
      this.camera.fov = 72;
      this.currentFov = 72;
      this.camera.updateProjectionMatrix();
    } else {
      this.playerRig.group.visible = true;
      this.fpHands.group.visible = false;
    }

    this.updateMinimapCache();
    this.emitHud(true);
  }

  // ---- Public API called from React Shell ----

  public setSkin(id: SkinId): void {
    this.sound.unlock();
    this.skinId = id;
    this.sound.playUiClick();
    try {
      localStorage.setItem(STORAGE_SKIN, id);
    } catch {
      // ignore
    }
    applySkinColors(this.playerRig, this.fpHands, this.getSkinConfig());
    this.emitHud(true);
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
    this.emitHud(true);
  }

  private getBasePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const rawDpr = window.devicePixelRatio || 1;
    if (this.fpsTarget === 30) return 1;
    if (this.fpsTarget === 60) {
      return this.isMobileDevice ? Math.min(rawDpr, 1.35) : Math.min(rawDpr, 1.75);
    }
    // 120 FPS laptop/desktop target: sharp without starving fill-rate
    return this.isMobileDevice ? Math.min(rawDpr, 1.15) : Math.min(rawDpr, 1.6);
  }

  private applyPerformanceProfile(resetDynamicScale: boolean): void {
    if (resetDynamicScale) {
      this.dynamicScale = 1.0;
      this.emaFrameMs = 1000 / this.fpsTarget;
      this.scaleCheckAccum = 0;
    }

    const pr = Math.max(0.7, this.getBasePixelRatio() * this.dynamicScale);
    this.renderer.setPixelRatio(pr);

    // Shadow & weather budget matched to frame-rate tier
    const wantShadows = !this.isSoftwareGl && this.fpsTarget !== 30;
    this.renderer.shadowMap.enabled = wantShadows;
    this.keyLight.castShadow = wantShadows;
    if (wantShadows) {
      const targetMapSize =
        this.isMobileDevice || this.fpsTarget === 60 ? 1024 : 1536;
      if (this.activeShadowMapSize !== targetMapSize) {
        this.activeShadowMapSize = targetMapSize;
        this.keyLight.shadow.mapSize.width = targetMapSize;
        this.keyLight.shadow.mapSize.height = targetMapSize;
        if (this.keyLight.shadow.map) {
          this.keyLight.shadow.map.dispose();
          this.keyLight.shadow.map = null;
        }
      }
      const d = this.isMobileDevice ? 22 : 26;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.camera.updateProjectionMatrix();
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.activeWeatherCount =
      this.fpsTarget === 30 ? 90 : this.fpsTarget === 60 ? (this.isMobileDevice ? 140 : 210) : this.WEATHER_COUNT;
    if (this.weatherGeo) {
      this.weatherGeo.setDrawRange(0, this.activeWeatherCount);
    }
  }

  public selectMap(id: MapId): void {
    this.sound.unlock();
    this.selectedMapId = id;
    this.sound.playUiClick();
    const theme = getMapTheme(id);
    if (this.phase === 'title') {
      this.runSeed = Math.floor(Math.random() * 100000) + 1;
      this.loadStage(theme.stage, true, id);
    } else {
      this.emitHud(true);
    }
  }

  public startNewGame(mapId?: MapId): void {
    this.sound.unlock();
    const targetMap = mapId ?? this.selectedMapId;
    this.selectedMapId = targetMap;
    const theme = getMapTheme(targetMap);
    this.runSeed = Math.floor(Math.random() * 100000) + 1;
    this.score = 0;
    this.timeElapsed = 0;
    this.totalGemsRun = 0;
    this.totalKeysRun = 0;
    this.urnsBroken = 0;
    this.hp = this.maxHp;
    this.hasShield = false;
    this.lastEffectToast = null;
    this.loadStage(theme.stage, false, targetMap);
  }

  public nextStage(): void {
    this.sound.unlock();
    this.hp = Math.min(this.maxHp, this.hp + 1);
    const nextNum = this.stage + 1;
    const nextTheme = getMapTheme(nextNum);
    this.selectedMapId = nextTheme.id;
    this.loadStage(nextNum, false, nextTheme.id);
  }

  public restartStage(): void {
    this.sound.unlock();
    this.hp = this.maxHp;
    this.hasShield = false;
    this.timeElapsed = 0;
    this.loadStage(this.stage, false, this.activeMapId);
  }

  private releasePointerLock(): void {
    try {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
    } catch {
      // ignore
    }
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.keys.clear();
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.releasePointerLock();
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.sound.unlock();
      this.phase = 'playing';
      this.lastFrameTime = performance.now();
      this.emitHud(true);
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.keys.clear();
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.hasShield = false;
    this.releasePointerLock();
    this.loadStage(getMapTheme(this.selectedMapId).stage, true, this.selectedMapId);
  }

  public toggleMute(): void {
    this.sound.unlock();
    this.sound.toggleMute();
    this.emitHud(true);
  }

  public resetCamera(): void {
    this.camPitch = -0.04;
  }

  public setVirtualMove(x: number, z: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMoveZ = THREE.MathUtils.clamp(z, -1, 1);
  }

  public triggerJump(): void {
    this.sound.unlock();
    if (this.phase === 'playing') this.handleJumpInput();
  }

  public triggerDash(): void {
    this.sound.unlock();
    if (this.phase === 'playing') this.tryDash();
  }

  private handleJumpInput(): void {
    if (this.grounded || this.coyoteTimer > 0) {
      this.jumpBufferTimer = 0.14;
    } else if (this.airJumpReady) {
      // Kinetic double-jump air vault!
      this.airJumpReady = false;
      this.playerVy = 9.8;
      this.sound.playDoubleJump();
      this.spawnShockwave(this.playerX, this.playerY + 0.1, this.playerZ, this.getSkinConfig().accentHex, 2.2, 0.34);
      this.spawnParticles(this.playerX, this.playerY + 0.15, this.playerZ, 12, this.getSkinConfig().visorHex, 4.0, 1.5, 0.6, 5.0, 0.3);
      this.camShake = Math.max(this.camShake, 0.12);
    } else {
      this.jumpBufferTimer = 0.14;
    }
  }

  // ---- Input Binding ----

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
    this.sound.unlock();

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }
    if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'paused') this.togglePause();
      return;
    }
    if (this.phase === 'title' && (code === 'Enter' || code === 'Space') && !e.repeat) {
      this.startNewGame();
      return;
    }
    if (this.phase === 'victory' && (code === 'Enter' || code === 'Space') && !e.repeat) {
      this.nextStage();
      return;
    }
    if (this.phase === 'gameover' && (code === 'Enter' || code === 'Space') && !e.repeat) {
      this.startNewGame();
      return;
    }
    if (this.phase !== 'playing') return;

    if (code === 'Space' && !e.repeat) this.handleJumpInput();
    if ((code === 'ShiftLeft' || code === 'ShiftRight') && !e.repeat) this.tryDash();
    if (code === 'KeyR' && !e.repeat) this.resetCamera();
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.keys.clear();
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.isDraggingCamera = false;
    this.dragPointerId = null;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    if (e.button === 0 || e.button === 2 || e.pointerType === 'touch') {
      this.isDraggingCamera = true;
      this.dragPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (!this.pointerLocked && e.pointerType !== 'touch' && this.renderer.domElement.requestPointerLock) {
        try {
          const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // drag fallback
        }
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    if (this.pointerLocked) {
      this.camYaw -= e.movementX * 0.0024;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch - e.movementY * 0.0024, -0.78, 0.72);
      return;
    }
    if (!this.isDraggingCamera) return;
    if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0062;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch - dy * 0.0048, -0.78, 0.72);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
    this.isDraggingCamera = false;
    this.dragPointerId = null;
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud(true);
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.max(0.7, this.getBasePixelRatio() * this.dynamicScale));
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.emitHud(true);
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.emitHud(true);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  // ---- VFX Pools ----

  private spawnParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    hex: number,
    speed = 5.5,
    upward = 4.2,
    size = 1.0,
    gravity = 11.5,
    restitution = 0.42
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.pos.set(x, y, z);
      const theta = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      p.vel.set(Math.cos(theta) * spd, upward * (0.45 + Math.random() * 0.85), Math.sin(theta) * spd);
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.58;
      p.size = size * (0.65 + Math.random() * 0.78);
      p.color.setHex(hex);
      p.color.offsetHSL((Math.random() - 0.5) * 0.04, 0, Math.random() * 0.16);
      p.gravity = gravity;
      p.restitution = restitution;
      p.rotSpeed = (Math.random() - 0.5) * 16;
      p.angle = Math.random() * Math.PI * 2;
      spawned++;
    }
  }

  private spawnShockwave(x: number, y: number, z: number, hex: number, maxScale = 4.0, duration = 0.48): void {
    const sw = this.shockwaves.find((s) => !s.active);
    if (!sw) return;
    sw.active = true;
    sw.age = 0;
    sw.duration = duration;
    sw.maxScale = maxScale;
    sw.mat.color.setHex(hex);
    sw.mat.opacity = 0.94;
    sw.mesh.position.set(x, y, z);
    sw.mesh.scale.set(0.2, 0.2, 0.2);
    sw.mesh.visible = true;
  }

  private triggerFlash(x: number, y: number, z: number, hex: number, intensity = 6.5): void {
    this.fxFlashLight.position.set(x, y, z);
    this.fxFlashLight.color.setHex(hex);
    this.fxFlashIntensity = intensity;
  }

  private triggerScreenFlash(cssColor: string, opacity = 0.34): void {
    this.screenFlashColor = cssColor;
    this.screenFlashOpacity = Math.max(this.screenFlashOpacity, opacity);
  }

  private pushToast(text: string, color: string): void {
    this.toastSeq++;
    this.lastEffectToast = { id: this.toastSeq, text, color };
    this.toastTimer = 2.6;
  }

  // ---- Core Actions ----

  private tryDash(): void {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashTimer = 0.22;
    this.dashCooldown = this.DASH_COOLDOWN_MAX;
    this.invulnTimer = Math.max(this.invulnTimer, 0.26);
    const mag = Math.hypot(this.playerVx, this.playerVz);
    if (mag > 0.5) {
      this.dashDirX = this.playerVx / mag;
      this.dashDirZ = this.playerVz / mag;
    } else {
      this.dashDirX = -Math.sin(this.camYaw);
      this.dashDirZ = -Math.cos(this.camYaw);
    }
    this.handDashThrust = 1.0;
    this.camShake = Math.max(this.camShake, 0.16);
    this.sound.playDash();
    const glow = this.getSkinConfig().accentHex;
    this.spawnParticles(this.playerX, this.playerY + 0.85, this.playerZ, 14, glow, 4.5, 1.4, 0.7, 2.5, 0.2);
    this.spawnShockwave(this.playerX, this.playerY + 0.25, this.playerZ, glow, 2.3, 0.28);
  }

  private checkPortalUnlock(): void {
    if (!this.layout || this.portalUnlocked) return;
    if (this.gemsCollected >= this.layout.gemsRequired && this.keysCollected >= this.layout.keysRequired) {
      this.portalUnlocked = true;
      this.sound.playPortalUnlock();
      const ep = gridToWorld(this.layout.exit.r, this.layout.exit.c, this.layout.rows, this.layout.cols, this.layout.cellSize);
      this.spawnShockwave(ep.x, 0.4, ep.z, 0x2ec4b6, 9.0, 0.9);
      this.spawnShockwave(this.playerX, 0.6, this.playerZ, 0x2ec4b6, 5.5, 0.6);
      this.triggerScreenFlash('#2ec4b6', 0.28);
      this.pushToast('Exit Portal Unlocked!', '#5eead4');
    }
  }

  private collectGem(gem: GemEntity): void {
    gem.collected = true;
    gem.rig.group.visible = false;
    this.gemsCollected++;
    this.totalGemsRun++;
    this.combo = Math.min(5, this.combo + 1);
    this.comboTimer = this.COMBO_WINDOW;

    const meta = GEM_META[gem.type];
    const gained = meta.points * this.combo;
    this.score += gained;
    this.updateBestRecords();

    this.sound.playGemCollect(gem.type, this.combo);
    this.triggerFlash(gem.x, 1.4, gem.z, meta.hex, 8.5);
    this.triggerScreenFlash(meta.css, 0.24);
    this.spawnParticles(gem.x, 1.25, gem.z, 30, meta.hex, 6.8, 5.8, 1.2, 10.5, 0.48);
    this.spawnParticles(gem.x, 1.25, gem.z, 12, 0xfff7d6, 4.4, 7.0, 0.75, 8.0, 0.4);
    this.spawnShockwave(gem.x, 0.22, gem.z, meta.hex, 4.6, 0.54);
    this.spawnShockwave(gem.x, 0.9, gem.z, 0xffffff, 2.8, 0.36);
    this.camShake = Math.max(this.camShake, 0.22);
    this.handRecoil = 0.6;

    // Flash left gauntlet crystal to match collected gem color briefly
    this.fpHands.crystalMat.emissive.setHex(meta.hex);

    if (gem.type === 'emerald') {
      this.speedBoostTimer = this.SPEED_BOOST_DURATION;
      this.pushToast(`${meta.effectLabel} · +${gained}`, meta.css);
    } else if (gem.type === 'sapphire') {
      this.hasShield = true;
      this.pushToast(`${meta.effectLabel} · +${gained}`, meta.css);
    } else if (gem.type === 'amber') {
      this.timeSlowTimer = this.TIME_SLOW_DURATION;
      this.pushToast(`${meta.effectLabel} · +${gained}`, meta.css);
    } else if (gem.type === 'ruby') {
      this.rubyNovaTimer = this.RUBY_NOVA_DURATION;
      this.spawnShockwave(this.playerX, 0.5, this.playerZ, 0xe63946, 11.5, 0.75);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
      let stunnedCount = 0;
      for (const sn of this.sentinels) {
        if (Math.hypot(sn.x - this.playerX, sn.z - this.playerZ) < 16.0) {
          sn.stunTimer = 5.2;
          stunnedCount++;
          this.spawnParticles(sn.x, 1.2, sn.z, 14, 0xfbbf24, 4.5, 3.8, 0.9, 8.0);
        }
      }
      let mStun = 0;
      for (const m of this.monsters) {
        if (Math.hypot(m.x - this.playerX, m.z - this.playerZ) < 18.0) {
          m.stunTimer = 4.8;
          m.chasing = false;
          mStun++;
          this.spawnParticles(m.x, 2.2, m.z, 26, 0x60a5fa, 6.8, 5.4, 1.25, 9.0);
          this.spawnShockwave(m.x, 0.4, m.z, 0xe63946, 6.0, 0.55);
        }
      }
      this.pushToast(
        mStun > 0
          ? `${mStun > 1 ? 'Monsters' : 'Monster'} Stunned! · +${gained}`
          : stunnedCount > 0
            ? `Nova Stunned ${stunnedCount} · +${gained}`
            : `${meta.effectLabel} · +${gained}`,
        meta.css
      );
    }

    this.checkPortalUnlock();
    this.emitHud(true);
  }

  private collectHiddenKey(key: KeyEntity): void {
    key.collected = true;
    key.rig.group.visible = false;
    this.keysCollected++;
    this.totalKeysRun++;
    const bonus = 400;
    this.score += bonus;
    this.updateBestRecords();

    this.sound.playKeyFound();
    this.triggerFlash(key.x, 1.4, key.z, 0xfde047, 9.5);
    this.triggerScreenFlash('#fde047', 0.34);
    this.spawnParticles(key.x, 1.15, key.z, 34, 0xfde047, 6.5, 6.8, 1.15, 9.0, 0.55);
    this.spawnParticles(key.x, 1.15, key.z, 14, 0xffffff, 4.2, 8.2, 0.8, 7.0, 0.4);
    this.spawnShockwave(key.x, 0.25, key.z, 0xfde047, 5.5, 0.65);
    this.camShake = Math.max(this.camShake, 0.24);
    this.handRecoil = 0.8;
    this.pushToast(
      `Hidden Key ${this.keysCollected}/${this.layout?.keysRequired ?? 0} · +${bonus}`,
      '#fde047'
    );
    this.checkPortalUnlock();
    this.emitHud(true);
  }

  private breakUrn(urn: UrnEntity): void {
    urn.broken = true;
    urn.mesh.visible = false;
    this.urnsBroken++;
    const bonus = 35;
    this.score += bonus;
    this.sound.playUrnBreak();
    // Ceramic terracotta + bronze bouncing physics fragments!
    this.spawnParticles(urn.x, 0.55, urn.z, 16, 0xb66a3c, 5.8, 4.8, 1.05, 16.0, 0.44);
    this.spawnParticles(urn.x, 0.65, urn.z, 7, 0xfbbf24, 4.2, 5.5, 0.65, 11.0, 0.5);
    this.camShake = Math.max(this.camShake, 0.1);
    this.handRecoil = Math.max(this.handRecoil, 0.35);
    this.updateBestRecords();
  }

  private damagePlayer(srcX: number, srcZ: number, heavy = false): void {
    if (this.invulnTimer > 0 || this.phase !== 'playing') return;

    const dx = this.playerX - srcX;
    const dz = this.playerZ - srcZ;
    const dist = Math.hypot(dx, dz) || 1;
    const knock = heavy ? 15.5 : 10.5;
    this.playerVx = (dx / dist) * knock;
    this.playerVz = (dz / dist) * knock;
    this.playerVy = heavy ? 6.2 : 4.5;
    this.grounded = false;
    this.handRecoil = 1.0;

    if (this.hasShield) {
      this.hasShield = false;
      this.invulnTimer = 1.25;
      this.hitstopTimer = 0.05;
      this.camShake = 0.42;
      this.sound.playShieldBreak();
      this.triggerScreenFlash('#60a5fa', 0.38);
      this.spawnParticles(this.playerX, 1.1, this.playerZ, 28, 0x60a5fa, 7.0, 4.8, 1.15, 9.5, 0.45);
      this.spawnShockwave(this.playerX, 0.9, this.playerZ, 0x60a5fa, 4.8, 0.45);
      this.pushToast('Shield Absorbed Impact', '#60A5FA');
      this.emitHud(true);
      return;
    }

    this.hp = Math.max(0, this.hp - 1);
    this.damageTakenStage++;
    this.combo = 0;
    this.comboTimer = 0;
    this.invulnTimer = 1.45;
    this.hitstopTimer = 0.068;
    this.camShake = heavy ? 0.72 : 0.56;
    this.sound.playHit();
    this.triggerScreenFlash('#e63946', 0.48);
    this.spawnParticles(this.playerX, 1.0, this.playerZ, 24, 0xe63946, 6.4, 5.0, 1.0, 12.0, 0.4);
    this.spawnShockwave(this.playerX, 0.3, this.playerZ, 0xe63946, 3.8, 0.42);

    if (this.hp <= 0) {
      this.phase = 'gameover';
      this.keys.clear();
      this.releasePointerLock();
      this.updateBestRecords();
      this.sound.playGameOver();
    }
    this.emitHud(true);
  }

  private completeStage(): void {
    if (this.phase !== 'playing') return;
    const perfectBonus = this.damageTakenStage === 0 ? 750 : 0;
    const timeBonus = Math.max(150, Math.round(900 - this.timeElapsed * 4));
    this.stageBonus = 450 * this.stage + timeBonus + perfectBonus;
    this.score += this.stageBonus;
    if (this.stage + 1 > this.bestStage) this.bestStage = this.stage + 1;
    this.updateBestRecords();
    this.phase = 'victory';
    this.keys.clear();
    this.releasePointerLock();
    this.sound.playVictory();
    this.spawnParticles(this.playerX, 1.5, this.playerZ, 48, 0x2ec4b6, 7.6, 7.8, 1.2, 9.0, 0.5);
    this.spawnParticles(this.playerX, 1.5, this.playerZ, 28, 0xfbbf24, 5.8, 8.6, 1.0, 8.0, 0.5);
    this.spawnShockwave(this.playerX, 0.35, this.playerZ, 0xfbbf24, 8.0, 0.8);
    this.emitHud(true);
  }

  private updateBestRecords(): void {
    if (this.score > this.bestScore) this.bestScore = this.score;
    if (this.stage > this.bestStage) this.bestStage = this.stage;
    try {
      localStorage.setItem(STORAGE_BEST_SCORE, String(this.bestScore));
      localStorage.setItem(STORAGE_BEST_STAGE, String(this.bestStage));
    } catch {
      // ignore
    }
  }

  // ---- Physics Collision with Elastic Bounce ----

  private resolveWallCollisions(): void {
    if (!this.layout) return;
    const { rows, cols, cellSize, walls } = this.layout;
    const half = cellSize * 0.5;
    const r = this.playerRadius;

    const g = worldToGrid(this.playerX, this.playerZ, rows, cols, cellSize);
    for (let row = Math.max(0, Math.floor(g.r) - 1); row <= Math.min(rows - 1, Math.ceil(g.r) + 1); row++) {
      for (let col = Math.max(0, Math.floor(g.c) - 1); col <= Math.min(cols - 1, Math.ceil(g.c) + 1); col++) {
        if (walls[row][col] !== 1) continue;
        const wc = gridToWorld(row, col, rows, cols, cellSize);
        const cx = THREE.MathUtils.clamp(this.playerX, wc.x - half, wc.x + half);
        const cz = THREE.MathUtils.clamp(this.playerZ, wc.z - half, wc.z + half);
        const dx = this.playerX - cx;
        const dz = this.playerZ - cz;
        const distSq = dx * dx + dz * dz;
        if (distSq < r * r) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = r - dist;
            this.playerX += nx * overlap;
            this.playerZ += nz * overlap;
            // Subtle elastic ricochet when dashing or knocked back hard into a wall!
            const vn = this.playerVx * nx + this.playerVz * nz;
            if (vn < -4.0) {
              const bounce = this.invulnTimer > 0.6 ? 0.55 : 0.25;
              this.playerVx -= (1 + bounce) * vn * nx;
              this.playerVz -= (1 + bounce) * vn * nz;
            }
          } else {
            this.playerZ += r;
          }
        }
      }
    }
  }

  // ---- Simulation Tick ----

  private stepSimulation(dt: number): void {
    this.animTime += dt;

    if (this.fxFlashIntensity > 0) {
      this.fxFlashIntensity = THREE.MathUtils.damp(this.fxFlashIntensity, 0, 8.5, dt);
      if (this.fxFlashIntensity < 0.05) this.fxFlashIntensity = 0;
      this.fxFlashLight.intensity = this.fxFlashIntensity;
    }

    if (this.screenFlashOpacity > 0) {
      this.screenFlashOpacity = Math.max(0, this.screenFlashOpacity - dt * 1.45);
    }

    // Occasional lightning flash in the Abyssal Sanctum hard finale!
    if (this.activeMapId === 'abyss') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 5.5 + Math.random() * 8.0;
        this.lightningFlash = 1.0;
        this.triggerScreenFlash('#c4fff6', 0.16);
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
        this.keyLight.intensity = 1.9 + this.lightningFlash * 3.6;
      }
    }

    this.updateWeather(dt);
    this.updateParticles(dt);
    this.updateShockwaves(dt);
    this.updateAmbientProps(dt);

    if (this.phase === 'title') {
      this.titleOrbitAngle += dt * 0.15;
      const radius = this.layout ? this.layout.cols * this.layout.cellSize * 0.54 : 26;
      this.camera.position.set(
        Math.cos(this.titleOrbitAngle) * radius,
        19.5 + Math.sin(this.titleOrbitAngle * 1.2) * 2.5,
        Math.sin(this.titleOrbitAngle) * radius
      );
      this.camera.lookAt(0, 1.4, 0);
      this.updateObstacles(dt, 1.0);
      for (const m of this.monsters) {
        m.stridePhase += dt * 4.0;
        m.rig.leftLeg.rotation.x = Math.sin(m.stridePhase) * 0.48;
        m.rig.rightLeg.rotation.x = -Math.sin(m.stridePhase) * 0.48;
        m.rig.leftArm.rotation.x = -Math.sin(m.stridePhase) * 0.4;
        m.rig.rightArm.rotation.x = Math.sin(m.stridePhase) * 0.4;
        m.rig.auraRing.rotation.z += dt * 1.2;
      }
      this.playerRig.haloRing.rotation.z += dt * 1.6;
      this.fpHands.group.visible = false;
      return;
    }

    if (this.phase !== 'playing') {
      if (this.phase === 'victory' || this.phase === 'gameover') {
        this.playerRig.group.visible = true;
        this.fpHands.group.visible = false;
        this.camYaw += dt * 0.3;
        const dist = 7.2;
        this.camera.position.set(
          this.playerX + Math.sin(this.camYaw) * dist,
          this.playerY + 4.8,
          this.playerZ + Math.cos(this.camYaw) * dist
        );
        this.camera.lookAt(this.playerX, this.playerY + 1.2, this.playerZ);
      }
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    this.timeElapsed += dt;

    // Timers
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.speedBoostTimer > 0) this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);
    if (this.timeSlowTimer > 0) this.timeSlowTimer = Math.max(0, this.timeSlowTimer - dt);
    if (this.rubyNovaTimer > 0) this.rubyNovaTimer = Math.max(0, this.rubyNovaTimer - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.lastEffectToast = null;
    }

    if (this.keys.has('KeyQ')) this.camYaw += 2.35 * dt;
    if (this.keys.has('KeyE')) this.camYaw -= 2.35 * dt;

    let inX = this.virtualMoveX;
    let inZ = this.virtualMoveZ;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inZ += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inX += 1;
    const mag = Math.hypot(inX, inZ);
    if (mag > 1) {
      inX /= mag;
      inZ /= mag;
    }

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const wishX = inX * cosY + inZ * sinY;
    const wishZ = -inX * sinY + inZ * cosY;

    const baseSpeed = this.speedBoostTimer > 0 ? 16.8 : 11.6;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.playerVx = this.dashDirX * 26.5;
      this.playerVz = this.dashDirZ * 26.5;
      if (Math.random() < 0.75) {
        this.spawnParticles(this.playerX, this.playerY + 0.65, this.playerZ, 1, this.getSkinConfig().accentHex, 2.2, 0.9, 0.55, 0.5, 0.1);
      }
    } else {
      const accel = this.grounded ? 18.0 : 10.5;
      this.playerVx = THREE.MathUtils.damp(this.playerVx, wishX * baseSpeed, accel, dt);
      this.playerVz = THREE.MathUtils.damp(this.playerVz, wishZ * baseSpeed, accel, dt);
    }

    // Jump & gravity
    if (this.grounded) {
      this.coyoteTimer = 0.12;
      this.airJumpReady = true;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.playerVy = 10.4;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.sound.playJump();
      this.spawnParticles(this.playerX, 0.15, this.playerZ, 7, 0xd8c39d, 2.8, 1.8, 0.55, 6.0, 0.3);
    }

    this.playerVy -= 27.5 * dt;
    this.playerY += this.playerVy * dt;
    if (this.playerY <= 0) {
      if (!this.grounded && this.playerVy < -3.0) {
        this.landDip = 0.28;
        this.sound.playLand();
        this.spawnParticles(this.playerX, 0.1, this.playerZ, 5, 0xd8c39d, 2.2, 1.2, 0.45, 7.0, 0.2);
      }
      this.playerY = 0;
      this.playerVy = 0;
      this.grounded = true;
    }

    this.playerX += this.playerVx * dt;
    this.playerZ += this.playerVz * dt;
    this.resolveWallCollisions();

    this.playerYaw = this.camYaw + Math.PI;
    const moveSpd = Math.hypot(this.playerVx, this.playerVz);
    if (this.grounded && moveSpd > 1.2) {
      this.headBobPhase += moveSpd * dt * 1.15;
      this.handSwing += moveSpd * dt * 1.15;
      this.stepAccum += moveSpd * dt;
      if (this.stepAccum >= 3.2) {
        this.stepAccum = 0;
        this.sound.playStep();
      }
    }

    this.landDip = THREE.MathUtils.damp(this.landDip, 0, 12, dt);
    this.handRecoil = THREE.MathUtils.damp(this.handRecoil, 0, 11, dt);
    this.handDashThrust = THREE.MathUtils.damp(this.handDashThrust, 0, 9, dt);

    // Animate First-Person Gauntlet Hands with Skin Colors
    this.playerRig.group.visible = false;
    this.fpHands.group.visible = true;
    const swing = Math.sin(this.handSwing) * THREE.MathUtils.clamp(moveSpd / 12, 0, 1) * 0.045;
    this.fpHands.leftHand.position.set(-0.42, -0.34 + swing - this.landDip * 0.18, -0.58 - this.handDashThrust * 0.22 + this.handRecoil * 0.14);
    this.fpHands.rightHand.position.set(0.42, -0.34 - swing - this.landDip * 0.18, -0.58 - this.handDashThrust * 0.22 + this.handRecoil * 0.14);
    this.fpHands.crystalMesh.rotation.y += dt * (this.speedBoostTimer > 0 ? 7.5 : 2.6);
    this.fpHands.crystalMesh.position.y = 0.14 + Math.sin(this.animTime * 4.5) * 0.018;
    // Gently return gauntlet crystal emissive to equipped skin visor tint (frame-rate independent)
    const skinVisor = _color.setHex(this.getSkinConfig().visorHex);
    this.fpHands.crystalMat.emissive.lerp(skinVisor, 1 - Math.exp(-3.2 * dt));

    this.updateCompassTarget();

    // Gems pickup & spring magnet pull
    const magnetRange = this.timeSlowTimer > 0 ? 7.8 : 2.2;
    for (const gem of this.gems) {
      if (gem.collected) continue;
      const dx = this.playerX - gem.x;
      const dz = this.playerZ - gem.z;
      const dist = Math.hypot(dx, dz);
      if (dist < magnetRange && dist > 0.1) {
        const accel = this.timeSlowTimer > 0 ? 34.0 : 18.0;
        gem.vx = THREE.MathUtils.damp(gem.vx, (dx / dist) * (this.timeSlowTimer > 0 ? 15 : 8), accel * 0.2, dt);
        gem.vz = THREE.MathUtils.damp(gem.vz, (dz / dist) * (this.timeSlowTimer > 0 ? 15 : 8), accel * 0.2, dt);
        gem.x += gem.vx * dt;
        gem.z += gem.vz * dt;
        gem.rig.group.position.set(gem.x, 0, gem.z);
      }
      if (dist < 1.38 && this.playerY < 2.2) this.collectGem(gem);
    }

    // Hidden Keys discovery & pickup (revealed on minimap when close!)
    for (const k of this.hiddenKeys) {
      if (k.collected) continue;
      const dist = Math.hypot(this.playerX - k.x, this.playerZ - k.z);
      if (dist < 22.0) k.revealed = true;
      if (dist < 1.45 && this.playerY < 2.2) this.collectHiddenKey(k);
    }

    // Interactive Shattering Physics Urns
    for (const u of this.urns) {
      if (u.broken) continue;
      const dist = Math.hypot(this.playerX - u.x, this.playerZ - u.z);
      if (dist < 1.05 && this.playerY < 1.3) {
        this.breakUrn(u);
      }
    }

    const obstacleTimeScale = this.timeSlowTimer > 0 ? 0.42 : 1.0;
    this.updateObstacles(dt, obstacleTimeScale);
    this.updateMonsters(dt, obstacleTimeScale);

    // Exit portal trigger
    if (this.layout && this.portalUnlocked) {
      const ep = gridToWorld(this.layout.exit.r, this.layout.exit.c, this.layout.rows, this.layout.cols, this.layout.cellSize);
      if (Math.hypot(this.playerX - ep.x, this.playerZ - ep.z) < 1.85) this.completeStage();
    }

    this.keyLight.position.set(this.playerX + 20, 34, this.playerZ + 18);
    this.keyLight.target.position.set(this.playerX, 0, this.playerZ);

    this.updateCamera(dt, true);

    this.hudEmitAccum += dt;
    this.minimapEmitAccum += dt;
    if (this.minimapEmitAccum >= 0.085) {
      this.minimapEmitAccum = 0;
      this.updateMinimapCache();
    }
    if (this.hudEmitAccum >= 0.06) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private updateWeather(dt: number): void {
    if (!this.weatherGeo || !this.weatherPoints) return;
    const pos = this.weatherGeo.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const cx = this.playerX;
    const cz = this.playerZ;
    for (let i = 0; i < this.activeWeatherCount; i++) {
      const ix = i * 3;
      if (this.weatherMode === 'snow') {
        arr[ix + 1] -= (2.4 + (i % 5) * 0.35) * dt;
        arr[ix] += Math.sin(this.animTime * 0.8 + i) * 0.8 * dt;
        if (arr[ix + 1] < 0) arr[ix + 1] = 14;
      } else if (this.weatherMode === 'ember') {
        arr[ix + 1] += (2.8 + (i % 4) * 0.5) * dt;
        arr[ix] += Math.cos(this.animTime * 1.4 + i) * 0.9 * dt;
        if (arr[ix + 1] > 14) arr[ix + 1] = 0.2;
      } else if (this.weatherMode === 'spore') {
        arr[ix + 1] += Math.sin(this.animTime * 1.1 + i) * 0.55 * dt;
        arr[ix] += Math.cos(this.animTime * 0.7 + i) * 0.65 * dt;
        arr[ix + 2] += Math.sin(this.animTime * 0.9 + i * 0.5) * 0.65 * dt;
      } else {
        arr[ix] += (1.2 + (i % 3) * 0.4) * dt;
        arr[ix + 1] += Math.sin(this.animTime * 0.6 + i) * 0.22 * dt;
      }
      // Keep weather box wrapped around player
      if (arr[ix] - cx > 26) arr[ix] -= 52;
      else if (arr[ix] - cx < -26) arr[ix] += 52;
      if (arr[ix + 2] - cz > 26) arr[ix + 2] -= 52;
      else if (arr[ix + 2] - cz < -26) arr[ix + 2] += 52;
    }
    pos.needsUpdate = true;
  }

  private updateCompassTarget(): void {
    let targetX = 0;
    let targetZ = 0;
    let hasTarget = false;
    this.compassKind = 'gem';

    if (this.layout && this.portalUnlocked) {
      const ep = gridToWorld(this.layout.exit.r, this.layout.exit.c, this.layout.rows, this.layout.cols, this.layout.cellSize);
      targetX = ep.x;
      targetZ = ep.z;
      hasTarget = true;
      this.compassKind = 'exit';
    } else if (this.layout && this.gemsCollected >= this.layout.gemsRequired) {
      // Point subtly to nearest remaining hidden key once gems are done!
      let bestDist = Infinity;
      for (const k of this.hiddenKeys) {
        if (k.collected) continue;
        const d = Math.hypot(k.x - this.playerX, k.z - this.playerZ);
        if (d < bestDist) {
          bestDist = d;
          targetX = k.x;
          targetZ = k.z;
          hasTarget = true;
          this.compassKind = 'key';
        }
      }
    } else {
      let bestDist = Infinity;
      for (const g of this.gems) {
        if (g.collected) continue;
        const d = Math.hypot(g.x - this.playerX, g.z - this.playerZ);
        if (d < bestDist) {
          bestDist = d;
          targetX = g.x;
          targetZ = g.z;
          hasTarget = true;
          this.compassKind = 'gem';
        }
      }
    }

    if (hasTarget) {
      const targetAngle = Math.atan2(targetX - this.playerX, targetZ - this.playerZ);
      let delta = this.playerYaw - targetAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      this.compassAngleDeg = (delta * 180) / Math.PI;
    } else {
      this.compassAngleDeg = null;
    }
  }

  private hasLineOfSight(x0: number, z0: number, x1: number, z1: number): boolean {
    if (!this.layout) return false;
    const { rows, cols, cellSize, walls } = this.layout;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.ceil(dist / (cellSize * 0.35));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const g = worldToGrid(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, rows, cols, cellSize);
      const r = Math.round(g.r);
      const c = Math.round(g.c);
      if (r < 0 || r >= rows || c < 0 || c >= cols || walls[r][c] === 1) return false;
    }
    return true;
  }

  private findNextCellTowardPlayer(mr: number, mc: number, pr: number, pc: number): { r: number; c: number } | null {
    if (!this.layout) return null;
    const { rows, cols, walls } = this.layout;
    if (mr === pr && mc === pc) return { r: pr, c: pc };

    const cellCount = rows * cols;
    if (this.bfsVisited.length < cellCount) {
      this.bfsVisited = new Uint8Array(cellCount);
      this.bfsParent = new Int16Array(cellCount);
    } else {
      this.bfsVisited.fill(0, 0, cellCount);
    }
    this.bfsParent.fill(-1, 0, cellCount);
    const visited = this.bfsVisited;
    const parent = this.bfsParent;
    const queue = this.bfsQueue;
    queue.length = 0;

    const startIdx = mr * cols + mc;
    const goalIdx = pr * cols + pc;
    queue.push(startIdx);
    visited[startIdx] = 1;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let head = 0;
    let found = false;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const cr = Math.floor(cur / cols);
      const cc = cur % cols;
      for (const [dr, dc] of dirs) {
        const nr = cr + dr;
        const nc = cc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (walls[nr][nc] !== 0) continue;
        const nIdx = nr * cols + nc;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        queue.push(nIdx);
      }
    }
    if (!found) return null;
    let step = goalIdx;
    while (parent[step] !== -1 && parent[step] !== startIdx) step = parent[step];
    return { r: Math.floor(step / cols), c: step % cols };
  }

  private updateMonsters(dt: number, timeScale: number): void {
    if (!this.layout) return;
    const { rows, cols, cellSize, walls } = this.layout;
    let nearestDist = 999;

    for (let mi = 0; mi < this.monsters.length; mi++) {
      const m = this.monsters[mi];
      if (m.roarCooldown > 0) m.roarCooldown -= dt;
      if (m.attackCooldown > 0) m.attackCooldown -= dt;

      const distToPlayer = Math.hypot(this.playerX - m.x, this.playerZ - m.z);
      if (distToPlayer < nearestDist) nearestDist = distToPlayer;

      if (m.stunTimer > 0) {
        m.stunTimer = Math.max(0, m.stunTimer - dt);
        m.chasing = false;
        m.rig.eyeMat.emissive.setHex(0x60a5fa);
        m.rig.eyeMat.emissiveIntensity = 1.2;
        m.rig.body.rotation.x = THREE.MathUtils.damp(m.rig.body.rotation.x, -0.22, 8, dt);
        m.rig.head.rotation.y = Math.sin(this.animTime * 14) * 0.35;
        m.rig.auraRing.visible = false;
        continue;
      }

      m.rig.auraRing.visible = true;
      const sdt = dt * timeScale;
      const seesPlayer = distToPlayer < 22 && this.hasLineOfSight(m.x, m.z, this.playerX, this.playerZ);
      if (seesPlayer && !m.chasing && m.roarCooldown <= 0) {
        m.roarCooldown = 5.5;
        this.sound.playMonsterRoar();
        this.camShake = Math.max(this.camShake, THREE.MathUtils.clamp(0.45 * (1 - distToPlayer / 24), 0.1, 0.42));
        this.spawnShockwave(m.x, 1.4, m.z, 0xe63946, 5.2, 0.55);
      }
      m.chasing = seesPlayer;

      const baseEye = mi === 1 ? 0x2ec4b6 : 0xff2d20;
      if (m.chasing) {
        m.rig.eyeMat.emissive.setHex(baseEye);
        m.rig.eyeMat.emissiveIntensity = 3.8;
        m.rig.monsterLight.intensity = 4.6;
        m.targetX = this.playerX;
        m.targetZ = this.playerZ;
      } else {
        m.rig.eyeMat.emissive.setHex(mi === 1 ? 0x14b8a6 : 0xf97316);
        m.rig.eyeMat.emissiveIntensity = 2.4;
        m.rig.monsterLight.intensity = 3.0;
        m.repathTimer -= dt;
        if (m.repathTimer <= 0) {
          m.repathTimer = 0.24;
          const mg = worldToGrid(m.x, m.z, rows, cols, cellSize);
          const pg = worldToGrid(this.playerX, this.playerZ, rows, cols, cellSize);
          const nextCell = this.findNextCellTowardPlayer(
            THREE.MathUtils.clamp(Math.round(mg.r), 1, rows - 2),
            THREE.MathUtils.clamp(Math.round(mg.c), 1, cols - 2),
            THREE.MathUtils.clamp(Math.round(pg.r), 1, rows - 2),
            THREE.MathUtils.clamp(Math.round(pg.c), 1, cols - 2)
          );
          if (nextCell) {
            const wp = gridToWorld(nextCell.r, nextCell.c, rows, cols, cellSize);
            m.targetX = wp.x;
            m.targetZ = wp.z;
          }
        }
      }

      const moveSpeed = m.chasing ? m.chaseSpeed : m.baseSpeed;
      const tx = m.targetX - m.x;
      const tz = m.targetZ - m.z;
      const tDist = Math.hypot(tx, tz);
      if (tDist > 0.1) {
        const vx = (tx / tDist) * moveSpeed;
        const vz = (tz / tDist) * moveSpeed;
        m.x += vx * sdt;
        m.z += vz * sdt;
        const desiredYaw = Math.atan2(vx, vz);
        let diff = desiredYaw - m.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        m.yaw += diff * (1 - Math.exp(-11 * dt));
      }

      // Slide cleanly against walls
      const half = cellSize * 0.5;
      const mg = worldToGrid(m.x, m.z, rows, cols, cellSize);
      for (let row = Math.max(0, Math.floor(mg.r) - 1); row <= Math.min(rows - 1, Math.ceil(mg.r) + 1); row++) {
        for (let col = Math.max(0, Math.floor(mg.c) - 1); col <= Math.min(cols - 1, Math.ceil(mg.c) + 1); col++) {
          if (walls[row][col] !== 1) continue;
          const wc = gridToWorld(row, col, rows, cols, cellSize);
          const cx = THREE.MathUtils.clamp(m.x, wc.x - half, wc.x + half);
          const cz = THREE.MathUtils.clamp(m.z, wc.z - half, wc.z + half);
          const ox = m.x - cx;
          const oz = m.z - cz;
          const dSq = ox * ox + oz * oz;
          if (dSq < m.radius * m.radius) {
            const d = Math.sqrt(dSq) || 0.001;
            m.x += (ox / d) * (m.radius - d);
            m.z += (oz / d) * (m.radius - d);
          }
        }
      }

      // Stride animation + seismic footsteps
      m.stridePhase += dt * (m.chasing ? 11.4 : 7.8) * timeScale;
      const legSwing = Math.sin(m.stridePhase);
      const stepSign = legSwing >= 0 ? 1 : -1;
      if (stepSign !== m.lastStepSign) {
        m.lastStepSign = stepSign;
        if (distToPlayer < 24) {
          const prox = 1 - distToPlayer / 24;
          this.sound.playMonsterStep(prox * prox * 1.15);
          this.camShake = Math.max(this.camShake, prox * prox * 0.24);
        }
      }
      m.rig.group.position.set(m.x, 0, m.z);
      m.rig.group.rotation.y = m.yaw;
      m.rig.body.position.y = Math.abs(Math.cos(m.stridePhase)) * 0.22;
      m.rig.body.rotation.x = THREE.MathUtils.damp(m.rig.body.rotation.x, m.chasing ? 0.26 : 0.1, 8, dt);
      m.rig.leftLeg.rotation.x = legSwing * 0.65;
      m.rig.rightLeg.rotation.x = -legSwing * 0.65;
      m.rig.leftArm.rotation.x = -legSwing * (m.chasing ? 0.9 : 0.55) - (m.chasing ? 0.45 : 0);
      m.rig.rightArm.rotation.x = legSwing * (m.chasing ? 0.9 : 0.55) - (m.chasing ? 0.45 : 0);
      m.rig.head.rotation.y = Math.sin(m.stridePhase * 0.5) * 0.12;
      m.rig.auraRing.rotation.z += dt * (m.chasing ? 3.2 : 1.1);

      if (m.attackCooldown <= 0 && distToPlayer < 1.65) {
        m.attackCooldown = 1.25;
        const hadShield = this.hasShield;
        this.damagePlayer(m.x, m.z, true);
        if (hadShield) {
          m.stunTimer = 2.8;
          m.chasing = false;
        }
      }
    }

    this.monsterDistance = nearestDist;
  }

  private updateAmbientProps(dt: number): void {
    for (const g of this.gems) {
      if (g.collected) continue;
      const bob = Math.sin(this.animTime * 2.6 + g.bobOffset) * 0.2;
      g.rig.crystal.position.y = 1.25 + bob;
      g.rig.crystal.rotation.y += dt * 1.7;
      g.rig.ringA.position.y = 1.25 + bob;
      g.rig.ringA.rotation.z += dt * 1.8;
      if (g.rig.ringB) {
        g.rig.ringB.position.y = 1.25 + bob;
        g.rig.ringB.rotation.y -= dt * 2.1;
      }
      g.rig.glowSprite.position.y = 1.25 + bob;
    }

    for (const k of this.hiddenKeys) {
      if (k.collected) continue;
      k.rig.keyBody.position.y = 1.05 + Math.sin(this.animTime * 3.1 + k.bobOffset) * 0.18;
      k.rig.keyBody.rotation.y += dt * 2.2;
      const s = 0.92 + Math.sin(this.animTime * 3.8 + k.bobOffset) * 0.1;
      k.rig.halo.scale.set(s, s, 1);
    }

    if (this.exitRig) {
      const spin = this.portalUnlocked ? 2.1 : 0.45;
      this.exitRig.ringOuter.rotation.z += dt * spin;
      this.exitRig.ringInner.rotation.x += dt * spin * 1.3;
      this.exitRig.ringInner.rotation.y += dt * spin * 0.7;
      if (this.portalUnlocked) {
        this.exitRig.vortexMat.color.setHex(0x2ec4b6);
        this.exitRig.vortexMat.emissive.setHex(0x14b8a6);
        this.exitRig.vortexMat.emissiveIntensity = 1.45 + Math.sin(this.animTime * 4.5) * 0.35;
        this.exitRig.vortexMat.opacity = 0.8;
        this.exitRig.beaconMat.color.setHex(0x2ec4b6);
        this.exitRig.beaconMat.opacity = 0.22 + Math.sin(this.animTime * 3.2) * 0.05;
        this.exitRig.portalLight.color.setHex(0x2ec4b6);
        this.exitRig.portalLight.intensity = 4.8;
      } else {
        this.exitRig.vortexMat.color.setHex(0x475569);
        this.exitRig.vortexMat.emissive.setHex(0x78350f);
        this.exitRig.vortexMat.emissiveIntensity = 0.35;
        this.exitRig.vortexMat.opacity = 0.38;
        this.exitRig.beaconMat.color.setHex(0xf59e0b);
        this.exitRig.beaconMat.opacity = 0.08;
        this.exitRig.portalLight.color.setHex(0xf59e0b);
        this.exitRig.portalLight.intensity = 1.8;
      }
    }

    for (const b of this.braziers) {
      const f = 0.88 + Math.sin(this.animTime * 9.5 + b.phase) * 0.16;
      b.flame.scale.set(f, f * 1.12, f);
    }
  }

  private updateObstacles(dt: number, timeScale: number): void {
    const sdt = dt * timeScale;
    const playing = this.phase === 'playing';

    // Rolling Physics Boulders (true sphere roll angle + elastic dead-end bounce!)
    for (const b of this.boulders) {
      const vx = b.axis === 'x' ? b.dir * b.speed : 0;
      const vz = b.axis === 'z' ? b.dir * b.speed : 0;
      b.x += vx * sdt;
      b.z += vz * sdt;
      const minX = Math.min(b.startX, b.endX);
      const maxX = Math.max(b.startX, b.endX);
      const minZ = Math.min(b.startZ, b.endZ);
      const maxZ = Math.max(b.startZ, b.endZ);

      let bounced = false;
      if (b.axis === 'x') {
        if (b.x > maxX) { b.x = maxX; b.dir = -1; bounced = true; }
        else if (b.x < minX) { b.x = minX; b.dir = 1; bounced = true; }
      } else {
        if (b.z > maxZ) { b.z = maxZ; b.dir = -1; bounced = true; }
        else if (b.z < minZ) { b.z = minZ; b.dir = 1; bounced = true; }
      }

      if (bounced && playing) {
        const dPlayer = Math.hypot(this.playerX - b.x, this.playerZ - b.z);
        if (dPlayer < 22) {
          const v = 1 - dPlayer / 22;
          this.sound.playBoulderBounce(v * v);
          this.camShake = Math.max(this.camShake, v * v * 0.25);
        }
        this.spawnParticles(b.x, 0.8, b.z, 10, 0xc2b29b, 4.0, 2.8, 0.75, 10.0, 0.3);
      }

      // True rolling angular velocity omega = v / r
      b.rollAngle += (b.speed * sdt * b.dir) / 1.12;
      b.rig.group.position.set(b.x, 0, b.z);
      if (b.axis === 'x') b.rig.sphere.rotation.z = -b.rollAngle;
      else b.rig.sphere.rotation.x = b.rollAngle;

      if (playing && Math.hypot(this.playerX - b.x, this.playerZ - b.z) < 1.52 && this.playerY < 1.95) {
        this.damagePlayer(b.x, b.z, true);
      }
    }

    // Swinging Pendulums
    for (const p of this.pendulums) {
      p.phase += sdt * p.speed;
      p.angle = Math.sin(p.phase) * 0.82;
      p.rig.pivot.rotation.x = p.angle;
      p.rig.pivot.updateMatrixWorld(true);
      p.worldBladePos.copy(p.rig.bladeTipLocal).applyMatrix4(p.rig.pivot.matrixWorld);

      if (playing && this.playerY < 1.95) {
        const dx = this.playerX - p.worldBladePos.x;
        const dz = this.playerZ - p.worldBladePos.z;
        const dy = this.playerY + 0.7 - p.worldBladePos.y;
        if (Math.hypot(dx, dz) < 0.94 && Math.abs(dy) < 0.95) {
          this.damagePlayer(p.worldBladePos.x, p.worldBladePos.z, false);
        }
      }
    }

    // Spike Grates
    for (const s of this.spikes) {
      s.phase = (s.phase + sdt) % s.cycle;
      const ratio = s.phase / s.cycle;
      if (ratio < 0.46) {
        s.extended = 0;
        s.telegraphing = false;
        s.telegraphedThisCycle = false;
        s.rig.telegraphMat.emissiveIntensity = 0.08;
      } else if (ratio < 0.64) {
        s.telegraphing = true;
        const prog = (ratio - 0.46) / 0.18;
        s.extended = 0.14 * prog;
        s.rig.telegraphMat.emissiveIntensity = 0.45 + prog * 1.9;
        if (!s.telegraphedThisCycle && playing && Math.hypot(this.playerX - s.x, this.playerZ - s.z) < 8) {
          this.sound.playSpikeTelegraph();
          s.telegraphedThisCycle = true;
        }
      } else if (ratio < 0.88) {
        s.extended = THREE.MathUtils.lerp(0.14, 1.0, Math.min(1, (ratio - 0.64) / 0.06));
        s.telegraphing = false;
        s.rig.telegraphMat.emissiveIntensity = 1.6;
      } else {
        const prog = (ratio - 0.88) / 0.12;
        s.extended = 1.0 - prog;
        s.rig.telegraphMat.emissiveIntensity = 0.6 * (1 - prog);
      }
      s.rig.spikeGroup.position.y = THREE.MathUtils.lerp(-1.12, 0.05, s.extended);
      if (playing && s.extended > 0.48 && this.playerY < 0.72) {
        if (Math.abs(this.playerX - s.x) < 1.05 && Math.abs(this.playerZ - s.z) < 1.05) {
          this.damagePlayer(s.x, s.z, false);
        }
      }
    }

    // Sentinels
    for (const sn of this.sentinels) {
      if (sn.stunTimer > 0) {
        sn.stunTimer -= dt;
        sn.rig.eyeMat.emissive.setHex(0x60a5fa);
        sn.rig.eyeMat.emissiveIntensity = 0.8;
        sn.rig.shell.rotation.y += dt * 4.5;
        sn.rig.collar.rotation.z -= dt * 3.0;
        sn.rig.warningRing.visible = false;
        continue;
      }
      sn.rig.eyeMat.emissive.setHex(0xe63946);
      sn.rig.eyeMat.emissiveIntensity = 2.2;
      sn.rig.warningRing.visible = true;
      const segLen = Math.max(0.5, Math.hypot(sn.endX - sn.startX, sn.endZ - sn.startZ));
      sn.t += (sn.dir * sn.speed * sdt) / segLen;
      if (sn.t >= 1) { sn.t = 1; sn.dir = -1; }
      else if (sn.t <= 0) { sn.t = 0; sn.dir = 1; }
      sn.x = THREE.MathUtils.lerp(sn.startX, sn.endX, sn.t);
      sn.z = THREE.MathUtils.lerp(sn.startZ, sn.endZ, sn.t);
      sn.rig.group.position.set(sn.x, 0, sn.z);
      sn.rig.shell.position.y = 1.05 + Math.sin(this.animTime * 4.2 + segLen) * 0.12;
      sn.rig.shell.rotation.y = Math.atan2((sn.endX - sn.startX) * sn.dir, (sn.endZ - sn.startZ) * sn.dir);
      sn.rig.collar.rotation.z += sdt * 2.4;

      if (playing && Math.hypot(this.playerX - sn.x, this.playerZ - sn.z) < 1.15 && this.playerY < 1.95) {
        this.damagePlayer(sn.x, sn.z, false);
      }
    }
  }

  private updateParticles(dt: number): void {
    let anyChange = false;
    for (let i = 0; i < this.MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChange = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.08 && p.vel.y < 0) {
        p.pos.y = 0.08;
        p.vel.y *= -p.restitution;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
      }
      p.angle += p.rotSpeed * dt;
      const t = 1 - p.life / p.maxLife;
      const s = p.size * Math.max(0.01, t);
      _quat.setFromEuler(_euler.set(p.angle, p.angle * 0.7, 0));
      _v2.set(s, s, s);
      _mat4.compose(p.pos, _quat, _v2);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyChange) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateShockwaves(dt: number): void {
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.duration) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = sw.age / sw.duration;
      const scale = 0.25 + (1 - Math.pow(1 - p, 3)) * sw.maxScale;
      sw.mesh.scale.set(scale, scale, scale);
      sw.mat.opacity = (1 - p) * 0.88;
    }
  }

  private updateCamera(dt: number, applyFovKick: boolean): void {
    const moveSpd = Math.hypot(this.playerVx, this.playerVz);
    const bobAmp = this.grounded && moveSpd > 1.2 ? THREE.MathUtils.clamp(moveSpd / 12, 0.25, 1.0) * 0.085 : 0;
    const bobY = Math.sin(this.headBobPhase) * bobAmp;
    const bobX = Math.cos(this.headBobPhase * 0.5) * bobAmp * 0.45;

    let sx = 0;
    let sy = 0;
    if (this.camShake > 0.004) {
      sx = (Math.random() - 0.5) * this.camShake * 0.65;
      sy = (Math.random() - 0.5) * this.camShake * 0.65;
      this.camShake = THREE.MathUtils.damp(this.camShake, 0, 10.5, dt);
    } else {
      this.camShake = 0;
    }

    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);
    this.camera.position.set(
      this.playerX + rightX * bobX + sx,
      this.playerY + 1.68 + bobY - this.landDip + sy,
      this.playerZ + rightZ * bobX
    );

    const strafeVel = this.playerVx * rightX + this.playerVz * rightZ;
    const targetRoll = THREE.MathUtils.clamp(-strafeVel * 0.0038, -0.055, 0.055);
    this.camera.rotation.set(this.camPitch + sy * 0.08, this.camYaw + sx * 0.08, targetRoll, 'YXZ');

    const sprinting = this.speedBoostTimer > 0 || this.dashTimer > 0;
    const targetFov = applyFovKick ? (this.dashTimer > 0 ? 89 : sprinting ? 83 : moveSpd > 8 ? 76 : 72) : 72;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 9.0, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateMinimapCache(): void {
    if (!this.layout) return;
    const { rows, cols, cellSize, walls, exit } = this.layout;
    const pg = worldToGrid(this.playerX, this.playerZ, rows, cols, cellSize);
    this.cachedMinimap = {
      rows,
      cols,
      walls,
      playerX: pg.c,
      playerZ: pg.r,
      playerYaw: this.playerYaw,
      exitX: exit.c,
      exitZ: exit.r,
      portalUnlocked: this.portalUnlocked,
      gems: this.gems.map((g) => {
        const gg = worldToGrid(g.x, g.z, rows, cols, cellSize);
        return { x: gg.c, z: gg.r, type: g.type, collected: g.collected };
      }),
      keys: this.hiddenKeys.map((k) => {
        const kg = worldToGrid(k.x, k.z, rows, cols, cellSize);
        return { x: kg.c, z: kg.r, collected: k.collected, revealed: k.revealed };
      }),
      sentinels: this.sentinels.map((s) => {
        const sg = worldToGrid(s.x, s.z, rows, cols, cellSize);
        return { x: sg.c, z: sg.r, stunned: s.stunTimer > 0 };
      }),
      monsters: this.monsters.map((m) => {
        const mg = worldToGrid(m.x, m.z, rows, cols, cellSize);
        return { x: mg.c, z: mg.r, stunned: m.stunTimer > 0, chasing: m.chasing };
      }),
      boulders: this.boulders.map((b) => {
        const bg = worldToGrid(b.x, b.z, rows, cols, cellSize);
        return { x: bg.c, z: bg.r };
      }),
    };
  }

  private emitHud(force: boolean): void {
    if (this.disposed) return;
    const activeEffects: ActiveEffectInfo[] = [];
    if (this.speedBoostTimer > 0) {
      activeEffects.push({ type: 'emerald', label: 'Speed Surge', remaining: this.speedBoostTimer, duration: this.SPEED_BOOST_DURATION, color: GEM_META.emerald.css });
    }
    if (this.timeSlowTimer > 0) {
      activeEffects.push({ type: 'amber', label: 'Time Slow', remaining: this.timeSlowTimer, duration: this.TIME_SLOW_DURATION, color: GEM_META.amber.css });
    }
    if (this.rubyNovaTimer > 0) {
      activeEffects.push({ type: 'ruby', label: 'Nova Pulse', remaining: this.rubyNovaTimer, duration: this.RUBY_NOVA_DURATION, color: GEM_META.ruby.css });
    }
    if (force) this.updateMinimapCache();

    const theme = this.layout?.theme ?? MAP_THEMES[0];
    this.onHudUpdate({
      phase: this.phase,
      stage: this.stage,
      mapId: theme.id,
      mapName: theme.name,
      mapDifficulty: theme.difficulty,
      skinId: this.skinId,
      fpsTarget: this.fpsTarget,
      isMobileDevice: this.isMobileDevice,
      score: this.score,
      bestScore: this.bestScore,
      bestStage: this.bestStage,
      timeElapsed: this.timeElapsed,
      hp: this.hp,
      maxHp: this.maxHp,
      hasShield: this.hasShield,
      gemsCollected: this.gemsCollected,
      gemsRequired: this.layout?.gemsRequired ?? 6,
      gemsTotal: this.layout?.gems.length ?? 6,
      keysCollected: this.keysCollected,
      keysRequired: this.layout?.keysRequired ?? 2,
      portalUnlocked: this.portalUnlocked,
      combo: this.combo,
      comboTimer: this.combo > 0 ? this.comboTimer / this.COMBO_WINDOW : 0,
      dashCooldownRatio: 1 - this.dashCooldown / this.DASH_COOLDOWN_MAX,
      airJumpReady: this.airJumpReady,
      muted: this.sound.isMuted(),
      contextLost: this.contextLost,
      pointerLocked: this.pointerLocked,
      compassAngleDeg: this.compassAngleDeg,
      compassKind: this.compassKind,
      monsterDistance: this.monsterDistance,
      monsterChasing: this.monsters.some((m) => m.chasing),
      monsterStunned: this.monsters.length > 0 && this.monsters.every((m) => m.stunTimer > 0),
      monsterCount: this.monsters.length,
      screenFlash: this.screenFlashOpacity > 0.01 ? { color: this.screenFlashColor, opacity: this.screenFlashOpacity } : null,
      activeEffects,
      lastEffectToast: this.lastEffectToast,
      stageBonus: this.stageBonus,
      totalGemsRun: this.totalGemsRun,
      totalKeysRun: this.totalKeysRun,
      urnsBroken: this.urnsBroken,
      damageTakenStage: this.damageTakenStage,
      minimap: this.cachedMinimap,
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

    // Frame-rate target pacing (mobile 60 FPS / laptop 120 FPS / battery 30 FPS)
    // Apply -1.4ms jitter tolerance so native 60Hz/120Hz displays never skip down a tier
    if (!this.isSoftwareGl) {
      const targetIntervalMs = 1000 / this.fpsTarget - 1.4;
      const sinceLastRender = now - this.lastRenderTime;
      if (sinceLastRender < targetIntervalMs) {
        this.scheduleNextFrame();
        return;
      }
      this.lastRenderTime = now;

      // Adaptive dynamic resolution scaler keeps mobile glued at 60 FPS & laptops smooth toward 120 FPS
      if (this.phase === 'playing' && !this.contextLost && sinceLastRender < 120) {
        this.emaFrameMs = this.emaFrameMs * 0.9 + sinceLastRender * 0.1;
        this.scaleCheckAccum += sinceLastRender;
        if (this.scaleCheckAccum >= 950) {
          this.scaleCheckAccum = 0;
          const budgetMs = 1000 / this.fpsTarget;
          if (this.emaFrameMs > budgetMs * 1.24 && this.dynamicScale > 0.72) {
            this.dynamicScale = Math.max(0.72, Number((this.dynamicScale - 0.08).toFixed(2)));
            this.renderer.setPixelRatio(Math.max(0.7, this.getBasePixelRatio() * this.dynamicScale));
          } else if (this.emaFrameMs < budgetMs * 0.92 && this.dynamicScale < 1.0) {
            this.dynamicScale = Math.min(1.0, Number((this.dynamicScale + 0.05).toFixed(2)));
            this.renderer.setPixelRatio(Math.max(0.7, this.getBasePixelRatio() * this.dynamicScale));
          }
        }
      }
    }

    const dt = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0.001), 0.05);
    this.lastFrameTime = now;

    if (!this.contextLost) {
      this.stepSimulation(dt);
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.releasePointerLock();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.clearLevel();
    this.textures.dispose();
    if (this.skyTex) this.skyTex.dispose();
    if (this.skyMat) this.skyMat.dispose();
    if (this.weatherGeo) this.weatherGeo.dispose();
    if (this.weatherMat) this.weatherMat.dispose();
    this.pmremGenerator.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
