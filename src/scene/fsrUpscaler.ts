import * as THREE from 'three';

/**
 * Official AMD FidelityFX Super Resolution (FSR 1.0) quality presets:
 * - ultra:       1.3x upscale (77% render scale)
 * - quality:     1.5x upscale (67% render scale)
 * - balanced:    1.7x upscale (59% render scale)
 * - performance: 2.0x upscale (50% render scale)
 * - off:         1.0x native rendering (bypass FSR)
 */
export type FsrMode = 'off' | 'ultra' | 'quality' | 'balanced' | 'performance';

export const FSR_SCALE_MAP: Record<FsrMode, number> = {
  off: 1.0,
  ultra: 0.77,
  quality: 0.67,
  balanced: 0.59,
  performance: 0.5,
};

export const FSR_LABEL_MAP: Record<FsrMode, string> = {
  off: 'FSR 關',
  ultra: 'FSR 極致',
  quality: 'FSR 品質',
  balanced: 'FSR 平衡',
  performance: 'FSR 效能',
};

export const FSR_MODE_CYCLE: FsrMode[] = [
  'off',
  'quality',
  'balanced',
  'performance',
  'ultra',
];

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Pass 1: FSR 1.0 EASU (Edge-Adaptive Spatial Upsampling)
 * 12-tap directional Lanczos-2 edge-aware spatial upscaler with anti-ringing min/max clamp.
 */
const FSR_EASU_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex;
  uniform vec2 uInputSize;
  uniform vec2 uInvInputSize;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec2 pp = vUv * uInputSize - 0.5;
    vec2 fp = floor(pp);
    vec2 f = pp - fp;
    vec2 p0 = (fp + 0.5) * uInvInputSize;
    vec2 dx = vec2(uInvInputSize.x, 0.0);
    vec2 dy = vec2(0.0, uInvInputSize.y);

    // 12-tap EASU neighborhood (inner 2x2 quad + 8 directional outer taps)
    vec3 b = texture2D(uTex, p0 - dy).rgb;
    vec3 c = texture2D(uTex, p0 + dx - dy).rgb;
    vec3 e = texture2D(uTex, p0 - dx).rgb;
    vec3 f0 = texture2D(uTex, p0).rgb;
    vec3 g = texture2D(uTex, p0 + dx).rgb;
    vec3 h = texture2D(uTex, p0 + 2.0 * dx).rgb;
    vec3 i = texture2D(uTex, p0 - dx + dy).rgb;
    vec3 j = texture2D(uTex, p0 + dy).rgb;
    vec3 k = texture2D(uTex, p0 + dx + dy).rgb;
    vec3 l = texture2D(uTex, p0 + 2.0 * dx + dy).rgb;
    vec3 n = texture2D(uTex, p0 + 2.0 * dy).rgb;
    vec3 o = texture2D(uTex, p0 + dx + 2.0 * dy).rgb;

    // Anti-ringing bounds from the 4 nearest bilinear taps
    vec3 min4 = min(min(f0, g), min(j, k));
    vec3 max4 = max(max(f0, g), max(j, k));

    // Estimate local edge direction & anisotropy across the 2x2 quad
    float lB = luma(b); float lC = luma(c);
    float lE = luma(e); float lF = luma(f0); float lG = luma(g); float lH = luma(h);
    float lI = luma(i); float lJ = luma(j); float lK = luma(k); float lL = luma(l);
    float lN = luma(n); float lO = luma(o);

    float gradX = (lG - lE) * (1.0 - f.x) * (1.0 - f.y)
                + (lH - lF) * f.x * (1.0 - f.y)
                + (lK - lI) * (1.0 - f.x) * f.y
                + (lL - lJ) * f.x * f.y;
    float gradY = (lJ - lB) * (1.0 - f.x) * (1.0 - f.y)
                + (lK - lC) * f.x * (1.0 - f.y)
                + (lN - lF) * (1.0 - f.x) * f.y
                + (lO - lG) * f.x * f.y;

    float len2 = gradX * gradX + gradY * gradY;
    float edgeStrength = clamp(sqrt(len2) * 3.5, 0.0, 1.0);
    vec2 dir = len2 > 1e-6 ? vec2(gradX, gradY) * inversesqrt(len2) : vec2(1.0, 0.0);

    // Anisotropic stretch along the detected edge (sharper across edge, smoother along edge)
    float stretch = mix(1.0, 1.75, edgeStrength);
    vec2 scale = vec2(1.0 / stretch, stretch);

    vec3 acc = vec3(0.0);
    float wSum = 0.0;

    // Compact negative-lobe Lanczos-2 approximation over the 12 taps
    #define EASU_TAP(col, ox, oy) { \\
      vec2 d = vec2(ox, oy) - f; \\
      vec2 r = vec2(d.x * dir.x + d.y * dir.y, -d.x * dir.y + d.y * dir.x) * scale; \\
      float d2 = min(dot(r, r), 4.0); \\
      float wA = 0.4 * d2 - 1.0; \\
      float wB = 0.25 * d2 - 1.0; \\
      float w = (1.5625 * wA * wA - 0.5625) * (wB * wB); \\
      acc += (col) * w; \\
      wSum += w; \\
    }

    EASU_TAP(b,  0.0, -1.0)
    EASU_TAP(c,  1.0, -1.0)
    EASU_TAP(e, -1.0,  0.0)
    EASU_TAP(f0, 0.0,  0.0)
    EASU_TAP(g,  1.0,  0.0)
    EASU_TAP(h,  2.0,  0.0)
    EASU_TAP(i, -1.0,  1.0)
    EASU_TAP(j,  0.0,  1.0)
    EASU_TAP(k,  1.0,  1.0)
    EASU_TAP(l,  2.0,  1.0)
    EASU_TAP(n,  0.0,  2.0)
    EASU_TAP(o,  1.0,  2.0)

    #undef EASU_TAP

    vec3 upscaled = clamp(acc / max(wSum, 1e-5), min4, max4);
    gl_FragColor = vec4(upscaled, 1.0);
  }
