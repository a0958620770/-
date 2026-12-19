import * as THREE from 'three';

/**
 * Rasterized Hard-Computed Ray Tracing Pipeline (光柵硬算光追渲染管線)
 *
 * Uses the hardware WebGL2 DepthTexture + HDR Color Buffer to reconstruct exact
 * 3D view-space positions via scalar perspective unprojection (zero matrix multiplies in inner loops)
 * and sharp edge-preserving geometric normals, then executes:
 *  1. Brute-Force Ray-Marched Screen-Space Reflections (SSR) with binary bisection refinement
 *  2. Stratified Multi-Ray Screen-Space Global Illumination (SSGI) indirect color bounce
 *  3. Cosine-Weighted Ray-Traced Ambient Occlusion (RTAO)
 *  4. Ray-Traced Sun Contact Shadows
 *  5. Depth-Aware Edge-Preserving Bilateral Denoiser + True-HDR Bloom + ACES Filmic sRGB
 */
export type RayTracingMode = 'off' | 'rt_fast' | 'rt_quality' | 'rt_ultra';

export const RAY_TRACING_MODE_CYCLE: RayTracingMode[] = [
  'off',
  'rt_fast',
  'rt_quality',
  'rt_ultra',
];

export const RAY_TRACING_LABEL_MAP: Record<RayTracingMode, string> = {
  off: '光追 關',
  rt_fast: '光追 · 效能',
  rt_quality: '光追 · 高畫質',
  rt_ultra: '光追 · 硬算極致',
};

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const RT_TRACE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uColorTex;
  uniform sampler2D uDepthTex;
  // uFocal = vec2(P[0][0], P[1][1]), uProjParams = vec2(P[2][2], P[3][2])
  uniform vec2 uFocal;
  uniform vec2 uProjParams;
  uniform vec2 uRtSize;
  uniform vec2 uInvRtSize;
  uniform vec3 uViewSunDir;
  uniform vec3 uSkyTint;
  uniform float uWetness;
  uniform float uTime;
  uniform float uGiStrength;
  uniform float uSsrStrength;
  uniform float uShadowStrength;
  uniform int uSsrSteps;
  uniform int uBinarySteps;
  uniform int uGiRays;
  uniform int uGiSteps;
  uniform int uContactSteps;

  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  float ignNoise(vec2 p) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(p, magic.xy)));
  }

  // Exact scalar viewZ unprojection: 2 ALU ops instead of mat4 * vec4!
  float viewZFromDepth(float depth) {
    float ndcZ = depth * 2.0 - 1.0;
    return -uProjParams.y / (ndcZ + uProjParams.x);
  }

  vec3 viewPosFromDepth(vec2 uv, float depth) {
    float vz = viewZFromDepth(depth);
    vec2 ndcXY = uv * 2.0 - 1.0;
    return vec3((-vz * ndcXY.x) / uFocal.x, (-vz * ndcXY.y) / uFocal.y, vz);
  }

  vec2 projectUvFast(vec3 viewPos) {
    vec2 ndcXY = (viewPos.xy * uFocal) / max(-viewPos.z, 1e-4);
    return ndcXY * 0.5 + 0.5;
  }

  vec3 reconstructNormal(vec2 uv, vec3 posC, float depthC) {
    vec2 dx = vec2(uInvRtSize.x, 0.0);
    vec2 dy = vec2(0.0, uInvRtSize.y);

    float dL = texture2D(uDepthTex, uv - dx).r;
    float dR = texture2D(uDepthTex, uv + dx).r;
    float dD = texture2D(uDepthTex, uv - dy).r;
    float dU = texture2D(uDepthTex, uv + dy).r;

    vec3 ddx = abs(dR - depthC) < abs(depthC - dL)
      ? (viewPosFromDepth(uv + dx, dR) - posC)
      : (posC - viewPosFromDepth(uv - dx, dL));
    vec3 ddy = abs(dU - depthC) < abs(depthC - dD)
      ? (viewPosFromDepth(uv + dy, dU) - posC)
      : (posC - viewPosFromDepth(uv - dy, dD));

    vec3 n = cross(ddx, ddy);
    float len2 = dot(n, n);
    if (len2 < 1e-9) return vec3(0.0, 0.0, 1.0);
    return n * inversesqrt(len2);
  }

  void buildBasis(vec3 n, out vec3 t, out vec3 b) {
    vec3 up = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    t = normalize(cross(up, n));
    b = cross(n, t);
  }

  vec4 traceReflection(vec3 originV, vec3 reflDirV, float jitter) {
    if (reflDirV.z > 0.6) return vec4(0.0);

    float maxDist = min(30.0, abs(originV.z) * 1.35 + 7.0);
    float stepLen = maxDist / float(uSsrSteps);
    vec3 rayPos = originV + reflDirV * (0.08 + jitter * stepLen * 0.6);

    vec2 hitUv = vec2(0.0);
    bool hit = false;
    float prevMissLen = 0.0;
    float currLen = stepLen;

    for (int i = 0; i < 32; i++) {
      if (i >= uSsrSteps) break;
      vec3 testPos = rayPos + reflDirV * currLen;
      if (testPos.z > -0.1) break;

      vec2 uv = projectUvFast(testPos);
      if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.01 || uv.y > 0.99) break;

      float sceneDepth = texture2D(uDepthTex, uv).r;
      if (sceneDepth < 0.9995) {
        float sceneZ = viewZFromDepth(sceneDepth);
        float diff = sceneZ - testPos.z;
        float thickness = max(0.24, stepLen * 1.5);
        if (diff > 0.02 && diff < thickness) {
          float lo = prevMissLen;
          float hi = currLen;
          vec2 bestUv = uv;
          for (int b = 0; b < 4; b++) {
            if (b >= uBinarySteps) break;
            float mid = 0.5 * (lo + hi);
            vec2 mUv = clamp(projectUvFast(rayPos + reflDirV * mid), vec2(0.002), vec2(0.998));
            float mSceneZ = viewZFromDepth(texture2D(uDepthTex, mUv).r);
            if (mSceneZ - (rayPos.z + reflDirV.z * mid) > 0.0) {
              hi = mid;
              bestUv = mUv;
            } else {
              lo = mid;
            }
          }
          hitUv = bestUv;
          hit = true;
          break;
        }
      }

      prevMissLen = currLen;
      currLen += stepLen * (1.0 + float(i) * 0.055);
    }

    if (!hit) return vec4(0.0);

    vec2 edgeFade = smoothstep(vec2(0.0), vec2(0.11), hitUv) * smoothstep(vec2(1.0), vec2(0.89), hitUv);
    float fade = clamp(edgeFade.x * edgeFade.y, 0.0, 1.0);
    return vec4(max(texture2D(uColorTex, hitUv).rgb, vec3(0.0)), fade);
  }

  float traceContactShadow(vec3 originV, vec3 normalV, float jitter) {
    if (dot(normalV, uViewSunDir) <= 0.02) return 1.0;

    float stepSize = 0.68 / float(uContactSteps);
    vec3 startV = originV + normalV * 0.028 + uViewSunDir * (jitter * stepSize * 0.5);

    float occl = 0.0;
    for (int i = 1; i <= 10; i++) {
      if (i > uContactSteps) break;
      vec3 p = startV + uViewSunDir * (float(i) * stepSize);
      vec2 uv = projectUvFast(p);
      if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.01 || uv.y > 0.99) break;

      float sceneD = texture2D(uDepthTex, uv).r;
      if (sceneD < 0.9995) {
        float deltaZ = viewZFromDepth(sceneD) - p.z;
        if (deltaZ > 0.012 && deltaZ < 0.28) {
          occl = max(occl, 1.0 - float(i) / (float(uContactSteps) + 1.0));
        }
      }
    }
    return 1.0 - clamp(occl * uShadowStrength, 0.0, 0.65);
  }

  void main() {
    float depth = texture2D(uDepthTex, vUv).r;
    if (depth >= 0.9996) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    vec3 viewPos = viewPosFromDepth(vUv, depth);
    float distCam = length(viewPos);
    if (distCam > 135.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    vec3 centerCol = max(texture2D(uColorTex, vUv).rgb, vec3(0.0));
    vec3 normalV = reconstructNormal(vUv, viewPos, depth);
    vec3 viewDirV = normalize(viewPos);

    vec2 pixCoord = vUv * uRtSize;
    float noise0 = ignNoise(pixCoord + fract(uTime * 0.13) * 17.0);
    float noise1 = ignNoise(pixCoord.yx + 31.7 + fract(uTime * 0.19) * 23.0);

    vec3 tangent;
    vec3 bitangent;
    buildBasis(normalV, tangent, bitangent);

    vec3 giAccum = vec3(0.0);
    float aoAccum = 0.0;
    float giRadius = clamp(1.15 + distCam * 0.036, 1.15, 3.8);
    float giStepSize = giRadius / float(uGiSteps);

    for (int r = 0; r < 10; r++) {
      if (r >= uGiRays) break;
      float fi = float(r);
      float phi = 6.2831853 * (fi / float(uGiRays) + noise0);
      float cosTheta = sqrt(clamp((fi + 0.5 + noise1 * 0.6) / float(uGiRays), 0.1, 0.98));
      float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));

      vec3 dirV = normalize(
        tangent * (cos(phi) * sinTheta) +
        bitangent * (sin(phi) * sinTheta) +
        normalV * cosTheta
      );

      float rayBlocked = 0.0;
      vec3 rayRadiant = vec3(0.0);

      for (int s = 1; s <= 6; s++) {
        if (s > uGiSteps) break;
        float t = (float(s) - 0.35 + noise1 * 0.38) * giStepSize;
        vec3 sampleV = viewPos + normalV * 0.045 + dirV * t;
        vec2 suv = projectUvFast(sampleV);
        if (suv.x < 0.01 || suv.x > 0.99 || suv.y < 0.01 || suv.y > 0.99) break;

        float sDepth = texture2D(uDepthTex, suv).r;
        if (sDepth < 0.9995) {
          float dz = viewZFromDepth(sDepth) - sampleV.z;
          if (dz > 0.018 && dz < giRadius * 0.85) {
            float falloff = 1.0 - clamp(t / giRadius, 0.0, 0.95);
            rayBlocked = falloff;
            vec3 bounceCol = max(texture2D(uColorTex, suv).rgb, vec3(0.0));
            float emitWeight = 1.0 + smoothstep(0.95, 2.2, luma(bounceCol)) * 1.45;
            rayRadiant = bounceCol * falloff * emitWeight;
            break;
          }
        }
      }

      aoAccum += 1.0 - rayBlocked * 0.86;
      giAccum += rayRadiant;
    }

    float rtao = clamp(aoAccum / float(max(uGiRays, 1)), 0.18, 1.0);
    vec3 ssgi = (giAccum / float(max(uGiRays, 1))) * uGiStrength;

    vec3 reflDirV = reflect(viewDirV, normalV);
    float ndv = clamp(dot(-viewDirV, normalV), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.0);
    float horizontalUp = smoothstep(0.35, 0.9, max(normalV.y, 0.0));
    float surfaceShininess = mix(0.28, 1.0, max(uWetness * 0.92, horizontalUp * 0.42));
    float reflWeight = clamp(fresnel * surfaceShininess * uSsrStrength, 0.0, 0.72);

    vec4 ssr = vec4(0.0);
    if (reflWeight > 0.03 && distCam < 82.0) {
      ssr = traceReflection(viewPos, reflDirV, noise0);
    }

    float skyUp = smoothstep(-0.1, 0.75, reflDirV.y);
    vec3 envFallback = uSkyTint * (0.28 + 0.42 * skyUp);
    vec3 ssrComposite = mix(envFallback * 0.42, ssr.rgb, ssr.a) * reflWeight;

    float contactShadow = traceContactShadow(viewPos, normalV, noise1);

    float occlusion = clamp(mix(1.0, rtao * contactShadow, clamp(0.68 + uWetness * 0.12, 0.55, 0.92)), 0.25, 1.0);
    float centerL = luma(centerCol);
    float giDamp = 1.0 - smoothstep(1.2, 2.8, centerL) * 0.55;

    gl_FragColor = vec4(max(ssgi * giDamp + ssrComposite, vec3(0.0)), occlusion);
  }
