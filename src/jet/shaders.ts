import * as THREE from 'three';

/**
 * 1. Physical Atmospheric Scattering Sky Dome (Rayleigh + Mie corona + horizon haze)
 */
export function createAtmosphereMaterial(sunDir: THREE.Vector3, horizonHex: string, zenithHex: string, sunHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uHorizon: { value: new THREE.Color(horizonHex) },
      uZenith: { value: new THREE.Color(zenithHex) },
      uSunColor: { value: new THREE.Color(sunHex) },
      uRayleighScale: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      uniform vec3 uSunColor;
      uniform float uRayleighScale;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = clamp(dir.y, -0.25, 1.0);
        float h = pow(1.0 - clamp(elev, 0.0, 1.0), 3.1);

        // Rayleigh gradient sky
        vec3 sky = mix(uZenith, uHorizon, h * 0.92 * min(uRayleighScale, 1.25));

        // Mie forward scattering aureole around the solar disk
        float mu = max(dot(dir, normalize(uSunDir)), 0.0);
        float mieGlow = pow(mu, 10.0) * 0.42 + pow(mu, 96.0) * 0.85;
        float sunDisk = smoothstep(0.9982, 0.9994, mu);

        // Horizon atmospheric optical depth band
        float horizonBand = exp(-abs(dir.y) * 9.5);
        vec3 scatter = uSunColor * (mieGlow + horizonBand * 0.25 * (0.4 + 0.6 * mu));

        // Below horizon bounce haze
        vec3 groundFade = mix(uHorizon * 0.62, sky, smoothstep(-0.18, 0.04, dir.y));
        vec3 color = groundFade + scatter + uSunColor * sunDisk * 3.8;

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

/**
 * 2. Volumetric FBM Cloud Deck Shader (layered atmospheric ray-like density & silver lining)
 */
export function createVolumetricCloudDeckMaterial(sunDir: THREE.Vector3, cloudHex: number, horizonHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uCloudColor: { value: new THREE.Color(cloudHex) },
      uShadowColor: { value: new THREE.Color(horizonHex).multiplyScalar(0.55) },
      uOpacity: { value: 0.72 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uCloudColor;
      uniform vec3 uShadowColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = (vUv - 0.5) * 2.0;
        float radial = 1.0 - smoothstep(0.35, 0.98, length(uv));
        if (radial < 0.01) discard;

        vec2 p = vWorldPos.xz * 0.0018 + vec2(uTime * 0.008, uTime * 0.004);
        float d = fbm(p);
        float dLit = fbm(p + uSunDir.xz * 0.14);

        float cloud = smoothstep(0.43, 0.72, d);
        if (cloud < 0.01) discard;

        // Volumetric self-shadowing + Mie silver-lining toward sun
        float densityDiff = clamp((d - dLit) * 2.8 + 0.55, 0.0, 1.0);
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float forward = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 5.0);

        vec3 col = mix(uShadowColor, uCloudColor * 1.12, densityDiff);
        col += uCloudColor * forward * 0.52 * (1.0 - cloud * 0.5);

        gl_FragColor = vec4(col, cloud * radial * uOpacity);
      }
    `,
  });
}

/**
 * 3. Volumetric Afterburner Mach-Diamond Plasma Cone Shader
 */
export function createAfterburnerMaterial(innerHex: number, outerHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uInnerColor: { value: new THREE.Color(innerHex) },
      uOuterColor: { value: new THREE.Color(outerHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        // vUv.y: 1.0 at nozzle exit, 0.0 at tail tip
        float along = 1.0 - vUv.y;
        float core = pow(max(abs(dot(vNormal, vViewDir)), 0.0), 0.7);
        // Supersonic shock diamonds oscillating along exhaust axis
        float diamonds = 0.65 + 0.55 * sin(along * 26.0 - uTime * 36.0);
        float flicker = 0.88 + 0.12 * sin(uTime * 54.0 + along * 11.0);
        float fade = pow(1.0 - along, 1.45) * smoothstep(0.0, 0.12, along + 0.08);
        vec3 col = mix(uOuterColor, uInnerColor, pow(1.0 - along, 1.8) * diamonds);
        float alpha = core * fade * flicker * (0.45 + 0.85 * uIntensity);
        gl_FragColor = vec4(col * (1.2 + uIntensity * 1.4), clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * 4. True Motion Blur + Cinematic Color Grading + Chromatic Aberration ShaderPass
 */
export const MotionBlurColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
    uChromaAmount: { value: 0.0 },
    uGradeTint: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.12 },
    uVignette: { value: 0.28 },
    uFlashColor: { value: new THREE.Color(0xffffff) },
    uFlashAmount: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uChromaAmount;
    uniform vec3 uGradeTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform vec3 uFlashColor;
    uniform float uFlashAmount;
    varying vec2 vUv;

    void main() {
      vec2 center = vec2(0.5);
      vec2 dir = vUv - center;
      float dist = length(dir);

      // Radial velocity-based directional motion blur (concentrated near edges for clean targeting center!)
      vec3 acc = vec3(0.0);
      float blurAmp = uBlurStrength * smoothstep(0.14, 0.72, dist);
      if (blurAmp > 0.001) {
        const float SAMPLES = 7.0;
        for (float i = 0.0; i < SAMPLES; i++) {
          float t = (i / (SAMPLES - 1.0)) * blurAmp;
          vec2 suv = vUv - dir * t;
          acc += texture2D(tDiffuse, suv).rgb;
        }
        acc /= SAMPLES;
      } else {
        acc = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle chromatic aberration at supersonic afterburner speeds
      if (uChromaAmount > 0.0002) {
        float ca = uChromaAmount * dist;
        float r = texture2D(tDiffuse, vUv - dir * ca).r;
        float b = texture2D(tDiffuse, vUv + dir * ca).b;
        acc.r = mix(acc.r, r, 0.55);
        acc.b = mix(acc.b, b, 0.55);
      }

      // Split-tone cinematic Color Grading (contrast + saturation + biome tint)
      vec3 col = (acc - 0.5) * uContrast + 0.5;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uSaturation);
      col *= uGradeTint;

      // Subtle lens vignette + hit/explosion flash blend
      float vig = 1.0 - smoothstep(0.46, 0.98, dist) * uVignette;
      col *= vig;
      col = mix(col, uFlashColor, uFlashAmount);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
