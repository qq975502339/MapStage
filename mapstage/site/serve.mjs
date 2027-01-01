// MapStage 官网本地预览：node site/serve.mjs（PORT=8770 默认）
// 与 GitHub Pages 布局一致：/ → site/，/studio/ → tuner/，/references/ → references/
// 本地开发扩展：/out/ → 仓库根 out/（支持 HTTP Range 拖动播放 MP4），以及 /api/projects、/api/reviews 审片标注读写
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const repoRoot = join(pkg, '..');
const outDir = join(repoRoot, 'out');
const reviewsDir = join(outDir, 'reviews');

const MOUNTS = [
  ['/papercraft/lib/', join(pkg, 'vendor/papercraft/assets/lib')],
  ['/papercraft/template/', join(pkg, 'vendor/papercraft/assets/templates/popup-3d')],
  ['/studio/', join(pkg, 'tuner')],
  ['/references/', join(pkg, 'references')],
  ['/out/', outDir],
  ['/', here],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.srt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

export function resolvePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  for (const [prefix, dir] of MOUNTS) {
    if (prefix !== '/' && clean === prefix.slice(0, -1)) return { redirect: prefix };
    if (!clean.startsWith(prefix)) continue;
    const rel = normalize(clean.slice(prefix.length));
    if (rel.startsWith('..')) return null;
    let file = join(dir, rel);
    if (!file.startsWith(dir)) return null;
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!clean.endsWith('/')) return { redirect: clean + '/' };
      file = join(file, 'index.html');
    }
    return { file };
  }
  return null;
}

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj, null, 2), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function safeId(raw) {
  return String(raw || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
}

function readBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Reserve exact filenames and declared story ids even when their owner already
// has a preferred cut. Ties at the same priority are ambiguous: leave them unassigned.
export function matchVideos(projects, videos) {
  const names = new Set(videos);
  const claims = new Map();
  const choices = projects.map(({ id, storyId }) => {
    const files = [id + '.mp4', storyId && storyId + '.mp4', id + '-phase3-voiced.mp4', id + '-complete.mp4'];
    files.forEach((file, rank) => {
      if (!file || !names.has(file)) return;
      const best = claims.get(file);
      if (!best || rank < best.rank) claims.set(file, { id, rank });
      else if (rank === best.rank && best.id !== id) best.id = null;
    });
    return files;
  });
  return choices.map((files, i) => files.find(file => claims.get(file)?.id === projects[i].id) || '');
}

function listProjects() {
  const exDir = join(here, 'examples');
  const packs = existsSync(exDir) ? readdirSync(exDir).filter((f) => /^pack-.*\.json$/i.test(f)).sort() : [];
  const videos = existsSync(outDir) ? readdirSync(outDir).filter((f) => /\.mp4$/i.test(f)).sort() : [];
  const items = packs.map((pf) => {
    const slug = pf.replace(/^pack-/, '').replace(/\.json$/i, '');
    const storyFile = existsSync(join(exDir, `story-${slug}.json`)) ? `examples/story-${slug}.json` : '';
    let title = slug;
    let duration = 0;
    try {
      const p = JSON.parse(readFileSync(join(exDir, pf), 'utf8'));
      title = p.topic || p.id || slug;
      duration = p.duration || 0;
    } catch {}
    let storyId = '';
    if (storyFile) {
      try { storyId = JSON.parse(readFileSync(join(here, storyFile), 'utf8')).id || ''; } catch {}
    }
    return {
      id: slug, storyId,
      title,
      duration,
      pack: `examples/${pf}`,
      story: storyFile,
      video: '',
    };
  });
  matchVideos(items, videos).forEach((name, i) => {
    if (!name) return;
    const project = items[i];
    const modified = statSync(join(outDir, name)).mtimeMs;
    project.video = '/out/' + encodeURIComponent(name);
    project.videoUpdated = modified;
    project.videoOlder = [project.pack, project.story].some(file => file && statSync(join(here, file)).mtimeMs > modified);
  });
  return { projects: items, videos: videos.map((v) => `/out/${v}`) };
}

async function handleApi(req, res) {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  if (u.pathname === '/api/projects' && req.method === 'GET') {
    sendJson(res, 200, listProjects());
    return true;
  }
  if (u.pathname === '/api/reviews' && req.method === 'GET') {
    const id = safeId(u.searchParams.get('id'));
    const fp = join(reviewsDir, `${id}.json`);
    if (!existsSync(fp)) {
      sendJson(res, 200, { id, notes: [], updatedAt: null });
      return true;
    }
    try {
      sendJson(res, 200, JSON.parse(readFileSync(fp, 'utf8')));
    } catch {
      sendJson(res, 200, { id, notes: [], updatedAt: null });
    }
    return true;
  }
  if (u.pathname === '/api/reviews' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const data = JSON.parse(raw || '{}');
      const id = safeId(data.id);
      mkdirSync(reviewsDir, { recursive: true });
      const notes = Array.isArray(data.notes) ? data.notes : [];
      // 把内联 dataURL 截图落盘到 out/reviews/<id>_<noteId>.jpg，便于 AI 直接读图
      const cleaned = notes.map((n, idx) => {
        const copy = { ...n };
        if (typeof copy.snapshotDataUrl === 'string' && copy.snapshotDataUrl.startsWith('data:image/')) {
          const m = copy.snapshotDataUrl.match(/^data:image\/(jpeg|jpg|png);base64,(.+)$/);
          if (m) {
            const ext = m[1] === 'png' ? 'png' : 'jpg';
            const shotName = `${id}_${safeId(copy.id || `n${idx + 1}`)}.${ext}`;
            const shotPath = join(reviewsDir, shotName);
            writeFileSync(shotPath, Buffer.from(m[2], 'base64'));
            copy.snapshot = `/out/reviews/${shotName}`;
            copy.snapshotFile = shotPath;
          }
          delete copy.snapshotDataUrl;
        }
        return copy;
      });
      const payload = {
        id,
        project: data.project || {},
        updatedAt: new Date().toISOString(),
        notes: cleaned,
      };
      const outFile = join(reviewsDir, `${id}.json`);
      writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
      sendJson(res, 200, { ok: true, file: outFile, count: cleaned.length, payload });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: String(err && err.message || err) });
    }
    return true;
  }
  return false;
}

async function serve(req, res) {
  if ((req.url || '').startsWith('/api/')) {
    const handled = await handleApi(req, res);
    if (handled) return;
  }
  const hit = resolvePath(req.url || '/');
  if (hit && hit.redirect) {
    res.writeHead(301, { Location: hit.redirect });
    res.end();
    return;
  }
  if (!hit || !existsSync(hit.file) || hit.file.split(sep).some((p) => p === '.git')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 ' + req.url);
    return;
  }
  const st = statSync(hit.file);
  const ctype = TYPES[extname(hit.file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range && st.size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(st.size - 1, Number(m[2])) : st.size - 1;
      if (start <= end && start < st.size) {
        res.writeHead(206, {
          'Content-Type': ctype,
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Cache-Control': 'no-cache',
        });
        createReadStream(hit.file, { start, end }).pipe(res);
        return;
      }
    }
  }
  res.writeHead(200, {
    'Content-Type': ctype,
    'Content-Length': st.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  });
  createReadStream(hit.file).pipe(res);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const port = Number(process.env.PORT || 8770);
  createServer(serve).listen(port, '127.0.0.1', () => {
    console.log('MapStage site → http://127.0.0.1:' + port + '/');
  });
}
