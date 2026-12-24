/**
 * MapStage 截帧器：打开 site/host.html，按帧调 seek(t)，把每一帧存成图片。
 *
 *   node site/serve.mjs &                      # 8770
 *   node runtime/shoot.mjs --story examples/story-hexi.json --out ../out/hexi --mode preview
 *
 * 参数
 *   --base <url>       站点地址，默认 http://127.0.0.1:8770
 *   --story <path>     story JSON，相对站点根，默认 examples/story-hexi.json
 *   --out <dir>        输出目录（必填）
 *   --mode preview|final   preview = 960x540 @10fps jpg q80；final = 1920x1080 @30fps jpg q92（默认 preview）
 *   --fps N --width N --height N --quality N --png    覆盖 mode 的默认值
 *   --layers full|map,hud|map|hud
 *                      full：一张完整画面 f#####；map,hud：地图层 m#####.jpg + 字卡层 h#####.png（透明底）
 *   --i0 N --i1 N      只拍 [i0, i1) 这段帧并覆盖已有文件，用来局部重拍
 *   --times "0,5,12"   只拍指定的秒数列表（快速抽帧验收，跳过全片序列）
 *   --sheet <jpg>      与 --times 配合，把抽帧自动拼成接触表（需 ffmpeg）
 *   --pipe <mp4>       把 full / map 帧通过 stdin 直灌 ffmpeg 编码 MP4（跳过落盘碎图）
 *   --force            忽略已有帧和旧清单，全部重拍
 *   --no-precache      跳过预缓存（冷缓存帧不保证可复现，只调试用）
 *   --swiftshader      CPU 软件光栅（逐像素可复现；默认用 ANGLE + 关 GPU 光栅化）
 *
 * 断点续拍：不带 --i0/--i1 时，已存在的帧直接跳过。
 * 清单 shoot.json 记录 story+preset 指纹、fps、尺寸、图层、格式；与已有帧不一致时拒绝续拍，
 * 免得新旧画面混在一个序列里（要么删旧帧，要么加 --force）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, GL_ARGS } from './lib/pw.mjs';

const MODES = {
  preview: { width: 960, height: 540, fps: 10, quality: 80 },
  final: { width: 1920, height: 1080, fps: 30, quality: 92 },
};

// JPEG and PNG captures are full range. Convert samples as well as tagging the stream.
export const VIDEO_FILTER = 'scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p';
export const VIDEO_TAGS = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];

export function parseLayers(spec) {
  const names = String(spec || 'full').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = new Set(['full', 'map', 'hud']);
  for (const n of names) if (!ok.has(n)) throw new Error('--layers 只能是 full / map / hud（逗号分隔），收到：' + n);
  if (names.includes('full') && names.length > 1) throw new Error('--layers full 不能和 map / hud 混用');
  return [...new Set(names)];
}

/** 帧文件名：full → f00001.jpg，map → m00001.jpg，hud → h00001.png（hud 永远是透明 PNG）。 */
export function frameFile(layer, index, ext) {
  const prefix = { full: 'f', map: 'm', hud: 'h' }[layer];
  const e = layer === 'hud' ? 'png' : ext;
  return prefix + String(index).padStart(5, '0') + '.' + e;
}

export function resolveOptions(raw) {
  const mode = raw.mode || 'preview';
  if (!MODES[mode]) throw new Error('--mode 只能是 preview / final');
  if (!raw.out) throw new Error('缺少 --out <dir>');
  const m = MODES[mode];
  const o = {
    base: String(raw.base || 'http://127.0.0.1:8770').replace(/\/$/, ''),
    story: raw.story || 'examples/story-hexi.json',
    out: resolve(raw.out),
    mode,
    width: Number(raw.width || m.width),
    height: Number(raw.height || m.height),
    fps: Number(raw.fps || m.fps),
    quality: Number(raw.quality || m.quality),
    ext: raw.png ? 'png' : 'jpg',
    layers: parseLayers(raw.layers),
    i0: raw.i0 != null ? Number(raw.i0) : null,
    i1: raw.i1 != null ? Number(raw.i1) : null,
    times: raw.times ? String(raw.times).split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x >= 0) : null,
    sheet: raw.sheet ? resolve(raw.sheet) : null,
    pipe: raw.pipe ? resolve(raw.pipe) : null,
    force: !!raw.force,
    precache: raw.precache !== false,
    swiftshader: !!raw.swiftshader,
    onProgress: raw.onProgress || null,
  };
  for (const k of ['width', 'height', 'fps', 'quality']) {
    if (!Number.isFinite(o[k]) || o[k] <= 0) throw new Error('--' + k + ' 必须是正数');
  }
  return o;
}

function readManifest(dir) {
  const f = join(dir, 'shoot.json');
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
}

function atomicWrite(path, buf) {
  const tmp = path + '.part';
  writeFileSync(tmp, buf);
  renameSync(tmp, path);
}

