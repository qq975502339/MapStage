import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';
import { readPageSource } from '../runtime/lib/tuner-source.mjs';

const root = dirname(fileURLToPath(import.meta.url));

const required = [
  'index.html',
  'hexi-map-shot.html',
  'map-tiles.config.js',
  'map-tiles.config.example.js',
  'assets/map-fx.js',
  'assets/region-isolate.js',
  'assets/region-isolate-data.js',
  'assets/terrain-island.js',
  'vendor/maplibre-gl.js',
  'scripts/patch-maplibre-terrain-clip.mjs',
  'assets/han-city-3d.js',
  'assets/sample-sites.json',
  'preset-antique-default.json',
  'presets/antique-default.json',
  'scenes.json',
  'vector-layers.html',
  'assets/vector-paint.js',
  'assets/isolate-workbench.js',
  'assets/landcover-lowzoom.geojson',
  'assets/site-nav.js',
  'assets/tuner-shell.js',
  'assets/tuner-vector.js',
  'assets/mapstage-story.js',
  'assets/mapstage-pack.js',
  'assets/mapstage-hosts.js',
  'assets/mapstage-play.js',
  'assets/mapstage-board.js',
  '../schemas/story.schema.json',
  '../schemas/pack.schema.json',
  '../site/examples/story-hexi.json',
  '../site/examples/play-sanguo.json',
  '../runtime/make-credits.mjs',
  '../runtime/check-rhythm.mjs',
  '../runtime/sourcing/footage.py',
  '../runtime/sourcing/env_util.py',
  '../runtime/sourcing/commons_photo.py',
  '../runtime/sourcing/commons_logo.py',
  '../runtime/sourcing/snap_news.mjs',
  '../runtime/sourcing/cut_img.py',
  '../runtime/sourcing/matte.py',
  '../runtime/sourcing/matte_clean.py',
  '../references/sourcing.md',
  '../references/presenter.md',
  '../references/scriptwriting.md',
];

let ok = true;
for (const rel of required) {
  const p = join(root, rel);
  if (existsSync(p)) {
    console.log(`OK  ${rel}`);
  } else {
    console.error(`MISS ${rel}`);
    ok = false;
  }
}

const localCfg = join(root, 'map-tiles.config.local.js');
if (existsSync(localCfg)) {
  console.log('OK  map-tiles.config.local.js (optional local override present)');
} else {
  console.log('—   map-tiles.config.local.js (optional, not present)');
}

const indexHtml = join(root, 'index.html');
if (existsSync(indexHtml)) {
  const html = readPageSource(indexHtml);
  if (!html.includes('MAP_MIN_ZOOM = 3')) {
    console.error('FAIL index.html missing MAP_MIN_ZOOM=3');
    ok = false;
  } else {
    console.log('OK  index.html MAP_MIN_ZOOM=3');
  }
  {
    if (!html.includes("viewMode === 'globe' ? GLOBE_MIN_ZOOM")) {
      console.error('FAIL createMap does not pass GLOBE_MIN_ZOOM when viewMode is globe');
      ok = false;
    } else {
      console.log('OK  createMap minZoom follows viewMode globe vs map');
    }
  }
  if (!html.includes("kind === 'empty'") && !html.includes("return 'empty'")) {
    console.error('FAIL index.html missing isolate-off empty mask kind');
    ok = false;
  } else {
    console.log('OK  index.html isolate-off uploads empty mask');
  }
  if (!html.includes("return 'island'") || !html.includes("kind !== 'island'")) {
    console.error('FAIL index.html island isolate still builds tiled parchment mask');
    ok = false;
  } else {
    console.log('OK  index.html island isolate skips tiled parchment mask');
  }
  if (!html.includes('three@0.160.0')) {
    console.error('FAIL index.html missing Three.js script');
    ok = false;
  } else {
    console.log('OK  index.html loads Three.js');
  }
}


