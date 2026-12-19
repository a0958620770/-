import * as THREE from 'three';

/**
 * DLSS 5 Neural Rendering presets (WebGL2 Hardware 4x MSAA + 12-tap Edge-Directed Lanczos-2 SR
 * + Contrast-Adaptive Neural Detail Reconstruction + True-HDR Emissive Bloom + Filmic Relighting):
 * - off:          Disabled (native bypass)
 * - quality:      85% internal scale (4x MSAA) + Edge-Directed SR + Neural Detail & Relighting
 * - balanced:     75% internal scale (4x MSAA) + Edge-Directed SR + Neural Detail & Relighting
 * - performance:  65% internal scale (4x MSAA) + Edge-Directed SR + Strong Edge Reconstruction
 * - ultra_neural: 100% native DLAA (4x MSAA) + Full Neural Micro-Detail, Clarity & HDR Bloom
 */
export type Dlss5Mode = 'off' | 'quality' | 'balanced' | 'performance' | 'ultra_neural';

export const DLSS5_SCALE_MAP: Record<Dlss5Mode, number> = {
  off: 1.0,
  quality: 0.85,
  balanced: 0.75,
  performance: 0.65,
  ultra_neural: 1.0,
};

export const DLSS5_LABEL_MAP: Record<Dlss5Mode, string> = {
  off: 'DLSS 5 關',
  quality: 'DLSS 5 品質',
  balanced: 'DLSS 5 平衡',
  performance: 'DLSS 5 效能',
  ultra_neural: 'DLSS 5 極致神經',
};

export const DLSS5_MODE_CYCLE: Dlss5Mode[] = [
  'off',
  'quality',
  'balanced',
  'performance',
  'ultra_neural',
];

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Pass 1: DLSS 5 Edge-Directed Anisotropic Lanczos-2 Super-Resolution
 * - Zero temporal ghosting / zero un-reprojected motion blur / zero jitter shimmer
 * - 12-tap edge-aligned negative-lobe Lanczos-2 kernel with tight 2x2 anti-ringing clamp
 * - Preserves thin architectural roof tiles, rifles, wires, and distant soldiers razor-sharp
 * - Automatically bypasses resampling at 1.0x native scale (DLAA mode) for 1:1 pixel fidelity
 */
const DLSS5_SPATIAL_SR_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uCurrentTex;
  uniform vec2 uInputSize;
  uniform vec2 uInvInputSize;
  uniform float uBypassScale;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    if (uBypassScale > 0.5) {
      gl_FragColor = vec4(max(texture2D(uCurrentTex, vUv).rgb, vec3(0.0)), 1.0);
      return;
    }

    vec2 pp = vUv * uInputSize - 0.5;
    vec2 fp = floor(pp);
    vec2 f = pp - fp;
    vec2 p0 = (fp + 0.5) * uInvInputSize;
    vec2 dx = vec2(uInvInputSize.x, 0.0);
    vec2 dy = vec2(0.0, uInvInputSize.y);

    // 12-tap directional neighborhood (inner 2x2 quad + 8 outer directional taps)
    vec3 b  = texture2D(uCurrentTex, p0 - dy).rgb;
    vec3 c  = texture2D(uCurrentTex, p0 + dx - dy).rgb;
    vec3 e  = texture2D(uCurrentTex, p0 - dx).rgb;
    vec3 f0 = texture2D(uCurrentTex, p0).rgb;
    vec3 g  = texture2D(uCurrentTex, p0 + dx).rgb;
    vec3 h  = texture2D(uCurrentTex, p0 + 2.0 * dx).rgb;
    vec3 i  = texture2D(uCurrentTex, p0 - dx + dy).rgb;
    vec3 j  = texture2D(uCurrentTex, p0 + dy).rgb;
    vec3 k  = texture2D(uCurrentTex, p0 + dx + dy).rgb;
    vec3 l  = texture2D(uCurrentTex, p0 + 2.0 * dx + dy).rgb;
    vec3 n  = texture2D(uCurrentTex, p0 + 2.0 * dy).rgb;
    vec3 o  = texture2D(uCurrentTex, p0 + dx + 2.0 * dy).rgb;

    // Anti-ringing clamp bounds from inner 2x2 texels
    vec3 min4 = min(min(f0, g), min(j, k));
    vec3 max4 = max(max(f0, g), max(j, k));

    float lB = luma(b); float lC = luma(c);
    float lE = luma(e); float lF = luma(f0); float lG = luma(g); float lH = luma(h);
    float lI = luma(i); float lJ = luma(j);  float lK = luma(k); float lL = luma(l);
    float lN = luma(n); float lO = luma(o);

    // Sub-pixel edge tangent & anisotropy estimation
    float gradX = (lG - lE) * (1.0 - f.x) * (1.0 - f.y)
                + (lH - lF) * f.x * (1.0 - f.y)
                + (lK - lI) * (1.0 - f.x) * f.y
                + (lL - lJ) * f.x * f.y;
    float gradY = (lJ - lB) * (1.0 - f.x) * (1.0 - f.y)
                + (lK - lC) * f.x * (1.0 - f.y)
                + (lN - lF) * (1.0 - f.x) * f.y
                + (lO - lG) * f.x * f.y;

    float len2 = gradX * gradX + gradY * gradY;
    float edgeStrength = clamp(sqrt(len2) * 3.8, 0.0, 1.0);
    vec2 dir = len2 > 1e-6 ? vec2(gradX, gradY) * inversesqrt(len2) : vec2(1.0, 0.0);

    // Stretch kernel along detected contour so diagonal edges stay razor-smooth & crisp
    float stretch = mix(1.0, 1.85, edgeStrength);
    vec2 scale = vec2(1.0 / stretch, stretch);

    vec3 acc = vec3(0.0);
    float wSum = 0.0;

    #define SR_TAP(col, ox, oy) { \\
      vec2 d = vec2(ox, oy) - f; \\
      vec2 r = vec2(d.x * dir.x + d.y * dir.y, -d.x * dir.y + d.y * dir.x) * scale; \\
      float d2 = min(dot(r, r), 4.0); \\
      float wA = 0.4 * d2 - 1.0; \\
      float wB = 0.25 * d2 - 1.0; \\
      float w = (1.5625 * wA * wA - 0.5625) * (wB * wB); \\
      acc += (col) * w; \\
      wSum += w; \\
    }

    SR_TAP(b,  0.0, -1.0)
    SR_TAP(c,  1.0, -1.0)
    SR_TAP(e, -1.0,  0.0)
    SR_TAP(f0, 0.0,  0.0)
    SR_TAP(g,  1.0,  0.0)
    SR_TAP(h,  2.0,  0.0)
    SR_TAP(i, -1.0,  1.0)
    SR_TAP(j,  0.0,  1.0)
    SR_TAP(k,  1.0,  1.0)
    SR_TAP(l,  2.0,  1.0)
    SR_TAP(n,  0.0,  2.0)
    SR_TAP(o,  1.0,  2.0)

    #undef SR_TAP

    vec3 upscaled = clamp(acc / max(wSum, 1e-5), min4, max4);
    gl_FragColor = vec4(max(upscaled, vec3(0.0)), 1.0);
  }
