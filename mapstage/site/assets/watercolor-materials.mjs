// MapStage 3D 水彩工业材质模块（4 层确定性着色，无纹理滑动、无塑料感）
// 1) UV 纸纹底色融合（利用 Blender 导出的 TEXCOORD_0）
// 2) 局部空间 3D 低频颜料浓淡 + 纤维纸纹（随载具/窑体刚性运动不滑动）
// 3) 边缘微积色（Watercolor Edge Pooling）+ 底部接地柔和环境遮蔽
// 4) 哑光纸感粗糙度限制 + 接触投影辅助
import * as THREE from 'three';

const WARM_PAPER_RGB = new THREE.Color('#f4ead4');

// Local-space deterministic 3D value noise + paper fiber + watercolor edge pooling GLSL
const WC_VERT_HEADER = `
varying vec3 vWcLocalPos;
varying vec3 vWcLocalNorm;
`;

const WC_VERT_BODY = `
vWcLocalPos = position;
vWcLocalNorm = normalize(normal);
`;

const WC_FRAG_HEADER = `
varying vec3 vWcLocalPos;
varying vec3 vWcLocalNorm;
uniform float uWcWashAmp;
uniform float uWcFiberAmp;
uniform float uWcEdgePool;
uniform float uWcPaperTint;

float wcHash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float wcNoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(wcHash3(i + vec3(0,0,0)), wcHash3(i + vec3(1,0,0)), f.x),
        mix(wcHash3(i + vec3(0,1,0)), wcHash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(wcHash3(i + vec3(0,0,1)), wcHash3(i + vec3(1,0,1)), f.x),
        mix(wcHash3(i + vec3(0,1,1)), wcHash3(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}
`;

const WC_FRAG_COLOR = `
#include <color_fragment>
{
  // Layer 2: Local-space low-frequency watercolor pigment wash + fine paper fiber (zero sliding!)
  float w1 = wcNoise3(vWcLocalPos * 1.15);
  float w2 = wcNoise3(vWcLocalPos * 3.10 + vec3(4.2, 1.7, 8.3));
  float wash = (w1 * 0.65 + w2 * 0.35) - 0.5;
  float fiber = (wcNoise3(vWcLocalPos * 18.5) - 0.5);

  // Subtle warm-paper harmonization + pigment value modulation
  vec3 paperCol = vec3(0.957, 0.918, 0.831);
  diffuseColor.rgb = mix(diffuseColor.rgb, paperCol, uWcPaperTint);
  diffuseColor.rgb *= (1.0 + wash * uWcWashAmp + fiber * uWcFiberAmp);

  // Top-surface warm paper lift & subtle base contact darkening
  float upLift = clamp(vWcLocalNorm.y, -1.0, 1.0) * 0.045;
  float groundShade = mix(0.91, 1.0, smoothstep(-0.02, 0.32, vWcLocalPos.y));
  diffuseColor.rgb *= (1.0 + upLift) * groundShade;
}
`;

const WC_FRAG_EDGE = `
#include <dithering_fragment>
{
  // Layer 3: Subtle watercolor pigment pooling near grazing silhouettes (soft ink edge)
  vec3 vDir = normalize(vViewPosition);
  float ndotv = clamp(abs(dot(normalize(normal), vDir)), 0.0, 1.0);
  float rimPool = pow(1.0 - ndotv, 2.6) * uWcEdgePool;
  vec3 inkTint = vec3(0.24, 0.19, 0.14);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * inkTint * 2.1, rimPool);
}
`;

export function watercolorStyleKey({
  minRoughness = 0.78,
  maxMetalness = 0.18,
  washAmp = 0.16,
  fiberAmp = 0.075,
  edgePool = 0.24,
  paperTint = 0.07,
  usePaperMap = true,
  hasPaperMap = false,
  paperMapId = '',
} = {}) {
  const mapTag = (usePaperMap && hasPaperMap) ? (paperMapId || '1') : '0';
  return `wc2|${minRoughness}|${maxMetalness}|${washAmp}|${fiberAmp}|${edgePool}|${paperTint}|${mapTag}`;
}