{
  const navPath = join(root, 'assets/site-nav.js');
  try {
    const nav = readFileSync(navPath, 'utf8');
    if (!nav.includes('function mount') && !nav.includes('mount:')) {
      console.error('FAIL site-nav.js missing mount');
      ok = false;
    } else {
      console.log('OK  site-nav.js LINKS + mount');
    }
    const navCtx = { window: { location: { search: '' } } };
    vm.runInNewContext(nav, navCtx);
    const SiteNav = navCtx.window.AntiqueSiteNav;
    const navHrefs = (SiteNav.LINKS || []).map((row) => row.href);
    const expectHrefs = ['../', '../docs/', '../examples/', 'index.html'];
    if (JSON.stringify(navHrefs) !== JSON.stringify(expectHrefs)) {
      console.error('FAIL site-nav LINKS hrefs got ' + JSON.stringify(navHrefs));
      ok = false;
    } else {
      console.log('OK  site-nav LINKS hrefs');
    }
    if ((SiteNav.LINKS || []).some((row) => row.page === 'edit')) {
      console.error('FAIL site-nav still lists a separate 皮肤编辑 entry (merged into Studio 配色)');
      ok = false;
    } else {
      console.log('OK  site-nav single Studio entry (皮肤编辑 merged into 配色)');
    }
    if (typeof SiteNav.editorPage !== 'function') {
      console.error('FAIL site-nav missing editorPage');
      ok = false;
    } else {
      if (SiteNav.editorPage('skin') !== 'index.html' || SiteNav.editorPage('camera') !== 'index.html') {
        console.error('FAIL editorPage(skin|camera) expected index.html');
        ok = false;
      }
      if (SiteNav.editorPage('city') !== 'index.html' || SiteNav.editorPage('climate') !== 'index.html') {
        console.error('FAIL editorPage(city|climate) expected index.html');
        ok = false;
      }
      console.log('OK  editorPage all families → index');
    }
    const parseCtx = { window: { location: { search: '?family=skin%20&variant=ink&family=camera' } } };
    vm.runInNewContext(nav, parseCtx);
    const parsed = parseCtx.window.AntiqueSiteNav.parseQuery();
    if (parsed.family !== 'camera' || parsed.variant !== 'ink') {
      console.error('FAIL parseQuery last-write/trim got ' + JSON.stringify(parsed));
      ok = false;
    } else {
      console.log('OK  parseQuery last family wins and trims');
    }
    const skinHref = SiteNav.editorHref('skin', 'ink');
    const camHref = SiteNav.editorHref('camera', 'hexi-rise');
    const cityHref = SiteNav.editorHref('city', 'tiered');
    if (skinHref !== 'index.html?family=skin&variant=ink') {
      console.error('FAIL editorHref(skin) ' + skinHref);
      ok = false;
    } else {
      console.log('OK  editorHref(skin) → index.html');
    }
    if (camHref !== 'index.html?family=camera&variant=hexi-rise') {
      console.error('FAIL editorHref(camera) ' + camHref);
      ok = false;
    } else {
      console.log('OK  editorHref(camera) → index.html');
    }
    if (cityHref !== 'index.html?family=city&variant=tiered') {
      console.error('FAIL editorHref(city) ' + cityHref);
      ok = false;
    } else {
      console.log('OK  editorHref(city) → index.html');
    }
    const layersHtml = readFileSync(join(root, 'vector-layers.html'), 'utf8');
    if (!layersHtml.includes('AntiqueSiteNav.mount') || !layersHtml.includes("page: 'edit'")) {
      console.error('FAIL vector-layers.html missing AntiqueSiteNav.mount({ page: edit })');
      ok = false;
    } else {
      console.log('OK  vector-layers.html mounts shared nav as edit');
    }
    if (!layersHtml.includes('editorPage') || !layersHtml.includes('skinDeepLink')) {
      console.error('FAIL vector-layers.html missing family/variant boot');
      ok = false;
    } else {
      console.log('OK  vector-layers.html boots family via editorPage');
    }
    if (
      !layersHtml.includes('vendor/maplibre-gl.js') ||
      !layersHtml.includes('isolate-workbench.js') ||
      !layersHtml.includes('AntiqueIsolateWorkbench.mount')
    ) {
      console.error('FAIL vector-layers.html missing patched vendor isolate workbench');
      ok = false;
    } else {
      console.log('OK  vector-layers.html patched 5.6 isolate workbench');
    }
    if (!layersHtml.includes('out.family =') || !layersHtml.includes('skin: lastSkin') || !layersHtml.includes('out.isolate')) {
      console.error('FAIL vector-layers.html export missing skin/isolate fields');
      ok = false;
    } else {
      console.log('OK  vector-layers.html export carries skin id + isolate');
    }
    const idxHtml = readFileSync(indexHtml, 'utf8');
    // 目录深链（?family=）已随 catalog 退役；调参台顶栏由 site-nav 渲染，皮肤编辑入口来自 LINKS
    if (!idxHtml.includes('id="chrome-nav"') || !idxHtml.includes('assets/tuner-shell.js')) {
      console.error('FAIL index.html missing #chrome-nav or tuner-shell.js (shared nav mount)');
      ok = false;
    } else {
      console.log('OK  index.html mounts the shared nav (single Studio entry)');
    }
  } catch (e) {
    console.error('FAIL site-nav check', e);
    ok = false;
  }
}