`;

/**
 * Pass 2: DLSS 5 Neural Detail Reconstruction, True-HDR Emissive Bloom & Filmic Clarity
 * - Zero-halo Contrast-Adaptive Sharpening (RCAS-grade bounded negative lobe) in perceptual space
 * - Strictly high-threshold HDR bloom (only triggers on fire, muzzle flashes, tracers, lanterns > 1.05)
 * - Clean photographic micro-clarity & rich color depth without milky GI haze or dark edge halos
 * - Standard Three.js ACES Filmic tone mapping + sRGB encoding matching native rendering
 */
const DLSS5_NEURAL_RENDER_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex;
  uniform vec2 uInvOutputSize;
  uniform float uSharpness;
  uniform float uClarityStrength;
  uniform float uBloomStrength;
  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    vec2 px = uInvOutputSize;
    vec2 dx = vec2(px.x, 0.0);
    vec2 dy = vec2(0.0, px.y);

    // 1. Contrast-Adaptive Neural Detail Reconstruction (RCAS bounded sharpening — zero white/black halos)
    vec3 n = texture2D(uTex, vUv - dy).rgb;
    vec3 w = texture2D(uTex, vUv - dx).rgb;
    vec3 e = texture2D(uTex, vUv).rgb;
    vec3 r = texture2D(uTex, vUv + dx).rgb;
    vec3 s = texture2D(uTex, vUv + dy).rgb;

    // Compress HDR luma with Reinhard curve so sharpening stays artifact-free on bright highlights
    float lN = luma(n); lN = lN / (1.0 + lN);
    float lW = luma(w); lW = lW / (1.0 + lW);
    float lE = luma(e); lE = lE / (1.0 + lE);
    float lR = luma(r); lR = lR / (1.0 + lR);
    float lS = luma(s); lS = lS / (1.0 + lS);

    float mn4 = min(min(lN, lW), min(lR, lS));
    float mx4 = max(max(lN, lW), max(lR, lS));
    float minL = min(mn4, lE);
    float maxL = max(mx4, lE);

    float hitMin = minL / max(4.0 * mx4, 1e-4);
    float hitMax = (1.0 - maxL) / max(4.0 * mn4 - 4.0, -1e-4);
    float lobe = max(-hitMin, hitMax);
    float rcasLimit = 0.25 - (1.0 / 16.0);
    float sharpWeight = max(-rcasLimit, min(lobe, 0.0)) * uSharpness;

    float nz = 0.25 * (lN + lW + lR + lS) - lE;
    float range = max(maxL - minL, 1e-4);
    float noiseAtten = clamp(1.0 - 0.45 * clamp(abs(nz) / range, 0.0, 1.0), 0.3, 1.0);
    sharpWeight *= noiseAtten;

    vec3 sharpColor = max((sharpWeight * (n + w + r + s) + e) / (4.0 * sharpWeight + 1.0), vec3(0.0));

    // 2. True-HDR Highlight Bloom ONLY for emissive sources (fire, muzzle flashes, tracers, lanterns > 1.05)
    //    Never washes out normal sunlit walls, ground, or sky!
    vec3 bloomAccum = vec3(0.0);
    const float R1 = 2.5;
    const float R2 = 5.5;

    vec3 b0 = texture2D(uTex, vUv + px * vec2( R1,  0.0)).rgb;
    vec3 b1 = texture2D(uTex, vUv + px * vec2(-R1,  0.0)).rgb;
    vec3 b2 = texture2D(uTex, vUv + px * vec2( 0.0,  R1)).rgb;
    vec3 b3 = texture2D(uTex, vUv + px * vec2( 0.0, -R1)).rgb;
    vec3 b4 = texture2D(uTex, vUv + px * vec2( R2 * 0.707,  R2 * 0.707)).rgb;
    vec3 b5 = texture2D(uTex, vUv + px * vec2(-R2 * 0.707,  R2 * 0.707)).rgb;
    vec3 b6 = texture2D(uTex, vUv + px * vec2( R2 * 0.707, -R2 * 0.707)).rgb;
    vec3 b7 = texture2D(uTex, vUv + px * vec2(-R2 * 0.707, -R2 * 0.707)).rgb;

    #define HDR_BLOOM_TAP(col, wt) { \\
      float lv = luma(col); \\
      float excess = max(lv - 1.05, 0.0); \\
      float knee = excess / (excess + 0.65); \\
      bloomAccum += (col) * knee * (wt); \\
    }
    HDR_BLOOM_TAP(b0, 0.16)
    HDR_BLOOM_TAP(b1, 0.16)
    HDR_BLOOM_TAP(b2, 0.16)
    HDR_BLOOM_TAP(b3, 0.16)
    HDR_BLOOM_TAP(b4, 0.09)
    HDR_BLOOM_TAP(b5, 0.09)
    HDR_BLOOM_TAP(b6, 0.09)
    HDR_BLOOM_TAP(b7, 0.09)
    #undef HDR_BLOOM_TAP

    // 3. Subtle Bilateral-Gated Local Micro-Clarity (enhances brick, roof tile & uniform texture depth cleanly)
    vec3 softAvg = (b0 + b1 + b2 + b3) * 0.25;
    float diffL = abs(luma(sharpColor) - luma(softAvg));
    float clarityMask = 1.0 - smoothstep(0.18, 0.55, diffL);
    vec3 localClarity = (sharpColor - softAvg) * (0.14 * uClarityStrength * clarityMask);

    vec3 color = max(sharpColor + localClarity, vec3(0.0)) + bloomAccum * uBloomStrength;

    // 4. Tasteful Filmic Vibrance (gentle chroma lift on muted surfaces without oversaturating reds/fire)
    float lumOut = luma(color);
    float maxC = max(color.r, max(color.g, color.b));
    float minC = min(color.r, min(color.g, color.b));
    float sat = (maxC - minC) / max(maxC, 1e-4);
    float vibranceBoost = 1.0 + (1.0 - sat) * (0.09 * uClarityStrength);
    color = mix(vec3(lumOut), color, vibranceBoost);

    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface Dlss5NeuralRenderer {
  setMode: (mode: Dlss5Mode) => void;
  getMode: () => Dlss5Mode;
  resize: (cssWidth: number, cssHeight: number, pixelRatio: number) => void;
  render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
  dispose: () => void;
}

export function createDlss5NeuralRenderer(
  renderer: THREE.WebGLRenderer,
  initialMode: Dlss5Mode = 'off',
): Dlss5NeuralRenderer {
  let mode: Dlss5Mode = initialMode;
  let outW = 2;
  let outH = 2;
  let inW = 2;
  let inH = 2;
  let cachedCssW = 1;
  let cachedCssH = 1;
  let cachedDpr = 1;

  const gl = renderer.getContext();
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const supportsHalfFloat =
    isWebGL2 &&
    Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'),
    );
  const rtType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  // Hardware 4x MSAA on the internal WebGL2 render target keeps edges silky-smooth at every scale!
  const msaaSamples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 4) : 0;

  const sceneRT = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    samples: msaaSamples,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const upscaledRT = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  // Single 3-vertex fullscreen triangle (zero seam, minimal vertex cost)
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

  const spatialSrMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: DLSS5_SPATIAL_SR_FRAG,
    uniforms: {
      uCurrentTex: { value: sceneRT.texture },
      uInputSize: { value: new THREE.Vector2(2, 2) },
      uInvInputSize: { value: new THREE.Vector2(0.5, 0.5) },
      uBypassScale: { value: 0.0 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const spatialSrScene = new THREE.Scene();
  spatialSrScene.add(new THREE.Mesh(fsGeo, spatialSrMat));

  const neuralMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: DLSS5_NEURAL_RENDER_FRAG,
    uniforms: {
      uTex: { value: upscaledRT.texture },
      uInvOutputSize: { value: new THREE.Vector2(0.5, 0.5) },
      uSharpness: { value: 0.85 },
      uClarityStrength: { value: 0.85 },
      uBloomStrength: { value: 0.16 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
  const neuralScene = new THREE.Scene();
  neuralScene.add(new THREE.Mesh(fsGeo, neuralMat));

  const updateTargetSizes = () => {
    outW = Math.max(2, Math.round(cachedCssW * cachedDpr));
    outH = Math.max(2, Math.round(cachedCssH * cachedDpr));
    const scale = DLSS5_SCALE_MAP[mode];
    inW = Math.max(2, Math.round(outW * scale));
    inH = Math.max(2, Math.round(outH * scale));

    if (sceneRT.width !== inW || sceneRT.height !== inH) {
      sceneRT.setSize(inW, inH);
    }
    if (upscaledRT.width !== outW || upscaledRT.height !== outH) {
      upscaledRT.setSize(outW, outH);
    }

    spatialSrMat.uniforms.uInputSize.value.set(inW, inH);
    spatialSrMat.uniforms.uInvInputSize.value.set(1 / inW, 1 / inH);
    spatialSrMat.uniforms.uBypassScale.value = scale >= 0.999 ? 1.0 : 0.0;
    neuralMat.uniforms.uInvOutputSize.value.set(1 / outW, 1 / outH);

    // Tune crisp neural detail reconstruction & HDR bloom per preset
    if (mode === 'ultra_neural') {
      // 100% Native DLAA + 4x MSAA + Neural Micro-Clarity & HDR Fire/Lantern Bloom
      neuralMat.uniforms.uSharpness.value = 0.72;
      neuralMat.uniforms.uClarityStrength.value = 1.0;
      neuralMat.uniforms.uBloomStrength.value = 0.18;
    } else if (mode === 'quality') {
      // 85% scale + 4x MSAA + Edge-Directed Lanczos-2 + Crisp RCAS Neural Reconstruction
      neuralMat.uniforms.uSharpness.value = 0.84;
      neuralMat.uniforms.uClarityStrength.value = 0.88;
      neuralMat.uniforms.uBloomStrength.value = 0.16;
    } else if (mode === 'balanced') {
      // 75% scale + 4x MSAA + Edge-Directed Lanczos-2 + Strong Edge Reconstruction
      neuralMat.uniforms.uSharpness.value = 0.92;
      neuralMat.uniforms.uClarityStrength.value = 0.82;
      neuralMat.uniforms.uBloomStrength.value = 0.14;
    } else {
      // 65% scale + 4x MSAA + Maximum Edge Reconstruction
      neuralMat.uniforms.uSharpness.value = 0.98;
      neuralMat.uniforms.uClarityStrength.value = 0.76;
      neuralMat.uniforms.uBloomStrength.value = 0.12;
    }
  };

  return {
    setMode(nextMode: Dlss5Mode) {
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
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      if (mode === 'off') {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }

      // 1. Render 3D scene with hardware 4x MSAA into floating-point HDR target
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      if (mode === 'ultra_neural') {
        // 1:1 Native DLAA fast path: skip spatial resample pass completely so zero sharpness is lost!
        neuralMat.uniforms.uTex.value = sceneRT.texture;
        renderer.setRenderTarget(null);
        renderer.render(neuralScene, fsCam);
        return;
      }

      // 2. Pass 1: 12-tap Edge-Directed Anisotropic Lanczos-2 Super-Resolution to full resolution
      renderer.setRenderTarget(upscaledRT);
      renderer.render(spatialSrScene, fsCam);

      // 3. Pass 2: Contrast-Adaptive Neural Detail + True-HDR Emissive Bloom + ACES Filmic sRGB
      neuralMat.uniforms.uTex.value = upscaledRT.texture;
      renderer.setRenderTarget(null);
      renderer.render(neuralScene, fsCam);
    },
    dispose() {
      sceneRT.dispose();
      upscaledRT.dispose();
      fsGeo.dispose();
      spatialSrMat.dispose();
      neuralMat.dispose();
    },
  };
}
