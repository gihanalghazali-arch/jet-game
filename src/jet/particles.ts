import * as THREE from 'three';

/**
 * GPU-Driven GLSL Particle System (vertex-shader kinematics, zero per-particle CPU loop!)
 * Supports explosions, missile smoke, afterburner sparks, muzzle flashes, and decoy flares.
 */
export class GpuParticleSystem {
  public readonly points: THREE.Points;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private readonly maxParticles: number;
  private cursor = 0;

  private posAttr: THREE.BufferAttribute;
  private velAttr: THREE.BufferAttribute;
  private metaAttr: THREE.BufferAttribute; // [birthTime, life, sizeStart, sizeEnd]
  private colStartAttr: THREE.BufferAttribute;
  private colEndAttr: THREE.BufferAttribute;
  private time = 0;

  constructor(maxParticles: number, softTex: THREE.CanvasTexture) {
    this.maxParticles = maxParticles;
    const positions = new Float32Array(maxParticles * 3);
    const velocities = new Float32Array(maxParticles * 3);
    const metas = new Float32Array(maxParticles * 4);
    const colStarts = new Float32Array(maxParticles * 3);
    const colEnds = new Float32Array(maxParticles * 3);

    // Park all particles far expired initially
    for (let i = 0; i < maxParticles; i++) {
      metas[i * 4] = -1000;
      metas[i * 4 + 1] = 0.01;
    }

    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.velAttr = new THREE.BufferAttribute(velocities, 3);
    this.metaAttr = new THREE.BufferAttribute(metas, 4);
    this.colStartAttr = new THREE.BufferAttribute(colStarts, 3);
    this.colEndAttr = new THREE.BufferAttribute(colEnds, 3);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aVel', this.velAttr);
    this.geo.setAttribute('aMeta', this.metaAttr);
    this.geo.setAttribute('aColorStart', this.colStartAttr);
    this.geo.setAttribute('aColorEnd', this.colEndAttr);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: softTex },
        uScale: { value: 380.0 },
      },
      vertexShader: `
        attribute vec3 aVel;
        attribute vec4 aMeta; // x=birth, y=life, z=sizeStart, w=sizeEnd
        attribute vec3 aColorStart;
        attribute vec3 aColorEnd;
        uniform float uTime;
        uniform float uScale;
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          float age = uTime - aMeta.x;
          float life = max(aMeta.y, 0.001);
          float t = age / life;
          if (t < 0.0 || t > 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vAlpha = 0.0;
            vColor = vec3(0.0);
            return;
          }

          // GPU ballistic integration + air drag
          float drag = 1.0 - exp(-age * 1.6);
          vec3 p = position + aVel * (drag * 0.625) + vec3(0.0, -4.5 * age * age * 0.15, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float sz = mix(aMeta.z, aMeta.w, t);
          gl_PointSize = clamp(sz * (uScale / max(-mv.z, 1.0)), 1.0, 128.0);
          vAlpha = sin(clamp(t, 0.0, 1.0) * 3.14159) * (1.0 - t * 0.35);
          vColor = mix(aColorStart, aColorEnd, smoothstep(0.0, 0.85, t));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * tex.rgb, a);
        }
      `,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
  }

  public update(t: number, viewportHeight: number): void {
    this.time = t;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uScale.value = Math.max(220, viewportHeight * 0.65);
  }

  public emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    sizeStart: number,
    sizeEnd: number,
    r0: number,
    g0: number,
    b0: number,
    r1: number,
    g1: number,
    b1: number
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxParticles;

    const p = this.posAttr.array as Float32Array;
    const v = this.velAttr.array as Float32Array;
    const m = this.metaAttr.array as Float32Array;
    const c0 = this.colStartAttr.array as Float32Array;
    const c1 = this.colEndAttr.array as Float32Array;

    const i3 = i * 3;
    const i4 = i * 4;
    p[i3] = x; p[i3 + 1] = y; p[i3 + 2] = z;
    v[i3] = vx; v[i3 + 1] = vy; v[i3 + 2] = vz;
    m[i4] = this.time; m[i4 + 1] = life; m[i4 + 2] = sizeStart; m[i4 + 3] = sizeEnd;
    c0[i3] = r0; c0[i3 + 1] = g0; c0[i3 + 2] = b0;
    c1[i3] = r1; c1[i3 + 1] = g1; c1[i3 + 2] = b1;

    this.posAttr.needsUpdate = true;
    this.velAttr.needsUpdate = true;
    this.metaAttr.needsUpdate = true;
    this.colStartAttr.needsUpdate = true;
    this.colEndAttr.needsUpdate = true;
  }

  public burstExplosion(x: number, y: number, z: number, count = 48, scale = 1.0): void {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = (14 + Math.random() * 68) * scale;
      const vx = Math.sin(phi) * Math.cos(theta) * spd;
      const vy = Math.cos(phi) * spd * 0.85 + 6;
      const vz = Math.sin(phi) * Math.sin(theta) * spd;
      const isHot = i % 3 !== 0;
      this.emit(
        x, y, z,
        vx, vy, vz,
        0.55 + Math.random() * 0.95,
        (isHot ? 9 : 14) * scale,
        (isHot ? 26 : 38) * scale,
        1.0, isHot ? 0.92 : 0.45, isHot ? 0.55 : 0.15,
        isHot ? 0.9 : 0.25, isHot ? 0.25 : 0.22, isHot ? 0.05 : 0.2
      );
    }
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