if (existsSync(join(root, 'vendor', 'maplibre-gl.js'))) {
  const vendor = readFileSync(join(root, 'vendor', 'maplibre-gl.js'), 'utf8');
  if (!vendor.includes('__ANTIQUE_TERRAIN_CLIP_PATCH') || !vendor.includes('bindAntiqueTerrainClip')) {
    console.error('FAIL vendor/maplibre-gl.js missing terrain clip patch');
    ok = false;
  } else if (
    !vendor.includes("var projectionMercatorVert = 'uniform vec4 u_projection_tile_mercator_coords;") ||
    vendor.includes('uniform float u_ele_delta;uniform vec4 u_projection_tile_mercator_coords;')
  ) {
    console.error('FAIL vendor/maplibre-gl.js clip coords uniform still duplicates on globe');
    ok = false;
  } else {
    console.log('OK  vendor/maplibre-gl.js terrain clip patch');
    if (
      vendor.includes('smoothstep(0.72,1.0,v_clip)') ||
      !vendor.includes('vec2 p2=a_pos3d.xy') ||
      !vendor.includes('projectTileFor3D(p2,') ||
      !vendor.includes('cuf=') ||
      !vendor.includes('highp vec2 u_clip_origin') ||
      !vendor.includes('out highp vec2 v_mercator') ||
      !vendor.includes('in highp vec2 v_mercator') ||
      !vendor.includes('fwidth(v_drop)') ||
      !vendor.includes('v_skirt=a_pos3d.z') ||
      vendor.includes('v_skirt>0.5||!mixed') ||
      vendor.includes('outside&&(skirt||!mixed)') ||
      vendor.includes('!skirt&&mixed&&v_drop>80.0') ||
      !vendor.includes('if(outside&&!mixed)discard') ||
      vendor.includes('if(outside&&!wall)discard') ||
      vendor.includes('if(outside)discard;') ||
      !vendor.includes('float land=inside?hi:max(lo-0.12,0.0)') ||
      vendor.includes('float land=inside?min(hi+0.40,1.6):max(lo-0.12,0.0)') ||
      !vendor.includes('bool nearBox=cu.x>=-duv.x') ||
      !vendor.includes('float antiqueClipBi(vec2 uv)') ||
      !vendor.includes('(tr+2.0*r+br)-(tl+2.0*l+bl)') ||
      !vendor.includes('antiqueClipSobel') ||
      !vendor.includes('antiqueClipSobel(cu,4.0*tex)') ||
      !vendor.includes('g+=s1*inversesqrt(n1)') ||
      vendor.includes('vec2 g=antiqueClipSobel(cu,tex);g+=antiqueClipSobel(cu,2.0*tex);g+=antiqueClipSobel(cu,4.0*tex);') ||
      vendor.includes('2.0*duv.x') ||
      !vendor.includes('for(int i=0;i<14;i++)') ||
      !vendor.includes('u_clip_texels') ||
      !vendor.includes('clamp(uv,0.0,1.0)*tsz') ||
      !vendor.includes('p2=(v_mercator-orig)/sc') ||
      !vendor.includes('if(!inside){ele_delta=max(ele_delta,u_clip_drop);v_drop=u_clip_drop;}') ||
      !vendor.includes('if(dot(dir,dir)<1.0e-12)') ||
      vendor.includes('if(!inside&&a_pos3d.z<0.5)') ||
      vendor.includes('textureSize(u_clip') ||
      vendor.includes('vec2 p2=a_pos3d.xy;vec2 p2=a_pos3d.xy;') ||
      vendor.includes('if(cr>=0.5)dir=-dir') ||
      !vendor.includes('bool wall=') ||
      vendor.includes('if(wall){float shade=') ||
      !vendor.includes('if(wall){float uv=clamp(drop,0.0,1.0)') ||
      vendor.includes('drop/max(u_clip_drop,1.0)') ||
      !vendor.includes('b0=0.15;b1=0.40') ||
      !vendor.includes('b0=0.10;b1=0.30') ||
      !vendor.includes('vec3(61.0,83.0,72.0)/255.0') ||
      !vendor.includes('vec3(196.0,160.0,106.0)/255.0') ||
      !vendor.includes('uniform highp float u_clip_drop;uniform vec4 u_clip_side_color') ||
      !vendor.includes('out highp float v_drop_w') ||
      !vendor.includes('in highp float v_drop_w') ||
      !vendor.includes('out highp float v_clip_w') ||
      !vendor.includes('in highp float v_clip_w') ||
      !vendor.includes('v_drop_w=(v_drop>80.0?1.0:0.0)*gl_Position.w') ||
      vendor.includes('v_drop_w=v_drop*gl_Position.w;') ||
      !vendor.includes('v_clip_w=gl_Position.w') ||
      !vendor.includes('float drop=v_drop_w/max(v_clip_w,1.0e-12)') ||
      !vendor.includes('bool wall=u_clip_enabled>0.5&&drop>0.004') ||
      vendor.includes('bool wall=u_clip_enabled>0.5&&drop>80.0') ||
      vendor.includes('uv=clamp(uv*4.0,0.0,1.0)') ||
      vendor.includes('float drop=v_drop_w*gl_FragCoord.w') ||
      !vendor.includes('if (!wall&&!u_is_globe_mode && v_fog_depth > u_fog_ground_blend)') ||
      vendor.includes('if (!u_is_globe_mode && v_fog_depth > u_fog_ground_blend) {') ||
      vendor.includes('noperspective') ||
      !vendor.includes('dg>0.05') ||
      !vendor.includes('(a_pos3d.z==1.0 && u_clip_enabled<0.5) ? u_ele_delta') ||
      vendor.includes('v_drop=ele_delta') ||
      !vendor.includes('v_drop=u_clip_drop') ||
      vendor.includes('v_drop/420.0') ||
      !vendor.includes('NORTH_POLE_Y : -delta') ||
      vendor.includes('const overlap = delta * 2') ||
      vendor.includes('EXTENT + overlap') ||
      !vendor.includes('vertexArray.emplaceBack(x * delta, y * delta, 0);') ||
      vendor.includes('clamp(p2/8192.0,vec2(0.01),vec2(0.99))') ||
      !vendor.includes('clamp(p2/8192.0,vec2(0.002),vec2(0.998))')
    ) {
      console.error('FAIL vendor/maplibre-gl.js island clip/skirt contract drifted');
      ok = false;
    } else {
      console.log('OK  vendor/maplibre-gl.js island skirt wall stays mixed at tile edges');
    }
  }
}