export function patchWatercolorMaterial(mat, H, {
  minRoughness = 0.78,
  maxMetalness = 0.18,
  washAmp = 0.16,
  fiberAmp = 0.075,
  edgePool = 0.24,
  paperTint = 0.07,
  usePaperMap = true,
  force = false,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return mat;
  if (!force && mat.userData._wcPatched && typeof mat.onBeforeCompile === 'function' && mat.userData._wcCompiled) {
    return mat;
  }

  const isGlass = /glass|win|skylight/i.test(mat.name || '');
  if (isGlass) {
    mat.roughness = Math.min(mat.roughness ?? 0.25, 0.26);
    mat.metalness = Math.min(mat.metalness ?? 0.18, 0.22);
    mat.userData._wcPatched = true;
    mat.userData._wcCompiled = true;
    mat.userData._wcParams = { isGlass: true };
    mat.needsUpdate = true;
    return mat;
  }

  mat.roughness = Math.max(mat.roughness ?? 0.84, minRoughness);
  mat.metalness = Math.min(mat.metalness ?? 0.08, maxMetalness);

  // Layer 1: Multiply subtle paper grain texture onto albedo when mesh has valid UVs
  const activePaperMap = (usePaperMap && H?.paper?.map) ? H.paper.map : null;
  if (activePaperMap && !mat.map) {
    mat.map = activePaperMap;
    mat.color.lerp(WARM_PAPER_RGB, 0.08);
  }

  // Program cache key only depends on shader-visible flags (GLSL is independent of texture UUID)
  const programKey = watercolorStyleKey({
    minRoughness, maxMetalness, washAmp, fiberAmp, edgePool, paperTint,
    usePaperMap, hasPaperMap: !!activePaperMap,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWcWashAmp = { value: washAmp };
    shader.uniforms.uWcFiberAmp = { value: fiberAmp };
    shader.uniforms.uWcEdgePool = { value: edgePool };
    shader.uniforms.uWcPaperTint = { value: paperTint };

    shader.vertexShader = WC_VERT_HEADER + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n' + WC_VERT_BODY
    );
    shader.fragmentShader = WC_FRAG_HEADER + shader.fragmentShader
      .replace('#include <color_fragment>', WC_FRAG_COLOR)
      .replace('#include <dithering_fragment>', WC_FRAG_EDGE);
  };
  mat.customProgramCacheKey = () => programKey;
  mat.userData._wcPatched = true;
  mat.userData._wcCompiled = true;
  mat.userData._wcParams = {
    minRoughness,
    maxMetalness,
    washAmp,
    fiberAmp,
    edgePool,
    paperTint,
    usePaperMap: !!activePaperMap,
    paperMapUuid: activePaperMap ? (activePaperMap.uuid || 'tex') : '',
  };
  mat.needsUpdate = true;
  return mat;
}

let _contactWashTex = null;
function getContactWashTexture() {
  if (_contactWashTex) return _contactWashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(48, 48, 4, 48, 48, 48);
  grad.addColorStop(0, 'rgba(46, 36, 22, 0.44)');
  grad.addColorStop(0.55, 'rgba(58, 46, 28, 0.22)');
  grad.addColorStop(1, 'rgba(78, 63, 40, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  _contactWashTex = new THREE.CanvasTexture(c);
  return _contactWashTex;
}

// Soft sepia watercolor contact shadow plane under vehicles, cranes, kilns, and buildings
export function addContactShadow(parent, width, depth, y = 0.022, opacity = 0.85) {
  const mat = new THREE.MeshBasicMaterial({
    map: getContactWashTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = y;
  plane.renderOrder = 1;
  parent.add(plane);
  return plane;
}