`;

const RT_COMPOSITE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uColorTex;
  uniform sampler2D uDepthTex;
  uniform sampler2D uRtTex;
  uniform vec2 uInvOutputSize;
  uniform vec2 uInvRtSize;
  uniform float uBloomStrength;

  varying vec2 vUv;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    vec3 direct = max(texture2D(uColorTex, vUv).rgb, vec3(0.0));
    float centerDepth = texture2D(uDepthTex, vUv).r;

    if (centerDepth >= 0.9996) {
      gl_FragColor = vec4(direct, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // 5-tap depth-aware bilateral cross filter (fast + crisp edges)
    vec4 c0 = texture2D(uRtTex, vUv);
    vec2 ox = vec2(uInvRtSize.x * 1.25, 0.0);
    vec2 oy = vec2(0.0, uInvRtSize.y * 1.25);
    vec4 cL = texture2D(uRtTex, vUv - ox);
    vec4 cR = texture2D(uRtTex, vUv + ox);
    vec4 cD = texture2D(uRtTex, vUv - oy);
    vec4 cU = texture2D(uRtTex, vUv + oy);

    float dL = texture2D(uDepthTex, vUv - ox).r;
    float dR = texture2D(uDepthTex, vUv + ox).r;
    float dD = texture2D(uDepthTex, vUv - oy).r;
    float dU = texture2D(uDepthTex, vUv + oy).r;

    float depthTol = max(0.0025, (1.0 - centerDepth) * 0.35 + 0.0018);
    float invTol2 = 1.0 / (depthTol * depthTol);

    float wL = 0.75 * exp(-(dL - centerDepth) * (dL - centerDepth) * invTol2);
    float wR = 0.75 * exp(-(dR - centerDepth) * (dR - centerDepth) * invTol2);
    float wD = 0.75 * exp(-(dD - centerDepth) * (dD - centerDepth) * invTol2);
    float wU = 0.75 * exp(-(dU - centerDepth) * (dU - centerDepth) * invTol2);
    float wSum = 1.0 + wL + wR + wD + wU;

    vec4 filtered = (c0 + cL * wL + cR * wR + cD * wD + cU * wU) / wSum;

    // 4-tap HDR emissive bloom for lanterns, muzzle flashes & fire
    vec2 px = uInvOutputSize * 2.5;
    vec3 b0 = texture2D(uColorTex, vUv + vec2( px.x,  0.0)).rgb;
    vec3 b1 = texture2D(uColorTex, vUv + vec2(-px.x,  0.0)).rgb;
    vec3 b2 = texture2D(uColorTex, vUv + vec2( 0.0,  px.y)).rgb;
    vec3 b3 = texture2D(uColorTex, vUv + vec2( 0.0, -px.y)).rgb;
    vec3 bloom = vec3(0.0);
    #define RT_BLOOM(col) { \\
      float lv = luma(col); \\
      float ex = max(lv - 1.08, 0.0); \\
      bloom += (col) * (ex / (ex + 0.65)) * 0.25; \\
    }
    RT_BLOOM(b0)
    RT_BLOOM(b1)
    RT_BLOOM(b2)
    RT_BLOOM(b3)
    #undef RT_BLOOM

    vec3 lit = max(direct * filtered.a + filtered.rgb + bloom * uBloomStrength, vec3(0.0));
    gl_FragColor = vec4(lit, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface RayTracingRenderer {
  setMode: (mode: RayTracingMode) => void;
  getMode: () => RayTracingMode;
  resize: (cssWidth: number, cssHeight: number, pixelRatio: number) => void;
  render: (
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDirWorld: THREE.Vector3,
    skyColor: THREE.Color,
    wetness: number,
    elapsedSec: number,
  ) => void;
  dispose: () => void;
}

const _sunViewScratch = new THREE.Vector3();

export function createRayTracingRenderer(
  renderer: THREE.WebGLRenderer,
  initialMode: RayTracingMode = 'off',
): RayTracingRenderer {
  let mode: RayTracingMode = initialMode;
  let outW = 2;
  let outH = 2;
  let rtW = 2;
  let rtH = 2;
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

  const depthTexture = new THREE.DepthTexture(2, 2);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const gBufferRT = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    samples: 0,
    depthBuffer: true,
    depthTexture,
  });

  const traceRT = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: rtType,
    depthBuffer: false,
    stencilBuffer: false,
  });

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

  const traceMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: RT_TRACE_FRAG,
    uniforms: {
      uColorTex: { value: gBufferRT.texture },
      uDepthTex: { value: depthTexture },
      uFocal: { value: new THREE.Vector2(1.5, 2.5) },
      uProjParams: { value: new THREE.Vector2(-1.0, -0.16) },
      uRtSize: { value: new THREE.Vector2(2, 2) },
      uInvRtSize: { value: new THREE.Vector2(0.5, 0.5) },
      uViewSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      uSkyTint: { value: new THREE.Color('#9ec4e8') },
      uWetness: { value: 0 },
      uTime: { value: 0 },
      uGiStrength: { value: 0.45 },
      uSsrStrength: { value: 0.55 },
      uShadowStrength: { value: 0.55 },
      uSsrSteps: { value: 10 },
      uBinarySteps: { value: 2 },
      uGiRays: { value: 4 },
      uGiSteps: { value: 3 },
      uContactSteps: { value: 4 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const traceScene = new THREE.Scene();
  traceScene.add(new THREE.Mesh(fsGeo, traceMat));

  const compositeMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: RT_COMPOSITE_FRAG,
    uniforms: {
      uColorTex: { value: gBufferRT.texture },
      uDepthTex: { value: depthTexture },
      uRtTex: { value: traceRT.texture },
      uInvOutputSize: { value: new THREE.Vector2(0.5, 0.5) },
      uInvRtSize: { value: new THREE.Vector2(0.5, 0.5) },
      uBloomStrength: { value: 0.14 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(fsGeo, compositeMat));

  const applyPresetAndResize = () => {
    outW = Math.max(2, Math.round(cachedCssW * cachedDpr));
    outH = Math.max(2, Math.round(cachedCssH * cachedDpr));

    const rtScale =
      mode === 'rt_ultra' ? 0.85 : mode === 'rt_quality' ? 0.62 : mode === 'rt_fast' ? 0.45 : 0.45;
    rtW = Math.max(2, Math.round(outW * rtScale));
    rtH = Math.max(2, Math.round(outH * rtScale));

    if (mode !== 'off') {
      if (gBufferRT.width !== outW || gBufferRT.height !== outH) {
        gBufferRT.setSize(outW, outH);
      }
      if (traceRT.width !== rtW || traceRT.height !== rtH) {
        traceRT.setSize(rtW, rtH);
      }
    }

    traceMat.uniforms.uRtSize.value.set(rtW, rtH);
    traceMat.uniforms.uInvRtSize.value.set(1 / rtW, 1 / rtH);
    compositeMat.uniforms.uInvOutputSize.value.set(1 / outW, 1 / outH);
    compositeMat.uniforms.uInvRtSize.value.set(1 / rtW, 1 / rtH);

    if (mode === 'rt_ultra') {
      traceMat.uniforms.uSsrSteps.value = 28;
      traceMat.uniforms.uBinarySteps.value = 4;
      traceMat.uniforms.uGiRays.value = 10;
      traceMat.uniforms.uGiSteps.value = 5;
      traceMat.uniforms.uContactSteps.value = 8;
      traceMat.uniforms.uGiStrength.value = 0.52;
      traceMat.uniforms.uSsrStrength.value = 0.68;
      traceMat.uniforms.uShadowStrength.value = 0.62;
      compositeMat.uniforms.uBloomStrength.value = 0.16;
    } else if (mode === 'rt_quality') {
      traceMat.uniforms.uSsrSteps.value = 18;
      traceMat.uniforms.uBinarySteps.value = 3;
      traceMat.uniforms.uGiRays.value = 6;
      traceMat.uniforms.uGiSteps.value = 4;
      traceMat.uniforms.uContactSteps.value = 6;
      traceMat.uniforms.uGiStrength.value = 0.48;
      traceMat.uniforms.uSsrStrength.value = 0.6;
      traceMat.uniforms.uShadowStrength.value = 0.56;
      compositeMat.uniforms.uBloomStrength.value = 0.14;
    } else {
      // 'rt_fast' — 45% trace scale + 2-ALU scalar unprojection
      traceMat.uniforms.uSsrSteps.value = 10;
      traceMat.uniforms.uBinarySteps.value = 2;
      traceMat.uniforms.uGiRays.value = 4;
      traceMat.uniforms.uGiSteps.value = 3;
      traceMat.uniforms.uContactSteps.value = 4;
      traceMat.uniforms.uGiStrength.value = 0.44;
      traceMat.uniforms.uSsrStrength.value = 0.54;
      traceMat.uniforms.uShadowStrength.value = 0.5;
      compositeMat.uniforms.uBloomStrength.value = 0.12;
    }
  };

  applyPresetAndResize();

  return {
    setMode(nextMode: RayTracingMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      applyPresetAndResize();
    },
    getMode() {
      return mode;
    },
    resize(cssWidth: number, cssHeight: number, pixelRatio: number) {
      cachedCssW = Math.max(1, cssWidth);
      cachedCssH = Math.max(1, cssHeight);
      cachedDpr = Math.max(0.5, pixelRatio);
      applyPresetAndResize();
    },
    render(
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      sunDirWorld: THREE.Vector3,
      skyColor: THREE.Color,
      wetness: number,
      elapsedSec: number,
    ) {
      if (mode === 'off') {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }

      // Lazy allocate G-buffer only when RT is active
      if (gBufferRT.width !== outW || gBufferRT.height !== outH) {
        gBufferRT.setSize(outW, outH);
      }
      if (traceRT.width !== rtW || traceRT.height !== rtH) {
        traceRT.setSize(rtW, rtH);
      }

      renderer.setRenderTarget(gBufferRT);
      renderer.render(scene, camera);

      const p = camera.projectionMatrix.elements;
      traceMat.uniforms.uFocal.value.set(p[0], p[5]);
      traceMat.uniforms.uProjParams.value.set(p[10], p[14]);
      _sunViewScratch.copy(sunDirWorld).normalize().transformDirection(camera.matrixWorldInverse);
      traceMat.uniforms.uViewSunDir.value.copy(_sunViewScratch);
      traceMat.uniforms.uSkyTint.value.copy(skyColor);
      traceMat.uniforms.uWetness.value = wetness;
      traceMat.uniforms.uTime.value = elapsedSec;

      renderer.setRenderTarget(traceRT);
      renderer.render(traceScene, fsCam);

      renderer.setRenderTarget(null);
      renderer.render(compositeScene, fsCam);
    },
    dispose() {
      depthTexture.dispose();
      gBufferRT.dispose();
      traceRT.dispose();
      fsGeo.dispose();
      traceMat.dispose();
      compositeMat.dispose();
    },
  };
}