{
  const island = readFileSync(join(root, 'assets', 'terrain-island.js'), 'utf8');
  if (
    !island.includes('TEXTURE_MAG_FILTER, gl.LINEAR') ||
    /TEXTURE_MAG_FILTER, gl\.NEAREST/.test(island) ||
    !/var MESH_ISLAND = 128;/.test(island) ||
    /var MESH_ISLAND = 256;/.test(island)
  ) {
    console.error('FAIL terrain-island.js clip must be LINEAR and meshSize 128');
    ok = false;
  } else {
    console.log('OK  terrain-island.js LINEAR clip + mesh 128');
  }
  if (
    !island.includes('paintClipWater') ||
    !island.includes('inChinaSeas') ||
    !island.includes('strataRgb')
  ) {
    console.error('FAIL terrain-island.js missing location strata helpers');
    ok = false;
  } else {
    console.log('OK  terrain-island.js location strata helpers');
  }
}

for (const test of ['isolate-skirt-seam.test.mjs', 'map-fx.test.mjs', 'tuner-modules.test.mjs', 'tuner-vector.test.mjs', 'mapstage-story.test.mjs', 'mapstage-pack.test.mjs', 'transport.test.mjs', 'direction.test.mjs', 'industry.test.mjs', 'mapstage-look.test.mjs', 'mapstage-play.test.mjs', 'mapstage-board.test.mjs']) {
  const run = spawnSync(process.execPath, [join(root, 'assets', test)], {
    encoding: 'utf8',
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) {
    console.error('FAIL ' + test);
    ok = false;
  }
}

// 实拍素材台账：CREDITS.md 生成器 + 文档覆盖 media[] / pip.shots[] 说明
{
  const { creditsMarkdown } = await import('../runtime/make-credits.mjs');
  const md = creditsMarkdown({
    id: 'verify-credits',
    media: [{ id: 'm1', kind: 'photo', t0: 0, t1: 2, label: '资料照', credit: '作者 / CC BY 4.0', license: 'cc-by', source: 'https://example.com/m1' }],
  });
  if (!md.includes('verify-credits') || !md.includes('| m1 |') || !md.includes('CC BY 4.0') || !md.includes('00:00.0–00:02.0')) {
    console.error('FAIL make-credits.mjs output missing media id / credit / time range');
    ok = false;
  } else {
    console.log('OK  make-credits.mjs renders media credits table');
  }
  const empty = creditsMarkdown({ id: 'empty', media: [] });
  if (!empty.includes('未使用实拍/档案素材')) {
    console.error('FAIL make-credits.mjs empty pack message');
    ok = false;
  }
  const sourcingDoc = readFileSync(join(root, '..', 'references', 'sourcing.md'), 'utf8');
  const presenterDoc = readFileSync(join(root, '..', 'references', 'presenter.md'), 'utf8');
  for (const [name, text, needles] of [
    ['references/sourcing.md', sourcingDoc, ['footage.py', 'commons_photo.py', 'media[]', 'CREDITS.md', 'check-rhythm.mjs']],
    ['references/presenter.md', presenterDoc, ['pip.shots', 'split', 'window', 'build-avatar.py', 'check-rhythm.mjs']],
  ]) {
    const missing = needles.filter((n) => !text.includes(n));
    if (missing.length) {
      console.error('FAIL ' + name + ' missing ' + missing.join(', '));
      ok = false;
    } else {
      console.log('OK  ' + name + ' covers ' + needles.join(' / '));
    }
  }
}

// 官网 site/：必需文件 + 纯函数单测（md 渲染、stage-kit 几何 / 镜头）
{
  const site = join(root, '..', 'site');
  const siteRequired = [
    'index.html', 'serve.mjs', 'host.html', 'pack.html', 'docs/index.html', 'examples/index.html', 'examples/examples.js',
    'assets/panorama-camera.mjs', 'assets/watercolor-3d.mjs', 'assets/watercolor-materials.mjs', 'assets/watercolor-mechanics.mjs', 'assets/watercolor-motion.mjs', 'assets/watercolor-pieces.mjs',
    'assets/models/index.json',
    'assets/story-fingerprint.mjs', 'assets/site.css', 'assets/site.js', 'assets/md.js', 'assets/stage-kit.js', 'assets/favicon.svg',
  ];
  for (const rel of siteRequired) {
    if (!existsSync(join(site, rel))) {
      console.error('MISS site/' + rel);
      ok = false;
    }
  }
  // 示例注册表：浏览器脚本，用最小 window 桩读出来
  const winStub = {};
  vm.runInNewContext(readFileSync(join(site, 'examples', 'examples.js'), 'utf8'), { window: winStub });
  const Ex = winStub.MapStageExamples;
  for (const ex of Ex.list) {
    const file = join(site, 'examples', ex.id + '.html');
    if (!existsSync(file)) {
      console.error('MISS site/examples/' + ex.id + '.html (registered in examples.js)');
      ok = false;
      continue;
    }
    // 示例要能整份复制走：不引官网外壳和 stage-kit
    const html = readFileSync(file, 'utf8');
    for (const bad of ['assets/site.js', 'assets/site.css', 'stage-kit.js', 'examples.js']) {
      if (html.includes(bad)) {
        console.error('BAD site/examples/' + ex.id + '.html references ' + bad + '（示例只用正式运行时）');
        ok = false;
      }
    }
    if (!Ex.group(ex.group)) {
      console.error('BAD examples.js ' + ex.id + ': unknown group ' + ex.group);
      ok = false;
    }
  }
  const docsShell = readFileSync(join(site, 'docs', 'index.html'), 'utf8');
  const docFile = {};
  for (const m of docsShell.matchAll(/\['([\w-]+)', '[^']+', '([^']+\.md)'\]/g)) {
    docFile[m[1]] = m[2];
    if (!existsSync(join(root, '..', 'references', m[2]))) {
      console.error('MISS references/' + m[2] + ' (listed in docs sidebar)');
      ok = false;
    }
  }
  // 示例的 api / spec 链接必须落到文档里真实存在的 {#锚点}
  for (const ex of Ex.list) {
    const hrefs = (ex.api || []).map((n) => [n, Ex.apiHref(n)]).concat([['spec ' + ex.spec, Ex.specHref(ex.spec)]]);
    for (const [name, href] of hrefs) {
      const m = /^docs\/\?p=([^#]+)(?:#(.+))?$/.exec(href);
      const md = m && docFile[m[1]];
      const text = md && existsSync(join(root, '..', 'references', md)) ? readFileSync(join(root, '..', 'references', md), 'utf8') : null;
      if (!text || (m[2] && !text.includes('{#' + m[2] + '}'))) {
        console.error('BAD examples.js ' + ex.id + ': ' + name + ' → ' + href + ' 在文档里没有对应锚点');
        ok = false;
      }
    }
  }
  for (const test of ['md.test.mjs', 'stage-kit.test.mjs', 'panorama.test.mjs']) {
    const run = spawnSync(process.execPath, [join(site, 'assets', test)], { encoding: 'utf8' });
    if (run.stdout) process.stdout.write(run.stdout);
    if (run.stderr) process.stderr.write(run.stderr);
    if (run.status !== 0) {
      console.error('FAIL site/assets/' + test);
      ok = false;
    }
  }
  console.log('OK  site/ files, example pages, docs sources');
}

// Encoding guard: an editor round-trip (GBK / Latin-1) once turned CJK into
// U+FFFD or runs of '?' and ate the following quote or '<', silently breaking the
// whole inline tuner script. Catch that before it ships.
{
  // tuner/ + site/ + references/ + SKILL.md（含未提交的新文件），vendor 除外
  const pkg = join(root, '..');
  const textFiles = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.html', '*.js', '*.mjs', '*.cjs', '*.css', '*.json', '*.md', '*.yaml'],
    { cwd: pkg, encoding: 'utf8' }
  ).stdout.split('\n').filter((f) =>
    f && existsSync(join(pkg, f)) &&
    (/^(tuner|site|references|agents)\//.test(f) || f === 'SKILL.md') &&
    !f.startsWith('tuner/vendor/')
  );
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let encOk = true;
  for (const rel of textFiles) {
    const buf = readFileSync(join(pkg, rel));
    let text;
    try {
      text = decoder.decode(buf);
    } catch (e) {
      console.error('FAIL ' + rel + ' is not valid UTF-8');
      encOk = false;
      continue;
    }
    if (text.includes(String.fromCharCode(0xfffd)) || /[?]{4}/.test(text)) {
      console.error('FAIL ' + rel + ' contains U+FFFD or a run of 4+ question marks (mangled CJK)');
      encOk = false;
    }
    if (rel.endsWith('.html')) {
      const re = /<script>([\s\S]*?)<\/script>/g;
      let m;
      while ((m = re.exec(text))) {
        try {
          new vm.Script(m[1], { filename: rel });
        } catch (e) {
          console.error('FAIL ' + rel + ' inline <script> does not parse: ' + e.message);
          encOk = false;
        }
      }
    }
  }
  if (encOk) console.log('OK  ' + textFiles.length + ' text files are clean UTF-8; inline scripts parse');
  else ok = false;
}

// Blender Skills vendor integrity + UTF-8/LF guard + GLB manifest check
{
  const pkg = join(root, '..');
  const bsDir = join(pkg, 'vendor', 'blender-skills');
  for (const rel of ['SKILL.md', 'LICENSE', 'README.md', 'skills/blender-director/SKILL.md', 'skills/hard-surface/SKILL.md', 'skills/vehicle-artist/SKILL.md', 'skills/export-pipeline/SKILL.md']) {
    if (!existsSync(join(bsDir, rel))) {
      console.error('MISS vendor/blender-skills/' + rel);
      ok = false;
    }
  }
  const bsFiles = spawnSync(
    'node',
    ['-e', `const fs=require('fs'),p=require('path');const out=[];(function w(d){for(const n of fs.readdirSync(d)){const f=p.join(d,n);if(fs.statSync(f).isDirectory())w(f);else if(/\\.(md|json|txt|yaml|yml|mjs|js|py)$/i.test(n)||n==='LICENSE')out.push(f)}})(${JSON.stringify(bsDir)});console.log(out.join('\\n'));`],
    { encoding: 'utf8' }
  ).stdout.split('\n').filter(Boolean);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bsOk = true;
  for (const full of bsFiles) {
    const buf = readFileSync(full);
    let txt;
    try { txt = decoder.decode(buf); } catch (_) { console.error('FAIL invalid UTF-8: ' + full); bsOk = false; continue; }
    if (txt.includes('\r')) { console.error('FAIL CRLF found in ' + full); bsOk = false; }
  }
  if (bsOk) console.log('OK  vendor/blender-skills (' + bsFiles.length + ' files clean UTF-8 + LF + MIT LICENSE)');
  else ok = false;

  const modelsManifest = join(pkg, 'site', 'assets', 'models', 'index.json');
  if (existsSync(modelsManifest)) {
    const mf = JSON.parse(readFileSync(modelsManifest, 'utf8'));
    const entries = Object.entries(mf.assets || {});
    let mOk = entries.length > 0;
    for (const [aid, info] of entries) {
      const f = join(pkg, 'site', 'assets', 'models', info.file);
      if (!existsSync(f)) { console.error('MISS site/assets/models/' + info.file + ' (' + aid + ')'); mOk = false; }
    }
    if (mOk) console.log('OK  site/assets/models/index.json (' + entries.length + ' reusable GLBs present)');
    else ok = false;
  }
  const spritesManifest = join(pkg, 'site', 'assets', 'models', 'sprites', 'index.json');
  if (existsSync(spritesManifest)) {
    const sm = JSON.parse(readFileSync(spritesManifest, 'utf8'));
    const sprites = sm.sprites || {};
    const sentries = Object.entries(sprites);
    const reqTurntables = ['tanker-vlcc', 'container-ship', 'cargo-plane', 'haul-truck'];
    const reqDirs = ['d000', 'd045', 'd090', 'd135', 'd180', 'd225', 'd270', 'd315'];
    let sOk = sentries.length >= 8;
    for (const tid of reqTurntables) {
      const ent = sprites[tid];
      if (!ent || !ent.directions) {
        console.error('FAIL sprites/index.json missing 8-direction turntable for ' + tid);
        sOk = false;
        continue;
      }
      for (const dk of reqDirs) {
        if (!ent.directions[dk]) {
          console.error('FAIL sprites/index.json missing direction ' + dk + ' for ' + tid);
          sOk = false;
        }
      }
    }
    function checkPngBorderAlpha(filePath) {
      const buf = readFileSync(filePath);
      if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return { ok: false, reason: 'bad PNG header' };
      let pos = 8, w = 0, h = 0, bd = 0, ct = 0;
      const idats = [];
      while (pos < buf.length) {
        const len = buf.readUInt32BE(pos);
        const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
        const data = buf.subarray(pos + 8, pos + 8 + len);
        pos += 12 + len;
        if (type === 'IHDR') {
          w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9];
        } else if (type === 'IDAT') idats.push(data);
        else if (type === 'IEND') break;
      }
      if (ct !== 6 || bd !== 8) return { ok: false, reason: `expected 8-bit RGBA, got (${ct},${bd})` };
      const raw = inflateSync(Buffer.concat(idats));
      const stride = w * 4;
      const prev = new Uint8Array(stride);
      let idx = 0, maxBorderA = 0;
      for (let y = 0; y < h; y++) {
        const ft = raw[idx++];
        const row = new Uint8Array(stride);
        for (let i = 0; i < stride; i++) {
          let v = raw[idx++];
          const a = i >= 4 ? row[i - 4] : 0;
          const b = prev[i];
          const c = i >= 4 ? prev[i - 4] : 0;
          if (ft === 1) v = (v + a) & 255;
          else if (ft === 2) v = (v + b) & 255;
          else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
          else if (ft === 4) {
            const p = a + b - c;
            const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
          }
          row[i] = v;
        }
        prev.set(row);
        const yEdge = (y === 0 || y === h - 1);
        for (let x = 0; x < w; x++) {
          if (yEdge || x === 0 || x === w - 1) {
            const al = row[x * 4 + 3];
            if (al > maxBorderA) maxBorderA = al;
          }
        }
      }
      return { ok: maxBorderA <= 8, maxBorderA };
    }
    let pngCount = 0, worstBorder = 0;
    for (const [sid, info] of sentries) {
      if (info.embeddedShadow !== true) {
        console.error('FAIL sprites/index.json missing embeddedShadow:true on ' + sid);
        sOk = false;
      }
      const files = [info.file, ...Object.values(info.directions || {})];
      for (const rel of files) {
        const fp = join(pkg, 'site', 'assets', 'models', 'sprites', rel);
        if (!existsSync(fp)) {
          console.error('MISS site/assets/models/sprites/' + rel + ' (' + sid + ')');
          sOk = false;
          continue;
        }
        pngCount++;
        const st = checkPngBorderAlpha(fp);
        if (!st.ok) {
          console.error('FAIL site/assets/models/sprites/' + rel + ': ' + (st.reason || ('border alpha ' + st.maxBorderA + ' > 8')));
          sOk = false;
        } else if (st.maxBorderA > worstBorder) worstBorder = st.maxBorderA;
      }
    }
    if (sOk) console.log('OK  site/assets/models/sprites/index.json (' + sentries.length + ' sets, ' + pngCount + ' PNGs, 4x8 turntables, maxBorderAlpha=' + worstBorder + '/255)');
    else ok = false;
  }

  for (const rel of [
    'site/examples/panoramas/blender-mechanics-test.html',
    'site/examples/panoramas/blender-mechanics-test.mjs',
    'site/examples/panoramas/blender-mechanics-layout.json',
  ]) {
    if (!existsSync(join(pkg, rel))) {
      console.error('MISS ' + rel);
      ok = false;
    }
  }
}

if (!ok) {
  console.error('verify failed');
  process.exit(1);
}
console.log('verify ok');
process.exit(0);
