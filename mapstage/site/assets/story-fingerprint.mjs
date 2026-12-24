export function fingerprint(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// Both render.mjs and host.html use this exact code. Local scene dependencies are
// keyed by path, not the preview server's port. Remote libraries stay versioned in the import map.
export async function sceneFingerprint(storyUrl, storyText, presetText, load = fetch) {
  const clips = JSON.parse(storyText).panoramas || [];
  const base = storyText + '\n' + presetText;
  if (!clips.length) return fingerprint(base);
  const origin = new URL(storyUrl).origin;
  const contents = new Map();
  const seen = new Set();
  async function read(url) {
    if (url.origin !== origin) throw new Error('全景依赖必须同源：' + url.href);
    if (!contents.has(url.href)) contents.set(url.href, (async () => {
      const response = await load(url.href, { cache: 'no-cache' });
      if (!response.ok) throw new Error('无法读取全景依赖：' + url.href);
      const bytes = new Uint8Array(await response.arrayBuffer());
      // One byte per character, including non-text assets.
      let raw = '';
      for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { hash: fingerprint(raw), text: new TextDecoder().decode(bytes) };
    })());
    return contents.get(url.href);
  }
  async function scanPage(url) {
    const html = (await read(url)).text.replace(/<!--[\s\S]*?-->/g, '');
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
    const imports = {};
    for (const [, attrs, body] of scripts) {
      if (/\btype\s*=\s*["']importmap["']/i.test(attrs)) Object.assign(imports, JSON.parse(body).imports);
    }
    const keys = Object.keys(imports).sort((a, b) => b.length - a.length);
    async function scanModule(src) {
      const id = url.href + '\n' + src.href;
      if (seen.has(id) || src.origin !== origin) return;
      seen.add(id);
      await scan((await read(src)).text, src);
    }
    async function scan(code, parent) {
      // Static imports, re-exports, side-effect imports and literal import().
      const refs = code.matchAll(/(?:^|[;\n])\s*(?:import|export)\s*(?:[^'";()]*?\bfrom\s*)?["']([^"'\n]+)["']|\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g);
      for (const match of refs) {
        const spec = match[1] || match[2];
        const key = keys.find(k => k === spec || (k.endsWith('/') && spec.startsWith(k)));
        if (key) await scanModule(new URL(imports[key] + spec.slice(key.length), url));
        else if (/^(?:\.{1,2}\/|\/|https?:)/.test(spec)) await scanModule(new URL(spec, parent));
      }
    }
    for (const [, attrs, body] of scripts) {
      const src = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      if (src) await scanModule(new URL(src[1], url));
      else if (!/importmap/i.test(attrs)) await scan(body, url);
    }
  }
  for (const clip of clips) {
    await scanPage(new URL(clip.src, storyUrl));
    for (const file of clip.dependencies || []) await read(new URL(file, storyUrl));
  }
  const entries = [];
  for (const [href, value] of contents) entries.push([href.slice(origin.length), (await value).hash]);
  return fingerprint(base + '\n' + JSON.stringify(entries.sort()));
}