`;

/**
 * Pass 2: FSR 1.0 RCAS (Robust Contrast-Adaptive Sharpening) + ACES Filmic ToneMapping + sRGB
 */
const FSR_RCAS_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex;
  uniform vec2 uInvOutputSize;
  uniform float uSharpness;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec2 dx = vec2(uInvOutputSize.x, 0.0);
    vec2 dy = vec2(0.0, uInvOutputSize.y);

    vec3 n = texture2D(uTex, vUv - dy).rgb;
    vec3 w = texture2D(uTex, vUv - dx).rgb;
    vec3 e = texture2D(uTex, vUv).rgb;
    vec3 r = texture2D(uTex, vUv + dx).rgb;
    vec3 s = texture2D(uTex, vUv + dy).rgb;

    float lN = luma(n);
    float lW = luma(w);
    float lE = luma(e);
    float lR = luma(r);
    float lS = luma(s);

    float mn4 = min(min(lN, lW), min(lR, lS));
    float mx4 = max(max(lN, lW), max(lR, lS));
    float minL = min(mn4, lE);
    float maxL = max(mx4, lE);

    // AMD RCAS adaptive negative lobe weight without clipping/ringing
    float hitMin = minL / max(4.0 * mx4, 1e-4);
    float hitMax = (1.0 - maxL) / max(4.0 * mn4 - 4.0, -1e-4);
    float lobe = max(-hitMin, hitMax);
    float rcasLimit = 0.25 - (1.0 / 16.0);
    float sharpWeight = max(-rcasLimit, min(lobe, 0.0)) * uSharpness;

    // Noise suppression in low-contrast gradients
    float nz = 0.25 * (lN + lW + lR + lS) - lE;
    float range = max(maxL - minL, 1e-4);
    float noiseAtten = clamp(1.0 - 0.5 * clamp(abs(nz) / range, 0.0, 1.0), 0.25, 1.0);
    sharpWeight *= noiseAtten;

    vec3 sharpened = (sharpWeight * (n + w + r + s) + e) / (4.0 * sharpWeight + 1.0);
    gl_FragColor = vec4(max(sharpened, vec3(0.0)), 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface FsrUpscaler {
  setMode: (mode: FsrMode) => void;
  getMode: () => FsrMode;
  resize: (cssWidth: number, cssHeight: number, pixelRatio: number) => void;
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  dispose: () => void;
}

export function createFsrUpscaler(
  renderer: THREE.WebGLRenderer,
  initialMode: FsrMode = 'off',
): FsrUpscaler {
  let mode: FsrMode = initialMode;
  let outW = 1;
  let outH = 1;
  let inW = 1;
  let inH = 1;

  // Use HalfFloatType when supported for full HDR fidelity before ACES Filmic tone mapping
  const gl = renderer.getContext();
  const supportsHalfFloat =
    renderer.capabilities.isWebGL2 &&
    Boolean(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
  const rtType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const easuRT = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  // Single 3-vertex oversized fullscreen triangle (zero diagonal seam, minimal vertex cost)
  const fsGeo = new THREE.BufferGeometry();
  fsGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  fsGeo.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2),
  );

  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const easuMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: FSR_EASU_FRAG,
    uniforms: {
      uTex: { value: sceneRT.texture },
      uInputSize: { value: new THREE.Vector2(1, 1) },
      uInvInputSize: { value: new THREE.Vector2(1, 1) },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const easuScene = new THREE.Scene();
  easuScene.add(new THREE.Mesh(fsGeo, easuMat));

  const rcasMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: FSR_RCAS_FRAG,
    uniforms: {
      uTex: { value: easuRT.texture },
      uInvOutputSize: { value: new THREE.Vector2(1, 1) },
      uSharpness: { value: 0.78 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
  const rcasScene = new THREE.Scene();
  rcasScene.add(new THREE.Mesh(fsGeo, rcasMat));

  let cachedCssW = 1;
  let cachedCssH = 1;
  let cachedDpr = 1;

  const updateTargetSizes = () => {
    outW = Math.max(2, Math.round(cachedCssW * cachedDpr));
    outH = Math.max(2, Math.round(cachedCssH * cachedDpr));
    const scale = FSR_SCALE_MAP[mode];
    inW = Math.max(2, Math.round(outW * scale));
    inH = Math.max(2, Math.round(outH * scale));

    if (sceneRT.width !== inW || sceneRT.height !== inH) {
      sceneRT.setSize(inW, inH);
    }
    if (easuRT.width !== outW || easuRT.height !== outH) {
      easuRT.setSize(outW, outH);
    }

    easuMat.uniforms.uInputSize.value.set(inW, inH);
    easuMat.uniforms.uInvInputSize.value.set(1 / inW, 1 / inH);
    rcasMat.uniforms.uInvOutputSize.value.set(1 / outW, 1 / outH);
    // Slightly stronger RCAS sharpening at lower render scales so architectural edges stay crisp
    rcasMat.uniforms.uSharpness.value =
      mode === 'performance' ? 0.92 : mode === 'balanced' ? 0.84 : mode === 'quality' ? 0.78 : 0.68;
  };

  return {
    setMode(nextMode: FsrMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      updateTargetSizes();
    },
    getMode() {
      return mode;
    },
    resize(cssWidth: number, cssHeight: number, pixelRatio: number) {
      cachedCssW = Math.max(1, cssWidth);
      cachedCssH = Math.max(1, cssHeight);
      cachedDpr = Math.max(0.5, pixelRatio);
      updateTargetSizes();
    },
    render(scene: THREE.Scene, camera: THREE.Camera) {
      if (mode === 'off') {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }

      // 1. Render 3D scene at scaled FSR internal resolution
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      // 2. EASU directional edge-adaptive spatial upsampling to full output resolution
      renderer.setRenderTarget(easuRT);
      renderer.render(easuScene, fsCam);

      // 3. RCAS contrast-adaptive sharpening + ACES Filmic tone mapping to screen
      renderer.setRenderTarget(null);
      renderer.render(rcasScene, fsCam);
    },
    dispose() {
      sceneRT.dispose();
      easuRT.dispose();
      fsGeo.dispose();
      easuMat.dispose();
      rcasMat.dispose();
    },
  };
}