export async function shoot(raw) {
  const o = resolveOptions(raw);
  mkdirSync(o.out, { recursive: true });

  const args = o.swiftshader
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : [...GL_ARGS, '--disable-gpu-rasterization'];
  const browser = await chromium.launch({ headless: true, args });
  const slow = [];
  const t0 = Date.now();
  try {
    const page = await browser.newPage({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: 1, colorScheme: 'light' });
    page.on('console', (msg) => {
      if (msg.type() === 'warning' && /idle timeout/.test(msg.text())) slow.push(msg.text());
    });
    const url = o.base + '/host.html?story=' + encodeURIComponent(o.story);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.__mapstageReady || window.__mapstageError, null, { timeout: 120000 });
    const err = await page.evaluate(() => window.__mapstageError || null);
    if (err) throw new Error('host 页面起不来：' + err);
    const info = await page.evaluate(() => window.__mapstageInfo);

    const total = Math.round(info.duration * o.fps);

    // ── 快速抽帧验收模式（--times "0,5,12,20"）──────────────────
    if (o.times && o.times.length) {
      // 冷启动先预热目标时刻机位，避免远景海洋瓦片少一角
      if (o.precache) {
        for (let idx = 0; idx < o.times.length; idx++) {
          const sec = Math.max(0, Math.min(info.duration, o.times[idx]));
          await page.evaluate((t) => window.__mapstageSeek(t), sec);
        }
      }
      const filesOut = [];
      for (let idx = 0; idx < o.times.length; idx++) {
        const sec = Math.max(0, Math.min(info.duration, o.times[idx]));
        await page.evaluate((t) => window.__mapstageSeek(t), sec);
        const buf = await page.screenshot(o.ext === 'png' ? { type: 'png' } : { type: 'jpeg', quality: o.quality });
        const fname = 't' + String(idx).padStart(3, '0') + '_' + sec.toFixed(1).replace('.', 'p') + 's.' + o.ext;
        const p = join(o.out, fname);
        atomicWrite(p, buf);
        filesOut.push(p);
      }
      if (o.sheet) {
        const ff = process.env.FFMPEG_BIN || 'ffmpeg';
        const cols = Math.min(4, filesOut.length);
        const rows = Math.ceil(filesOut.length / cols);
        const listPath = join(o.out, '_sheet_concat.txt');
        writeFileSync(listPath, filesOut.map((p) => "file '" + p.replace(/\\/g, '/') + "'").join('\n') + '\n', 'utf8');
        mkdirSync(dirname(o.sheet), { recursive: true });
        const r = spawnSync(ff, [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 'concat', '-safe', '0', '-i', listPath,
          '-vf', `scale=360:-1,tile=${cols}x${rows}:padding=4:margin=4:color=black`,
          '-frames:v', '1', '-q:v', '3', o.sheet,
        ], { encoding: 'utf8' });
        if (r.status !== 0) console.error('接触表拼接失败：' + (r.stderr || r.error?.message || ''));
      }
      return {
        out: o.out, times: o.times, files: filesOut, sheet: o.sheet || null,
        size: [o.width, o.height], slowSeeks: slow.length,
        seconds: Math.round((Date.now() - t0) / 100) / 10,
      };
    }

    const ranged = o.i0 != null || o.i1 != null;
    const i0 = o.i0 != null ? o.i0 : 0;
    const i1 = o.i1 != null ? o.i1 : total;
    if (!Number.isInteger(i0) || !Number.isInteger(i1) || i0 < 0 || i1 > total || i0 >= i1) {
      throw new Error('帧区间不合法：[' + i0 + ', ' + i1 + ')，全片共 ' + total + ' 帧（0..' + (total - 1) + '）');
    }

    // ── 管道直灌模式（--pipe out.mp4，跳过磁盘碎图）──────────────
    if (o.pipe) {
      if (o.layers.length !== 1) throw new Error('--pipe 只支持单个图层（full 或 map）');
      const layer = o.layers[0];
      if (o.precache) await page.evaluate(() => window.stage.precache());
      mkdirSync(dirname(o.pipe), { recursive: true });
      const ff = process.env.FFMPEG_BIN || 'ffmpeg';
      const codec = o.ext === 'png' ? 'png' : 'mjpeg';
      const proc = spawn(ff, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'image2pipe', '-vcodec', codec, '-framerate', String(o.fps), '-i', '-',
        '-vf', VIDEO_FILTER, ...VIDEO_TAGS, '-c:v', 'libx264', '-crf', o.mode === 'final' ? '18' : '22',
        '-preset', o.mode === 'final' ? 'medium' : 'veryfast', '-movflags', '+faststart', o.pipe,
      ], { stdio: ['pipe', 'ignore', 'pipe'] });
      let ffErr = '';
      proc.stderr.on('data', (d) => { ffErr += d.toString(); });
      if (layer !== 'full') {
        await page.evaluate((l) => { document.documentElement.classList.add('ms-layer-' + l); }, layer);
      }
      const frames = i1 - i0;
      for (let f = i0; f < i1; f++) {
        await page.evaluate((t) => window.__mapstageSeek(t), f / o.fps);
        const buf = await page.screenshot(o.ext === 'png' ? { type: 'png' } : { type: 'jpeg', quality: o.quality });
        if (!proc.stdin.write(buf)) await new Promise((res) => proc.stdin.once('drain', res));
        if (o.onProgress) o.onProgress({ done: f - i0 + 1, frames, frame: f });
      }
      proc.stdin.end();
      const code = await new Promise((res) => proc.on('close', res));
      if (code !== 0) throw new Error('ffmpeg 管道编码失败：\n' + ffErr);
      return {
        out: o.out, pipe: o.pipe, total, range: [i0, i1], shot: frames, skipped: 0,
        layers: o.layers, size: [o.width, o.height], fps: o.fps, hash: info.hash,
        slowSeeks: slow.length, seconds: Math.round((Date.now() - t0) / 100) / 10,
      };
    }

    const manifest = {
      hash: info.hash, story: o.story, duration: info.duration, fps: o.fps, frames: total,
      width: o.width, height: o.height, layers: o.layers, ext: o.ext, quality: o.quality, mode: o.mode,
    };
    const prev = readManifest(o.out);
    if (prev) {
      const diff = ['hash', 'fps', 'width', 'height', 'ext', 'quality'].filter((k) => prev[k] !== manifest[k])
        .concat(JSON.stringify(prev.layers) !== JSON.stringify(manifest.layers) ? ['layers'] : []);
      if (diff.length && (!o.force || i0 !== 0 || i1 !== total)) {
        throw new Error('输出目录里已有的帧和这次设置不一致（' + diff.join(', ') + '）。' +
          '删掉 ' + o.out + ' 里的旧帧，或加 --force 全部重拍。');
      }
    }
    // A forced retake can be interrupted while old frames still exist. Never mark
    // those frames as reusable under the new hash until the last write succeeds.
    const pending = prev?.retakePending || (o.force && i0 === 0 && i1 === total);
    if (pending && (i0 !== 0 || i1 !== total)) throw new Error('上次全量重拍中断，先完成全量重拍再局部返修');
    const saveManifest = data => atomicWrite(join(o.out, 'shoot.json'), JSON.stringify(data, null, 2) + '\n');
    saveManifest(pending ? { ...manifest, retakePending: true } : manifest);

    if (o.precache) await page.evaluate(() => window.stage.precache());

    let shot = 0;
    let skipped = 0;
    const frames = i1 - i0;
    for (let f = i0; f < i1; f++) {
      const files = o.layers.map((l) => ({ layer: l, path: join(o.out, frameFile(l, f, o.ext)) }));
      if (prev && !pending && !o.force && !ranged && files.every((x) => existsSync(x.path))) { skipped++; continue; }

      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await page.evaluate((t) => window.__mapstageSeek(t), f / o.fps);
          for (const { layer, path } of files) {
            await page.evaluate((l) => {
              document.documentElement.classList.remove('ms-layer-map', 'ms-layer-hud');
              if (l !== 'full') document.documentElement.classList.add('ms-layer-' + l);
            }, layer);
            const png = layer === 'hud' || o.ext === 'png';
            const buf = await page.screenshot(png
              ? { type: 'png', omitBackground: layer === 'hud' }
              : { type: 'jpeg', quality: o.quality });
            atomicWrite(path, buf);
          }
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (lastErr) throw new Error('第 ' + f + ' 帧（t=' + (f / o.fps).toFixed(3) + 's）截帧失败：' + (lastErr.message || lastErr));
      shot++;
      if (o.onProgress) o.onProgress({ done: shot + skipped, frames, frame: f });
    }
    if (pending) saveManifest(manifest);
    await page.evaluate(() => document.documentElement.classList.remove('ms-layer-map', 'ms-layer-hud'));

    return {
      out: o.out, total, range: [i0, i1], shot, skipped, layers: o.layers,
      size: [o.width, o.height], fps: o.fps, hash: info.hash,
      slowSeeks: slow.length, seconds: Math.round((Date.now() - t0) / 100) / 10,
    };
  } finally {
    await browser.close();
  }
}

function parseArgv(argv) {
  const raw = {};
  const flags = { '--force': 'force', '--png': 'png', '--swiftshader': 'swiftshader' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (flags[a]) { raw[flags[a]] = true; continue; }
    if (a === '--no-precache') { raw.precache = false; continue; }
    if (!a.startsWith('--')) throw new Error('不认识的参数：' + a);
    const key = a.slice(2);
    const val = argv[++i];
    if (val == null || val.startsWith('--')) throw new Error('参数 ' + a + ' 缺少值');
    raw[key] = val;
  }
  return raw;
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  try {
    const raw = parseArgv(process.argv.slice(2));
    let lastPct = -1;
    raw.onProgress = ({ done, frames }) => {
      const pct = Math.floor((done / frames) * 10) * 10;
      if (pct !== lastPct) { lastPct = pct; console.error('  ' + pct + '%  (' + done + '/' + frames + ')'); }
    };
    const res = await shoot(raw);
    console.log(JSON.stringify(res, null, 1));
    if (res.slowSeeks) console.error('提醒：' + res.slowSeeks + ' 次 seek 触发 idle 超时放行，那几帧可能瓦片没载全。');
  } catch (e) {
    console.error(e.message || e);
    process.exit(1);
  }
}
